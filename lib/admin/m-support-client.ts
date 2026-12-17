import type { CapabilityStatus } from "./support-home-capabilities";
import { isBindingSource, type BindingSource } from "./support-binding-sources.ts";
import { checkOpportunityRow, customerOrderMetadata, fixedOrderKeys, payableVersion, type FixedOrder, type PayableMetadata } from "./support-opportunities.ts";
import { checkTeamSort, parseTeamContext, parseListTeamRow, teamGrowthParams, type TeamContext, type TeamDirection, type TeamRow, type TeamSort, type TeamWindow } from "./team-statistics";
import { parseCustomerPhoneFields, type CustomerPhoneFields } from "./customer-phone";
import { PERFORMANCE_VERSION, legacyPerformanceSelectorError, profilePerformance, type ProfilePerformance } from "./support-performance-contract";
import { adminAccountIdentity, parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { MContentReadError, parseMContentApiEnvelope, customerAgentIdentity, parseProfilePeople, parseSupportWriteIdentities, supportRosterAccount, type ProfilePeople, type SupportWriteData } from "./m-support-read-contract.ts";
import { parseBusinessTime } from "./business-time.ts";
import { guardedFetch } from "./error-messages.ts";
import { isAdminAuthFailure, resetAdminSession } from "./auth-session.ts";
import { explicitRejectionCode, isExplicitRejection, parseSupportStrongReminderReason, SUPPORT_STRONG_REMINDER_NOT_ALLOWED, type SupportStrongReminderReason } from "./explicit-rejection";
import { parseInvitationCounts, type InvitationCounts, parseInvitationInviter, type InvitationInviter } from "./invitation-read-contract.ts";
import { LIST_FUND_LEAVES, UNFINISHED_STAGES, WITHDRAWAL_STAGES, type FundEarliestWithdrawal, type FundFieldStatus, type FundLeafKind, type SupportListFunds } from "./support-funds";

const BASE = "/api/admin/content";
// WITHDRAWING（提现中）只在 PERSONAL 范围可用（B153）；旧后端回 422 SUPPORT_FILTER_INVALID（SupportWorkbenchService.java:60），算不出时 customers.available=false。
const FILTERS = ["ALL", "WINDOW_ACTIVE", "ACTIVE", "DORMANT", "UNKNOWN", "TODO", "DUE", "WAITING_REPLY", "SEVERE_OVERDUE", "FIRST_CONTACT", "STOPPED", "WITHDRAWING"] as const;
const POOL_REASONS = ["NO_INVITER", "INVITER_UNBOUND", "DEPTH_LIMIT", "RULE_UNCONFIGURED", "AGENT_UNAVAILABLE", "MIGRATION_REVIEW"] as const;
const MODES = ["UNCONFIGURED", "UNLIMITED", "LIMITED"] as const;

export type SupportCustomerFilter = typeof FILTERS[number];
export type SupportPoolReason = typeof POOL_REASONS[number];
export type SupportInheritanceMode = typeof MODES[number];
export type SupportPage<T> = { records: T[]; total: number; pageNum: number; pageSize: number; available?: boolean; filter?: SupportCustomerFilter };
export type SupportCounts = {
  boundCustomers: number | null;
  windowActiveCustomers: number | null;
  dormantCustomers: number | null;
  dueMaintenanceCustomers: number | null;
  waitingReplyCustomers: number | null;
  firstContactCustomers: number | null;
  stoppedMaintenanceCustomers?: number | null;
};
export type SupportReadMode = "PERSONAL" | "MANAGED" | "ALL";
export type SupportOverview = {
  snapshotId: string;
  evaluatedAt: string;
  rulesVersion: number;
  scope: { actorId: number; agentAdminId: number | null; groupId: number | null; mode: SupportReadMode; availableModes: SupportReadMode[] };
  counts: SupportCounts;
  knownActiveCount: number;
  unknownWindowCount: number;
  activityWindowDays?: number | null;
  performance: { executionCount: number; successfulCycleCount: number; successfulCustomerCount: number; from: string; to: string; timeZone: string; scopeVersion: string | null; trend: Array<{ day: string; executionCount: number; successfulCycleCount: number }> };
};
export type PerformanceMetric = "EXECUTION" | "SUCCESSFUL_CYCLE";
export type PerformanceFact = { id: string; customerId: string; agentId: string; agentIdentity?: AdminIdentity | null; assignmentId: string; cycleId: string; sourceId: string | null; eventAt: string };
export type PerformanceDetails = SupportPage<PerformanceFact> & { visibleCount: number; restrictedCount: number; windowFrom: string; windowTo: string; timeZone: string; queryVersion: string };
export type SupportWorkbenchSnapshot = PayableMetadata & { team?: TeamContext; overview: SupportOverview; customers: SupportPage<SupportCustomer> & { evaluatedAt: string; available: boolean; filter: SupportCustomerFilter }; completeness: { unknownCount: number; unknownWindowCount: number; coverageStartAt: string; observedThroughAt: string; observationLagMillis: number; activitySource: "INTERACTIVE_LOGIN" } };
export type SupportCustomer = TeamRow & {
  deviceCounts?: ReturnType<typeof parseCustomerDeviceCounts>;
  customerId: string;
  assignmentId: string | null;
  assignmentVersion: number;
  agentAdminId: number | null;
  version: number;
  customerNo?: string;
  displayName?: string;
  inviter?: InvitationInviter;
  invitationCounts?: InvitationCounts;
  /** B153 本人客户表的资金块；旧后端和不带 includeFunds 的调用方没有这一项。 */
  funds?: SupportListFunds;
  agentName?: string;
  agentIdentity?: AdminIdentity | null;
  /** B200：专属客服的登录账号；旧后端没有这一项。 */
  agentAccount?: string;
  advisorAvatar?: {assetId:string;version:number};
  customerAvatarRef: string | null;
  accountState: "ACTIVE" | "DORMANT" | "UNKNOWN";
  windowStatus: "ACTIVE" | "INACTIVE" | "UNKNOWN";
  maintenanceEnabled: boolean;
  maintenanceStatus: string;
  lastEffectiveAt: string | null;
  nextMaintenanceAt: string | null;
  waitingReply: boolean;
  firstContact: boolean;
  due: boolean | null;
  pendingReplyCount: number;
  pendingConversationNo: string | null;
  pendingThroughMessageId: number | null;
  /** B116：三种待办原因的起点和这一行的判断时刻（UTC）。 */
  waitingReplySinceAt: string | null;
  firstContactSinceAt: string | null;
  maintenanceDueAt: string | null;
  evaluatedAt: string;
  robot: boolean;
};
export type SupportCustomerDetail = SupportCustomer & { effectiveLanguage: string; agentAdminId: number; maintenanceEnabled: boolean; maintenanceVersion: number; profile?: ProfilePeople };
export type SupportMaintenanceRecord = { id: string; agentAdminId: string | null; agentIdentity?: AdminIdentity | null; kind: string; occurredAt: string; state?: string };
export type SupportMaintenanceHistory = { customerId: string; cycles: SupportMaintenanceRecord[]; executions: SupportMaintenanceRecord[]; totalCycles: number; totalExecutions: number; pageNum: number; pageSize: number };
export type SupportBindingPoolItem = CustomerPhoneFields & {
  customerId: string;
  reason: SupportPoolReason;
  enteredAt: string;
  version: number;
  routeState: "AVAILABLE" | "ABSENT" | "UNKNOWN";
  routeId: string | null;
  routeGroupId: string | null;
  routeVersion: number | null;
  customerNo?: string;
  displayName?: string;
  inviterCustomerId?: string | null;
  pendingMessageCount?: number;
  lastMessageAt?: string | null;
  waitingSince?: string | null;
  lastMessagePreview?: string | null;
  autoEligible?: boolean;
  autoAttemptState?: string;
  attempts?: number;
  lastAttemptAt?: string | null;
  lastOutcome?: string | null;
  robot?: boolean;
};
export type SupportAgentCandidate = {
  adminId: number;
  name: string;
  agentAccount?: string;
  nameIdentity?: AdminIdentity | null;
  seatType: "MANAGER" | "DEDICATED" | "GENERAL";
  serviceTypes: Array<"support" | "advisor">;
  enabled: boolean;
  status: "enabled" | "disabled";
  assignmentEligible: boolean;
  busy: boolean;
  assignedUserCount: number;
  /** null 表示不限（自动分配不看名下客户数）。 */
  maxConcurrent: number | null;
  currentActiveSessions?: number;
  avatarAssetId?: string;
  avatarVersion?: number;
  version: number;
};
export type SupportTransferResult = {
  assignments: Array<{ customerId: string; assignmentId: string; agentAdminId: number; version: number }>;
};
export type SupportRules = {
  version: number;
  unboundAssignmentMode?: "AUTO_RANDOM" | "SUPERVISOR";
  dormantDays: number | null;
  maintenanceDays: number | null;
  activityWindowDays: number | null;
  inheritanceMode: SupportInheritanceMode;
  maxInheritanceDepth: number | null;
  updatedAt?: string | null;
  updatedBy?: string | null;
  reason?: string | null;
  attachmentPolicy?: Record<string, unknown> | null;
};
export type SupportAttachment = {
  id: string;
  customerId: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
  state: "READY";
  expiresAt: string;
};
export type SupportAttachmentPolicy = { available: boolean; allowedMimeTypes: Array<"image/png" | "image/jpeg">; maxBytes: number | null; maxPixels: number | null; ttlSeconds: number | null; unavailableReason: string | null };
type StrongReminderDowngrade = "downgraded" | "notSet";
export type SupportMessageResult = { conversationNo: string; ownerAgentIdentity?: AdminIdentity | null; conversation?: unknown; strongReminderDowngrade?: StrongReminderDowngrade };
/** B15: who currently holds the customer session. Absent fields mean the backend has not shipped B15. */
export type SupportSessionRole = "ADVISOR" | "SUPERVISOR" | "ADMIN";
export type SupportSessionHolder = { adminId: number; name: string; nameIdentity?: AdminIdentity | null; role: SupportSessionRole };
export type SupportSessionHold = { state: "FREE" | "MINE" | "OTHER"; holder: SupportSessionHolder | null; sessionRef: string | null; lastSentAt: string | null; autoEndAt: string | null; endMinutes: number | null };
export const SUPPORT_SESSION_ROLE_LABEL: Record<SupportSessionRole, string> = { ADVISOR: "专属客服", SUPERVISOR: "客服主管", ADMIN: "超级管理员" };
/** Operator wording of an AGENT_SWITCH row; App/H5 show the name only. */
export function agentSwitchText(name: string | undefined, role: SupportSessionRole | undefined): string {
  return name ? `客服已切换为 ${name}${role ? `（${SUPPORT_SESSION_ROLE_LABEL[role]}）` : ""}` : "客服已切换";
}
type CommandStatus = "PROCESSING" | "UNKNOWN" | "PENDING" | "SUCCEEDED" | "FAILED";
export type SupportCommandResult = (
  | { status: CommandStatus; result?: SupportWriteData }
  | { status: Exclude<CommandStatus, "SUCCEEDED">; result?: unknown }
) & { messageOperation?: "M3_CONVERSATION_INITIATE" | "M3_CONVERSATION_REPLY"; businessCode?: number | null; failureCode?: string; reason?: string; businessReason?: "M3_TIMEOUT_POLICY_STALE" | "M3_TIMEOUT_POLICY_UNCHANGED" | null } | {
  status: "REJECTED";
  sent: false;
  customerId: string;
  operation: "M3_CONVERSATION_INITIATE" | "M3_CONVERSATION_REPLY";
  idempotencyKey: string;
  clientMessageId: string;
  businessCode: number;
  businessReason: string;
  reason?: SupportStrongReminderReason;
  result?: never;
};
export type SupportReplyTarget = { conversationNo: string; throughMessageId: number };
export type SupportMessageInput = {
  kind: "TEXT" | "IMAGE" | "SKU" | "LINK";
  skuId?: string;
  linkTarget?: { type: "HOME" | "WALLET" | "SUPPORT"; params: Record<string, never> };
  content?: string;
  attachmentId?: string;
  intent: "SERVICE" | "MAINTENANCE";
  clientMessageId: string;
  strongReminder?: true;
  replyTargets?: SupportReplyTarget[];
  expectedAssignmentId: string;
  expectedStatus?: string;
  expectedVersion: number;
};
export type SupportStartConversationInput = {
  customerId: string;
  openingText: string;
  intent: "SERVICE" | "MAINTENANCE";
  clientMessageId: string;
  strongReminder?: true;
  expectedAssignmentId: string;
  expectedVersion: number;
  replyTargets?: SupportReplyTarget[];
};

export class SupportClientError extends Error {
  readonly status: number;
  readonly apiCode: number | undefined;
  readonly backendMessage: string | undefined;
  readonly data: unknown;
  readonly busyHolder?: SupportSessionHolder | null;
  constructor(status: number, apiCode: number | undefined, backendMessage: string | undefined, data?: unknown) {
    super(`SUPPORT_API_${status}`);
    this.name = "SupportClientError";
    this.status = status;
    this.apiCode = apiCode;
    this.backendMessage = backendMessage;
    this.data = data;
    if (status === 409 && backendMessage === "SUPPORT_SESSION_BUSY" && isRecord(data) && data.holder != null) {
      this.busyHolder = parseSupportSessionHolder(data.holder, "sessionBusy.holder");
    }
  }
}

export function isSupportSessionExpired(error: unknown): boolean {
  if (!(error instanceof SupportClientError || error instanceof MContentReadError)) return false;
  return isAdminAuthFailure(error.status, error.backendMessage) || error.apiCode === 401;
}

export function parseSupportApiEnvelope<T>(status: number, text: string, requireData: boolean): T {
  try {
    return parseMContentApiEnvelope<T>(status, text, requireData);
  } catch (error) {
    if (error instanceof MContentReadError && isSupportSessionExpired(error)) {
      resetAdminSession();
      // Access failure cannot establish the outcome of a saved command.
      if (error.status !== 401) throw new MContentReadError(401, error.apiCode, error.backendMessage, "CONTENT_API_401", error.data);
    }
    throw error;
  }
}

export async function readSupportResponseText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch (error) {
    // The HTTP status still establishes session expiry if reading its body fails.
    if (response.status === 401) return "";
    throw error;
  }
}

