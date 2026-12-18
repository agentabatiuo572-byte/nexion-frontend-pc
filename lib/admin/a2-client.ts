import { adminAlias, parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { ADMIN_ERROR_MESSAGES, formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import { assertAdminExportSession, captureAdminExportSession, parseExportMaskingHeader } from "@/lib/admin/export-masking";
import { adminWriteRevision, AdminAuthEpochChangedError, adminAuthLifecycleEpoch, adminReadCurrent } from "@/lib/admin/auth-lifecycle";
import { resetAdminSession } from "@/lib/admin/auth-session";
import { auditActionFieldLabel } from "./audit-action-names";
import { isFirstA2DisclosurePublish } from "./disclosure-publication-diagnostic";
import { H2_BUY_LIST_ACTION } from "./h2-trial-purchase";
import { i6Amount } from "./i6-amount";
import { amountDisplay } from "@/lib/format";
import { quoteRangeBounds } from "./i6-learning-contract";
import { isIdempotencyOutcomeOpen, outcomeStaysUnknown } from "@/lib/admin/outcome-classification";
import { monthlyTargetPoolErrorText } from "@/lib/admin/monthly-target-pool-error";
import { E1_CREATE_NUMBER_UNREAD } from "./e1-create-receipt";
import type { F4AmbassadorMaterialProposal } from "@/lib/admin/f1-client";
import { ambassadorApprovalBlocker } from "@/lib/admin/f4-ambassador-display";
import { f4Decimal } from "@/lib/admin/f4-money";
import { rankPurchaseRate } from "@/lib/admin/f-overview-contract";
import type { OpsVRankRewardItem } from "@/lib/admin/platform-types";
import { parsePhoneProposalView, type PhoneProposalView } from "@/lib/admin/phone-calibration-client";
import { readE4Money } from "./e4-refund-amount";
import { readWithdrawalProposalChanges, type WithdrawalProposalChanges } from "./withdrawal-proposal-changes";
import { fetchA7MenusOverview, type A7MenuTreeNode } from "@/lib/admin/a7-client";
import { fetchA8Permissions, type A8Permission } from "@/lib/admin/a8-client";
import { permLabel, menuLabel } from "@/lib/admin/rbac-labels";
import type { DisclosureVersionItemView } from "@/lib/admin/i-client";
import { INTERFACE_LANGUAGES } from "@/lib/admin/platform-experience-client";
import { useAdminAuth } from "@/lib/store/admin-auth";
import type { DirectCommandReceipt } from "./direct-command-receipt";
import { parseSponsorTicketSnapshot, SPONSOR_OP, type SponsorTicketSnapshot } from "./c1-sponsor-contract";
import {
  buildA2FilterQuery,
  isActivePendingApproval,
  isH6ProposalId,
  resolveA2AuditObject,
  resolveA2AuditDomain,
  type A2AuditDomain,
  type A2AuditFilter,
} from "@/lib/admin/a2-policy";

export { isFirstA2DisclosurePublish } from "./disclosure-publication-diagnostic";
export type { A2AuditDomain, A2AuditFilter } from "@/lib/admin/a2-policy";

export type A2OperationType = "fund" | "param" | "acct" | "sos";

interface ApiResult<T> {
  code: number;
  message?: string;
  data?: T;
}

export class A2OutcomeUncertainError extends Error {
  readonly queryMessage: string;
  constructor(message: string, public readonly commandKey: string) {
    // 命令号只留在 commandKey 上，不进句子（全站-标识外露）；机器码细节换成表里的中文，表里没有就不显示；
    // 网络、服务不可用这类说明本身就在说「结果未知／未确认」，不再重复一遍。
    const raw = message.trim();
    const shown = /[一-鿿]/.test(raw) ? raw : ADMIN_ERROR_MESSAGES[raw] ?? "";
    const detail = /结果未知|未确认|是否已生效/.test(shown) ? "" : shown;
    super(`结果未知，可能已经提交。不要重新填写；查询原操作或按原操作重试，都不会重复提交。${detail ? `（${detail}）` : ""}`);
    this.queryMessage = `结果未知，可能已经提交。不要重新填写，请查询原操作。${detail ? `（${detail}）` : ""}`;
    this.name = "A2OutcomeUncertainError";
  }
}

/** 按原号查到的审批单缺字段：调用方按类型认，不比对显示文字。 */
export class A2ProposalReceiptIncompleteError extends Error {
  constructor(public readonly ticketId?: string, public readonly createRequestId?: string) {
    super("提交结果不完整，请稍后再查。");
    this.name = "A2ProposalReceiptIncompleteError";
  }
}

export function isA2OutcomeUncertainError(error: unknown): error is A2OutcomeUncertainError {
  const candidate = error as (Error & { commandKey?: unknown }) | null;
  return error instanceof A2OutcomeUncertainError
    || (
      candidate instanceof Error
      && candidate.name === "A2OutcomeUncertainError"
      && typeof candidate.commandKey === "string"
      && !!candidate.commandKey.trim()
    );
}

interface BackendStats {
  pendingTickets?: number | string | null;
  fundTickets?: number | string | null;
  sosTickets?: number | string | null;
  todayAuditEvents?: number | string | null;
  weeklyApproved?: number | string | null;
  weeklyRejected?: number | string | null;
  weeklyExpired?: number | string | null;
  weeklyWithdrawn?: number | string | null;
}

type A2FundEffect = "REWARD_SUSPENSION" | "REWARD_RESUMPTION" | "ORDER_REFUND";
export type A2RuleTaskAction = "CREATE" | "UPDATE" | "ENABLE" | "DISABLE";

interface BackendTicket {
  giftCodeBatch?: unknown;
  /** 批准时复核驳回的原因码；只有 rejected 且是复核驳回时才有。 */
  approvalFailureReason?: string | null;
  createRequestId?: string | null;
  resultSkuId?: string | null;
  missionTarget?: unknown;
  businessResult?: unknown;
  lastApprovalAttemptResult?: unknown;
  roleGrantsDiff?: unknown;
  disclosureReview?: unknown;
  v8PromotionSnapshot?: unknown;
  /** C1 修改邀请人（B166）提交时的快照和执行结果。 */
  sponsorChangeSnapshot?: unknown;
  sponsorChangeResult?: unknown;
  staleReasons?: unknown;
  ruleTaskAction?: A2RuleTaskAction | null;
  approveDeniedCode?: number | null;
  approveDeniedMessage?: string | null;
  rejectDeniedCode?: number | null;
  rejectDeniedMessage?: string | null;
  canApprove?: boolean | null;
  canReject?: boolean | null;
  ambassadorMaterialProposal?: F4AmbassadorMaterialProposal | null;
  id: string;
  action: string;
  obj: string;
  objDisplayName?: string | null;
  objIdentity?: unknown;
  proposedAlias?: unknown;
  operatorIdentity?: unknown;
  beforeValue?: string | null;
  afterValue?: string | null;
  changes?: unknown;
  phoneCalibrationProposal?: string | null;
  coverageCheckOnApproval?: boolean | null;
  operationCode?: string | null;
  retiredOperation?: boolean | null;
  fundEffect?: A2FundEffect | null;
  refundOrderNo?: string | null;
  originalAmountUsdt?: string | null;
  refundAmountUsdt?: string | null;
  operator?: string | null;
  operatorRole?: string | null;
  type?: string | null;
  amplifies?: boolean | null;
  sos?: boolean | null;
  ts?: string | null;
  mine?: boolean | null;
  roleGate?: string | null;
  reason?: string | null;
  status?: string | null;
}

interface BackendHistory {
  initiatorIdentity?: unknown;
  handlerIdentity?: unknown;
  sponsorChangeSnapshot?: unknown;
  sponsorChangeResult?: unknown;
  staleReasons?: unknown;
  ruleTaskAction?: A2RuleTaskAction | null;
  operationCode?: string | null;
  resultSkuId?: string | null;
  id: string;
  action: string;
  st: string;
  chain: string;
  t: string;
  note: string;
}

interface BackendMechanismParam {
  key: string;
  name: string;
  sub: string;
  value: string;
  locked?: boolean | null;
}

interface BackendConfirmCategory {
  cat: string;
  examples: string;
  roleGate: string;
}

interface BackendAuditLog {
  operationCode?: string | null;
  createRequestId?: string | null;
  resultSkuId?: string | null;
  id?: number | string | null;
  traceId?: string | null;
  action?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  bizNo?: string | null;
  actorType?: string | null;
  actorUsername?: string | null;
  actorIdentity?: unknown;
  clientIp?: string | null;
  result?: string | null;
  riskLevel?: string | null;
  detailJson?: string | null;
  createdAt?: string | null;
  schemaVersion?: string | null;
}

interface BackendA2ReasonPolicy {
  minChars?: number | null;
  maxChars?: number | null;
  sourceKey?: string | null;
}

export interface A2ReasonPolicy {
  minChars: number;
  maxChars: number;
  sourceKey: "admin.a2.reason_min_chars";
}

interface BackendOverview {
  stats?: BackendStats | null;
  operationQueue?: BackendTicket[] | null;
  operationHistory?: BackendHistory[] | null;
  mechanismParams?: BackendMechanismParam[] | null;
  confirmCategories?: BackendConfirmCategory[] | null;
  recentLogs?: BackendAuditLog[] | null;
}

export interface A2Stats {
  pendingTickets: number;
  fundTickets: number;
  sosTickets: number;
  todayAuditEvents: number;
  weeklyApproved: number;
  weeklyRejected: number;
  weeklyExpired: number;
  weeklyWithdrawn: number;
}

export interface A2RoleGrantsDiff {
  permissionCodesAdded: string[];
  permissionCodesRemoved: string[];
  menuIdsAdded: number[];
  menuIdsRemoved: number[];
}

/** Missing means a readable catalogue has no entry; unavailable means it could not be read. */
type A2CatalogueStatus = "found" | "missing" | "unavailable";

export interface A2RoleGrantsReview {
  permissionsAdded: { code: string; name: string | null; catalogueStatus: A2CatalogueStatus }[];
  permissionsRemoved: { code: string; name: string | null; catalogueStatus: A2CatalogueStatus }[];
  menusAdded: { id: number; name: string | null; catalogueStatus: A2CatalogueStatus }[];
  menusRemoved: { id: number; name: string | null; catalogueStatus: A2CatalogueStatus }[];
}

type I5DisclosureReview = { jurisdiction: string; version: string } & (
  | {
    kind: "PUBLISH";
    draft?: DisclosureVersionItemView;
    previousVersion?: string | null;
    previousVersionSummary?: DisclosureVersionItemView | null;
    draftMatchesFrozenEvidence?: boolean | null;
  }
  | { kind: "MATRIX"; expectedVersion: string; originalCountryCodes?: string[] | null; targetCountryCodes?: string[] | null }
);

export interface V8PromotionBenefits {
  purchaseL1Rate?: string;
  purchaseL2Rate?: string;
  monthlySalaryUsdt?: string;
}

export type V8PromotionReward = OpsVRankRewardItem & { voucherName?: string; skuName?: string };

interface V8PromotionSnapshot {
  originalRank: string;
  v8Rewards?: V8PromotionReward[];
  v7?: V8PromotionBenefits;
  v8?: V8PromotionBenefits;
}

export type F4ApprovalBusinessResult =
  | { status: "EXECUTED"; creditedCount: number; amountsByCurrency: Record<string, string>; settlementKey: string }
  | { status: "NOT_EXECUTED"; reasonCode: string; settlementKey: string };

export type F4ApprovalAttemptResult = {
  status: "NOT_EXECUTED";
  reasonCode: "F4_LEADERBOARD_PAUSED" | "COVERAGE_BELOW_REDLINE";
  attemptedAt: string;
};

export class F4ApprovalBlockedError extends Error {
  constructor(message: string, readonly result: F4ApprovalAttemptResult) {
    super(message);
  }
}

export const H6_BATCH_OPERATION = "h6_gift_code_batch";
const H6_BATCH_STATES = ["PENDING", "REJECTED", "WITHDRAWN", "APPROVED", "GENERATING", "FAILED", "ACTIVE", "EXPIRED", "VOIDED"] as const;
const H6_REJECTIONS = ["GIFT_CODE_PRODUCT_UNAVAILABLE", "GIFT_CODE_OUT_OF_STOCK", "GIFT_CODE_COVERAGE_BELOW_REDLINE"] as const;
const H6_UNAVAILABLE = "GIFT_CODE_COVERAGE_UNAVAILABLE";
type H6Rejection = typeof H6_REJECTIONS[number];
type H6CheckReason = H6Rejection | typeof H6_UNAVAILABLE;

type H6Valuation = {
  directUsdt?: string;
  dailyEstimateUsdt?: string;
  deviceEstimateUsdt?: string;
  coverageIncrementUsdt?: string;
  uvt?: string;
  tickets?: string;
};

export type A2H6Target = { proposalId: string; batchId: string };

export interface A2H6Batch extends A2H6Target {
  state: typeof H6_BATCH_STATES[number];
  total?: number;
  generated?: number;
  perUser?: number | null; // explicit null = unlimited, absent = unknown
  validDays?: number;
  usdt?: string;
  uvt?: string;
  tickets?: number;
  productNo?: string;
  productName?: string;
  trialDays?: number;
  makerId?: number;
  maker?: string;
  makerIdentity?: AdminIdentity | null;
  submittedAt?: string;
  checkerId?: number;
  checker?: string;
  checkerIdentity?: AdminIdentity | null;
  approvedAt?: string;
  submittedValue?: H6Valuation;
  checkedValue?: H6Valuation;
  checkResult?: "APPROVED" | H6CheckReason;
}

export type A2H6Proposal = { operationCode: typeof H6_BATCH_OPERATION; giftCodeBatch: A2H6Batch };

export type A2H6Decision =
  | { kind: "APPROVED_GENERATING"; batch: A2H6Batch }
  | { kind: "AUTO_REJECTED"; reason: H6Rejection; batch: A2H6Batch }
  | { kind: "STILL_PENDING_COVERAGE_UNREADABLE"; batch: A2H6Batch }
  | { kind: "UNKNOWN" };

export interface A2OperationRow {
  giftCodeBatch?: A2H6Batch;
  h6ReviewIncomplete?: true;
  /** 批准时复核驳回的原因码（PLAN §3c #6）。人工驳回、撤回没有，处理理由在处理过程里。 */
  approvalFailureReason?: string;
  createRequestId?: string;
  resultSkuId?: string;
  missionTarget?: { actionRoute: string; productName: string | null };
  businessResult?: F4ApprovalBusinessResult;
  lastApprovalAttemptResult?: F4ApprovalAttemptResult;
  f4ResultUnreadable?: true;
  /** Persisted backend review only; null is unavailable, four empty arrays are a known empty diff. */
  roleGrantsDiff: A2RoleGrantsDiff | null;
  roleGrantsReview: A2RoleGrantsReview | null;
  disclosureReview?: I5DisclosureReview;
  v8PromotionSnapshot?: V8PromotionSnapshot;
  sponsorChangeSnapshot?: SponsorTicketSnapshot;
  ruleTaskAction?: A2RuleTaskAction;
  approveDeniedMessage?: string;
  rejectDeniedMessage?: string;
  canApprove?: boolean;
  canReject?: boolean;
  ambassadorMaterialProposal?: F4AmbassadorMaterialProposal;
  ambassadorMaterialError?: string;
  phoneCalibrationProposal?: PhoneProposalView;
  phoneCalibrationError?: string;
  coverageCheckOnApproval?: boolean;
  operationCode?: string;
  retiredOperation?: boolean;
  fundEffect?: A2FundEffect;
  refundOrderNo?: string;
  refundAmountUsdt?: number;
  originalAmountUsdt?: string | null;
  refundAmountUsdtText?: string | null;
  refundReason?: string | null;
  id: string;
  action: string;
  obj: string;
  objDisplayName?: string;
  objIdentity?: AdminIdentity | null;
  proposedAlias?: string | null;
  before: string;
  after: string;
  /** Absent for legacy tickets. Null means a structured snapshot was present but unreadable. */
  withdrawalChanges?: WithdrawalProposalChanges | null;
  /** E3 规则单的变更，审批页读到当前规则和商品目录后补上（a2-e3-config）。 */
  e3Changes?: WithdrawalProposalChanges;
  operator: string;
  operatorIdentity?: AdminIdentity | null;
  operatorRole: string;
  type: A2OperationType;
  amplifies: boolean;
  sos: boolean;
  ts: string;
  /** 后端原始时间，要按业务时区显示时用。ts 是按浏览器时区格式化好的。 */
  rawTs?: string;
  /** Original status for domain-specific recovery receipt validation. */
  rawStatus?: string;
  mine: boolean;
  roleGate: string;
  reason: string;
  status: "pending" | "approved" | "rejected" | "withdrawn" | "expired";
}

export interface A2OperationHistory {
  initiatorIdentity?: AdminIdentity | null;
  handlerIdentity?: AdminIdentity | null;
  giftCodeBatch?: A2H6Batch;
  sponsorChangeSnapshot?: SponsorTicketSnapshot;
  ruleTaskAction?: A2RuleTaskAction | null;
  operationCode?: string | null;
  resultSkuId?: string;
  id: string;
  action: string;
  st: string;
  chain: string;
  t: string;
  note: string;
}

export interface A2MechanismParam {
  key: string;
  name: string;
  sub: string;
  value: string;
  locked: boolean;
}

export interface A2ConfirmCategory {
  cat: string;
  examples: string;
  roleGate: string;
}

export interface A2AuditLogRow {
  /** 批准生效写入的业务记录里关联的审批单号（detail.a2OperationId），不是操作编号。 */
  a2OperationId?: string;
  id: string;
  ts: string;
  createdAt: string;
  actor: string;
  actorIdentity?: AdminIdentity | null;
  role: string;
  action: string;
  actionLabel?: string;
  approvalAction?: string;
  operationCode?: string;
  createRequestId?: string;
  resultSkuId?: string;
  beforeValue?: string;
  afterValue?: string;
  obj: string;
  resourceType?: string;
  resourceId?: string;
  bizNo?: string;
  contentChanges?: { before: Record<string, unknown>; after: Record<string, unknown> };
  delta: string;
  domain: A2AuditDomain;
  ip: string;
  result: string;
  riskLevel: string;
  reason: string;
  idempotencyKey?: string;
  /** 专属会话发送记录带强提醒标记（记录详情 strongReminder: true）。 */
  strongReminder?: true;
  schemaVersion: string;
}

export interface A2Overview {
  /** Strict queue reads retain valid tickets and report malformed rows separately. */
  operationQueueInvalidCount?: number;
  stats: A2Stats;
  operationQueue: A2OperationRow[];
  operationHistory: A2OperationHistory[];
  mechanismParams: A2MechanismParam[];
  confirmCategories: A2ConfirmCategory[];
  recentLogs: A2AuditLogRow[];
}

let requestSeq = 0;

/** crypto.randomUUID 只在 secure context 存在;局域网 http 演示下会是 undefined。仓内统一兜底写法。 */
function randomSuffix() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
}

function idempotencyKey(prefix: string) {
  requestSeq = (requestSeq + 1) % 1_000_000;
  // 随机段是必需的:命令号如今被持久化 24h,而 sessionStorage 是 per-tab 的 —— 两个标签页
  // 同毫秒对同一动作首次提交时,时间戳与各自从 0 起的序号都会相同,撞出同一个号,
  // 后端按同号去重会静默吞掉第二个人的操作。
  // randomUUID 是 secure-context-only:局域网 http://<IP>:3002 演示时它不存在,必须兜底(仓内 8 处同款写法)。
  return `${prefix}-${Date.now()}-${requestSeq}-${randomSuffix()}`;
}

function toNumber(value: number | string | null | undefined, fallback = 0) {
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function asText(value: unknown, fallback = "—") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function asAuditValue(value: unknown) {
  return typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))
    ? String(value)
    : asText(value);
}

