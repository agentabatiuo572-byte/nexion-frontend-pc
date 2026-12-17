import { isIdempotencyOutcomeOpen, outcomeStaysUnknown } from "@/lib/admin/outcome-classification";
import { parseBankEligibility, parseBankSettlement, readBankEvidence, type BankBeneficiaryEligibility, type BankSettlementEvidence } from "@/lib/admin/bank-payout-evidence";
import { isAccountRoutedBank } from "@/lib/admin/bank-routing";
import { isAdminAuthFailure, resetAdminSession } from "@/lib/admin/auth-session";
import { adminAuthActivityAllowed, adminAuthLifecycleEpoch, AdminAuthEpochChangedError, fetchAdminReadWithLocalAuth } from "@/lib/admin/auth-lifecycle";
import { normalizeD1NullableString } from "@/lib/admin/d1-nullable-string";
import { adminIdentityFromOptionalParts, parseAdminIdentity, type AdminIdentity } from "@/lib/admin/admin-identity";
import { parseD1UserIdentity, type D1UserIdentity } from "@/lib/admin/d1-user-identity";
import { parseCustomerPhoneFields, type CustomerListQuery, type CustomerPhoneFields } from "@/lib/admin/customer-phone";
import { fileNameFromContentDisposition } from "@/lib/admin/download-filename";
import { parseExportMaskingHeader } from "@/lib/admin/export-masking";
import { assertFinanceExportSession, captureFinanceExportSession, financeExportMaskingResult } from "@/lib/admin/finance-export-masking";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import { compareDecimal } from "@/lib/admin/f1-rank-benefit";
import { createPendingMutationStore, createPendingRecovery, hasPersistedPendingCommandOwner, isPendingCommandOwnedBy } from "@/lib/admin/pending-mutation-store";
import { parseStrictFiniteNumber } from "@/lib/admin/strict-number";
import { treasuryValuation } from "@/lib/admin/treasury-valuation";
import { parseTreasuryWaterLevelContract, type TreasuryWaterLevelContract } from "@/lib/admin/treasury-cover-days";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { currentRecoveryActor } from "./abe-recovery-access";
import { d1RetryQueryBlock, fundCommandOrigin, type FundCommandRecord } from "./fund-command-investigation";
import { isExplicitRejection } from "./explicit-rejection";
import type { FundsNetwork } from "./cregis-exceptions";
import type { PreparationNetwork } from "./cregis-funds-preparation";
import { recoveryNext } from "./recovery-next";
import { cregisTrc20ReplayBlock, needsCregisReplayTarget } from "./trc20-closed";
import { FX_SPREAD_MAX } from "./payout-vnd-contract";
import type { AdvisorOrderFilters } from "./advisor-order-filters";
import { parseBusinessTime } from "./business-time";
import {
  validateWithdrawalAddress,
  type WithdrawalAddressNetwork, type WithdrawalAddressRelation, type WithdrawalAddressUser, type WithdrawalAddressUsersPage,
} from "./withdrawal-address";

interface ApiResult<T> {
  code: number;
  message?: string;
  data?: T;
}

export class DRequestError extends Error {
  constructor(message: string, public readonly status: number, public readonly code: number | undefined, public readonly reasonCode: string | undefined) {
    super(message);
    this.name = "DRequestError";
  }
}

/**
 * D 域「结果未知」错误(2026-08-06 收尾审计:两个独立镜头同时点名)。
 *
 * 为什么要有类型而不只是一句文案:组件层(D2 / D3)自己持有命令号,失败时必须判断
 * **该不该丢号** —— 确定性拒绝要丢(否则运营改完输入重提会撞载荷不符,那笔单子 24h 无法处置),
 * 结果未知不能丢(否则重试铸新号 = 重复出金)。只有一句文案时,组件唯一能做的就是不判断,
 * 于是先前 D2 / D3 的 catch 里一个 forget 都没有,两种情形一视同仁地保号。
 * 操作编号只留在 commandKey 上，句子里不出现；没有地方按文案判断。
 */
export class DOutcomeUnknownError extends Error {
  constructor(public readonly commandKey: string, message = "结果未知，可能已经生效。不要重复操作，到页面上方查询原操作，或按原操作重试。") {
    super(message);
    this.name = "DOutcomeUnknownError";
  }
}

/** 跨 bundle 安全的鸭型守卫(与 a2 / k2 同款,防两份类身份分裂)。 */
export function isDOutcomeUnknownError(error: unknown): error is DOutcomeUnknownError {
  return error instanceof DOutcomeUnknownError
    || (error instanceof Error && error.name === "DOutcomeUnknownError");
}

/** 写请求已成功返回，响应却读不懂：命令可能已经执行，按结果未知保号（OP-91）。 */
function readWriteResult<T>(idempotencyKey: string, read: () => T): T {
  try {
    return read();
  } catch {
    throw new DOutcomeUnknownError(idempotencyKey);
  }
}

export interface PageResult<T> {
  total: number;
  pageNum: number;
  pageSize: number;
  records: T[];
}

export interface D1Channel {
  id: string;
  code: string;
  fee: string;
  minAmount: string;
  enabled: boolean;
  feeValue: number;
  feeUnit: "PERCENT" | "USDT_FIXED";
  minAmountValue: number;
  minAmountUnit: "USD";
  maxAmount: string;
  maxAmountValue: number | null;
  maxAmountUnit: "USD" | null;
}

export interface D1CardParam {
  key: string;
  name: string;
  value: string;
  note: string;
  numericValue: number;
  unit: "USD" | "COUNT" | "HOUR";
  minValue: number;
  maxValue: number;
}

export interface D1ReconciliationRow {
  channel: string;
  providerCount: number;
  providerAmount: number;
  ledgerCount: number;
  ledgerAmount: number;
  diffAmount: number;
  diffAmountDecimal: string;
  diff: string;
  reconciled: boolean;
}

export interface D1BinRisk {
  segment: string;
  meta: string;
  fails24h: number;
  locked: boolean;
  note: string;
  manual: boolean;
}