/** Only use a denial from a read or write directed at the original customer or thread. */
export function isSupportScopeDenial(error: unknown): boolean {
  if (!(error instanceof SupportClientError || error instanceof MContentReadError)) return false;
  const status = error.status === 200 ? error.apiCode : error.status;
  return status === 403 || status === 404;
}

export function supportCustomerNotFound(error: unknown): boolean {
  return error instanceof SupportClientError
    && (error.status === 404 || error.status === 200 && error.apiCode === 404)
    && error.backendMessage === "SUPPORT_CUSTOMER_NOT_FOUND";
}

/** 资金读取（fund-summary、flows）里只有这些算整位客户的范围被收回：客户不在范围里（SUPPORT_CUSTOMER_NOT_FOUND）和 403。路由不存在的 404 RESOURCE_NOT_FOUND 是旧后端，不算（B153）。 */
export function isSupportFundDenial(error: unknown): boolean {
  if (supportCustomerNotFound(error)) return true;
  return error instanceof SupportClientError && (error.status === 403 || error.status === 200 && error.apiCode === 403);
}

export function supportAssignmentChanged(error: unknown): boolean {
  return error instanceof SupportClientError && (error.status === 409 || error.status === 200 && error.apiCode === 409)
    && error.backendMessage === "SUPPORT_ASSIGNMENT_CHANGED";
}

export function isIndeterminateSupportError(error: unknown): boolean {
  return error instanceof SupportClientError && error.status === 409
    && (error.backendMessage ?? "").startsWith("IDEMPOTENCY_");
}

/** Authorization, throttling and indeterminate outcomes are not command verdicts. */
export function isDefiniteSupportRefusal(error: unknown): error is SupportClientError {
  return error instanceof SupportClientError && isExplicitRejection(error);
}

/** REST and realtime ACK failures both retain the ApiResult data. */
export function supportStrongReminderRejection(error: unknown): SupportStrongReminderReason | undefined {
  if (!(error instanceof SupportClientError || error instanceof MContentReadError)
    || explicitRejectionCode(error) !== SUPPORT_STRONG_REMINDER_NOT_ALLOWED) return;
  return parseSupportStrongReminderReason((error.data as { reason: unknown }).reason);
}
/** BUG-121: the policy endpoint names why images are off; operators get that reason, not a storage guess. */
export function supportAttachmentUnavailableText(reason: string | null): string {
  return reason === "ATTACHMENT_POLICY_UNCONFIGURED" ? "图片发送规则还没配置，请联系管理员配置后再发图片" : "图片功能暂不可用，请稍后重试";
}

function malformed(field: string): never { throw new Error(`SUPPORT_CONTRACT_MALFORMED:${field}`); }
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function object(value: unknown, field: string): Record<string, unknown> {
  if (!isRecord(value)) malformed(field);
  return value;
}
function nonempty(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) malformed(field);
  return value;
}
function id(value: unknown, field: string): string {
  if (typeof value === "string" && /^\d+$/.test(value) && /[1-9]/.test(value) && Number.isSafeInteger(Number(value))) return value;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  malformed(field);
}
export function supportWireId(value: unknown, field: string): number { return Number(id(value, field)); }
const wireId = supportWireId;
function opaqueId(value: unknown, field: string): string {
  const text = nonempty(value, field);
  if (text.includes("..") || text.includes("/") || text.includes("\\")) malformed(field);
  return text;
}
function count(value: unknown, field: string): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) malformed(field);
  return value as number;
}
function positive(value: unknown, field: string): number {
  const result = count(value, field);
  if (result === 0) malformed(field);
  return result;
}
function nullableCount(value: unknown, field: string): number | null { return value === null ? null : count(value, field); }
function nullablePositive(value: unknown, field: string): number | null { return value === null ? null : positive(value, field); }
function bool(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") malformed(field);
  return value;
}
function timestamp(value: unknown, field: string): string {
  const text = nonempty(value, field);
  if (Number.isNaN(parseBusinessTime(text))) malformed(field);
  return text;
}
function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  return nonempty(value, field);
}
function nullableString(value: unknown, field: string): string | null {
  return value === null ? null : nonempty(value, field);
}
function nullableTimestamp(value: unknown, field: string): string | null | undefined {
  if (value === undefined || value === null) return value;
  return timestamp(value, field);
}
function optionalBool(value: unknown, field: string): boolean | undefined {
  return value === undefined ? undefined : bool(value, field);
}
function enumValue<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (!allowed.includes(value as T)) malformed(field);
  return value as T;
}
function page<T>(value: unknown, parse: (value: unknown) => T): SupportPage<T> {
  const row = object(value, "page");
  if (!Array.isArray(row.records)) malformed("page.records");
  return { total: count(row.total, "page.total"), pageNum: positive(row.pageNum, "page.pageNum"), pageSize: positive(row.pageSize, "page.pageSize"), records: row.records.map(parse) };
}
const FUND_STATUSES = ["READY", "PARTIAL", "UNKNOWN", "ERROR", "FORBIDDEN"] as const;
const FUND_DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
const SIGNED_FUND_DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
/**
 * B153 资金叶字段：状态只挂在叶上（每个叶都要有），每个叶的值键也都要在（父对象和键都在，缺了算不合法）；PARTIAL 只给 unfinished.*；
 * READY、PARTIAL 的值按种类校验（金额是十进制字符串原精度，可用余额可以带负号，累计和提现中金额不能为负；笔数是非负整数），
 * UNKNOWN、ERROR、FORBIDDEN 的值必须正好是 null（UNKNOWN 没给原因码不算错，显示「暂时无法确认。」）；有 PARTIAL 时 unknownCount 必须大于 0；
 * 提现中笔数大于 0 时本金必须大于 0（B153：每笔计入的本金为正）。不合法按收到的数据不完整处理。返回按路径取的值和状态、原因。
 */
