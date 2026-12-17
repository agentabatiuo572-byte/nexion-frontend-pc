import { parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { adminAuthLifecycleEpoch } from "./auth-lifecycle";
import { parseBusinessTime } from "./business-time";
import {
  financeAdminRequest, readCregisHeldDeliveries, readCregisHoldFields, readCregisObservationReason, readCregisRetryFields, readCregisWaitReason,
  type CregisHeldDelivery, type CregisHoldFields, type CregisRetryFields, type D1RelatedObject,
} from "./d-client";
import { parseD1UserIdentity, type D1UserIdentity } from "./d1-user-identity";
import { parseCustomerPhoneFields, type CustomerPhoneFields } from "./customer-phone";
import { ADMIN_ERROR_MESSAGES } from "./error-messages";

export type CregisUser = D1UserIdentity & { userId: string; unreadable?: true };
export type ExceptionRecord = Record<string, unknown> & CustomerPhoneFields & { d1User?: CregisUser | null; makerName?: string | null; makerIdentity?: AdminIdentity | null };
export type ExceptionPage = { records: ExceptionRecord[]; hasMore: boolean; nextBeforeId: string | null };
export type ExceptionRequestScope = { authEpoch: number; assertOwner: () => void; signal?: AbortSignal };

export const REFUND_FEE_MODE: Record<string, string> = { UNCONFIGURED: "待配置（禁止退款）", PLATFORM_PAYS: "全额退回，平台承担网络费", FIXED_USDT: "扣除固定 USDT 费用" };
export const EXCEPTION_STATE: Record<string, string> = { MAKER_DONE: "待审批", PROPOSED: "待审批", APPROVED: "已批准，等待发送", SUBMITTING: "发送请求处理中", UNKNOWN: "结果未知，保留原单核查", SENT: "已取得收款服务订单，等待链确认", COMPLETED: "处置完成", RESOLVED: "已批准，处置完成", REJECTED: "已驳回", CANCELLED: "已撤回", FAILED_NO_TRANSFER: "已批准，执行失败：未转出，可重新提案", REVERSED: "已冲正", DEBT_OPEN: "尚有欠款", OPEN: "等待处置", RELEASED: "本事件已释放", RESTORED: "原入金已恢复" };
/** 审批阶段的状态按 OP-59 叫「待审批／已驳回／已撤回」（退款只有发起人能撤回）；退款手续费申请是审批单，处理完写「已批准」（05 TX-32）。 */
export function feeApprovalStateLabel(state: string): string {
  switch (state) {
    case "MAKER_DONE": return "待审批";
    case "RESOLVED": return "已批准";
    case "REJECTED": return "已驳回";
    default: return Object.hasOwn(EXCEPTION_STATE, state) ? EXCEPTION_STATE[state] : "状态未知";
  }
}
Object.assign(EXCEPTION_STATE, { CREDITED: "认领已入账", INVESTIGATING: "调查中", REVERSED_DEBT: "已冲正，尚有欠款", REPROPOSED: "已生成新的复核提案", CANCELLED_LATE_EVIDENCE: "原单证据变化，已撤销此提案" });

const EXCEPTION_USER_FIELDS: Readonly<Record<string, string | undefined>> = {
  "/exception-claims": "targetUserId",
  "/refunds/cases": "claimantUserId",
  "/reorg/incidents": "userId",
  "/reorg/proposals": "userId",
};

/** unreadable 为 true 时只提供系统编号，供调用处标明这行身份读取失败。 */
export function getCregisUser(row: Pick<ExceptionRecord, "d1User"> | null | undefined): CregisUser | null {
  return row?.d1User ?? null;
}

export function parseCregisUser(
  row: Record<string, unknown>,
  userId: unknown,
  invalid: () => never,
  identityFailure: "fail-read" | "mark-unreadable" = "fail-read",
): CregisUser | null {
  const phone = parseCustomerPhoneFields(row);
  if (userId == null) {
    if ([row.userNo, row.nickname, row.avatarRef, row.supportAdvisorName, row.supportAdvisorAlias, phone.phoneFull, phone.phoneMasked].some(value => value != null)) return invalid();
    if (Object.hasOwn(row, "supportAdvisorAccount")
        && (row.supportAdvisorAccount !== null || row.supportAdvisorName !== null)) return invalid();
    return null;
  }
  const id = typeof userId === "number" && Number.isSafeInteger(userId) ? String(userId) : userId;
  if (typeof id !== "string" || !/^[1-9]\d*$/.test(id)) return invalid();
  try {
    return { userId: id, ...parseD1UserIdentity(row, id, invalid) };
  } catch (error) {
    if (identityFailure === "fail-read" || (error instanceof Error && error.message === "ADMIN_IDENTITY_INVALID")) throw error;
    return { userId: id, unreadable: true };
  }
}

export function exceptionChallengeId(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
    throw new Error("签名证明编号无效，请重新生成原文");
  return value;
}

export function isExceptionId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,18}$/.test(value)
    && BigInt(value) <= BigInt("9223372036854775807");
}

export function exceptionId(value: unknown): string {
  if (!isExceptionId(value)) throw new Error("记录编号无效，请刷新后重试");
  return value;
}

export function exceptionObject(value: unknown): ExceptionRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("异常资金资料读取异常");
  return value as ExceptionRecord;
}

export function parseCregisMakerName(value: unknown, invalid: () => never): string | null | undefined {
  if (value === undefined || value === null || (typeof value === "string" && value.trim())) return value;
  return invalid();
}

export function exceptionMakerRecord(value: unknown): ExceptionRecord {
  const row = exceptionObject(value);
  const makerName = parseCregisMakerName(row.makerName, () => { throw new Error("收到的数据不完整，已停止显示"); });
  const makerIdentity = parseAdminIdentity(row.makerIdentity);
  return { ...row, ...(makerName === undefined ? {} : { makerName }), makerIdentity };
}

function exceptionCustomer(row: ExceptionRecord, userField: string, invalid: () => never, identityFailure?: "mark-unreadable") {
  return { ...row, ...parseCustomerPhoneFields(row), d1User: parseCregisUser(row, row[userField], invalid, identityFailure) };
}

export function exceptionPage(value: unknown, userField?: string): ExceptionPage {
  const row = exceptionObject(value);
  const invalid = () => { throw new Error("异常资金列表读取异常"); };
  if (!Array.isArray(row.records) || typeof row.hasMore !== "boolean"
      || !(row.nextBeforeId === null || typeof row.nextBeforeId === "string")) return invalid();
  const records = row.records.map(exceptionMakerRecord);
  records.forEach(record => exceptionId(record.id));
  if (row.hasMore && (records.length === 0 || exceptionId(row.nextBeforeId) !== records.at(-1)?.id))
    throw new Error("异常资金分页读取异常");
  return {
    records: userField ? records.map(record => exceptionCustomer(record, userField, invalid)) : records,
    hasMore: row.hasMore,
    nextBeforeId: row.nextBeforeId as string | null,
  };
}