export interface D1Chargeback {
  caseNo: string;
  userId: number;
  userCode: string;
  amount: number;
  reasonCode: string;
  enteredStatus: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface D1Overview {
  channels: D1Channel[];
  primaryPsp: string;
  backupPsp: string;
  cardParams: D1CardParam[];
  reconciliation: D1ReconciliationRow[];
  ledgerTotal: number;
  ledgerCount: number;
  diffCount: number;
  diffAmount: number;
  feeBufferUsd: number;
  feeBufferComplete: boolean;
  treasuryReserveComplete: boolean;
  historicalBackfillComplete: boolean;
  feeEvidenceAnomalyCount: number;
  treasuryReserveAnomalyCount: number;
  historicalBackfillAnomalyCount: number;
  bankManualReviewCount: number;
  bins: D1BinRisk[];
  binLockedCount: number;
  chargebacks: D1Chargeback[];
  sources: string[];
}

export interface D1DepositFlow extends D1UserIdentity {
  id: number;
  userId: number;
  depositNo: string;
  channel: string;
  asset: string;
  amount: number;
  providerReceived: number;
  proof: string;
  status: string;
  statusLabel: string;
  createdAt: string;
  confirmedAt: string;
  creditedAt: string;
}

interface D1BankManualCreditCoverageSnapshot {
  currentPct: number | null;
  projectedPct: number | null;
}

export type D1BankManualCreditCoverage =
  | ({ status: "order" } & D1BankManualCreditCoverageSnapshot)
  | { status: "current-only"; currentPct: number; projectedPct: null }
  | { status: "forbidden" | "unavailable" | "error"; currentPct: null; projectedPct: null };

export interface D1BankOrder extends D1UserIdentity {
  intentNo: string;
  paymentRail: "MANUAL" | "HDPAY";
  userId: number;
  status: string;
  intentStatus: string;
  submissionStatus: string;
  providerStatus: string;
  providerReason: string;
  settlementStatus: string;
  requestedUsdt: number;
  payableVnd: number;
  lockedFxRateVndPerUsdt: number;
  receivedVnd: number | null;
  creditedUsdt: number;
  bankAccountId: number | null;
  memoCode: string;
  expiresAt: string;
  receivedAt: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  providerVersion: number | null;
  confirmationSource: string;
  manualCreditAllowed: boolean;
  manualCreditCoverage?: D1BankManualCreditCoverageSnapshot;
  manualCreditBlockReason: string;
  manualRegistrationAllowed: boolean;
  manualConfirmationNo: string;
  settlementTargetType: "WALLET_TOPUP";
  targetOrderNo: string;
  paymentUrl: string;
}

export interface D1BankOrdersPage extends PageResult<D1BankOrder> {
  manualReviewCount: number;
  source: string;
  asOf: string;
}

export interface D1BankManualCreditInput {
  expectedVersion: number;
  providerVersion: number;
  receivedVnd: number;
  paymentReference: string;
  receivedAt: string;
  evidenceRef: string;
  reason: string;
  operator: string;
}

export type D1VietQrView = "inflight" | "matched" | "orphan" | "mismatch" | "late";

export interface D1VietQrConfig {
  id: number;
  toleranceVnd: number;
  graceMinutes: number;
  perTxLimitUsd: number;
  trc20Confirmations: number;
  erc20Confirmations: number;
  bep20Confirmations: number;
  rotationStrategy: "ROUND_ROBIN" | "REMAINING_CAPACITY";
  version: number;
}

export interface D1VietQrAccount {
  id: number;
  bankCode: string;
  bankName: string;
  holderMasked: string;
  accountLast4: string;
  dailyCapVnd: number;
  receivedTodayVnd: number;
  status: "ACTIVE" | "DISABLED" | "FUSED";
  fuseReason: string;
  version: number;
  updatedAt: string;
}

export interface D1VietQrRow {
  id: number;
  paymentRail: "VIETQR" | "HDPAY";
  reconciliationNo: string;
  intentNo: string;
  userId: number | null;
  bankAccountId: number | null;
  assignedBankAccountId: number | null;
  memoCode: string;
  mismatchReason: "" | "BANK_ACCOUNT" | "AMOUNT" | "BANK_ACCOUNT_AND_AMOUNT" | "UNKNOWN";
  viewType: "INFLIGHT" | "MATCHED" | "ORPHAN" | "MISMATCH" | "LATE";
  status: "OPEN" | "CREDITED" | "RETURN_PENDING" | "RETURNED";
  payableVnd: number | null;
  receivedVnd: number | null;
  lockedFxRateVndPerUsdt: number;
  creditedUsdt: number;
  paymentReference: string;
  note: string;
  expiresAt: string;
  receivedAt: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface D1VietQrOverview {
  view: D1VietQrView | "all";
  config: D1VietQrConfig;
  accounts: D1VietQrAccount[];
  page: { items: D1VietQrRow[]; pageNum: number; pageSize: number; total: number };
  pendingUnverifiedDepositUsdt: number;
  source: "nx_vietqr_reconciliation";
  asOf: string;
}

export interface D6FxQuote {
  configCode: "VND_USDT";
  baseRateVndPerUsdt: number;
  buySpreadPct: number;
  lockWindowMinutes: number;
  quoteRateVndPerUsdt: number;
  quoteDerived: true;
  version: number;
  updatedBy: string;
  updateReason: string;
  updatedAt: string;
  approval: {
    operationId: string;
    status: "pending" | "approved" | "rejected" | "withdrawn" | "expired";
    submittedBy: string;
    submittedByIdentity?: AdminIdentity | null;
    submittedAt: string;
    decidedAt: string;
    expectedVersion: number;
    /** 仅表示这张单已批准，不能用它覆盖当前配置。 */
    applied: boolean;
  } | null;
  applied: boolean | null;
  history: Array<{
    id: number;
    beforeBaseRateVndPerUsdt: number;
    baseRateVndPerUsdt: number;
    beforeBuySpreadPct: number;
    buySpreadPct: number;
    beforeLockWindowMinutes: number;
    lockWindowMinutes: number;
    operator: string;
    operatorIdentity?: AdminIdentity | null;
    reason: string;
    createdAt: string;
  }>;
  source: "nx_finance_fx_quote_config";
  asOf: string;
}

export type D6FxValues = Pick<D6FxQuote, "baseRateVndPerUsdt" | "buySpreadPct" | "lockWindowMinutes">;
export interface D6FxPreflight {
  current: D6FxValues & { version: number; quoteRateVndPerUsdt: number };
  proposed: D6FxValues & { version: number; quoteRateVndPerUsdt: number };
  before: string;
  after: string;
  approvalRequired: boolean;
  baseRateIncrease: boolean;
  rechargeQuoteDecrease: boolean;
  fundingCheckRequired: boolean;
  fundingCheckPassed: boolean;
}

export interface D2Withdrawal extends CustomerPhoneFields {
  id: number;
  userId: number;
  withdrawalNo: string;
  asset: string;
  chain: string;
  amount: number;
  amountDecimal: string;
  addressVerificationRequired: boolean | null;
  /** 大额门槛（后端配置），列表和详情都带；读不到时是 null。 */
  strongReviewThresholdUsdt: number | null;
  fee: number;
  targetAddress: string;
  riskDecisionId?: number | null;
  chainTxHash?: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  userNo: string;
  nickname: string;
  supportAdvisorName?: string | null;
  supportAdvisorAccount?: string | null;
  supportAdvisorIdentity?: AdminIdentity | null;
  userStatus: string;
  riskScore: number | null;
  hitRules: string;
  riskReason: string;
  withdrawalCount24h: number;
  statusHistory: string;
  auditTrail: string;
  failureReason: string;
  userLevel: string;
  deviceSummary: string;
  referralPosition: string;
  riskScoreBreakdown: string;
  withdrawalHistory: string;
  /** 费用双形态(FEAT-WD02):旧单 = 比例网络费 + 按金额平台费快照(下面 6 个旧字段非 null);
   *  新单 = 固定网络确认费快照(networkConfirmUsd 非 null,旧字段可为 null/被忽略)。
   *  🔴 判型只看 networkConfirmUsd 是否非 null —— 后端契约:该字段必须建模为可空 Double,
   *  禁用原始 double(原始型会把「未配置」序列化成 0,而 0 是合法费值,三态就塌了)。 */
  networkFeeRate: number | null;
  networkFeeMin: number | null;
  networkFeeMax: number | null;
  networkFee: number | null;
  penaltyFeeRate: number | null;
  grossFee: number | null;
  /** FEAT-WD02 新单:下单时刻的固定网络确认费(USD);旧单为 null。 */
  networkConfirmUsd: number | null;
  /** 费用形态判定结果(normalize 落定,渲染层直接分支,不再各自猜)。 */
  feeModel: "confirm" | "legacy";
  nexBurned: number;
  nexFeeOffsetRate: number;
  feeWaived: number;
  actualFee: number;
  netReceive: number;
  ipSegment: string;
  holdUntil: string;
  lifecycleOwner: string;
  freezePeriod: string;
  previousStatus: string;
  routingPriority: "ESCALATED" | "HIGH" | "NORMAL" | "LOW" | "UNAVAILABLE";
  k4BandLowMax: number | null;
  k4BandHighMin: number | null;
  k4AutoEscalateScore: number | null;
  k3RiskRoute: string;
  /** B233 目标契约，待后端：这笔按单子本身能做的动作（现有动作码和 CLOSE、REFUND_CLOSE）。有这个键时（含空数组）替代页面自己的判断；没有这个键时页面沿用旧判断，新动作不显示。 */
  allowedActions?: string[];
  /** B233 目标契约，待后端：还在「要处理」却缺少离开它的动作时的原因码（八个码之一），其余为 null。 */
  actionBlockedReason?: string | null;
  /** B233 目标契约，待后端：本轮打款方失败、钱已自动退回时为 true，结束本单后保持 true。 */
  fundsReturned?: boolean;
  /** B233 目标契约，待后端：这笔当前是否被账户冻结接管（随账户冻结）。 */
  frozenByAccount?: boolean;
  /** B233 目标契约，待后端：随账户冻结的来源 C2、K1_CLUSTER、DEPOSIT_INCIDENT、UNKNOWN；不是接管的为 null。 */
  frozenSource?: string | null;
  /** B233 目标契约，待后端：frozenSource 是 DEPOSIT_INCIDENT 时为 REORG_INVESTIGATING 或 PROVIDER_CONFLICT_HOLD，其余为 null。 */
  depositIncidentKind?: string | null;
  /** D2: B235 本轮打款是第几轮，原有提现和首次打款为 1。旧后端缺省时不可作为重打凭证。 */
  payoutAttemptNo?: number;
  /** D2: B235（后端已交付）：有 RETRY_PAYOUT 候选、但此刻不能重打时的原因码（19 个资格码，或透传的风险、风险披露码）；能重打或没有候选时为 null。 */
  retryPayoutBlockedReason?: string | null;
  /** D2: B239 已退款后又收到打款方结果。没有冲突时为 null；旧后端没有这个键。 */
  lateConflict?: D2LateConflict | null;
}

/** D2: B239 待核对指尚未登记结论的 PAID 冲突。 */
export interface D2LateConflict {
  /** 最新一条冲突的凭证号，登记结论时原样带回。 */
  ref: string;
  channel: "BANK" | "CREGIS";
  kind: "PAID" | "FAILED";
  receivedAt: string;
  /** 这条冲突之后最近一次成功重查原单的时间，没有为 null。 */
  recheckedAt: string | null;
  needsReview: boolean;
  review: { conclusion: "NO_DUPLICATE" | "RECOVERED"; reason: string; operator: string; operatorIdentity?: AdminIdentity | null; reviewedAt: string } | null;
}

export type D2ReviewAction = "APPROVE" | "DELAY" | "FREEZE" | "UNFREEZE" | "REJECT" | "REFUND";
export type D2CloseAction = "CLOSE" | "REFUND_CLOSE";
export type D2SingleReviewAction = D2ReviewAction | D2CloseAction | "RETRY_PAYOUT";
export type D2RetryPayoutInput = { payoutAttemptNo: number; addressVerified?: true; reason: string };
export type D2LateConflictReviewInput = Pick<D2LateConflict, "ref"> & Pick<NonNullable<D2LateConflict["review"]>, "conclusion" | "reason">;
export const D2_ORIGINAL_OPERATION_REQUIRES_INVESTIGATION = "IDEMPOTENCY_ORIGINAL_OPERATION_REQUIRES_INVESTIGATION";

export interface D2ReviewInput {
  reason: string;
  reasonCode?: string;
  holdDays?: number;
  period?: string;
  owner?: string;
  reviewAt?: string;
  fundsVerified?: boolean;
  addressVerified?: boolean;
}

export interface D2BatchResult {
  batchId: string;
  accepted: string[];
  rejected: string[];
  conflicts: Array<{ withdrawalId: string; reason: string }>;
  reason: string;
}

export interface D3WaterLevel extends TreasuryWaterLevelContract {
  tier: "NORMAL" | "WATCH" | "WARNING" | "DANGER";
  color: string;
  reserveCoverDays: number;
  dailyAverageDueUsdt: number;
  suggestedAction: string;
  notification: string;
  thresholds: Array<{ tier: "NORMAL" | "WATCH" | "WARNING" | "DANGER"; condition: string }>;
}

export interface D3Reserve {
  usdtReserveUsdt: number;
  otherLiquidUsdt: number;
  injectedCumulativeUsdt: number;
  lockedStakingPrincipalDeductedUsdt: number;
  reserveTotalUsdt: number;
  asOf: string;
  waterLevel: D3WaterLevel;
  sources: string[];
}

export interface D3Liabilities {
  totalUsdt: number | null;
  hardLiabilityCategoryCount: number;
  trialShadowIncluded: boolean;
  asOf: string;
  breakdown: Array<{ category: string; label: string; amountUsdt: number | null; share: number | null; source: string }>;
  sources: string[];
}

export interface D3MaturityForecast {
  window: "7d" | "30d";
  daily: Array<{
    date: string;
    withdrawDueUsdt: number;
    interestDueUsdt: number;
    genesisDividendUsdt: number;
    trialShadowStressUsdt: number;
    totalDueUsdt: number;
  }>;
  cumulative: Array<{ date: string; amountUsdt: number }>;
  cumulativeUsdt: number;
  reserveCoverDays: number;
  farLiabilityExcluded: boolean;
  farLiabilityNote: string;
  trialStressIncluded: boolean;
  asOf: string;
}

export interface D3NetExposure {
  window: "7d" | "30d" | "90d";
  valuationReliable: boolean;
  historyMethod?: string;
  series: Array<{
    date: string;
    reserveUsdt: number;
    liabilitiesUsdt: number;
    netExposureUsdt: number;
    negative: boolean;
    backcast?: boolean;
  }>;
  asOf: string;
}

export interface D3ForecastConfig {
  reserveCategories: Record<string, boolean>;
  liabilityCategories: Record<string, boolean>;
  forecastWindow: "7d" | "30d" | "90d";
  genesisIncluded: boolean;
  includeFarLiabilities: boolean;
  stakingInterestMode: "LINEAR" | "AT_MATURITY";
  trialStressEnabled: boolean;
  version: number;
  effectiveRule: string;
  pendingConfig?: {
    reserveCategories: Record<string, boolean>;
    liabilityCategories: Record<string, boolean>;
    forecastWindow: "7d" | "30d" | "90d";
    genesisIncluded: boolean;
    includeFarLiabilities: boolean;
    stakingInterestMode: "LINEAR" | "AT_MATURITY";
    trialStressEnabled: boolean;
  };
  pendingEffectiveAt?: string;
  pendingVersion?: number;
  effectiveVersion: number;
}

interface D3WaterReadings {
  reserve: D3Reserve;
  /** 固定未来 7 天：资金安全等级按这个窗口算，不随页面选的窗口变（B2-C03）。 */
  maturity7: D3MaturityForecast;
  waterReadingsMismatch: boolean;
}

export interface D3Main extends D3WaterReadings {
  liabilities: D3Liabilities;
  config: D3ForecastConfig;
}

export interface D4Bill {
  id: number;
  userId: number;
  userNo: string;
  nickname: string;
  bizNo: string;
  bizType: string;
  billType: D4BillType;
  subtype: string;
  asset: string;
  direction: string;
  amount: string;
  balanceAfter: string;
  status: string;
  remark: string;
  createdAt: string;
  updatedAt: string;
  /** B165：当前专属客服名字。null 表示未绑定，无键表示旧后端。 */
  supportAdvisorName?: string | null;
  supportAdvisorIdentity?: AdminIdentity | null;
}

/** 全平台账单的一页。advisorColumn 是 B165 新后端的标记：筛到 0 条也据此出「专属客服」列。 */
export type D4BillPage = PageResult<D4Bill> & { advisorColumn?: true };

export interface D4UserLedger {
  userId: number;
  userNo: string;
  nickname: string;
  /** B165：按用户查账单时放在账单页的顶层。 */
  supportAdvisorName?: string | null;
  supportAdvisorIdentity?: AdminIdentity | null;
  rows: D4Bill[];
  total: number;
  totals: Record<string, string>;
  categoryTotals: Record<string, string>;
  balance: Record<string, string>;
  sources: string[];
}

export type D4BillType = "swap" | "topup" | "withdraw" | "earning" | "commission" | "refund" | "bonus" | "purchase";

export interface D4RunningBalanceRow {
  bill: D4Bill;
  expectedBalanceAfter: string | null;
  difference: string;
  breakDetected: boolean;
  settlementBucket: "SETTLED" | "UNSETTLED";
}

export interface D4RunningBalance {
  userId: number;
  total: number;
  rows: D4RunningBalanceRow[];
  openingBalances: Record<string, string>;
  closingBalances: Record<string, string>;
  breakCount: number;
  unsettledCount: number;
  reconciliationScope: "CURRENT_WALLET" | "HISTORICAL_RANGE";
  reconciliationNote: string;
  reconciliation: Record<"USDT" | "UVT", string> | null;
  balanced: boolean;
  sources: string[];
}

export interface D5Params {
  minUsdt: number;
  version: number;
  dailyLimitCount: number;
  maxBalanceRatio: number;
  /** FEAT-WD02 三网络固定确认费(USD,值域 [0,25];取代旧 networkFeeRatio/Min/Max 三件套)。
   *  与 uniapp withdrawRules.networkConfirmFeeUsd 同键同种子(1/1/5),跨仓 parity 哨兵盯值。 */
  networkConfirmFeeUsd: { trc20: number; bep20: number; erc20: number };
  /** 三网络提现通道状态；由 D5 权威配置下发，缺失时冻结页面而非猜测可用性。 */
  networkEnabled: { trc20: boolean; bep20: boolean; erc20: boolean };
  effectiveNetworks?: string[] | null;
  networkStatusReliable?: boolean;
  networkStatus?: Array<{ network: string; configured: boolean; enabled: boolean | null; disabledReason: string | null; state: "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN" }>;
  nexFeeOffsetRate: number;
  /** FEAT-WD01:小额免审线(USD)。金额 ≤ 此值时可跳过新地址冷却；0 = 关闭快车道。
   *  **永不**免除服务端风控路由裁决(冻结簇/共用地址/风险分)。 */
  smallAmountThresholdUsd: number;
  /** 正常到账时效(小时)；合规大额窗口到期后仍须人工复核，不能据此认定到账。 */
  payoutSlaHours: number;
  addressEffectiveDelayHours?: number;
  addressChangeCooldownDays?: number;
  cooldownDays: number;
  complianceHoldEnabled: boolean;
  /** 服务端合规大额门槛(USDT)，金额严格大于此值才附加窗口；旧接口缺失时待核实。 */
  complianceReviewThresholdUsdt: number | null;
  currentPhase: string;
  currentMonth: number;
  coverageRatio: number;
  redlinePct: number;
  coverageReliable: boolean;
  sourceByField: Record<string, "d5" | "phase-h1" | "compliance-rule">;
  updatedFields?: string[];
}

let requestSeq = 0;

type D1ReviewRejection = { code: number; message: string };
export type D1RelatedObject = { sourceType: string; sourceId: string } | { incidentId: string };

interface PersistedPendingMutation extends FundCommandRecord {
  base: "finance" | "treasury" | "bills" | "withdraw";
  path: string;
  method: string;
  body: string;
  adminId?: number;
  preparationNetwork?: PreparationNetwork;
  reviewRejection?: D1ReviewRejection;
  relatedObject?: D1RelatedObject;
}

export const BANK_WITHDRAW_OPERATOR_PATH = "/payout-vnd/channel";
export const BANK_ORDER_OPERATOR_PATH = "/purchase-payment-policy?section=operator";
const bankOperatorAuthority = (path: string) => path === BANK_WITHDRAW_OPERATOR_PATH
  ? "finance_d7_channel_toggle" : path === BANK_ORDER_OPERATOR_PATH ? "finance_d1_channel_manage" : undefined;
const D1_CREGIS_SWITCH_PATH = /^\/cregis\/(?:switch-cases(?:\/[1-9]\d*\/decision)?|switches\/emergency-off)$/;
const D1_PREPARATION_WRITE_PATH = /^\/cregis\/funds-preparation\/plans(?:\/[^/]+\/decision)?$/;
const D1_DUST_CLOSE_PATH = /^\/cregis\/dust-observations\/([1-9]\d{0,18})\/close$/;

const mutationJournal = createPendingMutationStore<PersistedPendingMutation>({
  storageKey: "nexgrid-admin-d1-uncertain-commands-v1",
  // 过期的留着做核查证据，只是不能再发（OP-96）。D1 以外过期的号在 apiRequest 里丢掉换新号，和原来一样。
  retainExpiredRecords: true,
  isValidRecord: (value) =>
    ["finance", "treasury", "bills", "withdraw"].includes(value.base)
    && typeof value.path === "string"
    && value.path.startsWith("/")
    && typeof value.method === "string"
    && value.method !== "GET"
    && typeof value.body === "string",
});

const listPendingMutations = () => mutationJournal.list().filter(record => !hasD1ReviewRejection(record));
const pendingMutations = {
  ...mutationJournal,
  list: listPendingMutations,
  get: (fingerprint: string) => listPendingMutations().find(record => record.fingerprint === fingerprint)?.commandKey,
};

/** D1 的写请求：充值通道、对账核销、银行卡支付、USDT 收款。 */
const isD1Write = (base: string, path: string) => base === "finance" && (/^\/(topup|cregis|vietqr)\//.test(path) || !!bankOperatorAuthority(path));

/**
 * 只开放已逐项核对、保留原结果的 Cregis 写接口。
 * preview / preflight 不走命令去重，不能当成可原号重发的业务命令。
 */
const D1_RETAINED_CREGIS_WRITES = [
  /^\/cregis\/(?:addresses\/(?:policy|provision)|reconciliation\/run|review-cases(?:\/[1-9]\d*\/decision)?|exception-ownership\/challenges)$/,
  D1_CREGIS_SWITCH_PATH,
  D1_DUST_CLOSE_PATH,
  /^\/cregis\/exception-claims(?:\/[1-9]\d*\/decision)?$/,
  /^\/cregis\/address-resolutions\/[1-9]\d{0,18}(?:\/[1-9]\d{0,18}\/decision)?$/,
  /^\/cregis\/refunds\/(?:fee-policy\/cases(?:\/[1-9]\d*\/decision)?|cases(?:\/[1-9]\d*\/(?:decision|recover|retry))?)$/,
  /^\/cregis\/reorg\/(?:incidents\/[1-9]\d*\/proposals|proposals\/[1-9]\d*\/decision)$/,
  /^\/cregis\/auto-forward\/(?:policy|tasks\/[1-9]\d*\/recover)$/,
  D1_PREPARATION_WRITE_PATH,
];
export const d1CommandReplayable = (path: string) => !path.startsWith("/cregis/")
  || D1_RETAINED_CREGIS_WRITES.some((pattern) => pattern.test(path.split("?")[0]));

export const D1_PENDING_OBJECT_TEXT = "这项上次的操作结果还没确认，先在本页上方核对";
export const D1_COMMAND_EXPIRED_TEXT = "已超过 24 小时，不能再按原操作重试，请到操作记录与审批核对";
const D1_IDENTITY_FIELDS = ["network", "cid", "sourceType", "sourceId", "intentNo"] as const;

const AUTO_POLICY = "/cregis/auto-forward/policy";
const SOURCE_WRITES = new Set(["/cregis/exception-ownership/challenges", "/cregis/exception-claims", "/cregis/refunds/cases"]);

function commandBody(body: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(body);
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch { /* 非 JSON 请求只按路径判断 */ }
  return {};
}

export function d1CommandObject(path: string, body = "", related?: D1RelatedObject) {
  const [route, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  const parsed = body ? commandBody(body) : {};
  const eventReview = related && "sourceId" in related && related.sourceType === "EVENT"
    && (route === "/cregis/review-cases" && !params.has("observationId")
      || /^\/cregis\/review-cases\/[1-9]\d*\/decision$/.test(route));
  if (SOURCE_WRITES.has(route) || eventReview || (route === "/cregis/review-cases" && params.get("lowAmount") === "true")) {
    const source = related && "sourceId" in related ? related : parsed;
    if (source.sourceType && source.sourceId) return `/cregis/exception-source/${source.sourceType}/${source.sourceId}`;
  }
  if (related && "incidentId" in related) return `/cregis/reorg/incidents/${related.incidentId}/proposals`;
  if (route === AUTO_POLICY) return `${route}|network=${params.get("network") ?? parsed.network ?? "BEP20"}${parsed.action === "PAUSE" ? "|PAUSE" : ""}`;
  // 入金 CID 在项目内唯一。同一 CID 的未决提案不能因改选网络或旧请求省略网络而另发新命令。
  if (route === "/cregis/review-cases" && parsed.cid != null) return `${route}|cid=${String(parsed.cid)}`;
  if (route.startsWith("/cregis/address-resolutions/")) return route.split("/").slice(0, 4).join("/");
  const ids = D1_IDENTITY_FIELDS.flatMap(field => {
    // 核对自动任务时 CID 是待绑定的输入，任务由路径编号和网络确定。
    if (field === "cid" && /^\/cregis\/auto-forward\/tasks\/\d+\/recover$/.test(route)) return [];
    const value = params.get(field) ?? parsed[field];
    return value === undefined || value === null || value === "" ? [] : [`${field}=${String(value)}`];
  });
  return [route.replace(/\/(?:decision|recover|retry)$/, ""), ...ids].join("|");
}

/** 这个对象有没有还没确认结果的命令（资金开关按管理员另管，不在这里）。打开确认框前和发送前都查。 */
export function d1PendingObjectReason(path: string, body?: Record<string, unknown>, related?: D1RelatedObject) {
  const autoPolicy = path.split("?")[0] === AUTO_POLICY;
  if (autoPolicy && body?.action === "PAUSE") return undefined;
  const serialized = body ? JSON.stringify(body) : "";
  const object = d1CommandObject(path, serialized, related);
  const blockedBy = new Set([object]);
  const observationProposal = path.startsWith("/cregis/review-cases?") && new URLSearchParams(path.split("?")[1]).has("observationId");
  if (autoPolicy && (body?.action === "PROPOSE" || body?.action === "APPROVE")) blockedBy.add(`${object}|PAUSE`);
  // Older records can identify only the original collection or proposal path.
  if (related) blockedBy.add(d1CommandObject(path, serialized));
  return pendingMutations.list().some(value => isD1Write(value.base, value.path) && !D1_CREGIS_SWITCH_PATH.test(value.path)
    && ((observationProposal && value.path === path)
      || blockedBy.has(d1CommandObject(value.path, value.body, value.relatedObject)))) ? D1_PENDING_OBJECT_TEXT : undefined;
}

export interface D1PendingTopupCommand extends FundCommandRecord {
  path: string;
}

export function listD1PendingTopupCommands(): D1PendingTopupCommand[] {
  return pendingMutations.list()
    .filter((value) => value.base === "finance" && value.path.startsWith("/topup/"))
    .sort((left, right) => left.createdAt - right.createdAt);
}

export function listD1PendingCregisCommands(): D1PendingTopupCommand[] {
  return pendingMutations.list()
    .filter(value => value.base === "finance" && value.path.startsWith("/cregis/"));
}

export interface D1PendingCommand extends D1PendingTopupCommand {
  relatedObject?: D1RelatedObject;
  method: string;
  body: string;
  preparationNetwork?: PreparationNetwork;
}

/** D1 页上还没确认结果的写请求：充值通道、对账核销、银行卡支付参数和 USDT 收款，按发出时间排。资金开关的按管理员另列。 */
export function listD1PendingCommands(): D1PendingCommand[] {
  return pendingMutations.list()
    .filter(value => value.base === "finance" && !D1_CREGIS_SWITCH_PATH.test(value.path)
      && (value.path.startsWith("/topup/") || value.path.startsWith("/cregis/") || value.path === "/vietqr/config"))
    .sort((left, right) => left.createdAt - right.createdAt);
}

function d1ReviewOperation(path: string) {
  const route = path.split("?")[0];
  if (route === "/cregis/review-cases") return "review-propose";
  if (/^\/cregis\/review-cases\/[1-9]\d*\/decision$/.test(route)) return "review-decision";
}

function d1ReceiptOperation(path: string) {
  return D1_DUST_CLOSE_PATH.test(path) ? "dust-close" : d1ReviewOperation(path);
}

export function canManageCregisExceptions(authorities: readonly string[]) {
  return authorities.includes("finance_d1_read") && authorities.includes("finance_d1_channel_manage");
}

function canRecoverD1Receipt(record: PersistedPendingMutation) {
  const rights = currentRecoveryActor(record.commandOwnerId)?.authorities ?? [];
  return D1_DUST_CLOSE_PATH.test(record.path) ? canManageCregisExceptions(rights) : rights.includes("finance_d1_channel_manage");
}

function isD1ReviewReceiptRejection(operation: NonNullable<ReturnType<typeof d1ReviewOperation>>, { code, message }: D1ReviewRejection) {
  if (!isExplicitRejection({ status: code, reasonCode: message })) return false;
  // CregisDepositReviewService throws these before mutation or inside the rolled-back review transaction.
  if (code === 400) return message === "CREGIS_REVIEW_REASON_REQUIRED" || (operation === "review-propose"
    ? message === "CREGIS_REVIEW_EVIDENCE_INVALID" || message === "CREGIS_REVIEW_REQUEST_INVALID" : message === "CREGIS_REVIEW_REQUEST_INVALID");
  if (code === 403 && message === "CREGIS_REVIEW_MAKER_FINANCE_REQUIRED") return true;
  return code === 409 && (message === "CREGIS_REVIEW_EVIDENCE_CHANGED" || message === "CREGIS_REVIEW_EVENT_CHANGED"
    || message === "CREGIS_EXCEPTION_SOURCE_OCCUPIED" || message === "CREGIS_LOW_AMOUNT_REVIEW_INELIGIBLE" || message === "OBJECT_LOCKED_BY_A2"
    || message === "CREGIS_DEPOSIT_USER_FROZEN" || message === "CREGIS_CREDIT_DISABLED"
    || message === "CREGIS_DEPOSIT_RISK_GATE_BLOCKED" || message === "CREGIS_REVIEW_POLICY_CHANGED"
    || message === "CREGIS_REVIEW_NET_INVALID" || message === "CREGIS_REVIEW_PROOF_EXPIRED"
    // B244 and B250 are explicit 409s. A wrapped 5xx remains unknown.
    || message === "CREGIS_WALLET_MISSING" || message === "CREGIS_REVIEW_OWNER_MISMATCH" || message === "CREGIS_ALLOCATION_ANCHOR_MISMATCH"
    || (operation === "review-propose" ? ["CREGIS_REVIEW_CASE_EXISTS", "CREGIS_REVIEW_PRECISION_UNAVAILABLE",
        "CREGIS_REVIEW_PROVIDER_MISMATCH", "CREGIS_REVIEW_CHAIN_MISMATCH",
        "CREGIS_REVIEW_CHAIN_NOT_FINAL", "CREGIS_TOPUP_PRINCIPAL_REQUIRES_EXCEPTION"].includes(message)
      : message === "CREGIS_REVIEW_VERSION_CHANGED"));
}

function hasD1ReviewRequestBody(record: PersistedPendingMutation): boolean {
  try {
    d1Object(JSON.parse(record.body), "reviewCommandBody");
    return true;
  } catch {
    return false;
  }
}

function hasD1ReviewRejection(record: PersistedPendingMutation): record is PersistedPendingMutation & { reviewRejection: D1ReviewRejection } {
  const operation = record.base === "finance" && record.method === "POST" && d1ReviewOperation(record.path);
  return !!operation && !!record.reviewRejection && isD1ReviewReceiptRejection(operation, record.reviewRejection) && hasD1ReviewRequestBody(record);
}

function clearD1RejectedReviewDrafts(command: PersistedPendingMutation, authEpoch: number) {
  const operation = d1ReviewOperation(command.path);
  if (!operation || authEpoch !== adminAuthLifecycleEpoch()
    || !isPendingCommandOwnedBy(command) || !canRecoverD1Receipt(command)) return;
  const object = d1CommandObject(command.path, command.body);
  for (const draft of mutationJournal.list()) {
    if (draft.commandKey !== command.commandKey && hasD1ReviewRejection(draft)
      && d1ReviewOperation(draft.path) === operation && d1CommandObject(draft.path, draft.body) === object) {
      mutationJournal.forget(draft.fingerprint, draft.commandKey);
    }
  }
}

/** The original path, body and key for reconfirmation and evidence. These rows cannot be replayed. */
export function listD1RejectedReviewCommands(): Array<D1PendingCommand & { reviewRejection: D1ReviewRejection }> {
  return mutationJournal.list().filter(hasD1ReviewRejection).filter(canRecoverD1Receipt)
    .sort((left, right) => right.createdAt - left.createdAt);
}

const d1ReceiptRecovery = createPendingRecovery(pendingMutations, {
  capability: () => "receipt",
  canReplay: canRecoverD1Receipt,
  // D1 already offers manual release after an explicit replay refusal in PendingNotices.
  explicitRejectionCode: () => undefined,
});

function findD1PendingReceiptCommand(commandKey: string) {
  return pendingMutations.list().find(record => record.commandKey === commandKey && record.base === "finance"
    && record.method === "POST" && d1ReceiptOperation(record.path));
}

export function d1ReceiptCommandRecoveryState(commandKey: string) {
  const record = findD1PendingReceiptCommand(commandKey);
  return record ? d1ReceiptRecovery.state(record) : undefined;
}

export type D1ReviewReceipt = { caseId: number; status: "MAKER_DONE" | "RESOLVED" | "REJECTED"; version: number };

function parseD1ReviewReceipt(value: unknown, operation: "review-propose" | "review-decision", path: string, body: string): D1ReviewReceipt {
  const { caseId, status, version } = d1Object(value, "reviewReceipt");
  if (typeof caseId !== "number" || !Number.isSafeInteger(caseId) || caseId <= 0
    || typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) d1Invalid("reviewReceipt");
  if (operation === "review-propose") {
    if (status !== "MAKER_DONE" || version !== 0) d1Invalid("reviewProposalReceipt");
    return { caseId, status, version };
  }
  const { decision, expectedVersion } = d1Object(JSON.parse(body), "reviewDecisionRequest");
  const expectedStatus = decision === "APPROVE" ? "RESOLVED" : decision === "REJECT" ? "REJECTED" : undefined;
  if (!expectedStatus || status !== expectedStatus || String(caseId) !== path.split("/")[3]
    || typeof expectedVersion !== "number" || !Number.isSafeInteger(expectedVersion)
    || expectedVersion < 0 || version !== expectedVersion + 1) d1Invalid("reviewDecisionReceipt");
  return { caseId, status: expectedStatus, version };
}

function parseDustCloseReceipt(value: unknown, path: string) {
  const { observationId, status, lastError } = d1Object(value, "dustCloseReceipt");
  if (typeof observationId !== "string" || observationId !== D1_DUST_CLOSE_PATH.exec(path)?.[1]
    || status !== "DUST_CLOSED" || lastError !== "DUST_NOT_CREDITED") d1Invalid("dustCloseReceipt");
  return { observationId, status, lastError } as const;
}

export type D1CregisCommandResult =
  | { status: "SUCCEEDED"; result: D1ReviewReceipt | ReturnType<typeof parseDustCloseReceipt>; conclusion: "succeeded" }
  | { status: "FAILED" | "CONFIRMED_NOT_EXECUTED"; result: null; conclusion: "not-executed" }
  | { status: "NOT_FOUND"; result: null; conclusion: "not-found" }
  | { status: "FAILED"; result: null; error: D1ReviewRejection; conclusion: "rejected" }
  | { status: "FAILED"; result: null; error?: D1ReviewRejection; conclusion: "unknown" }
  | { status: "PROCESSING" | "UNKNOWN" | "MISMATCH" | "CONFIRMED_SUCCEEDED" | "CONFIRMED_NOT_EXECUTED";
      result: null; conclusion: "unknown" };

/** Read the original using its authenticated owner, operation and key. Only a verified receipt settles it. */
export async function readD1CregisCommandResult(commandKey: string): Promise<D1CregisCommandResult | undefined> {
  const record = findD1PendingReceiptCommand(commandKey);
  const operation = record && d1ReceiptOperation(record.path);
  if (!record || !operation || !canRecoverD1Receipt(record)) {
    throw new Error(formatAdminApiError("ADMIN_PERMISSION_DENIED", "ADMIN_PERMISSION_DENIED"));
  }
  const authEpoch = adminAuthLifecycleEpoch();
  const original = await d1ReceiptRecovery.query(record, async (saved): Promise<D1CregisCommandResult> => {
    const raw = await apiRequest<unknown>("finance", `/cregis/commands/${operation}?commandKey=${encodeURIComponent(saved.commandKey)}`,
      { bankManualAuthEpoch: authEpoch });
    const { status, result, error } = d1Object(raw, "cregisCommandResult");
    if (status === "SUCCEEDED" && error === undefined) {
      const receipt = operation === "dust-close" ? parseDustCloseReceipt(result, saved.path)
        : parseD1ReviewReceipt(result, operation, saved.path, saved.body);
      return { status, result: receipt, conclusion: "succeeded" };
    }
    if (result !== null) d1Invalid("cregisCommandResult");
    // 粉尘结案直接保存 Map 回执。事务失败时只有状态，没有复核接口的业务错误包。
    if (operation === "dust-close" && error === undefined && (status === "FAILED" || status === "CONFIRMED_NOT_EXECUTED")) {
      return { status, result, conclusion: "not-executed" };
    }
    if (operation !== "dust-close" && status === "FAILED" && error !== undefined) {
      const refusal = d1Object(error, "reviewCommandError");
      if (typeof refusal.code !== "number" || !Number.isInteger(refusal.code) || refusal.code < 400 || refusal.code > 599) {
        d1Invalid("reviewCommandError");
      }
      const rejection = { code: refusal.code, message: d1String(refusal.message, "reviewCommandError") };
      const canReconfirm = isD1ReviewReceiptRejection(operation, rejection) && hasD1ReviewRequestBody(saved);
      return { status, result, error: rejection, conclusion: canReconfirm ? "rejected" : "unknown" };
    }
    if (error !== undefined) d1Invalid("reviewCommandResult");
    if (status === "NOT_FOUND") return { status, result, conclusion: "not-found" };
    if (status === "FAILED" || status === "PROCESSING" || status === "UNKNOWN" || status === "MISMATCH"
      || status === "CONFIRMED_SUCCEEDED" || status === "CONFIRMED_NOT_EXECUTED") {
      return { status, result, conclusion: "unknown" };
    }
    return d1Invalid("reviewCommandStatus");
  });
  if (original?.conclusion === "not-executed") {
    return d1ReceiptRecovery.settleFromQuery(record, original.conclusion) ? original : undefined;
  }
  if (original?.conclusion === "succeeded" && d1ReceiptRecovery.settleFromQuery(record, original.conclusion)) {
    clearD1RejectedReviewDrafts(record, authEpoch);
  }
  if (original?.conclusion === "rejected") {
    assertD1BankManualAuthEpoch(authEpoch);
    if (!canRecoverD1Receipt(record) || d1ReceiptRecovery.state(record).conclusion !== "rejected") return;
    if (!mutationJournal.updateMetadata(record.fingerprint, record.commandKey, { reviewRejection: original.error })) {
      return { ...original, conclusion: "unknown" };
    }
  }
  return original;
}

/** 按原操作重发 USDT 收款和银行卡支付参数的写操作：同命令号、同路径、同内容（OP-94）。 */
export async function retryD1PendingCommand(commandKey: string, missingCommandKey?: string) {
  const pending = pendingMutations.list().find(value => value.commandKey === commandKey);
  if (!pending || pending.base !== "finance" || pending.method === "GET"
      || !(pending.path.startsWith("/cregis/") || pending.path === "/vietqr/config")) {
    throw new Error("待重试的请求不存在或已过期，请刷新页面");
  }
  const replay = (bankManualAuthEpoch?: number) => apiRequest<unknown>(pending.base, pending.path, {
    method: pending.method,
    body: pending.body || undefined,
    idempotencyPrefix: "d1-retry",
    missingCommandKey,
    idempotencyKey: pending.commandKey,
    preparationNetwork: pending.preparationNetwork,
    bankManualAuthEpoch,
  });
  if (pending.method === "POST" && d1ReceiptOperation(pending.path)) {
    const next = recoveryNext(d1ReceiptRecovery.state(pending));
    if (!next.canRetry) throw new Error(next.block);
    const authEpoch = adminAuthLifecycleEpoch();
    return d1ReceiptRecovery.replay(pending, () => replay(authEpoch));
  }
  return replay();
}

/** 重试被明确拒绝、人核实过原操作后，只放开本页的锁，不发请求（OP-153）。 */
export function releaseD1PendingCommand(commandKey: string) {
  const pending = pendingMutations.list().find(value => value.commandKey === commandKey);
  if (pending) pendingMutations.forget(pending.fingerprint, pending.commandKey);
}

function currentD1PendingCregisSwitchCommands() {
  const { session, isAuthenticated, logoutPending, logoutUnknown } = useAdminAuth.getState();
  if (!session || !isAuthenticated || logoutPending || logoutUnknown) return [];
  return pendingMutations.list().filter(value => value.base === "finance" && value.method === "POST"
    && D1_CREGIS_SWITCH_PATH.test(value.path)
    && (value.adminId === session.adminId || value.adminId === undefined && hasPersistedPendingCommandOwner(String(session.adminId))));
}

export function listD1PendingCregisSwitchCommands(): D1PendingCommand[] {
  return currentD1PendingCregisSwitchCommands()
    .sort((left, right) => left.createdAt - right.createdAt);
}

export async function retryD1PendingCregisSwitchCommand(commandKey: string) {
  const authEpoch = adminAuthLifecycleEpoch();
  const pending = currentD1PendingCregisSwitchCommands().find(value => value.commandKey === commandKey);
  if (!pending) throw new Error("待恢复的资金开关请求不存在、已过期或不属于当前管理员，请先刷新核对真实状态");
  return apiRequest<unknown>("finance", pending.path, {
    method: pending.method, body: pending.body, idempotencyPrefix: "cregis-ops",
    idempotencyKey: pending.commandKey, bankManualAuthEpoch: authEpoch,
  });
}

export function listPendingBankOperatorCommands(): D1PendingCommand[] {
  return pendingMutations.list().filter(row => row.base === "finance" && row.method === "PATCH" && !!bankOperatorAuthority(row.path));
}

export async function retryBankOperatorCommand(key: string, missingCommandKey?: string) {
  const pending = listPendingBankOperatorCommands().find(row => row.commandKey === key);
  const authority = pending && bankOperatorAuthority(pending.path);
  if (!pending || !authority || !useAdminAuth.getState().session?.authorities.includes(authority)
    || !pendingMutations.isDurablyStored(pending.fingerprint, key)) {
    throw new Error(D1_PENDING_OBJECT_TEXT);
  }
  return apiRequest("finance", pending.path, { method: "PATCH", body: pending.body, idempotencyPrefix: "bank-channel",
    idempotencyKey: key, missingCommandKey });
}

export function updateBankOperatorSwitch(path: typeof BANK_WITHDRAW_OPERATOR_PATH | typeof BANK_ORDER_OPERATOR_PATH,
  current: { enabled: boolean; version: number }, reason: string) {
  const authority = bankOperatorAuthority(path);
  if (!authority || !useAdminAuth.getState().session?.authorities.includes(authority)
    || path === BANK_WITHDRAW_OPERATOR_PATH && !current.enabled || !Number.isSafeInteger(current.version) || current.version < 1) {
    throw new Error("没有修改权限或开关版本无效，请刷新后再试。");
  }
  return apiRequest("finance", path, { method: "PATCH", idempotencyPrefix: "bank-channel",
    body: JSON.stringify({ enabled: !current.enabled, expectedValue: current.enabled, expectedVersion: current.version, reason }) });
}

function nextId(prefix: string) {
  requestSeq = (requestSeq + 1) % 1_000_000;
  return `${prefix}-${Date.now()}-${requestSeq}`;
}

function num(value: unknown, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function text(value: unknown, fallback = "—") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function bool(value: unknown, fallback = false) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "1", "on", "enabled", "enable", "locked"].includes(normalized)) return true;
    if (["false", "0", "off", "disabled", "disable", "unlocked"].includes(normalized)) return false;
  }
  return fallback;
}

function userNoOf(value: unknown) {
  const id = Math.trunc(num(value));
  return id > 0 ? `U${String(id).padStart(8, "0")}` : "—";
}

function arr<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function buildQuery(params: Record<string, string | number | undefined | null>) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      query.set(key, String(value));
    }
  });
  const qs = query.toString();
  return qs ? `?${qs}` : "";
}