export function parseSupportFundLeaves(row: Record<string, unknown>, leaves: Record<string, FundLeafKind>, field: string, strict = false) {
  const statuses = object(row.fieldStatuses, `${field}.fieldStatuses`), rawReasons = object(row.reasons, `${field}.reasons`);
  if (Object.keys(statuses).some(key => !Object.hasOwn(leaves, key))) malformed(`${field}.fieldStatuses`);
  const reasons: Record<string, string> = {};
  for (const [key, code] of Object.entries(rawReasons)) { if (!Object.hasOwn(leaves, key)) malformed(`${field}.reasons`); reasons[key] = nonempty(code, `${field}.reasons.${key}`); }
  const fieldStatuses: Record<string, FundFieldStatus> = {}, values: Record<string, unknown> = {};
  for (const [path, kind] of Object.entries(leaves)) {
    const at = `${field}.${path}`;
    const status = enumValue(statuses[path], FUND_STATUSES, `${at}.status`);
    if (status === "PARTIAL" && !path.startsWith("unfinished.")) malformed(`${at}.status`);
    if (strict && (status === "UNKNOWN" || status === "ERROR") && !Object.hasOwn(reasons, path)) malformed(`${at}.reason`);
    const dot = path.indexOf(".");
    const holder = dot < 0 ? row : object(row[path.slice(0, dot)], at);
    const leaf = dot < 0 ? path : path.slice(dot + 1);
    if (!Object.hasOwn(holder, leaf)) malformed(at);
    const raw = holder[leaf];
    let value: unknown = null;
    if (status === "READY" || status === "PARTIAL") {
      if (kind === "amount" || kind === "signedAmount") { if (typeof raw !== "string" || !(kind === "amount" ? FUND_DECIMAL : SIGNED_FUND_DECIMAL).test(raw)) malformed(at); value = raw; }
      else if (kind === "count") value = count(raw, at);
      else if (raw !== null) {
        const earliest = object(raw, at);
        const stage = enumValue(earliest.stage, WITHDRAWAL_STAGES, `${at}.stage`);
        if (strict && !UNFINISHED_STAGES.includes(stage)) malformed(`${at}.stage`);
        value = { withdrawalNo: nonempty(earliest.withdrawalNo, `${at}.withdrawalNo`), stage, submittedAt: timestamp(earliest.submittedAt, `${at}.submittedAt`) } satisfies FundEarliestWithdrawal;
      }
    } else if (raw !== null) malformed(at);
    fieldStatuses[path] = status; values[path] = value;
  }
  if (Object.values(fieldStatuses).includes("PARTIAL") && !(((values["unfinished.unknownCount"] as number | null) ?? 0) > 0)) malformed(`${field}.unfinished.unknownCount`);
  const principalPath = Object.hasOwn(leaves, "unfinished.principal") ? "unfinished.principal" : "unfinished.principalTotalUsdt";
  if (((values["unfinished.count"] as number | null) ?? 0) > 0 && !/[1-9]/.test(String(values[principalPath] ?? ""))) malformed(`${field}.${principalPath}`);
  if (strict) {
    const known = values["unfinished.count"] as number | null;
    const unknown = values["unfinished.unknownCount"] as number | null;
    const knownStatus = fieldStatuses["unfinished.count"];
    const earliest = values["unfinished.earliest"];
    const earliestStatus = fieldStatuses["unfinished.earliest"];
    if (fieldStatuses["unfinished.unknownCount"] === "PARTIAL"
      || known === 0 && (knownStatus !== "READY" || unknown !== 0 || earliest !== null || earliestStatus !== "READY" || /[1-9]/.test(String(values[principalPath] ?? "")))
      || known !== null && known > 0 && (!earliest || unknown === null || knownStatus !== (unknown > 0 ? "PARTIAL" : "READY")
        || earliestStatus !== knownStatus && !(knownStatus === "PARTIAL" && earliestStatus === "READY"))
      || known === null && (earliest !== null || earliestStatus === "PARTIAL" || unknown !== null && unknown > 0 && knownStatus !== "UNKNOWN")) {
      malformed(`${field}.unfinished`);
    }
  }
  return { fieldStatuses, reasons, value: <T,>(path: string) => values[path] as T | null };
}
export function parseOptionalDepositSplit<K extends string>(
  deposit: Record<string, unknown>,
  ready: boolean,
  walletTotalKey: K,
  directTotalKey: K,
  field: string,
): Partial<Record<K, string | null>> & { walletCount?: number | null; directPurchaseCount?: number | null } {
  const keys = [walletTotalKey, "walletCount", directTotalKey, "directPurchaseCount"] as const;
  if (keys.every(key => !Object.hasOwn(deposit, key))) return {};
  if (keys.some(key => !Object.hasOwn(deposit, key))) malformed(`${field}.deposit.split`);
  const parseAmt = (key: string) => {
    const raw = deposit[key];
    if (!ready) { if (raw !== null) malformed(`${field}.deposit.${key}`); return null; }
    if (typeof raw !== "string" || !FUND_DECIMAL.test(raw)) malformed(`${field}.deposit.${key}`);
    return raw;
  };
  const parseCnt = (key: string) => {
    const raw = deposit[key];
    if (!ready) { if (raw !== null) malformed(`${field}.deposit.${key}`); return null; }
    return count(raw, `${field}.deposit.${key}`);
  };
  return {
    [walletTotalKey]: parseAmt(walletTotalKey),
    walletCount: parseCnt("walletCount"),
    [directTotalKey]: parseAmt(directTotalKey),
    directPurchaseCount: parseCnt("directPurchaseCount"),
  } as Partial<Record<K, string | null>> & { walletCount?: number | null; directPurchaseCount?: number | null };
}
const FUNDS_UNREADABLE: SupportListFunds = { status: "ERROR", evaluatedAt: null, usdtAvailable: null, uvtAvailable: null, deposit: null, withdrawal: null, unfinished: null, fieldStatuses: {}, reasons: {} };
/** 名单一行的 funds（B153）。校验不过只把这一行的资金降级成整块读取失败（资金格「加载失败」），名单照常显示。 */
export function parseSupportListFunds(value: unknown, strict = false): SupportListFunds {
  try {
    const row = object(value, "customer.funds");
    if (enumValue(row.status, ["READY", "ERROR"] as const, "customer.funds.status") === "ERROR") return FUNDS_UNREADABLE;
    const leaves = parseSupportFundLeaves(row, LIST_FUND_LEAVES, "customer.funds", strict);
    const s = leaves.fieldStatuses;
    // 金额和它的笔数同一批凭证、同一状态（PARTIAL 和 unknownCount 在 parseSupportFundLeaves 里核对）。
    if (s["deposit.totalUsdt"] !== s["deposit.count"] || s["withdrawal.principalTotalUsdt"] !== s["withdrawal.count"] || s["unfinished.count"] !== s["unfinished.principalTotalUsdt"]) malformed("customer.funds.pairs");
    const depositObj = object(row.deposit, "customer.funds.deposit");
    const depositSplit = parseOptionalDepositSplit(depositObj, s["deposit.totalUsdt"] === "READY", "walletTotalUsdt", "directPurchaseTotalUsdt", "customer.funds");
    return {
      status: "READY",
      evaluatedAt: timestamp(row.evaluatedAt, "customer.funds.evaluatedAt"),
      usdtAvailable: leaves.value("usdtAvailable"),
      uvtAvailable: leaves.value("uvtAvailable"),
      deposit: { totalUsdt: leaves.value("deposit.totalUsdt"), count: leaves.value("deposit.count"), ...depositSplit },
      withdrawal: { principalTotalUsdt: leaves.value("withdrawal.principalTotalUsdt"), count: leaves.value("withdrawal.count") },
      unfinished: { count: leaves.value("unfinished.count"), principalTotalUsdt: leaves.value("unfinished.principalTotalUsdt"), unknownCount: leaves.value("unfinished.unknownCount"), earliest: leaves.value("unfinished.earliest") },
      fieldStatuses: s,
      reasons: leaves.reasons,
    };
  } catch {
    return FUNDS_UNREADABLE;
  }
}
// 两条 team-stats 路由共用正式设备口径。连接不明总数已包含持有不明。
export function parseCustomerDeviceCounts(value: unknown) {
  const row = object(value, "deviceCounts");
  const statuses = object(row.fieldStatuses, "deviceCounts.fieldStatuses");
  const fields = ["observedHeldCount", "observedOnlineCount", "unknownHoldingCount", "telemetryUnknownCount", "heldCount", "onlineCount", "fieldStatuses"];
  if (Object.keys(row).some(key => !fields.includes(key)) || Object.keys(statuses).some(key => key !== "heldCount" && key !== "onlineCount")) malformed("deviceCounts");
  const observedHeld = count(row.observedHeldCount, "deviceCounts.observedHeldCount");
  const observedOnline = count(row.observedOnlineCount, "deviceCounts.observedOnlineCount");
  const unknown = count(row.unknownHoldingCount, "deviceCounts.unknownHoldingCount");
  const uncertain = count(row.telemetryUnknownCount, "deviceCounts.telemetryUnknownCount");
  if (uncertain < unknown || observedOnline + (uncertain - unknown) > observedHeld) malformed("deviceCounts");
  function exact(field: "heldCount" | "onlineCount", observed: number, missing: number) {
    const result = nullableCount(row[field], `deviceCounts.${field}`);
    if (statuses[field] !== (missing ? "UNKNOWN" : "READY") || result !== (missing ? null : observed)) malformed(`deviceCounts.${field}`);
    return result;
  }
  return { heldCount: exact("heldCount", observedHeld, unknown), onlineCount: exact("onlineCount", observedOnline, uncertain),
    unknownHoldingCount: unknown, telemetryUnknownCount: uncertain };
}

export function customerDeviceValues(counts: ReturnType<typeof parseCustomerDeviceCounts>) {
  const holding = counts.unknownHoldingCount ? "持有情况不明" : undefined;
  return { deviceHeldCount: counts.heldCount, deviceHeldReason: holding, deviceOnlineCount: counts.onlineCount,
    deviceOnlineReason: counts.telemetryUnknownCount > counts.unknownHoldingCount ? "连接不明" : holding };
}

function customer(value: unknown, evaluatedAt: string, team?: TeamContext, includeDeviceCounts = false): SupportCustomer {
  const row = object(value, "customer");
  const enabled = bool(row.enabled, "customer.enabled");
  const due = row.due === null ? null : bool(row.due, "customer.due");
  const openCycleId = row.openCycleId === null ? null : id(row.openCycleId, "customer.openCycleId");
  const waitingReply = bool(row.waitingReply, "customer.waitingReply");
  const firstContact = bool(row.firstContact, "customer.firstContact");
  const waitingReplySinceAt = row.waitingReplySinceAt === null ? null : timestamp(row.waitingReplySinceAt, "customer.waitingReplySinceAt");
  const firstContactSinceAt = row.firstContactSinceAt === null ? null : timestamp(row.firstContactSinceAt, "customer.firstContactSinceAt");
  const maintenanceDueAt = row.maintenanceDueAt === null ? null : timestamp(row.maintenanceDueAt, "customer.maintenanceDueAt");
  if (waitingReply !== (waitingReplySinceAt !== null)) malformed("customer.waitingReplySinceAt");
  if ((enabled && firstContact) !== (firstContactSinceAt !== null)) malformed("customer.firstContactSinceAt");
  if ((enabled && due === true) !== (maintenanceDueAt !== null)) malformed("customer.maintenanceDueAt");
  if (row.evaluatedAt !== evaluatedAt) malformed("customer.evaluatedAt");
  return {
    customerId: id(row.customerId, "customer.customerId"),
    assignmentId: row.assignmentId === null ? null : id(row.assignmentId, "customer.assignmentId"),
    assignmentVersion: count(row.assignmentVersion, "customer.assignmentVersion"),
    agentAdminId: row.agentAdminId === null ? null : positive(row.agentAdminId, "customer.agentAdminId"),
    version: count(row.preferenceVersion, "customer.preferenceVersion"),
    customerNo: optionalString(row.customerNo, "customer.customerNo"),
    displayName: nullableString(row.nickname, "customer.nickname") ?? undefined,
    ...parseListTeamRow(row, team),
    ...(includeDeviceCounts && row.robot !== true && { deviceCounts: parseCustomerDeviceCounts(row.deviceCounts) }),
    ...(row.invitationCounts === undefined ? {} : { invitationCounts: parseInvitationCounts(row.invitationCounts) }),
    ...(row.inviter === undefined ? {} : { inviter: parseInvitationInviter(object(row.inviter, "customer.inviter")) }),
    ...(row.funds === undefined ? {} : { funds: parseSupportListFunds(row.funds) }),
    agentName: row.agentName==null?undefined:nonempty(row.agentName,"customer.agentName"),
    agentIdentity: customerAgentIdentity(row),
    agentAccount: row.agentAccount==null?undefined:nonempty(row.agentAccount,"customer.agentAccount"),
    customerAvatarRef: row.customerAvatarRef==null?null:row.customerAvatarRef===`/api/admin/content/support-workbench/customers/${id(row.customerId, "customer.customerId")}/avatar`?row.customerAvatarRef:malformed("customer.customerAvatarRef"),
    advisorAvatar: row.advisorAvatar==null?undefined:(()=>{const avatar=object(row.advisorAvatar,"customer.avatar");return {assetId:nonempty(avatar.assetId,"avatar.assetId"),version:count(avatar.version,"avatar.version")};})(),
    accountState: enumValue(row.activityStatus, ["ACTIVE", "DORMANT", "UNKNOWN"] as const, "customer.activityStatus"),
    windowStatus: enumValue(row.windowStatus, ["ACTIVE", "INACTIVE", "UNKNOWN"] as const, "customer.windowStatus"),
    maintenanceEnabled: enabled,
    maintenanceStatus: !enabled ? "STOPPED" : due === null ? "UNCONFIGURED" : due ? "DUE" : openCycleId ? "OPEN" : "CURRENT",
    lastEffectiveAt: row.lastEffectiveAt === null ? null : timestamp(row.lastEffectiveAt, "customer.lastEffectiveAt"),
    nextMaintenanceAt: row.nextDueAt === null ? null : timestamp(row.nextDueAt, "customer.nextDueAt"),
    waitingReply,
    firstContact,
    due,
    pendingReplyCount: count(row.pendingReplyCount, "customer.pendingReplyCount"),
    pendingConversationNo: nullableString(row.pendingConversationNo, "customer.pendingConversationNo"),
    pendingThroughMessageId: row.pendingThroughMessageId === null ? null : positive(row.pendingThroughMessageId, "customer.pendingThroughMessageId"),
    waitingReplySinceAt,
    firstContactSinceAt,
    maintenanceDueAt,
    evaluatedAt,
    robot: row.robot === true,
  };
}
const EFFECTIVE_SUPPORT_LANGUAGES = new Set(["en-US", "zh-CN", "vi-VN", "id-ID", "ms-MY", "fil-PH", "ru-RU", "kk-KZ", "uz-UZ"]);
export function parseSupportEffectiveLanguage(value: unknown): string {
  return typeof value === "string" && EFFECTIVE_SUPPORT_LANGUAGES.has(value) ? value : "en-US";
}