function asTrialPurchaseAuditValue(value: unknown) {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) return asAuditValue(value);
  return value.length ? value.join("、") : "空清单";
}

function parseDetail(detailJson: string | null | undefined): Record<string, unknown> {
  if (!detailJson) return {};
  try {
    const parsed = JSON.parse(detailJson);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function normalizeType(value: string | null | undefined): A2OperationType {
  const normalized = value?.trim().toLowerCase();
  return normalized === "fund" || normalized === "param" || normalized === "acct" || normalized === "sos"
    ? normalized
    : "param";
}

function normalizeStatus(value: string | null | undefined): A2OperationRow["status"] {
  const normalized = value?.trim().toLowerCase();
  return normalized === "approved" || normalized === "rejected" || normalized === "withdrawn" || normalized === "expired"
    ? normalized
    : "pending";
}

export function createA2CommandKey(prefix: string) {
  return idempotencyKey(prefix);
}

function formatTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function readRoleGrantsDiff(value: unknown): A2RoleGrantsDiff | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const codes = (items: unknown): items is string[] => Array.isArray(items)
    && items.every(code => typeof code === "string" && !!code.trim());
  const ids = (items: unknown): items is number[] => Array.isArray(items)
    && items.every(id => typeof id === "number" && Number.isSafeInteger(id) && id > 0);
  if (!codes(row.permissionCodesAdded) || !codes(row.permissionCodesRemoved)
    || !ids(row.menuIdsAdded) || !ids(row.menuIdsRemoved)) return null;
  return {
    permissionCodesAdded: row.permissionCodesAdded, permissionCodesRemoved: row.permissionCodesRemoved,
    menuIdsAdded: row.menuIdsAdded, menuIdsRemoved: row.menuIdsRemoved,
  };
}

function isSnapshotRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const isQuotaCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** B190 returns an authoritative overview in the approval error's details. */
export function readF4QuotaApprovalConflict(details: unknown, quotaCode: string) {
  if (!isSnapshotRecord(details) || !isSnapshotRecord(details.conflict)) return undefined;
  const { conflict, quotaRows } = details;
  const { expectedMonthlyQuota, requestedMonthlyQuota } = conflict;
  if (conflict.quotaCode !== quotaCode || conflict.authoritativeReread !== true
    || !isQuotaCount(expectedMonthlyQuota) || !isQuotaCount(requestedMonthlyQuota)
    || !Array.isArray(quotaRows) || !quotaRows.every((row: unknown): row is Record<string, unknown> =>
      isSnapshotRecord(row) && typeof row.quotaCode === "string" && !!row.quotaCode.trim())) return undefined;
  const row = quotaRows.find(row => row.quotaCode === quotaCode);
  if (!row) return { expectedMonthlyQuota, requestedMonthlyQuota, latest: null };
  const { monthlyQuota, current } = row;
  if (!isQuotaCount(monthlyQuota) || !isQuotaCount(current)) return undefined;
  return { expectedMonthlyQuota, requestedMonthlyQuota, latest: { monthlyQuota, current } };
}

function readH3MissionTarget(value: unknown): A2OperationRow["missionTarget"] {
  if (!isSnapshotRecord(value)) return undefined;
  const { actionRoute, productName } = value;
  if (typeof actionRoute !== "string" || !/^\/pages\/\S+$/.test(actionRoute)
    || (productName !== null && (typeof productName !== "string" || !productName.trim()))) return undefined;
  return { actionRoute, productName };
}

function isSnapshotReward(value: unknown): value is OpsVRankRewardItem & Record<string, unknown> {
  if (!isSnapshotRecord(value) || typeof value.id !== "string" || !value.id.trim()) return false;
  switch (value.type) {
    case "usdt":
    case "uvt":
      return typeof value.amountText === "string" && /^\d{1,12}(?:\.\d{1,6})?$/.test(value.amountText)
        && (value.amount === undefined || (typeof value.amount === "number" && Number.isFinite(value.amount)));
    case "voucher": return typeof value.voucherId === "string" && !!value.voucherId.trim();
    case "sku": return typeof value.skuId === "string" && !!value.skuId.trim();
    case "custom": return typeof value.custom === "string" && !!value.custom.trim();
    default: return false;
  }
}

function readSnapshotBenefits(row: Record<string, unknown>): V8PromotionBenefits | undefined {
  const rate = (value: unknown) => rankPurchaseRate(typeof value === "number" ? String(value) : value);
  const purchaseL1Rate = rate(row.purchaseL1Rate);
  const purchaseL2Rate = rate(row.purchaseL2Rate);
  const monthlySalaryUsdt = typeof row.monthlySalaryUsdt === "string" && /^\d{1,12}(?:\.\d{1,6})?$/.test(row.monthlySalaryUsdt)
    ? row.monthlySalaryUsdt : undefined;
  return purchaseL1Rate || purchaseL2Rate || monthlySalaryUsdt ? { purchaseL1Rate, purchaseL2Rate, monthlySalaryUsdt } : undefined;
}

function readV8PromotionSnapshot(value: unknown): V8PromotionSnapshot | undefined {
  if (!isSnapshotRecord(value)) return undefined;
  const { originalRank, v8Rewards, v7, v8 } = value;
  if (typeof originalRank !== "string" || !/^V[0-8]$/.test(originalRank)
    || (v8Rewards != null && !Array.isArray(v8Rewards))
    || (v7 != null && !isSnapshotRecord(v7)) || (v8 != null && !isSnapshotRecord(v8))) return undefined;
  const rewardName = (name: unknown) => typeof name === "string" ? name.trim() || undefined : undefined;
  const rewards = v8Rewards?.every(isSnapshotReward) ? v8Rewards.map(reward => ({
    ...reward,
    voucherName: rewardName(reward.voucherName),
    skuName: rewardName(reward.skuName),
  })) : undefined;
  const from = v7 ? readSnapshotBenefits(v7) : undefined;
  const to = v8 ? readSnapshotBenefits(v8) : undefined;
  return rewards || from || to ? { originalRank, v8Rewards: rewards, v7: from, v8: to } : undefined;
}

function isDisclosureLanguageScope(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const scope = value.trim();
  if (scope === "en" || scope === "zh+vi" || scope === "zh+vi+en") return true;
  const codes = scope.split("+");
  return scope.startsWith("zh+vi+en+") && new Set(codes).size === codes.length
    && codes.slice(3).every(code => INTERFACE_LANGUAGES.some(language => language.code === code));
}

export function readA2DisclosureVersion(value: unknown, jurisdiction: string, version: string): DisclosureVersionItemView | undefined {
  const row = value as Partial<DisclosureVersionItemView> | null | undefined;
  if (row?.jurisdiction !== jurisdiction || row.version !== version || typeof row.status !== "string"
    || !isDisclosureLanguageScope(row.languageScope)
    || typeof row.effectiveDate !== "string" || typeof row.requiresReack !== "boolean"
    || typeof row.zh !== "string" || typeof row.vi !== "string" || typeof row.en !== "string"
    || !Array.isArray(row.chapters) || row.chapters.length !== 7
    || !row.chapters.every((chapter) => chapter?.jurisdiction === jurisdiction && chapter.version === version
      && typeof chapter.no === "string" && /^0[1-7]$/.test(chapter.no)
      && typeof chapter.zh === "string" && typeof chapter.vi === "string" && typeof chapter.en === "string"
      && typeof chapter.zhBody === "string" && typeof chapter.viBody === "string" && typeof chapter.enBody === "string")
    || new Set(row.chapters.map((chapter) => chapter.no)).size !== 7) return undefined;
  return { ...row, languageScope: row.languageScope.trim() } as DisclosureVersionItemView;
}

function readDisclosureCountryCodes(value: unknown): string[] | null | undefined {
  if (value === null) return null;
  return Array.isArray(value) && value.every(code => typeof code === "string" && code.trim()) ? value : undefined;
}

function readI5DisclosureReview(value: unknown, operation: BackendTicket["operationCode"]): I5DisclosureReview | undefined {
  if (!value || typeof value !== "object") return undefined;
  const {
    kind, jurisdiction, version, expectedVersion, revision, contentHash, draft, chapters,
    previousVersion, previousVersionSummary, draftMatchesFrozenEvidence, originalCountryCodes, targetCountryCodes,
  } = value as Record<string, unknown>;
  if (typeof jurisdiction !== "string" || !jurisdiction.trim() || typeof version !== "string" || !version.trim()) return undefined;
  if (kind === "MATRIX" && operation === "i5_matrix_configure" && typeof expectedVersion === "string") {
    return { kind, jurisdiction, version, expectedVersion,
      originalCountryCodes: readDisclosureCountryCodes(originalCountryCodes),
      targetCountryCodes: readDisclosureCountryCodes(targetCountryCodes) };
  }
  if (kind !== "PUBLISH" || (operation !== "i4_disclosure_publish" && operation !== "i5_disclosure_publish")) return undefined;
  const frozen = draft && typeof draft === "object" ? readA2DisclosureVersion({ ...draft, chapters }, jurisdiction, version) : undefined;
  const previous = typeof previousVersion === "string" && previousVersion.trim() ? previousVersion : undefined;
  // The frozen previous summary omits the jurisdiction on the version and both identifiers on each chapter.
  const summary = previousVersionSummary as { chapters?: unknown } | null | undefined;
  const previousRow = previous && previous !== version && Array.isArray(summary?.chapters)
    ? readA2DisclosureVersion({ ...summary, jurisdiction,
      chapters: summary.chapters.map(chapter => ({ ...chapter, jurisdiction, version: previous })) }, jurisdiction, previous)
    : undefined;
  return {
    kind, jurisdiction, version,
    draft: frozen?.status.toLowerCase() === "draft"
      && typeof revision === "number" && Number.isSafeInteger(revision) && revision > 0 && frozen.revision === revision
      && typeof contentHash === "string" && /^[a-f0-9]{64}$/.test(contentHash) && frozen.contentHash === contentHash ? frozen : undefined,
    previousVersion: previousVersion === null ? null : previous,
    previousVersionSummary: previousVersionSummary === null ? null
      : previousRow && ["published", "archived"].includes(previousRow.status.toLowerCase()) ? previousRow : undefined,
    draftMatchesFrozenEvidence: typeof draftMatchesFrozenEvidence === "boolean" || draftMatchesFrozenEvidence === null
      ? draftMatchesFrozenEvidence : undefined,
  };
}

type A2DisclosureSide =
  | { state: "available"; version: string; languageScope: string[] }
  | { state: "first_publish" }
  | { state: "missing_evidence"; version?: string };

type A2DisclosureText =
  | { state: "available"; text: string }
  | { state: "out_of_scope" | "first_publish" | "missing_evidence" };

function disclosureText(side: A2DisclosureSide, code: string, text: unknown): A2DisclosureText {
  if (side.state !== "available") return { state: side.state };
  if (!side.languageScope.includes(code)) return { state: "out_of_scope" };
  return typeof text === "string" && text.trim() ? { state: "available", text } : { state: "missing_evidence" };
}

/** Project the additional-language comparison from the publish ticket's frozen versions. */
export function a2DisclosureTranslationDiff(review: A2OperationRow["disclosureReview"]) {
  if (review?.kind !== "PUBLISH") return undefined;
  const previous = review.previousVersionSummary;
  const draft = review.draft;
  const before: A2DisclosureSide = previous
    ? { state: "available", version: previous.version, languageScope: previous.languageScope.split("+") }
    : isFirstA2DisclosurePublish(review) ? { state: "first_publish" }
      : { state: "missing_evidence", version: review.previousVersion ?? undefined };
  const after: A2DisclosureSide = draft
    ? { state: "available", version: draft.version, languageScope: draft.languageScope.split("+") }
    : { state: "missing_evidence", version: review.version };
  const beforeScope = before.state === "available" ? before.languageScope : undefined;
  const afterScope = after.state === "available" ? after.languageScope : undefined;
  const scopeChanged = beforeScope && afterScope
    ? beforeScope.length !== afterScope.length || beforeScope.some(code => !afterScope.includes(code))
    : null;
  const codes = [...new Set([...(beforeScope ?? []), ...(afterScope ?? [])])]
    .filter(code => !["zh", "vi", "en"].includes(code));
  const chapterNumbers = ["01", "02", "03", "04", "05", "06", "07"];
  const languages = codes.map(code => {
    const compare = (oldText: unknown, newText: unknown) => {
      const oldValue = disclosureText(before, code, oldText);
      const newValue = disclosureText(after, code, newText);
      const changed = oldValue.state === "available" && newValue.state === "available"
        ? oldValue.text !== newValue.text : null;
      return { before: oldValue, after: newValue, changed };
    };
    return {
      code,
      summary: compare(previous?.translations?.[code], draft?.translations?.[code]),
      chapters: chapterNumbers.map(no => {
        const oldChapter = previous?.chapters.find(chapter => chapter.no === no);
        const newChapter = draft?.chapters.find(chapter => chapter.no === no);
        return {
          no,
          title: compare(oldChapter?.titleTranslations?.[code], newChapter?.titleTranslations?.[code]),
          body: compare(oldChapter?.bodyTranslations?.[code], newChapter?.bodyTranslations?.[code]),
        };
      }),
    };
  });
  return {
    before, after, scopeChanged, languages,
    changedSummaryLanguages: languages.filter(language => language.summary.changed === true).map(language => language.code),
    changedChapterNumbers: chapterNumbers.filter(no => languages.some(language => language.chapters
      .some(chapter => chapter.no === no && (chapter.title.changed === true || chapter.body.changed === true)))),
  };
}

function roleGrantsReview(diff: A2RoleGrantsDiff, permissions?: ReadonlyMap<string, A8Permission>, menus?: ReadonlyMap<number, A7MenuTreeNode>): A2RoleGrantsReview {
  const permission = (code: string) => {
    const entry = permissions?.get(code);
    return { code, name: entry ? permLabel(code, entry) : null,
      catalogueStatus: (entry ? "found" : permissions ? "missing" : "unavailable") as A2CatalogueStatus };
  };
  const menu = (id: number) => {
    const entry = menus?.get(id);
    return { id, name: entry ? menuLabel(entry) : null,
      catalogueStatus: (entry ? "found" : menus ? "missing" : "unavailable") as A2CatalogueStatus };
  };
  return {
    permissionsAdded: diff.permissionCodesAdded.map(permission), permissionsRemoved: diff.permissionCodesRemoved.map(permission),
    menusAdded: diff.menuIdsAdded.map(menu), menusRemoved: diff.menuIdsRemoved.map(menu),
  };
}

type GrantCatalogues = {
  permissions?: Promise<Map<string, A8Permission>>;
  menus?: Promise<Map<number, A7MenuTreeNode>>;
};

/** Optional names never add an A2 read/approval permission requirement or invalidate a ticket receipt. */
async function withRoleGrantsNames(rows: A2OperationRow[], signal?: AbortSignal, names: GrantCatalogues = {}): Promise<A2OperationRow[]> {
  const diffs = rows.flatMap(row => row.roleGrantsDiff ? [row.roleGrantsDiff] : []);
  if (!diffs.length) return rows;
  const authorities = useAdminAuth.getState().session?.authorities ?? [];
  const [permissions, menus] = await Promise.allSettled([
    (async () => {
      if (!authorities.includes("platform_a8_read") || !diffs.some(diff => diff.permissionCodesAdded.length || diff.permissionCodesRemoved.length)) return undefined;
      if (names.permissions) {
        const cached = await names.permissions;
        if (diffs.every(diff => [...diff.permissionCodesAdded, ...diff.permissionCodesRemoved].every(code => cached.has(code)))) return cached;
      }
      const read = readPermissionNames(signal);
      names.permissions = read;
      try { return await read; } catch (error) { delete names.permissions; throw error; }
    })(),
    (async () => {
      if (!authorities.includes("platform_a7_read") || !diffs.some(diff => diff.menuIdsAdded.length || diff.menuIdsRemoved.length)) return undefined;
      if (names.menus) {
        const cached = await names.menus;
        if (diffs.every(diff => [...diff.menuIdsAdded, ...diff.menuIdsRemoved].every(id => cached.has(id)))) return cached;
      }
      const read = readMenuNames();
      names.menus = read;
      try { return await read; } catch (error) { delete names.menus; throw error; }
    })(),
  ]);
  signal?.throwIfAborted();
  return rows.map(row => row.roleGrantsDiff ? { ...row, roleGrantsReview: roleGrantsReview(row.roleGrantsDiff,
    permissions.status === "fulfilled" ? permissions.value : undefined,
    menus.status === "fulfilled" ? menus.value : undefined) } : row);
}

async function readPermissionNames(signal?: AbortSignal) {
  const catalogue = new Map<string, A8Permission>();
  let total = Infinity;
  for (let pageNum = 1; catalogue.size < total; pageNum++) {
    signal?.throwIfAborted();
    const page = await fetchA8Permissions({ pageNum, pageSize: 100 }, signal);
    total = page.total;
    if (!page.records.length && catalogue.size < total) throw new Error("A8_CATALOG_TRUNCATED");
    for (const permission of page.records) {
      if (catalogue.has(permission.permissionCode)) throw new Error("A8_CATALOG_DUPLICATE_PAGE");
      catalogue.set(permission.permissionCode, permission);
    }
    if (pageNum >= 1000 || catalogue.size > total) throw new Error("A8_CATALOG_INCOMPLETE");
  }
  return catalogue;
}

async function readMenuNames() {
  const catalogue = new Map<number, A7MenuTreeNode>();
  const walk = (node: A7MenuTreeNode) => { catalogue.set(node.id, node); node.children.forEach(walk); };
  (await fetchA7MenusOverview()).tree.forEach(walk);
  return catalogue;
}

/** The bell shows the added permissions' names unless the ticket also changes menus. */
export function readBellGrantNames(rows: A2OperationRow[], signal: AbortSignal) {
  const additions = rows.filter(row => {
    const diff = row.roleGrantsDiff;
    return row.operationCode === "a6_role_grants_update" && diff && diff.permissionCodesAdded.length > 0
      && !diff.menuIdsAdded.length && !diff.menuIdsRemoved.length;
  });
  if (!additions.length) return;
  return withRoleGrantsNames(additions, signal).then(named => {
    const replacements = new Map(additions.map((row, index) => [row, named[index]]));
    return rows.map(row => replacements.get(row) ?? row);
  });
}

const INVALID_F4_BUSINESS_RESULT = "A2_F4_BUSINESS_RESULT_INVALID";

function isF4SettlementOperation(operationCode: BackendTicket["operationCode"]) {
  return operationCode === "f4_pool_settle" || operationCode === "f4_leaderboard_period_payout";
}

/** B134 omits results for older tickets. A present result must match the approval or attempt contract. */
function readF4SettlementResult(value: unknown): F4ApprovalBusinessResult | F4ApprovalAttemptResult | undefined {
  if (value === undefined) return undefined;
  const invalid = () => new Error(INVALID_F4_BUSINESS_RESULT);
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const { status, creditedCount, amountsByCurrency, settlementKey, reasonCode, attemptedAt } = value as Record<string, unknown>;
  if (amountsByCurrency === null || typeof amountsByCurrency !== "object" || Array.isArray(amountsByCurrency)) throw invalid();
  const entries = Object.entries(amountsByCurrency);
  if (status === "NOT_EXECUTED" && creditedCount === 0 && entries.length === 0) {
    if (typeof attemptedAt === "string" && attemptedAt.endsWith("Z") && Number.isFinite(Date.parse(attemptedAt)) && settlementKey === undefined
      && (reasonCode === "F4_LEADERBOARD_PAUSED" || reasonCode === "COVERAGE_BELOW_REDLINE")) return { status, reasonCode, attemptedAt };
    if (attemptedAt === undefined && typeof settlementKey === "string" && settlementKey.trim()
      && typeof reasonCode === "string" && /^[A-Z][A-Z0-9_]*$/.test(reasonCode)) return { status, reasonCode, settlementKey };
  }
  if (status !== "EXECUTED" || typeof creditedCount !== "number" || !Number.isSafeInteger(creditedCount) || creditedCount <= 0
    || typeof settlementKey !== "string" || !settlementKey.trim() || !entries.length || attemptedAt !== undefined || reasonCode !== undefined) throw invalid();
  const amounts = entries.map(([currency, amount]) => {
    const decimal = typeof amount === "string" ? f4Decimal(amount) : null;
    if (!/^[A-Z][A-Z0-9]*$/.test(currency) || decimal === null || decimal.startsWith("-") || !/[1-9]/.test(decimal)) throw invalid();
    return [currency, decimal] as const;
  });
  return { status, creditedCount, amountsByCurrency: Object.fromEntries(amounts), settlementKey };
}

function readF4ApprovalAttempt(value: unknown) {
  const result = readF4SettlementResult(value);
  if (result && !("attemptedAt" in result)) throw new Error(INVALID_F4_BUSINESS_RESULT);
  return result;
}

function optionalIdentifier(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function h6Amount(value: unknown) {
  return typeof value === "string" && /^\d{1,12}(?:\.\d{1,6})?$/.test(value) ? value : undefined;
}

function h6PositiveInt(value: unknown) {
  return isQuotaCount(value) && value > 0 ? value : undefined;
}

function h6Valuation(value: unknown): H6Valuation | undefined {
  if (!isSnapshotRecord(value)) return undefined;
  // B294 emits all six totals as strings, including tickets. Estimates can have twelve decimal places.
  const estimate = (v: unknown) => typeof v === "string" && /^\d+(?:\.\d{1,12})?$/.test(v) ? v : undefined;
  return {
    directUsdt: estimate(value.directUsdt),
    dailyEstimateUsdt: estimate(value.dailyEstimateUsdt),
    deviceEstimateUsdt: estimate(value.deviceEstimateUsdt),
    coverageIncrementUsdt: estimate(value.coverageIncrementUsdt),
    uvt: estimate(value.uvt),
    tickets: typeof value.tickets === "string" && /^\d+$/.test(value.tickets) ? value.tickets : undefined,
  };
}

function h6Recheck(code: unknown, message: unknown): H6CheckReason | undefined {
  if (code === 503 && message === H6_UNAVAILABLE) return message;
  if (code === 409) return H6_REJECTIONS.find(reason => reason === message);
}

// A partial receipt can identify a different ticket even when it has no usable state.
function h6BatchConflicts(value: unknown, proposalId: string, batchId: string) {
  return isSnapshotRecord(value) && (value.proposalId != null && value.proposalId !== proposalId
    || value.batchId != null && value.batchId !== batchId);
}

function readH6Batch(value: unknown): A2H6Batch | undefined {
  if (!isSnapshotRecord(value)) return undefined;
  const state = H6_BATCH_STATES.find(item => item === value.state);
  const batchId = optionalIdentifier(value.batchId);
  if (!state || !batchId || !isH6ProposalId(value.proposalId)) return undefined;
  const check = value.checkResult;
  return {
    batchId, proposalId: value.proposalId, state,
    total: h6PositiveInt(value.total),
    generated: isQuotaCount(value.generated) ? value.generated : undefined,
    perUser: value.perUser === null ? null : h6PositiveInt(value.perUser),
    validDays: h6PositiveInt(value.validDays),
    usdt: h6Amount(value.usdt),
    uvt: h6Amount(value.uvt),
    tickets: h6PositiveInt(value.tickets),
    productNo: optionalIdentifier(value.productNo),
    productName: optionalIdentifier(value.productName),
    trialDays: h6PositiveInt(value.trialDays),
    makerId: h6PositiveInt(value.makerId),
    maker: optionalIdentifier(value.maker),
    makerIdentity: parseAdminIdentity(value.makerIdentity),
    submittedAt: optionalIdentifier(value.submittedAt),
    checkerId: h6PositiveInt(value.checkerId),
    checker: optionalIdentifier(value.checker),
    checkerIdentity: parseAdminIdentity(value.checkerIdentity),
    approvedAt: optionalIdentifier(value.approvedAt),
    submittedValue: h6Valuation(value.submittedValue),
    checkedValue: h6Valuation(value.checkedValue),
    checkResult: check === "APPROVED" || check === H6_UNAVAILABLE ? check : H6_REJECTIONS.find(reason => reason === check),
  };
}

export function a2H6Status(batch: A2H6Batch): A2OperationRow["status"] {
  switch (batch.state) {
    case "PENDING": return "pending";
    case "REJECTED": return "rejected";
    case "WITHDRAWN": return "withdrawn";
    default: return "approved"; // FAILED and EXPIRED describe generation and validity, not the approval.
  }
}

function h6ReviewComplete(batch: A2H6Batch | undefined) {
  if (batch?.state !== "PENDING" || !batch.total || !batch.validDays || batch.perUser === undefined) return false;
  if (!batch.usdt && !batch.uvt && !batch.tickets && !batch.productNo) return false;
  if (!!batch.productNo !== !!batch.trialDays) return false;
  const v = batch.submittedValue;
  if (!v?.directUsdt || !v.dailyEstimateUsdt || !v.deviceEstimateUsdt || !v.coverageIncrementUsdt || !v.uvt || !v.tickets) return false;
  // Valuations are validated decimal strings. A nonzero component requires its per-code reward.
  const nonzero = (amount: string) => /[1-9]/.test(amount);
  if (nonzero(v.directUsdt) && !batch.usdt) return false;
  if (nonzero(v.uvt) && !batch.uvt) return false;
  if (nonzero(v.tickets) && !batch.tickets) return false;
  if ((nonzero(v.dailyEstimateUsdt) || nonzero(v.deviceEstimateUsdt)) && !batch.productNo) return false;
  return true;
}

function readSponsorSnapshot(ticket: Pick<BackendTicket, "operationCode" | "sponsorChangeSnapshot" | "sponsorChangeResult" | "staleReasons">, status: string) {
  if (ticket.operationCode !== SPONSOR_OP) return undefined;
  const snapshot = ticket.sponsorChangeSnapshot;
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return undefined;
  const value = "preview" in snapshot ? snapshot
    : { preview: snapshot, result: ticket.sponsorChangeResult, staleReasons: ticket.staleReasons };
  try { return parseSponsorTicketSnapshot(value, status); }
  catch (error) {
    if (error instanceof Error && error.message === "ADMIN_IDENTITY_INVALID") throw error;
    return undefined;
  }
}

function fromTicket(ticket: BackendTicket, tolerateUnreadableResult = false): A2OperationRow {
  const h6 = ticket.operationCode === H6_BATCH_OPERATION;
  if (h6 && (!hasProposalTicketFacts(ticket) || !isH6ProposalId(ticket.id) || !optionalIdentifier(ticket.obj)
    || ticket.status === "expired" || h6BatchConflicts(ticket.giftCodeBatch, ticket.id, ticket.obj))) throw new A2ProposalReceiptIncompleteError();
  const giftCodeBatch = h6 ? readH6Batch(ticket.giftCodeBatch) : undefined;
  if (giftCodeBatch && a2H6Status(giftCodeBatch) !== ticket.status) throw new A2ProposalReceiptIncompleteError();
  const h6ReviewIncomplete = h6 && ticket.status === "pending" && !h6ReviewComplete(giftCodeBatch);
  if (typeof ticket.canApprove !== "boolean" || typeof ticket.canReject !== "boolean") throw new Error("A2_TICKET_DECISION_CAPABILITY_INVALID");
  if (ticket.objDisplayName != null && typeof ticket.objDisplayName !== "string") throw new Error("A2_TICKET_OBJECT_DISPLAY_NAME_INVALID");
  const ambassadorTicket = !!ticket.ambassadorMaterialProposal
    || !ticket.ruleTaskAction && /F\.ambassador\.\d+\.status|(?:批准|驳回)大使申请/.test(`${ticket.obj} ${ticket.action}`);
  let ambassadorMaterialProposal: F4AmbassadorMaterialProposal | undefined;
  let ambassadorMaterialError: string | undefined;
  if (ambassadorTicket) {
    const packet = ticket.ambassadorMaterialProposal;
    const approval = packet?.applicationDecision === "APPROVE";
    const pending = normalizeStatus(ticket.status) === "pending";
    if (!packet || !Number.isSafeInteger(packet.applicationId) || !Number.isSafeInteger(packet.materialRevision)
      || !packet.businessReview || !packet.financeReview || !Array.isArray(packet.approvalBlockers)) {
      if (pending) ambassadorMaterialError = "大使材料摘要未能读取，不能执行。请核对材料读取权限、刷新原工单；旧提案须补齐后重新发起。";
    } else {
      ambassadorMaterialProposal = {
        ...packet,
        businessReview: { ...packet.businessReview, reviewerIdentity: parseAdminIdentity(packet.businessReview.reviewerIdentity) },
        financeReview: { ...packet.financeReview, reviewerIdentity: parseAdminIdentity(packet.financeReview.reviewerIdentity) },
      };
      if (pending && !["APPROVE", "REJECT"].includes(packet.applicationDecision ?? "")) {
        ambassadorMaterialError = "原申请的批准或驳回意图未能核实，不能执行，请刷新原工单。";
      } else if (pending && approval && (packet.expectedMaterialRevision == null || packet.expectedMaterialRevision !== packet.materialRevision)) {
        ambassadorMaterialError = ambassadorApprovalBlocker("MATERIAL_REVISION_STALE");
      } else if (pending && packet.canApprove !== true) {
        ambassadorMaterialError = packet.approvalBlockers.map(ambassadorApprovalBlocker).join("；") || "本申请尚未满足执行条件，请刷新材料核对。";
      }
    }
  }
  let phoneCalibrationProposal: PhoneProposalView | undefined;
  let phoneCalibrationError: string | undefined;
  if (!ticket.ruleTaskAction && ticket.obj === "phone-calibration") {
    try {
      phoneCalibrationProposal = parsePhoneProposalView(JSON.parse(ticket.phoneCalibrationProposal ?? "null"));
    } catch { phoneCalibrationError = "手机规则申请的详情加载失败，不能执行；可取消后重新提交。"; }
  }
  const roleGrantsDiff = readRoleGrantsDiff(ticket.roleGrantsDiff);
  const withdrawalSource = ticket.operationCode === "d5_withdrawal_limits" || !ticket.operationCode && ticket.action === "放宽提现参数" ? "D5"
    : ticket.operationCode === "d7_payout_vnd_config" || !ticket.operationCode && ticket.action === "放宽越南盾提现参数" ? "D7" : undefined;
  let payoutResults: Pick<A2OperationRow, "businessResult" | "lastApprovalAttemptResult" | "f4ResultUnreadable"> = {};
  if (isF4SettlementOperation(ticket.operationCode)) {
    try {
      const businessResult = readF4SettlementResult(ticket.businessResult);
      if (businessResult && "attemptedAt" in businessResult) throw new Error(INVALID_F4_BUSINESS_RESULT);
      payoutResults = { businessResult, lastApprovalAttemptResult: readF4ApprovalAttempt(ticket.lastApprovalAttemptResult) };
    } catch (error) {
      if (!tolerateUnreadableResult || !(error instanceof Error) || error.message !== INVALID_F4_BUSINESS_RESULT) throw error;
      payoutResults = { f4ResultUnreadable: true };
    }
  }
  return {
    ...payoutResults,
    ...(giftCodeBatch ? { giftCodeBatch } : {}),
    ...(h6ReviewIncomplete ? { h6ReviewIncomplete: true } : {}),
    ...(ticket.approvalFailureReason ? { approvalFailureReason: ticket.approvalFailureReason } : {}),
    missionTarget: readH3MissionTarget(ticket.missionTarget),
    roleGrantsDiff,
    roleGrantsReview: roleGrantsDiff ? roleGrantsReview(roleGrantsDiff) : null,
    disclosureReview: readI5DisclosureReview(ticket.disclosureReview, ticket.operationCode),
    v8PromotionSnapshot: readV8PromotionSnapshot(ticket.v8PromotionSnapshot),
    ...(ticket.operationCode === SPONSOR_OP ? {
      sponsorChangeSnapshot: readSponsorSnapshot(ticket, normalizeStatus(ticket.status)),
    } : {}),
    ruleTaskAction: ticket.ruleTaskAction ?? undefined,
    approveDeniedMessage: ticket.approveDeniedMessage ? formatAdminApiError(ticket.approveDeniedMessage, "这个账号没有批准这张单的权限")
      : h6ReviewIncomplete ? ADMIN_ERROR_MESSAGES.A2_TICKET_DECISION_CAPABILITY_INVALID : undefined,
    rejectDeniedMessage: ticket.rejectDeniedMessage ? formatAdminApiError(ticket.rejectDeniedMessage, "这个账号没有驳回这张单的权限") : undefined,
    ...(ambassadorMaterialProposal ? { ambassadorMaterialProposal } : {}),
    ...(ambassadorMaterialError ? { ambassadorMaterialError } : {}),
    ...(phoneCalibrationProposal ? { phoneCalibrationProposal } : {}),
    ...(phoneCalibrationError ? { phoneCalibrationError } : {}),
    canApprove: ticket.canApprove && (!h6 || !ticket.mine && ticket.status === "pending"
      && ticket.coverageCheckOnApproval === true && !h6ReviewIncomplete),
    canReject: ticket.canReject && (!h6 || !ticket.mine && ticket.status === "pending"),
    ...(ticket.coverageCheckOnApproval === true ? { coverageCheckOnApproval: true } : {}),
    ...(ticket.operationCode ? { operationCode: ticket.operationCode } : {}),
    createRequestId: optionalIdentifier(ticket.createRequestId),
    resultSkuId: normalizeStatus(ticket.status) === "approved" ? optionalIdentifier(ticket.resultSkuId) : undefined,
    ...(ticket.retiredOperation === true ? { retiredOperation: true } : {}),
    fundEffect: ticket.fundEffect ?? undefined,
    refundOrderNo: ticket.refundOrderNo ?? undefined,
    ...(ticket.refundAmountUsdt != null && Number(ticket.refundAmountUsdt) > 0
      ? { refundAmountUsdt: Number(ticket.refundAmountUsdt) } : {}),
    originalAmountUsdt: readE4Money(ticket.originalAmountUsdt),
    refundAmountUsdtText: readE4Money(ticket.refundAmountUsdt),
    refundReason: ticket.reason ?? null,
    id: ticket.id,
    action: ticket.action,
    obj: ticket.obj,
    objIdentity: parseAdminIdentity(ticket.objIdentity),
    proposedAlias: ticket.proposedAlias === undefined ? undefined : adminAlias(ticket.proposedAlias),
    objDisplayName: ticket.objDisplayName?.trim() || undefined,
    before: ticket.beforeValue?.trim() || "—",
    after: ticket.afterValue?.trim() || "—",
    ...(withdrawalSource && ticket.changes != null ? { withdrawalChanges: readWithdrawalProposalChanges(withdrawalSource, ticket.changes) } : {}),
    operator: ticket.operator?.trim() || (h6 ? "—" : "系统"),
    operatorIdentity: parseAdminIdentity(ticket.operatorIdentity),
    operatorRole: ticket.operatorRole?.trim() || (h6 ? "—" : "super"),
    type: normalizeType(ticket.type),
    amplifies: !!ticket.amplifies,
    sos: !!ticket.sos,
    ts: formatTime(ticket.ts),
    rawTs: ticket.ts ?? undefined,
    mine: !!ticket.mine,
    roleGate: ticket.roleGate?.trim() || (h6 ? "—" : "超管"),
    reason: ticket.reason?.trim() || "—",
    status: normalizeStatus(ticket.status),
    rawStatus: ticket.status ?? undefined,
  };
}

type A2VoucherReversalResult =
  | { state: "available"; disposition?: string; skippedReason?: string; amountUsdt?: string }
  | { state: "missing_receipt" };

const F1_VOUCHER_REVERSAL_ACTION = "奖励发放 · 冲正 · 券";
const F1_VOUCHER_REVERSAL_RECEIPT = /^已冲正(?: · 券处置: ([A-Z][A-Z0-9_]*))?(?: · 未扣回原因: ([A-Z][A-Z0-9_]*))?(?: · 已扣回: (\d+(?:\.\d{1,6})?) USDT)?$/;

/** The history row identifies the decision; only the visible approved ticket carries the executed result. */
export function a2VoucherReversalResult(
  history: A2OperationHistory | null | undefined,
  operationQueue: readonly A2OperationRow[],
): A2VoucherReversalResult | undefined {
  if (!history || history.st !== "approved" || history.action !== F1_VOUCHER_REVERSAL_ACTION
    || (history.operationCode != null && history.operationCode !== "f_reward_payout_action")) return undefined;
  const ticket = operationQueue.find(item => item.id === history.id);
  if (ticket?.status !== "approved" || ticket.operationCode !== "f_reward_payout_action"
    || ticket.action !== F1_VOUCHER_REVERSAL_ACTION) return { state: "missing_receipt" };
  const match = F1_VOUCHER_REVERSAL_RECEIPT.exec(ticket.after);
  if (!match) return { state: "missing_receipt" };
  const [, disposition, skippedReason, amountUsdt] = match;
  if ((!disposition && !skippedReason && !amountUsdt) || (amountUsdt && !/[1-9]/.test(amountUsdt))) {
    return { state: "missing_receipt" };
  }
  return { state: "available", disposition, skippedReason, amountUsdt };
}

/** 单课奖励范围的前后值是对象，两界按 detailJson 原文保留十进制（PLAN §3d #7），显示按 TX-20 去尾零、加千分位，不舍入（F07）。 */
const REWARD_RANGE_CHANGED = "I7_LEARNING_REWARD_RANGE_CHANGED";
/** 放宽单的审批记录：后端单名固定，前后值是「1 – 150 UVT」这样的文字，和范围业务记录写成同一种「1–150 → 1–300 UVT」（ND4c）。 */
const REWARD_RANGE_TICKET = "放宽课程奖励范围";
const rangeBounds = (min: unknown, max: unknown) => {
  const low = i6Amount(min), high = i6Amount(max);
  return low && high ? `${amountDisplay(low)}–${amountDisplay(high)}` : undefined;
};
function rewardRangeDelta(detail: Record<string, unknown>) {
  const side = (value: unknown) => {
    const range = value && typeof value === "object" ? value as Record<string, unknown> : {};
    return rangeBounds(range.min, range.max);
  };
  const from = side(detail.from), to = side(detail.to);
  return from && to ? `${from} → ${to} UVT` : undefined;
}
function rewardRangeTicketDelta(before: unknown, after: unknown) {
  const side = (value: unknown) => {
    const bounds = typeof value === "string" ? /^\s*([\d.]+)\s*[–-]\s*([\d.]+)\s*(?:UVT)?\s*$/.exec(value) : null;
    return bounds ? rangeBounds(bounds[1], bounds[2]) : undefined;
  };
  const from = side(before), to = side(after);
  return from && to ? `${from} → ${to} UVT` : undefined;
}

function dailyReportDateRange(from: unknown, to: unknown) {
  const start = asText(from, "");
  const end = asText(to, "");
  const date = /^\d{4}-\d{2}-\d{2}$/;
  return date.test(start) && date.test(end) ? `${start} 至 ${end}` : undefined;
}

function dailyReportRemarkText(value: unknown) {
  if (!isSnapshotRecord(value)) return undefined;
  const name = asText(value.name, "");
  const range = dailyReportDateRange(value.startDate, value.endDate);
  return name && range ? `${name} ${range}` : undefined;
}

function dailyReportAuditDelta(action: string, detail: Record<string, unknown>) {
  switch (action) {
    case "B6_DAILY_REPORT_REMARK_CREATED": {
      const after = dailyReportRemarkText(detail.after);
      return after ? `— → ${after}` : "—";
    }
    case "B6_DAILY_REPORT_REMARK_UPDATED": {
      const before = dailyReportRemarkText(detail.before);
      const after = dailyReportRemarkText(detail.after);
      if (!before || !after) return "—";
      // 名称和日期都没变时说明只改了说明（列表里不展开说明原文）
      if (before === after && isSnapshotRecord(detail.before) && isSnapshotRecord(detail.after) && asText(detail.before.description, "") !== asText(detail.after.description, "")) return `${after}：改了说明`;
      return `${before} → ${after}`;
    }
    case "B6_DAILY_REPORT_REMARK_DELETED": {
      const before = dailyReportRemarkText(detail.before);
      return before ? `${before} → 已删除` : "—";
    }
    case "B6_DAILY_REPORT_EXPORT_RECORDED": {
      const { from, to, rowCount } = detail;
      const range = dailyReportDateRange(from, to);
      if (typeof rowCount !== "number" || !Number.isSafeInteger(rowCount) || rowCount < 0) return "—";
      return `${range ?? "—"} · ${rowCount.toLocaleString("zh-CN")} 天`;
    }
  }
}

function contentChanges(action: string, resourceType: string, detail: Record<string, unknown>): A2AuditLogRow["contentChanges"] {
  if ((action === "I9_IMPORTANT_NOTICE_TEMPLATE_SAVED" || resourceType === "DEVICE_E3_CONFIG") && isSnapshotRecord(detail.before) && isSnapshotRecord(detail.after)) {
    return { before: detail.before, after: detail.after };
  }
  // 客服资料只有随请求一起调整的 IM 留有双侧快照，不能从现有名册补前值。
  if (action === "M5_SUPPORT_AGENT_PROFILE_CHANGED" && ("beforeImTool" in detail || "beforeImLink" in detail)) {
    return {
      before: { imTool: detail.beforeImTool, imLink: detail.beforeImLink },
      after: { imTool: detail.afterImTool, imLink: detail.afterImLink },
    };
  }
}

function fromLog(log: BackendAuditLog): A2AuditLogRow {
  const rangeChange = log.action === REWARD_RANGE_CHANGED;
  const detail = rangeChange ? parseDetail(log.detailJson ? log.detailJson.replace(/("(?:from|to)"\s*:\s*\{[^{}]*\})/g, quoteRangeBounds) : log.detailJson) : parseDetail(log.detailJson);
  const action = asText(log.action, "UNKNOWN");
  const resourceType = asText(log.resourceType, "");
  const obj = resolveA2AuditObject(detail.obj, detail.resource, log.resourceType, log.resourceId);
  const beforeVal = detail.before ?? detail.oldValue ?? detail.beforePrice ?? detail.fromStatus ?? detail.from;
  const afterVal = detail.after ?? detail.newValue ?? detail.afterPrice ?? detail.toStatus ?? detail.to;
  const formatValue = action === H2_BUY_LIST_ACTION ? asTrialPurchaseAuditValue : asAuditValue;
  const rangeTicket = resourceType === "A2_OPERATION" && detail.action === REWARD_RANGE_TICKET;
  const delta = dailyReportAuditDelta(action, detail)
    ?? (rangeChange ? rewardRangeDelta(detail) : rangeTicket ? rewardRangeTicketDelta(beforeVal, afterVal) : undefined)
    ?? asText(detail.delta, beforeVal != null || afterVal != null ? `${formatValue(beforeVal)} → ${formatValue(afterVal)}` : "—");
  const actionLabel = action === "C6_REGISTRATION_RISK_PARAM_UPDATED"
    ? auditActionFieldLabel(action, detail.paramKey ?? detail.key ?? detail.field ?? log.resourceId)
    : auditActionFieldLabel(action, detail.field);
  return {
    ...(rangeChange && typeof detail.a2OperationId === "string" && detail.a2OperationId ? { a2OperationId: detail.a2OperationId } : {}),
    id: String(log.id ?? `${action}-${log.createdAt ?? Date.now()}`),
    ts: asText(detail.tsLabel, formatTime(log.createdAt)),
    createdAt: log.createdAt?.trim() || "",
    actor: asText(detail.actor ?? log.actorUsername, "系统"),
    actorIdentity: parseAdminIdentity(log.actorIdentity),
    role: asText(detail.role ?? log.actorType, "ADMIN"),
    action,
    actionLabel,
    approvalAction: resourceType === "A2_OPERATION" ? asText(detail.action, "") : undefined,
    operationCode: optionalIdentifier(log.operationCode ?? detail.operationCode),
    createRequestId: optionalIdentifier(log.createRequestId ?? detail.createRequestId),
    resultSkuId: optionalIdentifier(log.resultSkuId ?? detail.resultSkuId),
    contentChanges: contentChanges(action, resourceType, detail),
    beforeValue: typeof detail.before === "string" ? detail.before : undefined,
    afterValue: typeof detail.after === "string" ? detail.after : undefined,
    obj,
    resourceType,
    resourceId: asText(log.resourceId, ""),
    bizNo: asText(log.bizNo, ""),
    delta,
    domain: resolveA2AuditDomain(detail.sourceDomain, detail.domain, action, resourceType),
    ip: log.clientIp?.trim() || "—",
    result: log.result?.trim() || "SUCCESS",
    riskLevel: log.riskLevel?.trim() || "INFO",
    reason: asText(detail.reason, "—"),
    ...(detail.strongReminder === true && { strongReminder: true }),
    idempotencyKey: detail.idempotencyKey != null ? String(detail.idempotencyKey) : undefined,
    schemaVersion: asText(log.schemaVersion, "legacy"),
  };
}

function normalizeHistory(rows: BackendHistory[], operationQueue: A2OperationRow[]): A2OperationHistory[] {
  // History has no giftCodeBatch. The overview queue also includes processed tickets.
  const h6Batches = new Map(operationQueue.filter(ticket => ticket.giftCodeBatch).map(ticket => [ticket.id, ticket.giftCodeBatch]));
  return rows.map(row => {
    const { sponsorChangeSnapshot, sponsorChangeResult, staleReasons, ...history } = row;
    const giftCodeBatch = row.operationCode === H6_BATCH_OPERATION ? h6Batches.get(row.id) : undefined;
    return {
      ...history,
      initiatorIdentity: parseAdminIdentity(row.initiatorIdentity),
      handlerIdentity: parseAdminIdentity(row.handlerIdentity),
      ...(giftCodeBatch && a2H6Status(giftCodeBatch) === row.st ? { giftCodeBatch } : {}),
      ...(row.operationCode === SPONSOR_OP ? { sponsorChangeSnapshot: readSponsorSnapshot(row, row.st) } : {}),
      resultSkuId: row.st === "approved" ? optionalIdentifier(row.resultSkuId) : undefined,
    };
  });
}

async function normalizeOverview(data: BackendOverview, signal?: AbortSignal, names?: GrantCatalogues): Promise<A2Overview> {
  const stats = data.stats ?? {};
  const operationQueue = await withRoleGrantsNames((data.operationQueue ?? []).map(ticket => fromTicket(ticket, true)), signal, names);
  return {
    stats: {
      pendingTickets: toNumber(stats.pendingTickets),
      fundTickets: toNumber(stats.fundTickets),
      sosTickets: toNumber(stats.sosTickets),
      todayAuditEvents: toNumber(stats.todayAuditEvents),
      weeklyApproved: toNumber(stats.weeklyApproved),
      weeklyRejected: toNumber(stats.weeklyRejected),
      weeklyExpired: toNumber(stats.weeklyExpired),
      weeklyWithdrawn: toNumber(stats.weeklyWithdrawn),
    },
    operationQueue,
    operationHistory: normalizeHistory(data.operationHistory ?? [], operationQueue),
    mechanismParams: (data?.mechanismParams ?? []).map((row) => ({ ...row, locked: !!row.locked })),
    confirmCategories: (data?.confirmCategories ?? []).map((row) => ({ ...row })),
    recentLogs: (data?.recentLogs ?? []).map(fromLog),
  };
}

/** Jackson emits BigDecimal as JSON numbers. Keep the lexemes in B102's flat array of changes and network maps. */
function preserveWithdrawalChangeNumbers(text: string) {
  return text.replace(/("changes"\s*:\s*\[(?:[^"\[\]]|"(?:\\.|[^"\\])*")*\])|"(?:\\.|[^"\\])*"/g, (token, changes: string | undefined) => {
    if (!changes) return token;
    return changes.replace(/("(?:before|after|trc20|bep20|erc20)"\s*:\s*)(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*[,}])|"(?:\\.|[^"\\])*"/g,
      (match, key: string | undefined, number: string | undefined) => key ? `${key}"${number}"` : match);
  });
}