function assertD1BankManualAuthEpoch(epoch: number | undefined) {
  if (epoch !== undefined && epoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
}

type FinanceRequestInit = RequestInit & {
  relatedObject?: D1RelatedObject;
  idempotencyPrefix?: string;
  idempotencyKey?: string;
  missingCommandKey?: string;
  bankManualAuthEpoch?: number;
  preparationNetwork?: PreparationNetwork;
};

async function apiRequest<T>(base: "finance" | "treasury" | "bills" | "withdraw", path: string, init?: FinanceRequestInit & { retainOnSuccess?: boolean; localBankReadAuth?: boolean; requireWriteVerdict?: boolean }) {
  assertD1BankManualAuthEpoch(init?.bankManualAuthEpoch);
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const method = (init?.method ?? "GET").toUpperCase();
  const reviewOperation = base === "finance" && method === "POST" ? d1ReviewOperation(path) : undefined;
  const dustClose = base === "finance" && method === "POST" && D1_DUST_CLOSE_PATH.test(path);
  let mutationFingerprint = init?.idempotencyPrefix && method !== "GET"
    ? `${method}|${base}|${path}|${typeof init.body === "string" ? init.body : ""}`
    : null;
  const body = typeof init?.body === "string" ? commandBody(init.body) : undefined;
  // Each fresh emergency pause can run even with identical inputs. Keep its journal entry
  // independent so settling it cannot remove evidence of an earlier uncertain pause.
  let pauseKey: string | undefined;
  if (mutationFingerprint && path.split("?")[0] === AUTO_POLICY && body?.action === "PAUSE") {
    if (init?.idempotencyKey) {
      mutationFingerprint = pendingMutations.list().find(row => row.commandKey === init.idempotencyKey)?.fingerprint ?? mutationFingerprint;
    } else {
      pauseKey = nextId(init!.idempotencyPrefix!);
      mutationFingerprint += `|${pauseKey}`;
    }
  }
  let pendingKeyBeforeRequest = mutationFingerprint
    ? pendingMutations.get(mutationFingerprint)
    : undefined;
  const d1Write = isD1Write(base, path) && method !== "GET";
  const preparationWrite = d1Write && D1_PREPARATION_WRITE_PATH.test(path);
  let reviewCommand: PersistedPendingMutation | undefined;
  if (mutationFingerprint) {
    const previous = pendingMutations.list().find(value => value.commandKey === (init?.idempotencyKey ?? pendingKeyBeforeRequest));
    if (previous && previous.expiresAt <= Date.now()) {
      // D1 过期的命令只留作核查，不能再发；别的页按原来的做法丢掉过期号，换新号。
      if (d1Write) throw new Error(D1_COMMAND_EXPIRED_TEXT);
      pendingMutations.forget(previous.fingerprint, previous.commandKey);
      pendingKeyBeforeRequest = undefined;
    }
    if (d1Write && init?.idempotencyKey && previous) {
      const queryBlock = d1RetryQueryBlock(previous, init.missingCommandKey);
      if (queryBlock) throw new Error(queryBlock);
      if (!d1CommandReplayable(previous.path)) {
        throw new Error("这项操作再发一次可能会再执行一次，所以不能按原操作重试；先读取现在的值核对。");
      }
      const target = needsCregisReplayTarget(previous);
      const authEpoch = adminAuthLifecycleEpoch();
      const readScope = { bankManualAuthEpoch: authEpoch };
      const cases = target.switchCase
        ? await apiRequest<Parameters<typeof cregisTrc20ReplayBlock>[1]>(base, "/cregis/switch-cases", readScope) : undefined;
      const policy = target.autoForward
        ? await apiRequest<Parameters<typeof cregisTrc20ReplayBlock>[2]>(base, "/cregis/auto-forward/status?network=TRC20", readScope) : undefined;
      if (authEpoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
      const restriction = cregisTrc20ReplayBlock(previous, Array.isArray(cases) ? cases : undefined, policy);
      if (restriction) throw new Error(restriction);
    }
    // 从原入口再交一次（哪怕内容一样）也不发：只能从页面上方的恢复入口按原操作重试。
    if (d1Write && !init?.idempotencyKey && !D1_CREGIS_SWITCH_PATH.test(path)) {
      if (pendingKeyBeforeRequest || d1PendingObjectReason(path, body, init?.relatedObject)) throw new Error(D1_PENDING_OBJECT_TEXT);
    }
  }
  if (init?.idempotencyKey || init?.idempotencyPrefix) {
    const commandKey = init.idempotencyKey
      || pauseKey
      || pendingKeyBeforeRequest
      || nextId(init.idempotencyPrefix!);
    if (reviewOperation && mutationJournal.list().some(record => record.commandKey === commandKey && hasD1ReviewRejection(record))) {
      throw new Error("PENDING_REPLAY_BLOCKED");
    }
    headers.set("Idempotency-Key", commandKey);
    if (mutationFingerprint) {
      const previous = pendingMutations.list().find(value => value.commandKey === commandKey);
      const bankOperator = base === "finance" && method === "PATCH" ? bankOperatorAuthority(path) : undefined;
      const investigationWrite = base === "finance" && (method === "PATCH" && (
        /^\/topup\/channels\/[^/]+\/(?:enabled|fee|min-amount|max-amount)$/.test(path) || path === "/vietqr/config")
        || method === "POST" && (/^\/topup\/reconciliation\/[^/]+\/writeoff$/.test(path)
          || /^\/vietqr\/orders\/[^/]+\/manual-credit$/.test(path)));
      pendingMutations.remember(mutationFingerprint, commandKey, {
        base,
        path,
        method,
        body: typeof init?.body === "string" ? init.body : "",
        relatedObject: previous ? previous.relatedObject : init.relatedObject,
        ...(init.preparationNetwork ? { preparationNetwork: init.preparationNetwork } : {}),
        // A retry keeps the first locator, including its absence on legacy records.
        commandOrigin: previous ? previous.commandOrigin : bankOperator
          ? { ...fundCommandOrigin("PATCH", `/api/admin/finance${path.split("?")[0]}`, path === BANK_WITHDRAW_OPERATOR_PATH ? "finance_d7_read" : "finance_d1_read"),
            bankOperator: path === BANK_WITHDRAW_OPERATOR_PATH ? "withdrawal" : "order" }
          : investigationWrite
          ? fundCommandOrigin(method as "PATCH" | "POST", `/api/admin/finance${path}`, "finance_d1_read") : undefined,
        ...(base === "finance" && method === "POST" && D1_CREGIS_SWITCH_PATH.test(path)
          ? { adminId: useAdminAuth.getState().session?.adminId } : {}),
      });
      // 记不住就不发：刷新后找不回原命令号，结果未知时没法按原请求核对（OP-96）。
      if (d1Write && !pendingMutations.isDurablyStored(mutationFingerprint, commandKey)) {
        if (!pendingKeyBeforeRequest && !init?.idempotencyKey) pendingMutations.forget(mutationFingerprint, commandKey);
        throw new Error("浏览器无法保存这次操作的记录，没有提交。请允许浏览器存储后重试。");
      }
      if (reviewOperation) reviewCommand = findD1PendingReceiptCommand(commandKey);
    }
  }
  let response: Response;
  const requestEpoch = adminAuthLifecycleEpoch();
  const localBankReadAuth = method === "GET" && init?.localBankReadAuth === true;
  const timeout = AbortSignal.timeout(30_000);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  try {
    const send = localBankReadAuth ? fetchAdminReadWithLocalAuth : guardedFetch;
    response = await send(`/api/admin/${base}${path}`, {
      ...init,
      headers,
      signal,
      cache: "no-store",
    });
  } catch (error) {
    assertD1BankManualAuthEpoch(init?.bankManualAuthEpoch);
    const commandKey = headers.get("Idempotency-Key");
    if (commandKey && method !== "GET") {
      throw new DOutcomeUnknownError(commandKey);
    }
    if (method === "GET" && base === "withdraw" && path === "/limits" && signal.reason?.name !== "TimeoutError") throw error;
    throw new Error("财务服务请求超时，请检查连接后重试");
  }
  assertD1BankManualAuthEpoch(init?.bankManualAuthEpoch);
  const payload = base === "bills" && method === "GET"
    ? response.text().then(parseD4AmountJson)
    : base === "finance" && method === "GET" && (path === "/topup/overview" || path.split("?", 1)[0] === "/withdrawals")
      ? response.text().then(parseFinanceAmountJson)
      : base === "treasury" && method === "GET" && path === "/maturity-forecast?window=7d"
        ? response.text().then(parseD3MaturityAmountJson)
      : response.json();
  const result = (await payload.catch(() => null)) as ApiResult<T> | null;
  assertD1BankManualAuthEpoch(init?.bankManualAuthEpoch);
  if (!response.ok || !result || result.code !== 0) {
    if (isAdminAuthFailure(response.status, result?.message)) {
      if (localBankReadAuth || method !== "GET" && method !== "HEAD" && init?.bankManualAuthEpoch !== undefined) {
        // Keep the local recovery verdict. If the shell already owns logout,
        // leave its gate and the journal owner in place while this request settles.
        const auth = useAdminAuth.getState();
        if (!auth.logoutPending) auth.signOut();
        const commandKey = headers.get("Idempotency-Key");
        if (commandKey && method !== "GET") throw new DOutcomeUnknownError(commandKey);
        throw new AdminAuthEpochChangedError();
      }
      if (requestEpoch === adminAuthLifecycleEpoch()) resetAdminSession();
    }
    const commandKey = headers.get("Idempotency-Key");
    // 🔴 运营看到的话术必须与命令号去留同口径(2026-08-06 第三轮验收 P1-6)。
    //   先前只认 unknown 头:5xx 时命令号已经保住了,提示却仍说「失败」——运营据此重勾一批重试,
    //   而 D2 批量的指纹含 ids,换一批 ids 就是新指纹新号,已放行的那部分会**重复放行**。
    // D2 审核由页面区分新键被占用拒绝和旧键回放被拒；保留此码供它判断。
    const d2TargetRefusal = base === "finance" && method === "POST" && /^\/withdrawals\/(?:batch|[^/]+\/(?:review|late-conflict-review))$/.test(path)
      && response.status === 409 && result?.message === D2_ORIGINAL_OPERATION_REQUIRES_INVESTIGATION;
    if (commandKey && ((!d2TargetRefusal && isIdempotencyOutcomeOpen(result?.message))
      || response.headers.get("X-Nexion-Upstream-Outcome")?.toLowerCase() === "unknown"
      || (init?.requireWriteVerdict || dustClose) && (response.status === 408 || !Number.isInteger(result?.code) || typeof result?.message !== "string" || !result.message.trim())
      || outcomeStaysUnknown(response.status, result?.code))) {
      throw new DOutcomeUnknownError(commandKey);
    }
    // A deterministic error can close a brand-new attempt, but it cannot prove
    // that an earlier unknown attempt reached a terminal state. Keep the exact
    // command capsule so auth failures, in-progress replies, and other retry
    // errors never force the operator to create a second command key.
    // 🔴 2026-08-06 补:这道保护只覆盖「重试链」——**首次**提交撞上结构化 5xx 时
    //   pendingKeyBeforeRequest 为空,照样弃号。5xx 后端可能已落库,必须保号(统一口径见
    //   outcome-classification.ts)。
    const refusal = new DRequestError(formatAdminApiError(result?.message, `D_REQUEST_FAILED_${response.status}`, method === "GET" ? "read" : "write"), response.status, result?.code, result?.message);
    if (preparationWrite && commandKey && !pendingKeyBeforeRequest && !isExplicitRejection(refusal)) {
      throw new DOutcomeUnknownError(commandKey);
    }
    if (mutationFingerprint && !pendingKeyBeforeRequest
      && !outcomeStaysUnknown(response.status, result?.code)) {
      pendingMutations.forget(mutationFingerprint, reviewOperation ? commandKey ?? undefined : undefined);
    }
    throw refusal;
  }
  const commandKey = headers.get("Idempotency-Key");
  if (dustClose && commandKey) readWriteResult(commandKey, () => parseDustCloseReceipt(result.data, path));
  if (reviewOperation && commandKey) {
    readWriteResult(commandKey, () => parseD1ReviewReceipt(result.data, reviewOperation, path,
      typeof init?.body === "string" ? init.body : ""));
    if (reviewCommand) clearD1RejectedReviewDrafts(reviewCommand, requestEpoch);
  }
  if (preparationWrite && commandKey) {
    const plan = result.data as Record<string, unknown> | undefined;
    const network = init?.preparationNetwork ?? "BEP20";
    // Commands recorded before B50 can replay the stored BEP20 receipt without either network field.
    const legacyReceipt = init?.preparationNetwork === undefined && !!pendingKeyBeforeRequest
      && plan?.preparationNetwork === undefined && plan?.network === undefined;
    const planNo = path.split("/")[4];
    if (typeof plan?.planNo !== "string" || (planNo && plan.planNo !== planNo)
        || (!legacyReceipt && (plan.preparationNetwork !== network || plan.network !== network))) {
      throw new DOutcomeUnknownError(commandKey);
    }
  }
  if (base === "finance" && method === "PATCH" && bankOperatorAuthority(path) && commandKey) {
    const next = result.data as { enabled?: unknown; version?: unknown } | null;
    if (!next || next.enabled !== body?.enabled || typeof body?.expectedVersion !== "number" || next.version !== body.expectedVersion + 1) {
      throw new DOutcomeUnknownError(commandKey);
    }
  }
  if (mutationFingerprint && !init?.retainOnSuccess) {
    pendingMutations.forget(mutationFingerprint, reviewOperation ? commandKey ?? undefined : undefined);
  }
  return result.data as T;
}

export interface D2DevelopmentCapabilities {
  simulateCooldownExpiry: true;
  environment: "development";
  source: "server";
}

/** The D1 header observes Cregis display reads, including the independently loaded sub-tabs. */
const cregisReaders = new Set<(request: Promise<unknown>) => void>();
export function observeCregisReads(listener: (request: Promise<unknown>) => void) {
  cregisReaders.add(listener);
  return () => { cregisReaders.delete(listener); };
}

export function financeAdminRequest<T>(
  path: string,
  init?: FinanceRequestInit,
) {
  if ((init?.method ?? "GET").toUpperCase() === "POST" && D1_CREGIS_SWITCH_PATH.test(path)) {
    const unresolved = currentD1PendingCregisSwitchCommands().find(value => value.path === path);
    if (unresolved) throw new DOutcomeUnknownError(unresolved.commandKey);
  }
  const request = apiRequest<T>("finance", path, init);
  if (init?.signal && (init.method ?? "GET") === "GET" && path.startsWith("/cregis/")) {
    for (const notify of cregisReaders) notify(request);
  }
  return request;
}

function normalizePage<T>(raw: Partial<PageResult<T>> | null | undefined, map: (row: T) => T): PageResult<T> {
  return {
    total: num(raw?.total),
    pageNum: num(raw?.pageNum, 1),
    pageSize: num(raw?.pageSize, 20),
    records: arr<T>(raw?.records).map(map),
  };
}

function d1Invalid(field: string): never {
  throw new Error(formatAdminApiError("D1_RESPONSE_INVALID", `D1_RESPONSE_INVALID:${field}`));
}

function d1Object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) d1Invalid(field);
  return value as Record<string, unknown>;
}

function d1String(value: unknown, field: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) d1Invalid(field);
  return value;
}

// B242 缺字段时兼容旧读接口，原因码按原值返回。
export type CregisHoldFields = { holdReason?: string | null; userStatus?: string | null };
export function readCregisHoldFields(row: Record<string, unknown>): CregisHoldFields {
  const { holdReason, userStatus } = row;
  return {
    ...(holdReason === undefined ? {} : { holdReason: holdReason === null ? null : d1String(holdReason, "holdReason") }),
    ...(userStatus === undefined ? {} : { userStatus: userStatus === null ? null : d1String(userStatus, "userStatus") }),
  };
}

function cregisDeliveryTime(value: unknown, field: string): string {
  const time = d1String(value, field);
  if (!Number.isFinite(parseBusinessTime(time))) d1Invalid(field);
  return time;
}

// B242 旧失败回调、链上观察没有重试记录字段。
export type CregisRetryFields = { attempts?: number; firstFailedAt?: string | null; lastAttemptAt?: string | null };
export function readCregisRetryFields(row: Record<string, unknown>): CregisRetryFields {
  const { attempts, firstFailedAt, lastAttemptAt } = row;
  if (attempts !== undefined && (typeof attempts !== "number" || !Number.isSafeInteger(attempts) || attempts < 0)) {
    d1Invalid("attempts");
  }
  return {
    ...(attempts === undefined ? {} : { attempts }),
    ...(firstFailedAt === undefined ? {} : { firstFailedAt: firstFailedAt === null ? null : cregisDeliveryTime(firstFailedAt, "firstFailedAt") }),
    ...(lastAttemptAt === undefined ? {} : { lastAttemptAt: lastAttemptAt === null ? null : cregisDeliveryTime(lastAttemptAt, "lastAttemptAt") }),
  };
}

// B242 原因码留给界面查表，未知码同样可以读取。
export function readCregisObservationReason(row: Record<string, unknown>): { reason?: string | null } {
  const { reason } = row;
  return reason === undefined ? {} : { reason: reason === null ? null : d1String(reason, "providerMissing.reason") };
}

// B242 等待原因与接收回调时已有的 reason 分开。
export function readCregisWaitReason(row: Record<string, unknown>): { waitReason?: string | null } {
  const { waitReason } = row;
  return waitReason === undefined ? {} : { waitReason: waitReason === null ? null : d1String(waitReason, "pendingDeliveries.waitReason") };
}

// B242 队列缺失和已读到空数组分别保留。
export type CregisHeldDelivery = Record<string, unknown> & CustomerPhoneFields & {
  id: string | number;
  chainId: string | number;
  cid: string | number;
  txid: string;
  address: string;
  grossAmount: string | number;
  createdAt: string;
  reason: string;
  observationId?: string | null;
};
export function readCregisHeldDeliveries(value: unknown): CregisHeldDelivery[] {
  const deliveryId = (value: unknown, field: string) => {
    if (typeof value === "string" && /^[1-9]\d*$/.test(value)
      || typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
    return d1Invalid(field);
  };
  return d1Array(value, "heldDeliveries").map((value, index) => {
    const field = (key: string) => `heldDeliveries[${index}].${key}`;
    const row = d1Object(value, `heldDeliveries[${index}]`);
    const { grossAmount } = row;
    if (!(typeof grossAmount === "string" && /^\d+(?:\.\d+)?$/.test(grossAmount))
      && !(typeof grossAmount === "number" && Number.isFinite(grossAmount) && grossAmount >= 0)) d1Invalid(field("grossAmount"));
    return {
      ...row,
      ...parseCustomerPhoneFields(row),
      id: deliveryId(row.id, field("id")),
      chainId: deliveryId(row.chainId, field("chainId")),
      cid: deliveryId(row.cid, field("cid")),
      txid: d1String(row.txid, field("txid")),
      address: d1String(row.address, field("address")),
      grossAmount,
      createdAt: cregisDeliveryTime(row.createdAt, field("createdAt")),
      reason: d1String(row.reason, field("reason")),
      ...(row.observationId === undefined ? {} : {
        observationId: row.observationId === null ? null : String(deliveryId(row.observationId, field("observationId"))),
      }),
    };
  });
}

function d1OptionalString(value: unknown, field: string): string {
  return normalizeD1NullableString(value, field, d1Invalid);
}

function d1Number(value: unknown, field: string): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed)) d1Invalid(field);
  return parsed;
}

function d1Boolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") d1Invalid(field);
  return value;
}

function d1Array(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) d1Invalid(field);
  return value;
}

function d2Number(value: unknown, field: string): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed)) d2Invalid(field);
  return parsed;
}

function d2NullableNumber(value: unknown, field = "riskScore"): number | null {
  return value === null || value === undefined || value === "" ? null : d2Number(value, field);
}

function d2RoutingPriority(value: unknown): D2Withdrawal["routingPriority"] {
  const priority = String(value ?? "").trim().toUpperCase();
  if (!["ESCALATED", "HIGH", "NORMAL", "LOW", "UNAVAILABLE"].includes(priority)) {
    d2Invalid("routingPriority");
  }
  return priority as D2Withdrawal["routingPriority"];
}

function d2Invalid(field: string): never {
  const backendMessage = "D2_RESPONSE_INVALID";
  throw Object.assign(new Error(formatAdminApiError(backendMessage, `${backendMessage}:${field}`)), { backendMessage });
}

function d2Object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) d2Invalid(field);
  return value as Record<string, unknown>;
}

function d2String(value: unknown, field: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) d2Invalid(field);
  return value.trim();
}

function d2Integer(value: unknown, field: string, min = 0): number {
  const parsed = d2Number(value, field);
  if (!Number.isSafeInteger(parsed) || parsed < min) d2Invalid(field);
  return parsed;
}

/** D2: B239 按冲突凭证的投影校验，对不上按读取失败处理。 */
function d2LateConflict(value: unknown): D2LateConflict {
  const row = d2Object(value, "withdrawal.lateConflict");
  const { channel, kind, needsReview } = row;
  if ((channel !== "BANK" && channel !== "CREGIS") || (kind !== "PAID" && kind !== "FAILED") || typeof needsReview !== "boolean") d2Invalid("withdrawal.lateConflict");
  let review: D2LateConflict["review"] = null;
  if (row.review !== null) {
    const item = d2Object(row.review, "withdrawal.lateConflict.review");
    if (item.conclusion !== "NO_DUPLICATE" && item.conclusion !== "RECOVERED") d2Invalid("withdrawal.lateConflict.review.conclusion");
    review = {
      conclusion: item.conclusion,
      reason: d2String(item.reason, "withdrawal.lateConflict.review.reason"),
      operator: d2String(item.operator, "withdrawal.lateConflict.review.operator"),
      operatorIdentity: parseAdminIdentity(item.operatorIdentity),
      reviewedAt: d2DateTime(item.reviewedAt, "withdrawal.lateConflict.review.reviewedAt"),
    };
  }
  const recheckedAt = row.recheckedAt === null ? null : d2DateTime(row.recheckedAt, "withdrawal.lateConflict.recheckedAt");
  if (needsReview !== (kind === "PAID" && review === null) || (review && (kind !== "PAID" || recheckedAt === null))) {
    d2Invalid("withdrawal.lateConflict.reviewState");
  }
  return {
    ref: d2String(row.ref, "withdrawal.lateConflict.ref"),
    channel,
    kind,
    receivedAt: d2DateTime(row.receivedAt, "withdrawal.lateConflict.receivedAt"),
    recheckedAt,
    needsReview,
    review,
  };
}

function d2DateTime(value: unknown, field: string) {
  const time = d2String(value, field);
  if (!Number.isFinite(parseBusinessTime(time))) d2Invalid(field);
  return time;
}

function d2OptionalString(value: unknown, field: string): string {
  if (value === null || value === undefined) return "";
  return d2String(value, field, true);
}

function d5Number(value: unknown, field: string): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed)) {
    throw new Error(formatAdminApiError("D5_RESPONSE_INVALID", `D5_RESPONSE_INVALID:${field}`));
  }
  return parsed;
}

function d5Object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(formatAdminApiError("D5_RESPONSE_INVALID", `D5_RESPONSE_INVALID:${field}`));
  }
  return value as Record<string, unknown>;
}

function d5Integer(value: unknown, field: string, min = 0): number {
  const parsed = d5Number(value, field);
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new Error(formatAdminApiError("D5_RESPONSE_INVALID", `D5_RESPONSE_INVALID:${field}`));
  }
  return parsed;
}

function d5Boolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(formatAdminApiError("D5_RESPONSE_INVALID", `D5_RESPONSE_INVALID:${field}`));
  }
  return value;
}

function d5String(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(formatAdminApiError("D5_RESPONSE_INVALID", `D5_RESPONSE_INVALID:${field}`));
  }
  return value.trim();
}