function legacyCustomerProfile(value: unknown): ProfilePeople {
  const profile = object(value, "detail.profile");
  // The response is freshly parsed JSON. Drop B80 keys before returning the legacy profile.
  const statistics = isRecord(profile.statistics) ? profile.statistics.data : undefined;
  if (isRecord(statistics)) {
    delete statistics.performance;
    const first = statistics.first;
    if (isRecord(first)) delete first.channel;
  }
  const finance = isRecord(profile.finance) ? profile.finance.data : undefined;
  if (isRecord(finance)) delete finance.performance;
  return parseProfilePeople(profile);
}

function detail(value: unknown): SupportCustomerDetail {
  const row = object(value, "detail");
  const rawCustomer = object(row.customer, "customer");
  const parsed = customer(rawCustomer, timestamp(row.evaluatedAt, "detail.evaluatedAt"));
  return {
    ...parsed,
    robot: parsed.robot || row.robot === true,
    ...(row.profile === undefined ? {} : { profile: legacyCustomerProfile(row.profile) }),
    effectiveLanguage: parseSupportEffectiveLanguage(rawCustomer.effectiveLanguage),
    agentAdminId: positive(parsed.agentAdminId, "detail.agentAdminId"),
    maintenanceVersion: parsed.version,
  };
}
function workbenchSnapshot(value: unknown, team?: TeamContext, includeDeviceCounts = false): SupportWorkbenchSnapshot {
  const row = object(value, "workbench");
  const scope = object(row.scope, "workbench.scope");
  const mode = enumValue(scope.mode, ["PERSONAL", "MANAGED", "ALL"] as const, "workbench.scope.mode");
  if (!Array.isArray(scope.availableModes)) malformed("workbench.scope.availableModes");
  const availableModes = scope.availableModes.map(value => enumValue(value, ["PERSONAL", "MANAGED", "ALL"] as const, "workbench.scope.availableModes"));
  if (!availableModes.includes(mode) || new Set(availableModes).size !== availableModes.length) malformed("workbench.scope.availableModes");
  const rules = object(row.rules, "workbench.rules");
  const totals = object(row.overview, "workbench.overview");
  const performance = object(row.performance, "workbench.performance");
  const completeness = object(row.completeness, "workbench.completeness");
  const rawPage = object(row.customers, "workbench.customers");
  if (!Array.isArray(performance.days)) malformed("workbench.performance.days");
  const unknownWindowCount = count(totals.unknownWindowCount, "workbench.unknownWindowCount");
  const counts: SupportCounts = {
    boundCustomers: count(totals.boundTotal, "workbench.boundTotal"),
    windowActiveCustomers: nullableCount(totals.activeTotal, "workbench.activeTotal"),
    dormantCustomers: nullableCount(totals.dormantTotal, "workbench.dormantTotal"),
    dueMaintenanceCustomers: nullableCount(totals.dueTotal, "workbench.dueTotal"),
    waitingReplyCustomers: count(totals.waitingReplyTotal, "workbench.waitingReplyTotal"),
    firstContactCustomers: count(totals.firstContactTotal, "workbench.firstContactTotal"),
    stoppedMaintenanceCustomers: count(totals.stoppedTotal, "workbench.stoppedTotal"),
  };
  if (unknownWindowCount > 0 && counts.windowActiveCustomers !== null) malformed("workbench.activeTotal");
  const trend = performance.days.map((entry) => {
    const point = object(entry, "workbench.performance.day");
    const day = nonempty(point.day, "workbench.performance.day.day");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) malformed("workbench.performance.day.day");
    return { day, executionCount: count(point.executionCount, "workbench.performance.day.executionCount"), successfulCycleCount: count(point.successfulCycleCount, "workbench.performance.day.successfulCycleCount") };
  });
  const overview: SupportOverview = {
    snapshotId: nonempty(row.snapshotId, "workbench.snapshotId"),
    evaluatedAt: timestamp(row.evaluatedAt, "workbench.evaluatedAt"),
    rulesVersion: count(row.rulesVersion, "workbench.rulesVersion"),
    scope: { actorId: positive(scope.actorId, "workbench.scope.actorId"), agentAdminId: scope.agentAdminId === null ? null : positive(scope.agentAdminId, "workbench.scope.agentAdminId"), groupId: scope.groupId === null ? null : positive(scope.groupId, "workbench.scope.groupId"), mode, availableModes },
    counts,
    knownActiveCount: count(totals.knownActiveCount, "workbench.knownActiveCount"),
    unknownWindowCount,
    activityWindowDays: nullablePositive(rules.activityWindowDays, "workbench.rules.activityWindowDays"),
    performance: { executionCount: count(performance.executionCount, "workbench.performance.executionCount"), successfulCycleCount: count(performance.successfulCycleCount, "workbench.performance.successfulCycleCount"), successfulCustomerCount: count(performance.successfulCustomerCount, "workbench.performance.successfulCustomerCount"), from: timestamp(performance.from, "workbench.performance.from"), to: timestamp(performance.to, "workbench.performance.to"), timeZone: nonempty(performance.timeZone, "workbench.performance.timeZone"), scopeVersion: performance.scopeVersion == null ? null : nonempty(performance.scopeVersion, "workbench.performance.scopeVersion"), trend },
  };
  const available = bool(rawPage.available, "workbench.customers.available");
  // B153：「提现中」算不出时 available=false、total=null；旧后端其他不可用的筛选给 0。不可用时页面不读总数（名单区是可重试的错误卡，总数写「—」），按 0 记。
  const customers = { ...page(!available && rawPage.total === null ? { ...rawPage, total: 0 } : rawPage, value => customer(value, overview.evaluatedAt, team, includeDeviceCounts)), evaluatedAt: overview.evaluatedAt, available, filter: enumValue(rawPage.filter, FILTERS, "workbench.customers.filter") };
  if (!customers.available && (customers.total !== 0 || customers.records.length !== 0)) malformed("workbench.customers.records");
  if (!customers.available && ["TODO", "WAITING_REPLY", "SEVERE_OVERDUE", "FIRST_CONTACT"].includes(customers.filter)) malformed("workbench.customers.available");
  const completenessValue = {
    unknownCount: count(completeness.unknownCount, "workbench.completeness.unknownCount"),
    unknownWindowCount: count(completeness.unknownWindowCount, "workbench.completeness.unknownWindowCount"),
    coverageStartAt: timestamp(completeness.coverageStartAt, "workbench.completeness.coverageStartAt"),
    observedThroughAt: timestamp(completeness.observedThroughAt, "workbench.completeness.observedThroughAt"),
    observationLagMillis: count(completeness.observationLagMillis, "workbench.completeness.observationLagMillis"),
    activitySource: enumValue(completeness.activitySource, ["INTERACTIVE_LOGIN"] as const, "workbench.completeness.activitySource"),
  };
  if (completenessValue.unknownWindowCount !== unknownWindowCount) malformed("workbench.completeness.unknownWindowCount");
  return { overview, customers, completeness: completenessValue, ...(team && { team }) };
}
function rules(value: unknown): SupportRules {
  const row = object(value, "rules");
  const mode = enumValue(row.inheritanceMode, MODES, "rules.inheritanceMode");
  const result: SupportRules = {
    version: count(row.version, "rules.version"),
    unboundAssignmentMode: row.unboundAssignmentMode === undefined ? "SUPERVISOR" : enumValue(row.unboundAssignmentMode, ["AUTO_RANDOM", "SUPERVISOR"] as const, "rules.unboundAssignmentMode"),
    dormantDays: nullablePositive(row.dormantDays, "rules.dormantDays"),
    maintenanceDays: nullablePositive(row.maintenanceDays, "rules.maintenanceDays"),
    activityWindowDays: nullablePositive(row.activityWindowDays, "rules.activityWindowDays"),
    inheritanceMode: mode,
    maxInheritanceDepth: row.maxInheritanceDepth === null ? null : count(row.maxInheritanceDepth, "rules.maxInheritanceDepth"),
    updatedAt: nullableTimestamp(row.updatedAt, "rules.updatedAt"),
    updatedBy: row.updatedBy === null ? null : optionalString(row.updatedBy, "rules.updatedBy"),
    reason: row.reason === null ? null : optionalString(row.reason, "rules.reason"),
    attachmentPolicy: row.attachmentPolicy === undefined || row.attachmentPolicy === null ? row.attachmentPolicy : object(row.attachmentPolicy, "rules.attachmentPolicy"),
  };
  if ((mode === "LIMITED") !== (result.maxInheritanceDepth !== null)) malformed("rules.maxInheritanceDepth");
  if (result.dormantDays !== null && result.activityWindowDays !== null && result.activityWindowDays > result.dormantDays) malformed("rules.activityWindowDays");
  return result;
}
function query(input: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) if (value !== undefined && value !== "") params.set(key, String(value));
  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}
function keyHeader(key: string): HeadersInit {
  if (key.length < 8 || key.length > 128) throw new Error("SUPPORT_IDEMPOTENCY_KEY_INVALID");
  return { "Idempotency-Key": key };
}
async function request<T>(path: string, parse: (value: unknown) => T, init: RequestInit & { preserveUnknownOutcome?: boolean; transformResponseText?: (text: string) => string } = {}): Promise<T> {
  const { transformResponseText, ...requestInit } = init;
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await guardedFetch(`${BASE}${path}`, { ...requestInit, headers, cache: "no-store", credentials: "same-origin" });
  const outcomeUnknown = init.preserveUnknownOutcome && response.headers.get("X-Nexion-Upstream-Outcome")?.trim().toLowerCase() === "unknown";
  try {
    const text = await readSupportResponseText(response);
    const data = parseSupportApiEnvelope<unknown>(response.status, transformResponseText ? transformResponseText(text) : text, true);
    if (!outcomeUnknown) return parse(data);
  } catch (error) {
    if (!outcomeUnknown) {
      if (error instanceof MContentReadError) throw new SupportClientError(error.status, error.apiCode, error.backendMessage, error.data);
      throw error;
    }
  }
  throw new SupportClientError(503, undefined, "UPSTREAM_OUTCOME_UNKNOWN");
}
function json(method: "POST" | "PUT" | "PATCH", body: object, key: string, signal?: AbortSignal): RequestInit {
  return { method, body: JSON.stringify(body), headers: keyHeader(key), signal };
}
function customerPath(customerId: string): string { return `/support-workbench/customers/${encodeURIComponent(id(customerId, "customerId"))}`; }
function attachmentPath(attachmentId: string): string { return `/conversations/attachments/${encodeURIComponent(opaqueId(attachmentId, "attachmentId"))}`; }

function parsePoolRoute(row: Record<string, unknown>): Pick<SupportBindingPoolItem, "routeState" | "routeId" | "routeGroupId" | "routeVersion"> {
  if (row.routeState === undefined && row.routeId === undefined && row.routeGroupId === undefined && row.routeVersion === undefined) return { routeState: "UNKNOWN", routeId: null, routeGroupId: null, routeVersion: null };
  const routeState = enumValue(row.routeState, ["AVAILABLE", "ABSENT", "UNKNOWN"] as const, "pool.routeState");
  const routeId = row.routeId === null ? null : id(row.routeId, "pool.routeId");
  const routeGroupId = row.routeGroupId === null ? null : id(row.routeGroupId, "pool.routeGroupId");
  const routeVersion = row.routeVersion === null ? null : positive(row.routeVersion, "pool.routeVersion");
  if (routeState === "AVAILABLE" ? routeId === null || routeVersion === null : routeId !== null || routeGroupId !== null || routeVersion !== null) malformed("pool.routeObservation");
  return { routeState, routeId, routeGroupId, routeVersion };
}

