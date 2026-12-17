"use client";

import { useListSize, usePagerSnapshot } from "@/app/components/rd/use-list-size";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, BellRing, Clock, Coins, FileSearch, Inbox, Power, RefreshCw, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import {
  AdminIdentityCell, BlockState, Button, Cell, ConfigList, ConfigRow, Decision, Drawer, Explain, Fact, Facts, Fold, Input, IrreversibleTag, JudgmentPoints, KeyValues, MoreMenu, Notice,
  PageTabs, Panel, Select, StatusTag, Table, TableLoading, TableMessage, Td, Th, Tr, useTabIds, FilterBar, FilterField, Change, ListTime,
} from "@/app/components/rd";
import { ScopeAdvisorField, ScopeDateField, scopeChips, scopeDateProblem, useAdvisorScope, useScopeFilter, type AdvisorOptionsState } from "../advisor-scope";
import type { StateTone } from "@/app/components/rd";
import { D1_COMMAND_EXPIRED_TEXT, DRequestError, canManageCregisExceptions, d1CommandReplayable, d1PendingObjectReason, d1ReceiptCommandRecoveryState, readD1CregisCommandResult, listD1RejectedReviewCommands, fetchD1CregisDeposits, financeAdminRequest, isDepositAmount, listD1PendingCommands, listD1PendingCregisSwitchCommands, releaseD1PendingCommand, retryD1PendingCommand, retryD1PendingCregisSwitchCommand, type D1CregisDepositPage as DepositPage, type D1CregisDepositRow as DepositRow, type D1PendingCommand, type D1RelatedObject, type D1ReviewReceipt } from "@/lib/admin/d-client";
import { adminAuthLifecycleEpoch, AdminAuthEpochChangedError } from "@/lib/admin/auth-lifecycle";
import { useReach } from "@/lib/nav/use-reach";
import { financeChannelHref } from "@/lib/nav/finance-channel-link";
import Link from "next/link";
import { ADMIN_ERROR_MESSAGES, displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { ConfirmReadConflict } from "@/lib/admin/h-conflict-review";
import { formatBusinessTimeCompact, parseBusinessTime } from "@/lib/admin/business-time";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { parseAdminIdentity, type AdminIdentity } from "@/lib/admin/admin-identity";
import { exceptionId, exceptionObject, getCregisUser, isExceptionId, parseCregisUser, parseCregisMakerName } from "@/lib/admin/cregis-exceptions";
import { PREPARATION_STATE } from "@/lib/admin/cregis-funds-preparation";
import { cregisTrc20ReplayBlock, needsCregisReplayTarget, trc20ReplayReason, TRC20_CLOSED } from "@/lib/admin/trc20-closed";
import { recoveryNext } from "@/lib/admin/recovery-next";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import type { OperatorBriefKind } from "../design-kit";
import type { DCtx } from "./types";
import { cregisExceptionReader } from "./cregis-recovery";
import { CregisExceptionOperations, type ClaimSource, type RecoveredChallenge } from "./cregis-exceptions";
import { CregisFundsPreparation, readPreparationPlans } from "./cregis-funds-preparation";
import { CregisAutoForward } from "./cregis-auto-forward";
import { AUTO_ERRORS } from "@/lib/admin/cregis-auto-forward";
import { CregisPoolPolicy } from "./cregis-pool-policy";
import { settledText } from "../fund-command-check";
import { CregisDepositPolicy, type DepositProposalActivity } from "./cregis-deposit-policy";
import { CregisDustRecords } from "./cregis-dust-records";
import { usePageRead } from "../use-page-read";
import { useD1Opened, D1ErrorInfo, D1MakerInline, LongValue, PendingNotices, withD1Recovery, longText, SwitchTag, countText, d1MakerLabel, d1MakerText, catAmount, fixedCatAmount, useD1Params, usdt, writeParams, zoneLabel, type D1Activity, type D1Count, type D1PendingItem } from "./d1-shared";
import { DListBand } from "./d-list-band";
import { formatFixedAmount } from "./d-amount";
import { amountDisplay } from "@/lib/format";
import { D1AdvisorCell, D1AdvisorTh, D1UserBlock, D1UserCell, D1UserText, useAdvisorColumn } from "./d1-user";
import { CustomerFilterField, withCustomerNotice } from "../customer-cell";
import { parseCustomerPhoneFields } from "@/lib/admin/customer-phone";
import { customerFilterChip, useCustomerFilter } from "@/lib/admin/use-customer-filter";
import { parseExceptionUserRows, parseExceptions, FUNDS_NETWORKS, availabilityText, findCregisEventRefund, findCregisHeldDeliveryObservation, findCregisPendingReviewCase, getCregisExceptionQueues, getCregisReviewCreditAvailability,
  getCregisFailureWait, getCregisTerminalObservationReason,
  cregisExceptionErrorCode, getCregisDeliveryWaitState, getCregisExceptionErrorMessage, getCregisHeldDepositDisposition, getCregisHoldReasonState, loadCregisHeldDeliveriesPage,
  type AddressPool, type CregisExceptionQueueEntry, type CregisExceptionQueueKey, type CregisExceptions, type CregisReviewCreditBlock, type ExceptionRecord, type ExceptionRow, type FundsNetwork, type NetworkFields,
} from "@/lib/admin/cregis-exceptions";
import { useD1UserDetailHref } from "@/lib/nav/use-d1-user-detail-href";

type AddressOutcome = "NO_ADDRESS" | "ADDRESS_CREATED";
type AddressResolution = {
  eligible: boolean;
  proposal: {
    caseId?: string;
    status?: "MAKER_DONE" | "RESOLVED" | "REJECTED";
    outcome?: AddressOutcome;
    makerId?: string;
    makerName?: string | null;
    makerIdentity?: AdminIdentity | null;
    checkerId?: string;
    confirmedAddress?: string;
    evidenceReference?: string;
    makerReason?: string;
    checkerReason?: string;
  };
};

function parseAddressResolution(value: unknown): AddressResolution {
  const invalid = () => { throw new Error("收到的数据不完整，已停止显示"); };
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
  const row = value as Record<string, unknown>;
  const proposal = row.proposal;
  if (typeof row.eligible !== "boolean" || !proposal || typeof proposal !== "object" || Array.isArray(proposal)) return invalid();
  const { makerName: rawName, ...record } = proposal as Record<string, unknown>;
  const makerName = parseCregisMakerName(rawName, invalid);
  return { eligible: row.eligible, proposal: { ...record, makerIdentity: parseAdminIdentity(record.makerIdentity), ...(makerName === undefined ? {} : { makerName }) } };
}

const ADDRESS_OUTCOME_LABEL = { NO_ADDRESS: "确认未建成", ADDRESS_CREATED: "确认已建成" };
const ADDRESS_RESOLUTION_LABEL = { MAKER_DONE: "待复核", RESOLVED: "已结案", REJECTED: "已拒绝" };

function cregisSubmissionText(path: string, result: unknown) {
  if (!path.startsWith("/cregis/address-resolutions/") || !result || typeof result !== "object") return "已提交";
  const { caseId, status } = result as Record<string, unknown>;
  if (!isExceptionId(caseId)) return "已提交";
  if (status === "MAKER_DONE") return `已提交，等待审批后执行（结案单 #${caseId}）`;
  if (status === "RESOLVED" || status === "REJECTED") return `结案单 #${caseId} ${ADDRESS_RESOLUTION_LABEL[status]}`;
  return `已提交（结案单 #${caseId}）`;
}
/** 原键回查确认被后台拒绝的复核：原理由和原决定带回抽屉，人重新核对后再确认（OP-93 第 5 条）。 */
type ReviewDraft = { label: string; refusal: string; reason: string; decision?: "APPROVE" | "REJECT" };
type ReviewTarget = { cid: string; network?: FundsNetwork | null; lowAmount?: boolean; sourceId?: string; observationId?: string; caseRow?: ExceptionRow; draft?: ReviewDraft };
const LOW_AMOUNT_REVIEW_LABEL = "低额充值人工入账";
type ReviewLookupSource =
  | { kind: "exception-row" | "exception-drawer"; entryKey: string }
  | { kind: "rejected-proposal"; rowKey: string }
  | { kind: "manual" | "low-amount" };
type ReviewLookupRequest = { target: ReviewTarget; source: ReviewLookupSource };
type ReviewLookupState = ReviewLookupRequest & ({ status: "searching" } | { status: "failed"; message: string });
type QueueKey = CregisExceptionQueueKey;
export const DUST_LABEL = "链上粉尘待结案";
export const DUST_EXPLANATION = "这笔 USDT 转入了用户的充值地址，但小数位超出对账精度，或是按旧规则挂起的低额转入，系统没有入账，也没有关闭充提。低于 0.01 USDT 的粉尘现在自动结案，不会出现在这里。核对链上记录后可以不入账结案。";
const DUST_CLOSE = "不入账结案";
const DUST_EFFECT = "结案后这笔不进入用户钱包，不产生账本流水，只留审计记录。结案后不能撤回。";
const DUST_SUCCESS = "已结案，这笔不入账";
const DUST_NOT_EXECUTED = "原操作没有生效，原理由已保留，请核对后再提交。";
const DUST_NOT_LISTED = "这次结案没有执行。这笔记录已不在待结案列表，刷新后核对；需要时查看操作记录。";
const QUEUES: Array<[QueueKey, string]> = [
  ["uncertainAddresses", "新地址待核对"],
  ["heldDeposits", "入金待人工处理"],
  ["dustObservations", DUST_LABEL],
  ["failedDeliveries", "回调处理失败"],
  ["heldDeliveries", "回调已挂起"],
  ["pendingDeliveries", "待处理的回调"],
  ["unattributed", "未归属链上入金"],
  ["providerMissing", "收款服务缺单 / 链上待核对"],
];
const REVIEW_CASE_PAGE_SIZE = 50;

/**
 * 异常表状态的颜色：一表都是待处理时默认灰字加时钟，颜色留给例外（VS-21）。失败红、结果未知橙、系统处理中蓝（VS-20、DT-13）。
 */
function entryTag(entry: { queue: QueueKey; counted: boolean; row: ExceptionRow }, label: string) {
  if (!entry.counted) return <StatusTag tone="progress">系统处理中</StatusTag>;
  if (entry.queue === "failedDeliveries") return <StatusTag tone="danger" icon={XCircle}>{label}</StatusTag>;
  if (String(entry.row.state ?? entry.row.status) === "UNKNOWN") return <StatusTag tone="warn">{label}</StatusTag>;
  return <StatusTag tone="neutral" icon={Clock}>{label}</StatusTag>;
}
const poolOf = (data: CregisExceptions, network: FundsNetwork) => data.addressPools?.[network] ?? (network === "BEP20" ? data.addressPool : undefined);

/** TRC20 要后端返回它的充值开关才算配置好；BEP20、ERC20 一直有。 */
const networkConfigured = (data: CregisExceptions, network: FundsNetwork) => network !== "TRC20" || data.networkSwitches?.some(row => row.network === network) === true;

/** 补充收款地址为什么不能点，写第一条不满足的（D1 第五节）。 */
function provisionBlock(data: CregisExceptions, network: FundsNetwork): string | undefined {
  const pool = poolOf(data, network);
  if (network === "TRC20") return TRC20_CLOSED;
  if (data.mode !== "PROVIDER") return "未接入收款服务";
  if (data.provisionGate.state !== "IDLE") return "新地址分配已停止";
  if (!data.provisionGate.assignEnabled) return "地址分配已关闭";
  if (pool?.available !== true) return "这个网络未开放";
  if (!networkConfigured(data, network)) return "这个网络尚未配置";
  if (pool.limit > 0 && pool.total >= pool.limit) return "已到总量上限";
  if (pool.verifying > 0) return "有地址在核对，等核对完";
  if (pool.unknown > 0) return "有地址待核查，先处理异常";
  return undefined;
}

/** 出款能力在值列只写状态，原因进名称旁的问号，1024 下也一行（DP-06、视觉复查必须改 15）。 */
function payoutCapabilityState(data: CregisExceptions): { value: string; note: string } {
  const capability = data.providerPayout;
  if (!capability) return { value: "待核实", note: "链上出款能力尚未确认，请刷新核对；当前不能开启" };
  if (capability.enabled) return { value: "已启用", note: "提现仍须通过原有资格、审核与链上确认" };
  switch (capability.disabledReason) {
    case "NOT_CONFIGURED": return { value: "未就绪", note: "链上出款接入尚未就绪，当前不能开启" };
    case "SWITCH_OFF": return { value: "已关闭", note: "开启须由另一位管理员复核" };
    case "RISK_HOLD": return { value: "风险暂停", note: "请先查看异常和告警" };
    case "RECONCILIATION_REQUIRED": return { value: "待对账", note: "需要先完成资金对账，请核对对账结果" };
    default: return { value: "待核实", note: "请刷新后再试；当前不能开启" };
  }
}

function payoutCapabilityText(data: CregisExceptions): string {
  const capability = data.providerPayout;
  if (!capability) return "链上出款能力尚未确认，请刷新核对；当前不能开启。";
  if (capability.enabled) return "链上出款能力已启用，提现仍须通过原有资格、审核与链上确认。";
  switch (capability.disabledReason) {
    case "NOT_CONFIGURED": return "链上出款接入尚未就绪，当前不能开启。";
    case "SWITCH_OFF": return "链上出款开关已关闭；开启须由另一位管理员复核。";
    case "RISK_HOLD": return "链上出款因风险暂停，请先查看异常和告警。";
    case "RECONCILIATION_REQUIRED": return "链上出款需要先完成资金对账，请核对对账结果。";
    default: return "链上出款能力待核实，请刷新后再试；当前不能开启。";
  }
}

const onOff = (value: unknown, unknownText = "保持现值") => value === true || value === 1 ? "开" : value === false || value === 0 ? "关" : unknownText;
const MODE_TEXT: Record<string, string> = { PROVIDER: "已接入收款服务", provider: "已接入收款服务", MOCK: "模拟模式", DISABLED: "未接入" };
const ALERT_KIND: Record<string, string> = {
  PROVIDER_ORPHAN: "入金归属待核实", PLATFORM_ORPHAN: "收款服务记录未匹配", UNRESOLVED_EXPOSURE: "待处理资金过多",
  MANUAL_EMERGENCY_OFF: "管理员紧急停用", CREGIS_SWITCH_EMERGENCY_OFF: "紧急停用", REFUND_LATE_EVIDENCE: "退款后链上证据又变化", AUTO_FORWARD_UNKNOWN: "自动资金流程结果未知",
  DEPOSIT_CONFLICT: "充值核对异常", DIRECT_CONFLICT: "订单付款核对异常", ADDRESS_INTEGRITY: "收款地址核验异常",
};

// 对账也会复查已入账的交易。不能复用回调挂起时的「本次没有入账」。
const CONFLICT_REASON: Record<string, string> = {
  CHAIN_MISMATCH_HOLD: "链上交易核验未通过，需人工复核。",
  PROVIDER_MISMATCH_HOLD: "收款服务返回的交易记录不一致，需人工复核。",
  PROVIDER_FAILED_HOLD: "收款服务报告交易失败，请核对链上结果。",
  PROVIDER_CONFLICT_HOLD: "收款服务的记录与已有记录不一致，需人工复核。",
  TRADE_AMBIGUOUS: "无法确定对应的转账记录，需人工复核。",
  AMOUNT_PRECISION_EXCEEDED: "付款金额的小数位数超出支持范围，需人工复核。",
  CHAIN_REORG: "链上交易所在的区块发生变化，需重新核对。",
};

function AlertType({ row }: { row: ExceptionRow }) {
  const kind = text(row.kind);
  const evidence = text(row.evidence);
  const title = Object.hasOwn(ALERT_KIND, kind) ? ALERT_KIND[kind] : "其他告警";
  const deposit = kind === "DEPOSIT_CONFLICT";
  const direct = kind === "DIRECT_CONFLICT";
  const reason = evidence.split(/[,@]/, 1)[0].trim();
  const cid = evidence.match(/(?:^|,)\s*cid=(\d+)(?:,|$)/)?.[1];
  const intent = evidence.match(/(?:^|,)\s*intent=([\w-]+)(?:,|$)/)?.[1];
  let explanation: ReactNode = <p>{title}。请按告警对象和时间核对相关记录，原因不明时联系值班人员。</p>;
  if (deposit || direct) {
    // Only show the backend's Chinese comparison, never raw provider or RPC messages.
    const detail = deposit ? evidence.match(/^[A-Z_]+,cid=\d+,detail=(.+)$/)?.[1] : undefined;
    const comparison = detail && /^[\u3400-\u9fff0-9，。 .]+$/.test(detail.replace(/[a-zA-Z0-9]{6}…[a-zA-Z0-9]{6}/g, ""))
      ? detail : undefined;
    explanation = <>
      {comparison ? <p>{comparison}请人工复核。</p> :
        <p>{deposit ? "充值记录存在冲突" : "订单付款记录存在冲突"}。{Object.hasOwn(CONFLICT_REASON, reason) ? CONFLICT_REASON[reason] : "具体原因待核对。"}</p>}
      {deposit && !comparison && <p>当时未记录具体差异。</p>}
      {deposit && cid && <p>充值编号 {cid}</p>}
      {direct && intent && <p>付款单号 {intent}</p>}
      <p>{deposit ? "请先核对收款记录，再到「异常处理」查看对应的入金记录或重组事件。" : "请到「订单付款」核对付款单和到账记录。"}</p>
    </>;
  } else if (kind === "PROVIDER_ORPHAN" || kind === "PLATFORM_ORPHAN") {
    const observation = evidence.match(/^observation=(\d+)$/)?.[1];
    explanation = <>
      <p>{reason === "BEFORE_ALLOCATION" ? "款项在分配收款地址前转入，请核对付款单和转账时间。" : "请对照收款服务记录和链上转账，核实收款地址、金额与归属。"}</p>
      {cid && <p>充值编号 {cid}</p>}
      {intent && <p>付款单号 {intent}</p>}
      {observation && <p>链上记录编号 {observation}</p>}
    </>;
  } else if (kind === "AUTO_FORWARD_UNKNOWN") {
    const task = evidence.match(/"taskId"\s*:\s*"?(\d+)/)?.[1];
    const error = evidence.match(/"reason"\s*:\s*"([^"]+)"/)?.[1];
    explanation = <>
      <p>{error && Object.hasOwn(AUTO_ERRORS, error) ? AUTO_ERRORS[error] : "请到「归集与转入」核对原任务，勿重复发送。"}</p>
      {task && <p>任务编号 {task}</p>}
    </>;
  }
  return <>{title}<D1ErrorInfo label="告警证据" explanation={explanation}
    raw={<><p>类型编号 {kind}</p><p>原始证据 {evidence}</p></>} /></>;
}

function ReconcileResult({ row }: { row: ExceptionRow }) {
  const code = row.failureCode ? text(row.failureCode) : "";
  const message = code ? getCregisExceptionErrorMessage(code) ?? "对账未完成，请联系值班人员核对原因。" : undefined;
  return <Cell main={<>
    <StatusTag tone={row.status === "COMPLETE" ? "ok" : row.status === "RUNNING" ? "progress" : "warn"}>{cregisStateText(row.status)}</StatusTag>
    {message && <D1ErrorInfo label="对账失败说明" explanation={message} raw={`失败码 ${code}`} />}
  </>} sub={message} title={message} />;
}

/** 挂起的充值在异常表和收款记录表用同一个名字，和 C2 用户操作页一致（TX-32、DT-14）。 */
const HOLD_STATE_TEXT: Record<string, string> = { DUST_HOLD: "低额充值待处理", REVIEW_HOLD: "待人工复核", MATCHED_PRECISION_HOLD: "已核对，待入账", REORG_INVESTIGATING: "链重组调查中", PROVIDER_CONFLICT_HOLD: "收款服务与链上记录冲突待处理" };
/** 不认识的状态写「状态未知」；「状态」列和字段里传「未知」（TX-32、TX-40）。 */
const cregisStateText = (value: unknown, unknown = "状态未知") => ({ IDLE: "暂无地址在创建", BUSY: "正在创建地址", BLOCKED: "风险暂停", DISABLED: "未接入收款服务", MISSING: "开关设置缺失", UNKNOWN: "创建结果待核实", PROVISIONING: "地址创建中", VERIFYING: "地址核对中", UNATTRIBUTED_HOLD: "未归属充值待处理", RETIRED_HOLD: "停用地址充值待处理", ...HOLD_STATE_TEXT, PROVIDER_MISSING: "收款服务缺单待核对", CHAIN_MISMATCH_HOLD: "链上记录不符待核对", RUNNING: "对账中", COMPLETE: "完整对账完成", INCOMPLETE: "对账未完成", MAKER_DONE: "待另一位管理员复核", RESOLVED: "复核处理完成", REJECTED: "已驳回" } as Record<string,string>)[String(value)] ?? unknown;
const SEVERITY: Record<string, [string, StateTone]> = { P0: ["紧急", "danger"], P1: ["严重", "danger"], P2: ["警告", "warn"], P3: ["提示", "neutral"] };
function rowNetwork(row: NetworkFields): FundsNetwork | null {
  if (row.network === "BEP20" || row.network === "ERC20" || row.network === "TRC20") return row.network;
  if (row.network !== undefined && row.network !== null) return null;
  const chain = row.chainId ?? row.chain_id;
  return chain == null ? "BEP20" : chain === "60" || chain === 60 ? "ERC20" : chain === "2510" || chain === 2510 ? "BEP20" : chain === "195" || chain === 195 ? "TRC20" : null;
}
function reportedReviewNetwork(row: ExceptionRow) {
  if (row.network == null && row.chainId == null && row.chain_id == null) return undefined;
  return rowNetwork(row);
}
export function reviewHoldRefundSource(row: ExceptionRow): ClaimSource | null {
  const sourceId = String(row.id);
  const network = reportedReviewNetwork(row);
  if (row.status !== "REVIEW_HOLD" || !getCregisHeldDepositDisposition(row).refundOrigin
    || !isExceptionId(sourceId) || !isExceptionId(row.cid) || !network) return null;
  return {
    sourceType: "EVENT", sourceId, cid: row.cid, title: `CID ${row.cid}`, network,
    allowedActions: ["REFUND_ORIGIN"], user: getCregisUser(row),
  };
}

export function openReviewHoldRefund(
  row: ExceptionRow,
  { canRefund, readBlock, reviewCases, refundCases }: {
    canRefund: boolean; readBlock?: string; reviewCases: readonly ExceptionRow[]; refundCases: readonly ExceptionRecord[];
  },
  onOpen: (source: ClaimSource) => void,
): boolean {
  const source = reviewHoldRefundSource(row);
  if (!canRefund || readBlock || !source?.cid
      || findCregisPendingReviewCase(reviewCases, source.cid, source.sourceId)
      || findCregisEventRefund(refundCases, source.sourceId)
      || d1PendingObjectReason("/cregis/review-cases", { cid: source.cid }, source)) return false;
  onOpen(source);
  return true;
}

// 原因后面写去哪解决（OP-126）：系统配置网页上开不了，只引导核对配置；自动入账和分网络开关在「收款与出款开关」走审批。TRC20 暂未开放，不引导开通。
function reviewCreditBlock(reason?: CregisReviewCreditBlock, network?: FundsNetwork | null, account?: HeldAccount) {
  const config = "网页上不能自行打开，请核对收款配置，或联系负责收款配置的人";
  switch (reason) {
    case "PROVIDER_DISABLED": return `收款服务没有接入，${config}`;
    case "RISK_GATE_BLOCKED": return availabilityText("RISK_HOLD");
    case "CREDIT_CONFIG_OFF": return `系统配置没有开启充值入账，${config}`;
    case "CREDIT_SWITCH_OFF": return "自动入账已关闭，恢复要在通道管理提交审批";
    case "RISK_GATE_NOT_READY": return "到「充值与地址设置」核对收款开关";
    case "NETWORK_DEPOSIT_OFF": return network === "TRC20" ? "TRC20 充值暂未开放" : `${network} 充值开关已关闭，打开要在通道管理提交审批`;
    case "USER_NOT_ACTIVE": return account ? ACCOUNT_CREDIT_BLOCK[account] : "用户账户现在不可用，先到「账户操作」处理";
    case "REFUND_IN_PROGRESS": return "这笔已有原路退款工单在处理，入账和退款只能选一种，在「退款工单」里处理";
    case "STATUS_UNREAD": return "收款状态没读到，刷新后再试";
  }
}

type HoldInfo = { short: string; text: string; next: string };
type HeldAccount = ReturnType<typeof getCregisHeldDepositDisposition>["account"];
/** 复核入账因用户账户置灰时的原因（处置导出 account）：冻结、已注销、没读到分开写（F1）。已注销在「账户操作」也恢复不了，只能原路退款。 */
const ACCOUNT_CREDIT_BLOCK: Record<HeldAccount, string> = {
  active: "",
  frozen: "用户账户冻结中，先到「账户操作」解冻",
  closed: "用户账户已注销，不能入账，只能原路退款",
  unread: "用户账户现在的状态没读到，先到「账户操作」核对",
  unavailable: "用户账户现在不可用，先到「账户操作」处理",
};
/** 行内放得下的短句：原因加短去向（D1H-13）；整句在悬停和详情底栏。 */
const ACCOUNT_ROW_BLOCK: Record<HeldAccount, string> = {
  active: "", frozen: "账户冻结中，先解冻", closed: "账户已注销，只能退款", unread: "账户状态没读到，先核对", unavailable: "账户不可用，先去处理",
};
const PENDING_SHORT = "上次结果未确认，看上方";
/** 详情「状态」原因后面补的现在的账户状态。 */
const ACCOUNT_NOW: Record<HeldAccount, string> = {
  active: "用户账户现已恢复", frozen: "用户账户现在冻结中", closed: "用户账户已注销，不能恢复",
  unread: "用户账户现在的状态没读到", unavailable: "用户账户现在不可用",
};
const USER_NOT_ACTIVE_SHORT: Record<HeldAccount, string> = {
  active: "到账时账户不可用，现已恢复", frozen: "用户账户冻结中", closed: "用户账户已注销",
  unread: "账户不可用，现在的状态没读到", unavailable: "用户账户不可用",
};
const MANAGER = "由有权限的管理员在「异常处理」";
/** 入金为什么没入账（B242 holdReason）：short 放表格第二行，text 写发生了什么。next 按处置导出算（holdNext），这里只放要先修的前提。 */
const HOLD_REASON: Record<string, Omit<HoldInfo, "next"> & { before?: string }> = {
  BELOW_MINIMUM: { short: "低于最低充值额", text: "金额低于这个网络当时的最低充值额，系统没有入账" },
  NETWORK_DEPOSIT_OFF: { short: "该网络充值开关关着", text: "到账时这个网络的充值开关关着，系统没有自动入账" },
  AUTO_CREDIT_OFF: { short: "自动入账没开", text: "到账时自动入账没开，系统没有自动入账" },
  RISK_GATE_BLOCKED: { short: "资金风险开关不正常", text: "到账时资金风险开关不是正常状态，系统没有自动入账" },
  CONFLICTING_RECEIPT: { short: "有待核对的冲突回调", text: "还有待核对的冲突回调，系统没有自动入账" },
  INTEGER_PRINCIPAL_REQUIRED: { short: "旧规则只收整数金额", text: "当时的充值规则只收整数金额，这笔带小数，系统没有自动入账" },
  USER_NOT_ACTIVE: { short: "账户不可用", text: "到账时用户账户不可用，系统没有入账" },
  WALLET_MISSING: { short: "用户钱包不存在", text: "用户的钱包不存在，系统没有入账", before: "联系值班人员补好钱包后" },
  ALLOCATION_ANCHOR_MISMATCH: { short: "地址分配记录对不上", text: "收款地址的分配记录和链上对不上，系统没有入账", before: "联系值班人员核对地址分配记录，修好后" },
};
const HOLD_REASON_POSSIBLE = "可能是到账时充值或自动入账开关关着、资金风险开关不正常、有待核对的冲突回调、旧规则只收整数金额、用户账户不可用、钱包不存在或地址分配记录对不上。这里定不了是哪一个，复核入账时以系统核对为准。";
/** 谁去哪做什么（DP-42、D1H-09）：按 fix-d1hold 的处置导出写能走的路，不能原路退款的不提退款；账户挡住入账时先写账户。 */
function holdNext(row: Readonly<Record<string, unknown>>, before?: string): string {
  const disposition = getCregisHeldDepositDisposition(row);
  const credit = row.status === "DUST_HOLD" ? "低额入账" : "复核入账";
  const refund = disposition.refundOrigin ? "，也可直接原路退款" : "";
  if (disposition.holdReasonState === "field-missing" && row.status !== "DUST_HOLD") return `${MANAGER}复核，能入账还是原路退款以系统核对为准`;
  if (disposition.creditBlocked) {
    if (disposition.account === "closed") return disposition.refundOrigin ? `${MANAGER}原路退款` : "联系值班人员核对";
    const fix = disposition.account === "frozen" ? "解冻用户账户" : disposition.account === "unread" ? "核对用户账户" : "处理用户账户";
    return `先到「账户操作」${fix}，再${MANAGER}${credit}${refund}`;
  }
  // 地址分配记录修好前，入账和原路退款都过不了（fix2 allocationAnchorRequiresVerification、N01），不写「直接原路退款」。
  if (disposition.allocationAnchorRequiresVerification) return `${before ?? ""}${MANAGER}${credit}${disposition.refundOrigin ? "或原路退款" : ""}`;
  if (before) return `${before}${MANAGER}${credit}${refund}`;
  return disposition.refundOrigin ? `${MANAGER}${credit}或原路退款` : `${MANAGER}${credit}`;
}
/** 挂起原因。字段缺失（旧接口）和显式 null（历史记录没记原因）分开写（D1H-10），不猜。 */
function holdInfo(row: Readonly<Record<string, unknown>>): HoldInfo {
  const state = getCregisHoldReasonState(row);
  const disposition = getCregisHeldDepositDisposition(row);
  const reason = row.status === "DUST_HOLD" && state !== "recorded" ? "BELOW_MINIMUM" : String(row.holdReason);
  const known = state === "recorded" || reason === "BELOW_MINIMUM"
    ? Object.hasOwn(HOLD_REASON, reason) ? HOLD_REASON[reason] : { short: "原因待核对", text: "记录的原因暂时无法识别" }
    : state === "field-missing" ? { short: "原因没读到", text: "这次读到的记录里缺少未入账原因" }
      : { short: "没记原因", text: "这是较早的记录，系统当时没记下未入账原因" };
  // 现在的账户状态只在挡住入账、或到账时账户不可用的那一种里写（F1、F05）。
  const account = disposition.creditBlocked || reason === "USER_NOT_ACTIVE" ? disposition.account : undefined;
  const short = reason === "USER_NOT_ACTIVE" && account ? USER_NOT_ACTIVE_SHORT[account] : known.short;
  return { short, text: account ? `${known.text}；${ACCOUNT_NOW[account]}` : known.text, next: holdNext(row, "before" in known ? known.before : undefined) };
}
/** 待人工复核、低额两种未入账行的第二行。 */
const holdSub = (row: Readonly<Record<string, unknown>>) => {
  if (row.status !== "DUST_HOLD" && row.status !== "REVIEW_HOLD") return undefined;
  const info = holdInfo(row);
  return getCregisHoldReasonState(row) === "no-recorded-reason" && row.status === "REVIEW_HOLD"
    ? <>{info.short}<Explain label="可能的原因" content={HOLD_REASON_POSSIBLE} /></> : info.short;
};

/** 时长写分钟、小时、天，不写秒（TX-27）。 */
function waited(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 60) return "不到 1 分钟";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时${minutes % 60 ? ` ${minutes % 60} 分钟` : ""}`;
  return `${Math.floor(hours / 24)} 天${hours % 24 ? ` ${hours % 24} 小时` : ""}`;
}
const waitedSince = (value: unknown) => typeof value === "string" ? waited((Date.now() - parseBusinessTime(value)) / 1000) : undefined;

/** 要人处理的回调失败写谁去哪做什么（分类见 classifyCregisException）；没列出的要人处理码写「联系值班人员核对」。 */
const MANUAL_FAILURE: Record<string, string> = {
  CREGIS_DELIVERY_INVALID: "联系值班人员核对",
  CREGIS_DELIVERY_REVERIFY_FAILED: "联系值班人员核对",
  CREGIS_ADDRESS_UNATTRIBUTED: "到「未归属链上入金」认领或原路退款",
  CREGIS_CHAIN_ADDRESS_UNATTRIBUTED: "到「未归属链上入金」认领或原路退款",
  CREGIS_DEPOSIT_BEFORE_ALLOCATION: "到「未归属链上入金」认领或原路退款",
  CREGIS_CHAIN_BEFORE_ALLOCATION: "到「未归属链上入金」认领或原路退款",
  CREGIS_ALLOCATION_ANCHOR_MISMATCH: "联系值班人员核对",
  CREGIS_DEPOSIT_USER_FROZEN: "冻结的先到「账户操作」解冻，注销的只能退款",
  CREGIS_WALLET_MISSING: "联系值班人员核对",
  CREGIS_CHAIN_MISMATCH: "联系值班人员核对",
};
const DUTY = "联系值班人员核对";
const HELD_NO_OBSERVATION = "没对上可处置的链上记录，联系值班人员核对";
/** 挂起的回调（B242 heldDeliveries.reason）：只说这条回调本身的结果（D1H-05）。没有处理入口的写「联系值班人员核对」，见报告待定项。 */
const HELD_DELIVERY: Record<string, HoldInfo> = {
  PROVIDER_FAILED_HOLD: { short: "收款服务报这笔失败", text: "收款服务报这笔转账失败，这条回调已挂起，本次没有入账", next: DUTY },
  PROVIDER_MISMATCH_HOLD: { short: "收款服务记录和回调对不上", text: "收款服务的记录和这条回调对不上，这条回调已挂起，本次没有入账", next: DUTY },
  CHAIN_MISMATCH_HOLD: { short: "链上记录和回调对不上", text: "链上记录和这条回调对不上，这条回调已挂起，本次没有入账", next: DUTY },
  CHAIN_AMOUNT_PRECISION_MISMATCH: { short: "金额小数位超出系统上限", text: "回调金额的小数位超出系统能记的位数，这条回调已挂起，本次没有入账", next: DUTY },
  // 只有对上已核实的链上记录才有认领入口（D1H-08）；走到这里就是没对上（N16）。
  ADDRESS_UNATTRIBUTED: { short: "收款地址找不到归属用户", text: "收款地址找不到归属用户，这条回调已挂起，本次没有入账", next: HELD_NO_OBSERVATION },
  BEFORE_ALLOCATION: { short: "转账早于地址分配", text: "转账发生在地址分给用户之前，这条回调已挂起，本次没有入账", next: HELD_NO_OBSERVATION },
  RECEIPT_INVALID: { short: "回调原文核验不过", text: "回调原文核验不过，这条回调已挂起，本次没有入账", next: DUTY },
  // 没有同笔证据时不说「同一笔交易」（D1R2-04）；冲突的可能是没入账的记录，不说「已有入账」（N06）。
  DISPUTED_RECEIPT: { short: "有待核对的冲突回调", text: "还有待核对的冲突回调，这条没有处理，本次没有入账", next: DUTY },
  PROVIDER_CONFLICT_HOLD: { short: "收款服务和已有记录冲突", text: "收款服务的记录和平台已有入金记录冲突，这条回调已挂起，本次没有入账",
    next: "到本页「重组事件」找这笔交易，有就在那里处理，没有就联系值班人员核对" },
};
/** 回调行只说这条回调本身；这笔转账以前有没有入账，页面没读到，不下结论（D1H-05）。「收款记录」不能按哈希查，按日期找同一 CID（N07）。 */
const HELD_DELIVERY_EARLIER = "以前是否入过账，到「收款记录」按发现日期找同一 CID 核对";
/** 链上待核对转人工的原因（B242 providerMissing.reason）。 */
const OBSERVATION_REASON: Record<string, HoldInfo> = {
  TRADE_AMBIGUOUS: { short: "对上了收款服务的多条记录", text: "同一笔链上转账对上了收款服务的多条记录，没有入账", next: DUTY },
  AMOUNT_REQUIRES_REVIEW: { short: "金额超出可入账的位数", text: "链上金额超出系统能入账的位数，没有入账", next: DUTY },
  ADDRESS_UNATTRIBUTED: { short: "收款地址找不到归属用户", text: "收款地址找不到归属用户，没有入账", next: "由有权限的管理员在「未归属链上入金」认领或原路退款" },
  BEFORE_ALLOCATION: { short: "转账早于地址分配", text: "转账发生在地址分给用户之前，没有入账", next: "由有权限的管理员在「未归属链上入金」认领或原路退款" },
};
/** 终止的链上观察（CHAIN_MISMATCH_HOLD）真实原因在错误码里（fix2 getCregisTerminalObservationReason、D1R2-03）。 */
const TERMINAL_OBSERVATION: Record<string, HoldInfo> = {
  PROVIDER_FAILED_HOLD: { short: "收款服务报这笔失败", text: "收款服务报这笔转账失败，系统停止核对，没有入账", next: DUTY },
  PROVIDER_MISMATCH_HOLD: { short: "收款服务记录对不上", text: "收款服务的记录和链上转账对不上，系统停止核对，没有入账", next: DUTY },
  DISPUTED_RECEIPT: { short: "有待核对的冲突回调", text: "这笔转账有待核对的冲突回调，系统停止核对，没有入账", next: DUTY },
};
/** 链上待核对转人工后，主状态按原因写（accept 规则 9），不统写「链上记录不符待核对」。 */
const OBSERVATION_STATE: Record<string, string> = {
  TRADE_AMBIGUOUS: "对上多条记录待核对", AMOUNT_REQUIRES_REVIEW: "金额待人工核对",
  PROVIDER_FAILED_HOLD: "收款服务报失败待核对", PROVIDER_MISMATCH_HOLD: "收款服务记录不符待核对", DISPUTED_RECEIPT: "冲突回调待核对",
};
const terminalObservation = (row: ExceptionRow) => {
  const reason = getCregisTerminalObservationReason(row);
  return reason ? TERMINAL_OBSERVATION[reason] : undefined;
};
const UNKNOWN_REASON: HoldInfo = { short: "原因待核对", text: "记录的原因暂时无法识别", next: DUTY };
const lookup = (map: Record<string, HoldInfo>, value: unknown) => value == null ? undefined : Object.hasOwn(map, String(value)) ? map[String(value)] : UNKNOWN_REASON;
const text = (value: unknown) => value == null || value === "" ? "—" : String(value);
/** 金额按全站写法（amountDisplay）；读不到写「—」。 */
const amount = (value: unknown) => value == null || value === "" ? "—" : amountDisplay(String(value));
/** 表格里的地址、哈希按 TX-29 省略（地址前 6 后 4，哈希前 8 后 6），全文在悬停和详情里。 */
const shortLong = (value: unknown, kind: "address" | "hash") => longText(text(value), kind);
const time = (value: unknown) => formatBusinessTimeCompact(typeof value === "string" ? value : undefined, "—");
const isMaker = (row: ExceptionRow, adminId: unknown) => String(row.makerId) === String(adminId);

const DEPOSIT_STATUS: Record<string, string> = { CREDITED: "已入账", REFUNDED: "已退款", REORG_REVERSED: "已冲正", ...HOLD_STATE_TEXT };
const depositLabel = (row: DepositRow) => row.status === "CREDITED" && !row.depositNo ? "入账记录异常" : DEPOSIT_STATUS[row.status] ?? "未知";
/** 已入账后进入调查的两种状态：净额是真的；实际冻结了多少这里没读到，可能是 0，不写「资金已冻结」（D1H-14），引到重组事件核对。 */
const FROZEN_AFTER_CREDIT = "已入账，冻结额见重组事件";
const frozenAfterCredit = (row: DepositRow) => !!row.creditedAt && (row.status === "PROVIDER_CONFLICT_HOLD" || row.status === "REORG_INVESTIGATING");
/** 表格净额格第二行；一格最宽 280，放不下时末尾省略，悬停和聚焦看全文（ST-04）。 */
const depositNetSub = (row: DepositRow) => {
  const gross = `毛额 ${usdt(row.grossAmount)}`;
  if (row.status === "REFUNDED") return `${gross} · 原路退回`;
  if (frozenAfterCredit(row)) return `${FROZEN_AFTER_CREDIT} · ${gross}`;
  return row.creditedAt ? gross : `${gross} · 入账时扣手续费`;
};
/** 收款记录列表第二行：毛额数字按往来的钱上青色，0 淡一档，说明文字仍是弱色（VS-17、ST-76）；悬停和详情仍用 depositNetSub 的整句。 */
const depositNetSubCell = (row: DepositRow) => {
  const gross = <>毛额 {fixedCatAmount(row.grossAmount, "flow")}</>;
  if (row.status === "REFUNDED") return <>{gross} · 原路退回</>;
  if (frozenAfterCredit(row)) return <>{FROZEN_AFTER_CREDIT} · {gross}</>;
  return row.creditedAt ? gross : <>{gross} · 入账时扣手续费</>;
};
const depositTone = (row: DepositRow): StateTone => {
  if (row.status === "REFUNDED") return "done";
  if (row.status === "REORG_REVERSED") return "neutral";
  return row.status === "CREDITED" && row.depositNo ? "ok" : row.status.endsWith("HOLD") || row.status === "REORG_INVESTIGATING" || row.status === "CREDITED" ? "warn" : "progress";
};

/** 入金详情的判断：发生了什么、钱在哪、谁去哪做什么（DP-16、DP-42）。客服也看这张详情，下一步写处理的地方，不写按钮。 */
function depositJudgment(row: DepositRow): { what?: ReactNode; where: string; whereNote?: string; next: string } {
  const notInBalance = { where: "不在余额里", whereNote: "已到平台收款地址，还没入账" };
  // 已入账只说入账时的结果，不把它说成现在的可用余额（D1H-14）；充值单号在下方记录里（D1H-11）。
  const credited = { where: "入账时已记入用户余额", whereNote: "现在的余额以用户账本为准" };
  switch (row.status) {
    case "CREDITED": return row.depositNo ? { ...credited, next: "不用处理" }
      : { what: "已入账，但没找到充值单", ...credited, next: DUTY };
    case "DUST_HOLD":
    case "REVIEW_HOLD": {
      const info = holdInfo(row);
      return { what: getCregisHoldReasonState(row) === "no-recorded-reason" && row.status === "REVIEW_HOLD"
        ? <>{info.text}<Explain label="可能的原因" content={HOLD_REASON_POSSIBLE} /></> : info.text, ...notInBalance, next: info.next };
    }
    case "MATCHED_PRECISION_HOLD": return { what: "金额的小数位超出系统能记的位数", ...notInBalance,
      next: rowNetwork(row) === "BEP20" ? "由有收款管理权限的管理员在「异常处理」人工核对后入账" : `这个网络还没有处理入口，${DUTY}` };
    case "REORG_INVESTIGATING":
    case "PROVIDER_CONFLICT_HOLD": return { what: row.status === "REORG_INVESTIGATING" ? "链上记录可能被回滚，正在调查" : "收款服务的记录和链上冲突",
      ...(row.creditedAt ? { where: "已入账，已转入调查", whereNote: "冻结了多少这里没读到，到重组事件核对" } : notInBalance),
      next: "由有权限的管理员在「异常处理」的重组事件里处理" };
    case "REFUNDED": return { where: "已退回原转出地址", next: "不用处理" };
    // 追回多少、欠多少这里没读到，不写「已扣回」（D1H-14）。
    case "REORG_REVERSED": return { what: "链上重组核实后，这笔入账已冲正", where: "已冲正，追回和欠款的金额这里没读到", next: "到「异常处理」的重组事件核对追回和欠款" };
    default: return { where: "待核实", next: DUTY };
  }
}

/** USDT 入金记录。客服视图（B215）只留这张表和它的详情，D1 直接挂它。 */
export function CregisDepositHistory({ advisors, reloadKey }: { advisors: AdvisorOptionsState; reloadKey: number }) {
  const depositSize = useListSize(20, undefined, [20, 50]);
  const [page, setPage] = useState<DepositPage | null>(null);
  const [error, setError] = useState<{ detail: string; beforeId: string } | null>(null);
  const [reading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const userHref = useD1UserDetailHref();
  const requestId = useRef(0);
  const depositsRead = usePageRead();
  const { scope } = useAdvisorScope();
  // 发现日期和专属客服（B216）。游标列表：条件变了从头读（beforeId=0），不接着旧游标翻。
  const url = useD1Params();
  const depositScope = useScopeFilter({ from: "depositFrom", to: "depositTo", advisor: "depositAdvisor" }, advisors, true, url);
  const { options: advisorOptions, retry: retryAdvisorOptions } = advisors;
  const { params: depositFilters, waitingForDelivery: depositWaiting } = depositScope;
  const loading = reading || depositWaiting;
  const customerFilter = useCustomerFilter("D1_USDT_DEPOSITS", "usdtCustomer");
  const customerParams = customerFilter.params;
  const customerFilterOn = customerFilter.mode !== "none";
  const load = useCallback(async (beforeId = "0") => {
    if (!customerParams) { setPage(null); setError(null); setLoading(false); return; }
    if (depositWaiting) return;
    const current = ++requestId.current;
    setLoading(true);
    setError(null);
    if (beforeId === "0") setPage(null);
    try {
      const next = await fetchD1CregisDeposits({ beforeId, limit: depositSize.pageSize, ...depositFilters, ...customerParams }, undefined, depositsRead.start());
      if (current === requestId.current) setPage((previous) => {
        if (beforeId === "0" || !previous) return next;
        const items = new Map(previous.items.map(item => [item.id, item]));
        for (const item of next.items) {
          if (!items.has(item.id)) items.set(item.id, item);
        }
        return { ...next, items: [...items.values()] };
      });
    } catch (failure) {
      if (current === requestId.current) setError({ detail: displayAdminReadError(failure), beforeId });
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [depositSize.pageSize, depositFilters, depositWaiting, customerParams, depositsRead]);
  useEffect(() => { void load(); return () => { requestId.current++; depositsRead.cancel(); }; }, [load, reloadKey, depositsRead]);
  const items = page?.items ?? [];
  const depositPager = usePagerSnapshot(page?.available && items.length ? { hasMore: page.hasMore, beforeId: page.nextBeforeId } : null, loading);
  const index = items.findIndex((row) => row.id === selected);
  const row = index >= 0 ? items[index] : null;
  const zone = zoneLabel();

  const advisor = useAdvisorColumn(items);
  const columns = 7 + (advisor ? 1 : 0);
  const clearDepositFilters = () => { depositScope.clear(); customerFilter.clear(); };
  const readError = error && <TableMessage columns={columns} role="alert" title="入金记录加载失败">{error.detail} <Button size="sm" onClick={() => void load(error.beforeId)}>重试</Button></TableMessage>;
  return <>
    {/* 这张表的筛选是「手机号 / 用户编码」、发现日期和专属客服，不超过 3 个，全放主条（ST-15）。 */}
    <Panel flush title="USDT 入金记录 / 充值单" explain="链上转账经收款服务和链上核实后生成入金记录；入账时扣手续费、生成充值单。"
      actions={<Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={loading} onClick={() => void load()}>刷新</Button>}>
      {(customerFilterOn || advisors.delivered || advisors.showAdvisor) && <div className="d-panel-filter"><FilterBar
        onSubmit={() => {
          const next = customerFilter.validate();
          if (!next || !depositScope.submit()) return;
          customerFilter.apply(next);
          if (!depositScope.changed && !customerFilter.changed) void load();
        }}
        querying={loading}
        onClear={clearDepositFilters}
        canClear={depositScope.narrows || depositScope.changed || !!customerFilter.value || customerFilter.changed}
        applied={[...scopeChips(depositScope, "发现日期", advisorOptions), ...customerFilterChip(customerFilter)]}
        result={depositScope.changed || customerFilter.changed ? "条件未应用" : undefined}
        end={page ? page.available ? `已读 ${items.length.toLocaleString("en-US")} 条` : "收款未接入" : undefined}
        notice={withCustomerNotice(depositScope.dateError ? `${scopeDateProblem(depositScope, "发现日期")}这次没有查询${error ? "。" : "，下面仍是上次的结果。"}` : depositScope.urlNotice, customerFilter.notice)}
      >
        <CustomerFilterField list="D1_USDT_DEPOSITS" invalid={customerFilter.refused} value={customerFilter.draft} onChange={customerFilter.setDraft} />
        {advisors.delivered && <ScopeDateField inline filter={depositScope} dateLabel="发现日期" />}
        {advisors.showAdvisor && <ScopeAdvisorField inline filter={depositScope} options={advisorOptions} onRetry={retryAdvisorOptions} />}
      </FilterBar></div>}
      <Table label="USDT 入金记录" aria-busy={loading}>
        <thead>
          <tr>
            <th colSpan={advisor ? 3 : 2}>单据与用户</th>
            <th colSpan={2}>网络与金额</th>
            <th colSpan={2} className="d-judge">状态与时间</th>
            <th data-sticky="end" aria-hidden />
          </tr>
          <tr>
            <Th sticky="start">入金 · 充值单</Th>
            <Th>用户</Th>
            {advisor && <D1AdvisorTh account={advisor === "account"} />}
            <Th>网络</Th>
            <Th align="right">净额（USDT）</Th>
            <Th className="d-judge">状态</Th>
            <Th className="d-judge">发现 · 入账（{zone}）</Th>
            <Th sticky="end" align="right">操作</Th>
          </tr>
        </thead>
        <tbody>
          {loading && !page ? <TableLoading columns={columns} rows={4} />
            : error?.beforeId === "0" ? readError
              : page && !page.available ? <TableMessage columns={columns} role="status">USDT 收款还没接入或已停用，历史记录暂时查不了（不代表没有入金）。</TableMessage>
                : items.length === 0 ? <TableMessage columns={columns} role="status">{depositScope.narrows || customerFilter.value ? <>没有符合条件的入金记录。 <Button size="sm" onClick={clearDepositFilters}>清除筛选</Button></> : scope ? "暂无已核实的链上入金。" : "暂无已核实的链上入金。待处理的回调和缺单可在「异常处理」查看。"}</TableMessage>
                  : items.map((item) => <Tr key={item.id} selected={item.id === selected} onOpen={() => setSelected(item.id)}>
                    <Td sticky="start"><Cell mono main={`CID ${item.cid}`} sub={item.depositNo ? <span data-mono>{item.depositNo}</span> : item.status === "CREDITED" ? "缺失，请核对" : "—"} /></Td>
                    <Td><D1UserCell row={item} href={userHref(item)} /></Td>
                    {advisor && <Td className="d1-col-advisor"><D1AdvisorCell name={item.supportAdvisorName} account={item.supportAdvisorAccount} identity={item.supportAdvisorIdentity} /></Td>}
                    <Td><Cell main={rowNetwork(item) ?? "待核实"} /></Td>
                    {/* 未入账的净额和手续费是后端占位的 0：按入账时间判断，未入账写「—」，入账后真实的 0 照写（ST-45）。 */}
                    <Td align="right"><Cell num main={item.creditedAt ? fixedCatAmount(item.netAmount, "flow") : "—"} sub={depositNetSubCell(item)} title={depositNetSub(item)} /></Td>
                    <Td className="d-judge"><Cell main={<StatusTag filled tone={depositTone(item)}>{depositLabel(item)}</StatusTag>} sub={holdSub(item)} title={holdInfo(item)?.short} /></Td>
                    <Td className="d-judge"><Cell num main={<ListTime value={item.createdAt} />} sub={item.creditedAt ? <ListTime value={item.creditedAt} /> : "—"} /></Td>
                    <Td sticky="end" align="right"><Button size="sm" variant="ghost" onClick={() => setSelected(item.id)}>查看详情</Button></Td>
                  </Tr>)}
          {error && error.beforeId !== "0" && readError}
        </tbody>
      </Table>
      {depositPager && error?.beforeId !== "0" && (
        <div className="rd-pager" data-list-pager="" data-list-label="链上入金记录">
          <div className="rd-pager-tools">
            <span className="rd-pager-size">
              <Select aria-label="链上入金记录每页条数" value={String(depositSize.pageSize)} disabled={loading} onChange={(value) => depositSize.onPageSize(Number(value))}
                options={depositSize.sizes.map((size) => ({ value: String(size), label: `${size} 条/页` }))} />
            </span>
            {depositPager.hasMore && <Button size="sm" loading={loading} onClick={() => void load(depositPager.beforeId)}>加载更早记录</Button>}
          </div>
        </div>
      )}
    </Panel>
    <Drawer open={!!row} onClose={() => setSelected(null)} title="收款记录" sub={row ? `CID ${row.cid}` : undefined} icon={Inbox} tone="role-other"
      nav={{ hasPrev: index > 0, hasNext: index >= 0 && index < items.length - 1, onPrev: () => setSelected(items[index - 1]?.id ?? selected), onNext: () => setSelected(items[index + 1]?.id ?? selected) }}>
      {row && (() => { const judgment = depositJudgment(row); return <>
        <JudgmentPoints rows={[
          // 认不出的原因码给查证的人看，收进问号，不在「链上交易」里露出（TX-05、copy3 NEEDS 4）。
          { label: "状态", state: depositTone(row) === "progress" ? undefined : depositTone(row), value: depositLabel(row),
            reason: row.holdReason != null && !Object.hasOwn(HOLD_REASON, row.holdReason)
              ? <>{judgment.what ?? "记录的原因暂时无法识别"}<D1ErrorInfo label="原因说明" explanation="未识别此原因，请按充值编号核对原始记录。" raw={`原因码 ${row.holdReason}`} /></> : judgment.what },
          { label: "钱在哪", value: judgment.where, reason: judgment.whereNote },
          { label: "下一步", value: judgment.next },
          { label: "净额", icon: Coins, tone: "money", value: row.creditedAt ? `${usdt(row.netAmount)} USDT` : "—",
            reason: row.creditedAt && row.status !== "REFUNDED" ? `${depositNetSub(row)} · 手续费 ${usdt(row.feeAmount)}` : depositNetSub(row) },
          { label: "网络", value: rowNetwork(row) ?? "待核实" },
        ]} />
        <D1UserBlock row={row} href={userHref(row)} />
        <Fold inset title="链上交易" summary={`确认数 ${row.confirmations}`}>
          <KeyValues rows={[
            { key: "no", label: "充值单号", value: row.depositNo ? <LongValue value={row.depositNo} kind="whole" label="充值单号" /> : row.status === "CREDITED" ? "缺失，请核对" : "—", mono: !!row.depositNo },
            { key: "tx", label: "交易哈希", value: <LongValue value={row.txid} kind="hash" label="交易哈希" />, mono: true },
            { key: "log", label: "日志序号", value: row.logIndex },
            { key: "addr", label: "收款地址", value: <LongValue value={row.address} kind="address" label="收款地址" />, mono: true },
            { key: "found", label: `发现（${zone}）`, value: time(row.createdAt) },
            { key: "credit", label: `入账（${zone}）`, value: row.creditedAt ? time(row.creditedAt) : "—" },
          ]} />
        </Fold>
      </>; })()}
    </Drawer>
  </>;
}

type ExceptionEntry = CregisExceptionQueueEntry & { label: string };

function entryWaitRows(entry: ExceptionEntry) {
  const failureWait = entry.pendingOnlyFailure ? getCregisFailureWait(entry) : undefined;
  const value = failureWait ? (failureWait.kind === "known" ? waitedSince(failureWait.since) : undefined)
    : entry.row.ageSeconds == null ? undefined : waited(Number(entry.row.ageSeconds));
  return value ? [{ key: "age", label: "已等待", value }] : [];
}

function entryObject(entry: ExceptionEntry) {
  const row = entry.row;
  if (entry.queue === "uncertainAddresses") return { main: shortLong(row.address, "address"), cell: <LongValue value={text(row.address)} kind="address" label="地址" tip />, full: text(row.address), sub: `地址 #${text(row.id)}` };
  if (row.cid != null) return { main: `CID ${text(row.cid)}`, cell: `CID ${text(row.cid)}`, full: text(row.txid), sub: <LongValue value={text(row.txid)} kind="hash" label="交易哈希" tip /> };
  const sub = entry.queue === "dustObservations"
    ? <>日志 {text(row.logIndex)} · <LongValue value={text(row.address)} kind="address" label="地址" tip /></>
    : row.logIndex != null ? `日志 ${text(row.logIndex)}` : `#${text(row.id)}`;
  return { main: shortLong(row.txid, "hash"), cell: <LongValue value={text(row.txid)} kind="hash" label="交易哈希" tip />, full: text(row.txid), sub };
}
const entryAmount = (row: ExceptionRow) => row.grossAmount ?? row.rawAmount;
function observedReviewId(entry: ExceptionEntry): string | undefined {
  if (rowNetwork(entry.row) !== "BEP20") return undefined;
  const { row } = entry;
  const id = entry.queue === "providerMissing" && row.status === "PROVIDER_MISSING" ? String(row.id)
    : entry.queue === "heldDeposits" && row.status === "MATCHED_PRECISION_HOLD" ? row.observationId : undefined;
  return isExceptionId(id) ? id : undefined;
}
/** 列表标签和详情「状态」同一个叫法（look2 N3）：系统在处理的都叫「系统处理中」。 */
function entryState(entry: ExceptionEntry) {
  const { row } = entry;
  if (!entry.counted) return "系统处理中";
  if (entry.queue === "failedDeliveries") return "要人处理";
  if (entry.queue === "heldDeliveries" || entry.queue === "dustObservations") return "已挂起";
  if (entry.queue === "pendingDeliveries") return "等待处理";
  if (entry.queue === "unattributed") return cregisStateText("UNATTRIBUTED_HOLD");
  const reason = row.status === "CHAIN_MISMATCH_HOLD" ? (row.reason != null ? String(row.reason) : getCregisTerminalObservationReason(row)) : undefined;
  return reason && Object.hasOwn(OBSERVATION_STATE, reason) ? OBSERVATION_STATE[reason] : cregisStateText(row.state ?? row.status, "未知");
}
/** 等待中的回调为什么在等（B242 waitReason）；旧接口没有这个字段时只写「等待处理」。 */
const pendingWait = (row: ExceptionRow) => {
  const state = getCregisDeliveryWaitState(row);
  return state === "confirmations" ? "等链上确认" : state === "not-attempted" ? "系统还没处理到" : "等待处理";
};