function requireD1Overview(raw: Record<string, unknown> | null | undefined): D1Overview {
  const root = d1Object(raw, "overview");
  return {
    channels: d1Array(root.channels, "channels").map((item, index) => {
      const row = d1Object(item, `channels[${index}]`);
      const feeUnit = d1String(row.feeUnit, `channels[${index}].feeUnit`);
      const minUnit = d1String(row.minAmountUnit, `channels[${index}].minAmountUnit`);
      if (!(["PERCENT", "USDT_FIXED"] as string[]).includes(feeUnit) || minUnit !== "USD") d1Invalid(`channels[${index}].unit`);
      const minAmount = d1String(row.minAmount, `channels[${index}].minAmount`);
      const minAmountValue = d1Number(row.minAmountValue, `channels[${index}].minAmountValue`);
      const maxAmount = d1OptionalText(row.maxAmount, `channels[${index}].maxAmount`);
      const maxAmountValue = d1NullableNumber(row.maxAmountValue, `channels[${index}].maxAmountValue`);
      const maxAmountUnit = row.maxAmountUnit === null || row.maxAmountUnit === undefined
        ? null
        : d1String(row.maxAmountUnit, `channels[${index}].maxAmountUnit`);
      if (minAmountValue <= 0 || d1UsdDisplay(minAmount, `channels[${index}].minAmount`) !== minAmountValue) {
        d1Invalid(`channels[${index}].minAmount`);
      }
      if (
        (maxAmountValue === null) !== (maxAmountUnit === null)
        || (maxAmountValue === null) !== (maxAmount === "")
        || (maxAmountUnit !== null && maxAmountUnit !== "USD")
        || (maxAmountValue !== null && (
          maxAmountValue <= 0
          || maxAmountValue < minAmountValue
          || d1UsdDisplay(maxAmount, `channels[${index}].maxAmount`) !== maxAmountValue
        ))
      ) {
        d1Invalid(`channels[${index}].maxAmount`);
      }
      return {
      id: d1String(row.id, `channels[${index}].id`),
      code: d1String(row.code, `channels[${index}].code`),
      fee: d1String(row.fee, `channels[${index}].fee`),
      minAmount,
      enabled: d1Boolean(row.enabled, `channels[${index}].enabled`),
      feeValue: d1Number(row.feeValue, `channels[${index}].feeValue`),
      feeUnit: feeUnit as D1Channel["feeUnit"],
      minAmountValue,
      minAmountUnit: minUnit as "USD",
      maxAmount,
      maxAmountValue,
      maxAmountUnit: maxAmountUnit as "USD" | null,
    };
    }),
    primaryPsp: d1String(root.primaryPsp, "primaryPsp"),
    backupPsp: d1String(root.backupPsp, "backupPsp"),
    cardParams: d1Array(root.cardParams, "cardParams").map((item, index) => {
      const row = d1Object(item, `cardParams[${index}]`);
      const unit = d1String(row.unit, `cardParams[${index}].unit`);
      if (!(["USD", "COUNT", "HOUR"] as string[]).includes(unit)) d1Invalid(`cardParams[${index}].unit`);
      return {
      key: d1String(row.key, `cardParams[${index}].key`),
      name: d1String(row.name, `cardParams[${index}].name`),
      value: d1String(row.value, `cardParams[${index}].value`),
      note: d1String(row.note, `cardParams[${index}].note`),
      numericValue: d1Number(row.numericValue, `cardParams[${index}].numericValue`),
      unit: unit as D1CardParam["unit"],
      minValue: d1Number(row.minValue, `cardParams[${index}].minValue`),
      maxValue: d1Number(row.maxValue, `cardParams[${index}].maxValue`),
    };
    }),
    reconciliation: d1Array(root.reconciliation, "reconciliation").map((item, index) => {
      const row = d1Object(item, `reconciliation[${index}]`);
      return {
      channel: d1String(row.channel, `reconciliation[${index}].channel`),
      providerCount: d1Number(row.providerCount, `reconciliation[${index}].providerCount`),
      providerAmount: d1Number(row.providerAmount, `reconciliation[${index}].providerAmount`),
      ledgerCount: d1Number(row.ledgerCount, `reconciliation[${index}].ledgerCount`),
      ledgerAmount: d1Number(row.ledgerAmount, `reconciliation[${index}].ledgerAmount`),
      diffAmount: d1Number(row.diffAmount, `reconciliation[${index}].diffAmount`),
      diffAmountDecimal: String(row.diffAmount).trim(),
      // A fully matched row is represented by the backend with diff=null.
      // Normalize that explicit absence to an empty display value while still
      // rejecting every other malformed type.
      diff: d1OptionalString(row.diff, `reconciliation[${index}].diff`),
      reconciled: d1Boolean(row.reconciled, `reconciliation[${index}].reconciled`),
    };
    }),
    ledgerTotal: d1Number(root.ledgerTotal, "ledgerTotal"),
    ledgerCount: d1Number(root.ledgerCount, "ledgerCount"),
    diffCount: d1Number(root.diffCount, "diffCount"),
    diffAmount: d1Number(root.diffAmount, "diffAmount"),
    feeBufferUsd: d1Number(root.feeBufferUsd, "feeBufferUsd"),
    feeBufferComplete: d1Boolean(root.feeBufferComplete, "feeBufferComplete"),
    treasuryReserveComplete: d1Boolean(root.treasuryReserveComplete, "treasuryReserveComplete"),
    historicalBackfillComplete: d1Boolean(root.historicalBackfillComplete, "historicalBackfillComplete"),
    feeEvidenceAnomalyCount: d1Number(root.feeEvidenceAnomalyCount, "feeEvidenceAnomalyCount"),
    treasuryReserveAnomalyCount: d1Number(root.treasuryReserveAnomalyCount, "treasuryReserveAnomalyCount"),
    historicalBackfillAnomalyCount: d1Number(root.historicalBackfillAnomalyCount, "historicalBackfillAnomalyCount"),
    bankManualReviewCount: d1Number(root.bankManualReviewCount, "bankManualReviewCount"),
    bins: d1Array(root.bins, "bins").map((item, index) => {
      const row = d1Object(item, `bins[${index}]`);
      return {
      segment: d1String(row.segment, `bins[${index}].segment`),
      meta: d1String(row.meta, `bins[${index}].meta`),
      fails24h: d1Number(row.fails24h, `bins[${index}].fails24h`),
      locked: d1Boolean(row.locked, `bins[${index}].locked`),
      note: d1String(row.note, `bins[${index}].note`),
      manual: d1Boolean(row.manual, `bins[${index}].manual`),
    };
    }),
    binLockedCount: d1Number(root.binLockedCount, "binLockedCount"),
    chargebacks: d1Array(root.chargebacks, "chargebacks").map((item, index) => {
      const row = d1Object(item, `chargebacks[${index}]`);
      return {
      caseNo: d1String(row.caseNo, `chargebacks[${index}].caseNo`),
      userId: d1Number(row.userId, `chargebacks[${index}].userId`),
      userCode: d1String(row.userCode, `chargebacks[${index}].userCode`),
      amount: d1Number(row.amount, `chargebacks[${index}].amount`),
      reasonCode: d1String(row.reasonCode, `chargebacks[${index}].reasonCode`),
      enteredStatus: d1String(row.enteredStatus, `chargebacks[${index}].enteredStatus`),
      status: d1String(row.status, `chargebacks[${index}].status`),
      createdAt: d1String(row.createdAt, `chargebacks[${index}].createdAt`),
      updatedAt: d1String(row.updatedAt, `chargebacks[${index}].updatedAt`),
    };
    }),
    sources: d1Array(root.sources, "sources").map((value, index) => d1String(value, `sources[${index}]`)),
  };
}

function requireD1Flow(value: unknown, index: number): D1DepositFlow {
  const row = d1Object(value, `flows.records[${index}]`);
  const userId = d1Number(row.userId, `flows.records[${index}].userId`);
  return {
    id: d1Number(row.id, `flows.records[${index}].id`),
    userId,
    ...parseD1UserIdentity(row, userId, (key) => d1Invalid(`flows.records[${index}].${key}`)),
    amount: d1Number(row.amount, `flows.records[${index}].amount`),
    providerReceived: d1Number(row.providerReceived, `flows.records[${index}].providerReceived`),
    depositNo: d1String(row.depositNo, `flows.records[${index}].depositNo`),
    channel: d1String(row.channel, `flows.records[${index}].channel`),
    asset: d1String(row.asset, `flows.records[${index}].asset`),
    proof: d1String(row.proof, `flows.records[${index}].proof`),
    status: d1String(row.status, `flows.records[${index}].status`),
    statusLabel: d1String(row.statusLabel, `flows.records[${index}].statusLabel`),
    createdAt: d1String(row.createdAt, `flows.records[${index}].createdAt`),
    confirmedAt: d1OptionalString(row.confirmedAt, `flows.records[${index}].confirmedAt`),
    creditedAt: d1OptionalString(row.creditedAt, `flows.records[${index}].creditedAt`),
  };
}

function requireD1FlowsPage(raw: unknown): PageResult<D1DepositFlow> {
  const page = d1Object(raw, "flows");
  return {
    total: d1Number(page.total, "flows.total"),
    pageNum: d1Number(page.pageNum, "flows.pageNum"),
    pageSize: d1Number(page.pageSize, "flows.pageSize"),
    records: d1Array(page.records, "flows.records").map(requireD1Flow),
  };
}

function canReadD1BankManualCreditCoverage(): boolean {
  const { isAuthenticated, logoutPending, logoutUnknown, session } = useAdminAuth.getState();
  return isAuthenticated && !logoutPending && !logoutUnknown && adminAuthActivityAllowed()
    && (session?.authorities.some(authority => authority === "overview_b1_read"
      || authority === "finance_d3_read" || authority === "bi_l3_read") ?? false);
}

function parseD1CoveragePct(value: unknown): number | null {
  const pct = parseStrictFiniteNumber(value);
  return pct !== null && pct >= 0 ? pct : null;
}

function parseD1BankManualCreditCoverage(value: unknown): D1BankManualCreditCoverageSnapshot | undefined {
  if (value === undefined) return undefined;
  const snapshot = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
  return {
    currentPct: parseD1CoveragePct(snapshot?.currentPct),
    projectedPct: parseD1CoveragePct(snapshot?.projectedPct),
  };
}

function requireD1BankOrdersPage(raw: unknown): D1BankOrdersPage {
  const page = d1Object(raw, "bankOrders");
  const canReadCoverage = canReadD1BankManualCreditCoverage();
  const records = d1Array(page.records, "bankOrders.records").map((value, index): D1BankOrder => {
    const row = d1Object(value, `bankOrders.records[${index}]`);
    const field = (key: string) => `bankOrders.records[${index}].${key}`;
    const intentNo = d1String(row.intentNo, field("intentNo"));
    const paymentRail = d1String(row.paymentRail, field("paymentRail"));
    const status = d1String(row.status, field("status"));
    const userId = d1Number(row.userId, field("userId"));
    const requestedUsdt = d1Number(row.requestedUsdt, field("requestedUsdt"));
    const payableVnd = d1Number(row.payableVnd, field("payableVnd"));
    const lockedFxRateVndPerUsdt = d1Number(row.lockedFxRateVndPerUsdt, field("lockedFxRateVndPerUsdt"));
    const receivedVnd = d1NullableNumber(row.receivedVnd, field("receivedVnd"));
    const creditedUsdt = d1Number(row.creditedUsdt, field("creditedUsdt"));
    const version = d1Number(row.version, field("version"));
    const providerVersion = d1NullableNumber(row.providerVersion, field("providerVersion"));
    const paymentUrl = d1OptionalText(row.paymentUrl, field("paymentUrl"));
    const manualCreditAllowed = d1Boolean(row.manualCreditAllowed, field("manualCreditAllowed"));
    const manualRegistrationAllowed = d1Boolean(row.manualRegistrationAllowed, field("manualRegistrationAllowed"));
    const settlementTargetType = d1String(row.settlementTargetType, field("settlementTargetType"));
    if (!/^VQR-[A-Za-z0-9]+$/.test(intentNo) || !["MANUAL", "HDPAY"].includes(paymentRail)
        || !Number.isSafeInteger(userId) || userId <= 0 || requestedUsdt <= 0
        || !Number.isSafeInteger(payableVnd) || payableVnd <= 0
        || lockedFxRateVndPerUsdt <= 0 || settlementTargetType !== "WALLET_TOPUP"
        || (receivedVnd !== null && (!Number.isSafeInteger(receivedVnd) || receivedVnd < 0))
        || creditedUsdt < 0 || !Number.isSafeInteger(version) || version < 0
        || (providerVersion !== null && (!Number.isSafeInteger(providerVersion) || providerVersion < 0))
        || (status === "CREDITED" && creditedUsdt <= 0)
        || (manualCreditAllowed && (paymentRail !== "HDPAY" || creditedUsdt > 0 || providerVersion === null
          || ["CREDITED", "RETURNED", "RETURN_PENDING"].includes(status)))
        || (manualRegistrationAllowed && (paymentRail !== "MANUAL" || creditedUsdt > 0 || status === "RETURNED"))) {
      d1Invalid(field("businessRange"));
    }
    if (paymentUrl) {
      try {
        const parsed = new URL(paymentUrl);
        if (paymentRail !== "HDPAY" || creditedUsdt > 0 || parsed.protocol !== "https:" || parsed.username || parsed.password) d1Invalid(field("paymentUrl"));
      } catch { d1Invalid(field("paymentUrl")); }
    }
    return {
      intentNo, paymentRail: paymentRail as D1BankOrder["paymentRail"], userId, status,
      ...parseD1UserIdentity(row, userId, (key) => d1Invalid(field(key))),
      intentStatus: d1OptionalText(row.intentStatus, field("intentStatus")),
      submissionStatus: d1OptionalText(row.submissionStatus, field("submissionStatus")),
      providerStatus: typeof row.providerStatus === "number"
        ? String(d1Number(row.providerStatus, field("providerStatus"))) : d1OptionalText(row.providerStatus, field("providerStatus")),
      providerReason: d1OptionalText(row.providerReason, field("providerReason")),
      settlementStatus: d1OptionalText(row.settlementStatus, field("settlementStatus")),
      requestedUsdt, payableVnd, lockedFxRateVndPerUsdt, receivedVnd, creditedUsdt,
      bankAccountId: d1NullableNumber(row.bankAccountId, field("bankAccountId")),
      memoCode: d1OptionalText(row.memoCode, field("memoCode")),
      expiresAt: d1OptionalText(row.expiresAt, field("expiresAt")),
      receivedAt: d1OptionalText(row.receivedAt, field("receivedAt")),
      createdAt: d1String(row.createdAt, field("createdAt")),
      updatedAt: d1String(row.updatedAt, field("updatedAt")), version, providerVersion,
      confirmationSource: d1OptionalText(row.confirmationSource, field("confirmationSource")),
      manualCreditAllowed,
      manualCreditCoverage: manualCreditAllowed && canReadCoverage
        ? parseD1BankManualCreditCoverage(row.manualCreditCoverage) : undefined,
      manualCreditBlockReason: d1OptionalText(row.manualCreditBlockReason, field("manualCreditBlockReason")),
      manualRegistrationAllowed,
      manualConfirmationNo: d1OptionalText(row.manualConfirmationNo, field("manualConfirmationNo")),
      settlementTargetType: "WALLET_TOPUP", targetOrderNo: d1OptionalText(row.targetOrderNo, field("targetOrderNo")),
      paymentUrl,
    };
  });
  const total = d1Number(page.total, "bankOrders.total");
  const manualReviewCount = d1Number(page.manualReviewCount, "bankOrders.manualReviewCount");
  const pageNum = d1Number(page.pageNum, "bankOrders.pageNum");
  const pageSize = d1Number(page.pageSize, "bankOrders.pageSize");
  if (![total, manualReviewCount, pageNum, pageSize].every(Number.isSafeInteger) || total < 0 || manualReviewCount < 0 || pageNum < 1 || pageSize < 1
      || records.length > pageSize || total < records.length || new Set(records.map(row => row.intentNo)).size !== records.length) {
    d1Invalid("bankOrders.page");
  }
  return { records, total, manualReviewCount, pageNum, pageSize,
    source: d1String(page.source, "bankOrders.source"), asOf: d1String(page.asOf, "bankOrders.asOf") };
}

function d1OptionalText(value: unknown, field: string): string {
  if (value === null || value === undefined || value === "") return "";
  return d1String(value, field);
}

function d1NullableNumber(value: unknown, field: string): number | null {
  if (value === null || value === undefined || value === "") return null;
  return d1Number(value, field);
}

function d1UsdDisplay(value: string, field: string): number {
  const normalized = value.trim().replace(/,/g, "");
  if (!/^\$\d+(?:\.\d+)?$/.test(normalized)) d1Invalid(field);
  const parsed = Number(normalized.slice(1));
  if (!Number.isFinite(parsed)) d1Invalid(field);
  return parsed;
}

function normalizeD1VietQrOverview(raw: unknown): D1VietQrOverview {
  const root = d1Object(raw, "vietqr");
  const configRaw = d1Object(root.config, "vietqr.config");
  const rotationStrategy = d1String(configRaw.rotationStrategy, "vietqr.config.rotationStrategy");
  if (!["ROUND_ROBIN", "REMAINING_CAPACITY"].includes(rotationStrategy)) d1Invalid("vietqr.config.rotationStrategy");
  const view = d1String(root.view, "vietqr.view");
  if (!["all", "inflight", "matched", "orphan", "mismatch", "late"].includes(view)) d1Invalid("vietqr.view");
  const pageRaw = d1Object(root.page, "vietqr.page");
  const page = {
    pageNum: d1Number(pageRaw.pageNum, "vietqr.page.pageNum"),
    pageSize: d1Number(pageRaw.pageSize, "vietqr.page.pageSize"),
    total: d1Number(pageRaw.total, "vietqr.page.total"),
    items: d1Array(pageRaw.items, "vietqr.page.items").map((item, index): D1VietQrRow => {
      const row = d1Object(item, `vietqr.page.items[${index}]`);
      const viewType = d1String(row.viewType, `vietqr.page.items[${index}].viewType`);
      const status = d1String(row.status, `vietqr.page.items[${index}].status`);
      const mismatchReason = d1OptionalText(row.mismatchReason, `vietqr.page.items[${index}].mismatchReason`);
      if (!["INFLIGHT", "MATCHED", "ORPHAN", "MISMATCH", "LATE"].includes(viewType)
          || !["OPEN", "CREDITED", "RETURN_PENDING", "RETURNED"].includes(status)
          || !["", "BANK_ACCOUNT", "AMOUNT", "BANK_ACCOUNT_AND_AMOUNT", "UNKNOWN"].includes(mismatchReason)) {
        d1Invalid(`vietqr.page.items[${index}].lifecycle`);
      }
      const id = d1Number(row.id, `vietqr.page.items[${index}].id`);
      const paymentRail = d1String(row.paymentRail, `vietqr.page.items[${index}].paymentRail`);
      const reconciliationNo = d1String(row.reconciliationNo, `vietqr.page.items[${index}].reconciliationNo`);
      const intentNo = d1OptionalText(row.intentNo, `vietqr.page.items[${index}].intentNo`);
      const payableVnd = d1NullableNumber(row.payableVnd, `vietqr.page.items[${index}].payableVnd`);
      const receivedVnd = d1NullableNumber(row.receivedVnd, `vietqr.page.items[${index}].receivedVnd`);
      const lockedFxRateVndPerUsdt = d1Number(row.lockedFxRateVndPerUsdt, `vietqr.page.items[${index}].lockedFxRateVndPerUsdt`);
      const creditedUsdt = d1Number(row.creditedUsdt, `vietqr.page.items[${index}].creditedUsdt`);
      const version = d1Number(row.version, `vietqr.page.items[${index}].version`);
      // HDPay is read-only even when a legacy credited receipt has a positive ID.
      // Negative IDs additionally identify the backend-derived HDPay projection.
      const hdPayReadOnly = paymentRail === "HDPAY" && viewType === "MATCHED" && status === "CREDITED"
        && intentNo.startsWith("VQR-") && creditedUsdt > 0 && receivedVnd !== null && receivedVnd > 0
        && (id > 0 || reconciliationNo === `HDPAY-${intentNo}`);
      if (!["VIETQR", "HDPAY"].includes(paymentRail)
          || !Number.isSafeInteger(id) || id === 0 || ((paymentRail === "HDPAY" || id < 0) && !hdPayReadOnly)
          || (payableVnd !== null && payableVnd < 0)
          || (receivedVnd !== null && receivedVnd < 0)
          || lockedFxRateVndPerUsdt <= 0
          || creditedUsdt < 0
          || !Number.isSafeInteger(version) || version < 0) {
        d1Invalid(`vietqr.page.items[${index}].businessRange`);
      }
      return {
        id,
        paymentRail: paymentRail as D1VietQrRow["paymentRail"],
        reconciliationNo,
        intentNo,
        userId: d1NullableNumber(row.userId, `vietqr.page.items[${index}].userId`),
        bankAccountId: d1NullableNumber(row.bankAccountId, `vietqr.page.items[${index}].bankAccountId`),
        assignedBankAccountId: d1NullableNumber(row.assignedBankAccountId, `vietqr.page.items[${index}].assignedBankAccountId`),
        memoCode: d1OptionalText(row.memoCode, `vietqr.page.items[${index}].memoCode`),
        mismatchReason: mismatchReason as D1VietQrRow["mismatchReason"],
        viewType: viewType as D1VietQrRow["viewType"],
        status: status as D1VietQrRow["status"],
        payableVnd,
        receivedVnd,
        lockedFxRateVndPerUsdt,
        creditedUsdt,
        paymentReference: d1OptionalText(row.paymentReference, `vietqr.page.items[${index}].paymentReference`),
        note: d1OptionalText(row.note, `vietqr.page.items[${index}].note`),
        expiresAt: d1OptionalText(row.expiresAt, `vietqr.page.items[${index}].expiresAt`),
        receivedAt: d1OptionalText(row.receivedAt, `vietqr.page.items[${index}].receivedAt`),
        version,
        createdAt: d1String(row.createdAt, `vietqr.page.items[${index}].createdAt`),
        updatedAt: d1String(row.updatedAt, `vietqr.page.items[${index}].updatedAt`),
      };
    }),
  };
  if (page.pageNum < 1 || page.pageSize < 1 || page.total < 0 || page.items.length > page.pageSize) d1Invalid("vietqr.page.invariants");
  const configValues = {
    id: d1Number(configRaw.id, "vietqr.config.id"),
    toleranceVnd: d1Number(configRaw.toleranceVnd, "vietqr.config.toleranceVnd"),
    graceMinutes: d1Number(configRaw.graceMinutes, "vietqr.config.graceMinutes"),
    perTxLimitUsd: d1Number(configRaw.perTxLimitUsd, "vietqr.config.perTxLimitUsd"),
    trc20Confirmations: d1Number(configRaw.trc20Confirmations, "vietqr.config.trc20Confirmations"),
    erc20Confirmations: d1Number(configRaw.erc20Confirmations, "vietqr.config.erc20Confirmations"),
    bep20Confirmations: d1Number(configRaw.bep20Confirmations, "vietqr.config.bep20Confirmations"),
    version: d1Number(configRaw.version, "vietqr.config.version"),
  };
  if (!Number.isSafeInteger(configValues.id) || configValues.id <= 0
      || configValues.toleranceVnd < 0
      || !Number.isSafeInteger(configValues.graceMinutes) || configValues.graceMinutes < 1 || configValues.graceMinutes > 1440
      || configValues.perTxLimitUsd <= 0
      || [configValues.trc20Confirmations, configValues.erc20Confirmations, configValues.bep20Confirmations]
        .some((count) => !Number.isSafeInteger(count) || count < 1 || count > 100)
      || !Number.isSafeInteger(configValues.version) || configValues.version < 0) d1Invalid("vietqr.config.businessRange");
  return {
    view: view as D1VietQrOverview["view"],
    config: {
      ...configValues,
      rotationStrategy: rotationStrategy as D1VietQrConfig["rotationStrategy"],
    },
    accounts: d1Array(root.accounts, "vietqr.accounts").map((item, index): D1VietQrAccount => {
      const row = d1Object(item, `vietqr.accounts[${index}]`);
      const status = d1String(row.status, `vietqr.accounts[${index}].status`);
      if (!["ACTIVE", "DISABLED", "FUSED"].includes(status)) d1Invalid(`vietqr.accounts[${index}].status`);
      const id = d1Number(row.id, `vietqr.accounts[${index}].id`);
      const dailyCapVnd = d1Number(row.dailyCapVnd, `vietqr.accounts[${index}].dailyCapVnd`);
      const receivedTodayVnd = d1Number(row.receivedTodayVnd, `vietqr.accounts[${index}].receivedTodayVnd`);
      const version = d1Number(row.version, `vietqr.accounts[${index}].version`);
      if (!Number.isSafeInteger(id) || id <= 0 || dailyCapVnd <= 0 || receivedTodayVnd < 0
          || !Number.isSafeInteger(version) || version < 0) d1Invalid(`vietqr.accounts[${index}].businessRange`);
      return {
        id,
        bankCode: d1String(row.bankCode, `vietqr.accounts[${index}].bankCode`),
        bankName: d1String(row.bankName, `vietqr.accounts[${index}].bankName`),
        holderMasked: d1String(row.holderMasked, `vietqr.accounts[${index}].holderMasked`),
        accountLast4: d1String(row.accountLast4, `vietqr.accounts[${index}].accountLast4`),
        dailyCapVnd,
        receivedTodayVnd,
        status: status as D1VietQrAccount["status"],
        fuseReason: d1OptionalText(row.fuseReason, `vietqr.accounts[${index}].fuseReason`),
        version,
        updatedAt: d1String(row.updatedAt, `vietqr.accounts[${index}].updatedAt`),
      };
    }),
    page,
    pendingUnverifiedDepositUsdt: (() => {
      const value = d1Number(root.pendingUnverifiedDepositUsdt, "vietqr.pendingUnverifiedDepositUsdt");
      if (value < 0) d1Invalid("vietqr.pendingUnverifiedDepositUsdt");
      return value;
    })(),
    source: d1String(root.source, "vietqr.source") as "nx_vietqr_reconciliation",
    asOf: d1String(root.asOf, "vietqr.asOf"),
  };
}

/** 越南盾牌价：基准价 ×（1 + 买入点差），取整到十位，和后端 VietnamPaymentPolicy.quoteRate 一样。修改框按它预览改后的报价。 */
export function d6QuoteRate(baseRateVndPerUsdt: number, buySpreadPct: number) {
  return Math.round((baseRateVndPerUsdt * (10_000 + Math.round(buySpreadPct * 100))) / 10_000 / 10) * 10;
}