export type SupportRouteInput = { targetGroupId: string | null; expectedRouteVersion: number; sourceGroupVersion: number | null; targetGroupVersion: number | null; reason: string };
export function setSupportPoolRoute(customerId: string, input: SupportRouteInput, key: string, signal?: AbortSignal) {
  const reasonLength = Array.from(input.reason.trim()).length;
  if (reasonLength < 8 || reasonLength > 200) malformed("route.reason");
  const targetGroupId = input.targetGroupId === null ? null : wireId(input.targetGroupId, "route.targetGroupId");
  if (targetGroupId === null ? input.targetGroupVersion !== null : input.targetGroupVersion === null) malformed("route.targetVersion");
  const body = { ...input, targetGroupId, expectedRouteVersion: count(input.expectedRouteVersion, "route.expectedVersion"), sourceGroupVersion: nullablePositive(input.sourceGroupVersion, "route.sourceVersion"), targetGroupVersion: nullablePositive(input.targetGroupVersion, "route.targetVersion") };
  return request(`/support-agents/groups/customer-routes/${id(customerId, "route.customerId")}`, value => {
    const row = object(value, "route.result");
    const groupId = row.groupId === null ? null : id(row.groupId, "route.groupId");
    const version = positive(row.version, "route.version");
    if (id(row.customerId, "route.customerId") !== id(customerId, "route.expectedCustomerId") || groupId !== input.targetGroupId || version <= input.expectedRouteVersion) malformed("route.acknowledgement");
    return { id: id(row.id, "route.id"), customerId, groupId, version };
  }, json("PATCH", body, key, signal));
}

export function parseSupportSessionHolder(value: unknown, field: string): SupportSessionHolder | null {
  if (value === null) return null;
  const row = object(value, field);
  const name = nonempty(row.name, `${field}.name`);
  return { adminId: positive(row.adminId, `${field}.adminId`), name, nameIdentity: adminAccountIdentity(name, row.username, row.alias), role: enumValue(row.role, ["ADVISOR", "SUPERVISOR", "ADMIN"] as const, `${field}.role`) };
}
function sessionHold(value: unknown): SupportSessionHold {
  const row = object(value, "sessionHold");
  const state = enumValue(row.state, ["FREE", "MINE", "OTHER"] as const, "sessionHold.state");
  const holder = parseSupportSessionHolder(row.holder ?? null, "sessionHold.holder");
  if (state === "OTHER" && !holder) malformed("sessionHold.holder");
  return { state, holder, sessionRef: row.sessionRef == null ? null : nonempty(row.sessionRef, "sessionHold.sessionRef"), lastSentAt: nullableTimestamp(row.lastSentAt, "sessionHold.lastSentAt") ?? null, autoEndAt: nullableTimestamp(row.autoEndAt, "sessionHold.autoEndAt") ?? null, endMinutes: row.endMinutes == null ? null : positive(row.endMinutes, "sessionHold.endMinutes") };
}
/** A send or start refused because someone else holds the session; carries that holder for the locked composer. */
export function supportSessionBusy(error: unknown): SupportSessionHold | null {
  if (!(error instanceof SupportClientError) || error.status !== 409 || error.backendMessage !== "SUPPORT_SESSION_BUSY") return null;
  try {
    const row = object(error.data, "sessionBusy");
    const holder = error.busyHolder;
    return holder ? { state: "OTHER", holder, sessionRef: row.sessionRef == null ? null : nonempty(row.sessionRef, "sessionBusy.sessionRef"), lastSentAt: nullableTimestamp(row.lastSentAt, "sessionBusy.lastSentAt") ?? null, autoEndAt: nullableTimestamp(row.autoEndAt, "sessionBusy.autoEndAt") ?? null, endMinutes: row.endMinutes == null ? null : positive(row.endMinutes, "sessionBusy.endMinutes") } : null;
  } catch { return null; }
}

export type SupportTeamOrder = { teamSort?: TeamSort; teamDirection?: TeamDirection; teamWindow?: TeamWindow; opportunity?: FixedOrder };
export type SupportTeamQuery = SupportTeamOrder & { includeDeviceCounts?: boolean; bindingSource?: BindingSource; growthCapability?: CapabilityStatus; expectedTeamVersion?: string; expectedPayableVersion?: string };

export function supportTeamParams({ teamSort, teamDirection, teamWindow, expectedTeamVersion, growthCapability, opportunity, expectedPayableVersion, bindingSource, includeDeviceCounts }: SupportTeamQuery, pageNum: number) {
  if (expectedTeamVersion !== undefined) nonempty(expectedTeamVersion, "expectedTeamVersion");
  if (bindingSource !== undefined && !isBindingSource(bindingSource)) malformed("bindingSource");
  const selection = { ...teamGrowthParams(growthCapability, teamSort, teamWindow), bindingSource,
    includeDeviceCounts: includeDeviceCounts ? "true" : undefined };
  if (expectedPayableVersion !== undefined && opportunity !== "PAYABLE_ONLY") malformed("expectedPayableVersion");
  if (opportunity !== undefined) {
    if (!fixedOrderKeys.includes(opportunity) || teamSort || teamDirection) malformed("team.opportunity");
    if (opportunity === "PAYABLE_ONLY") {
      if (pageNum > 1 || expectedPayableVersion !== undefined) payableVersion(expectedPayableVersion);
      return { payableOnly: "true" as const, expectedPayableVersion, expectedTeamVersion, ...selection };
    }
    if (opportunity === "FASTEST_GROWTH" && !selection.includeTeamGrowth) malformed("team.opportunity");
    return { opportunity, expectedTeamVersion, ...selection };
  }
  if (!teamSort || teamSort === "DEFAULT") return { expectedTeamVersion, ...selection };
  const direction = teamDirection ?? "ASC";
  checkTeamSort(teamSort, direction);
  return { teamSort, teamDirection: direction, expectedTeamVersion, ...selection };
}

export function missingSupportTeamRoute(error: unknown) {
  return error instanceof SupportClientError && error.backendMessage === "RESOURCE_NOT_FOUND"
    && (error.status === 404 || error.status === 200 && error.apiCode === 404);
}

type PersonalCustomersQuery = { pageNum: number; pageSize: number; keyword?: string; filter: SupportCustomerFilter; includeFunds?: boolean; signal?: AbortSignal };

async function teamCustomers(options: PersonalCustomersQuery, team: SupportTeamQuery): Promise<SupportWorkbenchSnapshot> {
  const { signal, includeFunds = true, ...params } = options;
  const pageNum = positive(options.pageNum, "pageNum");
  const pageSize = positive(options.pageSize, "pageSize");
  if (pageSize > 100 || options.filter === "SEVERE_OVERDUE" || !FILTERS.includes(options.filter)) malformed("workbench.customers.query");
  const path = "/support-workbench/customers/team-stats";
  const search = query({ ...params, mode: "PERSONAL", includeFunds: includeFunds ? "true" : undefined, ...supportTeamParams(team, pageNum) });
  try {
    return await request(path + search, value => {
      const root = object(value, "workbench");
      const metadata = customerOrderMetadata(root, team.opportunity, team.expectedPayableVersion);
      const context = parseTeamContext(root, team.expectedTeamVersion, team.growthCapability);
      const result = workbenchSnapshot(value, context, team.includeDeviceCounts);
      if (team.opportunity || team.bindingSource) {
        const { records, total } = result.customers;
        if (team.opportunity && team.opportunity !== "PAYABLE_ONLY" && context.mode !== "PUBLISHED"
          || records.length !== Math.min(pageSize, Math.max(0, total - (pageNum - 1) * pageSize))
          || new Set(records.map(row => row.customerId)).size !== records.length) malformed("team.opportunity");
        for (const row of records) {
          if (row.robot || row.agentAdminId !== result.overview.scope.actorId) malformed("team.customer");
          if (team.opportunity) checkOpportunityRow(team.opportunity, row);
        }
      }
      if (result.overview.scope.mode !== "PERSONAL" || result.customers.filter !== options.filter
        || result.customers.pageNum !== pageNum || result.customers.pageSize !== pageSize) malformed("workbench.customers.queryMismatch");
      return { ...result, ...metadata };
    }, { signal });
  } catch (error) {
    // cd70b4faf 把这个固定路径匹配到 /customers/{customerId: Long}。新入口的类型参数均由上方固定或校验。
    const oldDetailBinding = error instanceof SupportClientError && error.status === 400
      && error.apiCode === 400 && error.backendMessage === "REQUEST_PARAMETER_INVALID";
    if (team.includeDeviceCounts || team.bindingSource || team.opportunity || team.growthCapability === "supported" || !oldDetailBinding && !missingSupportTeamRoute(error)) throw error;
    const result = await supportClient.snapshot({ ...options, mode: "PERSONAL", includeFunds });
    return { ...result, team: { mode: "LEGACY" } };
  }
}

function customerFilter(filter?: SupportCustomerFilter, mode?: SupportReadMode) {
  if (filter === "WITHDRAWING" && mode !== "PERSONAL") malformed("filter");
  if (filter === "SEVERE_OVERDUE" && mode !== "MANAGED" && mode !== "ALL") malformed("filter");
  return filter;
}