/** B134 amounts are JSON numbers. Retain the original decimal digits for the receipt. */
function preserveF4BusinessResultAmounts(text: string) {
  return text.replace(/("amountsByCurrency"\s*:\s*\{(?:[^"{}]|"(?:\\.|[^"\\])*")*\})|"(?:\\.|[^"\\])*"/g, (token, amounts: string | undefined) => {
    return amounts?.replace(/("[A-Z][A-Z0-9]*"\s*:\s*)(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*[,}])/g, '$1"$2"') ?? token;
  });
}

async function a2Request<T>(path: string, init?: RequestInit & { idempotencyPrefix?: string; commandKey?: string; strictOutcome?: boolean | "proposal"; f5Status?: boolean; f4Payout?: boolean; h6Approval?: boolean; createRequestId?: string }) {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (init?.commandKey) {
    headers.set("Idempotency-Key", init.commandKey);
  } else if (init?.idempotencyPrefix) {
    headers.set("Idempotency-Key", idempotencyKey(init.idempotencyPrefix));
  }

  let response: Response;
  try {
    response = await guardedFetch(`/api/admin/platform/audit${path}`, {
      ...init,
      headers,
      cache: "no-store",
    });
  } catch (error) {
    if (init?.commandKey) {
      throw new A2OutcomeUncertainError(error instanceof Error ? error.message : "A2_REQUEST_OUTCOME_UNKNOWN", init.commandKey);
    }
    throw error;
  }
  const result = (await response.text().then(text => {
    const exactMoney = text.replace(/("(?:originalAmountUsdt|refundAmountUsdt)"\s*:\s*)(-?\d+(?:\.\d+)?)(?=\s*[,}])/g, '$1"$2"');
    return JSON.parse(preserveF4BusinessResultAmounts(preserveWithdrawalChangeNumbers(exactMoney)));
  }).catch(() => null)) as ApiResult<T> | null;
  // 41a552fa checks coverage before the first F4 payout write. Other 503s remain unknown.
  const f4PayoutCoverageRefusal = init?.f4Payout === true && response.status === 503
    && result?.code === 503 && result.message === "COVERAGE_SNAPSHOT_UNAVAILABLE";
  // B294 reports its recheck via 409/503. Only these exact results warrant a
  // ticket readback. Keep the original key pending until that read agrees.
  const recheck = init?.h6Approval && response.status === result?.code ? h6Recheck(response.status, result.message) : undefined;
  if (recheck && init?.commandKey && response.headers.get("X-Nexion-Upstream-Outcome")?.trim().toLowerCase() !== "unknown") {
    throw new H6RecheckPending(init.commandKey, response.status, recheck, result?.data);
  }
  // classification-ok: Strict recovery rejects malformed envelopes and wrapped business 5xx even under HTTP 200; HTTP failure classification below remains shared.
  if (init?.commandKey && init.strictOutcome && (!result || !Number.isInteger(result.code)
      || result.code >= 500 && !f4PayoutCoverageRefusal || init.strictOutcome === true && result.code !== 0 && result.code < 400)) {
    throw new A2OutcomeUncertainError("提交结果未知，请到操作记录里核对。", init.commandKey);
  }

  if (init?.commandKey && !result) {
    throw new A2OutcomeUncertainError("A2_RESPONSE_UNREADABLE", init.commandKey);
  }

  const upstreamOutcomeUnknown =
    response.headers.get("X-Nexion-Upstream-Outcome")?.trim().toLowerCase() === "unknown"
    || result?.message?.trim().toUpperCase().includes("UPSTREAM_OUTCOME_UNKNOWN") === true
    || isIdempotencyOutcomeOpen(result?.message)
    // ba3befba: current maker authority can hide an already-created K1 ticket.
    // This refusal to expose the old receipt is not a verdict on its execution.
    || result?.message === "OPERATION_RESULT_UNKNOWN";
  if (init?.commandKey && upstreamOutcomeUnknown) {
    throw new A2OutcomeUncertainError(
      formatAdminApiError(result?.message, "A2_REQUEST_OUTCOME_UNKNOWN"), init.commandKey);
  }

  // F5 unlock and unfreeze guards refuse these exact commands before state, ledger or ticket writes.
  // A transport/unknown-outcome response still takes precedence above.
  const f5StatusRejected = init?.f5Status === true && /^\/operations\/[^/]+\/approve$/.test(path)
    && response.status === result?.code && (
      response.status === 409 && (result.message === "COMMISSION_USER_SUSPENDED" || result.message === "F5_COOLDOWN_DEADLINE_UNRECOVERABLE")
      || response.status === 422 && result.message === "COVERAGE_BELOW_REDLINE"
      || response.status === 503 && result.message === "COVERAGE_SNAPSHOT_UNAVAILABLE");
  if (!response.ok || !result || result.code !== 0) {
    // 🔴 带在途命令号时,只有**确定性拒绝**(4xx / 2xx 但业务码非 0)才算「这次没生效」。
    //   5xx 归确定失败 = 调用方 forget 命令号 = 下次重试铸新号 = 后端去重失效 = 资金动作双发。
    //   口径单源见 outcome-classification.ts(2026-08-06 全家族统一)。
    if (init?.commandKey && !f5StatusRejected && !f4PayoutCoverageRefusal && outcomeStaysUnknown(response.status, result?.code)) {
      throw new A2OutcomeUncertainError(
        formatAdminApiError(result?.message, `A2_REQUEST_OUTCOME_UNKNOWN_${response.status}`),
        init.commandKey,
      );
    }
    const attempt = init?.f4Payout && (result?.code === 409 && result.message === "F4_LEADERBOARD_PAUSED"
      || result?.code === 422 && result.message === "COVERAGE_BELOW_REDLINE")
      ? readF4ApprovalAttempt((result.data as { businessResult?: unknown } | undefined)?.businessResult) : undefined;
    if (attempt && attempt.reasonCode !== result?.message) throw new Error(INVALID_F4_BUSINESS_RESULT);
    const message = await monthlyTargetPoolErrorText(result?.message, result?.data, init?.createRequestId)
      ?? formatAdminApiError(result?.message, `A2_REQUEST_FAILED_${response.status}`, init?.method && init.method !== "GET" ? "write" : "read", result?.data);
    throw Object.assign(attempt ? new F4ApprovalBlockedError(message, attempt) : new Error(message), {
      status: response.ok && typeof result?.code === "number" ? result.code : response.status,
      httpStatus: response.status,
      apiCode: result?.code,
      details: result?.data,
      backendMessage: result?.message,
      f5StatusRejected,
      ...(f4PayoutCoverageRefusal ? { f4PayoutCoverageRefusal: true } : {}),
    });
  }
  if (init?.commandKey && response.ok && result.code === 0 && result.data == null) {
    throw new A2OutcomeUncertainError("A2_SUCCESS_RESPONSE_DATA_MISSING", init.commandKey);
  }

  return result.data as T;
}