function normalizeD6FxQuote(raw: unknown): D6FxQuote {
  const root = d1Object(raw, "fxQuote");
  const configCode = d1String(root.configCode, "fxQuote.configCode");
  const source = d1String(root.source, "fxQuote.source");
  if (configCode !== "VND_USDT" || source !== "nx_finance_fx_quote_config" || root.quoteDerived !== true) {
    d1Invalid("fxQuote.invariants");
  }
  const history = d1Array(root.history, "fxQuote.history").map((item, index) => {
    const row = d1Object(item, `fxQuote.history[${index}]`);
    return {
      id: d1Number(row.id, `fxQuote.history[${index}].id`),
      beforeBaseRateVndPerUsdt: d1Number(row.beforeBaseRateVndPerUsdt, `fxQuote.history[${index}].beforeBaseRateVndPerUsdt`),
      baseRateVndPerUsdt: d1Number(row.baseRateVndPerUsdt, `fxQuote.history[${index}].baseRateVndPerUsdt`),
      beforeBuySpreadPct: d1Number(row.beforeBuySpreadPct, `fxQuote.history[${index}].beforeBuySpreadPct`),
      buySpreadPct: d1Number(row.buySpreadPct, `fxQuote.history[${index}].buySpreadPct`),
      beforeLockWindowMinutes: d1Number(row.beforeLockWindowMinutes, `fxQuote.history[${index}].beforeLockWindowMinutes`),
      lockWindowMinutes: d1Number(row.lockWindowMinutes, `fxQuote.history[${index}].lockWindowMinutes`),
      operator: d1String(row.operator, `fxQuote.history[${index}].operator`),
      operatorIdentity: parseAdminIdentity(row.operatorIdentity),
      reason: d1String(row.reason, `fxQuote.history[${index}].reason`),
      createdAt: d1String(row.createdAt, `fxQuote.history[${index}].createdAt`),
    };
  });
  let approval: D6FxQuote["approval"] = null;
  if (root.approval != null) {
    const row = d1Object(root.approval, "fxQuote.approval");
    const status = d1String(row.status, "fxQuote.approval.status");
    if (!["pending", "approved", "rejected", "withdrawn", "expired"].includes(status)) d1Invalid("fxQuote.approval.status");
    approval = {
      operationId: d1String(row.operationId, "fxQuote.approval.operationId"),
      status: status as NonNullable<D6FxQuote["approval"]>["status"],
      submittedBy: d1OptionalText(row.submittedBy, "fxQuote.approval.submittedBy"),
      submittedByIdentity: parseAdminIdentity(row.submittedByIdentity),
      submittedAt: d1String(row.submittedAt, "fxQuote.approval.submittedAt"),
      decidedAt: d1OptionalText(row.decidedAt, "fxQuote.approval.decidedAt"),
      expectedVersion: d1Number(row.expectedVersion, "fxQuote.approval.expectedVersion"),
      applied: d1Boolean(row.applied, "fxQuote.approval.applied"),
    };
  }
  const result: D6FxQuote = {
    configCode: "VND_USDT",
    baseRateVndPerUsdt: d1Number(root.baseRateVndPerUsdt, "fxQuote.baseRateVndPerUsdt"),
    buySpreadPct: d1Number(root.buySpreadPct, "fxQuote.buySpreadPct"),
    lockWindowMinutes: d1Number(root.lockWindowMinutes, "fxQuote.lockWindowMinutes"),
    quoteRateVndPerUsdt: d1Number(root.quoteRateVndPerUsdt, "fxQuote.quoteRateVndPerUsdt"),
    quoteDerived: true,
    version: d1Number(root.version, "fxQuote.version"),
    updatedBy: d1OptionalText(root.updatedBy, "fxQuote.updatedBy"),
    updateReason: d1OptionalText(root.updateReason, "fxQuote.updateReason"),
    updatedAt: d1String(root.updatedAt, "fxQuote.updatedAt"),
    approval,
    applied: root.applied == null ? null : d1Boolean(root.applied, "fxQuote.applied"),
    history,
    source: "nx_finance_fx_quote_config",
    asOf: d1String(root.asOf, "fxQuote.asOf"),
  };
  if (result.baseRateVndPerUsdt < 20_000 || result.baseRateVndPerUsdt > 35_000
      || result.buySpreadPct < 0 || result.buySpreadPct > FX_SPREAD_MAX
      || result.lockWindowMinutes < 5 || result.lockWindowMinutes > 120
      || !Number.isInteger(result.baseRateVndPerUsdt)
      || Math.abs(result.buySpreadPct * 100 - Math.round(result.buySpreadPct * 100)) > 1e-8
      || !Number.isInteger(result.lockWindowMinutes)
      || result.quoteRateVndPerUsdt !== d6QuoteRate(result.baseRateVndPerUsdt, result.buySpreadPct)) d1Invalid("fxQuote.rangeOrDerivedQuote");
  return result;
}

/** Preserve D1 reconciliation and D2 list amounts before JSON numbers are converted to floating point (TX-20). */
function parseFinanceAmountJson(text: string) {
  return JSON.parse(text.replace(
    /("(?:amount|diffAmount)"\s*:\s*)(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*[,}])|"(?:\\.|[^"\\])*"/g,
    (token, key: string | undefined, amount: string | undefined) => key ? `${key}"${amount}"` : token,
  ));
}

function normalizeWithdrawal(value: unknown): D2Withdrawal {
  const row = d2Object(value, "withdrawal");
  const id = d2Integer(row.id, "withdrawal.id", 1);
  const userId = d2Integer(row.userId, "withdrawal.userId", 1);
  const amount = d2Number(row.amount, "withdrawal.amount");
  const fee = d2Number(row.fee, "withdrawal.fee");
  const status = d2String(row.status, "withdrawal.status").toUpperCase();
  const allowedStatuses = new Set([
    "SUBMITTED", "PENDING", "REVIEW_PENDING", "REVIEWING", "EXTENDED_HOLD", "DELAYED",
    "FROZEN", "REVIEW_PASSED", "PENDING_CHAIN", "PROCESSING", "SENT", "CHAIN_SUBMITTED",
    "CONFIRMED", "SUCCESS", "REVIEW_REJECTED", "REJECTED", "ADDRESS_INVALID",
    "TX_FAILED", "FAILED", "TX_ORPHANED", "DEAD", "REFUNDED",
  ]);
  if (amount <= 0 || fee < 0 || !allowedStatuses.has(status)) d2Invalid("withdrawal.businessRange");
  // FEAT-WD02 判型键先解析(absent/null → null;有值必须是数,否则 invalid)。
  const networkConfirmUsd = d2NullableNumber(row.networkConfirmUsd, "withdrawal.networkConfirmUsd");
  const result: D2Withdrawal = {
    id,
    userId,
    amount,
    amountDecimal: String(row.amount).trim(),
    addressVerificationRequired: typeof row.addressVerificationRequired === "boolean" ? row.addressVerificationRequired : null,
    strongReviewThresholdUsdt: Number(row.strongReviewThresholdUsdt) > 0 ? Number(row.strongReviewThresholdUsdt) : null,
    fee,
    withdrawalNo: d2String(row.withdrawalNo, "withdrawal.withdrawalNo"),
    asset: d2String(row.asset, "withdrawal.asset"),
    chain: d2String(row.chain, "withdrawal.chain"),
    targetAddress: d2String(row.targetAddress, "withdrawal.targetAddress"),
    riskDecisionId: d2NullableNumber(row.riskDecisionId, "withdrawal.riskDecisionId"),
    chainTxHash: row.chainTxHash === null || row.chainTxHash === undefined
      ? null : d2String(row.chainTxHash, "withdrawal.chainTxHash", true),
    status,
    createdAt: d2String(row.createdAt, "withdrawal.createdAt"),
    updatedAt: d2String(row.updatedAt, "withdrawal.updatedAt"),
    userNo: d2String(row.userNo, "withdrawal.userNo"),
    nickname: d2OptionalString(row.nickname, "withdrawal.nickname"),
    ...parseCustomerPhoneFields(row),
    userStatus: d2String(row.userStatus, "withdrawal.userStatus"),
    riskScore: d2NullableNumber(row.riskScore),
    hitRules: d2OptionalString(row.hitRules, "withdrawal.hitRules"),
    riskReason: d2OptionalString(row.riskReason, "withdrawal.riskReason"),
    withdrawalCount24h: d2Integer(row.withdrawalCount24h, "withdrawal.withdrawalCount24h"),
    statusHistory: d2OptionalString(row.statusHistory, "withdrawal.statusHistory"),
    auditTrail: d2OptionalString(row.auditTrail, "withdrawal.auditTrail"),
    failureReason: d2OptionalString(row.failureReason, "withdrawal.failureReason"),
    userLevel: d2OptionalString(row.userLevel, "withdrawal.userLevel"),
    deviceSummary: d2OptionalString(row.deviceSummary, "withdrawal.deviceSummary"),
    referralPosition: d2OptionalString(row.referralPosition, "withdrawal.referralPosition"),
    riskScoreBreakdown: d2OptionalString(row.riskScoreBreakdown, "withdrawal.riskScoreBreakdown"),
    withdrawalHistory: d2OptionalString(row.withdrawalHistory, "withdrawal.withdrawalHistory"),
    // FEAT-WD02 双形态:旧费字段一律先按可空解析(新单后端对未配置字段序列化 null,
    // 必填解析会把 100% 新单打成 D2_RESPONSE_INVALID);各形态缺自家字段仍 fail-closed,
    // 判定在下方 financialInvariants 段做(absent/null/0 三态显式)。
    networkFeeRate: d2NullableNumber(row.networkFeeRate, "withdrawal.networkFeeRate"),
    networkFeeMin: d2NullableNumber(row.networkFeeMin, "withdrawal.networkFeeMin"),
    networkFeeMax: d2NullableNumber(row.networkFeeMax, "withdrawal.networkFeeMax"),
    networkFee: d2NullableNumber(row.networkFee, "withdrawal.networkFee"),
    penaltyFeeRate: d2NullableNumber(row.penaltyFeeRate, "withdrawal.penaltyFeeRate"),
    grossFee: d2NullableNumber(row.grossFee, "withdrawal.grossFee"),
    networkConfirmUsd,
    feeModel: networkConfirmUsd !== null ? "confirm" : "legacy",
    nexBurned: d2Number(row.nexBurned, "withdrawal.nexBurned"),
    nexFeeOffsetRate: d2Number(row.nexFeeOffsetRate, "withdrawal.nexFeeOffsetRate"),
    feeWaived: d2Number(row.feeWaived, "withdrawal.feeWaived"),
    actualFee: d2Number(row.actualFee, "withdrawal.actualFee"),
    netReceive: d2Number(row.netReceive, "withdrawal.netReceive"),
    ipSegment: d2OptionalString(row.ipSegment, "withdrawal.ipSegment"),
    holdUntil: d2OptionalString(row.holdUntil, "withdrawal.holdUntil"),
    lifecycleOwner: d2OptionalString(row.lifecycleOwner, "withdrawal.lifecycleOwner"),
    freezePeriod: d2OptionalString(row.freezePeriod, "withdrawal.freezePeriod"),
    previousStatus: d2OptionalString(row.previousStatus, "withdrawal.previousStatus"),
    routingPriority: d2RoutingPriority(row.routingPriority),
    k4BandLowMax: d2NullableNumber(row.k4BandLowMax, "k4BandLowMax"),
    k4BandHighMin: d2NullableNumber(row.k4BandHighMin, "k4BandHighMin"),
    k4AutoEscalateScore: d2NullableNumber(row.k4AutoEscalateScore, "k4AutoEscalateScore"),
    k3RiskRoute: d2OptionalString(row.k3RiskRoute, "withdrawal.k3RiskRoute"),
  };
  const hasAdvisorName = Object.hasOwn(row, "supportAdvisorName");
  const hasAdvisorAccount = Object.hasOwn(row, "supportAdvisorAccount");
  if (hasAdvisorName !== hasAdvisorAccount) d2Invalid("withdrawal.supportAdvisor");
  if (hasAdvisorName) {
    const { supportAdvisorName, supportAdvisorAccount } = row;
    if ((supportAdvisorName === null) !== (supportAdvisorAccount === null)) d2Invalid("withdrawal.supportAdvisor");
    result.supportAdvisorName = supportAdvisorName === null ? null : d2String(supportAdvisorName, "withdrawal.supportAdvisorName", true);
    result.supportAdvisorAccount = supportAdvisorAccount === null ? null : d2String(supportAdvisorAccount, "withdrawal.supportAdvisorAccount", true);
  }
  result.supportAdvisorIdentity = adminIdentityFromOptionalParts(result.supportAdvisorName, result.supportAdvisorAccount, row.supportAdvisorAlias);
  // B233 目标契约，待后端：有这个键才带上，没有时保持缺省，页面按旧逻辑走。值按字符串收，新码不让整页读取失败。
  if (Object.hasOwn(row, "allowedActions")) {
    if (!Array.isArray(row.allowedActions)) d2Invalid("withdrawal.allowedActions");
    result.allowedActions = row.allowedActions.map((action, index) => d2String(action, `withdrawal.allowedActions[${index}]`));
  }
  if (Object.hasOwn(row, "actionBlockedReason")) result.actionBlockedReason = row.actionBlockedReason === null ? null : d2String(row.actionBlockedReason, "withdrawal.actionBlockedReason");
  if (Object.hasOwn(row, "fundsReturned")) {
    if (typeof row.fundsReturned !== "boolean") d2Invalid("withdrawal.fundsReturned");
    result.fundsReturned = row.fundsReturned;
  }
  if (Object.hasOwn(row, "frozenByAccount")) {
    if (typeof row.frozenByAccount !== "boolean") d2Invalid("withdrawal.frozenByAccount");
    result.frozenByAccount = row.frozenByAccount;
  }
  if (Object.hasOwn(row, "frozenSource")) result.frozenSource = row.frozenSource === null ? null : d2String(row.frozenSource, "withdrawal.frozenSource");
  if (Object.hasOwn(row, "depositIncidentKind")) result.depositIncidentKind = row.depositIncidentKind === null ? null : d2String(row.depositIncidentKind, "withdrawal.depositIncidentKind");
  // D2: B235 本轮标识和不能重打的原因码：有这个键才带上，码按字符串收，透传的新码不让整页读取失败。
  if (Object.hasOwn(row, "payoutAttemptNo")) result.payoutAttemptNo = d2Integer(row.payoutAttemptNo, "withdrawal.payoutAttemptNo", 1);
  if (Object.hasOwn(row, "retryPayoutBlockedReason")) result.retryPayoutBlockedReason = row.retryPayoutBlockedReason === null ? null : d2String(row.retryPayoutBlockedReason, "withdrawal.retryPayoutBlockedReason");
  // D2: B239 保留键缺失和明确返回 null 的区别，列表用它判定后端是否支持筛选。
  if (Object.hasOwn(row, "lateConflict")) {
    if (row.lateConflict !== null && status !== "REFUNDED") d2Invalid("withdrawal.lateConflict.status");
    result.lateConflict = row.lateConflict === null ? null : d2LateConflict(row.lateConflict);
  }
  if (result.riskScore !== null && (result.riskScore < 0 || result.riskScore > 100)) {
    d2Invalid("withdrawal.financialInvariants");
  }
  // ── FEAT-WD02 费用双形态财务不变量(三态显式,fail-closed) ──
  // 新单(networkConfirmUsd 非 null):只验新等式,旧字段整组忽略 —— 原始 double 型 DTO
  //   会把未配置的旧字段零填(penaltyFeeRate:0/networkFee:0/grossFee:0),旧等式对零值空真恒过,
  //   把它们纳入校验等于没验(独立证伪构造过这条洞)。
  // 旧单(networkConfirmUsd 为 null):六个旧字段必须齐(任一 null → invalid,保持旧单 fail-closed),
  //   按旧等式验。两头都缺 → invalid(不许静默放行)。
  // netReceive 闭合(PRD D5 权威公式,双形态同式):|netReceive − (amount − actualFee)| ≤ 0.0001;
  //   旧单另验 |actualFee − (grossFee − feeWaived)|(与新单 actualFee 等式对称,堵旧单 admin 盲区)。
  //   上界比较带同容差 —— normalizeD2Page 是 .map,单条严格比较抛错会把合法舍入冻成整页崩。
  if (result.feeModel === "confirm") {
    const confirm = networkConfirmUsd as number;
    if (confirm < 0 || confirm > 25
        || result.nexBurned < 0 || result.nexFeeOffsetRate < 0
        || result.feeWaived < 0 || result.actualFee < 0
        || result.netReceive < 0 || result.netReceive > result.amount + 0.0001
        || Math.abs(result.actualFee - Math.max(0, confirm - result.nexBurned * result.nexFeeOffsetRate)) > 0.0001
        || Math.abs(result.netReceive - (result.amount - result.actualFee)) > 0.0001) {
      d2Invalid("withdrawal.financialInvariants");
    }
  } else {
    const { networkFeeRate, networkFeeMin, networkFeeMax, networkFee, penaltyFeeRate, grossFee } = result;
    if (networkFeeRate === null || networkFeeMin === null || networkFeeMax === null
        || networkFee === null || penaltyFeeRate === null || grossFee === null) {
      d2Invalid("withdrawal.feeModel");
    }
    if (networkFeeRate < 0 || networkFeeMin < 0
        || networkFeeMax < networkFeeMin
        || networkFee < networkFeeMin || networkFee > networkFeeMax
        || penaltyFeeRate < 0 || grossFee < 0 || result.nexBurned < 0
        || result.nexFeeOffsetRate < 0 || result.feeWaived < 0 || result.actualFee < 0
        || result.netReceive < 0 || result.netReceive > result.amount + 0.0001
        || Math.abs(grossFee - networkFee
          - result.amount * (penaltyFeeRate > 1 ? penaltyFeeRate / 100 : penaltyFeeRate)) > 0.0001
        || Math.abs(result.actualFee - (grossFee - result.feeWaived)) > 0.0001
        || Math.abs(result.netReceive - (result.amount - result.actualFee)) > 0.0001) {
      d2Invalid("withdrawal.financialInvariants");
    }
  }
  return result;
}

/** @internal 导出仅供契约测试做**行为**验证(双形态三态固定靶)—— 源码 regex 断言
 *  抓不到「判据写了但没被消费」;先例同 normalizeD5Params。 */
export function normalizeD2WithdrawalForTest(row: unknown): D2Withdrawal {
  return normalizeWithdrawal(row);
}

function normalizeD2Page(value: unknown): PageResult<D2Withdrawal> {
  const raw = d2Object(value, "withdrawals");
  const total = d2Integer(raw.total, "withdrawals.total");
  const pageNum = d2Integer(raw.pageNum, "withdrawals.pageNum", 1);
  const pageSize = d2Integer(raw.pageSize, "withdrawals.pageSize", 1);
  if (!Array.isArray(raw.records)) d2Invalid("withdrawals.records");
  const records = raw.records.map((row) => normalizeWithdrawal(row));
  if (records.length > pageSize || (total === 0 && records.length > 0)) d2Invalid("withdrawals.pagination");
  return { total, pageNum, pageSize, records };
}

function normalizeD2DevelopmentCapabilities(value: unknown): D2DevelopmentCapabilities {
  const row = d2Object(value, "developmentCapabilities");
  if (row.simulateCooldownExpiry !== true
      || row.environment !== "development"
      || row.source !== "server") {
    d2Invalid("developmentCapabilities.provenance");
  }
  return {
    simulateCooldownExpiry: true,
    environment: "development",
    source: "server",
  };
}

function d3Invalid(field: string): never {
  throw new Error(formatAdminApiError("D3_RESPONSE_INVALID", `D3_RESPONSE_INVALID:${field}`));
}

function d3Object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) d3Invalid(field);
  return value as Record<string, unknown>;
}

function d3String(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) d3Invalid(field);
  return value.trim();
}

function d3Number(value: unknown, field: string): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed)) d3Invalid(field);
  return parsed;
}

function d3Boolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") d3Invalid(field);
  return value;
}

function d3Array(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) d3Invalid(field);
  return value;
}

function d3StringArray(value: unknown, field: string): string[] {
  return d3Array(value, field).map((item, index) => d3String(item, `${field}[${index}]`));
}

const D3_RESERVE_KEYS = ["usdt", "otherLiquid"] as const;
const D3_LIABILITY_KEYS = [
  "withdrawable_balance", "usdt_staking_principal", "staking_interest", "genesis_daily_emission",
  "nex_v2_future", "withdrawal_queue", "commission_cooling", "lock_other", "unverified_deposit",
] as const;
const D3_WATER_TIERS = ["NORMAL", "WATCH", "WARNING", "DANGER"] as const;

function d3BooleanRecord(value: unknown, field: string, expectedKeys: readonly string[]): Record<string, boolean> {
  const root = d3Object(value, field);
  const keys = Object.keys(root);
  if (keys.length !== expectedKeys.length || expectedKeys.some((key) => !Object.prototype.hasOwnProperty.call(root, key))) d3Invalid(field);
  return Object.fromEntries(expectedKeys.map((key) => [key, d3Boolean(root[key], `${field}.${key}`)]));
}

function d3Near(left: number, right: number, tolerance = 0.011) {
  return Math.abs(left - right) <= tolerance;
}

function d3AssertDateSeries(rows: Array<{ date: string }>, expectedLength: number, field: string) {
  if (rows.length !== expectedLength) d3Invalid(`${field}.length`);
  let previous = 0;
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || seen.has(row.date)) d3Invalid(`${field}[${index}].date`);
    const current = Date.parse(`${row.date}T00:00:00Z`);
    if (!Number.isFinite(current) || (index > 0 && current - previous !== 86_400_000)) d3Invalid(`${field}[${index}].date`);
    seen.add(row.date);
    previous = current;
  });
}

function normalizeD3Reserve(raw: Record<string, unknown>): D3Reserve {
  const water = d3Object(raw.waterLevel, "reserve.waterLevel");
  const tier = d3String(water.tier, "reserve.waterLevel.tier");
  if (!( ["NORMAL", "WATCH", "WARNING", "DANGER"] as string[]).includes(tier)) d3Invalid("reserve.waterLevel.tier");
  const usdtReserveUsdt = d3Number(raw.usdtReserveUsdt, "reserve.usdtReserveUsdt");
  const otherLiquidUsdt = d3Number(raw.otherLiquidUsdt, "reserve.otherLiquidUsdt");
  const injectedCumulativeUsdt = d3Number(raw.injectedCumulativeUsdt, "reserve.injectedCumulativeUsdt");
  const lockedStakingPrincipalDeductedUsdt = d3Number(raw.lockedStakingPrincipalDeductedUsdt, "reserve.lockedStakingPrincipalDeductedUsdt");
  const reserveTotalUsdt = d3Number(raw.reserveTotalUsdt, "reserve.reserveTotalUsdt");
  if ([usdtReserveUsdt, otherLiquidUsdt, injectedCumulativeUsdt, lockedStakingPrincipalDeductedUsdt, reserveTotalUsdt].some((value) => value < 0)
      || !d3Near(usdtReserveUsdt + otherLiquidUsdt, reserveTotalUsdt)) d3Invalid("reserve.arithmetic");
  const thresholds = d3Array(water.thresholds, "reserve.waterLevel.thresholds").map((item, index) => {
    const row = d3Object(item, `reserve.waterLevel.thresholds[${index}]`);
    const rowTier = d3String(row.tier, `reserve.waterLevel.thresholds[${index}].tier`);
    if (!(D3_WATER_TIERS as readonly string[]).includes(rowTier)) d3Invalid(`reserve.waterLevel.thresholds[${index}].tier`);
    return { tier: rowTier as D3WaterLevel["tier"], condition: d3String(row.condition, `reserve.waterLevel.thresholds[${index}].condition`) };
  });
  if (thresholds.length !== 4 || new Set(thresholds.map((row) => row.tier)).size !== 4
      || D3_WATER_TIERS.some((expected) => !thresholds.some((row) => row.tier === expected))) d3Invalid("reserve.waterLevel.thresholds");
  return {
    usdtReserveUsdt,
    otherLiquidUsdt,
    injectedCumulativeUsdt,
    lockedStakingPrincipalDeductedUsdt,
    reserveTotalUsdt,
    asOf: d3String(raw.asOf, "reserve.asOf"),
    sources: d3StringArray(raw.sources, "reserve.sources"),
    waterLevel: {
      ...parseTreasuryWaterLevelContract(water),
      tier: tier as D3WaterLevel["tier"],
      color: d3String(water.color, "reserve.waterLevel.color"),
      reserveCoverDays: d3Number(water.reserveCoverDays, "reserve.waterLevel.reserveCoverDays"),
      dailyAverageDueUsdt: d3Number(water.dailyAverageDueUsdt, "reserve.waterLevel.dailyAverageDueUsdt"),
      suggestedAction: d3String(water.suggestedAction, "reserve.waterLevel.suggestedAction"),
      notification: d3String(water.notification, "reserve.waterLevel.notification"),
      thresholds,
    },
  };
}

function normalizeD3Liabilities(raw: Record<string, unknown>): D3Liabilities {
  const valuation = treasuryValuation(raw, () => d3Invalid("liabilities.valuationStatus"));
  const unavailable = valuation === "VALUATION_UNAVAILABLE";
  const legacy = valuation === "LEGACY";
  const totalUsdt = unavailable ? null : d3Number(legacy ? raw.totalUsdt : raw.valuedTotalUsdt, "liabilities.totalUsdt");
  const hardLiabilityCategoryCount = d3Number(raw.hardLiabilityCategoryCount, "liabilities.hardLiabilityCategoryCount");
  const breakdown = d3Array(raw.breakdown, "liabilities.breakdown").map((item, index) => {
    const row = d3Object(item, `liabilities.breakdown[${index}]`);
    const category = d3String(row.category, `liabilities.breakdown[${index}].category`);
    const normalized = {
      category,
      label: d3String(row.label, `liabilities.breakdown[${index}].label`),
      amountUsdt: unavailable && category === "nex_v2_future" ? null
        : d3Number(legacy ? row.amountUsdt : row.valuedAmountUsdt, `liabilities.breakdown[${index}].amountUsdt`),
      share: unavailable ? null : d3Number(legacy ? row.share : row.valuedShare, `liabilities.breakdown[${index}].share`),
      source: d3String(row.source, `liabilities.breakdown[${index}].source`),
    };
    if ((normalized.amountUsdt ?? 0) < 0 || (normalized.share ?? 0) < 0 || (normalized.share ?? 0) > 1) d3Invalid(`liabilities.breakdown[${index}].range`);
    return normalized;
  });
  const categories = breakdown.map((row) => row.category);
  const amountTotal = breakdown.reduce((sum, row) => sum + (row.amountUsdt ?? 0), 0);
  const shareTotal = breakdown.reduce((sum, row) => sum + (row.share ?? 0), 0);
  if (hardLiabilityCategoryCount !== 9 || breakdown.length !== 9
      || D3_LIABILITY_KEYS.length !== 9 || new Set(categories).size !== 9 || D3_LIABILITY_KEYS.some((key) => !categories.includes(key))
      || (totalUsdt !== null && (totalUsdt < 0 || !d3Near(amountTotal, totalUsdt)
        || (totalUsdt > 0 && Math.abs(shareTotal - 1) > 0.001)))) d3Invalid("liabilities.invariants");
  return {
    totalUsdt,
    hardLiabilityCategoryCount,
    trialShadowIncluded: d3Boolean(raw.trialShadowIncluded, "liabilities.trialShadowIncluded"),
    asOf: d3String(raw.asOf, "liabilities.asOf"),
    breakdown,
    sources: d3StringArray(raw.sources, "liabilities.sources"),
  };
}

/** 旧接口的累计到期额可能是 JSON 数字，比较时保留原始十进制精度（TX-20）。 */
function parseD3MaturityAmountJson(text: string) {
  return JSON.parse(text.replace(
    /("cumulativeUsdt"\s*:\s*)(-?\d+(?:\.\d+)?)(?=\s*[,}])|"(?:\\.|[^"\\])*"/g,
    (token, key: string | undefined, amount: string | undefined) => key ? `${key}"${amount}"` : token,
  ));
}