export const supportClient = {
  teamCustomers,
  /** includeFunds（B153 名单资金块）和「提现中」筛选只给本人客户表用，只在 mode=PERSONAL 时发。 */
  snapshot: (options: { pageNum: number; pageSize: number; keyword?: string; filter?: SupportCustomerFilter; agentId?: number; mode?: SupportReadMode; groupId?: number; from?: string; to?: string; includeFunds?: boolean; signal?: AbortSignal }) =>
    request(`/support-workbench/customers${query({ pageNum: positive(options.pageNum, "pageNum"), pageSize: positive(options.pageSize, "pageSize"), keyword: options.keyword, filter: customerFilter(options.filter, options.mode), includeFunds: options.includeFunds ? options.mode === "PERSONAL" ? "true" : malformed("includeFunds") : undefined, agentId: options.agentId, mode: options.mode === undefined ? undefined : enumValue(options.mode, ["PERSONAL", "MANAGED", "ALL"] as const, "mode"), groupId: options.groupId === undefined ? undefined : positive(options.groupId, "groupId"), from: options.from, to: options.to })}`, value => {
      const result = workbenchSnapshot(value);
      if (options.mode !== undefined && result.overview.scope.mode !== options.mode) malformed("workbench.scope.modeMismatch");
      if (result.customers.filter !== (options.filter ?? "ALL")) malformed("workbench.customers.filter");
      if (options.filter === "SEVERE_OVERDUE") {
        const { records, total, pageNum, pageSize } = result.customers;
        if (result.overview.scope.groupId !== (options.groupId ?? null) || result.overview.scope.agentAdminId !== (options.agentId ?? null)
          || pageNum !== options.pageNum || pageSize !== options.pageSize
          || records.length !== Math.min(pageSize, Math.max(0, total - (pageNum - 1) * pageSize))
          || new Set(records.map(row => row.customerId)).size !== records.length
          || records.some(row => row.robot || !row.agentAdminId || !row.waitingReply || !row.pendingReplyCount
            || !row.pendingConversationNo || !row.pendingThroughMessageId)) malformed("workbench.customers.severeOverdue");
      }
      return result;
    }, { signal: options.signal }),
  overview: async (options: { from?: string; to?: string; mode?: SupportReadMode; groupId?: number; agentId?: number; signal?: AbortSignal } = {}) =>
    (await supportClient.snapshot({ pageNum: 1, pageSize: 1, filter: "ALL", ...options })).overview,
  performanceDetails: (overview: SupportOverview, metric: PerformanceMetric, day: string | undefined, options: { pageNum: number; pageSize: number; expectedQueryVersion?: string; signal?: AbortSignal }): Promise<PerformanceDetails> => {
    const { scope, performance, evaluatedAt } = overview;
    if (!performance.scopeVersion) malformed("performance.scopeVersion");
    const point = day === undefined ? performance : performance.trend.find(row => row.day === day);
    if (!point) malformed("performance.day");
    const expectedTotal = metric === "EXECUTION" ? point.executionCount : point.successfulCycleCount;
    const { pageNum, pageSize, expectedQueryVersion, signal } = options;
    return request(`/support-workbench/performance/details${query({ mode: scope.mode, groupId: scope.groupId ?? undefined, agentId: scope.agentAdminId ?? undefined, from: performance.from, to: performance.to, evaluatedAt, scopeVersion: performance.scopeVersion, expectedTotal, metric, day, pageNum, pageSize, expectedQueryVersion })}`, value => {
      const r = object(value, "performance.details");
      const result = page(r, entry => {
        const fact = object(entry, "performance.fact");
        const sourceId = metric === "EXECUTION" ? fact.messageId : fact.successEventId;
        return { id: id(fact.id, "fact.id"), customerId: id(fact.customerId, "fact.customerId"), agentId: id(fact.agentAdminId, "fact.agentAdminId"), agentIdentity: parseAdminIdentity(fact.agentIdentity), assignmentId: id(fact.assignmentId, "fact.assignmentId"), cycleId: id(fact.cycleId, "fact.cycleId"), sourceId: sourceId == null ? null : id(sourceId, "fact.sourceId"), eventAt: timestamp(metric === "EXECUTION" ? fact.executedAt : fact.closedAt, "fact.eventAt") };
      });
      const visibleCount = count(r.visibleCount, "performance.visibleCount"), restrictedCount = count(r.restrictedCount, "performance.restrictedCount");
      const queryVersion = nonempty(r.queryVersion, "performance.queryVersion");
      const receiptScope = object(r.scope, "performance.scope");
      if (receiptScope.mode !== scope.mode || receiptScope.actorId !== scope.actorId || (receiptScope.agentAdminId ?? null) !== scope.agentAdminId || (receiptScope.groupId ?? null) !== scope.groupId) malformed("performance.scope");
      if (r.metric !== metric || (r.day ?? undefined) !== day || r.scopeVersion !== performance.scopeVersion || r.from !== performance.from || r.to !== performance.to || r.evaluatedAt !== evaluatedAt || result.total !== expectedTotal || visibleCount + restrictedCount !== result.total || result.pageNum !== pageNum || result.pageSize !== pageSize || (expectedQueryVersion && expectedQueryVersion !== queryVersion)) malformed("performance.receipt");
      if (result.records.length !== Math.min(pageSize, Math.max(0, visibleCount - (pageNum - 1) * pageSize))) malformed("performance.records");
      return { ...result, visibleCount, restrictedCount, queryVersion, windowFrom: timestamp(r.windowFrom, "performance.windowFrom"), windowTo: timestamp(r.windowTo, "performance.windowTo"), timeZone: nonempty(r.timeZone, "performance.timeZone") };
    }, { signal });
  },
  customers: async (options: { pageNum: number; pageSize: number; keyword?: string; filter?: SupportCustomerFilter; mode?: SupportReadMode; groupId?: number; agentId?: number; signal?: AbortSignal }) =>
    (await supportClient.snapshot(options)).customers,
  customerDetail: (customerId: string, signal?: AbortSignal) => request(customerPath(customerId), detail, { signal }),
  async performanceCustomerDetail(customerId: string, signal?: AbortSignal): Promise<SupportCustomerDetail & { performance?: ProfilePerformance }> {
    const path = customerPath(customerId);
    const legacy = () => request(path, detail, { signal });
    let response;
    try {
      response = await request(`${path}?metricVersion=${PERFORMANCE_VERSION}`, value => value, { signal });
    } catch (error) {
      if (!legacyPerformanceSelectorError(error, "SUPPORT_ANALYTICS_QUERY_INVALID", "SUPPORT_METRIC_VERSION_UNSUPPORTED")) throw error;
      return legacy();
    }
    const performance = profilePerformance(response);
    return performance.generation === "LEGACY" ? legacy() : { ...detail(response), performance };
  },
  sessionHold: (customerId: string, signal?: AbortSignal) => request(`${customerPath(customerId)}/session-hold`, sessionHold, { signal }),
  endSessionHold: (customerId: string, idempotencyKey: string, sessionRef: string, signal?: AbortSignal) => request(`${customerPath(customerId)}/session-hold/end`, () => undefined, json("POST", { sessionRef }, idempotencyKey, signal)),
  conversationState: (conversationNo: string, signal?: AbortSignal) => request(`/conversations/${encodeURIComponent(nonempty(conversationNo, "conversationNo"))}`, (value) => {
    const row = object(object(value, "conversation.detail").conversation, "conversation");
    return { status: enumValue(row.status, ["OPEN", "TRANSFERRED", "RESOLVED", "CLOSED"] as const, "conversation.status"), version: count(row.version, "conversation.version") };
  }, { signal }),
  maintenanceHistory: (customerId: string, options: { pageNum: number; pageSize: number; signal?: AbortSignal }) =>
    request(`${customerPath(customerId)}/maintenance/history${query({ pageNum: positive(options.pageNum, "pageNum"), pageSize: positive(options.pageSize, "pageSize") })}`, (value): SupportMaintenanceHistory => {
      const row = object(value, "maintenance.history");
      if (!Array.isArray(row.cycles) || !Array.isArray(row.executions)) malformed("maintenance.history.records");
      return {
        customerId: id(row.customerId, "maintenance.customerId"), pageNum: positive(row.pageNum, "maintenance.pageNum"), pageSize: positive(row.pageSize, "maintenance.pageSize"),
        totalCycles: count(row.totalCycles, "maintenance.totalCycles"), totalExecutions: count(row.totalExecutions, "maintenance.totalExecutions"),
        cycles: row.cycles.map((entry) => { const cycle = object(entry, "maintenance.cycle"); return { id: id(cycle.id, "maintenance.cycle.id"), agentAdminId: cycle.agentAdminId == null ? null : id(cycle.agentAdminId, "maintenance.cycle.agentAdminId"), agentIdentity: parseAdminIdentity(cycle.agentIdentity), kind: "CYCLE", occurredAt: timestamp(cycle.openedAt, "maintenance.cycle.openedAt"), state: nonempty(cycle.status, "maintenance.cycle.status") }; }),
        executions: row.executions.map((entry) => { const execution = object(entry, "maintenance.execution"); return { id: id(execution.id, "maintenance.execution.id"), agentAdminId: execution.agentAdminId == null ? null : id(execution.agentAdminId, "maintenance.execution.agentAdminId"), agentIdentity: parseAdminIdentity(execution.agentIdentity), kind: "EXECUTION", occurredAt: timestamp(execution.executedAt, "maintenance.execution.executedAt") }; }),
      };
    }, { signal: options.signal }),
  setMaintenance: (customerId: string, input: { enabled: boolean; reason: string; expectedVersion: number; expectedAssignmentId: string }, idempotencyKey: string, signal?: AbortSignal) =>
    request(`${customerPath(customerId)}/maintenance`, (value) => { const row = object(value, "maintenance.result"); return { customerId: id(row.customerId, "maintenance.customerId"), assignmentId: id(row.assignmentId, "maintenance.assignmentId"), enabled: bool(row.enabled, "maintenance.enabled"), version: positive(row.version, "maintenance.version") }; }, json("PATCH", { ...input, expectedVersion: positive(input.expectedVersion, "maintenance.expectedVersion"), expectedAssignmentId: wireId(input.expectedAssignmentId, "maintenance.expectedAssignmentId") }, idempotencyKey, signal)),
  bindingPool: (options: { pageNum: number; pageSize: number; keyword?: string; reason?: SupportPoolReason; groupId?: number; signal?: AbortSignal }) =>
    request(`/support-agents/binding-pool${query({ pageNum: positive(options.pageNum, "pageNum"), pageSize: positive(options.pageSize, "pageSize"), keyword: options.keyword, reason: options.reason, groupId: options.groupId === undefined ? undefined : positive(options.groupId, "groupId") })}`, (value) => page(value, (entry): SupportBindingPoolItem => {
      const row = object(entry, "bindingPool.item");
      return { ...parsePoolRoute(row), customerId: id(row.customerId, "bindingPool.customerId"), reason: enumValue(row.reason, POOL_REASONS, "bindingPool.reason"), enteredAt: timestamp(row.enteredAt, "bindingPool.enteredAt"), version: count(row.version, "bindingPool.version"), customerNo: optionalString(row.customerNo, "bindingPool.customerNo"), displayName: optionalString(row.displayName ?? row.nickname ?? undefined, "bindingPool.displayName"), ...parseCustomerPhoneFields(row), inviterCustomerId: row.inviterCustomerId === null ? null : row.inviterCustomerId === undefined ? undefined : id(row.inviterCustomerId, "bindingPool.inviterCustomerId"), pendingMessageCount: row.pendingMessageCount === undefined ? undefined : count(row.pendingMessageCount, "bindingPool.pendingMessageCount"), autoEligible: row.autoEligible==null?undefined:row.autoEligible===0?false:row.autoEligible===1?true:bool(row.autoEligible,"pool.autoEligible"), autoAttemptState: optionalString(row.autoAttemptState,"pool.autoAttemptState"), attempts: row.attempts==null?undefined:count(row.attempts,"pool.attempts"), lastAttemptAt: nullableTimestamp(row.lastAttemptAt,"pool.lastAttemptAt"), lastOutcome: row.lastOutcome==null?row.lastOutcome:nullableString(row.lastOutcome,"pool.lastOutcome"), lastMessageAt: nullableTimestamp(row.lastMessageAt, "bindingPool.lastMessageAt"), waitingSince: nullableTimestamp(row.waitingSince, "bindingPool.waitingSince"), lastMessagePreview: row.lastMessagePreview == null ? null : nullableString(row.lastMessagePreview, "bindingPool.lastMessagePreview"), robot: row.robot === true };
    }), { signal: options.signal }),
  agents: (options: { pageNum: number; pageSize: number; groupId?: number; signal?: AbortSignal }) =>
    request(`/support-agents/page${query({ pageNum: positive(options.pageNum, "pageNum"), pageSize: positive(options.pageSize, "pageSize"), groupId: options.groupId === undefined ? undefined : positive(options.groupId, "groupId") })}`, (value) => page(value, (entry): SupportAgentCandidate => {
      const row = object(entry, "agent");
      if (!Array.isArray(row.serviceTypes)) malformed("agent.serviceTypes");
      const status = enumValue(row.status, ["enabled", "disabled"] as const, "agent.status");
      const assignmentEligible = bool(row.assignmentEligible, "agent.assignmentEligible");
      const enabled = bool(row.enabled, "agent.enabled");
      if (assignmentEligible && (status !== "enabled" || !enabled)) malformed("agent.assignmentEligible");
      const name = nonempty(row.name, "agent.name");
      return { status, assignmentEligible, adminId: positive(row.adminId, "agent.adminId"), name, ...supportRosterAccount(name, row), seatType: enumValue(row.seatType, ["MANAGER", "DEDICATED", "GENERAL"] as const, "agent.seatType"), serviceTypes: row.serviceTypes.map((type) => enumValue(type, ["support", "advisor"] as const, "agent.serviceTypes")), enabled, busy: bool(row.busy, "agent.busy"), assignedUserCount: count(row.assignedUserCount, "agent.assignedUserCount"), maxConcurrent: row.maxConcurrent === null ? null : count(row.maxConcurrent, "agent.maxConcurrent"), currentActiveSessions: row.currentActiveSessions === undefined ? undefined : count(row.currentActiveSessions, "agent.currentActiveSessions"), avatarAssetId: row.avatarAssetId==null?undefined:nonempty(row.avatarAssetId,"agent.avatar"), avatarVersion: row.avatarVersion==null?undefined:count(row.avatarVersion,"agent.avatarVersion"), version: count(row.version, "agent.version") };
    }), { signal: options.signal }),
  transfer: (input: { targetAgentAdminId: number; customers: Array<{ id: string; expectedAssignmentId: string | null; expectedVersion: number }>; reason: string }, idempotencyKey: string, signal?: AbortSignal) =>
    request("/support-agents/assignments/transfer", (value): SupportTransferResult => {
      if (!Array.isArray(value)) malformed("transfer.assignments");
      const assignments = value.map((entry) => { const item = object(entry, "transfer.assignment"); return { customerId: id(item.customerId, "transfer.customerId"), assignmentId: id(item.id, "transfer.id"), agentAdminId: positive(item.agentAdminId, "transfer.agentAdminId"), version: positive(item.version, "transfer.version") }; });
      if (assignments.length !== input.customers.length || new Set(assignments.map((item) => item.customerId)).size !== assignments.length || assignments.some((item) => item.agentAdminId !== input.targetAgentAdminId) || input.customers.some((item) => !assignments.some((assigned) => assigned.customerId === id(item.id, "transfer.input.id")))) malformed("transfer.assignments");
      return { assignments };
    }, json("POST", { ...input, targetAgentAdminId: positive(input.targetAgentAdminId, "transfer.targetAgentAdminId"), customers: input.customers.map((item) => ({ id: wireId(item.id, "transfer.customerId"), expectedAssignmentId: item.expectedAssignmentId === null ? null : wireId(item.expectedAssignmentId, "transfer.expectedAssignmentId"), expectedVersion: positive(item.expectedVersion, "transfer.expectedVersion") })) }, idempotencyKey, signal)),
  rules: (signal?: AbortSignal) => request("/support-agents/rules", rules, { signal }),
  updateRules: (input: Pick<SupportRules, "dormantDays" | "maintenanceDays" | "activityWindowDays" | "inheritanceMode" | "maxInheritanceDepth" | "unboundAssignmentMode"> & { expectedVersion: number; reason: string }, idempotencyKey: string, signal?: AbortSignal) =>
    request("/support-agents/rules", rules, json("PUT", { ...input, expectedVersion: positive(input.expectedVersion, "rules.expectedVersion") }, idempotencyKey, signal)),
  command: (key: string, signal?: AbortSignal) => request(`/support-workbench/commands/${encodeURIComponent(key)}`, (value): SupportCommandResult => {
    const row = object(value, "command");
    if (row.status === "REJECTED") {
      if (row.sent !== false || row.idempotencyKey !== key.trim()
        || !Number.isInteger(row.businessCode) || Number(row.businessCode) < 400 || Number(row.businessCode) >= 500) malformed("command.rejection");
      const clientMessageId = nonempty(row.clientMessageId, "command.clientMessageId");
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(clientMessageId)) malformed("command.clientMessageId");
      const businessReason = nonempty(row.businessReason, "command.businessReason");
      const reason = businessReason === SUPPORT_STRONG_REMINDER_NOT_ALLOWED ? parseSupportStrongReminderReason(row.reason) : undefined;
      if (businessReason === SUPPORT_STRONG_REMINDER_NOT_ALLOWED && (row.businessCode !== 422 || !reason)) malformed("command.rejection.reason");
      return {
        status: "REJECTED", sent: false,
        customerId: id(row.customerId, "command.customerId"),
        operation: enumValue(row.operation, ["M3_CONVERSATION_INITIATE", "M3_CONVERSATION_REPLY"] as const, "command.operation"),
        idempotencyKey: key.trim(), clientMessageId,
        businessCode: row.businessCode as number,
        businessReason,
        ...(reason && { reason }),
      };
    }
    const result = row.result === undefined ? undefined : object(row.result, "command.result");
    if (typeof row.operationId === "string" && typeof row.previewId === "string" && Array.isArray(row.customers) && ["RUNNING", "COMPLETED"].includes(String(row.status))) return { status: row.status === "COMPLETED" ? "SUCCEEDED" : "PENDING", result: row };
    const status = enumValue(row.status, ["PROCESSING", "UNKNOWN", "PENDING", "SUCCEEDED", "FAILED"] as const, "command.status");
    if (result && result.code === 0) {
      const receipt = status === "SUCCEEDED"
        ? { status, result: parseSupportWriteIdentities(result.data) }
        : { status, result: result.data };
      if (row.resultType === "M3_CONVERSATION_REPLY" || row.resultType === "M3_CONVERSATION_INITIATE") return { ...receipt, messageOperation: row.resultType };
      return receipt;
    }
    if (result && typeof result.batchId === "string" && result.counts) return { status, result };
    if (typeof row.operationId === "string" && Array.isArray(row.customers)) return { status, result: row };
    if (result) malformed("command.result.code");
    const businessCode = row.businessCode;
    if (businessCode != null && (!Number.isInteger(businessCode) || Number(businessCode) < -2147483648 || Number(businessCode) > 2147483647)) malformed("command.businessCode");
    const businessReason = row.businessReason == null ? row.businessReason as null | undefined
      : enumValue(row.businessReason, ["M3_TIMEOUT_POLICY_STALE", "M3_TIMEOUT_POLICY_UNCHANGED"] as const, "command.businessReason");
    // 群发创建的拒绝随 FAILED 返回，不是单发的 REJECTED 回执。
    return { status, businessCode: businessCode as number | null | undefined, businessReason,
      ...(status === "FAILED" && row.failureCode != null && { failureCode: nonempty(row.failureCode, "command.failureCode") }),
      ...(status === "FAILED" && row.reason != null && { reason: nonempty(row.reason, "command.reason") }),
    };
  }, { signal }),
  attachmentPolicy: (signal?: AbortSignal) => request("/conversations/attachments/policy", (value): SupportAttachmentPolicy => {
    const row = object(value, "attachment.policy");
    if (!Array.isArray(row.allowedMimeTypes)) malformed("attachment.policy.allowedMimeTypes");
    return { available: bool(row.available, "attachment.policy.available"), allowedMimeTypes: row.allowedMimeTypes.map((mime) => enumValue(mime, ["image/png", "image/jpeg"] as const, "attachment.policy.allowedMimeTypes")), maxBytes: nullablePositive(row.maxBytes, "attachment.policy.maxBytes"), maxPixels: nullablePositive(row.maxPixels, "attachment.policy.maxPixels"), ttlSeconds: nullablePositive(row.ttlSeconds, "attachment.policy.ttlSeconds"), unavailableReason: nullableString(row.unavailableReason, "attachment.policy.unavailableReason") };
  }, { signal }),
  uploadAttachment: (input: { file: File; customerId: string; clientUploadId: string; expectedAssignmentId: string }, idempotencyKey: string, signal?: AbortSignal) => {
    const form = new FormData();
    form.set("file", input.file);
    form.set("customerId", id(input.customerId, "upload.customerId"));
    form.set("clientUploadId", nonempty(input.clientUploadId, "upload.clientUploadId"));
    form.set("expectedAssignmentId", id(input.expectedAssignmentId, "upload.expectedAssignmentId"));
    return request("/conversations/attachments", (value): SupportAttachment => {
      const row = object(value, "attachment");
      return { id: opaqueId(row.id, "attachment.id"), customerId: id(row.customerId, "attachment.customerId"), mime: enumValue(row.mime, ["image/jpeg", "image/png"] as const, "attachment.mime"), bytes: positive(row.bytes, "attachment.bytes"), width: positive(row.width, "attachment.width"), height: positive(row.height, "attachment.height"), state: enumValue(row.state, ["READY"] as const, "attachment.state"), expiresAt: timestamp(row.expiresAt, "attachment.expiresAt") };
    }, { method: "POST", body: form, headers: keyHeader(idempotencyKey), signal });
  },
  attachmentContentUrl: (attachmentId: string) => `${BASE}${attachmentPath(attachmentId)}/content`,
  attachmentContent: async (attachmentId: string, signal?: AbortSignal, range?: string): Promise<Blob> => {
    const headers = new Headers();
    if (range) headers.set("Range", range);
    const response = await guardedFetch(`${BASE}${attachmentPath(attachmentId)}/content`, { headers, credentials: "same-origin", cache: "no-store", signal });
    if (!response.ok || !["image/jpeg", "image/png"].includes((response.headers.get("Content-Type") || "").split(";")[0].toLowerCase())) {
      try { parseSupportApiEnvelope(response.status, await readSupportResponseText(response), true); }
      catch (error) {
        if (error instanceof MContentReadError) throw new SupportClientError(error.status, error.apiCode, error.backendMessage);
        throw error;
      }
      malformed("attachment.contentType");
    }
    return response.blob();
  },
  cancelAttachment: (attachmentId: string, idempotencyKey: string, signal?: AbortSignal) =>
    request(attachmentPath(attachmentId), () => undefined, { method: "DELETE", headers: keyHeader(idempotencyKey), signal }),
  sendConversationReply: (conversationNo: string, input: SupportMessageInput, idempotencyKey: string, signal?: AbortSignal) =>
    request(`/conversations/${encodeURIComponent(nonempty(conversationNo, "conversationNo"))}/replies`, value => ({ ...messageResult(value, input), conversation: value }), json("POST", { body: input.content ?? "", kind: input.kind, skuId: input.skuId, linkTarget: input.linkTarget, attachmentId: input.attachmentId, intent: input.intent, clientMessageId: input.clientMessageId, expectedAssignmentId: wireId(input.expectedAssignmentId, "conversation.expectedAssignmentId"), expectedStatus: input.expectedStatus ?? "OPEN", expectedVersion: count(input.expectedVersion, "conversation.expectedVersion"), replyTargets: input.replyTargets?.map((target) => ({ ...target, throughMessageId: positive(target.throughMessageId, "conversation.throughMessageId") })), reason: "专属客服回复客户消息", ...(input.strongReminder === true && { strongReminder: true }) }, idempotencyKey, signal)),
  createConversation: (input: Omit<SupportMessageInput, "strongReminder"> & { customerId: string }, idempotencyKey: string, signal?: AbortSignal) =>
    request("/conversations", messageResult, json("POST", { conversationType: "ADVISOR", userId: wireId(input.customerId, "conversation.customerId"), openingText: input.content ?? "", kind: input.kind, skuId: input.skuId, linkTarget: input.linkTarget, attachmentId: input.attachmentId, intent: input.intent, clientMessageId: input.clientMessageId, expectedAssignmentId: wireId(input.expectedAssignmentId, "conversation.expectedAssignmentId"), replyTargets: input.replyTargets?.map((target) => ({ ...target, throughMessageId: positive(target.throughMessageId, "conversation.throughMessageId") })) }, idempotencyKey, signal)),
  startConversation: (input: SupportStartConversationInput, idempotencyKey: string, signal?: AbortSignal) =>
    request("/conversations", value => messageResult(value, input), json("POST", { conversationType: "ADVISOR", userId: wireId(input.customerId, "conversation.customerId"), openingText: input.openingText, kind: "TEXT", intent: input.intent, clientMessageId: input.clientMessageId, expectedAssignmentId: wireId(input.expectedAssignmentId, "conversation.expectedAssignmentId"), replyTargets: input.replyTargets?.map((target) => ({ ...target, throughMessageId: positive(target.throughMessageId, "conversation.throughMessageId") })), ...(input.strongReminder === true && { strongReminder: true }) }, idempotencyKey, signal)),
};