/** 错误码的中文是「发生了什么；谁做什么」两半。记录里谁做什么只在一处写（按分类，DT-12），这里只取前半句。 */
function entryErrorMessage(entry: ExceptionEntry) {
  const { queue, row } = entry;
  const reason = (queue === "providerMissing" || queue === "unattributed") && lookup(OBSERVATION_REASON, row.reason);
  const message = (reason ? reason.text : getCregisExceptionErrorMessage(cregisExceptionErrorCode(row))) ?? "有错误记录，原因待核对";
  const [what, next] = message.split("；");
  return next === undefined ? message : `${what}。`;
}

function manualFailureGuide(row: ExceptionRow) {
  const code = cregisExceptionErrorCode(row);
  return (code && MANUAL_FAILURE[code]) || DUTY;
}

/** 系统在重试的码在表格第二行写的短原因（不超过 11 个字，D1H-12、N03）；整句在详情。一格在 1440 下最多约 21 个字（F4）。 */
const RETRY_SHORT: Record<string, string> = {
  CREGIS_TRADE_NOT_CONFIRMED: "收款服务未查到交易",
  CREGIS_TRADE_MISSING: "收款服务暂无匹配",
  CREGIS_BSC_PROOF_UNAVAILABLE: "链上节点暂不可用",
  CREGIS_TRON_PROOF_UNAVAILABLE: "链上节点暂不可用",
  CREGIS_PROVIDER_UNAVAILABLE: "收款服务暂不可用",
  CREGIS_RESPONSE_READ_TIMEOUT: "收款服务查询超时",
  CREGIS_ERC20_BINDING_PENDING: "地址归属同步中",
  CREGIS_ADDRESS_OWNER_CHANGED: "地址归属刚变更",
  CREGIS_CONFLICTING_RECEIPT_PENDING: "另一条回调未处理完",
  CREGIS_ADDRESS_HISTORY_PENDING: "地址历史核对中",
  CREGIS_PAUSED_HOLD_INSERT_FAILED: "待人工记录没写进去",
  PAYMENT_FUND_RECEIPT_READBACK_MISMATCH: "资金凭证对不上",
};
/** 系统在重试的行：第二行写短原因和已等多久；没有短原因的写「系统在重试」；等了多久不知道时不写（fix2 getCregisFailureWait）。 */
function automaticFailureConclusion(entry: ExceptionEntry) {
  const wait = getCregisFailureWait(entry);
  const since = wait.kind === "known" ? waitedSince(wait.since) : undefined;
  const code = cregisExceptionErrorCode(entry.row);
  const reason = code && Object.hasOwn(RETRY_SHORT, code) ? RETRY_SHORT[code] : "系统在重试";
  return `${reason}${since ? ` · 已等 ${since}` : ""}`;
}
/** 异常行第二行的一句结论（DP-13 一格两行）；下一步在详情底栏。 */
function entryConclusion(entry: ExceptionEntry): ReactNode {
  const { row } = entry;
  const age = row.ageSeconds != null ? ` · 已等 ${waited(Number(row.ageSeconds))}` : "";
  switch (entry.queue) {
    case "dustObservations":
      return row.holdReason === "BELOW_MINIMUM" ? HOLD_REASON.BELOW_MINIMUM.short
        : row.holdReason === "AMOUNT_PRECISION_EXCEEDED" ? "小数位超出对账精度" : UNKNOWN_REASON.short;
    case "heldDeposits":
      if (row.status === "DUST_HOLD" || row.status === "REVIEW_HOLD") return holdSub(row);
      if (row.status === "MATCHED_PRECISION_HOLD") return "小数位超出可入账的位数";
      return row.status === "REORG_INVESTIGATING" || row.status === "PROVIDER_CONFLICT_HOLD" ? "到重组事件里处理" : undefined;
    case "failedDeliveries": return entry.counted ? manualFailureGuide(row) : automaticFailureConclusion(entry);
    case "heldDeliveries": return (lookup(HELD_DELIVERY, row.reason) ?? UNKNOWN_REASON).short;
    case "pendingDeliveries": return `${pendingWait(row)}${age}`;
    case "unattributed": return lookup(OBSERVATION_REASON, row.reason)?.short ?? "地址无归属或转账早于分配";
    case "providerMissing": return lookup(OBSERVATION_REASON, row.reason)?.short ?? terminalObservation(row)?.short
      ?? (entry.handling === "retry" || entry.handling === "internal" ? automaticFailureConclusion(entry)
        : cregisExceptionErrorCode(row) === "AWAITING_CONFIRMATIONS" ? "等链上确认" : undefined);
    default: return entry.counted ? undefined : `${cregisStateText(entry.row.state ?? entry.row.status)}${age}`;
  }
}
/** 详情「状态」一行的原因：发生了什么。 */
function entryWhat(entry: ExceptionEntry): ReactNode {
  const { row } = entry;
  if (entry.queue === "dustObservations") return DUST_EXPLANATION;
  if (entry.queue === "heldDeposits" && (row.status === "DUST_HOLD" || row.status === "REVIEW_HOLD")) return depositJudgment(row as DepositRow).what;
  if (entry.queue === "failedDeliveries") return entryErrorMessage(entry);
  if (entry.queue === "heldDeliveries") return `${(lookup(HELD_DELIVERY, row.reason) ?? UNKNOWN_REASON).text}；${HELD_DELIVERY_EARLIER}`;
  if (entry.queue === "pendingDeliveries") {
    const wait = getCregisDeliveryWaitState(row);
    return wait === "confirmations" ? "链上确认数还没达到要求，系统在等" : wait === "not-attempted" ? "系统还没处理到这条回调" : undefined;
  }
  if (entry.queue === "providerMissing" || entry.queue === "unattributed") {
    if (row.reason != null) return lookup(OBSERVATION_REASON, row.reason)?.text;
    const terminal = terminalObservation(row);
    if (terminal) return terminal.text;
    // 等链上确认是在等，不是出错（copy3 C04）。
    if (cregisExceptionErrorCode(row) === "AWAITING_CONFIRMATIONS") return "链上确认数还没达到要求，系统在等";
    if (cregisExceptionErrorCode(row)) return entryErrorMessage(entry);
  }
  if (row.lastError) return entryErrorMessage(entry);
  if (!entry.counted) return entry.queue === "providerMissing" ? "收款服务还没有这笔转账的记录，系统在继续核对" : cregisStateText(row.state ?? row.status);
  return undefined;
}
/** 保留原始原因、状态及错误码，仅供展开技术详情时查证。 */
function entryCodes(entry: ExceptionEntry) {
  const { row, queue } = entry;
  if (queue === "dustObservations") return `原因码 ${text(row.holdReason)}`;
  const reason = row.reason != null && (queue === "heldDeliveries" || queue === "providerMissing" || queue === "unattributed") ? `原因码 ${text(row.reason)}` : undefined;
  const code = cregisExceptionErrorCode(row);
  return [reason, code && `${code === "AWAITING_CONFIRMATIONS" ? "状态码" : "错误码"} ${code}`].filter(Boolean).join(" · ") || undefined;
}
/** 没有处理入口的类型写去哪解决（DP-42）。 */
function entryGuide(entry: ExceptionEntry, heldDeliveryAccess?: "matched-read-only" | "observation-not-loaded"): string {
  if (entry.queue === "pendingDeliveries" && entry.row.waitReason === "AWAITING_CONFIRMATIONS"
    || entry.queue === "providerMissing" && cregisExceptionErrorCode(entry.row) === "AWAITING_CONFIRMATIONS") return "链上确认数够了系统会自动处理，不用操作。";
  if (entry.handling === "retry") return "不用处理，系统在重试。";
  if (entry.handling === "internal") return "系统在重试，长时间不恢复请联系值班人员。";
  if (!entry.counted) return "系统处理中，不用操作。";
  if (observedReviewId(entry)) return "请由有收款管理权限的管理员核对这笔入金。";
  // 一行放得下（抽屉底栏约 35 字），不在末行折出两个字（TL-01）。
  if (entry.queue === "uncertainAddresses") return "这里没有处理入口。新地址核对不过不会分配给用户，补充地址前先处理完。";
  if (entry.queue === "failedDeliveries") return `${manualFailureGuide(entry.row)}。`;
  if (entry.queue === "heldDeliveries") {
    const held = lookup(HELD_DELIVERY, entry.row.reason) ?? UNKNOWN_REASON;
    // 对上了已核实的链上记录：这个账号没有处置权限时写谁去哪做（ST-39）；那条记录不在已加载的列表里时写找谁（DP-42）。
    if (heldDeliveryAccess === "matched-read-only") return "由有权限的管理员在「未归属链上入金」认领或原路退款。";
    if (heldDeliveryAccess === "observation-not-loaded" && held.next === HELD_NO_OBSERVATION) return `对上的链上记录 #${text(entry.row.observationId)} 不在本页已加载的列表里，${DUTY}。`;
    return `${held.next}。`;
  }
  if (entry.queue === "providerMissing") {
    if (entry.row.status === "CHAIN_MISMATCH_HOLD") return `${DUTY}。`;
    const reason = lookup(OBSERVATION_REASON, entry.row.reason);
    return reason ? `${reason.next}。` : "这里没有处理入口。可以在「收款状态」里点「立即完整对账」重新核对。";
  }
  if (entry.queue === "heldDeposits" && entry.row.status === "MATCHED_PRECISION_HOLD") return `这个网络还没有处理入口，${DUTY}。`;
  if (entry.queue === "heldDeposits" && (entry.row.status === "REORG_INVESTIGATING" || entry.row.status === "PROVIDER_CONFLICT_HOLD")) return "在本页「重组事件」里处理。";
  return "";
}