export function exceptionVersion(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("工单版本无效，请刷新");
  return value;
}

export function exceptionFee(mode: string, fee: string): string {
  if (!["PLATFORM_PAYS", "FIXED_USDT", "UNCONFIGURED"].includes(mode)) throw new Error("请选择退款费用规则");
  if (mode !== "FIXED_USDT") return "0";
  if (!/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$/.test(fee)) throw new Error("固定扣费须为非负 USDT，最多六位小数");
  return fee;
}

export async function exceptionRead(path: string, scope?: ExceptionRequestScope): Promise<ExceptionRecord> {
  scope?.assertOwner();
  const response = await financeAdminRequest<unknown>(`/cregis${path}`, { bankManualAuthEpoch: scope?.authEpoch, signal: scope?.signal });
  scope?.assertOwner();
  if (/^\/refunds\/cases\/[1-9]\d*$/.test(path)) {
    return exceptionCustomer(exceptionMakerRecord(response), "claimantUserId", () => { throw new Error("收到的数据不完整，已停止显示"); });
  }
  return exceptionObject(response);
}

export async function exceptionList(path: string, beforeId?: string, scope?: ExceptionRequestScope, limit = 20): Promise<ExceptionPage> {
  scope?.assertOwner();
  const response = await financeAdminRequest<unknown>(`/cregis${path}${path.includes("?")?"&":"?"}limit=${limit}&beforeId=${beforeId ? exceptionId(beforeId) : "0"}`, { bankManualAuthEpoch: scope?.authEpoch, signal: scope?.signal });
  scope?.assertOwner();
  let page: ExceptionPage;
  try { page = exceptionPage(response, EXCEPTION_USER_FIELDS[path.split("?")[0]]); }
  catch (failure) { throw new ExceptionPageInvalidError(failure instanceof Error ? failure.message : "异常资金列表读取异常"); }
  // B252：退款工单的派发拦截原因是字符串数组；旧后端没有这个字段。
  if (path === "/refunds/cases" && page.records.some(row => row.dispatchHoldReasons !== undefined
    && !(Array.isArray(row.dispatchHoldReasons) && row.dispatchHoldReasons.every(code => typeof code === "string")))) {
    throw new ExceptionPageInvalidError("收到的数据不完整，已停止显示");
  }
  return page;
}

/** 列表请求成功但内容结构不对；续页遇到它时调用方要按整块读取失败处理（D1 PRD §6.1、ST-37）。 */
export class ExceptionPageInvalidError extends Error {}

/** B252：已批准退款被资金风险挡住时本轮命中的原因（exceptionList 已校验）；undefined 是旧后端没有这个字段。 */
export const getCregisRefundHoldReasons = (row: ExceptionRecord) => row.dispatchHoldReasons as readonly string[] | undefined;

export async function readRefundFeePolicy(scope?: ExceptionRequestScope) {
  const value = await exceptionRead("/refunds/fee-policy", scope);
  if (!(String(value.mode) in REFUND_FEE_MODE)) throw new Error("退款费用规则读取异常");
  exceptionVersion(value.version);
  return value;
}

export async function readRefundFeeCases(scope?: ExceptionRequestScope) {
  const rows = await financeAdminRequest<unknown>("/cregis/refunds/fee-policy/cases", { bankManualAuthEpoch: scope?.authEpoch, signal: scope?.signal });
  if (!Array.isArray(rows)) throw new Error("退款费用规则的审批单读取异常");
  return rows.map(exceptionMakerRecord);
}

/** The existing financial client persists the same command key for unknown outcomes and reloads. */
export async function exceptionCommand(path: string, body: ExceptionRecord, scope?: ExceptionRequestScope, relatedObject?: D1RelatedObject): Promise<ExceptionRecord> {
  scope?.assertOwner();
  const response = await financeAdminRequest<unknown>(`/cregis${path}`, {
    method: "POST", body: JSON.stringify(body), relatedObject, idempotencyPrefix: "cregis-exception", bankManualAuthEpoch: scope?.authEpoch,
  });
  scope?.assertOwner();
  return exceptionObject(response);
}