function normalizeD3Maturity(raw: Record<string, unknown>): D3MaturityForecast {
  const window = d3String(raw.window, "maturity.window");
  if (!( ["7d", "30d"] as string[]).includes(window)) d3Invalid("maturity.window");
  const daily = d3Array(raw.daily, "maturity.daily").map((item, index) => {
      const row = d3Object(item, `maturity.daily[${index}]`);
      const normalized = {
        date: d3String(row.date, `maturity.daily[${index}].date`),
        withdrawDueUsdt: d3Number(row.withdrawDueUsdt, `maturity.daily[${index}].withdrawDueUsdt`),
        interestDueUsdt: d3Number(row.interestDueUsdt, `maturity.daily[${index}].interestDueUsdt`),
        genesisDividendUsdt: d3Number(row.genesisDividendUsdt, `maturity.daily[${index}].genesisDividendUsdt`),
        trialShadowStressUsdt: d3Number(row.trialShadowStressUsdt, `maturity.daily[${index}].trialShadowStressUsdt`),
        totalDueUsdt: d3Number(row.totalDueUsdt, `maturity.daily[${index}].totalDueUsdt`),
      };
      const parts = normalized.withdrawDueUsdt + normalized.interestDueUsdt + normalized.genesisDividendUsdt + normalized.trialShadowStressUsdt;
      if ([normalized.withdrawDueUsdt, normalized.interestDueUsdt, normalized.genesisDividendUsdt, normalized.trialShadowStressUsdt].some((value) => value < 0)
          || !d3Near(parts, normalized.totalDueUsdt)) d3Invalid(`maturity.daily[${index}].arithmetic`);
      return normalized;
    });
  const cumulative = d3Array(raw.cumulative, "maturity.cumulative").map((item, index) => {
      const row = d3Object(item, `maturity.cumulative[${index}]`);
      return { date: d3String(row.date, `maturity.cumulative[${index}].date`), amountUsdt: d3Number(row.amountUsdt, `maturity.cumulative[${index}].amountUsdt`) };
    });
  const expectedLength = window === "7d" ? 7 : 30;
  d3AssertDateSeries(daily, expectedLength, "maturity.daily");
  d3AssertDateSeries(cumulative, expectedLength, "maturity.cumulative");
  // 每天的展示金额各自舍入到分，累计金额由未舍入的金额相加得出。
  const dailyRoundingTolerance = (days: number) => 0.005 * days + 1e-9;
  let running = 0;
  daily.forEach((row, index) => {
    running += row.totalDueUsdt;
    const point = cumulative[index];
    if (point.date !== row.date || !d3Near(point.amountUsdt, running, dailyRoundingTolerance(index + 1))) d3Invalid(`maturity.cumulative[${index}].arithmetic`);
  });
  const cumulativeUsdt = d3Number(raw.cumulativeUsdt, "maturity.cumulativeUsdt");
  if (!d3Near(cumulativeUsdt, running, dailyRoundingTolerance(expectedLength))
    || !d3Near(cumulativeUsdt, cumulative[expectedLength - 1].amountUsdt)) d3Invalid("maturity.cumulativeUsdt");
  return {
    window: window as D3MaturityForecast["window"],
    daily,
    cumulative,
    cumulativeUsdt,
    reserveCoverDays: d3Number(raw.reserveCoverDays, "maturity.reserveCoverDays"),
    farLiabilityExcluded: d3Boolean(raw.farLiabilityExcluded, "maturity.farLiabilityExcluded"),
    farLiabilityNote: d3String(raw.farLiabilityNote, "maturity.farLiabilityNote"),
    trialStressIncluded: d3Boolean(raw.trialStressIncluded, "maturity.trialStressIncluded"),
    asOf: d3String(raw.asOf, "maturity.asOf"),
  };
}

function normalizeD3Exposure(raw: Record<string, unknown>): D3NetExposure {
  const window = d3String(raw.window, "exposure.window");
  if (window !== "7d" && window !== "30d" && window !== "90d") d3Invalid("exposure.window");
  const asOf = d3String(raw.asOf, "exposure.asOf");
  const historyMethod = raw.historyMethod === undefined ? undefined : d3String(raw.historyMethod, "exposure.historyMethod");
  const valuation = treasuryValuation(raw, () => d3Invalid("exposure.valuationStatus"));
  if (valuation === "VALUATION_UNAVAILABLE") return { window, asOf, historyMethod, valuationReliable: false, series: [] };
  const legacy = valuation === "LEGACY";
  const series = d3Array(raw.series, "exposure.series").map((item, index) => {
      const row = d3Object(item, `exposure.series[${index}]`);
      const netExposureUsdt = d3Number(legacy ? row.netExposureUsdt : row.valuedNetExposureUsdt, `exposure.series[${index}].netExposureUsdt`);
      const normalized = {
        date: d3String(row.date, `exposure.series[${index}].date`),
        reserveUsdt: d3Number(row.reserveUsdt, `exposure.series[${index}].reserveUsdt`),
        liabilitiesUsdt: d3Number(legacy ? row.liabilitiesUsdt : row.valuedLiabilitiesUsdt, `exposure.series[${index}].liabilitiesUsdt`),
        netExposureUsdt,
        negative: legacy ? d3Boolean(row.negative, `exposure.series[${index}].negative`) : netExposureUsdt < 0,
        backcast: row.backcast === undefined ? undefined : d3Boolean(row.backcast, `exposure.series[${index}].backcast`),
      };
      if (normalized.reserveUsdt < 0 || normalized.liabilitiesUsdt < 0
          || !d3Near(normalized.reserveUsdt - normalized.liabilitiesUsdt, normalized.netExposureUsdt)
          || normalized.negative !== (normalized.netExposureUsdt < 0)) d3Invalid(`exposure.series[${index}].arithmetic`);
      return normalized;
    });
  d3AssertDateSeries(series, Number(window.slice(0, -1)), "exposure.series");
  return { window, asOf, historyMethod, valuationReliable: true, series };
}

function normalizeD3ForecastConfig(raw: Record<string, unknown>): D3ForecastConfig {
  const window = d3String(raw.forecastWindow, "config.forecastWindow");
  const mode = d3String(raw.stakingInterestMode, "config.stakingInterestMode");
  if (!( ["7d", "30d", "90d"] as string[]).includes(window)) d3Invalid("config.forecastWindow");
  if (!( ["LINEAR", "AT_MATURITY"] as string[]).includes(mode)) d3Invalid("config.stakingInterestMode");
  let pendingConfig: D3ForecastConfig["pendingConfig"];
  let pendingEffectiveAt: string | undefined;
  if (raw.pendingConfig !== undefined) {
    const pending = d3Object(raw.pendingConfig, "config.pendingConfig");
    const pendingWindow = d3String(pending.forecastWindow, "config.pendingConfig.forecastWindow");
    const pendingMode = d3String(pending.stakingInterestMode, "config.pendingConfig.stakingInterestMode");
    if (!( ["7d", "30d", "90d"] as string[]).includes(pendingWindow)) d3Invalid("config.pendingConfig.forecastWindow");
    if (!( ["LINEAR", "AT_MATURITY"] as string[]).includes(pendingMode)) d3Invalid("config.pendingConfig.stakingInterestMode");
    pendingConfig = {
      reserveCategories: d3BooleanRecord(pending.reserveCategories, "config.pendingConfig.reserveCategories", D3_RESERVE_KEYS),
      liabilityCategories: d3BooleanRecord(pending.liabilityCategories, "config.pendingConfig.liabilityCategories", D3_LIABILITY_KEYS),
      forecastWindow: pendingWindow as D3ForecastConfig["forecastWindow"],
      genesisIncluded: d3Boolean(pending.genesisIncluded, "config.pendingConfig.genesisIncluded"),
      includeFarLiabilities: d3Boolean(pending.includeFarLiabilities, "config.pendingConfig.includeFarLiabilities"),
      stakingInterestMode: pendingMode as D3ForecastConfig["stakingInterestMode"],
      trialStressEnabled: d3Boolean(pending.trialStressEnabled, "config.pendingConfig.trialStressEnabled"),
    };
    pendingEffectiveAt = d3String(raw.pendingEffectiveAt, "config.pendingEffectiveAt");
  }
  const version = d3Number(raw.version, "config.version");
  const effectiveVersion = d3Number(raw.effectiveVersion, "config.effectiveVersion");
  const pendingVersion = raw.pendingVersion === undefined ? undefined : d3Number(raw.pendingVersion, "config.pendingVersion");
  if (!Number.isInteger(version) || !Number.isInteger(effectiveVersion) || version < 0 || effectiveVersion < 0 || effectiveVersion > version
      || (pendingConfig && (pendingVersion === undefined || pendingVersion !== version))
      || (!pendingConfig && pendingVersion !== undefined)) d3Invalid("config.versionInvariant");
  return {
    reserveCategories: d3BooleanRecord(raw.reserveCategories, "config.reserveCategories", D3_RESERVE_KEYS),
    liabilityCategories: d3BooleanRecord(raw.liabilityCategories, "config.liabilityCategories", D3_LIABILITY_KEYS),
    forecastWindow: window as D3ForecastConfig["forecastWindow"],
    genesisIncluded: d3Boolean(raw.genesisIncluded, "config.genesisIncluded"),
    includeFarLiabilities: d3Boolean(raw.includeFarLiabilities, "config.includeFarLiabilities"),
    stakingInterestMode: mode as D3ForecastConfig["stakingInterestMode"],
    trialStressEnabled: d3Boolean(raw.trialStressEnabled, "config.trialStressEnabled"),
    version,
    effectiveVersion,
    effectiveRule: d3String(raw.effectiveRule, "config.effectiveRule"),
    pendingConfig,
    pendingEffectiveAt,
    pendingVersion,
  };
}

const D4_BILL_TYPES = new Set<D4BillType>(["swap", "topup", "withdraw", "earning", "commission", "refund", "bonus", "purchase"]);

function d4Invalid(field: string): never {
  throw new Error(formatAdminApiError("D4_RESPONSE_INVALID", `D4_RESPONSE_INVALID:${field}`));
}

function d4Object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) d4Invalid(field);
  return value as Record<string, unknown>;
}

function d4String(value: unknown, field: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) d4Invalid(field);
  return value;
}

function d4OptionalString(value: unknown, field: string): string {
  if (value === null || value === undefined) return "";
  return d4String(value, field, true);
}

function d4Number(value: unknown, field: string): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed)) d4Invalid(field);
  return parsed;
}

/** D4 can return BigDecimal as JSON numbers. Quote only the monetary keys before parsing (TX-20). */
function parseD4AmountJson(text: string) {
  return JSON.parse(text.replace(
    /("(?:sums|categorySums|openingBalances|closingBalances|reconciliation)"\s*:\s*\{(?:[^"{}]|"(?:\\.|[^"\\])*")*\})|("(?:amount|balanceAfter|expectedBalanceAfter|difference|currentUsdtBalance|currentNexBalance)"\s*:\s*)(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*[,}])|"(?:\\.|[^"\\])*"/g,
    (token, amountMap: string | undefined, key: string | undefined, amount: string | undefined) => {
      if (amountMap) return amountMap.replace(
        /("(?:[a-z_]+:)?[A-Z][A-Z0-9]{1,15}"\s*:\s*)(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*[,}])|"(?:\\.|[^"\\])*"/g,
        (entry, assetKey: string | undefined, value: string | undefined) => assetKey ? `${assetKey}"${value}"` : entry,
      );
      return key ? `${key}"${amount}"` : token;
    },
  ));
}

function d4Amount(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d{1,3})?$/.test(value)) d4Invalid(field);
  return value;
}

function d4Integer(value: unknown, field: string, min = 0): number {
  const parsed = d4Number(value, field);
  if (!Number.isInteger(parsed) || parsed < min) d4Invalid(field);
  return parsed;
}

function d4Boolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") d4Invalid(field);
  return value;
}

function d4AdvisorName(row: Record<string, unknown>, field: string) {
  const supportAdvisorIdentity = parseAdminIdentity(row.supportAdvisorIdentity);
  if (!Object.hasOwn(row, "supportAdvisorName")) return { supportAdvisorIdentity };
  return { supportAdvisorName: row.supportAdvisorName === null ? null : d4String(row.supportAdvisorName, `${field}.supportAdvisorName`), supportAdvisorIdentity };
}

function normalizeBill(value: unknown, includeAdvisor = false): D4Bill {
  const row = d4Object(value, "bill");
  const billType = d4String(row.billType, "bill.billType") as D4BillType;
  if (!D4_BILL_TYPES.has(billType)) d4Invalid("bill.billType");
  const asset = d4String(row.asset, "bill.asset").toUpperCase();
  if (!/^[A-Z][A-Z0-9]{1,15}$/.test(asset)) d4Invalid("bill.asset");
  const direction = d4String(row.direction, "bill.direction").toUpperCase();
  if (!["IN", "OUT", "CREDIT", "DEBIT"].includes(direction)) d4Invalid("bill.direction");
  const bizType = d4String(row.bizType, "bill.bizType");
  if (billType === "purchase" && (bizType.trim().toUpperCase() !== "ORDER_PURCHASE" || !["OUT", "DEBIT"].includes(direction))) {
    d4Invalid("bill.purchase");
  }
  const amount = d4Amount(row.amount, "bill.amount");
  if (amount.startsWith("-") && /[1-9]/.test(amount.split(/[eE]/)[0])) d4Invalid("bill.amount");
  return {
    id: d4Integer(row.id, "bill.id", 1),
    userId: d4Integer(row.userId, "bill.userId", 0),
    userNo: d4String(row.userNo, "bill.userNo"),
    nickname: d4OptionalString(row.nickname, "bill.nickname"),
    bizNo: d4String(row.bizNo, "bill.bizNo"),
    bizType,
    billType,
    subtype: d4String(row.subtype, "bill.subtype"),
    asset,
    direction,
    amount,
    balanceAfter: d4Amount(row.balanceAfter, "bill.balanceAfter"),
    status: d4String(row.status, "bill.status"),
    remark: d4OptionalString(row.remark, "bill.remark"),
    createdAt: d4String(row.createdAt, "bill.createdAt"),
    updatedAt: d4String(row.updatedAt, "bill.updatedAt"),
    ...(includeAdvisor ? d4AdvisorName(row, "bill") : {}),
  };
}

function normalizeD4Page(value: unknown): D4BillPage {
  const raw = d4Object(value, "page");
  if (!Array.isArray(raw.records)) d4Invalid("page.records");
  const hasAdvisor = Object.hasOwn(raw, "advisorColumn");
  if (hasAdvisor && raw.advisorColumn !== true) d4Invalid("page.advisorColumn");
  const records = raw.records.map(row => normalizeBill(row, true));
  if (records.some(row => Object.hasOwn(row, "supportAdvisorName") !== hasAdvisor)) d4Invalid("bill.supportAdvisorName");
  return {
    ...(hasAdvisor ? { advisorColumn: true as const } : {}),
    total: d4Integer(raw.total, "page.total"),
    pageNum: d4Integer(raw.pageNum, "page.pageNum", 1),
    pageSize: d4Integer(raw.pageSize, "page.pageSize", 1),
    records,
  };
}

/** FEAT-WD01 参数默认值，仅供“恢复默认”形成一次真实后端写入。 */
/** 值域(规格 §2):小额线 0–500(0=关闭快车道);到账时效 1–168 小时(即 1 小时–7 天)。 */
export const D5_SMALL_AMOUNT_THRESHOLD_MAX = 500;
export const D5_MIN_USDT_MAX = 999999999999;

export function isD5MinimumUsdt(value: number) {
  return Number.isInteger(value) && value >= 0 && value <= D5_MIN_USDT_MAX;
}
export const D5_PAYOUT_SLA_HOURS_MIN = 1;
export const D5_PAYOUT_SLA_HOURS_MAX = 168;
export const D5_ADDRESS_CHANGE_COOLDOWN_DAYS_MAX = 365;
export const D5_ADDRESS_EFFECTIVE_DELAY_HOURS_MAX = D5_ADDRESS_CHANGE_COOLDOWN_DAYS_MAX * 24;
/** FEAT-WD02 三网络确认费默认值，仅用于恢复默认按钮；读取缺失时必须失败关闭。 */
export const D5_NETWORK_CONFIRM_FEE_DEFAULT = { trc20: 1, bep20: 1, erc20: 1 } as const;
/** FEAT-WD02 网络确认费值域上限(USD)。uniapp isNetworkFeeConfigUsable pin 同数字系(26→false / 30→invalid 两侧固定靶)。 */
export const D5_NETWORK_CONFIRM_FEE_MAX = 25;

/** @internal 导出仅供契约测试做**行为**验证 —— 源码 regex 断言抓不到「判据写了但没被消费」。 */
export function normalizeD5Params(value: unknown): D5Params {
  return parseD5Params(value);
}

type D5ReceiptSnapshot = Omit<D5Params, "minUsdt"> & { minUsdt: number | undefined };

function parseD5Params(value: unknown): D5Params;
function parseD5Params(value: unknown, permitLegacyMinimum: boolean): D5ReceiptSnapshot;
function parseD5Params(value: unknown, permitLegacyMinimum = false): D5ReceiptSnapshot {
  const raw = d5Object(value, "root");
  const source = d5Object(raw.sourceByField, "sourceByField");
  const legacyMinimum = permitLegacyMinimum && raw.minUsdt === undefined && source.minUsdt === undefined;
  // FEAT-WD02:networkFeeRatio/Min/Max 与 penaltyFeeRate 已随旧费模型删除,不再要求其
  // sourceByField 条目(旧后端多发的条目被无害忽略);networkConfirmFeeUsd 的来源条目
  // 现已由真实后端整组下发，缺失时禁止继续编辑。
  const sourceKeys = [
    "dailyLimitCount", "balanceMaxRatio", ...(legacyMinimum ? [] : ["minUsdt"]),
    "networkConfirmFeeUsd", "networkEnabled", "nexFeeOffsetRate", "smallAmountThresholdUsd", "payoutSlaHours",
    "cooldownDays", "complianceHoldEnabled",
  ];
  const sourceByField: D5Params["sourceByField"] = {};
  sourceKeys.forEach((key) => {
    const item = d5String(source[key], `sourceByField.${key}`);
    if (item !== "d5" && item !== "phase-h1") {
      throw new Error(formatAdminApiError("D5_RESPONSE_INVALID", `D5_RESPONSE_INVALID:sourceByField.${key}`));
    }
    sourceByField[key] = item;
  });
  const addressProtection: Pick<D5Params, "addressEffectiveDelayHours" | "addressChangeCooldownDays"> = {};
  const addressFields = ["addressEffectiveDelayHours", "addressChangeCooldownDays"] as const;
  if (addressFields.some((key) => raw[key] !== undefined || source[key] !== undefined)) {
    for (const key of addressFields) {
      const value = d5Integer(raw[key], key, 1);
      const max = key === "addressEffectiveDelayHours"
        ? D5_ADDRESS_EFFECTIVE_DELAY_HOURS_MAX : D5_ADDRESS_CHANGE_COOLDOWN_DAYS_MAX;
      if (value > max || source[key] !== "d5") {
        throw new Error(formatAdminApiError("D5_RESPONSE_INVALID", `D5_RESPONSE_INVALID:${key}`));
      }
      addressProtection[key] = value;
      sourceByField[key] = "d5";
    }
  }
  let complianceReviewThresholdUsdt: number | null = null;
  if (raw.complianceReviewThresholdUsdt !== undefined || source.complianceReviewThresholdUsdt !== undefined) {
    complianceReviewThresholdUsdt = d5Number(raw.complianceReviewThresholdUsdt, "complianceReviewThresholdUsdt");
    if (complianceReviewThresholdUsdt <= 0 || source.complianceReviewThresholdUsdt !== "compliance-rule") {
      throw new Error(formatAdminApiError("D5_RESPONSE_INVALID", "D5_RESPONSE_INVALID:complianceReviewThresholdUsdt"));
    }
    sourceByField.complianceReviewThresholdUsdt = "compliance-rule";
  }
  let networkStatus: D5Params["networkStatus"];
  let effectiveNetworks: D5Params["effectiveNetworks"];
  let networkStatusReliable: D5Params["networkStatusReliable"];
  if (raw.networkStatus !== undefined || raw.effectiveNetworks !== undefined || raw.networkStatusReliable !== undefined) {
    if (!Array.isArray(raw.networkStatus) || raw.networkStatus.length !== 3)
      throw new Error("提现网络实际状态加载不完整，请刷新后再试");
    networkStatusReliable = d5Boolean(raw.networkStatusReliable, "networkStatusReliable");
    const networks = ["USDT-TRC20", "USDT-BEP20", "USDT-ERC20"];
    networkStatus = raw.networkStatus.map((item, index, all) => {
      const row = d5Object(item, "networkStatus");
      const network = d5String(row.network, "networkStatus.network");
      const configured = d5Boolean(row.configured, "networkStatus.configured");
      const enabled = row.enabled === null ? null : d5Boolean(row.enabled, "networkStatus.enabled");
      const state = d5String(row.state, "networkStatus.state");
      if (!networks.includes(network) || all.findIndex(value => (value as Record<string, unknown>).network === network) !== index
          || (row.disabledReason !== null && (typeof row.disabledReason !== "string" || !row.disabledReason))
          || !["AVAILABLE", "UNAVAILABLE", "UNKNOWN"].includes(state)
          || (state === "AVAILABLE" ? enabled !== true || !configured || row.disabledReason !== null
            : state === "UNAVAILABLE" ? enabled !== false || row.disabledReason === null
              : enabled !== null || row.disabledReason === null))
        throw new Error("提现网络实际状态加载不完整，请刷新后再试");
      return { network, configured, enabled, disabledReason: row.disabledReason as string | null, state: state as "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN" };
    });
    if (networkStatusReliable !== networkStatus.every(row => row.state !== "UNKNOWN"))
      throw new Error("提现网络实际状态加载不完整，请刷新后再试");
    if (!networkStatusReliable) {
      if (raw.effectiveNetworks !== null) throw new Error("提现网络实际状态加载不完整，请刷新后再试");
      effectiveNetworks = null;
    } else {
      if (!Array.isArray(raw.effectiveNetworks)) throw new Error("提现网络实际状态加载不完整，请刷新后再试");
      effectiveNetworks = raw.effectiveNetworks as string[];
      const expected = networkStatus.filter(row => row.state === "AVAILABLE").map(row => row.network);
      if (effectiveNetworks.length !== expected.length || effectiveNetworks.some((value, index, all) => typeof value !== "string" || !expected.includes(value) || all.indexOf(value) !== index))
        throw new Error("提现网络实际状态加载不完整，请刷新后再试");
    }
  }
  const result: D5ReceiptSnapshot = {
    networkStatus, effectiveNetworks, networkStatusReliable,
    ...addressProtection,
    version: d5Integer(raw.version, "version", 0),
    dailyLimitCount: d5Integer(raw.dailyLimitCount, "dailyLimitCount", 1),
    maxBalanceRatio: d5Number(raw.balanceMaxRatio, "balanceMaxRatio"),
    minUsdt: legacyMinimum ? undefined : d5Number(raw.minUsdt, "minUsdt"),
    networkConfirmFeeUsd: (() => {
          const group = d5Object(raw.networkConfirmFeeUsd, "networkConfirmFeeUsd");
          return {
            trc20: d5Number(group.trc20, "networkConfirmFeeUsd.trc20"),
            bep20: d5Number(group.bep20, "networkConfirmFeeUsd.bep20"),
            erc20: d5Number(group.erc20, "networkConfirmFeeUsd.erc20"),
          };
        })(),
    networkEnabled: (() => {
      const group = d5Object(raw.networkEnabled, "networkEnabled");
      return {
        trc20: d5Boolean(group.trc20, "networkEnabled.trc20"),
        bep20: d5Boolean(group.bep20, "networkEnabled.bep20"),
        erc20: d5Boolean(group.erc20, "networkEnabled.erc20"),
      };
    })(),
    nexFeeOffsetRate: d5Number(raw.nexFeeOffsetRate, "nexFeeOffsetRate"),
    // These are real D5 server fields. Missing/null freezes the page instead of showing
    // a plausible local value that an operator could mistake for persisted truth.
    smallAmountThresholdUsd: d5Number(raw.smallAmountThresholdUsd, "smallAmountThresholdUsd"),
    payoutSlaHours: d5Integer(raw.payoutSlaHours, "payoutSlaHours", 1),
    cooldownDays: d5Integer(raw.cooldownDays, "cooldownDays", 0),
    complianceHoldEnabled: d5Boolean(raw.complianceHoldEnabled, "complianceHoldEnabled"),
    complianceReviewThresholdUsdt,
    currentPhase: d5String(raw.currentPhase, "currentPhase"),
    currentMonth: d5Integer(raw.currentMonth, "currentMonth", 1),
    coverageRatio: d5Number(raw.coverageRatio, "coverageRatio"),
    redlinePct: d5Number(raw.redlinePct, "redlinePct"),
    coverageReliable: d5Boolean(raw.coverageReliable, "coverageReliable"),
    sourceByField,
    updatedFields: raw.updatedFields === undefined ? undefined : (() => {
      if (!Array.isArray(raw.updatedFields) || raw.updatedFields.some((item) => typeof item !== "string")) {
        throw new Error(formatAdminApiError("D5_RESPONSE_INVALID", "D5_RESPONSE_INVALID:updatedFields"));
      }
      return raw.updatedFields as string[];
    })(),
  };
  const confirmFees = result.networkConfirmFeeUsd;
  if (result.dailyLimitCount > 10
      || result.minUsdt !== undefined && !isD5MinimumUsdt(result.minUsdt)
      || result.maxBalanceRatio < 0.5 || result.maxBalanceRatio > 1
      // FEAT-WD02:三网络确认费值域 [0, 25](与 uniapp isNetworkFeeConfigUsable 同数字系)。
      || [confirmFees.trc20, confirmFees.bep20, confirmFees.erc20]
        .some((fee) => fee < 0 || fee > D5_NETWORK_CONFIRM_FEE_MAX || Math.abs(fee * 2 - Math.round(fee * 2)) > 1e-9)
      || result.nexFeeOffsetRate <= 0
      // classification-ok:小额门槛是**业务金额**上限(美元),数值恰好落在 4xx/5xx 区间而已,
      //   与 HTTP 状态码、与「命令号要不要丢」都无关。归类门按数值区间收网,故在此显式豁免。
      || result.smallAmountThresholdUsd < 0 || result.smallAmountThresholdUsd > D5_SMALL_AMOUNT_THRESHOLD_MAX
      || result.payoutSlaHours < D5_PAYOUT_SLA_HOURS_MIN || result.payoutSlaHours > D5_PAYOUT_SLA_HOURS_MAX) {
    throw new Error(formatAdminApiError("D5_RESPONSE_INVALID", "D5_RESPONSE_INVALID:business-range"));
  }
  return result;
}