export function useCregisHeldDeliveryPagination(firstPage: CregisExceptions | null, refreshing: boolean) {
  const [more, setMore] = useState<{ firstPage: CregisExceptions; data: CregisExceptions; error?: string } | null>(null);
  const [pending, setPending] = useState<CregisExceptions | null>(null);
  const inFlight = useRef<CregisExceptions | null>(null);
  const heldRead = usePageRead();
  useEffect(() => () => { inFlight.current = null; heldRead.cancel(); }, [firstPage, heldRead]);
  const current = more?.firstPage === firstPage ? more : null;
  const data = current?.data ?? firstPage;
  const hasMore = data?.heldDeliveriesHasMore === true;

  const loadMore = async () => {
    if (!firstPage || !data || !hasMore || refreshing || inFlight.current === firstPage) return;
    const authEpoch = adminAuthLifecycleEpoch();
    inFlight.current = firstPage;
    setPending(firstPage);
    setMore({ firstPage, data });
    try {
      const next = await loadCregisHeldDeliveriesPage(data, heldRead.start());
      if (inFlight.current === firstPage && authEpoch === adminAuthLifecycleEpoch()) setMore({ firstPage, data: next });
    } catch (failure) {
      if (inFlight.current === firstPage && authEpoch === adminAuthLifecycleEpoch()) {
        setMore({ firstPage, data, error: displayAdminReadError(failure) });
      }
    } finally {
      if (inFlight.current === firstPage) {
        inFlight.current = null;
        setPending(null);
      }
    }
  };
  return { data, hasMore, loadMore, loadingMore: pending !== null && pending === firstPage, loadMoreError: current?.error };
}