function fileNameFromContentDisposition(header: string | null, fallback: string) {
  if (!header) return fallback;
  const encoded = header.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded.replace(/^"|"$/g, ""));
    } catch {
      return encoded.replace(/^"|"$/g, "");
    }
  }
  return header.match(/filename="?([^";]+)"?/i)?.[1] ?? fallback;
}

function downloadBlob(blob: Blob, fileName: string) {
  if (typeof document === "undefined") return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

type QueueFilter = A2AuditFilter & { status?: string; operationCode?: string; objectId?: string };
type TicketPage = { total: number; pageNum: number; pageSize: number; records: BackendTicket[] };
type PendingPage = TicketPage & { pendingCount: number; mineCount: number; sosCount: number; fundCount: number };
type HistoryPage = TicketPage & { operationHistory: BackendHistory[] };
type PageOptions = { pageNum: number; pageSize: number; locateId?: string };
type PendingOptions = PageOptions & { queueType: string; queueRole: string; linkedObject: string };
export type A2PendingView = A2Overview & Omit<PendingPage, "records"> & { pageRows: A2OperationRow[] };
export type A2RecordsView = A2Overview & { historyTotal: number; historyPage: number; matchingPending: A2OperationRow[] };

function countField(value: number) {
  return Number.isSafeInteger(value) && value >= 0;
}

function checkPage(page: TicketPage, size: number) {
  if (!page || !countField(page.total) || !Number.isSafeInteger(page.pageNum) || page.pageNum < 1
    || page.pageSize !== size || !Array.isArray(page.records)
    || page.records.length !== Math.min(size, Math.max(0, page.total - (page.pageNum - 1) * size))) {
    throw new Error("F2_APPROVAL_RESPONSE_INVALID");
  }
}

// Business views may require all matches for a particular object, status or operation.
// Never treat a partial page sequence as proof that a pending approval has disappeared.
async function matchingTickets(filter: QueueFilter, signal?: AbortSignal) {
  const epoch = adminAuthLifecycleEpoch();
  const query = buildA2FilterQuery(filter);
  for (const key of ["status", "operationCode", "objectId"] as const) {
    if (filter[key]) query.set(key, filter[key]);
  }
  const tickets: BackendTicket[] = [];
  const ids = new Set<string>();
  let total: number | undefined;
  query.set("pageSize", "100");
  for (let number = 1; ; number++) {
    query.set("pageNum", String(number));
    const page = await a2Request<TicketPage>(`/operations?${query}`, { signal });
    if (!adminReadCurrent(epoch)) throw new AdminAuthEpochChangedError();
    checkPage(page, 100);
    if (page.pageNum !== number || total !== undefined && page.total !== total) throw new Error("F2_APPROVAL_RESPONSE_INVALID");
    total = page.total;
    for (const row of page.records) {
      if (row?.id && ids.has(row.id)) throw new Error("F2_APPROVAL_RESPONSE_INVALID");
      if (row?.id) ids.add(row.id);
      tickets.push(row);
    }
    if (tickets.length === total) return tickets;
  }
}

// D8 的两块提现设置和 H3 的多个入口可能同时读取同一批工单。
// 只共用未完成的原始读取。不同账号或写后刷新不复用，各调用仍独立校验、筛选。
const queueReads = new Map<string, Promise<BackendTicket[]>>();

export async function fetchA2Operations(filter: QueueFilter, requireQueue = false): Promise<Pick<A2Overview, "operationQueue" | "operationQueueInvalidCount">> {
  const key = JSON.stringify([adminAuthLifecycleEpoch(), adminWriteRevision(), filter]);
  let task = queueReads.get(key);
  if (!task) {
    task = matchingTickets(filter).finally(() => queueReads.delete(key));
    queueReads.set(key, task);
  }
  const rows = await task;
  if (!requireQueue) return { operationQueue: rows.map(row => fromTicket(row, true)) };
  const operationQueue: A2OperationRow[] = [];
  let operationQueueInvalidCount = 0;
  for (const row of rows) {
    if (!row || typeof row.id !== "string" || !row.id || typeof row.obj !== "string" || typeof row.action !== "string"
      || !["pending", "approved", "rejected", "withdrawn", "expired"].includes(row.status ?? "")) {
      operationQueueInvalidCount += 1;
      continue;
    }
    try { operationQueue.push(fromTicket(row, true)); }
    catch { operationQueueInvalidCount += 1; }
  }
  return { operationQueue, operationQueueInvalidCount };
}

export async function fetchA2Operation(id: string, signal?: AbortSignal) {
  const data = await a2Request<{ ticket: BackendTicket; history: BackendHistory[] }>(
    `/operations/${encodeURIComponent(id)}`, { signal });
  if (!hasProposalTicketFacts(data?.ticket) || data.ticket.id !== id || !Array.isArray(data.history)
    || data.history.some(row => row.id !== id)) throw new Error("A2_TICKET_DECISION_CAPABILITY_INVALID");
  const [ticket] = await withRoleGrantsNames([fromTicket(data.ticket, true)], signal);
  return { ticket, history: normalizeHistory(data.history, [ticket]) };
}

export async function fetchA2Logs(filter: A2AuditFilter = {}, signal?: AbortSignal, limit = 500) {
  const query = buildA2FilterQuery(filter);
  query.set("limit", String(limit));
  const rows = await a2Request<BackendAuditLog[]>(`/logs?${query}`, { signal });
  if (!Array.isArray(rows)) throw new Error("F2_APPROVAL_RESPONSE_INVALID");
  return rows.map(fromLog);
}

export async function readPendingApprovalSummary(signal: AbortSignal) {
  const data = await a2Request<{ total: number; oldest?: BackendTicket | null }>("/operations/pending-summary?view=BELL", { signal, priority: "low" });
  signal.throwIfAborted();
  if (!data || !countField(data.total) || (data.total > 0) !== !!data.oldest
    || data.oldest && (!hasProposalTicketFacts(data.oldest) || data.oldest.status !== "pending")) {
    throw new Error("F2_APPROVAL_RESPONSE_INVALID");
  }
  return { total: data.total, oldest: data.oldest ? fromTicket(data.oldest, true) : null };
}

export async function readPendingApprovals(signal: AbortSignal): Promise<A2OperationRow[]> {
  const rows = await matchingTickets({ status: "pending" }, signal);
  signal.throwIfAborted();
  if (!rows.every(row => hasProposalTicketFacts(row) && row.status === "pending")) throw new Error("F2_APPROVAL_RESPONSE_INVALID");
  return rows.map(ticket => fromTicket(ticket, true)).filter(isActivePendingApproval);
}

/** Read only the metrics and settings. Never use the bell's cached result for a decision. */
export async function fetchA2Overview(filter: A2AuditFilter = {}, signal?: AbortSignal) {
  const query = buildA2FilterQuery(filter);
  query.set("view", "SUMMARY");
  const data = await a2Request<BackendOverview>(`/overview?${query}`, { signal });
  if (!data?.stats || !Array.isArray(data.mechanismParams) || !Array.isArray(data.confirmCategories)) {
    throw new Error("A2_TICKET_DECISION_CAPABILITY_INVALID");
  }
  return data;
}

function pageQuery(view: "PENDING" | "HISTORY", options: PageOptions, filter: A2AuditFilter = {}) {
  const query = buildA2FilterQuery(filter);
  query.set("view", view);
  query.set("pageNum", String(options.pageNum));
  query.set("pageSize", String(options.pageSize));
  if (options.locateId) query.set("locateId", options.locateId);
  return query;
}

/** One retained A2 page owns optional dictionaries, never the tickets or their diffs. */
export function createA2PageReader() {
  let revision = adminWriteRevision();
  let names: GrantCatalogues = {};
  const clearNames = () => { names = {}; revision = adminWriteRevision(); };
  const normalize = (data: BackendOverview, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    if (revision !== adminWriteRevision()) clearNames();
    return normalizeOverview(data, signal, names);
  };

  async function readPending(options: PendingOptions, summary: Promise<BackendOverview>, signal?: AbortSignal): Promise<A2PendingView> {
    const query = pageQuery("PENDING", options);
    if (options.queueType !== "all") query.set("queueType", options.queueType);
    if (options.queueRole !== "all") query.set("queueRole", options.queueRole);
    if (options.linkedObject) query.set("linkedObject", options.linkedObject);
    const [info, page] = await Promise.all([summary, a2Request<PendingPage>(`/operations?${query}`, { signal })]);
    checkPage(page, options.pageSize);
    const { records, total, pageNum, pageSize, pendingCount, mineCount, sosCount, fundCount } = page;
    if (![pendingCount, mineCount, sosCount, fundCount].every(countField) || total > pendingCount
        || !records.every(row => hasProposalTicketFacts(row) && row.status === "pending")) {
      throw new Error("A2_TICKET_DECISION_CAPABILITY_INVALID");
    }
    const data = await normalize({ ...info, operationQueue: records }, signal);
    return { ...data, pageRows: data.operationQueue.slice(),
      total, pageNum, pageSize, pendingCount, mineCount, sosCount, fundCount };
  }

  async function readRecords(filter: A2AuditFilter, options: PageOptions & { history: boolean; logs: boolean; locatePending: boolean },
    signal?: AbortSignal, summary?: Promise<BackendOverview>): Promise<A2RecordsView> {
    const query = pageQuery("HISTORY", options, filter);
    const [info, page, logs, pending] = await Promise.all([
      summary ?? fetchA2Overview(filter, signal),
      options.history ? a2Request<HistoryPage>(`/operations?${query}`, { signal }) : undefined,
      fetchA2Logs(filter, signal, options.logs ? 200 : 1),
      options.locatePending ? matchingTickets({ ...filter, status: "pending" }, signal) : [],
    ]);
    if (options.history) {
      if (!page) throw new Error("F2_APPROVAL_RESPONSE_INVALID");
      checkPage(page, options.pageSize);
      if (!page.records.every(hasProposalTicketFacts) || !Array.isArray(page.operationHistory)
          || page.records.length !== page.operationHistory.length
          || page.operationHistory.some(row => !page.records.some(ticket => ticket.id === row.id))) {
        throw new Error("A2_TICKET_DECISION_CAPABILITY_INVALID");
      }
    }
    const data = await normalize({ ...info, operationQueue: page?.records, operationHistory: page?.operationHistory }, signal);
    return { ...data, recentLogs: logs, historyTotal: page?.total ?? 0, historyPage: page?.pageNum ?? 1,
      matchingPending: pending.map(row => fromTicket(row, true)).filter(isActivePendingApproval) };
  }
  return { readPending, readRecords, clearNames };
}

/** The proposal audit record contains the server-frozen before/after snapshots. */
export async function fetchA2ProposalLog(operationId: string, signal?: AbortSignal): Promise<A2AuditLogRow | undefined> {
  const query = new URLSearchParams({ action: "A2_OPERATION_PROPOSED", resourceType: "A2_OPERATION", resourceId: operationId, limit: "1" });
  const rows = await a2Request<BackendAuditLog[]>(`/logs?${query}`, { signal });
  const row = Array.isArray(rows) && rows.find(row => row?.action === "A2_OPERATION_PROPOSED"
    && row.resourceType === "A2_OPERATION" && row.resourceId === operationId && row.result === "SUCCESS");
  return row ? fromLog(row) : undefined;
}

/** The growth lookup has A2 read scope, but no A2 decision capabilities or submission reason. */
export async function fetchA2H6Proposal(proposalId: string, signal?: AbortSignal): Promise<A2H6Proposal | null> {
  if (!isH6ProposalId(proposalId)) throw new Error("REQUEST_PARAMETER_INVALID");
  const response = await guardedFetch(`/api/admin/growth/gift-codes/proposals/${encodeURIComponent(proposalId)}`, {
    cache: "no-store", signal,
  });
  const result: unknown = await response.json().catch(() => null);
  if (!isSnapshotRecord(result)) throw new Error("A2_TICKET_DECISION_CAPABILITY_INVALID");
  if (response.status === 404 && result.code === 404 && result.message === "GIFT_CODE_PROPOSAL_NOT_FOUND") return null;
  if (!response.ok || result.code !== 0) {
    const message = typeof result.message === "string" ? result.message : undefined;
    throw Object.assign(new Error(formatAdminApiError(message, "A2_TICKET_DECISION_CAPABILITY_INVALID", "read")), {
      status: response.status, backendMessage: message,
    });
  }
  const row = result.data;
  if (!isSnapshotRecord(row) || row.operationCode !== H6_BATCH_OPERATION) throw new Error("A2_TICKET_DECISION_CAPABILITY_INVALID");
  const giftCodeBatch = readH6Batch(row.giftCodeBatch);
  if (giftCodeBatch?.proposalId !== proposalId) throw new Error("A2_TICKET_DECISION_CAPABILITY_INVALID");
  return { operationCode: H6_BATCH_OPERATION, giftCodeBatch };
}

const H6_UNKNOWN = { kind: "UNKNOWN" } as const;

class H6RecheckPending extends A2OutcomeUncertainError {
  constructor(key: string, readonly code: number, readonly reason: H6CheckReason, readonly data: unknown) {
    super("A2_OPERATION_WRITE_NOT_CONFIRMED", key);
  }
}

type H6Receipt = A2OperationRow | A2H6Proposal | DirectCommandReceipt;

function matchesH6Target(target: A2H6Target, receipt: A2OperationRow | A2H6Proposal) {
  const batch = receipt.giftCodeBatch;
  return receipt.operationCode === H6_BATCH_OPERATION
    && (!("id" in receipt) || receipt.id === target.proposalId && receipt.obj === target.batchId)
    && (!batch || batch.proposalId === target.proposalId && batch.batchId === target.batchId);
}

/** Use the same state and checkResult pair for A2 tickets and the dedicated readback. */
export function parseA2H6Approval(target: A2H6Target, receipt: H6Receipt): A2H6Decision {
  if ("state" in receipt || !matchesH6Target(target, receipt)) return H6_UNKNOWN;
  const batch = receipt.giftCodeBatch;
  if (!batch) return H6_UNKNOWN;
  const status = a2H6Status(batch);
  if (status === "approved" && batch.checkResult === "APPROVED") return { kind: "APPROVED_GENERATING", batch };
  if (status === "pending" && batch.checkResult === H6_UNAVAILABLE) return { kind: "STILL_PENDING_COVERAGE_UNREADABLE", batch };
  const reason = H6_REJECTIONS.find(code => code === batch.checkResult);
  if (status === "rejected" && reason) return { kind: "AUTO_REJECTED", reason, batch };
  return H6_UNKNOWN;
}

/** A2_COMMAND SUCCEEDED is a reason to read the ticket, never evidence of approval. */
export async function resolveA2H6Approval(target: A2H6Target, receipt: H6Receipt): Promise<A2H6Decision> {
  let expected: A2H6Batch["checkResult"];
  if ("state" in receipt) {
    if (receipt.state === "REJECTED") {
      expected = h6Recheck(receipt.businessCode, receipt.businessMessage);
      if (!expected) return H6_UNKNOWN;
    } else if (receipt.state !== "SUCCEEDED") return H6_UNKNOWN;
  } else {
    if (!matchesH6Target(target, receipt)) return H6_UNKNOWN;
    const original = parseA2H6Approval(target, receipt);
    if (original.kind !== "UNKNOWN") expected = original.batch.checkResult;
  }
  const current = await fetchA2H6Proposal(target.proposalId).catch(() => null);
  if (!current || expected && current.giftCodeBatch.checkResult !== expected) return H6_UNKNOWN;
  return parseA2H6Approval(target, current);
}

/** First submission and retry both use the stored command key and original reason. */
export async function approveA2H6Operation(target: A2H6Target, reason: string, commandKey: string): Promise<A2H6Decision> {
  if (!isH6ProposalId(target.proposalId) || !target.batchId.trim() || !commandKey.trim()) throw new A2ProposalReceiptIncompleteError();
  let receipt: A2OperationRow | DirectCommandReceipt;
  try {
    receipt = await approveA2Operation(target.proposalId, reason, commandKey, H6_BATCH_OPERATION);
    if (receipt.giftCodeBatch?.checkResult && receipt.giftCodeBatch.checkResult !== "APPROVED") return H6_UNKNOWN;
  } catch (error) {
    if (!(error instanceof H6RecheckPending)) throw error;
    // A replay may carry just the rejection. If a ticket was supplied, verify it before rereading.
    if (error.data != null) {
      if (!isSnapshotRecord(error.data) || error.data.id !== target.proposalId
        || error.data.obj !== target.batchId || error.data.operationCode !== H6_BATCH_OPERATION
        || h6BatchConflicts(error.data.giftCodeBatch, target.proposalId, target.batchId)) return H6_UNKNOWN;
      const batch = readH6Batch(error.data.giftCodeBatch);
      if (batch && (batch.checkResult !== error.reason || a2H6Status(batch) !== error.data.status)) return H6_UNKNOWN;
    }
    receipt = { state: "REJECTED", businessCode: error.code, businessMessage: error.reason };
  }
  return resolveA2H6Approval(target, receipt);
}

export async function approveA2Operation(operationId: string, reason: string, commandKey?: string, operationCode?: string, createRequestId?: string) {
  let ticket: A2OperationRow;
  try {
    const row = await a2Request<BackendTicket>(`/operations/${encodeURIComponent(operationId)}/approve`, {
      method: "POST",
      body: JSON.stringify({ reason }),
      f5Status: operationCode === "f_commission_status",
      f4Payout: isF4SettlementOperation(operationCode),
      ...(operationCode === H6_BATCH_OPERATION ? { h6Approval: true, strictOutcome: true } : {}),
      createRequestId,
      ...(commandKey ? { commandKey } : { idempotencyPrefix: "a2-operation-approve" }),
    });
    try { ticket = fromTicket(row); }
    catch (error) {
      if (commandKey && operationCode === H6_BATCH_OPERATION) throw new A2OutcomeUncertainError("A2_OPERATION_WRITE_NOT_CONFIRMED", commandKey);
      if (commandKey && operationCode === "e1_sku_create") throw new A2OutcomeUncertainError(E1_CREATE_NUMBER_UNREAD, commandKey);
      if (commandKey && operationCode === SPONSOR_OP) throw new A2OutcomeUncertainError("C1_SPONSOR_RESPONSE_INVALID", commandKey);
      throw error;
    }
  } catch (error) {
    if (commandKey && error instanceof Error && error.message === INVALID_F4_BUSINESS_RESULT) {
      throw new A2OutcomeUncertainError(error.message, commandKey);
    }
    throw error;
  }
  return (await withRoleGrantsNames([ticket]))[0];
}

export async function rejectA2Operation(operationId: string, reason: string, commandKey?: string) {
  const row = await a2Request<BackendTicket>(`/operations/${encodeURIComponent(operationId)}/reject`, {
    method: "POST",
    body: JSON.stringify({ reason }),
    ...(commandKey ? { commandKey } : { idempotencyPrefix: "a2-operation-reject" }),
  });
  return (await withRoleGrantsNames([fromTicket(row)]))[0];
}

export type RetentionExecution = {
  retentionMonths: number;
  /** Execution time; the expiry cutoff is stored separately in the backend audit, not in this view. */
  evaluatedAt: string;
  lockAcquired: boolean;
  archivedRows: number;
  deletedRows: number;
  outboxRows: number;
  behaviorFactRows: number;
};

export type RetentionPreview = {
  retentionMonths: number;
  eligibleRows: number;
  earliestExpireAt: string | null;
  notYetExpiredRows: number;
  legacyRowsWithoutExpireAt: number;
  archiveRequired: boolean;
  approvalAuthority: string;
};

/**
 * 「立即清理」的操作前预览。
 *
 * 计数与最早日期由服务端用与执行相同的谓词算出,前端只做形状校验、不做任何推断 —— 页面必须
 * 在点击前说清本次范围(缺陷 99)。
 */
function normalizeRetentionPreview(value: unknown): RetentionPreview {
  const row = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  if (!row) throw new Error("A2_RETENTION_PREVIEW_INVALID");
  const integer = (key: string) => typeof row[key] === "number" && Number.isInteger(row[key]) && row[key] >= 0
    ? row[key] as number : (() => { throw new Error(`A2_RETENTION_PREVIEW_INVALID:${key}`); })();
  const earliest = row.earliestExpireAt;
  if (earliest != null && (typeof earliest !== "string" || !earliest.trim())) {
    throw new Error("A2_RETENTION_PREVIEW_INVALID:earliestExpireAt");
  }
  if (typeof row.archiveRequired !== "boolean" || typeof row.approvalAuthority !== "string" || !row.approvalAuthority.trim()) {
    throw new Error("A2_RETENTION_PREVIEW_INVALID");
  }
  return {
    retentionMonths: integer("retentionMonths"), eligibleRows: integer("eligibleRows"),
    earliestExpireAt: earliest == null ? null : earliest.trim(),
    notYetExpiredRows: integer("notYetExpiredRows"), legacyRowsWithoutExpireAt: integer("legacyRowsWithoutExpireAt"),
    archiveRequired: row.archiveRequired, approvalAuthority: row.approvalAuthority.trim(),
  };
}

export async function fetchA2RetentionPreview(signal?: AbortSignal): Promise<RetentionPreview> {
  return normalizeRetentionPreview(await a2Request<RetentionPreview>("/retention-preview", { signal }));
}

/** 理由的可见字符数（OP-21）：去掉空白、控制符、格式符和组合符号后再数，和后端一致。 */
export function visibleReasonLength(reason: string) {
  return Array.from(reason.normalize("NFC")).filter((char) => !/[\s\p{Cc}\p{Cf}\p{Mn}\p{Mc}\p{Me}]/u.test(char)).length;
}

export async function fetchA2ReasonPolicy(): Promise<A2ReasonPolicy> {
  const policy = await a2Request<BackendA2ReasonPolicy>("/reason-policy");
  const minChars = Number(policy?.minChars);
  const maxChars = Number(policy?.maxChars);
  if (!Number.isInteger(minChars) || minChars < 8 || minChars > 200
      || !Number.isInteger(maxChars) || maxChars < minChars || maxChars > 200
      || policy?.sourceKey !== "admin.a2.reason_min_chars") {
    throw new Error("A2_REASON_POLICY_INVALID");
  }
  return { minChars, maxChars, sourceKey: "admin.a2.reason_min_chars" };
}

/** Exact original-maker lookup includes archived audit evidence; never resubmit a lost proposal. */
function hasProposalTicketFacts(row: BackendTicket) {
  return row && typeof row.id === "string" && !!row.id && typeof row.mine === "boolean"
    && typeof row.action === "string" && typeof row.obj === "string"
    && ["pending", "approved", "rejected", "withdrawn", "expired"].includes(row.status ?? "");
}

export async function fetchA2ProposalByKey(commandKey: string, strictNotFound = false, strictTicket: false | "a" | "f" | "metadata" | "h8" | "e1" = false): Promise<A2OperationRow | null> {
  try {
    const row = await a2Request<BackendTicket>(`/operations/proposals/by-idempotency-key?${new URLSearchParams({ idempotencyKey: commandKey })}`);
    if (strictTicket === "e1") return readE1ProposalReceipt(row);
    if (!row || typeof row.id !== "string" || !row.id || typeof row.status !== "string") throw new A2ProposalReceiptIncompleteError();
    // A requires raw action; F does not. B5 additionally requires operation metadata and normalizes status.
    if (strictTicket && strictTicket !== "h8" && (typeof row.obj !== "string" || typeof row.mine !== "boolean"
      || !["pending", "approved", "rejected", "withdrawn", "expired"].includes(strictTicket === "metadata" ? row.status.trim().toLowerCase() : row.status)
      || strictTicket !== "f" && typeof row.action !== "string"
      || strictTicket === "metadata" && typeof row.operationCode !== "string")) {
      throw new A2ProposalReceiptIncompleteError();
    }
    if (strictTicket === "h8" && !validH8CommandTicket(row)) throw new Error("H8_PROPOSAL_RECEIPT_INVALID");
    return (await withRoleGrantsNames([fromTicket(row)]))[0];
  } catch (failure) {
    if (failure && typeof failure === "object" && "status" in failure && failure.status === 404
        && (!strictNotFound || "backendMessage" in failure && failure.backendMessage === "A2_PROPOSAL_NOT_FOUND")) return null;
    throw failure;
  }
}

function readE1ProposalReceipt(row: BackendTicket) {
  const incomplete = () => new A2ProposalReceiptIncompleteError(
    row?.mine === false || row?.operationCode && row.operationCode !== "e1_sku_create" ? undefined : optionalIdentifier(row?.id),
    optionalIdentifier(row?.createRequestId),
  );
  if (!hasProposalTicketFacts(row) || !optionalIdentifier(row.id)) throw incomplete();
  try { return fromTicket(row); }
  catch { throw incomplete(); }
}

/** H8 consumes command metadata added in backend 111e00cd, before display normalization. */
function validH8CommandTicket(row: BackendTicket) {
  return typeof row.status === "string" && ["pending", "approved", "rejected", "withdrawn", "expired"].includes(row.status.trim().toLowerCase())
    && typeof row.mine === "boolean" && typeof row.obj === "string" && !!row.obj
    && typeof row.operationCode === "string" && !!row.operationCode;
}

export async function withdrawA2Operation(operationId: string, reason: string, operator: string, commandKey?: string) {
  const row = await a2Request<BackendTicket>(`/operations/${encodeURIComponent(operationId)}/withdraw`, {
    method: "POST",
    body: JSON.stringify({ reason, expectedStatus: "pending", operator }),
    ...(commandKey ? { commandKey } : { idempotencyPrefix: "a2-operation-withdraw" }),
  });
  return (await withRoleGrantsNames([fromTicket(row)]))[0];
}

export async function createA2OperationProposal(input: {
  action: string;
  obj: string;
  beforeValue: string;
  afterValue: string;
  operator: string;
  operatorRole: string;
  type: A2OperationType;
  amplifies: boolean;
  sos: boolean;
  roleGate: string;
  reason: string;
  sourceDomain: string;
  command: { domain: string; op: string; params: Record<string, unknown> };
  target?: { domain: string; type: string; id: string };
  targets?: { domain: string; type: string; id: string }[];
}, commandKey?: string, strictOutcome: boolean | "proposal" = false, strictTicket = false) {
  const row = await a2Request<BackendTicket>("/operations", {
    method: "POST",
    strictOutcome,
    createRequestId: input.command.op === "e1_sku_create" ? optionalIdentifier(input.command.params.createRequestId) : undefined,
    body: JSON.stringify(input),
    ...(commandKey ? { commandKey } : { idempotencyPrefix: "a2-operation-proposal" }),
  });
  if (strictTicket && input.command.op === "e1_sku_create") return readE1ProposalReceipt(row);
  if (strictOutcome && (!row || typeof row.id !== "string" || !row.id
      || strictOutcome === "proposal" && (typeof row.obj !== "string" || typeof row.mine !== "boolean"
        || typeof row.operationCode !== "string" || !["pending", "approved", "rejected", "withdrawn", "expired"].includes(row.status ?? "")))) {
    throw new A2OutcomeUncertainError("提交结果不完整，请到操作记录里核对。", commandKey!);
  }
  if (strictOutcome && input.sourceDomain === "H8" && !validH8CommandTicket(row)) {
    throw new A2OutcomeUncertainError("H8_PROPOSAL_RECEIPT_INVALID", commandKey!);
  }
  if (strictTicket && !hasProposalTicketFacts(row)) throw new A2OutcomeUncertainError("提交结果不完整，请到操作记录里核对。", commandKey!);
  return (await withRoleGrantsNames([fromTicket(row)]))[0];
}

/**
 * 导出也是带命令号的写操作（后端按命令号存导出结果和这次导出的记录）。传了 commandKey 时失败按和其他写操作同一口径分：
 * 没发出去或没读到回复、5xx、幂等处理中算结果未知（A2OutcomeUncertainError，原号保留）；带原因码的 4xx 是明确拒绝。
 */
export async function exportA2Audit(reason: string, filter: Record<string, unknown>, commandKey?: string, masked?: boolean, canDeliver?: () => boolean) {
  const isCurrent = captureAdminExportSession();
  const key = commandKey ?? idempotencyKey("a2-audit-export");
  let response: Response;
  try {
    response = await guardedFetch("/api/admin/platform/audit/exports", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify({ reason, filter, masked }),
      cache: "no-store",
    });
  } catch (error) {
    if (commandKey) throw new A2OutcomeUncertainError(error instanceof Error ? error.message : "A2_REQUEST_OUTCOME_UNKNOWN", commandKey);
    throw error;
  }
  if (response.status === 401) {
    assertAdminExportSession(isCurrent);
    resetAdminSession();
    throw new AdminAuthEpochChangedError();
  }
  const contentType = response.headers.get("Content-Type")?.split(";")[0]?.trim();
  if (!response.ok || (contentType !== "text/csv" && contentType !== "application/vnd.ms-excel")) {
    const result = (await response.json().catch(() => null)) as ApiResult<unknown> | null;
    const maskingForbidden = response.status === 403 && result?.message === "EXPORT_UNMASKED_FORBIDDEN";
    if (commandKey && !maskingForbidden && (!result || response.status === 408 || result.code === 408
      || isIdempotencyOutcomeOpen(result.message) || outcomeStaysUnknown(response.status, result.code)
      || response.headers.get("X-Nexion-Upstream-Outcome")?.trim().toLowerCase() === "unknown")) {
      throw new A2OutcomeUncertainError(formatAdminApiError(result?.message, `A2_REQUEST_OUTCOME_UNKNOWN_${response.status}`), commandKey);
    }
    throw Object.assign(new Error(formatAdminApiError(result?.message, `A2_AUDIT_EXPORT_FAILED_${response.status}`)), {
      status: response.ok && typeof result?.code === "number" ? result.code : response.status,
      backendMessage: result?.message,
    });
  }
  const masking = parseExportMaskingHeader(response.headers);
  if (masked !== false && masking === "NONE") {
    // A complete file cannot be used as the receipt for an export requested in masked mode.
    if (commandKey) throw new A2OutcomeUncertainError("A2_RESPONSE_UNREADABLE", commandKey);
    throw new Error("A2_RESPONSE_UNREADABLE");
  }
  const blob = await response.blob().catch((error: unknown) => {
    if (commandKey) throw new A2OutcomeUncertainError(error instanceof Error ? error.message : "A2_RESPONSE_UNREADABLE", commandKey);
    throw error;
  });
  const extension = contentType === "text/csv" ? "csv" : "xls";
  const fileName = fileNameFromContentDisposition(
    response.headers.get("Content-Disposition"),
    `a2-audit-${Date.now()}.${extension}`,
  );
  if (canDeliver && !canDeliver()) throw new AdminAuthEpochChangedError();
  downloadBlob(blob, fileName);
  return { fileName, size: blob.size, masking };
}