export type NetworkFields = { network?: unknown; chainId?: unknown; chain_id?: unknown };
export type ExceptionRow = ExceptionRecord & NetworkFields & CregisHoldFields;
export type FundsNetwork = "BEP20" | "ERC20" | "TRC20";
export const FUNDS_NETWORKS: FundsNetwork[] = ["BEP20", "ERC20", "TRC20"];
export function readCregisSwitchReason(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

export type CregisGateSources = {
  assignEmergencyReason?: string;
  creditEmergencyReason?: string;
  payoutEmergencyReason?: string;
  riskPauseReason?: string;
};

export function readCregisGateSources({ assignEmergencyReason, creditEmergencyReason, payoutEmergencyReason, riskPauseReason }: Record<string, unknown>): CregisGateSources {
  return {
    assignEmergencyReason: readCregisSwitchReason(assignEmergencyReason),
    creditEmergencyReason: readCregisSwitchReason(creditEmergencyReason),
    payoutEmergencyReason: readCregisSwitchReason(payoutEmergencyReason),
    riskPauseReason: readCregisSwitchReason(riskPauseReason),
  };
}

type NetworkSwitch = { network: FundsNetwork; depositEnabled: boolean; version: number;
  depositAvailable: boolean; addressAvailable: boolean; depositDisabledReason: string | null; emergencyReason?: string };
export const availabilityText = (reason: string | null) => ({ NETWORK_SWITCH_OFF: "该网络开关已关闭", GLOBAL_SWITCH_OFF: "全局开关已关闭",
  NOT_CONFIGURED: "接入配置未就绪", RISK_HOLD: "风险暂停，请核对异常与告警", RECONCILIATION_REQUIRED: "需完成资金对账",
  ADDRESS_POOL_EMPTY: "缺少可分配地址，已有地址按原状态处理", WITHDRAWAL_NETWORK_OFF: "请核对 D5 提现网络许可",
  SWITCH_OFF: "全局出款开关已关闭", PAYOUT_ASSET_UNAVAILABLE: "收款服务未开通该网络出款",
  PROVIDER_CAPABILITY_UNAVAILABLE: "暂时无法核实收款服务能力", ADDRESS_ASSET_UNAVAILABLE: "收款服务未开通该网络收款地址",
  CHAIN_PROOF_UNAVAILABLE: "TRON 节点或收款服务暂时读不到" } as Record<string,string>)[reason ?? ""] ?? (reason ? "状态待核实，请刷新或查看异常" : "可用");
export type AddressPool = { available: boolean; total: number; unassigned: number; assigned: number; verifying: number; unknown: number; limit: number; reserveTarget?: number; automatic?: boolean; queued?: number; lastError?: string | null; retryAfter?: number | null };
type DustObservation = ExceptionRow & {
  observationId: string; chainId: string; network: FundsNetwork; txid: string; logIndex: number;
  address: string; userId: string; rawAmount: string; status: "DUST_HOLD"; holdReason: string; observedAt: string;
};
export type CregisExceptions = {
  mode: string;
  depositEnabled: boolean;
  depositCreditEnabled: boolean;
  addressPool?: AddressPool;
  addressPools?: Partial<Record<FundsNetwork, AddressPool>>;
  networkSwitches?: NetworkSwitch[];
  networkCapabilities?: Array<{ network: FundsNetwork; configured: boolean; enabled: boolean; disabledReason: string | null }>;
  providerPayout?: { configured: boolean; enabled: boolean; disabledReason: string | null };
  provisionGate: CregisGateSources & { state: string; updatedAt?: string; version?: number; switchReason?: string;
    assignEnabled?: boolean; creditEnabled?: boolean; payoutEnabled?: boolean };
  unresolvedExposureUsdt?: number | string;
  openRiskAlertCount?: number;
  pendingAcceptedDeliveries?: number;
  pendingDeliveries: Array<ExceptionRow & { waitReason?: string | null }>;
  riskAlerts?: ExceptionRow[];
  reconcileRuns?: ExceptionRow[];
  reviewCases?: ExceptionRow[];
  openReviewCaseCount?: number;
  switchCases?: ExceptionRow[];
  uncertainAddresses: ExceptionRow[];
  heldDeposits: Array<ExceptionRow & CregisHoldFields>;
  dustObservations: DustObservation[];
  failedDeliveries: Array<ExceptionRow & CregisRetryFields>;
  heldDeliveries?: CregisHeldDelivery[];
  heldDeliveriesHasMore?: boolean;
  heldDeliveriesNextBeforeId?: string;
  unattributed: ExceptionRow[];
  providerMissing: Array<ExceptionRow & CregisRetryFields & { reason?: string | null }>;
};

const EXCEPTION_QUEUES = ["uncertainAddresses", "heldDeposits", "dustObservations", "failedDeliveries", "pendingDeliveries", "unattributed", "providerMissing"] as const;
export const CREGIS_EXCEPTION_QUEUE_KEYS = [...EXCEPTION_QUEUES, "heldDeliveries"] as const;
export type CregisExceptionQueueKey = (typeof CREGIS_EXCEPTION_QUEUE_KEYS)[number];
export type CregisExceptionQueueEntry = { key: string; queue: CregisExceptionQueueKey; row: ExceptionRow; counted: boolean; handling: CregisExceptionHandling; pendingOnlyFailure?: true };
type CregisExceptionQueue = { entries: CregisExceptionQueueEntry[]; count: number; capped: boolean };

export const CREGIS_EXCEPTION_LEDGER_ERRORS: Readonly<Record<string, string>> = {
  TOPUP_RESERVE_WRITE_FAILED: "充值储备明细没写进去，这次资金写入没有生效。",
  SUPPORT_PAYMENT_CLOCK_MISSING: "记账时读不到系统时间，这次资金写入没有生效。",
  SUPPORT_PAYMENT_INSERT_FAILED: "这笔款的入账归属记录没保存，这次资金写入没有生效。",
  SUPPORT_PAYMENT_FACT_CONFLICT: "这笔流水已有内容不同的入账归属记录，这次资金写入没有生效。",
  SUPPORT_PAYMENT_FACT_INVALID: "这笔流水的用户、来源或金额核对不过，这次资金写入没有生效。",
  SUPPORT_PAYMENT_EVIDENCE_SERIALIZATION_FAILED: "这笔款的入账归属证据没能保存，这次资金写入没有生效。",
  MISSING_SOURCE_IDENTITY: "账务来源缺少编号，这次资金写入没有生效。",
  SOURCE_CUSTOMER_MISMATCH: "已有的充值单、流水或入金记录属于别的用户，这次资金写入没有生效。",
  AMBIGUOUS_SOURCE: "同一个业务号对上了多笔账务来源，这次资金写入没有生效。",
  AMBIGUOUS_CREGIS_EVENT: "同一笔收款对上了多条入金记录，这次资金写入没有生效。",
  PAYMENT_FUND_CASH_NOT_ALLOWED: "这个业务号已经记过账，不能再记一次，这次资金写入没有生效。",
  PAYMENT_FUND_WALLET_MISSING: "找不到唯一的用户钱包，这次资金写入没有生效。",
  PAYMENT_FUND_WALLET_IDENTITY_INVALID: "钱包和目标用户对不上，或不是正式钱包，这次资金写入没有生效。",
  PAYMENT_FUND_WALLET_AMOUNT_INVALID: "用户钱包的余额数据不对，这次资金写入没有生效。",
  FRESH_LEDGER_INSERT_REQUIRED: "应新增的钱包流水没写出，这次资金写入没有生效。",
  FRESH_LEDGER_GENERATED_KEY_REQUIRED: "钱包流水没拿到流水号，这次资金写入没有生效。",
  FRESH_LEDGER_WRITE_MISMATCH: "读回的钱包流水和写入的不一致，这次资金写入没有生效。",
  SOURCE_IDENTITY_CHANGED: "账务来源在核对过程中变了或不见了，这次资金写入没有生效。",
  MISSING_OR_AMBIGUOUS_SOURCE: "记账后对不上唯一一笔账务来源，这次资金写入没有生效。",
  MISSING_SETTLED_SOURCE: "记账后查不到对应的结算记录，这次资金写入没有生效。",
  SOURCE_IDENTITY_MISMATCH: "结算记录的用户、来源或业务号对不上，这次资金写入没有生效。",
  FRESH_LEDGER_SOURCE_MISMATCH: "结算记录和刚写的流水在编号、金额或时间上不一致，这次资金写入没有生效。",
  CONFLICTING_FACT_PROJECTION: "同一笔流水查到两条不同的入金记录，这次资金写入没有生效。",
  CONFLICTING_SOURCE_ENVIRONMENT: "同一笔查到了测试和正式两种环境的记录，这次资金写入没有生效。",
  DUPLICATE_SETTLEMENT_LEDGER: "同一笔结算关联了多笔流水，这次资金写入没有生效。",
  BROKEN_CREGIS_EVENT_LINK: "入金记录没关联到对应的已入账结算，这次资金写入没有生效。",
  PAYMENT_FUND_CASH_TRACE_MISMATCH: "这段时间的余额变化和这次记账前后的余额对不上，这次资金写入没有生效。",
  PAYMENT_FUND_LEDGER_CASH_MISMATCH: "流水记的入账后余额和钱包变动记录对不上，这次资金写入没有生效。",
  PAYMENT_FUND_BOUND_RECEIPT_MISMATCH: "写入的资金凭证和预期的编号或流水条数不符，这次资金写入没有生效。",
  PAYMENT_FUND_RECEIPT_READBACK_MISMATCH: "资金凭证与用户或流水对不上，这次资金写入没有生效。",
  PAYMENT_FUND_RECEIPT_JSON_INVALID: "资金凭证的内容读不出来，这次资金写入没有生效。",
  PAYMENT_FUND_SERIALIZATION_FAILED: "资金操作的凭证没能保存，这次资金写入没有生效。",
  DELETED_SOURCE: "关联的充值单已被删除，这次资金写入没有生效。",
  UNSUCCESSFUL_SOURCE: "记账后关联的充值单还不是已结算状态，这次资金写入没有生效。",
  NON_POSITIVE_AMOUNT: "结算记录里的金额不大于 0，这次资金写入没有生效。",
  MISSING_SOURCE_ID: "结算记录缺少来源用户、来源记录或业务号，这次资金写入没有生效。",
  MISSING_SETTLEMENT_LEDGER: "结算记录缺少结算流水，这次资金写入没有生效。",
  BROKEN_SOURCE_LINK: "流水没关联回对应的来源，这次资金写入没有生效。",
  SETTLEMENT_MISMATCH: "流水的用户、业务号、金额或币种和结算记录不一致，这次资金写入没有生效。",
  SETTLEMENT_TYPE_MISMATCH: "流水的入账类型和充值单类型不一致，这次资金写入没有生效。",
  UNSUCCESSFUL_SETTLEMENT: "流水不是有效的成功入账状态，这次资金写入没有生效。",
  MISSING_SUCCESS_TIME: "取不到结算成功时间，这次资金写入没有生效。",
  MISSING_SETTLEMENT_TIME: "取不到流水的记账时间，这次资金写入没有生效。",
  INVALID_FUND_TRANSACTION_TOKEN: "资金写入的校验中断了，这次资金写入没有生效。",
  WALLET_IDENTITY_CHANGED: "写入前后的钱包对不上，这次资金写入没有生效。",
  FUND_JOURNAL_GAP: "钱包变动记录不连续，这次资金写入没有生效。",
  FUND_JOURNAL_TUPLE_MISMATCH: "钱包变动的前后金额接不上，这次资金写入没有生效。",
  FUND_JOURNAL_TAIL_MISMATCH: "钱包变动记录的最终余额和钱包当前余额不符，这次资金写入没有生效。",
  FUND_OPERATION_INSERT_FAILED: "资金操作凭证没写进去，这次资金写入没有生效。",
  FUND_OPERATION_PARTY_INSERT_FAILED: "资金凭证没写进关联用户，这次资金写入没有生效。",
  FUND_OPERATION_LEG_INSERT_FAILED: "资金凭证没写进余额变动明细，这次资金写入没有生效。",
  FUND_OPERATION_IDENTITY_CHANGED: "重读资金操作时凭证对不上，这次资金写入没有生效。",
  FUND_OPERATION_PARTY_MISMATCH: "读回的资金操作用户对不上，这次资金写入没有生效。",
  FUND_OPERATION_LEG_MISMATCH: "读回的资金操作余额变动对不上，这次资金写入没有生效。",
  FUND_OPERATION_RECEIPT_MISSING: "写入后找不到资金凭证，这次资金写入没有生效。",
  CONFLICTING_FUND_OPERATION_RECEIPT: "同一操作号的资金凭证前后内容不一致，这次资金写入没有生效。",
  MISSING_OR_AMBIGUOUS_WALLET: "找不到唯一的用户钱包，这次资金写入没有生效。",
  INVALID_PRODUCTION_WALLET: "用户钱包不是可用的正式钱包，这次资金写入没有生效。",
  INVALID_WALLET_REVISION: "用户钱包记录校验不通过，这次资金写入没有生效。",
  WRITABLE_FUND_TRANSACTION_REQUIRED: "系统没能开始这次资金写入，这次资金写入没有生效。",
  PHYSICAL_FUND_TRANSACTION_REQUIRED: "系统没能开始这次资金写入，这次资金写入没有生效。",
  PHYSICAL_WRITABLE_FUND_TRANSACTION_REQUIRED: "系统没能开始这次资金写入，这次资金写入没有生效。",
  FUND_TRANSACTION_CONNECTION_FAILED: "系统没能开始这次资金写入，这次资金写入没有生效。",
  UNSUPPORTED_FUND_PROTOCOL: "系统不识别这条资金操作记录的格式，这次资金写入没有生效。",
};

export function getCregisExceptionErrorMessage(code: string | undefined) {
  if (!code) return undefined;
  if (Object.hasOwn(CREGIS_EXCEPTION_LEDGER_ERRORS, code)) return CREGIS_EXCEPTION_LEDGER_ERRORS[code];
  return Object.hasOwn(ADMIN_ERROR_MESSAGES, code) ? ADMIN_ERROR_MESSAGES[code] : undefined;
}

export const CREGIS_EXCEPTION_ERROR_CLASSES = {
  retry: new Set([
    "CREGIS_TRADE_NOT_CONFIRMED", "CREGIS_TRADE_MISSING", "CREGIS_BSC_PROOF_UNAVAILABLE", "CREGIS_TRON_PROOF_UNAVAILABLE",
    "CREGIS_PROVIDER_UNAVAILABLE", "CREGIS_RESPONSE_READ_TIMEOUT", "CREGIS_ERC20_BINDING_PENDING",
    "CREGIS_ADDRESS_OWNER_CHANGED", "CREGIS_CONFLICTING_RECEIPT_PENDING", "CREGIS_ADDRESS_HISTORY_PENDING",
  ]),
  manual: new Set([
    "CREGIS_DELIVERY_INVALID", "CREGIS_DELIVERY_REVERIFY_FAILED", "CREGIS_ADDRESS_UNATTRIBUTED",
    "CREGIS_CHAIN_ADDRESS_UNATTRIBUTED", "CREGIS_DEPOSIT_BEFORE_ALLOCATION", "CREGIS_CHAIN_BEFORE_ALLOCATION",
    "CREGIS_ALLOCATION_ANCHOR_MISMATCH", "CREGIS_DEPOSIT_USER_FROZEN", "CREGIS_WALLET_MISSING", "CREGIS_CHAIN_MISMATCH",
    "CREGIS_CONFIGURATION_INVALID", "CREGIS_REQUEST_INVALID", "CREGIS_NETWORK_UNSUPPORTED", "CREGIS_TXID_INVALID",
    "CREGIS_ADDRESS_INVALID", "CREGIS_BSC_PROOF_INVALID", "CREGIS_TRON_PROOF_INVALID", "CREGIS_RESPONSE_INVALID",
    "CREGIS_NETWORK_SWITCH_MISSING", "CREGIS_CONFIRMATIONS_INVALID", "CREGIS_DEPOSIT_POLICY_SNAPSHOT_MISSING",
  ]),
};

export const CREGIS_MANUAL_OBSERVATION_REASONS = new Set(["TRADE_AMBIGUOUS", "AMOUNT_REQUIRES_REVIEW", "ADDRESS_UNATTRIBUTED", "BEFORE_ALLOCATION"]);
const CREGIS_TERMINAL_OBSERVATION_REASONS = ["PROVIDER_FAILED_HOLD", "PROVIDER_MISMATCH_HOLD", "DISPUTED_RECEIPT"] as const;
export type CregisExceptionHandling = "manual" | "retry" | "internal" | "waiting";
export function cregisExceptionErrorCode(row: ExceptionRow): string | undefined {
  const code = row.lastError ?? row.last_error;
  return typeof code === "string" && code ? code : undefined;
}

export function getCregisDeliveryWaitState(row: ExceptionRow) {
  if (row.waitReason === "AWAITING_CONFIRMATIONS") return "confirmations";
  if (cregisExceptionErrorCode(row)) return "attempted";
  if (row.waitReason === null) return "not-attempted";
  return row.waitReason === undefined ? "field-missing" : "unknown";
}

export function getCregisObservationReason(row: ExceptionRow): string | null | undefined {
  if (typeof row.reason === "string") return row.reason;
  const code = cregisExceptionErrorCode(row);
  if (code && CREGIS_MANUAL_OBSERVATION_REASONS.has(code)) return code;
  if (code === "CREGIS_CHAIN_BEFORE_ALLOCATION" || code === "CREGIS_DEPOSIT_BEFORE_ALLOCATION") return "BEFORE_ALLOCATION";
  if (code === "CREGIS_CHAIN_ADDRESS_UNATTRIBUTED" || code === "CREGIS_ADDRESS_UNATTRIBUTED") return "ADDRESS_UNATTRIBUTED";
  return row.reason === null ? null : undefined;
}

export function getCregisTerminalObservationReason(row: ExceptionRow) {
  if (row.status !== "CHAIN_MISMATCH_HOLD") return undefined;
  const code = cregisExceptionErrorCode(row);
  return CREGIS_TERMINAL_OBSERVATION_REASONS.find(reason => reason === code);
}

export function getCregisFailureWait({ row, pendingOnlyFailure }: Pick<CregisExceptionQueueEntry, "row" | "pendingOnlyFailure">) {
  const since = row.firstFailedAt === undefined && !pendingOnlyFailure ? row.createdAt : row.firstFailedAt;
  return typeof since === "string" ? { kind: "known" as const, since } : { kind: "unknown" as const };
}

export function classifyCregisException(queue: CregisExceptionQueueKey, row: ExceptionRow, hasHeldDeliveryQueue = false): CregisExceptionHandling {
  if (queue === "pendingDeliveries") return "waiting";
  if (queue === "uncertainAddresses") return ["UNKNOWN", "UNATTRIBUTED_HOLD", "RETIRED_HOLD"].includes(String(row.state)) ? "manual" : "waiting";
  if (queue !== "failedDeliveries" && queue !== "providerMissing") return "manual";
  const code = cregisExceptionErrorCode(row);
  if (queue === "providerMissing") {
    if (row.status === "UNATTRIBUTED_HOLD" || row.status === "CHAIN_MISMATCH_HOLD"
        || CREGIS_MANUAL_OBSERVATION_REASONS.has(getCregisObservationReason(row) ?? "")) return "manual";
    if (code === "AWAITING_CONFIRMATIONS" || !code) return "waiting";
  }
  // Older payloads could still report permanent failures in this queue.
  if (queue === "failedDeliveries" && !hasHeldDeliveryQueue && row.attempts === undefined && row.firstFailedAt === undefined
    && row.lastAttemptAt === undefined && row.waitReason === undefined
    && code && CREGIS_EXCEPTION_ERROR_CLASSES.manual.has(code)) return "manual";
  return code && CREGIS_EXCEPTION_ERROR_CLASSES.retry.has(code) ? "retry" : "internal";
}

/** The pending query follows the failed query. Use its explicit current error/wait reason when both contain the delivery. */
function mergeDeliveryQueues(data: CregisExceptions) {
  const failures = new Map(data.failedDeliveries.map(row => [String(row.id), row]));
  const pendingOnlyFailures = new Set<string>();
  const waiting: ExceptionRow[] = [];
  for (const row of data.pendingDeliveries) {
    const id = String(row.id);
    const failure = failures.get(id);
    const wait = getCregisDeliveryWaitState(row);
    if (wait === "attempted") {
      if (!failure) pendingOnlyFailures.add(id);
      failures.set(id, { ...failure, ...row, lastError: cregisExceptionErrorCode(row) });
    } else if (wait === "confirmations" || !failure) {
      failures.delete(id);
      waiting.push(row);
    }
  }
  return { failedDeliveries: [...failures.values()], pendingDeliveries: waiting, pendingOnlyFailures };
}

/** Absent queues have no data or count. Keep one observation and its supplied reason. */
export function getCregisExceptionQueues(data: CregisExceptions): Partial<Record<CregisExceptionQueueKey, CregisExceptionQueue>> {
  const queues: Partial<Record<CregisExceptionQueueKey, CregisExceptionQueue>> = {};
  const unattributed = new Map(data.unattributed.map(row => [String(row.id), row]));
  const observations = new Map(data.providerMissing.map(row => [String(row.id), row]));
  // The two server windows have different ordering. An unattributed hold can arrive only in providerMissing.
  for (const [id, row] of observations) {
    if (row.status === "UNATTRIBUTED_HOLD" && !unattributed.has(id)) unattributed.set(id, row);
  }
  const merged = { ...data, ...mergeDeliveryQueues(data),
    unattributed: [...unattributed].map(([id, row]) => {
      const observation = observations.get(id);
      const reason = (observation && getCregisObservationReason(observation)) ?? getCregisObservationReason(row);
      return reason === undefined ? row : { ...row, reason };
    }),
  };
  for (const queue of CREGIS_EXCEPTION_QUEUE_KEYS) {
    const rows = merged[queue];
    if (rows === undefined) continue;
    const entries = rows
      .filter(row => queue !== "providerMissing" || !unattributed.has(String(row.id)))
      .map(row => {
        const handling = classifyCregisException(queue, row, data.heldDeliveries !== undefined);
        return { key: `${queue}:${row.status === "MATCHED_PRECISION_HOLD" ? "observation:" : ""}${String(row.id)}`,
          queue, row, handling, counted: handling === "manual",
          ...(queue === "failedDeliveries" && merged.pendingOnlyFailures.has(String(row.id)) ? { pendingOnlyFailure: true as const } : {}) };
      });
    const capped = queue === "heldDeliveries" ? data.heldDeliveriesHasMore ?? rows.length >= 50
      : (data[queue]?.length ?? 0) >= 50;
    queues[queue] = { entries, count: entries.filter(entry => entry.counted).length, capped };
  }
  return queues;
}

function normalizedCregisAmount(value: unknown) {
  const text = String(value);
  if (!/^\d+(?:\.\d+)?$/.test(text)) return undefined;
  return text.replace(/^(0+)(?=\d)/, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

/** A callback is never an ownership source. Require one matching, verified observation. */
export function findCregisHeldDeliveryObservation(delivery: ExceptionRow, unattributed: readonly ExceptionRow[]) {
  if (delivery.reason !== "ADDRESS_UNATTRIBUTED" && delivery.reason !== "BEFORE_ALLOCATION") return undefined;
  // B251: an explicit null or an ID outside the loaded window gives no disposition here.
  if (delivery.observationId !== undefined) {
    const id = delivery.observationId;
    return isExceptionId(id) ? unattributed.find(row => String(row.id) === id) : undefined;
  }
  const { txid, address } = delivery;
  const chain = String(delivery.chainId);
  const gross = normalizedCregisAmount(delivery.grossAmount);
  if (typeof txid !== "string" || !txid || typeof address !== "string" || !address || !gross) return undefined;
  const normalizeAddress = (value: string) => chain === "195" ? value : value.toLowerCase();
  const matches = unattributed.filter(row => String(row.chainId) === chain && isExceptionId(String(row.id))
    && Number.isSafeInteger(row.logIndex) && Number(row.logIndex) >= 0
    // Rows that reach the unattributed queue only through providerMissing carry no blockNumber.
    && (row.blockNumber === undefined || Number.isSafeInteger(row.blockNumber) && Number(row.blockNumber) > 0)
    && typeof row.txid === "string" && row.txid.toLowerCase() === txid.toLowerCase()
    && typeof row.address === "string" && normalizeAddress(row.address) === normalizeAddress(address)
    && normalizedCregisAmount(row.rawAmount) === gross);
  return matches.length === 1 ? matches[0] : undefined;
}

export function getCregisHoldReasonState({ holdReason }: CregisHoldFields) {
  return holdReason === undefined ? "field-missing" : holdReason === null ? "no-recorded-reason" : "recorded";
}

export function getCregisHeldDepositDisposition(row: CregisHoldFields & { status?: unknown }) {
  const account = row.userStatus === "ACTIVE" ? "active" : row.userStatus === "FROZEN" ? "frozen"
    : row.userStatus === "DISABLED" || row.userStatus === "CLOSED" ? "closed"
    : row.userStatus == null ? "unread" : "unavailable";
  const reviewHold = row.status === "REVIEW_HOLD";
  const dustHold = row.status === "DUST_HOLD";
  const accountOrAllocationHold = reviewHold && (row.holdReason === "USER_NOT_ACTIVE" || row.holdReason === "WALLET_MISSING"
    || row.holdReason === "ALLOCATION_ANCHOR_MISMATCH");
  const creditBlocked = account !== "active" && (row.userStatus != null || row.holdReason === "USER_NOT_ACTIVE");
  return {
    account, holdReasonState: getCregisHoldReasonState(row), creditBlocked,
    reviewEvidenceBlock: creditBlocked ? "USER_NOT_ACTIVE" as const : undefined,
    allocationAnchorRequiresVerification: reviewHold && row.holdReason === "ALLOCATION_ANCHOR_MISMATCH",
    reviewCredit: reviewHold && !creditBlocked,
    lowAmountCredit: (dustHold || accountOrAllocationHold) && !creditBlocked,
    refundOrigin: dustHold || accountOrAllocationHold,
  };
}

export function findCregisPendingReviewCase(cases: readonly ExceptionRow[], cid: string, eventId?: string) {
  return cases.find(row => (row.status === "MAKER_DONE" || row.status == null) && row.id != null
    && (eventId && row.eventId != null ? String(row.eventId) === eventId : String(row.cid) === cid));
}

export function isCregisRefundInProgress(row: ExceptionRecord) {
  return ["MAKER_DONE", "PROPOSED", "APPROVED", "SUBMITTING", "UNKNOWN", "SENT", "FAILED_NO_TRANSFER"].includes(String(row.state ?? row.status));
}

export function findCregisEventRefund(cases: readonly ExceptionRecord[], eventId: string) {
  return cases.find(row => row.sourceType === "EVENT" && row.sourceId === eventId && isCregisRefundInProgress(row));
}

export type CregisReviewCreditBlock =
  | "USER_NOT_ACTIVE" | "REFUND_IN_PROGRESS" | "STATUS_UNREAD" | "PROVIDER_DISABLED"
  | "RISK_GATE_BLOCKED" | "CREDIT_CONFIG_OFF" | "CREDIT_SWITCH_OFF" | "RISK_GATE_NOT_READY" | "NETWORK_DEPOSIT_OFF";
type CregisReviewCreditAvailability = { canReview: true; reason?: never } | { canReview: false; reason: CregisReviewCreditBlock };

export function getCregisReviewCreditAvailability(
  report: CregisExceptions | null,
  network?: FundsNetwork | null,
  held?: CregisHoldFields,
  refundInProgress = false,
): CregisReviewCreditAvailability {
  if (held && getCregisHeldDepositDisposition(held).creditBlocked) {
    return { canReview: false, reason: "USER_NOT_ACTIVE" };
  }
  if (refundInProgress) return { canReview: false, reason: "REFUND_IN_PROGRESS" };
  if (!report) return { canReview: false, reason: "STATUS_UNREAD" };
  if (report.mode.toUpperCase() !== "PROVIDER") return { canReview: false, reason: "PROVIDER_DISABLED" };
  const gate = report.provisionGate;
  if (gate.state === "BLOCKED") return { canReview: false, reason: "RISK_GATE_BLOCKED" };
  if (!report.depositCreditEnabled) return { canReview: false, reason: "CREDIT_CONFIG_OFF" };
  if (!gate.creditEnabled) return { canReview: false, reason: "CREDIT_SWITCH_OFF" };
  if (gate.state !== "IDLE") return { canReview: false, reason: "RISK_GATE_NOT_READY" };
  if (report.networkSwitches?.find(row => row.network === network)?.depositEnabled === false) {
    return { canReview: false, reason: "NETWORK_DEPOSIT_OFF" };
  }
  return { canReview: true };
}

export function parseExceptionUserRows(value: unknown): ExceptionRow[] {
  const invalid = () => { throw new Error("收到的数据不完整，已停止显示"); };
  if (!Array.isArray(value)) return invalid();
  return value.map(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return invalid();
    const row = exceptionMakerRecord(item);
    return exceptionCustomer(row, "userId", invalid, "mark-unreadable");
  });
}

/** B295 历史人工结案可能超过现行粉尘门槛，金额只校验非负十进制文本。 */
export async function fetchD1CregisDustRecords(
  { network, from, to }: { network: FundsNetwork | ""; from: string; to: string },
  cursor: string | null = null,
  signal?: AbortSignal,
) {
  const query = new URLSearchParams();
  if (network) query.set("network", network);
  if (from) query.set("from", from);
  if (to) query.set("to", to);
  if (cursor !== null) query.set("cursor", cursor);
  const page = await financeAdminRequest<unknown>(`/cregis/dust-records${query.size ? `?${query}` : ""}`, { signal });
  const invalid = (): never => { throw new Error("收到的数据不完整，已停止显示"); };
  if (!page || typeof page !== "object" || Array.isArray(page)) return invalid();
  const { items, nextCursor } = page as Record<string, unknown>;
  if (!Array.isArray(items) || (nextCursor !== null && (typeof nextCursor !== "string"
    || !nextCursor.trim() || nextCursor === cursor || !items.length))) return invalid();

  const records = items.map((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return invalid();
    const { observationId, network: chain, txid, logIndex, address, userId, fromAddress,
      rawAmount, observedAt, result, closedAt } = item as Record<string, unknown>;
    if (!isExceptionId(observationId) || (userId !== null && !isExceptionId(userId))
      || (chain !== "BEP20" && chain !== "ERC20" && chain !== "TRC20") || (network && chain !== network)
      || typeof txid !== "string" || !txid.trim() || typeof address !== "string" || !address.trim()
      || typeof logIndex !== "number" || !Number.isSafeInteger(logIndex) || logIndex < 0
      || (fromAddress !== null && (typeof fromAddress !== "string" || !fromAddress.trim()))
      || typeof rawAmount !== "string" || !/^\d+(?:\.\d+)?$/.test(rawAmount)
      || (result !== "AUTO_CLOSED" && result !== "MANUAL_CLOSED")
      || typeof observedAt !== "string" || !Number.isFinite(parseBusinessTime(observedAt))
      || typeof closedAt !== "string" || !Number.isFinite(parseBusinessTime(closedAt))) return invalid();
    return { observationId, network: chain, txid, logIndex, address, userId, fromAddress,
      rawAmount, observedAt, result, closedAt,
      d1User: parseCregisUser(item as Record<string, unknown>, userId, invalid, "mark-unreadable") } as const;
  });
  return { items: records, nextCursor };
}

/** B283 的链上观察没有 CID。用观察号作队列键，原始金额不能经过入账精度转换。 */
function parseDustObservations(value: unknown): DustObservation[] {
  const chain = { BEP20: "2510", ERC20: "60", TRC20: "195" };
  return parseExceptionUserRows(value).map(row => {
    const { observationId, chainId, network, txid, logIndex, address, userId, rawAmount, status, holdReason, observedAt } = row;
    if (!isExceptionId(observationId) || !isExceptionId(userId) || status !== "DUST_HOLD"
      || (network !== "BEP20" && network !== "ERC20" && network !== "TRC20") || chainId !== chain[network]
      || typeof txid !== "string" || !txid.trim() || typeof address !== "string" || !address.trim()
      || typeof logIndex !== "number" || !Number.isSafeInteger(logIndex) || logIndex < 0
      || typeof rawAmount !== "string" || !/^\d+(?:\.\d+)?$/.test(rawAmount)
      || typeof holdReason !== "string" || !holdReason.trim()
      || typeof observedAt !== "string" || !Number.isFinite(parseBusinessTime(observedAt))) {
      throw new Error("收到的数据不完整，已停止显示");
    }
    return { id: observationId, observationId, chainId, network, txid, logIndex, address, userId, d1User: row.d1User,
      rawAmount, status, holdReason, observedAt, createdAt: observedAt };
  });
}

export function parseExceptions(value: unknown): CregisExceptions {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("USDT 资金状态加载不完整，请刷新后再试");
  const row = value as Record<string, unknown>;
  const gate = row.provisionGate as Record<string, unknown> | undefined;
  if (typeof row.mode !== "string" || typeof row.depositEnabled !== "boolean"
      || typeof row.depositCreditEnabled !== "boolean" || !gate || typeof gate.state !== "string"
      || EXCEPTION_QUEUES.some((key) => key !== "dustObservations" && !Array.isArray(row[key]))) throw new Error("USDT 资金状态加载不完整，请刷新后再试");
  const flags = [gate.assignEnabled, gate.creditEnabled, gate.payoutEnabled];
  const unavailableGate = ["DISABLED", "MISSING"].includes(gate.state as string)
    && flags.every((flag) => flag === undefined);
  if (!unavailableGate && !flags
      .every((flag) => flag === true || flag === false || flag === 0 || flag === 1)) {
    throw new Error("USDT 资金开关状态加载不完整，请刷新后再试");
  }
  if (row.providerPayout !== undefined) {
    const payout = row.providerPayout as Record<string, unknown> | null;
    if (!payout || typeof payout !== "object" || Array.isArray(payout)
        || typeof payout.configured !== "boolean" || typeof payout.enabled !== "boolean"
        || !(payout.disabledReason === null || (typeof payout.disabledReason === "string" && payout.disabledReason.length > 0))
        || (payout.enabled && (!payout.configured || payout.disabledReason !== null || !gate.payoutEnabled))) {
      throw new Error("链上出款状态加载不完整，请刷新后再试");
    }
  }
  if (row.networkCapabilities !== undefined && (!Array.isArray(row.networkCapabilities)
      || row.networkCapabilities.some((capability, index, all) => !capability || !FUNDS_NETWORKS.includes(capability.network)
        || all.findIndex(item => item.network === capability.network) !== index
        || typeof capability.configured !== "boolean" || typeof capability.enabled !== "boolean"
        || !(capability.disabledReason === null || typeof capability.disabledReason === "string")
        || capability.enabled && (!capability.configured || capability.disabledReason !== null || !gate.payoutEnabled)))) {
    throw new Error("各网络出款状态加载不完整，请刷新后再试");
  }
  if (row.networkSwitches !== undefined && (!Array.isArray(row.networkSwitches) || ![2, 3].includes(row.networkSwitches.length)
      || !["BEP20", "ERC20"].every(network => (row.networkSwitches as NetworkSwitch[]).some(item => item?.network === network))
      || row.networkSwitches.some((item, index, all) => !item || !FUNDS_NETWORKS.includes(item.network)
        || all.findIndex(other => other.network === item.network) !== index || !Number.isSafeInteger(item.version) || item.version < 0
        || [item.depositEnabled, item.depositAvailable, item.addressAvailable].some(value => typeof value !== "boolean")
        || [item.depositDisabledReason].some(value => value !== null && (typeof value !== "string" || !value))
        || item.depositAvailable !== (item.depositDisabledReason === null)
        || item.depositAvailable && !item.depositEnabled)))
    throw new Error("分网络资金开关加载不完整，请刷新后再试");
  for (const pool of [row.addressPool, ...(row.addressPools ? Object.values(row.addressPools as Record<string, AddressPool>) : [])].filter(value => value !== undefined) as AddressPool[]) {
    if (!pool || typeof pool.available !== "boolean" || [pool.total, pool.unassigned, pool.assigned, pool.verifying, pool.unknown, pool.limit]
      .some((count) => !Number.isSafeInteger(count) || count < 0)
      || (pool.limit > 0 && pool.total > pool.limit)
      || pool.unassigned + pool.assigned + pool.verifying + pool.unknown > pool.total) {
      throw new Error("地址池状态加载不完整，请刷新后再试");
    }
  }
  const data = value as CregisExceptions;
  if (data.switchCases !== undefined && !Array.isArray(data.switchCases)) {
    throw new Error("收到的数据不完整，已停止显示");
  }
  return {
    ...data,
    // 后端的三个开关可能是 0/1：在这里统一成真假，页面里的 `a && b && <提示/>` 不会把 0 当文字画出来。
    provisionGate: { ...data.provisionGate, ...readCregisGateSources(gate),
      ...(unavailableGate ? {} : { assignEnabled: !!gate.assignEnabled, creditEnabled: !!gate.creditEnabled, payoutEnabled: !!gate.payoutEnabled }) },
    networkSwitches: data.networkSwitches?.map(network => ({ ...network, emergencyReason: readCregisSwitchReason(network.emergencyReason) })),
    uncertainAddresses: parseExceptionUserRows(data.uncertainAddresses),
    heldDeposits: parseExceptionUserRows(data.heldDeposits).map(row => ({ ...row, ...readCregisHoldFields(row) })),
    dustObservations: Object.hasOwn(row, "dustObservations") ? parseDustObservations(row.dustObservations) : [],
    failedDeliveries: data.failedDeliveries.map(value => {
      const row = exceptionObject(value);
      return { ...row, ...readCregisRetryFields(row) };
    }),
    ...readCregisHeldDeliveryPage(row),
    pendingDeliveries: data.pendingDeliveries.map(value => {
      const row = exceptionObject(value);
      return { ...row, ...readCregisWaitReason(row) };
    }),
    providerMissing: data.providerMissing.map(value => {
      const row = exceptionObject(value);
      return { ...row, ...readCregisRetryFields(row), ...readCregisObservationReason(row) };
    }),
    ...(data.reviewCases === undefined ? {} : { reviewCases: parseExceptionUserRows(data.reviewCases) }),
    ...(data.switchCases === undefined ? {} : { switchCases: data.switchCases.map(exceptionMakerRecord) }),
  };
}

type CregisHeldDeliveryPage = Pick<CregisExceptions, "heldDeliveries" | "heldDeliveriesHasMore" | "heldDeliveriesNextBeforeId">;

export function readCregisHeldDeliveryPage(row: ExceptionRecord): CregisHeldDeliveryPage {
  if (row.heldDeliveries === undefined && row.heldDeliveriesHasMore === undefined && row.heldDeliveriesNextBeforeId === undefined) return {};
  const heldDeliveries = readCregisHeldDeliveries(row.heldDeliveries);
  const { heldDeliveriesHasMore, heldDeliveriesNextBeforeId } = row;
  if (heldDeliveriesHasMore === undefined && heldDeliveriesNextBeforeId === undefined) return { heldDeliveries };
  if (typeof heldDeliveriesHasMore !== "boolean" || typeof heldDeliveriesNextBeforeId !== "string" || (heldDeliveriesHasMore
    ? !isExceptionId(heldDeliveriesNextBeforeId) || heldDeliveriesNextBeforeId !== String(heldDeliveries.at(-1)?.id)
    : heldDeliveriesNextBeforeId !== "0")) throw new Error("USDT 资金状态加载不完整，请刷新后再试");
  return { heldDeliveries, heldDeliveriesHasMore, heldDeliveriesNextBeforeId };
}

export async function loadCregisHeldDeliveriesPage(current: CregisExceptions, signal?: AbortSignal): Promise<CregisExceptions> {
  const cursor = current.heldDeliveriesNextBeforeId;
  if (current.heldDeliveriesHasMore !== true || !isExceptionId(cursor)) return current;
  const authEpoch = adminAuthLifecycleEpoch();
  const response = await financeAdminRequest<unknown>(`/cregis/exceptions?heldBeforeId=${cursor}`, { bankManualAuthEpoch: authEpoch, signal });
  const page = readCregisHeldDeliveryPage(exceptionObject(response));
  if (!page.heldDeliveries || page.heldDeliveriesHasMore === undefined || page.heldDeliveriesNextBeforeId === undefined
    || page.heldDeliveriesHasMore && BigInt(page.heldDeliveriesNextBeforeId) >= BigInt(cursor))
    throw new Error("USDT 资金状态加载不完整，请刷新后再试");
  const seen = new Set(current.heldDeliveries?.map(row => String(row.id)));
  const added = page.heldDeliveries.filter(row => {
    const id = String(row.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return { ...current, ...page, heldDeliveries: [...(current.heldDeliveries ?? []), ...added] };
}