export function CregisStatus({ active, ctx, advisors, onCount, onActivity, onAlert, reloadTick }: {
  active: boolean;
  ctx: DCtx;
  advisors: AdvisorOptionsState;
  onCount: (count: D1Count) => void;
  onActivity: (lines: D1Activity) => void;
  onAlert: (alert: boolean) => void;
  reloadTick: number;
}) {
  const { toast } = ctx;
  const reach = useReach();
  const session = useAdminAuth(state => state.session);
  const authorities = session?.authorities ?? [];
  const isSuper = session?.role === "superadmin" || session?.role === "super";
  const canRead = isSuper || authorities.includes("finance_d1_read");
  const canManage = isSuper || authorities.includes("finance_d1_channel_manage");
  const canResolveAddress = canManageCregisExceptions(authorities);
  const canCloseDust = canResolveAddress;
  const canRefund = canManage && authorities.includes("finance_d2_withdrawal_approve");
  const [firstPage, setData] = useState<CregisExceptions | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const { data, hasMore: heldHasMore, loadMore: loadMoreHeld, loadingMore: heldLoadingMore, loadMoreError: heldMoreError } = useCregisHeldDeliveryPagination(firstPage, loading);
  const [busy, setBusy] = useState(false);
  const { readParam } = useD1Params();
  const [linkedSub] = useState(() => readParam("sub", ["records", "exceptions", "dust", "settings", "funds"]));
  const [sub, setSub] = useState(linkedSub ?? "records");
  const subIds = useTabIds();
  const recordsOpened = useD1Opened(linkedSub === "records" || (active && sub === "records"));
  const dustOpened = useD1Opened(linkedSub === "dust" || (active && sub === "dust"));
  const settingsOpened = useD1Opened(linkedSub === "settings" || (active && sub === "settings"));
  const fundsOpened = useD1Opened(linkedSub === "funds" || (active && sub === "funds"));
  const [extraAlerts, setExtraAlerts] = useState<ExceptionRow[]>([]);
  const [extraReviewCases, setExtraReviewCases] = useState<ExceptionRow[]>([]);
  const [reviewCasesExhausted, setReviewCasesExhausted] = useState(false);
  /** 「加载更早工单」失败的原因，留在按钮旁，再点就是重试（ST-10）。 */
  const [reviewPageError, setReviewPageError] = useState("");
  const [reviewLookup, setReviewLookup] = useState<ReviewLookupState | null>(null);
  const [proposalActivity, setProposalActivity] = useState<DepositProposalActivity>({ unknown: 0, awaitingApproval: 0 });
  const [pending, setPending] = useState<D1PendingCommand[]>([]);
  const [dustDrafts, setDustDrafts] = useState<{ key: string; path: string; reason: string }[]>([]);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [entryKey, setEntryKey] = useState<string | null>(null);
  const [resolutionReload, setResolutionReload] = useState(0);
  const [resolutionRead, setResolutionRead] = useState<{
    path: string; source: CregisExceptions | null; adminId: number | undefined; canResolve: boolean; reload: number;
    value?: AddressResolution; error?: string;
  } | null>(null);
  const [review, setReview] = useState<ReviewTarget | null>(null);
  const [claim, setClaim] = useState<ClaimSource | null>(null);
  const [refundCases, setRefundCases] = useState<ExceptionRecord[]>([]);
  const [recoveredChallenge, setRecoveredChallenge] = useState<RecoveredChallenge | null>(null);
  const [manualCid, setManualCid] = useState("");
  const [childKey, setChildKey] = useState(0);
  const [dustReloadKey, setDustReloadKey] = useState(0);
  const reloadDust = () => setDustReloadKey(value => value + 1);
  const sequence = useRef(0);
  const reviewIntent = useRef(0);
  const [switchPending, setSwitchPending] = useState<D1PendingCommand[]>([]);
  const [autoReplayPolicy, setAutoReplayPolicy] = useState<Record<string, unknown> | null>(null);
  const needsAutoReplayPolicy = pending.some(record => needsCregisReplayTarget(record).autoForward);
  const [rejectedReviews, setRejectedReviews] = useState<ReturnType<typeof listD1RejectedReviewCommands>>([]);
  // 原命令恢复、被拒重核和待复核入金可能直接打开处置抽屉，需先读退款占用等处置依据。
  const exceptionsOpened = useD1Opened(linkedSub === "exceptions" || (active && sub === "exceptions")
    || pending.length > 0 || rejectedReviews.length > 0 || !!data?.reviewCases?.length
    || !!data?.heldDeposits.some(row => row.status === "REVIEW_HOLD" || row.status === "DUST_HOLD"));
  const syncPending = useCallback(() => {
    setPending(listD1PendingCommands().filter(command => command.path.startsWith("/cregis/")));
    setRejectedReviews(listD1RejectedReviewCommands());
    setSwitchPending(listD1PendingCregisSwitchCommands());
  }, []);
  const summaryRead = usePageRead(), alertsRead = usePageRead(), casesRead = usePageRead(), targetRead = usePageRead();
  const refresh = useCallback(async (readback = false) => {
    const current = ++sequence.current, authEpoch = adminAuthLifecycleEpoch();
    alertsRead.cancel(); casesRead.cancel(); targetRead.cancel();
    setLoading(true);
    setError("");
    setExtraAlerts([]);
    setExtraReviewCases([]);
    setReviewCasesExhausted(false);
    setReviewPageError("");
    setReviewLookup(null);
    syncPending();
    try {
      const next = parseExceptions(await financeAdminRequest<unknown>("/cregis/exceptions", { bankManualAuthEpoch: authEpoch, signal: summaryRead.start(readback) }));
      if (current === sequence.current && authEpoch === adminAuthLifecycleEpoch()) setData(next);
      return true;
    } catch (failure) {
      if (current === sequence.current && authEpoch === adminAuthLifecycleEpoch()) { setData(null); setError(displayAdminReadError(failure)); }
      return false;
    } finally {
      if (current === sequence.current && authEpoch === adminAuthLifecycleEpoch()) setLoading(false);
    }
  }, [syncPending, summaryRead, alertsRead, casesRead, targetRead]);
  useEffect(() => {
    if (canRead) void refresh();
    return () => { sequence.current++; summaryRead.cancel(); };
  }, [refresh, canRead, summaryRead]);
  useEffect(() => {
    if (!canRead || !needsAutoReplayPolicy) return;
    let current = true;
    const authEpoch = adminAuthLifecycleEpoch();
    setAutoReplayPolicy(null);
    void financeAdminRequest<Record<string, unknown>>("/cregis/auto-forward/status?network=TRC20", { bankManualAuthEpoch: authEpoch })
      .then(policy => {
        if (current && authEpoch === adminAuthLifecycleEpoch()) setAutoReplayPolicy(policy);
      })
      .catch(() => { /* Without the target, recovery remains read-only. */ });
    return () => { current = false; };
  }, [canRead, needsAutoReplayPolicy, childKey, reloadTick]);
  const firstTick = useRef(reloadTick);
  useEffect(() => { if (reloadTick !== firstTick.current) { void refresh(); setChildKey(value => value + 1); } }, [reloadTick, refresh]);
  useEffect(() => { writeParams({ sub: sub === "records" ? null : sub }); }, [sub]);

  const queues = useMemo(() => data ? getCregisExceptionQueues(data) : null, [data]);
  const entries = useMemo<ExceptionEntry[]>(() => QUEUES.flatMap(([queue, label]) =>
    queues?.[queue]?.entries.map(entry => ({ ...entry, label })) ?? []), [queues]);
  const unattributedRows = useMemo(() => queues?.unattributed?.entries.map(entry => entry.row) ?? [], [queues]);
  const entry = entries.find(item => item.key === entryKey) ?? null;
  const addressId = entry?.queue === "uncertainAddresses" && entry.row.userId == null
    && (entry.row.state === "VERIFYING" || entry.row.state === "UNKNOWN" && !entry.row.address) ? String(entry.row.id) : "";
  const resolutionPath = /^[1-9]\d{0,18}$/.test(addressId) ? `/cregis/address-resolutions/${addressId}` : "";
  const adminId = session?.adminId;
  const resolutionCurrent = resolutionRead?.path === resolutionPath && resolutionRead.source === data
    && resolutionRead.adminId === adminId && resolutionRead.canResolve === canResolveAddress
    && resolutionRead.reload === resolutionReload ? resolutionRead : null;
  const resolution = resolutionCurrent?.value;
  useEffect(() => {
    if (!canRead || !resolutionPath) return;
    const controller = new AbortController();
    const authEpoch = adminAuthLifecycleEpoch();
    const read = { path: resolutionPath, source: data, adminId, canResolve: canResolveAddress, reload: resolutionReload };
    void financeAdminRequest<unknown>(resolutionPath, { signal: controller.signal, bankManualAuthEpoch: authEpoch })
      .then(response => {
        if (!controller.signal.aborted && authEpoch === adminAuthLifecycleEpoch()) setResolutionRead({ ...read, value: parseAddressResolution(response) });
      })
      .catch(failure => {
        if (!controller.signal.aborted && authEpoch === adminAuthLifecycleEpoch()) setResolutionRead({ ...read, error: displayAdminReadError(failure) });
      });
    return () => controller.abort();
  }, [adminId, canRead, canResolveAddress, data, resolutionPath, resolutionReload]);
  const counted = QUEUES.reduce((count, [key]) => count + (queues?.[key]?.count ?? 0), 0);
  const capped = QUEUES.some(([key]) => key !== "pendingDeliveries" && queues?.[key]?.capped === true);
  const entriesCapped = QUEUES.some(([key]) => queues?.[key]?.capped === true);
  const count: D1Count = loading && !data ? undefined : data ? { n: counted, capped } : "failed";
  useEffect(() => { onCount(canRead ? count : { n: 0 }); }, [onCount, canRead, count && typeof count === "object" ? count.n : count, capped]); // eslint-disable-line react-hooks/exhaustive-deps
  const alertCount = data?.openRiskAlertCount ?? 0;
  useEffect(() => { onAlert(alertCount > 0); }, [onAlert, alertCount]);
  const switchWaiting = data?.switchCases?.filter((row) => row.status === "MAKER_DONE").length ?? 0;
  const activity = useMemo(() => [
    ...(pending.length ? [`有 ${pending.length} 次操作结果未知`] : []),
    ...(switchPending.length ? [`有 ${switchPending.length} 次收款或出款开关操作结果未知`] : []),
    ...(switchWaiting ? [`有 ${switchWaiting} 个开关提案待另一位管理员复核`] : []),
    ...(proposalActivity.unknown ? [`共同充值规则有 ${proposalActivity.unknown} 项提案结果待核对`] : []),
    ...(proposalActivity.awaitingApproval ? [`共同充值规则有 ${proposalActivity.awaitingApproval} 项提案待审批`] : []),
  ], [pending.length, switchPending.length, switchWaiting, proposalActivity.unknown, proposalActivity.awaitingApproval]);
  useEffect(() => { onActivity(activity); }, [onActivity, activity]);

  const command = async (path: string, body?: Record<string, unknown>, success?: (receipt: D1ReviewReceipt) => string, relatedObject?: D1RelatedObject) => {
    if (busy) throw new Error("上一项操作还在处理，请稍后再试");
    const authEpoch = adminAuthLifecycleEpoch();
    setBusy(true);
    try {
      const result = await financeAdminRequest<unknown>(path, {
        method: "POST", body: body ? JSON.stringify(body) : undefined,
        idempotencyPrefix: "cregis-ops", bankManualAuthEpoch: authEpoch, relatedObject,
      });
      // 入金复核的回执已在 financeAdminRequest 里校验过（坏回执按结果未知处理，到不了这里），成功提示按回执写（OP-60）。
      if (authEpoch === adminAuthLifecycleEpoch()) toast(success ? success(result as D1ReviewReceipt) : cregisSubmissionText(path, result), "success");
      if (path.startsWith("/cregis/dust-observations/") && authEpoch === adminAuthLifecycleEpoch()) {
        setDustDrafts(current => current.filter(draft => draft.path !== path));
        reloadDust();
      }
    } catch (failure) {
      if (path.startsWith("/cregis/dust-observations/") && failure instanceof DRequestError
        && (failure.reasonCode === "CREGIS_DUST_OBSERVATION_CHANGED" || failure.reasonCode === "CREGIS_DUST_OBSERVATION_MISSING")) {
        throw new ConfirmReadConflict(undefined, displayAdminError(failure), true);
      }
      throw failure;
    } finally {
      if (authEpoch === adminAuthLifecycleEpoch()) {
        setBusy(false);
        syncPending();
        await refresh(true);
      }
    }
  };

  type ConfirmSpec = { kind: OperatorBriefKind; action: string; title: string; detail: string; path: string; body?: Record<string, unknown>;
    confirmLabel: string; danger?: boolean; effect: ReactNode; facts?: ReactNode; completion: string; businessForm?: Parameters<DCtx["openActionConfirm"]>[0]["businessForm"];
    toBody?: (form: Record<string, string> | undefined, value?: string) => Record<string, unknown>; optionalPolicy?: boolean;
    edit?: Parameters<DCtx["openActionConfirm"]>[0]["edit"]; content?: ReactNode; initialReason?: string; reasonMax?: number;
    /** 执行摘要「提交前」按这个动作写（OP-53）；影响已在 completion 常显，不再写一遍。 */
    check?: string; success?: (receipt: D1ReviewReceipt) => string; relatedObject?: D1RelatedObject; beforeWrite?: () => Promise<void> };
  const confirmCommand = (spec: ConfirmSpec) => {
    const held = d1PendingObjectReason(spec.path, spec.body, spec.relatedObject);
    if (held) { toast(held, "warn"); return; }
    const authEpoch = adminAuthLifecycleEpoch();
    openActionConfirm({ briefKind: spec.kind,
      action: spec.action, title: spec.title, detail: spec.detail, reasonMin: 10, reasonMax: spec.reasonMax ?? 255,
      confirmLabel: spec.confirmLabel, confirmTone: spec.danger ? "danger" : "primary",
      effect: spec.effect, facts: spec.facts, content: spec.content, completionCopy: spec.completion, businessForm: spec.businessForm, edit: spec.edit,
      reasonPolicyOptional: spec.optionalPolicy, initialReason: spec.initialReason,
      statedBrief: spec.check ? { impact: "", check: spec.check } : undefined,
      run: async (reason, _value, form) => {
        if (authEpoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
        if (spec.beforeWrite) await spec.beforeWrite();
        if (authEpoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
        return command(spec.path, { ...spec.body, ...spec.toBody?.(form, _value), reason }, spec.success, spec.relatedObject);
      },
    });
  };
  const approval = <StatusTag tone="progress" filled>另一位管理员复核后生效</StatusTag>;
  const now = <StatusTag tone="progress" filled>立即生效</StatusTag>;
  // 出款总闸三网共用：打开时 TRC20 留着的提现和自动流程开关会跟着生效。只提醒，不拦提交（F09）。

  const loadMoreAlerts = async (beforeId: number) => {
    setBusy(true);
    const signal = alertsRead.start();
    try {
      const rows = await financeAdminRequest<ExceptionRow[]>(`/cregis/risk-alerts/${beforeId}`, { signal });
      if (signal?.aborted) return;
      setExtraAlerts((previous) => [...previous, ...rows]);
    } catch (failure) {
      if (!signal?.aborted) toast(`告警加载失败：${displayAdminReadError(failure)}`, "error");
    } finally { setBusy(false); }
  };
  const loadMoreReviewCases = async (request?: ReviewLookupRequest) => {
    if (busy || loading || !hasMoreReviewCases) return;
    const current = sequence.current, authEpoch = adminAuthLifecycleEpoch();
    const intent = reviewIntent.current;
    const signal = casesRead.start();
    const isCurrent = () => !signal?.aborted && current === sequence.current && authEpoch === adminAuthLifecycleEpoch();
    let beforeId = reviewCases.length ? String(reviewCases.at(-1)?.id) : null;
    let loaded = reviewCases.length;
    setBusy(true);
    setReviewPageError("");
    if (request) setReviewLookup({ ...request, status: "searching" });
    try {
      do {
        const rows = parseExceptionUserRows(await financeAdminRequest<unknown>(beforeId === null ? "/cregis/review-cases" : `/cregis/review-cases/before/${exceptionId(beforeId)}`, { bankManualAuthEpoch: authEpoch, signal }));
        if (!isCurrent()) return;
        for (const row of rows) {
          const id = String(row.id);
          if (!isExceptionId(id) || (beforeId !== null && BigInt(id) >= BigInt(beforeId)) || !isExceptionId(String(row.cid))) {
            throw new Error("收到的数据不完整，已停止显示");
          }
          beforeId = id;
        }
        setExtraReviewCases(previous => [...previous, ...rows]);
        loaded += rows.length;
        if (rows.length < REVIEW_CASE_PAGE_SIZE) setReviewCasesExhausted(true);
        if (!request || intent !== reviewIntent.current) return;
        const existing = findOpenReviewCase(request.target.cid, rows, request.target.lowAmount ? undefined : request.target.sourceId);
        if (existing) {
          if (request.target.lowAmount) closeClaim();
          openReviewCase(existing);
          return;
        }
        if (rows.length < REVIEW_CASE_PAGE_SIZE) break;
      } while (loaded < reviewCaseCount);
      await showReviewTarget(request.target, request.source);
    } catch (failure) {
      if (!isCurrent()) return;
      const message = displayAdminReadError(failure);
      if (!request) setReviewPageError(message);
      else if (intent === reviewIntent.current) setReviewLookup({ ...request, status: "failed", message });
    } finally {
      if (request && isCurrent()) setReviewLookup(value => value?.status === "searching" ? null : value);
      setBusy(false);
    }
  };
  const userHref = useD1UserDetailHref();
  const reviewCases = [...(data?.reviewCases ?? []), ...extraReviewCases];
  // 从异常行、异常抽屉和页首「重新核对」发起的查找，失败只在发起处说（DT-12）；页脚只管手填 CID 发起的和普通翻页。
  const footerLookupFailed = reviewLookup?.status === "failed" && reviewLookup.source.kind === "manual";
  const reviewMoreError = footerLookupFailed ? reviewLookup.message : reviewPageError;
  const reviewCaseCount = data?.openReviewCaseCount ?? 0;
  const hasMoreReviewCases = !reviewCasesExhausted && reviewCases.length < reviewCaseCount;
  const openCases = reviewCases.filter(row => row.status === "MAKER_DONE" || row.status == null);
  // CID 在同一项目内唯一，用原十进制字符串匹配已加载的工单。
  const findOpenReviewCase = (cid: string, cases = reviewCases, eventId?: string) =>
    findCregisPendingReviewCase(cases, cid, eventId);
  const reviewAdvisor = useAdvisorColumn(openCases.map(getCregisUser).filter(user => user !== null));

  if (!canRead) return <BlockState state="denied" title="无权限访问" detail="这个账号没有 USDT 收款的读取权限。" />;

  const alerts = [...(data?.riskAlerts ?? []), ...extraAlerts];
  const readBlock = loading ? "正在加载最新数据" : reviewLookup?.status === "searching" ? `正在查找 CID ${reviewLookup.target.cid} 的待复核工单`
    : busy ? "正在提交" : !data ? "收款状态没读到，刷新后再试" : undefined;
  const gate = data?.provisionGate;
  const switchState = (value: unknown): StateTone => gate?.state === "BLOCKED" ? "danger" : value ? "ok" : "neutral";
  const readRecoverySummary = async () => {
    const next = parseExceptions(await financeAdminRequest<unknown>("/cregis/exceptions"));
    setData(next);
    return next;
  };
  /** 读回这条命令改的对象现在是什么样，只给事实，不当成原命令的结果（OP-93、OP-95）。 */
  const cregisObjectReader = (record: D1PendingCommand): D1PendingItem["verify"] => {
    const kept = "状态可能是别人改的，记录继续保留。";
    if (record.path.startsWith("/cregis/address-resolutions/")) return async () => {
      const operation = record.path.endsWith("/decision") ? "decision" : "propose";
      const [, , , originalAddressId, originalCaseId] = record.path.split("/");
      const authEpoch = adminAuthLifecycleEpoch();
      const original = await financeAdminRequest<{ status: string; result?: AddressResolution["proposal"] & { addressId: string } }>(
        `/cregis/commands/address-resolution-${operation}?commandKey=${encodeURIComponent(record.commandKey)}`,
        { bankManualAuthEpoch: authEpoch },
      );
      const result = original.result;
      if (original.status === "SUCCEEDED" && result?.status && result.addressId === originalAddressId
        && result.caseId && (!originalCaseId || result.caseId === originalCaseId)) {
        if (authEpoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
        releaseD1PendingCommand(record.commandKey);
        const message = `原请求确认成功，结案单 #${result.caseId} 的处理结果为「${ADDRESS_RESOLUTION_LABEL[result.status]}」。`;
        toast(message, "success");
        await refresh(true);
        return message;
      }
      return original.status === "NOT_FOUND" ? "没有查到原请求结果。可按原操作重试。"
        : "原请求暂时没有可确认的结果，请稍后核对。";
    };
    if (record.path.startsWith("/cregis/funds-preparation/")) return async () => {
      const network = record.preparationNetwork ?? "BEP20";
      const planNo = record.path.split("/")[4];
      const original = planNo ? null : exceptionObject(JSON.parse(record.body));
      const authEpoch = adminAuthLifecycleEpoch();
      const request = { authEpoch, assertOwner: () => {
        if (authEpoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
      } };
      let beforeId: string | null = null;
      do {
        const page = await readPreparationPlans(network, beforeId, request);
        const plan = page.records.find(row => planNo ? row.planNo === planNo
          : row.kind === original?.kind && row.businessReference === original?.businessReference);
        if (plan) {
          const state = PREPARATION_STATE[String(plan.state)] ?? "状态未知";
          return `读取结果：${network} 准备单 ${text(plan.planNo)} 现在是「${state}」。${kept}`;
        }
        beforeId = page.hasMore ? page.nextBeforeId : null;
      } while (beforeId);
      return planNo ? `${network} 准备单里没找到原单 ${planNo}，请到操作记录核对；记录继续保留。`
        : `${network} 准备单里没找到业务参考号「${text(original?.businessReference)}」，请到操作记录核对；记录继续保留。`;
    };
    if (record.path.startsWith("/cregis/addresses/policy")) return async () => {
      const policy = await financeAdminRequest<Record<string, unknown>>("/cregis/addresses/policy");
      return `读取结果：地址池配置现在是第 ${text(policy.version)} 版，自动补充${policy.enabled ? "开启" : "关闭"}，备用目标 ${text(policy.target)} 个。${kept}`;
    };
    const network = new URLSearchParams(record.path.split("?")[1] ?? "").get("network") as FundsNetwork | null;
    if (record.path.startsWith("/cregis/addresses/provision") && network) return async () => {
      const next = await readRecoverySummary();
      const pool = poolOf(next, network);
      return pool?.available ? `读取结果：${network} 可分配 ${pool.unassigned}、待创建 ${pool.queued ?? 0}、总计 ${pool.total}。看待创建有没有多出这一个，再到操作记录确认。` : `读取结果：${network} 地址池暂时读不到。记录继续保留。`;
    };
    if (record.path.startsWith("/cregis/reconciliation/run") && network) return async () => {
      const next = await readRecoverySummary();
      const run = next.reconcileRuns?.find(row => rowNetwork(row) === network);
      return run ? `读取结果：${network} 最近一次完整对账「${cregisStateText(run.status)}」，${time(run.completedAt ?? run.startedAt)}（${zoneLabel()}）。${kept}` : `读取结果：${network} 还没有完整对账记录。${kept}`;
    };
    if (record.path.startsWith("/cregis/review-cases")) return async () => {
      const next = await readRecoverySummary();
      let cid = "";
      try { cid = String((JSON.parse(record.body) as { cid?: unknown }).cid ?? ""); } catch { /* 复核决定的 body 里没有 cid */ }
      const id = record.path.split("/")[3];
      const found = (next.reviewCases ?? []).find(row => (id && id !== "" && String(row.id) === id) || (cid && String(row.cid) === cid));
      return found ? `读取结果：复核工单 #${text(found.id)} 现在是「${cregisStateText(found.status)}」。${kept}` : `读取结果：待复核列表里没有这条工单，可能已经处理完。请到操作记录确认。`;
    };
    return cregisExceptionReader(record);
  };
  const pendingItem = (record: D1PendingCommand): D1PendingItem => {
    const refundChallenge = record.path === "/cregis/exception-ownership/challenges"
      && exceptionObject(JSON.parse(record.body)).action === "REFUND_ORIGIN";
    const preparation = record.path.startsWith("/cregis/funds-preparation");
    const refund = refundChallenge || record.path.startsWith("/cregis/refunds") || record.path.startsWith("/cregis/auto-forward");
    const dustClose = record.path.startsWith("/cregis/dust-observations/");
    const canRetry = dustClose || record.path.startsWith("/cregis/address-resolutions/") ? canResolveAddress
      : preparation ? canRefund && authorities.includes("finance_d1_channel_manage")
      && authorities.includes("finance_d1_read") : refund ? canRefund : canManage;
    const restriction = cregisTrc20ReplayBlock(record, data?.switchCases, autoReplayPolicy);
    const replayable = d1CommandReplayable(record.path) && !restriction;
    const receiptRecovery = d1ReceiptCommandRecoveryState(record.commandKey);
    const readObject = cregisObjectReader(record);
    return {
      key: record.commandKey,
      label: preparation ? `${record.path.endsWith("/decision") ? exceptionObject(JSON.parse(record.body)).decision === "CANCEL" ? "取消" : "复核" : "新建"} ${record.preparationNetwork ?? "BEP20"} 资金准备单` : cregisCommandLabel(record.path),
      createdAt: record.createdAt,
      // 只能核对的原因写在行上（onlyCheck），展开后不再重复。
      onlyCheck: dustClose && !canRetry ? "这个账号没有这项权限" : restriction ? trc20ReplayReason(record, restriction) : undefined,
      hint: restriction || dustClose && !canRetry ? null : receiptRecovery ? "结论以查询原操作为准，现在的值只能参考；明确查不到才能按原操作重试，不会重复执行。"
        : (replayable ? "现在的值只能参考；按原操作重试不会重复执行。"
        : "这项操作不能按原操作重试。「读取现在的值」只显示现在的状态，记录保留到关掉浏览器标签页。"),
      blocked: record.expiresAt <= Date.now() ? D1_COMMAND_EXPIRED_TEXT : !canRetry ? "这个账号没有这项权限"
        : receiptRecovery ? recoveryNext(receiptRecovery).block : undefined,
      auditHref: "/platform/audit?domain=D",
      summaryOnly: !readObject,
      verify: dustClose ? undefined : readObject ?? (async () => {
        await readRecoverySummary();
        return record.path === "/cregis/exception-ownership/challenges"
          ? "生成签名原文不动钱；重新读到的现状不能证明原操作的结果，记录继续保留。请按原操作重试取回原文。"
          : "收款状态已刷新。状态可能是别人改的，记录继续保留。";
      }),
      queryOriginal: receiptRecovery && (!dustClose || canRetry) ? async () => {
        const found = await readD1CregisCommandResult(record.commandKey);
        if (found?.status === "SUCCEEDED") {
          if (found.result.status === "DUST_CLOSED") {
            reloadDust();
            return { settled: true, line: DUST_SUCCESS };
          }
          return { settled: true, line: `${settledText({ status: found.status })} ${reviewReceiptText(found.result)}` };
        }
        if (found?.conclusion === "not-executed") {
          const { reason } = exceptionObject(JSON.parse(record.body));
          // 结论按命令保留，同一笔重新确认时取最近一次的理由。
          const draft = { key: record.commandKey, path: record.path, reason: typeof reason === "string" ? reason : "" };
          setDustDrafts(current => [draft, ...current.filter(item => item.key !== draft.key)]);
          return { line: null }; // 待确认行随查询解除，结论由 failedDustRows 显示。
        }
        if (found?.status === "NOT_FOUND") {
          const next = recoveryNext(d1ReceiptCommandRecoveryState(record.commandKey) ?? receiptRecovery);
          return { line: `按原号没有查到这次操作。${next.canRetry ? "可以按原操作重试，不会重复执行。" : next.block}` };
        }
        if (found?.conclusion === "rejected") {
          return { line: `查到原操作当时被系统拒绝：${displayAdminError(found.error.message)} 记录已解除，原理由已保留，可以重新核对后再提交。` };
        }
        // 其余 FAILED 不解锁：明确拒绝但还没核实可以解除的，照实写被拒；其他按结果未知。
        if (found?.status === "FAILED" && found.error) {
          const refused = isExplicitRejection({ status: found.error.code, reasonCode: found.error.message });
          return { line: refused ? `查到原操作当时被系统拒绝：${displayAdminError(found.error.message)} 记录继续保留，到操作记录与审批核对。`
            : "查到原操作当时没有拿到明确结果，现在仍算结果未知，记录继续保留，到操作记录与审批核对。" };
        }
        if (found?.status === "PROCESSING") return { line: "原操作还在执行，记录继续保留，稍后再查。" };
        if (found?.status === "MISMATCH") return { line: "按原号查到的操作和这条记录对不上，记录继续保留，到操作记录与审批核对。" };
        return { line: found ? "查询没有得到确定结果，记录继续保留，到操作记录与审批核对。" : "这次查询没有得出结论，记录继续保留，可以再查一次。" };
      } : undefined,
      retry: replayable && (!dustClose || canRetry) ? async () => {
        const authEpoch = adminAuthLifecycleEpoch();
        setBusy(true);
        try {
          const result = await retryD1PendingCommand(record.commandKey);
          if (dustClose && authEpoch === adminAuthLifecycleEpoch()) {
            reloadDust();
            toast(DUST_SUCCESS, "success");
          }
          if (authEpoch === adminAuthLifecycleEpoch() && record.path === "/cregis/exception-ownership/challenges") {
            const request = exceptionObject(JSON.parse(record.body));
            request.sourceId = String(request.sourceId);
            setRecoveredChallenge({ request, challenge: exceptionObject(result) });
            const entry = entries.find(item => {
              const source = claimSource(item);
              return source?.sourceType === request.sourceType && source?.sourceId === request.sourceId;
            });
            if (entry?.row.status === "REVIEW_HOLD") {
              openReviewHoldRefund(entry.row, { canRefund, readBlock, reviewCases, refundCases }, setClaim);
            } else if (entry) {
              setClaim(claimSource(entry));
            } else if (request.sourceType === "EVENT" && isExceptionId(request.cid)) {
              const row = exceptionObject(await financeAdminRequest<unknown>(`/cregis/low-amount-target/${request.cid}`,
                { bankManualAuthEpoch: authEpoch }));
              if (authEpoch === adminAuthLifecycleEpoch() && row.status === "DUST_HOLD"
                  && String(row.cid) === request.cid && String(row.id) === request.sourceId) {
                setClaim(lowAmountSource({ ...row, ...parseCustomerPhoneFields(row), d1User: parseCregisUser(row, row.userId,
                  () => { throw new Error("收到的原充值资料不完整"); }, "mark-unreadable") }));
              }
            }
          }
        } finally { if (authEpoch === adminAuthLifecycleEpoch()) setBusy(false); }
      } : undefined,
      release: () => releaseD1PendingCommand(record.commandKey),
      after: () => { syncPending(); void refresh(true); if (!dustClose) setChildKey(value => value + 1); },
    };
  };
  const switchItem = (record: D1PendingCommand): D1PendingItem => {
    const restriction = cregisTrc20ReplayBlock(record, data?.switchCases);
    return {
    key: record.commandKey,
    label: record.path === "/cregis/switch-cases" ? "开关提案" : record.path === "/cregis/switches/emergency-off" ? "紧急停用三网" : "开关提案复核",
    createdAt: record.createdAt,
    onlyCheck: restriction ? trc20ReplayReason(record, restriction) : undefined,
    hint: restriction ? null : "请按原请求恢复，不要另建提案或重新填写理由。",
    blocked: record.expiresAt <= Date.now() ? D1_COMMAND_EXPIRED_TEXT : canManage ? undefined : "这个账号没有这项权限",
    verify: async () => {
      const next = parseExceptions(await financeAdminRequest<unknown>("/cregis/exceptions"));
      setData(next);
      const payout = next.provisionGate.payoutEnabled;
      const pending = next.switchCases?.filter(row => row.status === "MAKER_DONE").length;
      const nets = (next.networkSwitches ?? []).map(row => `${text(row.network)} 充值${row.depositEnabled ? "开" : "关"}`).join("、");
      return `读取结果：${nets || "各网充值开关读不到"}，链上出款${payout === undefined ? "读不到" : payout ? "开" : "关"}，待复核提案${pending === undefined ? "读不到" : ` ${pending} 个`}。状态可能是别人改的，记录继续保留。`;
    },
    auditHref: "/platform/audit?domain=D",
    retry: restriction ? undefined : async () => { setBusy(true); try { await retryD1PendingCregisSwitchCommand(record.commandKey); } finally { setBusy(false); } },
    release: () => releaseD1PendingCommand(record.commandKey),
    after: () => { syncPending(); void refresh(true); },
    };
  };
  const pendingItems = pending.map(pendingItem).concat(switchPending.map(switchItem));
  const openActionConfirm = withD1Recovery(ctx.openActionConfirm, key => {
    const record = listD1PendingCommands().find(item => item.commandKey === key);
    if (record) return pendingItem(record);
    const switchRecord = listD1PendingCregisSwitchCommands().find(item => item.commandKey === key);
    return switchRecord && switchItem(switchRecord);
  });
  const entryIndex = entry ? entries.indexOf(entry) : -1;
  const entryUser = entry ? getCregisUser(entry.row) : null;
  const lowAmountSource = (row: ExceptionRow): ClaimSource => ({
    sourceType: "EVENT", sourceId: String(row.id), title: `低额入金 #${text(row.id)} · ${amount(row.grossAmount)} USDT`,
    network: reportedReviewNetwork(row) ?? null, allowedActions: ["LOW_AMOUNT_CREDIT", "REFUND_ORIGIN"], user: getCregisUser(row),
    cid: isExceptionId(row.cid) ? row.cid : undefined,
  });
  const closeClaim = () => { setClaim(null); setRecoveredChallenge(null); };
  const unattributedSource = (row: ExceptionRow): ClaimSource => ({
    sourceType: "OBSERVATION", sourceId: String(row.id), title: `未归属入金 #${text(row.id)} · ${amount(row.rawAmount)} USDT`,
    network: rowNetwork(row), allowedActions: ["CLAIM_CREDIT", "REFUND_ORIGIN"], user: getCregisUser(row),
  });
  const claimSource = (item: ExceptionEntry): ClaimSource | null => {
    if (item.queue === "unattributed") return unattributedSource(item.row);
    if (item.queue === "heldDeposits") return item.row.status === "DUST_HOLD" ? lowAmountSource(item.row) : reviewHoldRefundSource(item.row);
    return null;
  };
  const availableClaimSources = entries.map(claimSource).filter((source): source is ClaimSource => !!source);
  if (claim && claim.allowedActions.length > 1 && !availableClaimSources.some(source => source.sourceType === claim.sourceType && source.sourceId === claim.sourceId)) {
    availableClaimSources.push(claim);
  }
  const heldDeliverySource = (item: ExceptionEntry) => {
    if (item.queue !== "heldDeliveries") return undefined;
    const observation = findCregisHeldDeliveryObservation(item.row, unattributedRows);
    return observation ? unattributedSource(observation) : undefined;
  };
  const entryAction = (item: ExceptionEntry, kind: "exception-row" | "exception-drawer"): { label: string; block?: string; short?: string; caseId?: string; note?: string; error?: { title: string; reason: string }; loading?: boolean; run: () => void } | null => {
    if (!canManage) return null;
    if (item.queue === "dustObservations") {
      if (!canCloseDust) return null;
      const { row } = item;
      const path = `/cregis/dust-observations/${exceptionId(row.observationId)}/close`;
      const block = readBlock ?? d1PendingObjectReason(path);
      const user = getCregisUser(row);
      return { label: DUST_CLOSE, block, short: block && !readBlock ? PENDING_SHORT : undefined, run: () => {
        if (block) return;
        confirmCommand({
          kind: "funds", title: DUST_CLOSE, action: cregisCommandLabel(path), confirmLabel: DUST_CLOSE, path,
          detail: DUST_EFFECT, completion: DUST_EFFECT, check: "核对链上记录后可以不入账结案。",
          danger: true, effect: <>{now}<IrreversibleTag /></>, reasonMax: 200, initialReason: dustDrafts.find(draft => draft.path === path)?.reason,
          facts: <Facts>
            <Fact k="金额" lead tone="role-1" unit="USDT">{text(row.rawAmount)}</Fact>
            <Fact k="链上记录">#{text(row.observationId)}</Fact>
            <Fact k="网络">{text(row.network)}</Fact>
            <Fact k="用户">{user ? <D1UserText row={user} /> : "—"}</Fact>
            <Fact k="交易哈希"><LongValue value={text(row.txid)} kind="hash" label="交易哈希" /></Fact>
            <Fact k="日志序号">{text(row.logIndex)}</Fact>
            <Fact k="地址"><LongValue value={text(row.address)} kind="address" label="地址" /></Fact>
          </Facts>,
          success: () => DUST_SUCCESS,
        });
      } };
    }
    const observationId = kind === "exception-drawer" ? observedReviewId(item) : undefined;
    if (observationId) {
      const block = readBlock ?? d1PendingObjectReason(reviewProposalPath("BEP20", false, observationId));
      // 等链上确认时先说系统会自动处理；人工核对是另一条路，同样要确认数够（ISS-R3-02，后端 CHAIN_NOT_FINAL）。
      const note = cregisExceptionErrorCode(item.row) === "AWAITING_CONFIRMATIONS" ? "链上确认数够了系统会自动处理，不用操作；「人工核对」是另一条路，同样要等链上确认数够。" : undefined;
      return { label: "人工核对", block, note, run: () => {
        reviewIntent.current++;
        setReview({ cid: "", network: "BEP20", observationId,
          draft: rejectedRows.find(row => row.observationId === observationId)?.draft });
      } };
    }
    if (item.queue === "heldDeposits" && item.row.status === "REVIEW_HOLD" && item.row.cid != null) {
      const network = reportedReviewNetwork(item.row) ?? undefined;
      const cid = String(item.row.cid);
      const sourceId = String(item.row.id);
      const relatedObject = isExceptionId(sourceId) ? { sourceType: "EVENT", sourceId } : undefined;
      const refund = findCregisEventRefund(refundCases, sourceId);
      const block = readBlock
        ?? (refund ? `已有原路退款工单 #${text(refund.id)}，入账和退款只能选一种，在「退款工单」里处理` : undefined)
        ?? d1PendingObjectReason(reviewProposalPath(network), { cid }, relatedObject);
      // 行内只放得下原因加短去向（D1H-13）；整句在悬停和详情底栏。
      const blockShort = readBlock ? undefined : refund ? `已有退款 #${text(refund.id)}，去退款工单` : block ? PENDING_SHORT : undefined;
      const disposition = getCregisHeldDepositDisposition(item.row);
      // 同一 CID 已有待复核工单：入口直接打开它，不再发起新提案（OP-64、OP-75）。退款也被它挡住，合成一句（N14）。
      const existing = findOpenReviewCase(cid, reviewCases, relatedObject?.sourceId);
      const open = () => { if (!block) openReviewForProposal({ cid, network, sourceId: relatedObject?.sourceId, draft: draftFor(cid) }, { kind, entryKey: item.key }); };
      if (existing) return { label: "打开工单", block, short: blockShort, caseId: text(existing.id),
        note: `已有待复核的入账工单 #${text(existing.id)}，不能再发起${disposition.refundOrigin ? "或原路退款" : ""}，在工单里复核或拒绝。`, run: open };
      // 用户账户挡住入账时按处置导出置灰，原因常显（F1、DP-03）。
      const creditBlock = block ?? (disposition.creditBlocked ? ACCOUNT_CREDIT_BLOCK[disposition.account] : undefined);
      const creditShort = blockShort ?? (!block && disposition.creditBlocked ? ACCOUNT_ROW_BLOCK[disposition.account] : undefined);
      const run = () => { if (!creditBlock) open(); };
      // 从这一行或它的抽屉发起的查找，进度和失败就在发起处显示；重试接着原 CID 查（ST-34、ST-35）。
      const lookup = (reviewLookup?.source.kind === "exception-row" || reviewLookup?.source.kind === "exception-drawer")
        && reviewLookup.source.entryKey === item.key ? reviewLookup : undefined;
      if (lookup?.status === "failed") return { label: "重试", block: creditBlock, short: creditShort, error: { title: "待复核工单加载失败", reason: lookup.message }, run: retryReviewLookup };
      // 地址分配记录修好前两种处置都会被拒（fix2 allocationAnchorRequiresVerification、N01），底栏先写这一句。
      const note = disposition.allocationAnchorRequiresVerification ? "地址分配记录修好前，入账和原路退款都过不了；先联系值班人员核对" : undefined;
      return { label: "入金复核", block: creditBlock, short: creditShort, note, loading: lookup?.status === "searching", run };
    }
    const source = item.queue === "heldDeliveries" ? heldDeliverySource(item) : claimSource(item);
    if (source && item.row.status !== "REVIEW_HOLD") return { label: source.allowedActions.includes("LOW_AMOUNT_CREDIT") ? "处置低额入金" : "认领或退款", block: readBlock, run: () => setClaim(source) };
    return null;
  };
  // 待人工复核行的第二个入口：原路退款（B242）。没有退款权限就不出现（OP-124）；被另一种处置占用时禁用并写原因（OP-126、OP-64）。
  const refundAction = (item: ExceptionEntry): { block?: string; short?: string; reviewCaseId?: string; run: () => void } | null => {
    if (!canRefund || item.queue !== "heldDeposits") return null;
    const source = reviewHoldRefundSource(item.row);
    if (!source?.cid) return null;
    const review = findCregisPendingReviewCase(reviewCases, source.cid, source.sourceId);
    const refund = findCregisEventRefund(refundCases, source.sourceId);
    const block = readBlock
      ?? (review ? `已有待复核的入账工单 #${text(review.id)}，入账和退款只能选一种` : undefined)
      ?? (refund ? `已有原路退款工单 #${text(refund.id)}，入账和退款只能选一种，在「退款工单」里处理` : undefined)
      ?? d1PendingObjectReason("/cregis/review-cases", { cid: source.cid }, source);
    const short = readBlock ? undefined : review ? `已有入账工单 #${text(review.id)}，去复核工单`
      : refund ? `已有退款 #${text(refund.id)}，去退款工单` : block ? PENDING_SHORT : undefined;
    return { block, short, reviewCaseId: review ? text(review.id) : undefined, run: () => { openReviewHoldRefund(item.row, { canRefund, readBlock, reviewCases, refundCases }, setClaim); } };
  };
  const proposal = resolution?.proposal;
  const resolutionMaker = canResolveAddress && proposal?.makerId != null
    ? <D1MakerInline identity={proposal.makerIdentity} name={proposal.makerName} fallback={text(proposal.makerId)} own={proposal.makerId === String(adminId)} />
    : undefined;
  const pendingResolution = proposal?.status === "MAKER_DONE" && proposal.caseId;
  const decisionPath = `${resolutionPath}/${proposal?.caseId}/decision`;
  const resolutionBusy = readBlock ?? (busy || loading ? "正在刷新，请稍后操作" : undefined);
  const resolutionProposalBlock = resolutionBusy ?? d1PendingObjectReason(resolutionPath);
  const decisionBlock = proposal?.makerId === String(adminId) ? "请由另一位有权限的管理员复核"
    : resolutionBusy ?? d1PendingObjectReason(decisionPath);
  const resolutionFacts = <Facts><Fact k="地址编号">#{addressId}</Fact><Fact k="网络">{entry ? rowNetwork(entry.row) ?? "待核实" : "待核实"}</Fact></Facts>;
  const submitResolution = () => confirmCommand({
    kind: "record", action: "提交地址结案", title: "提交地址结案", detail: "请填写可追溯的 Cregis 核实凭证。",
    path: resolutionPath, confirmLabel: "提交复核", facts: resolutionFacts, effect: "待复核",
    completion: "提交后由另一位管理员复核，地址状态暂时保持。",
    businessForm: {
      kind: "multi-field",
      fields: [
        { key: "outcome", label: "核实结果", inputKind: "select", mustChoose: true, segments: true, options: Object.keys(ADDRESS_OUTCOME_LABEL), optionLabels: ADDRESS_OUTCOME_LABEL },
        { key: "confirmedAddress", label: "Cregis 收款地址", required: true, maxLength: 128, visibleWhen: { key: "outcome", equals: "ADDRESS_CREATED" } },
        { key: "evidenceReference", label: "凭证编号或链接", required: true, maxLength: 255, placeholder: "如 Cregis 工单编号或对账凭证链接" },
      ],
    },
    toBody: form => ({
      outcome: form?.outcome, evidenceReference: form?.evidenceReference?.trim(),
      ...(form?.outcome === "ADDRESS_CREATED" ? { confirmedAddress: form.confirmedAddress?.trim() } : {}),
    }),
  });
  const decideResolution = (decision: "APPROVE" | "REJECT") => {
    const approve = decision === "APPROVE";
    const facts = <Facts>
      <Fact k="地址编号">#{addressId}</Fact>
      <Fact k="结案单">#{proposal?.caseId}</Fact>
      {proposal?.outcome && <Fact k="核实结果">{ADDRESS_OUTCOME_LABEL[proposal.outcome]}</Fact>}
      {canResolveAddress && proposal?.evidenceReference && <Fact k="凭证"><LongValue value={proposal.evidenceReference} kind="whole" label="凭证" /></Fact>}
      {canResolveAddress && proposal?.outcome === "ADDRESS_CREATED" && proposal.confirmedAddress && <Fact k="拟用地址"><LongValue value={proposal.confirmedAddress} kind="address" label="拟用地址" /></Fact>}
      {resolutionMaker && <Fact k="发起人">{resolutionMaker}</Fact>}
      {proposal?.makerReason && <Fact k="申请说明">{proposal.makerReason}</Fact>}
    </Facts>;
    confirmCommand({
      kind: "record", title: approve ? "通过地址结案" : "拒绝地址结案", detail: "请核对详情里的凭证和核实结果。",
      action: approve ? "通过地址结案" : "拒绝地址结案", confirmLabel: approve ? "确认通过" : "确认拒绝",
      path: decisionPath, body: { decision }, facts, effect: approve ? "立即生效" : "拒绝申请",
      completion: !approve ? "拒绝后原记录继续待核对，可以补齐凭证后重新提交。"
        : proposal?.outcome === "ADDRESS_CREATED" ? "通过后地址进入链上核验。核验通过后才可分配。"
        : "通过后这条记录退出待核对列表。充值恢复需另行复核。",
    });
  };
  const openReviewCase = (row: ExceptionRow, draft = draftFor(String(row.cid), String(row.id))) => {
    reviewIntent.current++;
    setReview({ cid: String(row.cid), network: reportedReviewNetwork(row), caseRow: row, draft });
  };
  const showReviewTarget = async (target: ReviewTarget, source: ReviewLookupSource) => {
    if (source.kind === "manual") {
      const intent = reviewIntent.current;
      const authEpoch = adminAuthLifecycleEpoch();
      const signal = targetRead.start();
      let result: unknown;
      try {
        result = await financeAdminRequest<unknown>(`/cregis/low-amount-target/${exceptionId(target.cid)}`, { bankManualAuthEpoch: authEpoch, signal });
      } catch (failure) {
        if (signal?.aborted) return;
        throw failure;
      }
      if (signal?.aborted || intent !== reviewIntent.current || authEpoch !== adminAuthLifecycleEpoch()) return;
      const row = exceptionObject(result);
      if (row.status === "DUST_HOLD") {
        setClaim(lowAmountSource({ ...row, ...parseCustomerPhoneFields(row), d1User: parseCregisUser(row, row.userId, () => { throw new Error("收到的原充值资料不完整"); }, "mark-unreadable") }));
        return;
      }
    }
    if (target.lowAmount) closeClaim();
    setReview(target);
  };
  const openReviewForProposal = (target: ReviewTarget, source: ReviewLookupSource) => {
    setReviewLookup(null);
    const existing = findOpenReviewCase(target.cid, reviewCases, target.lowAmount ? undefined : target.sourceId);
    if (existing) {
      if (target.lowAmount) closeClaim();
      openReviewCase(existing);
    }
    else if (hasMoreReviewCases) void loadMoreReviewCases({ target, source });
    else if (source.kind === "manual") {
      setReviewLookup({ target, source, status: "searching" });
      void showReviewTarget(target, source)
        .catch(failure => toast(displayAdminReadError(failure), "error"))
        .finally(() => setReviewLookup(value => value?.target === target ? null : value));
    } else void showReviewTarget(target, source);
  };
  const retryReviewLookup = () => {
    if (reviewLookup?.status !== "failed" || !canManage || readBlock) return;
    const { target, source } = reviewLookup;
    if ((source.kind === "exception-row" || source.kind === "exception-drawer")
      && d1PendingObjectReason(reviewProposalPath(target.network, target.lowAmount), { cid: target.cid },
        target.sourceId ? { sourceType: "EVENT", sourceId: target.sourceId } : undefined)) return;
    openReviewForProposal(target, source);
  };
  // 已核实被拒的复核：原对象已解锁，原输入留着；「重新核对」和正常入口都只打开复核抽屉带上原输入，人确认后走新的操作编号，不自动提交，不用老号重试。
  const rejectedRows = rejectedReviews.map(record => {
    const original = exceptionObject(JSON.parse(record.body));
    const [route, query = ""] = record.path.split("?");
    const caseId = route.split("/")[3];
    const caseRow = caseId ? reviewCases.find(row => String(row.id) === caseId) : undefined;
    const params = new URLSearchParams(query);
    const network = FUNDS_NETWORKS.find(item => item === params.get("network"));
    const lowAmount = params.get("lowAmount") === "true";
    const sourceId = record.relatedObject && "sourceId" in record.relatedObject ? record.relatedObject.sourceId
      : lowAmount && original.sourceType === "EVENT" && isExceptionId(String(original.sourceId)) ? String(original.sourceId) : undefined;
    const observationId = params.get("observationId") ?? undefined;
    const label = cregisCommandLabel(record.path);
    const refusal = displayAdminError(record.reviewRejection.message);
    const draft: ReviewDraft = { label, refusal, reason: typeof original.reason === "string" ? original.reason : "",
      decision: original.decision === "APPROVE" || original.decision === "REJECT" ? original.decision : undefined };
    const block = readBlock ?? (caseId && !caseRow ? `工单 #${caseId} 不在已加载的待复核工单里，可能已经处理完；刷新或加载更早工单后再看` : undefined);
    // 从这条提醒发起的查找，进度和失败就在这条上说；重试接着原 CID 查（ST-34、ST-35、DT-12）。
    const lookup = reviewLookup?.source.kind === "rejected-proposal" && reviewLookup.source.rowKey === record.commandKey ? reviewLookup : undefined;
    const failed = lookup?.status === "failed" ? lookup.message : undefined;
    const next = failed !== undefined ? `待复核工单加载失败：${failed}`
      : lookup?.status === "searching" ? `${block ?? "正在查找待复核工单"}。`
        : block ? `现在不能重新核对：${block}。` : "重新核对最新证据后再确认，会用新的操作编号提交。";
    return {
      key: record.commandKey, caseId, cid: String(original.cid), observationId, draft,
      label: caseId ? `${label} · 工单 #${caseId}` : `${label} · CID ${text(original.cid)}`,
      // 业务阻断的原因常显在行里，不只放在按钮悬停上（OP-126）。
      text: `查到原操作当时被系统拒绝：${refusal} 记录已解除，原理由已保留。${next}`,
      action: failed !== undefined
        ? <Button size="sm" disabledReason={block} onClick={retryReviewLookup}>重试</Button>
        : <Button size="sm" disabledReason={block} loading={lookup?.status === "searching"} onClick={() => caseRow
          ? openReviewCase(caseRow, draft)
          : openReviewForProposal({ cid: String(original.cid), network, lowAmount, observationId, sourceId, draft }, { kind: "rejected-proposal", rowKey: record.commandKey })}>重新核对</Button>,
    };
  });
  // 新的在前：同一工单或 CID 取最近一次被拒的原输入。
  const draftFor = (cid: string, caseId?: string) => rejectedRows.find(row => caseId ? row.caseId === caseId : !row.caseId && row.cid === cid)?.draft;
  const existingCase = review && !review.caseRow ? findOpenReviewCase(review.cid, reviewCases, review.lowAmount ? undefined : review.sourceId) : undefined;
  const drawerReview = existingCase ? {
    cid: String(existingCase.cid), network: reportedReviewNetwork(existingCase), caseRow: existingCase,
    draft: draftFor(String(existingCase.cid), String(existingCase.id)),
  } : review;
  const manualReviewBlock = readBlock ?? (isExceptionId(manualCid) ? undefined
    : /^[1-9]\d{18,}$/.test(manualCid) ? "CID 超出有效号码范围" : "先填 CID，只能是数字");
  const manualCase = isExceptionId(manualCid) ? findOpenReviewCase(manualCid) : undefined;
  const openManualReview = () => {
    if (manualReviewBlock) return;
    openReviewForProposal({ cid: manualCid, draft: draftFor(manualCid) }, { kind: "manual" });
  };
  const pools = FUNDS_NETWORKS.map(network => ({ network, pool: data ? poolOf(data, network) : undefined }));
  const connected = data?.mode === "PROVIDER" || data?.mode === "provider";
  const statusSummary = !data ? (loading ? "正在加载" : "读取失败") : !connected ? "未接入"
    : [MODE_TEXT[data.mode] ?? "接入模式未知", ...pools.map(({ network, pool }) => pool?.available ? `${network} 可分配 ${pool.unassigned}` : pool || !data.addressPools ? `${network} 不可用` : `${network} 未配置`)].join(" · ");
  const reconLatest = (network: FundsNetwork) => data?.reconcileRuns?.find((row) => row.status === "COMPLETE" && rowNetwork(row) === network)?.completedAt;
  const switchCases = data?.switchCases?.filter((row) => row.status === "MAKER_DONE") ?? [];
  const pendingPayout = switchCases.find(row => row.network == null);
  const toD8 = (row: string) => reach("/finance/channels", "finance_d1_read")
    ? <Link className="rd-link" href={financeChannelHref("usdt-switches", row)} prefetch={false}>去通道管理 →</Link> : undefined;
  const pendingPayoutReason = pendingPayout ? `已有待复核的出款总闸申请 #${text(pendingPayout.id)}，复核或拒绝后才能再改` : undefined;
  const exceptionsCountText = countText(count);
  const alertTotal = data?.openRiskAlertCount;
  const openAlerts = data ? () => setAlertsOpen(true) : undefined;
  const zone = zoneLabel();
  const failedDustRows = dustDrafts.map(({ key, path }) => {
    const closable = canCloseDust && !readBlock && data?.dustObservations.some(row => row.observationId === path.split("/")[3])
      && !d1PendingObjectReason(path);
    return { key, label: cregisCommandLabel(path), text: closable ? DUST_NOT_EXECUTED : DUST_NOT_LISTED };
  });

  return <>
    <PendingNotices items={pendingItems} disabled={busy} concluded={[...rejectedRows, ...failedDustRows]} />
    {recoveredChallenge && !entries.some(item => {
      const source = claimSource(item);
      return source?.sourceType === recoveredChallenge.request.sourceType && source?.sourceId === recoveredChallenge.request.sourceId;
    }) && <Notice tone="warn" title="已取回原来的钱包签名原文"
      action={<Button size="sm" loading={loading} onClick={() => { setSub("exceptions"); void refresh(); }}>刷新异常列表</Button>}>
      来源{recoveredChallenge.request.sourceType === "OBSERVATION" ? "未归属入金" : "入金"} #{String(recoveredChallenge.request.sourceId)} 不在当前异常列表里，每类最多显示 50 条。
      请刷新后到「异常处理」按来源编号查找；仍找不到时，带上来源编号 {String(recoveredChallenge.request.sourceId)} 和签名原文编号 {String(recoveredChallenge.challenge.challengeId)} 联系值班人员核查。
    </Notice>}
    {error && <Notice tone="danger" title="USDT 收款状态加载失败" action={<Button size="sm" loading={loading} onClick={() => void refresh()}>重试</Button>}>{error}读不到时，依赖收款状态的操作都先禁用。</Notice>}
    {/* 告警只在页头结论和下面的「未解除告警」一格说，不再另起一条提示（DT-12、DP-61）。 */}
    {/* 根因只写这一处；下面的汇总带、折叠摘要和键值用同一个词（DT-12、DT-14）。 */}
    {data && (!data.depositEnabled || !data.depositCreditEnabled || !gate?.assignEnabled) && <Notice tone="warn">{connected
      ? "USDT 充值还没开放，用户现在不能用 USDT 充值；请勿向测试地址转账。"
      : "USDT 收款还没接入，用户现在不能用 USDT 充值；请勿向测试地址转账。"}</Notice>}
    {data && data.depositEnabled && data.depositCreditEnabled && gate?.assignEnabled && !gate.creditEnabled && <Notice tone="warn">仅开放试点收款地址，到账后进入人工复核，暂不自动入账；请仅按测试安排转账。</Notice>}
    {data?.addressPool?.lastError && <Notice tone="warn">{data.addressPool.lastError === "CREGIS_ADDRESS_QUOTA_EXCEEDED"
      ? "收款服务的地址额度不足，请扩容后恢复补充。" : data.addressPool.lastError === "CREGIS_ADDRESS_RATE_LIMITED"
        ? "收款服务限制了请求频率，稍后会自动继续补充。" : "收款服务暂时不接受创建地址，请检查地址额度和服务状态后再恢复。"}</Notice>}

    {(() => {
      const exposure = data && data.unresolvedExposureUsdt != null ? formatFixedAmount(data.unresolvedExposureUsdt, { decimals: 2, currency: "USDT" }) : null;
      return <DListBand label="USDT 收款" mode="summary" items={[
        {
          key: "exposure",
          label: "待处理资金",
          dot: "neutral",
          value: exposure ? exposure.display : "—",
          unit: exposure ? "USDT" : undefined,
          valueTitle: exposure?.full,
          valueAriaLabel: exposure?.full,
          zero: exposure?.isZero,
          sub: data ? `待处理回调 ${data.pendingAcceptedDeliveries ?? "—"} 笔` : undefined,
          explain: { label: "待处理资金的口径", content: "还没入账的链上收款、还没核对完的回调金额，加上还没完成的提现，各网络合计。" },
        },
        {
          key: "alerts",
          label: "未解除告警",
          dot: alertTotal == null ? "neutral" : alertCount > 0 ? "danger" : "ok",
          tone: alertCount > 0 ? "danger" : "neutral",
          value: alertTotal == null ? "—" : String(alertTotal),
          unit: alertTotal == null ? undefined : "条",
          sub: openAlerts ? (alertCount > 0 ? "点此查看紧急和严重告警" : "点此查看最近对账与告警") : undefined,
          onSelect: openAlerts,
          openLabel: openAlerts ? (alertCount > 0 ? "查看告警" : "查看最近对账与告警") : undefined,
        },
        {
          key: "assign",
          label: "地址分配",
          dot: data && connected ? (gate?.assignEnabled ? "ok" : "warn") : "neutral",
          tone: data && connected ? (gate?.assignEnabled ? "ok" : "warn") : "neutral",
          value: !data ? "—" : !connected ? "未开放" : gate?.assignEnabled ? "已开启" : "已关闭",
          sub: data && connected ? cregisStateText(gate?.state) : "关闭后用户拿不到收款地址",
        },
        {
          key: "credit",
          label: "自动入账",
          dot: data && connected ? (gate?.creditEnabled ? "ok" : "warn") : "neutral",
          tone: data && connected ? (gate?.creditEnabled ? "ok" : "warn") : "neutral",
          value: !data ? "—" : !connected ? "未开放" : gate?.creditEnabled ? "已开启" : "已关闭",
          sub: gate?.creditEnabled ? "到账后自动进用户钱包" : "关闭后到账转人工复核",
        },
      ]} />;
    })()}

    {(data || loading) && <Fold title="收款状态" icon={ShieldCheck} tone="role-other" summary={statusSummary}>
      {!data ? <BlockState state="loading" title="正在加载收款状态…" />
        : <div className="rd-stack">
          <ConfigList label="收款状态">
            <ConfigRow name="接入模式" value={MODE_TEXT[data.mode] ?? "未知"} />
            <ConfigRow name="App 收款入口" value={<SwitchTag on={data.depositEnabled}>{data.depositEnabled ? "已启用" : "已关闭"}</SwitchTag>} />
            <ConfigRow name="自动入账能力" value={!connected ? "未接入" : data.depositCreditEnabled ? "已配置" : "未配置"} />
            <ConfigRow name="链上出款总闸" value={payoutCapabilityState(data).value} sub={payoutCapabilityState(data).note} />
            {FUNDS_NETWORKS.map(network => {
              const capability = data.networkCapabilities?.find(item => item.network === network);
              const state = !capability ? ["待核实", "尚未配置，出款能力待核实"] : capability.enabled ? ["已启用", "是否放行仍看「通道管理」里「USDT · 提现」的网络开关"] : !capability.configured ? ["未就绪", "出款接入尚未就绪"]
                : ["SWITCH_OFF", "NETWORK_SWITCH_OFF"].includes(capability.disabledReason ?? "") ? ["已关闭", "出款开关已关闭"]
                  : capability.disabledReason === "CHAIN_PROOF_UNAVAILABLE" ? ["暂停", "TRON 节点读不到，链上确认核不了"] : ["暂停", "出款暂停，须核对配置与风险状态"];
              return <ConfigRow key={network} name={`${network} 出款`} value={state[0]} sub={state[1]} />;
            })}
          </ConfigList>
          <Table label="专属收款地址池">
            <thead><tr><Th>网络</Th><Th align="right">可分配</Th><Th align="right">已分配</Th><Th align="right">核对中</Th><Th>最近完整对账（{zone}）</Th>{canManage && <Th sticky="end" align="right">操作</Th>}</tr></thead>
            <tbody>{pools.map(({ network, pool }) => <tr key={network}>
              {/* TRC20 这一格窄：不写目标数，留出位置常显不能手动补充的原因（OP-126），不被省略号截掉。 */}
              <Td><Cell main={network} sub={network === "TRC20" ? [!pool ? undefined : pool.automatic ? "自动补充" : "不自动补充", `${TRC20_CLOSED}，不能手动补充`].filter(Boolean).join(" · ")
                : !pool ? undefined : pool.automatic ? `自动补充至 ${pool.reserveTarget ?? 5} 个` : "不自动补充"} /></Td>
              {pool?.available ? <>
                <Td align="right"><Cell num main={pool.unassigned} sub={`待创建 ${pool.queued ?? 0}`} /></Td>
                <Td align="right"><Cell num main={pool.assigned} sub={`总计 ${pool.total}${pool.limit > 0 ? ` / ${pool.limit}` : " · 无上限"}`} /></Td>
                <Td align="right"><Cell num main={pool.verifying} sub={`待核查 ${pool.unknown}`} /></Td>
              </> : <Td colSpan={3}><Cell main={network === "TRC20" ? (pool || !data.addressPools ? "暂不可用" : "尚未配置") : pool || !data.addressPools ? "暂不可用，请刷新核对" : "尚未配置，请核对部署后刷新"} /></Td>}
              <Td><Cell num main={reconLatest(network) ? <ListTime value={reconLatest(network)} /> : "—"} /></Td>
              {canManage && <Td sticky="end" align="right"><span className="rd-row-actions">
                <Button size="sm" disabledReason={provisionBlock(data, network) ?? readBlock ?? d1PendingObjectReason(`/cregis/addresses/provision?network=${network}`)} onClick={() => confirmCommand({ kind: "record",
                  action: `补充一个 ${network} 专属收款地址`, title: `补充 ${network} 收款地址`, confirmLabel: "确认补充", effect: now,
                  facts: pool && <Facts><Fact k="网络">{network}</Fact><Fact k="可分配">{pool.unassigned} 个</Fact><Fact k="总计">{pool.total}{pool.limit > 0 ? ` / 上限 ${pool.limit}` : "，无上限"}</Fact></Facts>,
                  detail: "向收款服务创建一个候选地址；系统核对归属、余额和链上历史后才可分配给用户。创建结果不明时请先核查，勿连续重试。",
                  completion: "提交后立即执行。地址核对通过后才会分配给用户。", path: `/cregis/addresses/provision?network=${network}` })}>补充收款地址</Button>
                <MoreMenu label={`${network} 更多操作`} items={[{ key: "recon", label: "立即完整对账", disabledReason: readBlock ?? (networkConfigured(data, network) ? undefined : "这个网络尚未配置") ?? d1PendingObjectReason(`/cregis/reconciliation/run?network=${network}`), onSelect: () => confirmCommand({ kind: "record",
                  action: `立即运行 ${network} 完整对账`, title: `立即完整对账`, confirmLabel: "确认对账", effect: now,
                  facts: <Facts><Fact k="网络">{network}</Fact><Fact k="最近完整对账">{reconLatest(network) ? `${time(reconLatest(network))}（${zone}）` : "—"}</Fact></Facts>,
                  detail: `核对收款服务和 ${network} 链上记录。`, completion: "可能给漏掉的充值补入账。查出不明或对不上的款，会暂停 USDT 收款和出款（银行卡、越南盾照常）；已入账的款 5 分钟后仍对不上，还会冻结该用户、他的提现和这笔钱，并让他退出登录。",
                  path: `/cregis/reconciliation/run?network=${network}` }) }]} />
              </span></Td>}
            </tr>)}</tbody>
          </Table>
          <div className="rd-links"><Button size="sm" variant="ghost" icon={<FileSearch size={14} aria-hidden />} onClick={() => setAlertsOpen(true)}>查看最近对账与告警</Button></div>
        </div>}
    </Fold>}

    <PageTabs ids={subIds} level={2} label="USDT 操作分区" value={sub} onChange={setSub} items={[
      { value: "records", label: "收款记录" },
      { value: "exceptions", label: "异常处理", count: exceptionsCountText },
      { value: "dust", label: "粉尘记录" },
      { value: "settings", label: "充值与地址设置" },
      { value: "funds", label: "归集与转入" },
    ]} />
    <div {...subIds.panel("records")} hidden={sub !== "records"} className="rd-tab-pane">{recordsOpened && <CregisDepositHistory advisors={advisors} reloadKey={childKey} />}</div>

    <div {...subIds.panel("exceptions")} hidden={sub !== "exceptions"} className="rd-tab-pane">
      {/* D8-40d：异常退款的链上打款也受全局链上出款总闸管，这里只读，在通道管理修改。读不到时由下面的异常表说读取失败，不另报一次（DT-12）。 */}
      {data && <Panel title="异常退款的链上打款" sub="已搬到通道管理，这里只读">
        <ConfigList label="异常退款的链上打款">
          <ConfigRow name="全局链上出款总闸" what="三条网共用的链上出款总开关，也管异常退款的链上打款。" sub="关着时异常退款的链上打款也停"
            value={<SwitchTag on={Boolean(gate?.payoutEnabled)} stopped={gate?.state === "BLOCKED"}>{onOff(gate?.payoutEnabled, connected ? "未知" : "未开放")}</SwitchTag>}
            action={toD8("cregis-payout")} />
        </ConfigList>
      </Panel>}
      <Panel flush title="异常" sub={data ? `共 ${countText({ n: entries.length, capped: entriesCapped })} 条，其中 ${entries.length - counted} 条系统处理中` : undefined}
        explain="各类异常合在一张表。等待中或自动重试的回调、核对中的链上记录和新地址由系统继续处理，标「系统处理中」，不算进要处理的数。每类先读 50 条，挂起的回调可在表格下方继续加载。"
        actions={<Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={loading} onClick={() => { void refresh(); setChildKey(value => value + 1); }}>刷新</Button>}>
        <Table label="USDT 异常" className="d-num-gap" aria-busy={loading}>
          <thead><tr><Th sticky="start">类型 · 时间（{zone}）</Th><Th>对象</Th><Th>用户</Th><Th align="right">金额（USDT）</Th><Th>状态</Th><Th sticky="end" align="right">操作</Th></tr></thead>
          <tbody>
            {loading && !data ? <TableLoading columns={6} rows={3} />
              : !data ? <TableMessage columns={6} role="alert" title="异常记录加载失败">{error} <Button size="sm" onClick={() => void refresh()}>重试</Button></TableMessage>
                : entries.length === 0 ? <TableMessage columns={6} role="status">暂无异常；入金、回调、链上记录或新地址需要核对时会显示在这里。</TableMessage>
                  : entries.map(item => {
                    const object = entryObject(item);
                    const action = entryAction(item, "exception-row");
                    const refund = refundAction(item);
                    const user = getCregisUser(item.row);
                    // 业务阻断原因常显在状态下面，写原因加短去向，整句在悬停和详情底栏（D1H-13、OP-126、F4）；正在加载、正在提交这类不算。
                    const blocked = [action, refund].find(entry => entry?.block && entry.block !== readBlock);
                    const rowBlock = blocked?.block;
                    const conclusion = blocked ? blocked.short ?? rowBlock : entryConclusion(item);
                    const buttons = <>{action
                      ? <Button size="sm" disabledReason={action.block} loading={action.loading} onClick={action.run}>{action.label}</Button>
                      : <Button size="sm" variant="ghost" onClick={() => setEntryKey(item.key)}>查看详情</Button>}
                      {refund && <Button size="sm" variant="ghost" disabledReason={refund.block} onClick={refund.run}>原路退款</Button>}</>;
                    return <Tr key={item.key} selected={item.key === entryKey} onOpen={() => setEntryKey(item.key)}>
                      <Td sticky="start"><Cell main={item.label} sub={<>{rowNetwork(item.row) ?? "网络待核实"} · <ListTime value={item.row.createdAt ?? item.row.checkedAt} /></>} /></Td>
                      <Td><Cell mono main={object.cell} sub={object.sub} title={object.full} /></Td>
                      <Td className="d1-col-user"><D1UserCell row={user} href={user ? userHref(user) : undefined} /></Td>
                      <Td align="right"><Cell num main={item.queue === "dustObservations" ? catAmount(text(item.row.rawAmount), "flow")
                        : entryAmount(item.row) == null ? "—" : fixedCatAmount(String(entryAmount(item.row)), "flow")} /></Td>
                      <Td><Cell main={entryTag(item, entryState(item))} sub={conclusion}
                        title={rowBlock ?? (typeof conclusion === "string" ? `${entryState(item)}：${conclusion}` : entryState(item))} /></Td>
                      <Td sticky="end" align="right">{action?.error
                        ? <Cell main={<><Button size="sm" disabledReason={action.block} onClick={action.run}>{action.label}</Button>{refund && <Button size="sm" variant="ghost" disabledReason={refund.block} onClick={refund.run}>原路退款</Button>}</>}
                          sub={<span role="alert">{action.error.title}：{action.error.reason}</span>} title={`${action.error.title}：${action.error.reason}`} />
                        : buttons}</Td>
                    </Tr>;
                  })}
          </tbody>
        </Table>
        {heldHasMore && <div className="rd-panel-foot"><div className="d1-load-more">
          <Button size="sm" loading={heldLoadingMore} disabled={loading} onClick={() => void loadMoreHeld()}>{heldMoreError ? "重试" : "加载更早的挂起回调"}</Button>
          {heldMoreError && <span className="d1-load-more-error" role="alert">更早的挂起回调加载失败：{heldMoreError}</span>}
        </div></div>}
      </Panel>
      {data && <Fold title="入金复核工单" icon={ShieldCheck} tone="role-other" summary={`待复核 ${openCases.length}${data.openReviewCaseCount != null && data.openReviewCaseCount > openCases.length ? ` / 共 ${data.openReviewCaseCount}` : ""}`}
        alert={openCases.some(row => !isMaker(row, session?.adminId))} defaultOpen={openCases.some(row => !isMaker(row, session?.adminId))}
        explain="需要人工复核的入金先不入账：一位管理员核验证据后发起，另一位管理员复核后入账。未归属的入金和链上重组的入金不在这里处理。">
        <div className="rd-stack">
          {canManage && <div className="rd-toolbar">
            {/* 标签在框左边，和输入框、按钮同一条线（rubric 28）；输入框撑满这一行，照 D4「按用户查账单」的单框工具条，右边不空一大片（FP-2）。 */}
            <label className="rd-toolbar-note" htmlFor="d1-review-cid">按 CID 发起</label>
            <FilterField grow><Input id="d1-review-cid" data-search aria-label="待审核 CID" placeholder="CID" inputMode="numeric" value={manualCid} onChange={(event) => { reviewIntent.current++; targetRead.cancel(); setManualCid(event.target.value.trim()); }} /></FilterField>
            {/* 原工单可能在没加载的页里：点了先查工单，查不到才核验证据，按钮和异常表同叫「入金复核」。 */}
            <Button size="sm" disabledReason={manualReviewBlock} loading={reviewLookup?.status === "searching" && reviewLookup.source.kind === "manual"} onClick={openManualReview}>{manualCase ? "打开工单" : hasMoreReviewCases ? "入金复核" : "实时核验证据"}</Button>
          </div>}
          {canManage && manualCase && <p className="rd-note" role="status">CID {manualCid} 已有待复核工单 #{text(manualCase.id)}，不能再发起，点「打开工单」在工单里复核或拒绝。</p>}
          {openCases.length === 0 ? <p className="rd-note">现在没有待复核的入金工单。</p> : <Table label="入金复核工单" className="d-num-gap">
            <thead><tr><Th>工单 · CID</Th><Th>用户</Th>{reviewAdvisor && <D1AdvisorTh account={reviewAdvisor === "account"} />}<Th align="right">净入账（USDT）</Th><Th>发起人</Th><Th sticky="end" align="right">操作</Th></tr></thead>
            <tbody>{openCases.map(row => { const user = getCregisUser(row); const own = isMaker(row, session?.adminId); return <Tr key={String(row.id)} onOpen={() => openReviewCase(row)}>
              <Td><Cell mono main={`#${text(row.id)}`} sub={`CID ${text(row.cid)}${row.action === "CREDIT_DUST_HOLD" ? ` · ${LOW_AMOUNT_REVIEW_LABEL}` : ""}`} /></Td>
              <Td className="d1-col-user"><D1UserCell row={user} href={user ? userHref(user) : undefined} /></Td>
              {reviewAdvisor && <Td className="d1-col-advisor"><D1AdvisorCell name={user?.supportAdvisorName} account={user?.supportAdvisorAccount} identity={user?.supportAdvisorIdentity} /></Td>}
              <Td align="right"><Cell num main={fixedCatAmount(text(row.proposedNetAmount), "flow")} sub={<>毛额 {fixedCatAmount(text(row.grossAmount), "flow")}</>} /></Td>
              <Td><AdminIdentityCell identity={row.makerIdentity} sub={own ? "你发起的" : undefined} fallback={<Cell main={d1MakerLabel(row.makerName, `管理员 ${text(row.makerId)}`)} sub={own ? "你发起的" : undefined} title={d1MakerLabel(row.makerName, `管理员 ${text(row.makerId)}`, own)} />} /></Td>
              <Td sticky="end" align="right"><Button size="sm" variant="ghost" onClick={() => openReviewCase(row)}>打开工单</Button></Td>
            </Tr>; })}</tbody>
          </Table>}
          {hasMoreReviewCases && <div className="d1-load-more">
            <Button size="sm" disabled={busy || loading} onClick={footerLookupFailed ? retryReviewLookup : () => void loadMoreReviewCases()}>{reviewMoreError ? "重试" : "加载更早工单"}</Button>
            {reviewMoreError && <span className="d1-load-more-error" role="alert">{footerLookupFailed ? `查找 CID ${reviewLookup.target.cid} 的待复核工单失败` : "更早的工单加载失败"}：{reviewMoreError}</span>}
          </div>}
        </div>
      </Fold>}
      {exceptionsOpened && data && <CregisExceptionOperations key={childKey} canManage={canManage} openActionConfirm={openActionConfirm}
        recoveredChallenge={recoveredChallenge}
        onPendingChanged={syncPending}
        sources={availableClaimSources}
        reviewPending={!!(claim?.cid && findOpenReviewCase(claim.cid, reviewCases,
          claim.allowedActions.includes("LOW_AMOUNT_CREDIT") ? undefined : claim.sourceId))}
        onReadRefundCases={setRefundCases}
        lowAmountLookupNote={reviewLookup?.source.kind === "low-amount"
          ? reviewLookup.status === "searching" ? "正在查找复核工单" : reviewLookup.message : undefined}
        lowAmountLookupBusy={reviewLookup?.source.kind === "low-amount" && reviewLookup.status === "searching"}
        onLowAmountReview={(source) => {
          if (!canManage || readBlock || !source.allowedActions.includes("LOW_AMOUNT_CREDIT") || !source.cid || !source.network) return;
          reviewIntent.current++;
          openReviewForProposal({ cid: source.cid, network: source.network, lowAmount: true, sourceId: source.sourceId, draft: draftFor(source.cid) }, { kind: "low-amount" });
        }}
        claim={claim} onClaimClose={() => { reviewIntent.current++; setReviewLookup(null); closeClaim(); }} onChanged={() => { syncPending(); void refresh(true); }} />}
    </div>

    <div {...subIds.panel("dust")} hidden={sub !== "dust"} className="rd-tab-pane">
      {dustOpened && <CregisDustRecords reloadKey={reloadTick} writeKey={dustReloadKey} onOpenExceptions={() => setSub("exceptions")} />}
    </div>

    <div {...subIds.panel("settings")} hidden={sub !== "settings"} className="rd-tab-pane">
      <CregisDepositPolicy opened={settingsOpened} key={`policy-${childKey}`} canManage={canManage} openActionConfirm={openActionConfirm} onActivityChange={setProposalActivity} />
      {settingsOpened && <CregisPoolPolicy key={`pool-${childKey}`} canManage={canManage} openActionConfirm={openActionConfirm} onChanged={syncPending}
        trc20DepositOn={data?.networkSwitches?.some(row => row.network === "TRC20" && row.depositEnabled) === true} />}
      <Panel icon={Power} tone="role-4" title="收款与出款开关" sub="已搬到通道管理，这里只读"
        explain={<><p>BEP20、ERC20 各有一个充值开关。关闭一条网络会停止这条网的地址分配、链上直付新下单和自动入账，原交易继续核验，其他网络不受影响。TRC20 客户端未开放，开关开着时只能关闭。</p><p>全局链上出款总闸是三条网共用的出款上限。开关和总闸都在「通道管理」修改，另一位管理员复核后生效。BEP20、ERC20 分别是否允许提现，在「通道管理」的「USDT · 提现」设置。</p></>}
        actions={reach("/finance/channels", "finance_d5_read") ? <Link className="rd-link" href={financeChannelHref("usdt-withdraw")}>查看 USDT 提现网络 →</Link> : undefined}>
        {!data ? <BlockState state={loading ? "loading" : "error"} compact title={loading ? "正在加载开关…" : "开关读取失败"} onRetry={loading ? undefined : () => void refresh()} />
          : <div className="rd-stack">
            {/* D8-40c：分网开关和出款总闸在 D8 修改。 */}
            {!data.networkSwitches ? <Notice tone="warn">读不到分网络充值开关。请刷新后再试。</Notice>
              : <ConfigList label="收款与出款开关">
                {FUNDS_NETWORKS.map(network => {
                  const row = data.networkSwitches!.find(item => item.network === network);
                  const waiting = switchCases.some(item => item.network === network);
                  return <ConfigRow key={network} name={`${network} 充值`}
                    value={!row ? "尚未配置" : <SwitchTag on={row.depositEnabled}>{row.depositEnabled ? "开" : "关"}</SwitchTag>}
                    sub={[waiting ? "有提案待复核" : undefined, network === "TRC20" ? "客户端未开放" : undefined].filter(Boolean).join(" · ") || undefined}
                    action={toD8("cregis-" + network)} />;
                })}
              </ConfigList>}
            <ConfigList label="全局链上出款总闸">
              <ConfigRow name="全局链上出款总闸" note={payoutCapabilityText(data).replace(/。$/, "")} sub={pendingPayoutReason}
                value={<SwitchTag on={Boolean(gate?.payoutEnabled)} stopped={gate?.state === "BLOCKED"}>{onOff(gate?.payoutEnabled, connected ? "未知" : "未开放")}</SwitchTag>}
                action={toD8("cregis-payout")} />
            </ConfigList>
            {switchCases.length > 0 && <Fold inset title="待复核申请" summary={`${switchCases.length} 个提案待复核`} alert defaultOpen>
              <Table label="待复核申请">
              <thead><tr><Th>提案</Th><Th>改成</Th><Th>发起理由</Th>{canManage && <Th sticky="end" align="right">操作</Th>}</tr></thead>
              <tbody>{switchCases.map(row => {
                const own = isMaker(row, session?.adminId);
                const network = row.network ? String(row.network) : "全局出款";
                const target = row.network ? `${network} 充值 ${row.beforeDepositEnabled == null ? "原值" : row.beforeDepositEnabled ? "开" : "关"} → ${row.creditEnabled ? "开" : "关"}` : `全局链上出款 → ${onOff(row.payoutEnabled)}`;
                const stale = row.expectedVersion !== gate?.version || (!!row.network && data.networkSwitches?.find(item => item.network === row.network)?.version !== row.expectedNetworkVersion);
                // 只挡打开 TRC20 的提案；关掉 TRC20 的提案照常能复核通过，是收紧。
                const closed = row.network === "TRC20" && !!row.creditEnabled;
                const makerLine = `发起人 ${d1MakerText(row.makerIdentity, row.makerName, text(row.makerId), own)}`;
                const makerSub = row.makerIdentity
                  ? <span className="d1-sub-maker"><span>发起人{"\u00a0"}</span><D1MakerInline identity={row.makerIdentity} name={row.makerName} fallback={text(row.makerId)} own={own} clip wrap={false} showTitle={false} /></span>
                  : makerLine;
                return <tr key={String(row.id)}>
                  <Td><Cell mono full={Boolean(row.makerIdentity)} main={`#${text(row.id)}`} sub={makerSub} title={makerLine} /></Td>
                  <Td><Cell main={target} sub={closed ? `${TRC20_CLOSED}，不能复核通过` : stale ? "配置版本已变，请拒绝后重新申请" : undefined} /></Td>
                  <Td><Cell main={text(row.reason)} title={text(row.reason)} /></Td>
                  {canManage && <Td sticky="end" align="right">{own ? <span className="rd-note">等另一位管理员复核</span> : toD8(row.network ? "cregis-" + network : "cregis-payout")}</Td>}
                </tr>;
              })}</tbody>
              </Table>
            </Fold>}
          </div>}
      </Panel>
      <Panel icon={ShieldAlert} tone="danger" title="全局紧急停用" explain="立即停止 BEP20 / ERC20 / TRC20 三网的地址分配、自动入账和新出款，继续接收回调并查询原单。旧提案失效，恢复须重新核对条件并提交审批。"
        actions={canManage && reach("/finance/channels", "finance_d1_read")
          ? <Link className="rd-link" href={financeChannelHref("usdt-kill")} prefetch={false}>去通道管理 →</Link> : undefined}>
        {/* 现在的开关写成名称加开关标签，和上面「收款与出款开关」同一种写法；不能停用的原因单独一行常显（DP-06、OP-126）。 */}
        {!data ? <p className="rd-note">{loading ? "正在加载…" : "开关状态读不到，刷新后再试。"}</p> : <div className="d1-switch-now" role="group" aria-label="现在的开关">
          <span className="d1-aux">现在</span>
          {[...((data.networkSwitches ?? []).length ? (data.networkSwitches ?? []).map(row => [`${row.network} 充值`, row.depositEnabled as unknown, false] as const)
            : [["地址分配", gate?.assignEnabled, true], ["自动入账", gate?.creditEnabled, true]] as const), ["链上出款", gate?.payoutEnabled, true] as const].map(([name, value, gateLevel]) => {
            // 没接入收款服务时和上方统计条同一个说法「未开放」（DT-14）。
            const state = onOff(value, connected ? "未知" : "未开放");
            return <span key={name}>{name}<SwitchTag on={state === "开"} stopped={gateLevel && gate?.state === "BLOCKED"}>{state}</SwitchTag></span>;
          })}
        </div>}
      </Panel>
    </div>
    <div {...subIds.panel("funds")} hidden={sub !== "funds"} className="rd-tab-pane">
      {data ? fundsOpened && <>
        <CregisAutoForward key={`auto-${childKey}`} canManage={canManage} openActionConfirm={openActionConfirm} onChanged={syncPending} />
        <CregisFundsPreparation reloadKey={childKey} canManage={canManage} openActionConfirm={openActionConfirm} onChanged={syncPending} />
      </> : <BlockState state={loading ? "loading" : "error"} title={loading ? "正在加载…" : "收款状态读取失败，自动流程与人工准备先不显示"} onRetry={loading ? undefined : () => void refresh()} />}
    </div>

    <Drawer open={alertsOpen} onClose={() => setAlertsOpen(false)} title="最近对账与告警" icon={BellRing} tone={alertCount > 0 ? "danger" : "role-other"}>
      {!data ? <BlockState state="error" title="收款状态加载失败" detail={error} onRetry={() => void refresh()} /> : <>
        <JudgmentPoints rows={[
          { label: "未解除告警", state: alertCount > 0 ? "danger" : undefined, value: `${alertCount} 条`, reason: alerts.length < alertCount ? `显示前 ${alerts.length} 条` : undefined },
          ...FUNDS_NETWORKS.map(network => ({ label: `${network} 完整对账`, value: reconLatest(network) ? `${time(reconLatest(network))}（${zone}）` : "—" })),
        ]} />
        <Fold inset title="最近对账" summary={`${data.reconcileRuns?.length ?? 0} 次`} defaultOpen>
          {(data.reconcileRuns ?? []).length === 0 ? <p className="rd-note">还没有对账记录。</p> : <Table label="最近对账">
            <thead><tr><Th>网络</Th><Th>结果</Th><Th>时间（{zone}）</Th></tr></thead>
            <tbody>{(data.reconcileRuns ?? []).slice(0, 6).map((row, index) => <tr key={index}>
              <Td><Cell main={rowNetwork(row) ?? "—"} /></Td>
              <Td><ReconcileResult row={row} /></Td>
              <Td><Cell num main={<ListTime value={row.completedAt ?? row.startedAt} />} /></Td>
            </tr>)}</tbody>
          </Table>}
        </Fold>
        <Fold inset title="未解除告警" summary={alertCount ? `${alertCount} 条` : "没有"} defaultOpen={alertCount > 0}>
          {alerts.length === 0 ? <p className="rd-note">没有未解除的告警。</p> : <Table label="未解除告警">
            <thead><tr><Th>级别</Th><Th>类型</Th><Th>对象 · 时间（{zone}）</Th></tr></thead>
            <tbody>{alerts.map(row => {
              const [label, tone] = SEVERITY[String(row.severity)] ?? ["未知", "neutral" as StateTone];
              const object = text(row.txid ?? row.address ?? `#${text(row.id)}`);
              // 告警不指链上对象时没有网络，不按旧行默认写 BEP20（B189）。
              const network = row.network != null || row.chainId != null || row.chain_id != null ? rowNetwork(row) : null;
              return <tr key={String(row.id)}>
                <Td><Cell main={<StatusTag tone={tone}>{label}</StatusTag>} /></Td>
                <Td><Cell main={<AlertType row={row} />} /></Td>
                {/* 时间并进对象一格：抽屉里三列放得下，不横滚（DT-17）。 */}
                {/* 地址、哈希和异常表对象列同一种写法：省略显示，旁边复制给全值，Tab 到复制按钮看全值（TX-29、ST-04）。行不可点，不涉及 OP-06。 */}
                <Td><Cell mono main={row.txid != null ? <LongValue value={object} kind="hash" label="交易哈希" tip /> : row.address != null ? <LongValue value={object} kind="address" label="地址" tip /> : object} sub={<>{network && <>{network} · </>}<ListTime value={row.createdAt} /></>} title={object} /></Td>
              </tr>;
            })}</tbody>
          </Table>}
          {alerts.length > 0 && alerts.length < alertCount && <Button size="sm" disabled={busy} onClick={() => void loadMoreAlerts(Number(alerts[alerts.length - 1].id))}>加载更早告警</Button>}
        </Fold>
      </>}
    </Drawer>

    <Drawer open={!!entry && !drawerReview?.observationId} onClose={() => setEntryKey(null)} title="异常详情" sub={entry ? entry.label : undefined} icon={AlertTriangle} tone="warn"
      nav={{ hasPrev: entryIndex > 0, hasNext: entryIndex >= 0 && entryIndex < entries.length - 1, onPrev: () => setEntryKey(entries[entryIndex - 1]?.key ?? entryKey), onNext: () => setEntryKey(entries[entryIndex + 1]?.key ?? entryKey) }}
      footer={entry && (resolutionPath ? <Decision
        note={pendingResolution ? (canResolveAddress ? decisionBlock : "等待管理员复核") : resolutionProposalBlock || "地址核对通过后才可分配给用户。"}
        others={canResolveAddress && pendingResolution ? <Button disabledReason={decisionBlock} onClick={() => decideResolution("REJECT")}>拒绝</Button> : undefined}
        primary={canResolveAddress && (pendingResolution
          ? <Button variant="primary" disabledReason={decisionBlock} onClick={() => decideResolution("APPROVE")}>复核通过</Button>
          : resolution?.eligible ? <Button variant="primary" disabledReason={resolutionProposalBlock} onClick={submitResolution}>申请结案</Button> : undefined)} />
        : (() => {
          const action = entryAction(entry, "exception-drawer");
          const refund = refundAction(entry);
          const heldSource = heldDeliverySource(entry);
          const heldDeliveryAccess = heldSource ? (!canManage ? "matched-read-only" : undefined)
            : entry.queue === "heldDeliveries" && isExceptionId(entry.row.observationId) ? "observation-not-loaded" : undefined;
          return <Decision
        note={action ? action.error ? <>{action.error.title}<br />{action.error.reason}</>
          // 入账和原路退款各自被挡时两个原因都写（F8）。
          : [action.block ?? action.note, !action.block && action.caseId && refund?.reviewCaseId === action.caseId ? undefined : refund?.block].filter((reason, index, all) => reason && all.indexOf(reason) === index).map((reason, index) => <Fragment key={index}>{index > 0 && <br />}{reason}</Fragment>)
          : entryGuide(entry, heldDeliveryAccess) || undefined}
        others={refund ? <Button disabledReason={refund.block} onClick={refund.run}>原路退款</Button> : undefined}
        primary={action ? <Button variant="primary" disabledReason={action.block} loading={action.loading} onClick={action.run}>{action.label}</Button> : undefined} />; })())}>
      {entry && <>
        <JudgmentPoints rows={[
          { label: "类型", value: entry.label },
          { label: "金额", icon: Coins, tone: "money", value: entry.queue === "dustObservations" ? `${text(entry.row.rawAmount)} USDT`
            : entryAmount(entry.row) == null ? "—" : `${usdt(String(entryAmount(entry.row)))} USDT` },
          // 原始码只在技术详情内显示。
          { label: "状态", value: entryState(entry), state: !entry.counted ? "progress" : entry.queue === "failedDeliveries" ? "danger" : String(entry.row.state ?? entry.row.status) === "UNKNOWN" ? "warn" : undefined,
            reason: entryWhat(entry) || entryCodes(entry) ? <>{entryWhat(entry)}{entryCodes(entry) && <D1ErrorInfo label="异常处理说明" explanation={entryConclusion(entry) ?? "请联系值班人员核对这条记录。"} raw={entryCodes(entry)} />}</> : undefined },
          { label: "网络", value: rowNetwork(entry.row) ?? "待核实" },
        ]} />
        {entryUser && <D1UserBlock row={entryUser} href={userHref(entryUser)} />}
        <Fold inset title="记录" summary={entryObject(entry).main}>
          <KeyValues rows={[
            { key: "id", label: "编号", value: `#${text(entry.queue === "heldDeliveries" ? entry.row.id : entry.row.observationId ?? entry.row.id)}` },
            ...(entry.row.cid != null ? [{ key: "cid", label: "CID", value: <LongValue value={text(entry.row.cid)} kind="whole" label="CID" />, mono: true }] : []),
            ...(entry.row.txid != null ? [{ key: "tx", label: "交易哈希", value: <LongValue value={text(entry.row.txid)} kind="hash" label="交易哈希" />, mono: true }] : []),
            ...(entry.row.logIndex != null ? [{ key: "log", label: "日志序号", value: text(entry.row.logIndex) }] : []),
            ...(entry.row.address != null ? [{ key: "addr", label: "地址", value: <LongValue value={text(entry.row.address)} kind="address" label="地址" />, mono: true }] : []),
            ...entryWaitRows(entry),
            // B242 之前的失败记录没记次数，读到 0 次但有错误记录时不写成「0 次」。
            ...(typeof entry.row.attempts === "number" ? [{ key: "attempts", label: "已尝试", value: entry.row.attempts === 0 && cregisExceptionErrorCode(entry.row) ? "这条是早期记录，没记次数" : `${entry.row.attempts} 次` }] : []),
            ...(entry.row.firstFailedAt != null ? [{ key: "first-failed", label: `首次失败（${zone}）`, value: time(entry.row.firstFailedAt) }] : []),
            ...(entry.row.lastAttemptAt != null ? [{ key: "last-attempt", label: `最近一次尝试（${zone}）`, value: time(entry.row.lastAttemptAt) }] : []),
            { key: "time", label: `${entry.queue === "failedDeliveries" || entry.queue === "heldDeliveries" || entry.queue === "pendingDeliveries" ? "首次收到" : "时间"}（${zone}）`, value: time(entry.row.createdAt ?? entry.row.checkedAt) },
          ]} />
        </Fold>
        {resolutionPath && <Fold inset title="地址核实结案" summary={proposal?.status ? ADDRESS_RESOLUTION_LABEL[proposal.status] : undefined} defaultOpen>
          {resolutionCurrent?.error ? <Notice tone="warn" title="结案状态读取失败"
            action={<Button size="sm" onClick={() => setResolutionReload(value => value + 1)}>重试</Button>}>{resolutionCurrent.error}</Notice>
            : !resolution ? <p role="status">正在读取结案状态…</p>
            : <KeyValues rows={[
              { key: "resolution-state", label: "结案状态", value: proposal?.status ? ADDRESS_RESOLUTION_LABEL[proposal.status] : resolution.eligible ? "未申请" : "等待系统核验" },
              ...(proposal?.caseId ? [{ key: "resolution-case", label: "结案单", value: `#${proposal.caseId}` }] : []),
              ...(proposal?.outcome ? [{ key: "resolution-outcome", label: "核实结果", value: ADDRESS_OUTCOME_LABEL[proposal.outcome] }] : []),
              ...(canResolveAddress && proposal?.confirmedAddress ? [{ key: "resolution-address", label: "收款地址", value: <LongValue value={proposal.confirmedAddress} kind="address" label="收款地址" />, mono: true }] : []),
              ...(canResolveAddress && proposal?.evidenceReference ? [{ key: "resolution-evidence", label: "核实凭证", value: <LongValue value={proposal.evidenceReference} kind="whole" label="核实凭证" /> }] : []),
              ...(resolutionMaker ? [{ key: "resolution-initiator", label: "发起人", value: resolutionMaker }] : []),
              ...(canResolveAddress && proposal?.makerReason ? [{ key: "resolution-maker", label: "申请说明", value: proposal.makerReason }] : []),
              ...(canResolveAddress && proposal?.checkerReason ? [{ key: "resolution-checker", label: "复核说明", value: proposal.checkerReason }] : []),
            ]} />}
        </Fold>}
      </>}
    </Drawer>

    {drawerReview && <ReviewDrawer key={drawerReview.caseRow ? `case-${drawerReview.caseRow.id}` : drawerReview.observationId ? `observation-${drawerReview.observationId}` : `deposit-${drawerReview.cid}`}
      {...drawerReview} report={data} refundCases={refundCases} canManage={canManage} adminId={session?.adminId} busy={busy} readBlock={readBlock}
      onClose={() => setReview(null)} confirm={confirmCommand} approval={approval} />}
  </>;
}

/** 写请求的名字，按路径认，不露路径（D1-A09）。 */
function cregisCommandLabel(path: string) {
  if (path.startsWith("/cregis/dust-observations/")) return `${DUST_CLOSE} · 链上记录 #${path.split("/")[3]}`;
  if (path.startsWith("/cregis/addresses/provision")) return "补充收款地址";
  if (path.startsWith("/cregis/address-resolutions/")) return path.endsWith("/decision") ? "复核地址结案" : "提交地址结案";
  if (path.startsWith("/cregis/reconciliation/run")) return "立即完整对账";
  if (path.split("?")[0] === "/cregis/review-cases") return new URLSearchParams(path.split("?")[1]).get("lowAmount") === "true" ? LOW_AMOUNT_REVIEW_LABEL : "提交入金复核";
  if (path.startsWith("/cregis/review-cases/")) return "复核入金";
  if (path === "/cregis/switch-cases") return "提交开关修改";
  if (path.startsWith("/cregis/switch-cases/")) return "复核开关提案";
  if (path.startsWith("/cregis/switches/emergency-off")) return "紧急关闭三项开关";
  if (path.startsWith("/cregis/addresses/policy")) return "保存地址池配置";
  if (path.startsWith("/cregis/refunds/fee-policy")) return "退款手续费";
  if (path.startsWith("/cregis/refunds")) return "原路退款";
  if (path.startsWith("/cregis/exception-claims")) return "认领入账";
  if (path.startsWith("/cregis/exception-ownership")) return "生成钱包签名原文";
  if (path.startsWith("/cregis/reorg")) return "重组处置";
  if (path.startsWith("/cregis/auto-forward")) return `${new URLSearchParams(path.split("?")[1]).get("network") ?? "BEP20"} 自动资金流程`;
  return "USDT 收款操作";
}

type ConfirmFn = (spec: { kind: OperatorBriefKind; action: string; title: string; detail: string; path: string; body?: Record<string, unknown>; confirmLabel: string; danger?: boolean; effect: ReactNode; facts?: ReactNode; completion: string; initialReason?: string;
  check?: string; success?: (receipt: D1ReviewReceipt) => string; relatedObject?: D1RelatedObject; beforeWrite?: () => Promise<void> }) => void;

type ReviewEvidence = ExceptionRow & { cid: string; network: FundsNetwork; evidenceHash: string };

async function readReviewDeposit(eventId: unknown, cid: string, network: FundsNetwork | undefined, authEpoch: number) {
  const id = String(eventId);
  if (!isExceptionId(id) || (typeof eventId === "number" && !Number.isSafeInteger(eventId))) {
    throw new Error("收到的数据不完整，已停止显示");
  }
  const { items: [deposit] } = await fetchD1CregisDeposits({ beforeId: String(BigInt(id) + BigInt(1)), limit: 1 }, authEpoch);
  if (deposit?.id !== id || deposit.cid !== cid || (network && deposit.network !== network)) {
    throw new Error("收到的数据不完整，已停止显示");
  }
  return deposit;
}

const reviewRejected = (failure: unknown, code: number, reason: string) => failure instanceof DRequestError
  && (failure.status === code || failure.code === code) && failure.reasonCode === reason;

function parseReviewEvidence(value: unknown, cid: string, network?: FundsNetwork, lowAmount = false, observationId?: string): ReviewEvidence {
  const invalid = () => { throw new Error("收到的数据不完整，已停止显示"); };
  const row = value && typeof value === "object" && !Array.isArray(value) ? value as ExceptionRow : null;
  if (!row || !(row.network === "BEP20" || row.network === "ERC20" || (network === "TRC20" && row.network === "TRC20"))
      || typeof row.cid !== "string" || !isExceptionId(row.cid) || (cid !== "" && row.cid !== cid)
      || (observationId && (row.observationId !== observationId
        || ![row.grossAmount, row.feeAmount, row.proposedNetAmount].every(isDepositAmount)))
      || typeof row.evidenceHash !== "string" || !/^[0-9a-f]{64}$/i.test(row.evidenceHash)
      || (row.action === "CREDIT_DUST_HOLD") !== lowAmount
      || row.providerMatched !== true || row.chainMatched !== true) {
    return invalid();
  }
  if (network && row.network !== network) {
    throw new Error("读到的证据和这笔充值的网络对不上，请刷新证据后再核对。");
  }
  return { ...row, ...parseCustomerPhoneFields(row), cid: row.cid, network: row.network, evidenceHash: row.evidenceHash, d1User: parseCregisUser(row, row.userId, invalid) };
}

const reviewQuery = (network?: string | null, lowAmount = false) => network ? `?network=${network}${lowAmount ? "&lowAmount=true" : ""}` : "";
const reviewProposalPath = (network?: string | null, lowAmount = false, observationId?: string) =>
  `/cregis/review-cases${reviewQuery(network, lowAmount)}${observationId ? `&observationId=${observationId}` : ""}`;

/** 入金复核：按 CID 核验证据，有已知网络时一起传；工单由另一位管理员复核入账或拒绝（D1-A30～A32）。 */
/** 入金复核的成功提示按回执的状态写：提案用 OP-60 的文字契约，决定写实际结果，都带工单号。 */
const reviewReceiptText = (receipt: D1ReviewReceipt) => receipt.status === "MAKER_DONE" ? `已提交，等待审批后执行（工单 #${receipt.caseId}）`
  : receipt.status === "RESOLVED" ? `复核已通过，已入账到用户钱包（工单 #${receipt.caseId}）` : `复核已驳回，这笔入金仍待人工处理，没有入账（工单 #${receipt.caseId}）`;

function ReviewDrawer({ cid: targetCid, network, caseRow, lowAmount: requestedLowAmount = caseRow?.action === "CREDIT_DUST_HOLD", sourceId, observationId, draft, report, refundCases, canManage, adminId, busy, readBlock, onClose, confirm, approval }: ReviewTarget & {
  report: CregisExceptions | null; refundCases: readonly ExceptionRecord[]; canManage: boolean; adminId?: number; busy: boolean; readBlock?: string;
  onClose: () => void; confirm: ConfirmFn; approval: ReactNode;
}) {
  const reach = useReach();
  const userHref = useD1UserDetailHref();
  const [evidence, setEvidence] = useState<ReviewEvidence | null>(null);
  const [verifiedDeposit, setVerifiedDeposit] = useState<DepositRow | null>(null);
  const [evidenceFailure, setEvidenceFailure] = useState<{ kind: "blocked" } | { kind: "failed"; message: string } | null>(null);
  const error = evidenceFailure?.kind === "failed" ? evidenceFailure.message : "";
  const [loading, setLoading] = useState(false);
  const sequence = useRef(0);
  const cid = evidence?.cid ?? targetCid;
  const lowAmount = evidence ? evidence.action === "CREDIT_DUST_HOLD" : requestedLowAmount;
  const resolvedNetwork = lowAmount ? network ?? evidence?.network : network;
  const proposalPath = reviewProposalPath(resolvedNetwork, lowAmount, observationId);
  const proposalLabel = lowAmount ? LOW_AMOUNT_REVIEW_LABEL : "提交入金复核";
  const knownEventId = String(caseRow?.eventId ?? sourceId ?? "");
  const held = observationId ? undefined : report?.heldDeposits.find(row => row.status === "REVIEW_HOLD"
    && (isExceptionId(knownEventId) ? String(row.id) === knownEventId : row.cid === targetCid));
  const currentDeposit = verifiedDeposit ?? held;
  const disposition = currentDeposit ? getCregisHeldDepositDisposition(currentDeposit) : undefined;
  const checkDeposit = !observationId && report?.heldDeliveries !== undefined;
  const heldNetwork = held ? reportedReviewNetwork(held) : undefined;
  const eventId = knownEventId || (held ? String(held.id) : "");
  const legacyEvidenceBlocked = !checkDeposit && !!disposition?.reviewEvidenceBlock;
  const isCase = !!caseRow;
  const load = useCallback(async (accountOnly = false) => {
    const current = ++sequence.current;
    setLoading(true); setEvidenceFailure(null); setEvidence(null); setVerifiedDeposit(null);
    try {
      if (legacyEvidenceBlocked) return;
      if (network === null) throw new Error("工单的网络待核实，请刷新工单列表后再打开。");
      const authEpoch = adminAuthLifecycleEpoch();
      const read = async (low: boolean, readNetwork = network) => {
        const evidencePath = `/cregis/review-evidence/${observationId ?? targetCid}${reviewQuery(readNetwork, low)}${observationId ? "&observation=true" : ""}`;
        return parseReviewEvidence(await financeAdminRequest<unknown>(evidencePath, { bankManualAuthEpoch: authEpoch }), targetCid, readNetwork, low, observationId);
      };
      const verifyDeposit = async (id: unknown, readNetwork = network) => {
        const deposit = await readReviewDeposit(id, targetCid, readNetwork, authEpoch);
        if (current === sequence.current) setVerifiedDeposit(deposit);
        return getCregisHeldDepositDisposition(deposit);
      };
      const availability = checkDeposit && eventId ? await verifyDeposit(eventId) : undefined;
      if (accountOnly || availability?.reviewEvidenceBlock) return;
      const discoverLowAmount = !isCase && !requestedLowAmount && checkDeposit
        && (availability ? availability.lowAmountCredit : !eventId);
      let next: ReviewEvidence;
      if (!discoverLowAmount) {
        next = await read(requestedLowAmount);
      } else {
        // CID-only review supports BEP20 and ERC20. Low-amount evidence requires an explicit
        // network and can use archived proofs, so don't require ordinary proof to locate the event.
        const knownNetwork = network ?? heldNetwork;
        const readLow = async () => {
          if (knownNetwork) return read(true, knownNetwork);
          try { return await read(true, "BEP20"); }
          catch (failure) {
            if (!reviewRejected(failure, 404, "CREGIS_REVIEW_EVENT_MISSING")) throw failure;
            return read(true, "ERC20");
          }
        };
        try {
          next = await readLow();
        } catch (failure) {
          const ineligible = reviewRejected(failure, 409, "CREGIS_LOW_AMOUNT_REVIEW_INELIGIBLE");
          if (!ineligible && !reviewRejected(failure, 409, "CREGIS_REVIEW_EVENT_CHANGED")) throw failure;
          next = await read(false);
          if (ineligible && !(Number(next.proposedNetAmount) > 0)) throw new Error(ADMIN_ERROR_MESSAGES.CREGIS_REVIEW_NET_INVALID);
        }
      }
      if (checkDeposit) {
        if (!eventId) {
          if ((await verifyDeposit(next.eventId, next.network)).reviewEvidenceBlock) return;
        } else if (String(next.eventId) !== eventId) {
          throw new Error("收到的数据不完整，已停止显示");
        }
      }
      if (current === sequence.current) setEvidence(next);
    } catch (failure) {
      if (current === sequence.current) {
        setEvidenceFailure(reviewRejected(failure, 409, "CREGIS_DEPOSIT_USER_FROZEN")
          ? { kind: "blocked" } : { kind: "failed", message: displayAdminReadError(failure) });
      }
    } finally { if (current === sequence.current) setLoading(false); }
  }, [targetCid, network, requestedLowAmount, observationId, heldNetwork, eventId, checkDeposit, isCase, legacyEvidenceBlocked]);
  // 发起时直接核验；打开已有工单时先读账户，链上证据仍等人点「刷新证据」（D1-A32）。
  useEffect(() => {
    if (!isCase) void load();
    else if (checkDeposit && eventId) void load(true);
    return () => { sequence.current++; };
  }, [load, isCase, checkDeposit, eventId]);
  const own = caseRow ? String(caseRow.makerId) === String(adminId) : false;
  const sameEvidence = !!evidence && !!caseRow && evidence.evidenceHash === caseRow.evidenceHash;
  const reviewEventId = knownEventId || String(evidence?.eventId ?? held?.id ?? "");
  const reviewObject = !observationId && isExceptionId(reviewEventId) ? { sourceType: "EVENT", sourceId: reviewEventId } : undefined;
  const relatedObject = reviewObject;
  const creditNetwork = network ?? evidence?.network;
  const evidenceBlock = disposition?.reviewEvidenceBlock ?? (evidenceFailure?.kind === "blocked" ? "USER_NOT_ACTIVE" : undefined);
  const account = disposition?.reviewEvidenceBlock ? disposition.account : undefined;
  const evidenceBlockReason = reviewCreditBlock(evidenceBlock, creditNetwork, account);
  const canRecheckAccount = isCase && checkDeposit && !!eventId && evidenceBlock === "USER_NOT_ACTIVE" && account !== "closed";
  const refreshEvidence = <Button variant="ghost" loading={loading} disabledReason={canRecheckAccount ? readBlock : evidenceBlockReason} onClick={() => void load()}>刷新证据</Button>;
  const creditReason = evidenceBlock ?? getCregisReviewCreditAvailability(report, creditNetwork, currentDeposit,
    !!(reviewObject && findCregisEventRefund(refundCases, reviewObject.sourceId))).reason;
  const reviewHoldBlock = creditReason === "USER_NOT_ACTIVE" || creditReason === "REFUND_IN_PROGRESS";
  const proposeBlock = readBlock ?? d1PendingObjectReason(proposalPath, { cid }, relatedObject) ?? (reviewHoldBlock ? reviewCreditBlock(creditReason, creditNetwork, account) : undefined)
    ?? (loading ? "正在核验证据" : !evidence ? "证据没读到，先点「刷新证据」" : undefined);
  const done = (receipt: D1ReviewReceipt) => {
    if (lowAmount && receipt.status !== "MAKER_DONE") onClose();
    return lowAmount && receipt.status === "REJECTED" ? `已驳回，可重新选择低额款处置方式（工单 #${receipt.caseId}）` : reviewReceiptText(receipt);
  };
  const rejectBlock = own ? "这是你发起的，需要另一位管理员处理" : readBlock
    ?? (caseRow ? d1PendingObjectReason(`/cregis/review-cases/${text(caseRow.id)}/decision`, undefined, reviewObject) : undefined)
    ?? (reviewObject ? d1PendingObjectReason(proposalPath, { cid }, reviewObject) : undefined);
  const approveBlock = reviewCreditBlock(creditReason, creditNetwork, account)
    ?? (loading ? "正在核验证据" : !evidence ? "先点「刷新证据」" : !sameEvidence ? "证据和发起时不一致，不能复核" : undefined);
  const decideBlock = rejectBlock ?? approveBlock;
  const checkApprovalAccount = async () => {
    const deposit = await readReviewDeposit(reviewEventId, cid, creditNetwork, adminAuthLifecycleEpoch());
    setVerifiedDeposit(deposit);
    if (getCregisHeldDepositDisposition(deposit).creditBlocked) {
      setEvidence(null);
      throw new Error(ADMIN_ERROR_MESSAGES.CREGIS_DEPOSIT_USER_FROZEN);
    }
  };
  // 拒绝不看入账开关、不用新证据：只挡复核入账的原因写明只挡它，免得以为拒绝也不能点（OP-126）。
  const switchHref = financeChannelHref("usdt-switches", creditNetwork && creditNetwork !== "TRC20" ? "cregis-" + creditNetwork : undefined);
  // 开关已搬到通道管理：原因后面跟「去通道管理 →」，定位到那条网络的开关行（TX-07、ST-58）。
  const toChannels = approveBlock?.includes("通道管理") && reach(switchHref, "finance_d1_read");
  // 已注销在「账户操作」恢复不了，不给链接。
  const toAccounts = creditReason === "USER_NOT_ACTIVE" && account !== "closed" && reach("/users/actions");
  const accountLink = toAccounts && <> <Link className="rd-link" href="/users/actions">去账户操作 →</Link></>;
  // 阻断句和后面的链接之间补句号（N17、TX-15）。
  const proposeNote = proposeBlock && <>{proposeBlock}{reviewHoldBlock && accountLink && <>。{accountLink}</>}</>;
  const decideNote = rejectBlock ?? (approveBlock && <>复核入账暂不可用：{approveBlock}。拒绝不受影响。
    {toChannels && <> <Link className="rd-link" href={switchHref}>去通道管理 →</Link></>}{accountLink}</>);
  const net = caseRow?.proposedNetAmount ?? evidence?.proposedNetAmount;
  // 工单的用户取工单行的（同原来的 caseRow.userId ?? evidence.userId）；确认框只写工单行的用户。
  const caseUser = getCregisUser(caseRow);
  const user = caseUser ?? getCregisUser(evidence);
  const evidenceUser = getCregisUser(evidence);
  // 网络只用请求带的（工单按列表投影的 chainId）或证据读回的，不把缺省猜成 BEP20；两样都没有时，刷新证据前写「刷新证据后显示」（BUG-679）。
  const shownNetwork = evidence?.network ?? verifiedDeposit?.network ?? network;
  // 证据读失败时和同组其他值一样写「—」（ST-34）；工单网络本身读不到时写「待核实」（都在「网络」下面，TX-40）。
  const networkLabel = shownNetwork ? `USDT（${shownNetwork}）` : shownNetwork === null ? "待核实" : error || evidenceBlock ? "—" : evidence ? "待核实" : "刷新证据后显示";
  // 证据摘要是核对用的长编号，系统已比对过，确认框里不放，在抽屉「链上证据」里看（OP-54、DP-30）。
  const caseFacts = caseRow && <Facts>
    <Fact k="净入账" lead tone="role-1" unit="USDT">{usdt(text(caseRow.proposedNetAmount))}</Fact>
    <Fact k="毛额">{usdt(text(caseRow.grossAmount))} USDT</Fact>
    {shownNetwork && <Fact k="网络">{networkLabel}</Fact>}
    <Fact k="用户">{caseUser ? <D1UserText row={caseUser} /> : "—"}</Fact>
    <Fact k="地址">{caseRow.address ? <LongValue value={String(caseRow.address)} kind="address" label="地址" /> : "—"}</Fact>
    <Fact k="交易哈希">{caseRow.txid ? <LongValue value={String(caseRow.txid)} kind="hash" label="交易哈希" /> : "—"}</Fact>
    <Fact k="发起人"><D1MakerInline identity={caseRow.makerIdentity} name={caseRow.makerName} fallback={`管理员 ${text(caseRow.makerId)}`} own={own} /></Fact>
    <Fact k="发起理由">{text(caseRow.reason)}</Fact>
  </Facts>;
  return <Drawer open onClose={onClose} title={lowAmount ? LOW_AMOUNT_REVIEW_LABEL : caseRow ? "入金复核工单" : observationId ? "人工核对" : "入金复核"} sub={cid ? `CID ${cid}` : `链上记录 #${observationId}`} icon={ShieldCheck} tone="role-2" busy={busy}
    footer={canManage ? caseRow
      ? <Decision note={decideNote}
        danger={<Button variant="danger-outline" disabledReason={rejectBlock} onClick={() => confirm({ kind: "record",
          action: `拒绝入金复核 #${text(caseRow.id)}`, title: `拒绝入金复核 · CID ${cid}`, confirmLabel: "确认拒绝", effect: <StatusTag tone="progress" filled>立即生效</StatusTag>, facts: caseFacts,
          detail: "", completion: lowAmount ? "驳回后，这笔款回到低额待处理，可重新选择处置方式。" : "拒绝后这笔入金仍待人工处理，不入账。", success: done,
          path: `/cregis/review-cases/${text(caseRow.id)}/decision`, body: { expectedVersion: caseRow.version, decision: "REJECT" }, relatedObject: reviewObject, initialReason: draft?.decision === "REJECT" ? draft.reason : undefined })}>拒绝</Button>}
        others={refreshEvidence}
        primary={<Button variant="primary" disabled={reviewHoldBlock} disabledReason={decideBlock} onClick={() => !reviewHoldBlock && confirm({ kind: "funds",
          action: `复核入账 CID ${cid}`, title: `复核入账 · CID ${cid}`, confirmLabel: "确认复核", danger: true,
          effect: <><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag /></>, facts: caseFacts,
          detail: "", check: "独立核对发起理由、净额和链上证据，不只看发起人的结论。",
          completion: "确认后立即把净额入账到用户钱包，不能撤销。", success: done,
          path: `/cregis/review-cases/${text(caseRow.id)}/decision`, body: { expectedVersion: caseRow.version, decision: "APPROVE" }, relatedObject: reviewObject, initialReason: draft?.decision === "APPROVE" ? draft.reason : undefined,
          beforeWrite: checkDeposit ? checkApprovalAccount : undefined })}>复核入账</Button>} />
      : <Decision note={proposeNote}
        others={refreshEvidence}
        primary={<Button variant="primary" disabled={reviewHoldBlock} disabledReason={proposeBlock} onClick={() => !reviewHoldBlock && evidence && confirm({ kind: "funds",
          action: proposalLabel, title: `${proposalLabel} · CID ${cid}`, confirmLabel: "提交审批", effect: approval,
          facts: <Facts><Fact k="净入账" lead tone="role-1" unit="USDT">{usdt(text(evidence.proposedNetAmount))}</Fact><Fact k="网络">{networkLabel}</Fact><Fact k="用户">{evidenceUser ? <D1UserText row={evidenceUser} /> : "—"}</Fact></Facts>,
          detail: "", completion: "复核通过后，净入账金额记入用户钱包。",
          check: "核对 CID、用户和链上证据，理由写清核实依据。",
          success: receipt => {
            if (observationId) onClose();
            return reviewReceiptText(receipt);
          },
          path: proposalPath, body: { cid, evidenceHash: evidence.evidenceHash }, relatedObject, initialReason: draft?.reason })}>{lowAmount ? "提交低额入账" : "提交入金复核"}</Button>} />
      : undefined}>
    {draft && <Notice tone="warn" title={`上次「${draft.label}」被系统拒绝`}>
      {draft.refusal} {draft.decision ? `上次选的是「${draft.decision === "APPROVE" ? "复核入账" : "拒绝"}」，` : ""}原理由会带进确认框，可以修改。先核对最新证据，再确认；会用新的操作编号提交。
    </Notice>}
    {error && <BlockState state="error" title="证据核验失败" detail={error} onRetry={() => void load()} />}
    <JudgmentPoints loading={loading} rows={[
      // 第二行只写读到的金额，缺的不拼「未提供」（TX-31）。
      { label: "净入账", icon: Coins, tone: "money", value: net == null ? "—" : `${usdt(text(net))} USDT`,
        reason: ([["毛额", caseRow?.grossAmount ?? evidence?.grossAmount], ["手续费", evidence?.feeAmount ?? caseRow?.feeAmount]] as const)
          .filter(([, value]) => text(value) !== "—").map(([label, value]) => `${label} ${usdt(text(value))}`).join(" · ") || undefined },
      { label: "网络", value: networkLabel },
      // 读失败或因业务阻断而未核验时，证据值显示占位，原因在对应提示处。
      { label: "证据", state: error || evidenceBlock ? undefined : !evidence ? "warn" : evidence.providerMatched && evidence.chainMatched ? undefined : "danger",
        // 被账户挡住时不核验证据（fix2 reviewEvidenceBlock），写为什么没核验，不写「正在核验」（look2 N1）。
        value: evidenceBlock ? (account === "closed" ? "因为用户账户已注销，没有核验证据" : `因为${ACCOUNT_NOW[account ?? "unavailable"]}，没有核验证据`) : error ? "—" : !evidence ? (caseRow ? "还没刷新证据" : "正在核验") : `收款服务${evidence.providerMatched ? "匹配" : "未匹配"} · 链上${evidence.chainMatched ? "匹配" : "未匹配"}`,
        // 已开工单能单笔重读账户时，恢复后点「刷新证据」；其余路径的「刷新证据」仍禁用，要重开抽屉（fix3 D1R3-02）。
        reason: evidenceBlock && account !== "closed" ? (canRecheckAccount ? "账户恢复后点「刷新证据」" : "账户恢复后关掉抽屉重新打开") : evidence ? `核对时间 ${time(evidence.checkedAt)}` : undefined },
      ...(caseRow ? [{ label: "发起", value: <D1MakerInline identity={caseRow.makerIdentity} name={caseRow.makerName} fallback={`管理员 ${text(caseRow.makerId)}`} own={own} />, reason: text(caseRow.reason), state: own ? "warn" as const : undefined }] : []),
    ]} />
    {user && <D1UserBlock row={user} href={userHref(user)} />}
    {(evidence || caseRow) && <Fold inset title="链上证据" summary={`确认数 ${text(evidence?.confirmations ?? caseRow?.confirmations)}`}>
      <KeyValues rows={[
        { key: "tx", label: "交易哈希", value: <LongValue value={text(evidence?.txid ?? caseRow?.txid)} kind="hash" label="交易哈希" />, mono: true },
        { key: "log", label: "日志序号", value: text(evidence?.logIndex ?? caseRow?.logIndex) },
        { key: "addr", label: "地址", value: <LongValue value={text(evidence?.address ?? caseRow?.address)} kind="address" label="地址" />, mono: true },
        { key: "blockNumber", label: "区块号", value: text(evidence?.blockNumber ?? caseRow?.blockNumber) },
        { key: "blockHash", label: "区块哈希", value: evidence?.blockHash != null ? <LongValue value={text(evidence.blockHash)} kind="hash" label="区块哈希" /> : caseRow?.blockHash != null ? <LongValue value={text(caseRow.blockHash)} kind="hash" label="区块哈希" /> : "刷新证据后显示", mono: true },
        { key: "hash", label: "证据摘要", value: <LongValue value={text(evidence?.evidenceHash ?? caseRow?.evidenceHash)} kind="hash" label="证据摘要" />, mono: true },
      ]} />
    </Fold>}
  </Drawer>;
}