export async function updateA2MechanismParam(paramKey: string, value: string, reason: string, commandKey?: string) {
  return a2Request<BackendMechanismParam>(`/mechanism-params/${encodeURIComponent(paramKey)}`, {
    method: "POST",
    body: JSON.stringify({ value, reason }),
    ...(commandKey ? { commandKey } : { idempotencyPrefix: "a2-mechanism-param" }),
  });
}

function normalizeRetentionExecution(value: unknown): RetentionExecution {
  const row = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  const integer = (key: string) => typeof row?.[key] === "number" && Number.isInteger(row[key]) && row[key] >= 0
    ? row[key] as number : (() => { throw new Error(`A2_RETENTION_RUN_INVALID:${key}`); })();
  if (!row || typeof row.evaluatedAt !== "string" || !row.evaluatedAt.trim() || typeof row.lockAcquired !== "boolean") {
    throw new Error("A2_RETENTION_RUN_INVALID");
  }
  return {
    retentionMonths: integer("retentionMonths"), evaluatedAt: row.evaluatedAt.trim(), lockAcquired: row.lockAcquired,
    archivedRows: integer("archivedRows"), deletedRows: integer("deletedRows"),
    outboxRows: integer("outboxRows"), behaviorFactRows: integer("behaviorFactRows"),
  };
}

export async function fetchA2RetentionLatest(signal?: AbortSignal): Promise<RetentionExecution | null> {
  // Only an empty successful read means no manual run; unreadable stored rows reject the request.
  const response = await a2Request<unknown>("/retention-runs/latest", { signal });
  return response == null ? null : normalizeRetentionExecution(response);
}

export async function runA2RetentionNow(reason: string, commandKey: string, expectedRetentionMonths?: number): Promise<RetentionExecution> {
  return normalizeRetentionExecution(await a2Request<unknown>("/retention-runs", {
    method: "POST", body: JSON.stringify({ reason, ...(expectedRetentionMonths === undefined ? {} : { expectedRetentionMonths }) }), commandKey,
  }));
}