export async function fetchD1TopupOverview(signal?: AbortSignal) {
  return requireD1Overview(await apiRequest<Record<string, unknown>>("finance", "/topup/overview", { signal }));
}

export async function retryD1PendingTopupCommand(commandKey: string, missingCommandKey?: string) {
  const pending = pendingMutations.list().find((value) => value.commandKey === commandKey);
  if (
    !pending
    || pending.base !== "finance"
    || !pending.path.startsWith("/topup/")
    || pending.method === "GET"
  ) {
    throw new Error("待重试的请求不存在或已过期，请刷新页面");
  }
  return requireD1Overview(await apiRequest<Record<string, unknown>>(
    pending.base,
    pending.path,
    {
      method: pending.method,
      body: pending.body || undefined,
      idempotencyPrefix: "d1-retry",
      missingCommandKey,
      idempotencyKey: pending.commandKey,
    },
  ));
}

/** userId 按用户号精确筛（后端 user_id =）；keyword 只模糊匹配单号、凭证和币种，不能用来找人。按发起时间倒序。 */
export async function fetchD1TopupFlows(
  params: { status?: string; userId?: string | number; customer?: string; keyword?: string; pageNum?: number; pageSize?: number } & AdvisorOrderFilters,
  signal?: AbortSignal,
) {
  return requireD1FlowsPage(await apiRequest<PageResult<D1DepositFlow>>("finance", `/topup/flows${buildQuery(params)}`, { signal }));
}

/** localReadAuth 只给人工入账的结果核对用：登录失效时就地退出、保留待确认记录。普通列表和计数走统一退出（ST-47）。 */
export async function fetchD1BankOrders(
  params: { paymentRail?: string; status?: string; settlementStatus?: string; keyword?: string; pageNum?: number; pageSize?: number } & AdvisorOrderFilters & CustomerListQuery,
  bankManualAuthEpoch = adminAuthLifecycleEpoch(),
  localReadAuth = false,
  signal?: AbortSignal,
) {
  const page = requireD1BankOrdersPage(await apiRequest<unknown>("finance", `/vietqr/orders${buildQuery(params)}`, { bankManualAuthEpoch, localBankReadAuth: localReadAuth, signal }));
  assertD1BankManualAuthEpoch(bankManualAuthEpoch);
  return page;
}

export type D1CregisDepositRow = D1UserIdentity & CregisHoldFields & {
  network?: FundsNetwork; chain_id?: string; chainId?: string; id: string; cid: string; userId: string; txid: string; logIndex: number; address: string;
  grossAmount: string; feeAmount: string; netAmount: string;
  confirmations: number; status: string; depositNo?: string | null;
  createdAt: string; creditedAt?: string | null;
};
export type D1CregisDepositPage = { available: boolean; items: D1CregisDepositRow[]; hasMore: boolean; nextBeforeId: string };

function parseDepositPage(value: unknown): D1CregisDepositPage {
  const invalid = () => { throw new Error("入金记录加载不完整，请刷新后再试"); };
  if (!value || typeof value !== "object") return invalid();
  const page = value as Record<string, unknown>;
  if (typeof page.available !== "boolean" || !Array.isArray(page.items) || typeof page.hasMore !== "boolean"
      || typeof page.nextBeforeId !== "string" || !/^(0|[1-9]\d*)$/.test(page.nextBeforeId)
      || page.items.some((item) => !item || typeof item !== "object"
        || typeof item.id !== "string" || !/^[1-9]\d*$/.test(item.id)
        || (item.network !== undefined && !["BEP20", "ERC20", "TRC20"].includes(item.network))
        || typeof item.cid !== "string" || !/^[1-9]\d*$/.test(item.cid)
        || typeof item.userId !== "string" || !/^[1-9]\d*$/.test(item.userId)
        || typeof item.txid !== "string"
        || typeof item.status !== "string" || typeof item.address !== "string"
        || !Number.isSafeInteger(item.logIndex) || !Number.isSafeInteger(item.confirmations)
        || ![item.grossAmount, item.feeAmount, item.netAmount].every(isDepositAmount)
        || typeof item.createdAt !== "string")) {
    return invalid();
  }
  const depositPage = value as D1CregisDepositPage;
  return {
    ...depositPage,
    items: depositPage.items.map((row) => ({ ...row, ...parseD1UserIdentity(row, row.userId, invalid), ...readCregisHoldFields(row) })),
  };
}

export const isDepositAmount = (amount: unknown): amount is string =>
  typeof amount === "string" && /^\d+(?:\.\d{1,8})?$/.test(amount);

export async function fetchD1CregisDeposits(
  { beforeId = "0", limit = 20, ...filters }: { beforeId?: string; limit?: number } & AdvisorOrderFilters & CustomerListQuery = {},
  authEpoch?: number,
  signal?: AbortSignal,
): Promise<D1CregisDepositPage> {
  return parseDepositPage(await financeAdminRequest<unknown>(`/cregis/deposits${buildQuery({ beforeId, limit, ...filters })}`,
    { bankManualAuthEpoch: authEpoch, signal }));
}

/** Coverage percentages for the selected order. Only the legacy fallback issues a GET. */
export async function readD1BankManualCreditCoverage(order: D1BankOrder, signal?: AbortSignal): Promise<D1BankManualCreditCoverage> {
  signal?.throwIfAborted();
  const empty = { currentPct: null, projectedPct: null };
  if (!canReadD1BankManualCreditCoverage()) return { status: "forbidden", ...empty };
  if (!order.manualCreditAllowed) return { status: "unavailable", ...empty };
  if (order.manualCreditCoverage) return { status: "order", ...order.manualCreditCoverage };

  try {
    const raw = await apiRequest<unknown>("treasury", "/coverage", { signal, bankManualAuthEpoch: adminAuthLifecycleEpoch() });
    signal?.throwIfAborted();
    if (!canReadD1BankManualCreditCoverage()) return { status: "forbidden", ...empty };
    const coverage = d1Object(raw, "coverage");
    const currentPct = coverage.valuationReliable === true
      && (coverage.valuationStatus === undefined || coverage.valuationStatus === "AVAILABLE")
      ? parseD1CoveragePct(coverage.valuedCoverageRatio) : null;
    return currentPct === null
      ? { status: "unavailable", ...empty }
      : { status: "current-only", currentPct, projectedPct: null };
  } catch (error) {
    signal?.throwIfAborted();
    if (!canReadD1BankManualCreditCoverage() || error instanceof AdminAuthEpochChangedError
        || error instanceof DRequestError && (error.status === 403 || error.code === 403)) {
      return { status: "forbidden", ...empty };
    }
    return { status: "error", ...empty };
  }
}

export function listD1PendingBankOrderCommands(): D1PendingTopupCommand[] {
  return pendingMutations.list()
    .filter(value => value.base === "finance" && /^\/vietqr\/orders\/VQR-[A-Za-z0-9]+\/manual-credit$/.test(value.path))
    .sort((left, right) => left.createdAt - right.createdAt);
}

export async function manualCreditD1BankOrder(intentNo: string, input: D1BankManualCreditInput) {
  if (!/^VQR-[A-Za-z0-9]+$/.test(intentNo)) throw new Error("付款单号无效");
  return submitD1BankManualCredit(`/vietqr/orders/${encodeURIComponent(intentNo)}/manual-credit`, JSON.stringify(input));
}

async function submitD1BankManualCredit(path: string, body: string, commandKey?: string, missingCommandKey?: string) {
  const authEpoch = adminAuthLifecycleEpoch();
  // An already-open confirmation dialog can change its body after an unknown
  // result. Resolve this order's capsule before the generic body fingerprint.
  const unresolved = pendingMutations.list().find(value => value.base === "finance"
    && value.method === "POST" && value.path === path);
  if (unresolved) {
    if (body !== unresolved.body || (commandKey && commandKey !== unresolved.commandKey)) {
      throw new DOutcomeUnknownError(unresolved.commandKey);
    }
    body = unresolved.body;
    commandKey = unresolved.commandKey;
  }
  const fingerprint = `POST|finance|${path}|${body}`;
  const result = await apiRequest<unknown>("finance", path, {
    method: "POST", body, idempotencyPrefix: "d1-bank-manual-credit", idempotencyKey: commandKey, missingCommandKey,
    retainOnSuccess: true, bankManualAuthEpoch: authEpoch,
  });
  assertD1BankManualAuthEpoch(authEpoch);
  const retainedKey = pendingMutations.get(fingerprint) ?? commandKey;
  try {
    const intentNo = path.split("/")[3];
    const latest = await fetchD1BankOrders({ keyword: intentNo, pageNum: 1, pageSize: 20 }, authEpoch, true);
    assertD1BankManualAuthEpoch(authEpoch);
    const order = latest.records.find(value => value.intentNo === intentNo);
    if (!order || order.status !== "CREDITED" || order.creditedUsdt <= 0) throw new Error("人工入账结果未知");
    pendingMutations.forget(fingerprint);
    return result;
  } catch {
    assertD1BankManualAuthEpoch(authEpoch);
    if (retainedKey) throw new DOutcomeUnknownError(retainedKey);
    throw new Error("人工入账已提交，结果未知；请先核对订单和账本，不要重新提交");
  }
}

export async function retryD1PendingBankOrderCommand(commandKey: string, missingCommandKey?: string) {
  const pending = pendingMutations.list().find(value => value.commandKey === commandKey);
  if (!pending || pending.base !== "finance" || pending.method !== "POST"
      || !/^\/vietqr\/orders\/VQR-[A-Za-z0-9]+\/manual-credit$/.test(pending.path)) {
    throw new Error("待重试的银行入账请求不存在或已过期，请先读取真实订单状态");
  }
  return submitD1BankManualCredit(pending.path, pending.body, pending.commandKey, missingCommandKey);
}

export async function loadD1VietQrOverview(
  view: D1VietQrView,
  pageNum = 1,
  pageSize = 20,
  bankManualAuthEpoch?: number,
  signal?: AbortSignal,
) {
  return normalizeD1VietQrOverview(await apiRequest<Record<string, unknown>>(
    "finance", `/vietqr/overview${buildQuery({ view, pageNum, pageSize })}`, { bankManualAuthEpoch, signal },
  ));
}

export async function updateD1VietQrConfig(
  config: Omit<D1VietQrConfig, "id">,
  reason: string,
  operator: string,
) {
  return apiRequest<Record<string, unknown>>("finance", "/vietqr/config", {
    method: "PATCH",
    body: JSON.stringify({ ...config, expectedVersion: config.version, reason, operator }),
    idempotencyPrefix: "d1-vietqr-config",
  });
}

export async function updateD1TopupChannelEnabled(channelCode: string, enabled: boolean, expectedValue: boolean, reason: string, operator: string) {
  return requireD1Overview(await apiRequest<Record<string, unknown>>("finance", `/topup/channels/${encodeURIComponent(channelCode)}/enabled`, {
    method: "PATCH",
    body: JSON.stringify({ enabled, expectedValue: String(expectedValue), reason, operator }),
    idempotencyPrefix: "d1-channel-enabled",
  }));
}

export async function updateD1TopupChannelFee(channelCode: string, numericValue: number, unit: D1Channel["feeUnit"], expectedValue: number, reason: string, operator: string) {
  return requireD1Overview(await apiRequest<Record<string, unknown>>("finance", `/topup/channels/${encodeURIComponent(channelCode)}/fee`, {
    method: "PATCH",
    body: JSON.stringify({ numericValue, unit, expectedValue: String(expectedValue), reason, operator }),
    idempotencyPrefix: "d1-channel-fee",
  }));
}

export async function writeoffD1Reconciliation(channelCode: string, method: "CONFIRM_EXCEPTION", expectedValue: string, evidenceRef: string, reason: string, operator: string) {
  return requireD1Overview(await apiRequest<Record<string, unknown>>("finance", `/topup/reconciliation/${encodeURIComponent(channelCode)}/writeoff`, {
    method: "POST",
    body: JSON.stringify({ method, expectedValue, evidenceRef, reason, operator }),
    idempotencyPrefix: "d1-reconcile",
  }));
}

export async function fetchD2Withdrawals(
  params: {
    status?: string; keyword?: string; minAmount?: string; maxAmount?: string; minRiskScore?: string;
    ipSegment?: string; sortBy?: string; sortDirection?: string; pageNum?: number; pageSize?: number; lateConflictNeedsReview?: true;
  } & AdvisorOrderFilters & CustomerListQuery,
  signal?: AbortSignal,
) {
  const { lateConflictNeedsReview, ...filters } = params;
  const page = normalizeD2Page(await apiRequest<unknown>("finance", `/withdrawals${buildQuery({
    ...filters, lateConflictNeedsReview: lateConflictNeedsReview ? "true" : undefined,
  })}`, { signal }));
  if (lateConflictNeedsReview && page.records.some(row => row.lateConflict?.needsReview !== true)) {
    d2Invalid("withdrawals.lateConflictNeedsReview");
  }
  return page;
}

function withdrawalAddressNetwork(value: unknown): WithdrawalAddressNetwork {
  if (typeof value !== "string" || !/^(?:USDT-)?(?:BEP20|ERC20|TRC20)$/.test(value)) d2Invalid("addressUsers.network");
  return value as WithdrawalAddressNetwork;
}

function withdrawalAddressTime(value: unknown): string {
  if (typeof value !== "string" || !Number.isFinite(parseBusinessTime(value))) d2Invalid("addressUsers.time");
  return value;
}

function parseWithdrawalAddressUser(value: unknown): WithdrawalAddressUser {
  const row = d2Object(value, "addressUsers.record");
  const userId = typeof row.userId === "number" && Number.isSafeInteger(row.userId) ? String(row.userId) : row.userId;
  if (typeof userId !== "string" || !/^[1-9]\d{0,18}$/.test(userId)) d2Invalid("addressUsers.userId");
  const nullableText = (field: string) => {
    const text = row[field];
    if (text !== null && typeof text !== "string") d2Invalid(`addressUsers.${field}`);
    return text;
  };
  if (!Array.isArray(row.relations) || !row.relations.length) d2Invalid("addressUsers.relations");
  const relations = row.relations.map((value): WithdrawalAddressRelation => {
    const { type, network, at, effectiveAt } = d2Object(value, "addressUsers.relation");
    if (type !== "CURRENT" && type !== "PREVIOUS" && type !== "WITHDRAWN") d2Invalid("addressUsers.relation.type");
    return {
      type,
      network: withdrawalAddressNetwork(network),
      at: withdrawalAddressTime(at),
      ...(effectiveAt === undefined ? {} : { effectiveAt: effectiveAt === null ? null : withdrawalAddressTime(effectiveAt) }),
    };
  });
  const withdrawalCount = d2Integer(row.withdrawalCount, "addressUsers.withdrawalCount");
  const paidWithdrawalCount = d2Integer(row.paidWithdrawalCount, "addressUsers.paidWithdrawalCount");
  const lastWithdrawalAt = row.lastWithdrawalAt === null ? null : withdrawalAddressTime(row.lastWithdrawalAt);
  const withdrawn = relations.some(({ type }) => type === "WITHDRAWN");
  if (paidWithdrawalCount > withdrawalCount || withdrawn !== (withdrawalCount > 0)
    || withdrawn !== (lastWithdrawalAt !== null)) d2Invalid("addressUsers.withdrawalFacts");
  return {
    userId,
    userNo: nullableText("userNo"),
    nickname: nullableText("nickname"),
    ...parseCustomerPhoneFields(row),
    avatarRef: nullableText("avatarRef"),
    supportAdvisorName: nullableText("supportAdvisorName"),
    supportAdvisorAccount: nullableText("supportAdvisorAccount"),
    supportAdvisorIdentity: adminIdentityFromOptionalParts(row.supportAdvisorName, row.supportAdvisorAccount, row.supportAdvisorAlias),
    relations,
    withdrawalCount,
    paidWithdrawalCount,
    lastWithdrawalAt,
  };
}

function parseWithdrawalAddressUsers(value: unknown, requestedAddress: string): WithdrawalAddressUsersPage {
  const row = d2Object(value, "addressUsers");
  const address = d2String(row.address, "addressUsers.address");
  const echo = validateWithdrawalAddress(address);
  if (!echo.ok || echo.address !== requestedAddress) d2Invalid("addressUsers.address");
  if (!Array.isArray(row.networks) || !Array.isArray(row.records)) d2Invalid("addressUsers.collections");
  const networks = row.networks.map(withdrawalAddressNetwork);
  const counts = d2Object(row.counts, "addressUsers.counts");
  const current = d2Integer(counts.current, "addressUsers.counts.current");
  const previous = d2Integer(counts.previous, "addressUsers.counts.previous");
  const withdrawn = d2Integer(counts.withdrawn, "addressUsers.counts.withdrawn");
  const userCount = d2Integer(row.userCount, "addressUsers.userCount");
  const total = d2Integer(row.total, "addressUsers.total");
  const pageNum = d2Integer(row.pageNum, "addressUsers.pageNum", 1);
  const pageSize = d2Integer(row.pageSize, "addressUsers.pageSize", 1);
  const records = row.records.map(parseWithdrawalAddressUser);
  if (total !== userCount || records.length > Math.min(pageSize, total)
    || new Set(records.map(({ userId }) => userId)).size !== records.length
    || Math.max(current, previous, withdrawn) > userCount || current + previous + withdrawn < userCount) {
    d2Invalid("addressUsers.counts");
  }
  return { address: echo.address, networks, userCount, counts: { current, previous, withdrawn }, records, total, pageNum, pageSize };
}

export async function fetchD2WithdrawalAddressUsers(
  { address, pageNum, pageSize }: { address: string; pageNum: number; pageSize: number },
  signal?: AbortSignal,
): Promise<WithdrawalAddressUsersPage> {
  const epoch = adminAuthLifecycleEpoch();
  const page = await financeAdminRequest<unknown>(`/withdrawals/address-users${buildQuery({
    address, pageNum, pageSize,
  })}`, { signal });
  if (epoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
  return parseWithdrawalAddressUsers(page, address);
}

export async function fetchD2WithdrawalDetail(withdrawalNo: string, signal?: AbortSignal) {
  return normalizeWithdrawal(await apiRequest<unknown>("finance", `/withdrawals/${encodeURIComponent(withdrawalNo)}`, { signal }));
}

export interface D2CregisPayout {
  withdrawalNo: string; source: string | null; providerCid: string | null; state: string; canRecover: boolean;
  lateReceiptConflict: { eventNo: string; providerStatus: number; txid: string | null; receivedAt: string } | null;
}

function d2CregisCid(value: unknown): string {
  if (typeof value !== "string" || !/^[1-9]\d{0,18}$/.test(value)
      || (value.length === 19 && value > "9223372036854775807")) d2Invalid("cregisCid");
  return value;
}

function d2CregisProviderStatus(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 7) d2Invalid(field);
  return value;
}

export async function fetchD2CregisPayout(withdrawalNo: string, signal?: AbortSignal): Promise<D2CregisPayout> {
  const row = d2Object(await apiRequest<unknown>("finance", `/withdrawals/${encodeURIComponent(withdrawalNo)}/cregis`, { signal }), "cregisPayout");
  if (row.withdrawalNo !== withdrawalNo || typeof row.canRecover !== "boolean"
      || !(row.source === null || typeof row.source === "string")) d2Invalid("cregisIdentity");
  if (row.source !== null && !["provider", "mock", "dev-simulator", "hdpay"].includes(String(row.source))) d2Invalid("cregisSource");
  if (row.canRecover && (row.source !== "provider" || (row.state !== "TX_ORPHANED" && row.state !== "DEAD"))) d2Invalid("cregisCapability");
  const providerCid = row.providerCid === null ? null : d2CregisCid(row.providerCid);
  let lateReceiptConflict: D2CregisPayout["lateReceiptConflict"] = null;
  if (row.lateReceiptConflict != null) {
    const conflict = d2Object(row.lateReceiptConflict, "lateReceiptConflict");
    const receivedAt = d2String(conflict.receivedAt, "lateReceiptConflict.receivedAt");
    if (row.state !== "REFUNDED" || row.source !== "provider" || !providerCid
        || !Number.isFinite(parseBusinessTime(receivedAt))) d2Invalid("lateReceiptConflict");
    lateReceiptConflict = {
      eventNo: d2String(conflict.eventNo, "lateReceiptConflict.eventNo"),
      providerStatus: d2CregisProviderStatus(conflict.providerStatus, "lateReceiptConflict.providerStatus"),
      txid: conflict.txid == null ? null : d2String(conflict.txid, "lateReceiptConflict.txid"),
      receivedAt,
    };
  }
  return { withdrawalNo, source: row.source === null ? null : d2String(row.source, "cregisSource"),
    providerCid, state: d2String(row.state, "cregisState"), canRecover: row.canRecover, lateReceiptConflict };
}

export async function recoverD2CregisPayout(withdrawalNo: string, providerCid: string, reason: string, idempotencyKey: string) {
  try {
    d2CregisCid(providerCid);
    if (reason.trim().length < 10 || reason.trim().length > 200) d2Invalid("cregisRecoveryReason");
  } catch {
    throw new Error(formatAdminApiError("CREGIS_PAYOUT_RECOVERY_REQUEST_INVALID", "CREGIS_PAYOUT_RECOVERY_REQUEST_INVALID"));
  }
  const response = await apiRequest<unknown>("finance", `/withdrawals/${encodeURIComponent(withdrawalNo)}/cregis/recover`, {
    method: "POST", body: JSON.stringify({ providerCid, reason: reason.trim() }), idempotencyKey,
  });
  try {
    const row = d2Object(response, "cregisRecovery");
    const state = d2String(row.state, "cregisState");
    if (row.withdrawalNo !== withdrawalNo || d2CregisCid(row.providerCid) !== providerCid
        || !["SENT", "CONFIRMED", "FAILED", "TX_ORPHANED", "REFUNDED"].includes(state)) d2Invalid("cregisRecoveryIdentity");
    const observedProviderStatus = state === "REFUNDED"
      ? d2CregisProviderStatus(row.observedProviderStatus, "cregisRecovery.observedProviderStatus") : null;
    return { withdrawalNo, providerCid, state, observedProviderStatus };
  } catch {
    throw new DOutcomeUnknownError(idempotencyKey);
  }
}

export interface D2BankPayout {
  withdrawalNo: string; state: string; version: number; providerOrderId: string | null; providerStatus: number | null; lastError: string | null;
  bankCode: string; bankName: string | null; accountRouted: boolean; maskedAccount: string; amountVnd: number; rateVnd: number; feeUsdt: number; netUsdt: number;
  beneficiaryEligibility: BankBeneficiaryEligibility | null;
  settlementEvidence: BankSettlementEvidence | null;
  canRequery: boolean;
  latePayoutConflict: { evidenceRef: string; checkedAt: string; providerOrderId: string; amountVnd: number; reportedStatus: "CONFIRMED" } | null;
}
export async function fetchD2BankPayout(withdrawalNo: string, signal?: AbortSignal): Promise<D2BankPayout> {
  const row = d2Object(await apiRequest<unknown>("finance", `/withdrawals/${encodeURIComponent(withdrawalNo)}/bank`, { signal }), "bankPayout");
  const quote = d2Object(row.quote, "bankQuote");
  if (row.withdrawalNo !== withdrawalNo || row.provider !== "HDPAY") d2Invalid("bankIdentity");
  const bankCode = quote.bankCode == null ? "" : d2String(quote.bankCode, "bankCode", true);
  const bankName = quote.bankName == null ? "" : d2String(quote.bankName, "bankName", true);
  const missingLegacyBank = row.payoutProvider === "HDPAY" && !bankCode && bankName === "-";
  const accountRouted = missingLegacyBank || isAccountRoutedBank(bankCode, bankName);
  const amountVnd = d2Number(quote.amountVnd, "amountVnd");
  const rateVnd = d2Number(quote.rateVnd, "rateVnd");
  const feeUsdt = d2Number(quote.feeUsdt, "feeUsdt"), netUsdt = d2Number(quote.netUsdt, "netUsdt");
  if (!Number.isSafeInteger(amountVnd) || amountVnd <= 0 || rateVnd <= 0 || feeUsdt < 0 || netUsdt <= 0) d2Invalid("bankAmounts");
  const version = d2Number(row.version, "bankVersion");
  const state = d2String(row.state, "bankState");
  if (!Number.isSafeInteger(version) || version < 0 || !["READY", "DISPATCHING", "PENDING", "PAID", "FAILED", "MANUAL_REVIEW"].includes(state)) d2Invalid("bankState");
  if (row.canRequery !== undefined && typeof row.canRequery !== "boolean") d2Invalid("bankCanRequery");
  const providerOrderId = row.providerOrderId == null ? null : d2String(row.providerOrderId, "providerOrderId");
  let latePayoutConflict: D2BankPayout["latePayoutConflict"] = null;
  if (row.latePayoutConflict != null) {
    const conflict = d2Object(row.latePayoutConflict, "latePayoutConflict");
    const checkedAt = d2String(conflict.checkedAt, "latePayoutConflict.checkedAt");
    const conflictOrderId = d2String(conflict.providerOrderId, "latePayoutConflict.providerOrderId");
    const conflictAmount = d2Number(conflict.amountVnd, "latePayoutConflict.amountVnd");
    if (conflictOrderId !== providerOrderId || conflictAmount !== amountVnd || conflict.reportedStatus !== "CONFIRMED"
        || !Number.isFinite(parseBusinessTime(checkedAt))) d2Invalid("latePayoutConflict");
    latePayoutConflict = {
      evidenceRef: d2String(conflict.evidenceRef, "latePayoutConflict.evidenceRef"),
      checkedAt, providerOrderId: conflictOrderId, amountVnd: conflictAmount, reportedStatus: conflict.reportedStatus,
    };
  }
  return { withdrawalNo, state, version,
    providerOrderId, canRequery: row.canRequery === true, latePayoutConflict,
    providerStatus: d2NullableNumber(row.providerStatus), lastError: row.lastError == null ? null : d2String(row.lastError, "bankError"),
    accountRouted, bankCode: accountRouted ? "" : bankCode,
    bankName: accountRouted && !missingLegacyBank ? null : bankName || null,
    maskedAccount: d2String(quote.maskedAccount, "maskedAccount"),
    amountVnd, rateVnd, feeUsdt, netUsdt,
    beneficiaryEligibility: readBankEvidence(parseBankEligibility, row.beneficiaryEligibility), settlementEvidence: readBankEvidence(parseBankSettlement, row.settlementEvidence) };
}