/** A completed idempotency entry can contain a business refusal with no conversation data. */
export async function querySupportMessage(key: string, customerId?: string, conversationNo?: string): Promise<SupportCommandResult> {
  const receipt = await supportClient.command(key);
  if (receipt.status !== "SUCCEEDED") return receipt;
  const expectedOperation = conversationNo ? "M3_CONVERSATION_REPLY" : "M3_CONVERSATION_INITIATE";
  if (receipt.messageOperation !== expectedOperation || (!customerId && !conversationNo)) return { status: "UNKNOWN" };
  const data = object(receipt.result, "command.message");
  const target = id(data.userId, "command.message.userId");
  const conversation = nonempty(data.conversationNo, "command.message.conversationNo");
  if ((customerId && customerId !== target) || (conversationNo && conversationNo !== conversation)) return { status: "UNKNOWN" };
  return receipt;
}

export type SupportUnboundPolicy = { alertMinutes: number; fallbackMinutes: number; defaultGroupId: number | null; defaultGroupName: string | null; version: number; updatedBy: string; reason: string; updatedAt: string };
export type SupportUnboundPolicyUpdate = Pick<SupportUnboundPolicy, "alertMinutes" | "fallbackMinutes" | "defaultGroupId" | "reason"> & { expectedVersion: number };
const unboundPolicy = (value: unknown): SupportUnboundPolicy => {
  const row = object(value, "unboundPolicy");
  return { alertMinutes: positive(row.alertMinutes, "unboundPolicy.alertMinutes"), fallbackMinutes: positive(row.fallbackMinutes, "unboundPolicy.fallbackMinutes"), defaultGroupId: row.defaultGroupId == null ? null : positive(row.defaultGroupId, "unboundPolicy.defaultGroupId"), defaultGroupName: row.defaultGroupName == null ? null : nonempty(row.defaultGroupName, "unboundPolicy.defaultGroupName"), version: positive(row.version, "unboundPolicy.version"), updatedBy: nonempty(row.updatedBy, "unboundPolicy.updatedBy"), reason: nonempty(row.reason, "unboundPolicy.reason"), updatedAt: timestamp(row.updatedAt, "unboundPolicy.updatedAt") };
};
function savedPolicy(value: unknown, input: SupportUnboundPolicyUpdate): SupportUnboundPolicy {
  const row = unboundPolicy(value);
  if (row.version !== input.expectedVersion + 1 || row.alertMinutes !== input.alertMinutes || row.fallbackMinutes !== input.fallbackMinutes
    || row.defaultGroupId !== input.defaultGroupId || row.reason !== input.reason) malformed("unboundPolicy.receipt");
  return row;
}
/** D-3 / M-18: how long an unassigned inquiry may wait before an alert / automatic fallback, and the default receiving group. */
export const supportUnboundPolicyClient = {
  read: (signal?: AbortSignal) => request("/support-agents/unbound-policy", unboundPolicy, { signal }),
  update: (input: SupportUnboundPolicyUpdate, key: string) =>
    request("/support-agents/unbound-policy", value => savedPolicy(value, input), json("PUT", input, key)),
  command: (key: string, input: SupportUnboundPolicyUpdate) => readManagementCommand(key, "SUPPORT_UNBOUND_POLICY", value => savedPolicy(value, input)),
};