export async function requeryD2BankPayout(withdrawalNo: string, version: number, reason: string, idempotencyKey: string) {
  const response = await apiRequest<unknown>("finance", `/withdrawals/${encodeURIComponent(withdrawalNo)}/bank/requery`, {
    method: "POST", body: JSON.stringify({ version, reason }), idempotencyKey,
  });
  return readWriteResult(idempotencyKey, () => {
    const row = d2Object(response, "bankRecovery");
    if (row.withdrawalNo !== withdrawalNo || !["PAID", "FAILED", "MANUAL_REVIEW"].includes(String(row.state))) d2Invalid("bankRecovery");
    return String(row.state);
  });
}

export async function fetchD2DevelopmentCapabilities(signal?: AbortSignal) {
  return normalizeD2DevelopmentCapabilities(await apiRequest<unknown>(
    "finance",
    "/withdrawals/development/capabilities", { signal },
  ));
}

export async function simulateD2CooldownExpiry(
  withdrawalNo: string,
  reason: string,
  idempotencyKey: string,
) {
  const response = await apiRequest<unknown>(
    "finance",
    `/withdrawals/development/${encodeURIComponent(withdrawalNo)}/simulate-cooldown-expiry`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
      idempotencyKey,
    },
  );
  return readWriteResult(idempotencyKey, () => normalizeWithdrawal(response));
}

export async function reviewD2Withdrawal(
  withdrawalNo: string,
  action: Exclude<D2SingleReviewAction, "RETRY_PAYOUT">,
  input: D2ReviewInput,
  operator: string,
  idempotencyKey: string,
) {
  const response = await apiRequest<unknown>("finance", `/withdrawals/${encodeURIComponent(withdrawalNo)}/review`, {
    method: "POST",
    body: JSON.stringify({ action, operator, ...input }),
    idempotencyKey,
  });
  return readWriteResult(idempotencyKey, () => {
    const row = normalizeWithdrawal(response);
    if ((action === "CLOSE" || action === "REFUND_CLOSE")
      && (row.withdrawalNo !== withdrawalNo || row.status !== "REFUNDED")) d2Invalid("withdrawal.closeResult");
    return row;
  });
}

// D2: B235 审核回执只证明已受理。轮次和展示字段由列表及详情另行读回。
export async function retryD2Payout(withdrawalNo: string, input: D2RetryPayoutInput, idempotencyKey: string) {
  const response = await apiRequest<unknown>("finance", `/withdrawals/${encodeURIComponent(withdrawalNo)}/review`, {
    method: "POST", body: JSON.stringify({ action: "RETRY_PAYOUT", ...input }), idempotencyKey, requireWriteVerdict: true,
  });
  readWriteResult(idempotencyKey, () => {
    const row = d2Object(response, "withdrawal.retryResult");
    if (row.withdrawalNo !== withdrawalNo || row.status !== "REVIEW_PASSED") d2Invalid("withdrawal.retryResult");
  });
}

// D2: B239 登记回执是原冲突的结论，列表及抽屉以登记后的读回为准。
export async function reviewD2LateConflict(withdrawalNo: string, input: D2LateConflictReviewInput, idempotencyKey: string) {
  const response = await apiRequest<unknown>("finance", `/withdrawals/${encodeURIComponent(withdrawalNo)}/late-conflict-review`, {
    method: "POST", body: JSON.stringify(input), idempotencyKey, requireWriteVerdict: true,
  });
  readWriteResult(idempotencyKey, () => {
    const conflict = d2LateConflict(response);
    if (conflict.ref !== input.ref || conflict.review?.conclusion !== input.conclusion) d2Invalid("withdrawal.lateConflictReviewResult");
  });
}

export async function updateD1TopupChannelMax(channelCode: string, numericValue: number, expectedValue: number, reason: string, operator: string) {
  return requireD1Overview(await apiRequest<Record<string, unknown>>("finance", `/topup/channels/${encodeURIComponent(channelCode)}/max-amount`, {
    method: "PATCH",
    body: JSON.stringify({ numericValue, unit: "USD", expectedValue: String(expectedValue), reason, operator }),
    idempotencyPrefix: "d1-channel-max",
  }));
}

export async function reviewD2WithdrawalsBatch(
  action: Exclude<D2ReviewAction, "UNFREEZE" | "REFUND">,
  withdrawalIds: string[],
  input: D2ReviewInput,
  operator: string,
  idempotencyKey: string,
) {
  const response = await apiRequest<unknown>("finance", "/withdrawals/batch", {
    method: "POST",
    body: JSON.stringify({ action, withdrawalIds, operator, ...input }),
    idempotencyKey,
  });
  return readWriteResult(idempotencyKey, (): D2BatchResult => {
    const row = d2Object(response, "batchResult");
    const ids = (value: unknown, field: string) => (Array.isArray(value) ? value.map((id) => d2String(id, field)) : d2Invalid(field));
    if (!Array.isArray(row.conflicts)) d2Invalid("batchResult.conflicts");
    return {
      batchId: d2String(row.batchId, "batchResult.batchId"),
      accepted: ids(row.accepted, "batchResult.accepted"),
      rejected: ids(row.rejected, "batchResult.rejected"),
      conflicts: row.conflicts.map((item) => {
        const conflict = d2Object(item, "batchResult.conflict");
        return { withdrawalId: d2String(conflict.withdrawalId, "batchResult.conflict"), reason: d2String(conflict.reason, "batchResult.conflict") };
      }),
      reason: typeof row.reason === "string" ? row.reason : "",
    };
  });
}

export async function fetchD3WaterReadings(): Promise<D3WaterReadings> {
  const [reserveRaw, maturityRaw] = await Promise.all([
    apiRequest<Record<string, unknown>>("treasury", "/reserve"),
    apiRequest<Record<string, unknown>>("treasury", "/maturity-forecast?window=7d"),
  ]);
  const reserve = normalizeD3Reserve(reserveRaw);
  const maturity7 = normalizeD3Maturity(maturityRaw);
  const due = reserve.waterLevel.dueUsdt7d;
  return {
    reserve,
    maturity7,
    waterReadingsMismatch: due !== undefined && compareDecimal(due, String(maturityRaw.cumulativeUsdt)) !== 0,
  };
}

/** 储备、应付款、到期预测、预测配置接受 B2 或 D3 读权限，任一读取失败不留旧水位（D3-S01）。 */
export async function fetchD3Main(): Promise<D3Main> {
  const [waterReadings, config, liabilities] = await Promise.all([
    fetchD3WaterReadings(),
    apiRequest<Record<string, unknown>>("treasury", "/forecast-config"),
    apiRequest<Record<string, unknown>>("treasury", "/liabilities?breakdown=true"),
  ]);
  return {
    ...waterReadings,
    liabilities: normalizeD3Liabilities(liabilities),
    config: normalizeD3ForecastConfig(config),
  };
}

export async function fetchD3Maturity(window: D3MaturityForecast["window"]) {
  return normalizeD3Maturity(await apiRequest<Record<string, unknown>>("treasury", `/maturity-forecast?window=${window}`));
}

/** 差额曲线单独读：它接受 B1 或 D3 读权限，和主数据的授权不同（X05）。 */
export async function fetchD3NetExposure(window: D3NetExposure["window"], signal?: AbortSignal) {
  return normalizeD3Exposure(await apiRequest<Record<string, unknown>>("treasury", `/net-exposure?window=${window}`, { signal }));
}

export async function createD3Injection(
  amount: string,
  voucherNo: string,
  reason: string,
  operator: string,
  idempotencyKey?: string,
) {
  return apiRequest<Record<string, unknown>>("treasury", "/reserve-injection", {
    method: "POST",
    body: JSON.stringify({ amount, voucherNo, reason, operator }),
    idempotencyKey,
    idempotencyPrefix: idempotencyKey ? undefined : "d3-injection",
  });
}

export async function updateD3ForecastConfig(
  values: Pick<D3ForecastConfig, "reserveCategories" | "liabilityCategories" | "forecastWindow" | "genesisIncluded" | "includeFarLiabilities" | "stakingInterestMode" | "trialStressEnabled">,
  expectedVersion: number,
  reason: string,
  operator: string,
  idempotencyKey: string,
) {
  return apiRequest<Record<string, unknown>>("treasury", "/forecast-config", {
    method: "PUT",
    body: JSON.stringify({ ...values, expectedVersion, reason, operator }),
    idempotencyKey,
  });
}

export async function loadD6FxQuote() {
  return normalizeD6FxQuote(await apiRequest<Record<string, unknown>>("finance", "/fx-quote"));
}

/** A2 的 D6 前后值由后端 fxAuditValues(Map).toString() 生成。只解析这份固定投影，不猜待批值。 */
export function parseD6ApprovalValues(text: string): D6FxValues {
  const values = {} as D6FxValues;
  for (const key of ["baseRateVndPerUsdt", "buySpreadPct", "lockWindowMinutes"] as const) {
    const match = text.match(new RegExp(`(?:\\{|,\\s*)${key}=([0-9]+(?:\\.[0-9]+)?)(?=,|\\})`));
    if (!match) d1Invalid("fxQuote.approval.values");
    values[key] = d1Number(match[1], `fxQuote.approval.${key}`);
  }
  return values;
}

/** 只用于需审批方向。成功只说明预检通过，未保存配置。 */
export async function preflightD6FxQuote(values: D6FxValues, expectedVersion: number, reason: string): Promise<D6FxPreflight> {
  const row = d1Object(await apiRequest<unknown>("finance", "/fx-quote/preflight", {
    method: "POST", body: JSON.stringify({ ...values, expectedVersion, reason }),
  }), "fxQuote.preflight");
  const snapshot = (value: unknown, name: string) => {
    const item = d1Object(value, name);
    return {
      baseRateVndPerUsdt: d1Number(item.baseRateVndPerUsdt, `${name}.baseRateVndPerUsdt`),
      buySpreadPct: d1Number(item.buySpreadPct, `${name}.buySpreadPct`),
      lockWindowMinutes: d1Number(item.lockWindowMinutes, `${name}.lockWindowMinutes`),
      version: d1Number(item.version, `${name}.version`),
      quoteRateVndPerUsdt: d1Number(item.quoteRateVndPerUsdt, `${name}.quoteRateVndPerUsdt`),
    };
  };
  return {
    current: snapshot(row.current, "fxQuote.preflight.current"), proposed: snapshot(row.proposed, "fxQuote.preflight.proposed"),
    before: d1String(row.before, "fxQuote.preflight.before"), after: d1String(row.after, "fxQuote.preflight.after"),
    approvalRequired: d1Boolean(row.approvalRequired, "fxQuote.preflight.approvalRequired"),
    baseRateIncrease: d1Boolean(row.baseRateIncrease, "fxQuote.preflight.baseRateIncrease"),
    rechargeQuoteDecrease: d1Boolean(row.rechargeQuoteDecrease, "fxQuote.preflight.rechargeQuoteDecrease"),
    fundingCheckRequired: d1Boolean(row.fundingCheckRequired, "fxQuote.preflight.fundingCheckRequired"),
    fundingCheckPassed: d1Boolean(row.fundingCheckPassed, "fxQuote.preflight.fundingCheckPassed"),
  };
}

export async function updateD6FxQuote(
  values: Pick<D6FxQuote, "baseRateVndPerUsdt" | "buySpreadPct" | "lockWindowMinutes">,
  expectedVersion: number,
  reason: string,
  operator: string,
  /** 页面持有的命令号：结果未知时原样重试（OP-94）。 */
  idempotencyKey: string,
) {
  const raw = await apiRequest<Record<string, unknown>>("finance", "/fx-quote", {
    method: "PATCH",
    body: JSON.stringify({ ...values, expectedVersion, reason, operator }),
    idempotencyKey,
  });
  return readWriteResult(idempotencyKey, () => normalizeD6FxQuote(raw));
}

/** Legacy name retained for B1 callers; the authority and endpoint are owned by B1. */
export async function updateD3Thresholds(
  values: { redlinePct?: string; healthyPct?: string; runRiskPct?: string; expectedVersion?: number },
  reason: string,
  operator: string,
  idempotencyKey?: string,
) {
  return apiRequest<Record<string, unknown>>("treasury", "/dual-ledger/thresholds", {
    method: "PATCH",
    body: JSON.stringify({ ...values, reason, operator }),
    idempotencyKey,
    idempotencyPrefix: idempotencyKey ? undefined : "b1-dual-ledger-thresholds",
  });
}

export async function downloadD3Csv(
  kind: "reconciliation" | "liabilities",
  reason: string,
  operator: string,
  idempotencyKey: string,
) {
  const exportPath = kind === "reconciliation" ? "/reconciliation/export" : "/liabilities/export";
  const requestEpoch = adminAuthLifecycleEpoch();
  const response = await guardedFetch(`/api/admin/treasury${exportPath}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ reason: reason.trim(), operator }),
    cache: "no-store",
  }).catch(() => { throw new DOutcomeUnknownError(idempotencyKey); });
  const outcomeUnknown = response.headers.get("X-Nexion-Upstream-Outcome")?.toLowerCase() === "unknown";
  const contentType = response.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
  if (!response.ok || contentType !== "text/csv" || outcomeUnknown) {
    const result = (await response.json().catch(() => null)) as ApiResult<unknown> | null;
    if (isAdminAuthFailure(result?.code === 401 ? 401 : response.status, result?.message)
      && requestEpoch === adminAuthLifecycleEpoch()) resetAdminSession();
    if (outcomeUnknown || isIdempotencyOutcomeOpen(result?.message)
      || outcomeStaysUnknown(response.status, result?.code)) {
      throw new DOutcomeUnknownError(idempotencyKey);
    }
    throw new DRequestError(formatAdminApiError(result?.message, `D3_EXPORT_FAILED_${response.status}`), response.status, result?.code, result?.message);
  }
  const blob = await response.blob().catch(() => { throw new DOutcomeUnknownError(idempotencyKey); });
  const fileName = fileNameFromContentDisposition(response.headers.get("Content-Disposition"), `d3-${kind}.csv`);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export type D4BillQuery = {
  type?: D4BillType | "";
  userId?: number;
  keyword?: string;
  bizNo?: string;
  status?: string;
  from?: string;
  to?: string;
  pageNum?: number;
  pageSize?: number;
};

export async function fetchD4Bills(params: D4BillQuery) {
  return normalizeD4Page(await apiRequest<unknown>("bills", `${buildQuery({ ...params })}`));
}

export async function fetchD4UserLedger(userId: number, range?: Pick<D4BillQuery, "from" | "to">) {
  const raw = d4Object(await apiRequest<unknown>(
    "bills",
    `/users/${encodeURIComponent(String(userId))}${buildQuery(range ?? {})}`,
  ), "userLedger");
  if (!Array.isArray(raw.rows)) d4Invalid("userLedger.rows");
  const rawSums = d4Object(raw.sums, "userLedger.sums");
  const rawCategories = d4Object(raw.categorySums, "userLedger.categorySums");
  const amountRecord = (source: Record<string, unknown>, field: string) => Object.fromEntries(
    Object.entries(source).map(([key, value]) => [key, d4Amount(value, `${field}.${key}`)]),
  );
  return {
    userId: d4Integer(raw.userId, "userLedger.userId", 1),
    userNo: d4String(raw.userNo, "userLedger.userNo"),
    nickname: d4OptionalString(raw.nickname, "userLedger.nickname"),
    ...d4AdvisorName(raw, "userLedger"),
    rows: raw.rows.map(row => normalizeBill(row)),
    total: d4Integer(raw.total, "userLedger.total"),
    totals: amountRecord(rawSums, "userLedger.sums"),
    categoryTotals: amountRecord(rawCategories, "userLedger.categorySums"),
    balance: {
      USDT: d4Amount(raw.currentUsdtBalance, "userLedger.currentUsdtBalance"),
      UVT: d4Amount(raw.currentNexBalance, "userLedger.currentNexBalance"),
    },
    sources: Array.isArray(raw.sources) ? raw.sources.map((item, index) => d4String(item, `userLedger.sources.${index}`)) : d4Invalid("userLedger.sources"),
  } satisfies D4UserLedger;
}

export async function fetchD4RunningBalance(
  userId: number,
  range?: Pick<D4BillQuery, "from" | "to">,
): Promise<D4RunningBalance> {
  const raw = d4Object(await apiRequest<unknown>(
    "bills",
    `/running-balance${buildQuery({ userId, ...(range ?? {}) })}`,
  ), "runningBalance");
  if (!Array.isArray(raw.rows)) d4Invalid("runningBalance.rows");
  const reconciliationScope = d4String(
    raw.reconciliationScope,
    "runningBalance.reconciliationScope",
  ).toUpperCase();
  if (!["CURRENT_WALLET", "HISTORICAL_RANGE"].includes(reconciliationScope)) {
    d4Invalid("runningBalance.reconciliationScope");
  }
  let reconciliation: D4RunningBalance["reconciliation"] = null;
  if (reconciliationScope === "CURRENT_WALLET") {
    const values = d4Object(raw.reconciliation, "runningBalance.reconciliation");
    reconciliation = {
      USDT: d4Amount(values.USDT, "runningBalance.reconciliation.USDT"),
      UVT: d4Amount(values.UVT, "runningBalance.reconciliation.UVT"),
    };
  } else if (raw.reconciliation !== null) {
    d4Invalid("runningBalance.reconciliation");
  }
  return {
    userId: d4Integer(raw.userId, "runningBalance.userId", 1),
    total: d4Integer(raw.total, "runningBalance.total"),
    openingBalances: Object.fromEntries(Object.entries(d4Object(raw.openingBalances, "runningBalance.openingBalances"))
      .map(([asset, value]) => [asset, d4Amount(value, `runningBalance.openingBalances.${asset}`)])),
    closingBalances: Object.fromEntries(Object.entries(d4Object(raw.closingBalances, "runningBalance.closingBalances"))
      .map(([asset, value]) => [asset, d4Amount(value, `runningBalance.closingBalances.${asset}`)])),
    rows: raw.rows.map((value, index) => {
      const row = d4Object(value, `runningBalance.rows.${index}`);
      const settlementBucket = d4String(
        row.settlementBucket,
        `runningBalance.rows.${index}.settlementBucket`,
      ).toUpperCase();
      if (!["SETTLED", "UNSETTLED"].includes(settlementBucket)) {
        d4Invalid(`runningBalance.rows.${index}.settlementBucket`);
      }
      return {
        bill: normalizeBill(row.bill),
        expectedBalanceAfter: row.expectedBalanceAfter == null ? null : d4Amount(row.expectedBalanceAfter, `runningBalance.rows.${index}.expectedBalanceAfter`),
        difference: d4Amount(row.difference, `runningBalance.rows.${index}.difference`),
        breakDetected: d4Boolean(row.breakDetected, `runningBalance.rows.${index}.breakDetected`),
        settlementBucket: settlementBucket as D4RunningBalanceRow["settlementBucket"],
      };
    }),
    breakCount: d4Integer(raw.breakCount, "runningBalance.breakCount"),
    unsettledCount: d4Integer(raw.unsettledCount, "runningBalance.unsettledCount"),
    reconciliationScope: reconciliationScope as D4RunningBalance["reconciliationScope"],
    reconciliationNote: d4String(raw.reconciliationNote, "runningBalance.reconciliationNote"),
    reconciliation,
    balanced: d4Boolean(raw.balanced, "runningBalance.balanced"),
    sources: Array.isArray(raw.sources) ? raw.sources.map((item, index) => d4String(item, `runningBalance.sources.${index}`)) : d4Invalid("runningBalance.sources"),
  };
}

export async function downloadD4BillsCsv(
  params: Omit<D4BillQuery, "pageNum" | "pageSize">,
  reason: string,
  masked?: boolean,
) {
  const isCurrent = captureFinanceExportSession();
  assertFinanceExportSession(isCurrent);
  const response = await guardedFetch(`/api/admin/bills/export${buildQuery({ ...params, reason, masked: masked === undefined ? undefined : String(masked) })}`, { cache: "no-store" });
  const contentType = response.headers.get("Content-Type") || "";
  if (!response.ok || !contentType.toLowerCase().includes("text/csv")) {
    const result = (await response.json().catch(() => null)) as ApiResult<unknown> | null;
    assertFinanceExportSession(isCurrent);
    if (isAdminAuthFailure(response.status, result?.message)) resetAdminSession();
    throw new DRequestError(formatAdminApiError(result?.message, `D4_EXPORT_FAILED_${response.status}`), response.status, result?.code, result?.message);
  }
  const maskingPolicy = parseExportMaskingHeader(response.headers);
  if (masked !== false && maskingPolicy === "NONE") throw new Error(formatAdminApiError(undefined, "D4_EXPORT_MASKING_MISMATCH"));
  const blob = await response.blob();
  assertFinanceExportSession(isCurrent);
  const fileName = fileNameFromContentDisposition(response.headers.get("Content-Disposition"), maskingPolicy === "NONE" ? "d4-bills.csv" : "d4-bills-masked.csv");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
  return financeExportMaskingResult(masked, maskingPolicy);
}

export async function fetchD5WithdrawalParams(signal?: AbortSignal) {
  return normalizeD5Params(await apiRequest<Record<string, unknown>>("withdraw", "/limits", { signal }));
}

// FEAT-WD02:networkConfirmFeeUsd 以**整组对象**为变更单位(三值一次 PUT,任一失败全回滚 ——
// 沿用旧三件套的原子提交先例);不提供单键补丁,防止三网络费半更新。
export type D5OwnedChanges = Partial<Pick<D5Params,
  "dailyLimitCount" | "maxBalanceRatio" | "minUsdt" | "networkConfirmFeeUsd" | "networkEnabled" | "nexFeeOffsetRate"
  | "smallAmountThresholdUsd" | "payoutSlaHours" | "addressEffectiveDelayHours" | "addressChangeCooldownDays">>;

export function d5WithdrawalLimitsValues(changes: D5OwnedChanges, expectedVersion: number) {
  const { maxBalanceRatio, ...values } = changes;
  return { ...values, balanceMaxRatio: maxBalanceRatio, expectedVersion };
}

function d5ChangeMatches(actual: unknown, requested: unknown): boolean {
  if (typeof requested !== "object" || requested === null) return actual === requested;
  return !!actual && typeof actual === "object" && Object.entries(requested)
    .every(([key, value]) => (actual as Record<string, unknown>)[key] === value);
}

function verifyD5Replay(data: unknown, changes: D5OwnedChanges, expectedVersion: number) {
  const snapshot = parseD5Params(data, changes.minUsdt === undefined);
  const requested = Object.entries(d5WithdrawalLimitsValues(changes, expectedVersion))
    .filter(([field, value]) => field !== "expectedVersion" && value !== undefined);
  const returned = { ...snapshot, balanceMaxRatio: snapshot.maxBalanceRatio };
  const updated = snapshot.updatedFields;
  if (snapshot.version !== expectedVersion + 1 || updated?.length !== requested.length
    || !requested.every(([field, value]) => updated.includes(field) && d5ChangeMatches(returned[field as keyof typeof returned], value))) {
    throw new Error("D5_RESPONSE_INVALID");
  }
}

export async function updateD5WithdrawalLimits(
  changes: D5OwnedChanges,
  expectedVersion: number,
  reason: string,
  operator: string,
  /** 页面自己保存的命令号；结果未知后按原操作重试时传同一个（OP-94）。 */
  commandKey?: string,
  replay = false,
) {
  const payload = { ...d5WithdrawalLimitsValues(changes, expectedVersion), reason, operator };
  let data: Record<string, unknown>;
  try {
    data = await apiRequest<Record<string, unknown>>("withdraw", "/limits", {
      method: "PUT",
      body: JSON.stringify(payload),
      ...(commandKey ? { idempotencyKey: commandKey } : { idempotencyPrefix: "d5-withdrawal-limits" }),
    });
  } catch (cause) {
    // HTTP 成功、外壳却读不懂：后端可能已经改了，算结果未知，原命令号留着（OP-91）。
    if (commandKey && cause instanceof DRequestError && cause.status >= 200 && cause.status < 300 && cause.code === undefined) {
      throw new DOutcomeUnknownError(commandKey);
    }
    throw cause;
  }
  if (commandKey && replay) {
    readWriteResult(commandKey, () => verifyD5Replay(data, changes, expectedVersion));
    return;
  }
  // An older same-key receipt can succeed with the pre-minimum response shape.
  if (commandKey && data.minUsdt === undefined && changes.minUsdt === undefined) {
    const advanced = (typeof data.version === "number" || typeof data.version === "string") && Number(data.version) === expectedVersion + 1;
    if (advanced) return; // The caller reads current config separately and reports read failure (OP-87).
    try {
      const current = await fetchD5WithdrawalParams();
      // A later read can include unrelated writes; compare the submitted fields to establish this change.
      const matches = Object.entries(changes).every(([field, value]) =>
        value === undefined || d5ChangeMatches(current[field as keyof D5OwnedChanges], value));
      if (matches) return current;
    } catch {
      // Missing readback leaves this legacy result unresolved.
    }
    throw new DOutcomeUnknownError(commandKey);
  }
  // 写成功了，回来的内容读不懂也算结果未知，不能当失败丢号（OP-91）。
  const normalize = () => {
    const result = normalizeD5Params(data);
    if ((changes.addressEffectiveDelayHours !== undefined && result.addressEffectiveDelayHours === undefined)
        || (changes.addressChangeCooldownDays !== undefined && result.addressChangeCooldownDays === undefined)) {
      throw new Error(formatAdminApiError("D5_RESPONSE_INVALID", "D5_RESPONSE_INVALID:addressProtection"));
    }
    return result;
  };
  return commandKey ? readWriteResult(commandKey, normalize) : normalize();
}