/** A successful management receipt contains the original API envelope, not the current entity. */
function readManagementCommand<T>(key: string, resultType: string, parse: (value: unknown) => T) {
  return request(`/support-workbench/commands/${encodeURIComponent(key)}`, (value) => {
    const row = object(value, "command");
    const status = enumValue(row.status, ["PROCESSING", "UNKNOWN", "PENDING", "SUCCEEDED", "FAILED"] as const, "command.status");
    if (status !== "SUCCEEDED") return { status } as const;
    const result = object(row.result, "command.result");
    if (row.resultType !== resultType || result.code !== 0) malformed("command.resultType");
    return { status, result: parse(result.data) } as const;
  });
}

export function readFirstAssignmentCommand(key: string, customerId: string, targetAgentAdminId: number) {
  return readManagementCommand(key, "SUPPORT_TRANSFER", (value) => {
    if (!Array.isArray(value) || value.length !== 1) malformed("transfer.assignments");
    const row = object(value[0], "transfer.assignment");
    if (id(row.customerId, "transfer.customerId") !== customerId || row.agentAdminId !== targetAgentAdminId) malformed("transfer.assignment");
    return id(row.id, "transfer.id");
  });
}

export type SupportWelcomeLanguage = "zh" | "en" | "vi";
export type SupportWelcomeTexts = Record<SupportWelcomeLanguage, string>;
export type SupportWelcomeMessage = { version: number; texts: SupportWelcomeTexts; updatedAt: string | null; updatedBy: string | null; updatedByIdentity?: AdminIdentity | null; reason: string | null };
type SupportWelcomeUpdate = { expectedVersion: number; texts: SupportWelcomeTexts; reason: string };
const welcomeMessage = (value: unknown): SupportWelcomeMessage => {
  const row = object(value, "welcome");
  const texts = object(row.texts, "welcome.texts");
  // B16 always returns these three; null means never edited, a missing field means the response is incomplete.
  if (row.updatedAt === undefined || row.updatedBy === undefined || row.reason === undefined) malformed("welcome.audit");
  return {
    version: positive(row.version, "welcome.version"),
    texts: { zh: nonempty(texts.zh, "welcome.texts.zh"), en: nonempty(texts.en, "welcome.texts.en"), vi: nonempty(texts.vi, "welcome.texts.vi") },
    updatedAt: nullableTimestamp(row.updatedAt, "welcome.updatedAt") ?? null,
    updatedBy: row.updatedBy === null ? null : nonempty(row.updatedBy, "welcome.updatedBy"),
    updatedByIdentity: parseAdminIdentity(row.updatedByIdentity),
    reason: row.reason === null ? null : nonempty(row.reason, "welcome.reason"),
  };
};
function savedWelcome(value: unknown, input: SupportWelcomeUpdate) {
  const result = welcomeMessage(value);
  if (result.version !== input.expectedVersion + 1 || result.reason !== input.reason
    || (["zh", "en", "vi"] as const).some(language => result.texts[language] !== input.texts[language])) malformed("welcome.receipt");
  return result;
}
/** B16: the one welcome copy every new user receives in their support conversation right after registration. */
export const supportWelcomeMessageClient = {
  read: (signal?: AbortSignal) => request("/support-agents/welcome-message", welcomeMessage, { signal }),
  update: (input: SupportWelcomeUpdate, idempotencyKey: string, signal?: AbortSignal) =>
    request("/support-agents/welcome-message", (value) => savedWelcome(value, input), json("PUT", { ...input, expectedVersion: positive(input.expectedVersion, "welcome.expectedVersion") }, idempotencyKey, signal)),
};

type M5RulesInput = Parameters<typeof supportClient.updateRules>[0];
type M5WelcomeInput = Parameters<typeof supportWelcomeMessageClient.update>[0];
function savedM5Rules(value: unknown, input: M5RulesInput) {
  const result = rules(value);
  if (result.version !== input.expectedVersion + 1
    || (["dormantDays", "maintenanceDays", "activityWindowDays", "inheritanceMode", "maxInheritanceDepth", "unboundAssignmentMode"] as const)
      .some(field => result[field] !== input[field])) malformed("rules.receipt");
  return result;
}
/** M5-only receipt validation; other support pages keep their existing contracts. */
export const m5ManagementClient = {
  rules: (input: M5RulesInput, key: string) => request("/support-agents/rules", value => savedM5Rules(value, input), json("PUT", input, key)),
  rulesCommand: (key: string, input: M5RulesInput) => readManagementCommand(key, "SUPPORT_RULES", value => savedM5Rules(value, input)),
  welcome: (input: M5WelcomeInput, key: string) => request("/support-agents/welcome-message", value => savedWelcome(value, input), json("PUT", input, key)),
  welcomeCommand: (key: string, input: M5WelcomeInput) => readManagementCommand(key, "SUPPORT_WELCOME", value => savedWelcome(value, input)),
};

export type SupportPersonalPhrase = { id: string; content: string };
const phraseList = (value: unknown): SupportPersonalPhrase[] => {
  if (!Array.isArray(value)) malformed("phrases");
  return value.map((entry) => { const row = object(entry, "phrase"); return { id: id(row.id, "phrase.id"), content: nonempty(row.content, "phrase.content") }; });
};
/** D-9: advisor-private quick replies; nothing is shared, so no review or idempotency ledger is involved. */
export const supportPhraseClient = {
  list: (signal?: AbortSignal) => request("/support-workbench/phrases", phraseList, { signal }),
  add: (content: string) => request("/support-workbench/phrases", phraseList, { method: "POST", body: JSON.stringify({ content }) }),
  remove: (phraseId: string) => request(`/support-workbench/phrases/${encodeURIComponent(id(phraseId, "phrase.id"))}`, phraseList, { method: "DELETE" }),
};

export async function findSupportPoolCustomer(customerId: string, groupId?: number, signal?: AbortSignal): Promise<SupportBindingPoolItem | null> {
  for (let pageNum = 1; ; pageNum++) {
    signal?.throwIfAborted();
    const result = await supportClient.bindingPool({ pageNum, pageSize: 100, keyword: customerId, groupId, signal });
    const found = result.records.find(row => row.customerId === customerId);
    if (found) return found;
    if (!result.records.length || pageNum * result.pageSize >= result.total) return null;
  }
}

export async function readSupportPoolCustomer(customerId: string, groupId?: number, signal?: AbortSignal): Promise<SupportBindingPoolItem> {
  const current = await findSupportPoolCustomer(customerId, groupId, signal);
  signal?.throwIfAborted();
  if (!current) throw new Error("SUPPORT_RECOVERY_FACTS_UNAVAILABLE");
  return current;
}

export async function verifySupportTransfer(input: Parameters<typeof supportClient.transfer>[0], status: "SUCCEEDED" | "FAILED", groupId?: number, signal?: AbortSignal): Promise<void> {
  for (const expected of input.customers) {
    if (status === "FAILED" && expected.expectedAssignmentId === null) {
      const current = await readSupportPoolCustomer(expected.id, groupId);
      if (current.version !== expected.expectedVersion) throw new Error("SUPPORT_RECOVERY_FACTS_CHANGED");
    } else {
      const current = await supportClient.customerDetail(expected.id, signal);
      const matches = status === "SUCCEEDED"
        ? current.customerId === expected.id && current.agentAdminId === input.targetAgentAdminId && current.assignmentId !== null && current.assignmentId !== expected.expectedAssignmentId
        : current.customerId === expected.id && current.assignmentId === expected.expectedAssignmentId && current.assignmentVersion === expected.expectedVersion;
      if (!matches) throw new Error("SUPPORT_RECOVERY_FACTS_CHANGED");
    }
  }
}

/** An absent receipt is the old-server case. A present receipt must identify this send. */
export function readStrongReminderDowngrade(value: unknown, clientMessageId: string): StrongReminderDowngrade | undefined {
  const row = object(value, "messageResult");
  if (!("sentMessage" in row)) return "downgraded";
  const sent = object(row.sentMessage, "messageResult.sentMessage");
  if (sent.clientMessageId !== clientMessageId || typeof sent.strongReminder !== "boolean") malformed("messageResult.sentMessage");
  if (!sent.strongReminder) return "notSet";
}

function messageResult(value: unknown, input?: Pick<SupportMessageInput, "clientMessageId" | "strongReminder">): SupportMessageResult {
  const row = object(value, "messageResult");
  const strongReminderDowngrade = input?.strongReminder === true ? readStrongReminderDowngrade(row, input.clientMessageId) : undefined;
  const ownerAgentIdentity = parseAdminIdentity(row.ownerAgentIdentity);
  if (ownerAgentIdentity !== undefined) row.ownerAgentIdentity = ownerAgentIdentity;
  return { conversationNo: nonempty(row.conversationNo, "messageResult.conversationNo"), ownerAgentIdentity, ...(strongReminderDowngrade && { strongReminderDowngrade }) };
}

export { request as supportRequest, object as supportObject, id as parseSupportId, count as parseSupportCount, page as parseSupportPage, json as supportJson, query as supportQuery, timestamp as parseSupportTime };
