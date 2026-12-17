import { adminIdentityFromParts, parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { GIFT_CODE_TRIAL_REASON, isGiftCodeTrial } from "./device-source";
import { isIdempotencyOutcomeOpen, outcomeStaysUnknown } from "@/lib/admin/outcome-classification";
import { isAdminAuthFailure, resetAdminSession } from "@/lib/admin/auth-session";
import { currentAdminOperator } from "@/lib/admin/current-operator";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import { createPendingMutationStore } from "@/lib/admin/pending-mutation-store";
import { normalizeAuthoritativePage } from "@/lib/admin/authoritative-page-contract";
import { normalizeC3Adjustment } from "@/lib/admin/c3-adjustment-contract";
import { parseStrictFiniteNumber } from "@/lib/admin/strict-number";
import { parseBusinessTime } from "@/lib/admin/business-time";
import { parseCustomerPhoneFields, type CustomerListQuery, type CustomerPhoneFields } from "./customer-phone";
import { parseDetailTeam, withDetailTeam, type TeamProfile } from "./user360-team";
import { SupportClientError, supportRequest, supportObject, parseSupportId, parseSupportListFunds } from "./m-support-client.ts";
import { fundFlowsRequest, parseFundSummary, type FundFlowsAsk } from "./m-support-enhancements";
import type { SupportListFunds } from "./support-funds";
import { parseUserLatestFunds, preserveUserFundAmounts, type UserLatestFundActivity } from "./user-latest-funds-contract";
import { parseSupportAdvisor, type SupportAdvisor } from "./support-advisor-contract";
import {
  parseUser360Session, parseUserAcquisition, parseUserExportRowCount, parseUserLoginDevice,
  isUserTimestamp, parseUserOnlineSessionCount, parseUserPresence, parseUserPresenceSummary,
  type UserAcquisitionRead, type UserLoginDevice, type UserOnlineSessionCount, type UserPresence,
  type UserPresenceFilter, type UserPresenceSummary, type UserSessionPresence,
} from "./user-presence-contract";
import {
  parseInvitationCountReason, parseInvitationCounts, type InvitationCounts, parseInvitationInviter, parseInvitationInviterDetail, parseSupportInvitationInviterDetail,
  type InvitationCountReason, type InvitationInviter, type InvitationInviterDetail, type SupportInvitationInviterDetail,
} from "./invitation-read-contract.ts";
import type { CapabilityStatus } from "./support-home-capabilities";
import {
  checkTeamSort, invalidTeamResponse, parseTeamContext, parseListTeamRow, teamGrowthParams, teamVersionQuery,
  type TeamContext, type TeamDirection, type TeamRow, type TeamSort, type TeamWindow,
} from "./team-statistics";

interface ApiResult<T> {
  code: number;
  message?: string;
  data?: T;
}

export type JsonRecord = Record<string, unknown>;

interface PageResult<T> {
  total?: number | string | null;
  pageNum?: number | string | null;
  pageSize?: number | string | null;
  records?: T[] | null;
}

export interface UserPage<T> {
  total: number;
  pageNum: number;
  pageSize: number;
  records: T[];
}

export interface UserProfileExportOptions {
  advisorColumns: boolean;
  advisorAliasColumn: boolean;
  maskingSelectable: boolean;
}

export interface UserProfilesPage extends UserPage<User360Profile> {
  exportOptions?: UserProfileExportOptions;
}

export interface C1TeamProfilesPage extends UserProfilesPage {
  team: TeamContext;
  records: (User360Profile & TeamRow)[];
}

export interface C1TeamProfilesQuery extends UserProfilePresenceQuery {
  growthCapability?: CapabilityStatus;
  teamSort?: TeamSort;
  teamDirection?: TeamDirection;
  teamWindow?: TeamWindow;
  expectedTeamVersion?: string;
}

export type UserProfileExportMasking = "MASKED" | "NONE";

export interface UserProfileQuery {
  keyword?: string;
  status?: string;
  riskMin?: number;
  userId?: number | string;
  phoneHash?: string;
  phoneMasked?: string;
  tier?: string;
  vRank?: string;
  referralCode?: string;
  depositMin?: number;
  depositMax?: number;
  usdtMin?: number;
  usdtMax?: number;
  nexMin?: number;
  nexMax?: number;
  riskBand?: string;
  joinedFrom?: string;
  joinedTo?: string;
  includeRobots?: boolean;
  pageNum?: number;
  pageSize?: number;
}

export interface UserProfilePresenceQuery extends UserProfileQuery {
  presence?: UserPresenceFilter;
}

export interface User360Profile extends JsonRecord, CustomerPhoneFields {
  id?: number | string | null;
  userId?: number | string | null;
  userNo?: string | null;
  nickname?: string | null;
  robot?: boolean;
  presence?: UserPresence | null;
  invitationCounts?: InvitationCounts;
  inviter?: InvitationInviter & { navigable?: boolean };
  supportAdvisor?: SupportAdvisor;
  funds?: SupportListFunds;
  countryCode?: string | null;
  status?: string | null;
  userLevel?: string | null;
  vRank?: string | null;
  twoFactorEnabled?: boolean | null;
  walletUsdt?: number | string | null;
  walletNex?: number | string | null;
  riskScore?: number | string | null;
  riskBand?: string | null;
  deviceCount?: number | string | null;
  activeDeviceCount?: number | string | null;
  registeredAt?: string | null;
  lastLoginAt?: string | null;
  lastLoginIp?: string | null;
}

const C1_LOGIN_IP_ROLES = ["superadmin", "risk", "auditor"];
export const canReadC1LoginIp = (role?: string) => C1_LOGIN_IP_ROLES.includes(role ?? "");
export const canReadC1Funds = (role: string, authorities: readonly string[]) =>
  (canReadC1LoginIp(role) || ["FINANCE", "FINANCE_LEAD", "SUPPORT"].includes(role.toUpperCase()))
  && (authorities.includes("user_c1_read") || authorities.includes("user_c1hub_read"));

export function readLastLoginIp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value) && value.split(".").every(part => Number(part) <= 255)) return value;
  if (!value.includes(":") || !/^[0-9a-f:.]+$/i.test(value)) return null;
  try { new URL(`http://[${value}]`); return value; }
  catch { return null; }
}

export type UserStatus = "ACTIVE" | "FROZEN" | "BANNED" | "RESTRICTED";

export interface UserSession extends JsonRecord {
  userId?: number | string | null;
  refreshTokenId?: string | null;
  deviceName?: string | null;
  clientIpMasked?: string | null;
  status?: string | null;
  issuedAt?: string | null;
  lastActiveAt?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
}

export interface UserCredentialParam extends JsonRecord {
  key?: string | null;
  name?: string | null;
  value?: string | null;
  unit?: string | null;
  min?: number | string | null;
  max?: number | string | null;
  readOnly?: boolean | null;
  note?: string | null;
  configKey?: string | null;
  version?: number | string | null;
}

export interface UserSecurityStats extends JsonRecord {
  activeSessions?: number | string | null;
  twoFactorRatePct?: number | string | null;
  lockedShort?: number | string | null;
  lockedLong?: number | string | null;
  tokenReuseToday?: number | string | null;
}

export interface UserSecurityUserRow extends JsonRecord, CustomerPhoneFields {
  userId?: number | string | null;
  userNo?: string | null;
  nickname?: string | null;
  twoFactorEnabled?: boolean | null;
  loginFailCount?: number | string | null;
  locked?: boolean | null;
  passwordResetRequired?: boolean | null;
  lockKind?: string | null;
  lockLabel?: string | null;
  lockReason?: string | null;
  lockLeft?: string | null;
}

export interface UserSecurityStatus extends JsonRecord {
  userId?: number | string | null;
  twoFactorEnabled?: boolean | null;
  loginFailCount?: number | string | null;
  locked?: boolean | null;
  passwordResetRequired?: boolean | null;
  lockThreshold?: number | string | null;
  lockDurationMinutes?: number | string | null;
}

export interface UserSecurityOverview extends JsonRecord {
  stats?: UserSecurityStats | null;
  credentialParams?: UserCredentialParam[] | null;
  selectedUser?: UserSecurityUserRow | null;
  sessions?: UserPage<UserSession> | null;
  selectedActiveSessionCount?: number | string | null;
  lockedUsers?: UserSecurityUserRow[] | null;
  sources?: string[] | null;
  redlines?: string[] | null;
}

export interface UserRegistrationRiskStats extends JsonRecord {
  otpToday?: number | string | null;
  captchaTriggeredToday?: number | string | null;
  lockedShort?: number | string | null;
  lockedLong?: number | string | null;
  locked?: number | string | null;
  stuffingClusters7d?: number | string | null;
  captchaTemporarilyDisabled?: boolean | null;
  captchaRestoreAt?: string | null;
  captchaRemainingSeconds?: number | string | null;
  otpIncludesRegistration?: boolean | null;
  otpCountsSuccessfulSends?: boolean | null;
  captchaTriggeredProducerFound?: boolean | null;
  countsUseBusinessDay?: boolean | null;
  stuffingClusters7dIsCredentialStuffing?: boolean | null;
  stuffingClusters7dCountsMultiAccountThresholdHits?: boolean | null;
  stuffingClusters7dCountsFirstInsertedOnly?: boolean | null;
  stuffingClusters7dIncludesAllDispositions?: boolean | null;
}

export interface UserRegistrationRiskParam extends JsonRecord {
  group?: string | null;
  key?: string | null;
  name?: string | null;
  sub?: string | null;
  value?: string | null;
  unit?: string | null;
  min?: number | string | null;
  max?: number | string | null;
  secondaryMin?: number | string | null;
  secondaryMax?: number | string | null;
  secondaryUnit?: string | null;
  version?: number | string | null;
  readOnly?: boolean | null;
  note?: string | null;
  configKey?: string | null;
}

export interface UserRegistrationRiskK1Guard extends JsonRecord {
  name?: string | null;
  k1Key?: string | null;
  rejectCode?: string | null;
  suggestedPath?: string | null;
}

export interface UserRegistrationRiskOverview extends JsonRecord {
  stats?: UserRegistrationRiskStats | null;
  params?: UserRegistrationRiskParam[] | null;
  captchaAfterSends?: number | null;
  k1Guards?: UserRegistrationRiskK1Guard[] | null;
  configVersion?: number | string | null;
  k1RejectCode?: string | null;
  k1Path?: string | null;
  sources?: string[] | null;
  redlines?: string[] | null;
  captchaAlwaysScenes?: Array<"REGISTER" | "LOGIN" | "RESET"> | null;
  h5RegisterCaptcha?: boolean | null;
  h5RegisterMissingDeviceCaptcha?: boolean | null;
  authenticationBoundaries?: Record<string, string> | null;
  /** B224：注册必须填写邀请码。字段不存在表示后端还不支持这一项，页面不显示。 */
  inviteCodeRequired?: boolean;
}

export interface UserSecurityQuery {
  userKey?: string;
  userId?: number | string;
  pageNum?: number;
  pageSize?: number;
}

export interface UserSecurityActionEvidence {
  operatorConfirmed: boolean;
  lockKind?: "SHORT" | "LONG" | null;
}

export interface UserAccountListEntry extends JsonRecord, CustomerPhoneFields {
  userId?: number | string | null;
  userNo?: string | null;
  nickname?: string | null;
  kind?: string | null;
  reason?: string | null;
  status?: string | null;
  expiresAt?: string | null;
  createdBy?: string | null;
  createdByIdentity?: AdminIdentity | null;
  createdAt?: string | null;
  releasedBy?: string | null;
  releaseReason?: string | null;
  releasedAt?: string | null;
}

export interface UserImpersonationSession extends JsonRecord {
  sessionNo?: string | null;
  userId?: number | string | null;
  userNo?: string | null;
  nickname?: string | null;
  status?: string | null;
  ttlMinutes?: number | string | null;
  operator?: string | null;
  operatorIdentity?: AdminIdentity | null;
  reason?: string | null;
  expiresAt?: string | null;
  createdAt?: string | null;
  endedAt?: string | null;
  endedBy?: string | null;
  endedByIdentity?: AdminIdentity | null;
  endReason?: string | null;
  leftMinutes?: number | string | null;
}

export interface UserAccountControlFact extends JsonRecord {
  userId?: number | string | null;
  freezeSource?: string | null;
  freezeSourceRef?: string | null;
  freezeReason?: string | null;
  freezeOperator?: string | null;
  freezeOperatorIdentity?: AdminIdentity | null;
  frozenAt?: string | null;
  d2FrozenWithdrawalCount?: number | string | null;
}

export interface UserAccountActionOverview extends JsonRecord {
  accounts?: User360Profile[] | null;
  accountLists?: UserAccountListEntry[] | null;
  sessions?: UserSession[] | null;
  impersonations?: UserImpersonationSession[] | null;
  controlFacts?: UserAccountControlFact[] | null;
  frozenUsers?: number | string | null;
  activeSessions?: number | string | null;
  trustListCount?: number | string | null;
  blockedListCount?: number | string | null;
  activeImpersonations?: number | string | null;
  totalAccounts?: number | string | null;
  totalAccountLists?: number | string | null;
  totalSessions?: number | string | null;
  totalImpersonations?: number | string | null;
  sources?: string[] | null;
  redlines?: string[] | null;
}

export type UserAccountActionStatus = "ACTIVE" | "FROZEN" | "BANNED" | "RESTRICTED" | "DISABLED";
/** Deliberately excludes risk, wallet and login projections. */
export interface UserAccountActionRow extends JsonRecord, CustomerPhoneFields {
  id: number;
  userNo: string;
  nickname: string | null;
  status: UserAccountActionStatus;
  registeredAt: string | null;
  freezeSource: string | null;
  freezeSourceRef: string | null;
  freezeReason: string | null;
  freezeOperator: string | null;
  freezeOperatorIdentity?: AdminIdentity | null;
  frozenAt: string | null;
  d2FrozenWithdrawalCount: number;
}

export interface UserAccountActionContext extends JsonRecord {
  account?: User360Profile | null;
  accountList?: UserAccountListEntry | null;
  sessions?: UserSession[] | null;
  impersonations?: UserImpersonationSession[] | null;
  controlFact?: UserAccountControlFact | null;
  totalSessions?: number | string | null;
  activeSessions?: number | string | null;
  totalImpersonations?: number | string | null;
  sessionsTruncated?: boolean | null;
  impersonationsTruncated?: boolean | null;
}

export interface UserAssetAdjustment extends JsonRecord {
  adjustmentNo?: string | null;
  userId?: number | string | null;
  userNo?: string | null;
  nickname?: string | null;
  asset?: string | null;
  direction?: string | null;
  amount?: number | string | null;
  amountUsd?: number | string | null;
  amountLabel?: string | null;
  reasonCode?: string | null;
  reason?: string | null;
  evidenceRef?: string | null;
  idempotencyKey?: string | null;
  reversalOf?: string | null;
  reversedBy?: string | null;
  maker?: string | null;
  makerIdentity?: AdminIdentity | null;
  checker?: string | null;
  checkerIdentity?: AdminIdentity | null;
  status?: string | null;
  statusLabel?: string | null;
  statusTone?: string | null;
  credit?: boolean | null;
  escalated?: boolean | null;
  ledgerId?: number | string | null;
  balanceAfter?: number | string | null;
  sink?: string | null;
  reviewReason?: string | null;
  reviewedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface UserAssetAdjustmentOverview extends JsonRecord {
  coverage?: JsonRecord | null;
  pending?: number | string | null;
  approved?: number | string | null;
  rejected?: number | string | null;
  suspended?: number | string | null;
  redline?: boolean | null;
  singleCreditReviewCapUsd?: number | string | null;
  maxAdjustmentAmount?: number | string | null;
  nexUsdRate?: number | string | null;
  sources?: string[] | null;
  sunsetCompatibility?: string[] | null;
}

export interface UserAssetAdjustmentDetail extends JsonRecord {
  adjustment?: UserAssetAdjustment | null;
  user?: User360Profile | null;
  coverage?: JsonRecord | null;
  reviewTrail?: string[] | null;
  redlines?: string[] | null;
  sources?: string[] | null;
}

export interface UserAssetAdjustmentQuery {
  status?: string;
  asset?: string;
  userId?: number | string;
  keyword?: string;
  pageNum?: number;
  pageSize?: number;
  historyOnly?: boolean;
}

export type User360Summary = JsonRecord & UserOnlineSessionCount & {
  userId?: number | string | null;
  userNo?: string | null;
  status?: string | null;
  walletUsdt?: number | string | null;
  walletNex?: number | string | null;
  twoFactorEnabled?: boolean | null;
  locked?: boolean | null;
  passwordResetRequired?: boolean | null;
  activeSessionCount?: number | string | null;
  depositedUsd?: number | string | null;
  withdrawnUsd?: number | string | null;
  withdrawRequestedUsd?: number | string | null;
  deviceCount?: number | string | null;
  activeDeviceCount?: number | string | null;
  onlineDeviceCount?: number | string | null;
  dailyUsdt?: number | string | null;
  teamSize?: number | string | null;
  riskScore?: number | string | null;
  riskBand?: string | null;
};

/**
 * 360 页各分区的统一形状。
 *
 * 🔴 **不要给它加回 `extends JsonRecord`**(2026-08-07 事故教训):
 * 索引签名会让**任意字段名**都通过类型检查 —— 实测因此凭空造出 4 个后端根本不返回的
 * 字段名(`checkinStreakDays` 等),全仓只在那一处渲染点出现、无契约无 fixture,
 * 而 tsc 一声不吭。名字对不上的后果是页面永远显示「—」,且**没有任何东西会报错**。
 * 现在字段逐个显式声明:写错名字 = 编译期就红。
 *
 * 新增字段的正确姿势:先确认后端真的返回它(客户端类型 / contract / fixture 三者取证),
 * 再加到这里 —— 而不是在页面里直接点出来。
 */
export type User360AuditRow = JsonRecord & { actorIdentity?: AdminIdentity | null };

export interface User360Section {
  activityAudit?: User360AuditRow[] | null;
  // —— 通用分区骨架 ——
  total?: number | string | null;
  records?: JsonRecord[] | null;
  sourceStatus?: string | null;
  // —— 各分区自带的汇总标量(逐个来自实际渲染点,新增前先取证)——
  activeCount?: number | string | null;
  activeOrderCount?: number | string | null;
  cases?: JsonRecord[] | null;
  completedUsd?: number | string | null;
  confirmedUsd?: number | string | null;
  currentRank?: number | string | null;
  dailyNex?: number | string | null;
  dailyUsdt?: number | string | null;
  deviceDailyNex?: number | string | null;
  deviceDailyUsdt?: number | string | null;
  directCount?: number | string | null;
  // risk 分区携带 K 域评分(k-client.ts:410/422 有显式声明,非本页臆造)
  effectiveScore?: number | string | null;
  bandLabel?: string | null;
  exchangeRows?: JsonRecord[] | null;
  // financial 分区：汇总按币种的取值和每个字段的完整性（OpsUser360Service financialSection）
  byCurrency?: JsonRecord[] | null;
  totalsStatus?: string | null;
  failedPushCount?: number | string | null;
  flags?: JsonRecord[] | null;
  members?: JsonRecord[] | null;
  onlineCount?: number | string | null;
  openCaseCount?: number | string | null;
  casesSourceStatus?: "READY" | "UNAVAILABLE" | "HIDDEN";
  orders?: JsonRecord[] | null;
  pendingPushCount?: number | string | null;
  requestedUsd?: number | string | null;
  stakingLedgerRows?: JsonRecord[] | null;
  teamSize?: number | string | null;
  teamVolumeUsd?: number | string | null;
  totalNex?: number | string | null;
  totalUsdt?: number | string | null;
  unreadCount?: number | string | null;
  userLevel?: number | string | null;
  wallet?: JsonRecord | null;
}

interface User360TeamSection extends User360Section {
  withinRewardRange?: number | null;
  beyondRewardRange?: number | null;
  countStatus?: "AVAILABLE" | "PARTIAL" | "UNKNOWN" | "FAILED";
  countReasons?: InvitationCountReason[];
}

export type User360Session = JsonRecord & UserSessionPresence;

export type User360Detail<Inviter extends InvitationInviterDetail = InvitationInviterDetail> = JsonRecord & UserAcquisitionRead & {
  robot?: boolean;
  latestDeposit?: UserLatestFundActivity | null;
  latestWithdrawal?: UserLatestFundActivity | null;
  latestDepositStatus?: "READY" | "ERROR";
  latestWithdrawalStatus?: "READY" | "ERROR";
  profile?: (User360Profile & { inviter?: Inviter }) | null;
  security?: JsonRecord | null;
  sessions?: User360Session[] | null;
  /** 登录记录这次读到没有（B271）：FAILED 时 sessions 是空数组，不代表没有登录记录。旧后端不下发。 */
  sessionsStatus?: "READY" | "FAILED";
  deposits?: User360Section | null;
  withdrawals?: User360Section | null;
  devices?: User360Section | null;
  orders?: User360Section | null;
  risk?: User360Section | null;
  team?: User360TeamSection | null;
  notifications?: User360Section | null;
  earnings?: User360Section | null;
  referral?: User360TeamSection | null;
  vrank?: User360Section | null;
  financial?: User360Section | null;
  engagement?: User360Section | null;
  commerce?: User360Section | null;
  account?: User360Section | null;
  audit?: User360AuditRow[] | null;
  summary?: User360Summary | null;
  sources?: string[] | null;
  redlines?: string[] | null;
};

let requestSeq = 0;
/** 命令号跨刷新存活:账户状态、全设备登出、两种 impersonate 与两种账户清单动作共用本表,
 *  靠 fingerprint = `${method}|${path}|${body}` 分命名空间 —— path 或 body 必带目标 id。 */
const pendingUserMutations = createPendingMutationStore({
  storageKey: "nexion-admin-users-uncertain-commands-v1",
});

function idempotencyKey(prefix: string) {
  requestSeq = (requestSeq + 1) % 1_000_000;
  return `${prefix}-${Date.now()}-${requestSeq}`;
}

function toNumber(value: number | string | null | undefined, fallback = 0) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export interface UserAssetAdjustmentContext extends JsonRecord {
  account?: User360Profile | null;
  pendingWithdraw?: number | string | null;
  coverage?: JsonRecord | null;
  nexUsdRate?: number | string | null;
  largeThresholdUsd?: number | string | null;
  maxAdjustmentAmount?: number | string | null;
}

export interface CreateUserAssetAdjustmentInput {
  asset: "USDT" | "UVT";
  direction: "CREDIT" | "DEBIT";
  amount: string;
  reasonCode: string;
  reason: string;
  evidenceRef: string;
  operator: string;
  idempotencyKey: string;
}

export interface UserPaymentMethod extends JsonRecord {
  id: number;
  userId: number;
  brand: string;
  last4: string;
  expiryLabel?: string | null;
  provider: string;
  isDefault: boolean;
  status: string;
  trialGuard: boolean;
  trialRefId?: string | null;
  version: number;
  unboundAt?: string | null;
  pspRevokeStatus?: string | null;
  revokeCommandNo?: string | null;
  revokeAttempts?: number | null;
  revokeNextAttemptAt?: string | null;
  revokeDeadlineAt?: string | null;
  revokeLastError?: string | null;
}

export interface UserPaymentMethodPage {
  items: UserPaymentMethod[];
  page: number;
  pageSize: number;
  total: number;
}

function requireNumber(value: number | string | null | undefined, field: string) {
  const parsed = toNumber(value, Number.NaN);
  if (!Number.isFinite(parsed)) {
    throw new Error(`USER360_FIELD_REQUIRED:${field}`);
  }
  return parsed;
}

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function withCustomerPhoneFields<T extends JsonRecord>(row: T): T & CustomerPhoneFields {
  return { ...row, ...parseCustomerPhoneFields(row) };
}

function queryString(query: Record<string, string | number | boolean | null | undefined>) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value === null || value === undefined || value === "") return;
    params.set(key, String(value));
  });
  const raw = params.toString();
  return raw ? `?${raw}` : "";
}

function normalizePage<T>(page: PageResult<T>, fallbackPageNum: number, fallbackPageSize: number): UserPage<T> {
  return normalizeAuthoritativePage<T>(page, fallbackPageNum, fallbackPageSize);
}

export class UsersRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string | undefined,
    message: string,
    public readonly businessStatus?: number,
    public readonly rejectionData?: unknown,
  ) {
    super(message);
    this.name = "UsersRequestError";
  }
}

export const usersErrorStatus = (error: UsersRequestError) => error.status === 200 ? error.businessStatus : error.status;
export const isC1CustomerOutOfScope = (error: unknown) => error instanceof UsersRequestError
  && usersErrorStatus(error) === 404 && error.code === "SUPPORT_CUSTOMER_NOT_FOUND";

function c3ResponseInvalid(): never {
  throw new Error(formatAdminApiError("C3_RESPONSE_INVALID", "C3_RESPONSE_INVALID"));
}

function c3Numeric(value: unknown) {
  return parseStrictFiniteNumber(value) !== null;
}

function withAdjustmentIdentities(row: UserAssetAdjustment): UserAssetAdjustment {
  return { ...row, makerIdentity: parseAdminIdentity(row.makerIdentity), checkerIdentity: parseAdminIdentity(row.checkerIdentity) };
}

function readAdjustmentReceipt(detail: UserAssetAdjustmentDetail, key: string) {
  if (!detail?.adjustment) return detail;
  try { return { ...detail, adjustment: withAdjustmentIdentities(detail.adjustment) }; }
  catch { throw new UsersOutcomeUnknownError(key); }
}

function requireC3Adjustment(value: unknown, expectedStatus?: string): UserAssetAdjustment {
  try {
    return withAdjustmentIdentities(normalizeC3Adjustment(value, expectedStatus));
  } catch {
    return c3ResponseInvalid();
  }
}

function requireC3Overview(value: unknown): UserAssetAdjustmentOverview {
  if (!isJsonRecord(value)
    || !isJsonRecord(value.coverage)
    || !Array.isArray(value.sources)
    || !Array.isArray(value.sunsetCompatibility)) return c3ResponseInvalid();
  for (const field of ["pending", "approved", "rejected", "suspended", "singleCreditReviewCapUsd", "maxAdjustmentAmount", "nexUsdRate"] as const) {
    if (!c3Numeric(value[field])) return c3ResponseInvalid();
  }
  if (typeof value.redline !== "boolean"
    || typeof value.coverage.reliable !== "boolean"
    || !c3Numeric(value.coverage.coverageRatio)
    || !c3Numeric(value.coverage.redlinePct)
    || !c3Numeric(value.coverage.reserveUsd)
    || !c3Numeric(value.coverage.liabilitiesUsd)) return c3ResponseInvalid();
  return value as UserAssetAdjustmentOverview;
}

function requireC3Context(value: unknown): UserAssetAdjustmentContext {
  if (!isJsonRecord(value)
    || !isJsonRecord(value.account)
    || !isJsonRecord(value.coverage)
    || (typeof value.account.userId !== "number" && typeof value.account.userId !== "string")
    || typeof value.coverage.reliable !== "boolean"
    || !c3Numeric(value.coverage.coverageRatio)
    || !c3Numeric(value.coverage.redlinePct)
    || !c3Numeric(value.nexUsdRate)
    || !c3Numeric(value.largeThresholdUsd)
    || !c3Numeric(value.maxAdjustmentAmount)) return c3ResponseInvalid();
  return { ...value, account: withCustomerPhoneFields(value.account) } as UserAssetAdjustmentContext;
}

function requireC3Detail(value: unknown): UserAssetAdjustmentDetail {
  if (!isJsonRecord(value)
    || !isJsonRecord(value.adjustment)
    || !isJsonRecord(value.user)
    || !isJsonRecord(value.coverage)
    || !Array.isArray(value.reviewTrail)
    || !Array.isArray(value.redlines)
    || !Array.isArray(value.sources)) return c3ResponseInvalid();
  return { ...value, adjustment: requireC3Adjustment(value.adjustment) } as UserAssetAdjustmentDetail;
}

export class UsersOutcomeUnknownError extends Error {
  constructor(public readonly commandKey: string) {
    super("结果未知，可能已经生效。不要重复操作，到页面上方查询原操作，或按原操作重试。");
    this.name = "UsersOutcomeUnknownError";
  }
}

export function isUsersRequestNotFound(error: unknown) {
  return error instanceof UsersRequestError && error.status === 404;
}

export async function usersRequest<T>(path: string, init?: RequestInit & { idempotencyPrefix?: string; idempotencyKey?: string; requireReadableOutcome?: boolean; readOnly?: boolean; includeRejectionData?: boolean }) {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const method = (init?.method ?? "GET").toUpperCase();
  const mutationFingerprint = init?.idempotencyPrefix && method !== "GET"
    ? `${method}|${path}|${typeof init.body === "string" ? init.body : ""}`
    : null;
  const pendingKeyBeforeRequest = mutationFingerprint
    ? pendingUserMutations.get(mutationFingerprint)
    : undefined;
  if (init?.idempotencyKey) {
    headers.set("Idempotency-Key", init.idempotencyKey);
  } else if (init?.idempotencyPrefix) {
    const commandKey = pendingKeyBeforeRequest ?? idempotencyKey(init.idempotencyPrefix);
    headers.set("Idempotency-Key", commandKey);
    if (mutationFingerprint) pendingUserMutations.remember(mutationFingerprint, commandKey);
  }

  let response: Response;
  try {
    response = await guardedFetch(`/api/admin/users${path}`, {
      ...init,
      headers,
      signal: init?.signal ?? AbortSignal.timeout(30_000),
      cache: "no-store",
    });
  } catch (error) {
    const commandKey = headers.get("Idempotency-Key");
    if (commandKey && method !== "GET") {
      throw new UsersOutcomeUnknownError(commandKey);
    }
    throw error;
  }
  const result = (await response.text().then(text => {
    const exact = /\/360(?:\/team-stats)?(?:\?|$)/.test(path) ? preserveUserFundAmounts(text) : text;
    return JSON.parse(path.startsWith("/profiles") || path.startsWith("/team-stats/profiles")
      ? exact.replace(/("(?:walletUsdt|walletNex)"\s*:\s*)(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*[,}])/g, '$1"$2"')
      : exact);
  }).catch(() => null)) as ApiResult<T> | null;
  const authFailure = isAdminAuthFailure(response.status, result?.message);
  if (authFailure) resetAdminSession();
  // C6 first-send rejection classification needs a readable business verdict.
  // A bare/malformed 4xx must not discard the saved original request.
  if (init?.requireReadableOutcome && (!result || typeof result.code !== "number" || !Number.isFinite(result.code))) {
    throw new UsersOutcomeUnknownError(headers.get("Idempotency-Key")!);
  }

  if (!response.ok || !result || result.code !== 0) {
    const commandKey = headers.get("Idempotency-Key");
    // 话术与命令号去留同口径:5xx 保住了号,提示也必须说「结果未知」而不是「失败」,
    // 否则运营会换个入口重做一遍(第三轮验收 P1-6)。
    if (commandKey && (isIdempotencyOutcomeOpen(result?.message)
      || response.headers.get("X-Nexion-Upstream-Outcome")?.toLowerCase() === "unknown"
      || outcomeStaysUnknown(response.status, result?.code))) {
      throw new UsersOutcomeUnknownError(commandKey);
    }
    // A retry can be denied by the proxy before reaching the original command.
    // Keep its key through login/permission recovery; a cached business refusal settles it.
    const retryBlockedByAccess = pendingKeyBeforeRequest && (
      authFailure || response.status === 403 || result?.code === 401 || result?.code === 403
    );
    if (mutationFingerprint && !retryBlockedByAccess) pendingUserMutations.forget(mutationFingerprint);
    // classification-ok:这里的 5xx 判定只挑**错误文案**(不把后端原始消息透给运营),
    // 不参与「命令号要不要丢」的归类 —— 归类在上面一条,走共享谓词。
    const invalidReadResponse = method === "GET" && response.status === 502 && result?.message === "USERS_RESPONSE_INVALID";
    const serverMessage = response.status >= 500 && !invalidReadResponse ? "INTERNAL_SERVER_ERROR" : result?.message;
    throw Object.assign(new UsersRequestError(
      response.status,
      (path.startsWith("/team-stats/profiles") || path.includes("/team-members?")) && typeof result?.message === "string"
        && /^[A-Z][A-Z0-9_]+$/.test(result.message) ? result.message : serverMessage,
      formatAdminApiError(serverMessage, `USERS_REQUEST_FAILED_${response.status}`, method === "GET" || init?.readOnly ? "read" : "write"),
      result?.code,
      init?.includeRejectionData ? result?.data : undefined,
    ), { reasonCode: serverMessage });
  }

  if (mutationFingerprint) pendingUserMutations.forget(mutationFingerprint);
  return result.data as T;
}

function normalizeUser360Detail<Inviter extends InvitationInviterDetail>(
  detail: User360Detail<Inviter>, parseInviter: (row: JsonRecord) => Inviter,
): User360Detail<Inviter> {
  const isRobot = detail.robot === true || detail.profile?.robot === true;
  const profile = detail.profile;
  if (profile) {
    detail.profile = { ...profile, robot: isRobot };
  }
  if (profile?.inviter !== undefined) {
    detail.profile = { ...detail.profile, inviter: parseInviter(supportObject(profile.inviter, "profile.inviter")) };
  }
  if (profile?.supportAdvisor !== undefined) {
    detail.profile = { ...detail.profile, supportAdvisor: parseSupportAdvisor(supportObject(profile.supportAdvisor, "profile.supportAdvisor")) };
  }
  if (detail.audit != null) {
    detail.audit = detail.audit.map(row => ({ ...row, actorIdentity: parseAdminIdentity(row.actorIdentity) }));
  }
  if (detail.engagement?.activityAudit != null) {
    detail.engagement.activityAudit = detail.engagement.activityAudit.map(row => {
      if (row.actorAlias === undefined) return row;
      if (typeof row.actorUsername !== "string" || typeof row.actorDisplayName !== "string") throw new Error("ADMIN_IDENTITY_INVALID");
      return { ...row, actorIdentity: adminIdentityFromParts(row.actorDisplayName, row.actorUsername, row.actorAlias) };
    });
  }
  if (profile && Object.hasOwn(profile, "lastLoginIp")) {
    detail.profile = { ...detail.profile, lastLoginIp: readLastLoginIp(profile.lastLoginIp) };
  }
  // Count coverage belongs to the counts. The outer status governs access to the whole section.
  for (const key of ["team", "referral"] as const) {
    const section = detail[key];
    if (section?.countReasons !== undefined) {
      detail[key] = { ...section, countReasons: section.countReasons.map(parseInvitationCountReason) };
    }
  }
  if (detail.sessions != null) {
    if (!Array.isArray(detail.sessions)) throw new Error("C1_PRESENCE_RESPONSE_INVALID");
    detail.sessions = detail.sessions.map(parseUser360Session);
  }
  if (detail.summary) Object.assign(detail.summary, parseUserOnlineSessionCount(detail.summary));
  return Object.assign(detail, { robot: isRobot, ...parseUserLatestFunds(detail) }, parseUserAcquisition(detail));
}

export async function fetchUser360(userKey: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(30_000);
  const detail = await usersRequest<User360Detail>(`/profiles/${encodeURIComponent(userKey)}/360`, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (detail.profile) detail.profile = withCustomerPhoneFields(detail.profile);
  return normalizeUser360Detail(detail, parseInvitationInviterDetail);
}

export async function fetchC1FundSummary(userKey: string, signal?: AbortSignal) {
  return parseFundSummary(await usersRequest<unknown>(`/profiles/${encodeURIComponent(userKey)}/fund-summary`, { signal }), true);
}

export async function fetchC1FundFlows(userKey: string, filters: FundFlowsAsk, signal?: AbortSignal) {
  const { search, parse } = fundFlowsRequest(filters, true);
  return parse(await usersRequest<unknown>(`/profiles/${encodeURIComponent(userKey)}/flows${search}`, { signal }));
}

export const isUsersRouteAbsent = (error: unknown) => error instanceof UsersRequestError
  && usersErrorStatus(error) === 404 && error.code === "RESOURCE_NOT_FOUND";

export type UserPresenceSummaryRead =
  | { kind: "ready"; summary: UserPresenceSummary }
  | { kind: "unsupported" };

export async function fetchUserPresenceSummary(signal?: AbortSignal): Promise<UserPresenceSummaryRead> {
  try {
    const value = await usersRequest<unknown>("/presence-summary", { signal });
    return { kind: "ready", summary: parseUserPresenceSummary(value) };
  } catch (error) {
    if (isUsersRouteAbsent(error)) return { kind: "unsupported" };
    throw error;
  }
}

export interface UserLoginDeviceQuery {
  pageNum?: number;
  pageSize?: number;
}

export type UserLoginDevicesRead =
  | { kind: "ready"; page: UserPage<UserLoginDevice> }
  | { kind: "forbidden" }
  | { kind: "unsupported" };

export async function fetchUserLoginDevices(
  userKey: string, { pageNum = 1, pageSize = 10 }: UserLoginDeviceQuery = {}, signal?: AbortSignal,
): Promise<UserLoginDevicesRead> {
  if (!Number.isSafeInteger(pageNum) || pageNum < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 50) {
    throw new Error("C1_LOGIN_DEVICES_PAGE_INVALID");
  }
  try {
    const path = `/profiles/${encodeURIComponent(userKey)}/login-devices${queryString({ pageNum, pageSize })}`;
    const value = await usersRequest<PageResult<unknown>>(path, { signal });
    const page = normalizePage(value, pageNum, pageSize);
    return { kind: "ready", page: { ...page, records: page.records.map(parseUserLoginDevice) } };
  } catch (error) {
    if (error instanceof UsersRequestError && usersErrorStatus(error) === 403) return { kind: "forbidden" };
    if (isUsersRouteAbsent(error)) return { kind: "unsupported" };
    throw error;
  }
}

function normalizeSupportProfile(value: unknown, id: string) {
  const detail = { ...supportObject(value, "full-profile") } as User360Detail<SupportInvitationInviterDetail>;
  const profile = supportObject(detail.profile, "full-profile.profile");
  if (parseSupportId(profile.id ?? profile.userId, "full-profile.customerId") !== id) throw new Error("SUPPORT_PROFILE_CUSTOMER_MISMATCH");
  for (const [key, section] of Object.entries(detail)) {
    if (section && typeof section === "object" && !Array.isArray(section)) {
      const status = String((section as JsonRecord).sourceStatus ?? "READY").toUpperCase();
      if (status === "HIDDEN" || status === "FORBIDDEN") detail[key] = null;
      else if (status !== "READY") detail[key] = { sourceStatus: status === "ERROR" ? "ERROR" : "UNKNOWN" };
    }
  }
  if (detail.profile) detail.profile = withCustomerPhoneFields(detail.profile);
  return normalizeUser360Detail(detail, parseSupportInvitationInviterDetail);
}

export async function fetchSupportCustomerFullProfile(customerId: string, signal?: AbortSignal): Promise<User360Detail<SupportInvitationInviterDetail>> {
  const id = parseSupportId(customerId, "customerId");
  return supportRequest(`/support-workbench/customers/${encodeURIComponent(id)}/full-profile`,
    value => normalizeSupportProfile(value, id), { signal, transformResponseText: preserveUserFundAmounts });
}

function readTeamProfile(key: string, support: boolean, query: string, signal: AbortSignal) {
  return support
    ? supportRequest(`/support-workbench/customers/${key}/full-profile/team-stats${query}`,
      value => value, { signal, transformResponseText: preserveUserFundAmounts })
    : usersRequest<unknown>(`/profiles/${encodeURIComponent(key)}/360/team-stats${query}`, { signal });
}

export interface C1LedgerSummary {
  userKey: string;
  userNo: string;
  throughId: string;
  earningsTotal: number;
  exchangeTotal: number;
  stakingTotal: number;
}

/** 旧版仍读整档。只有明确的摘要才可查分页；缺失的统计不能当成零。 */
export function readC1LedgerSummary(userKey: string, userNo: string, ledger: unknown, earnings?: User360Section | null): C1LedgerSummary | undefined {
  if (!isJsonRecord(ledger) || ledger.view !== "SUMMARY") return;
  const { throughId, total, exchangeTotal, stakingTotal } = ledger;
  // 仅有资金权限时没有收益区块，不能请求收益明细。
  const earningsTotal = earnings ? earnings.total : 0;
  const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  if (typeof throughId !== "string" || !/^(0|[1-9]\d*)$/.test(throughId)
      || !count(total) || (total > 0 && throughId === "0")
      || !count(exchangeTotal) || !count(stakingTotal) || !count(earningsTotal)
      || Math.max(exchangeTotal, stakingTotal, earningsTotal) > total) return;
  return { userKey, userNo, throughId, earningsTotal, exchangeTotal, stakingTotal };
}

/** 收益只读所选页。兑换沿用整表和抽屉，按同一上界分批读完才交给页面。 */
export async function fetchC1LedgerRows(summary: C1LedgerSummary, view: "EARNINGS" | "EXCHANGE",
  pageNum: number, pageSize: number, signal: AbortSignal): Promise<JsonRecord[]> {
  const { userKey, userNo, throughId } = summary;
  const total = view === "EARNINGS" ? summary.earningsTotal : summary.exchangeTotal;
  const lastPage = view === "EARNINGS" ? pageNum : Math.ceil(total / pageSize);
  const rows: JsonRecord[] = [];
  for (let page = pageNum; page <= lastPage; page++) {
    const query = queryString({ ledgerView: view, throughId, pageNum: page, pageSize });
    const raw = await readTeamProfile(userKey, false, query, AbortSignal.any([signal, AbortSignal.timeout(30_000)]));
    const expected = Math.min(pageSize, total - (page - 1) * pageSize);
    if (!isJsonRecord(raw) || raw.view !== view || raw.userNo !== userNo || raw.throughId !== throughId
        || raw.pageNum !== page || raw.pageSize !== pageSize || !Array.isArray(raw.records) || raw.records.length !== expected
        || !raw.records.every(row => isJsonRecord(row) && (row.userNo === undefined || row.userNo === userNo))) {
      throw new Error("USER360_RESPONSE_INVALID:ledger");
    }
    rows.push(...raw.records);
  }
  return rows;
}

/** 团队分析只取同范围二期身份。旧整档的范围判断不同，缺路由也不能回落。 */
export async function fetchTeamIdentity(targetId: string, support: boolean, signal?: AbortSignal, expectedTeamVersion?: string) {
  const key = support ? parseSupportId(targetId, "customerId") : targetId;
  if (!support && !/^U\d+$/.test(key)) invalidTeamResponse();
  const timeout = AbortSignal.timeout(30_000);
  const query = queryString({ expectedTeamVersion, ledgerView: support ? undefined : "SUMMARY" });
  const raw = await readTeamProfile(key, support, query, signal ? AbortSignal.any([signal, timeout]) : timeout);
  if (!isJsonRecord(raw) || !isJsonRecord(raw.profile)) invalidTeamResponse();
  const { id, userId, userNo, nickname, userLevel, vRank, status, registeredAt, sourceStatus } = raw.profile;
  if ((sourceStatus !== undefined && sourceStatus !== "READY") || typeof userNo !== "string" || !/^U\d+$/.test(userNo)
    || (support ? parseSupportId(id ?? userId, "customerId") !== key : userNo !== key)) invalidTeamResponse();
  if (raw.robot === true || raw.profile.robot === true) return { robot: true } as const;
  if ((nickname !== null && typeof nickname !== "string") || typeof status !== "string" || !status.trim()
    || (userLevel !== null && typeof userLevel !== "string") || (vRank !== null && typeof vRank !== "string")
    || (registeredAt !== null && !isUserTimestamp(registeredAt))) invalidTeamResponse();
  return { robot: false, userNo, nickname, userLevel, vRank, status, registeredAt } as const;
}

/** C1 先取流水摘要，客服仍取整档。仅明确的 HTTP 缺路由才重读一期整档。 */
export async function fetchTeamProfile(userKey: string, support: boolean, expectedTeamVersion?: string, signal?: AbortSignal,
  growthCapability?: CapabilityStatus): Promise<TeamProfile> {
  const timeout = AbortSignal.timeout(30_000);
  const init = { signal: signal ? AbortSignal.any([signal, timeout]) : timeout };
  const query = queryString({ expectedTeamVersion, ...teamGrowthParams(growthCapability), ledgerView: support ? undefined : "SUMMARY" });
  const key = support ? parseSupportId(userKey, "customerId") : userKey;
  let raw: unknown;
  try {
    raw = await readTeamProfile(key, support, query, init.signal);
  } catch (error) {
    const absent = error instanceof SupportClientError ? error.status === 404 && error.backendMessage === "RESOURCE_NOT_FOUND"
      : error instanceof UsersRequestError && error.status === 404 && error.code === "RESOURCE_NOT_FOUND";
    if (!absent || growthCapability === "supported") throw error;
    const legacy = support ? await fetchSupportCustomerFullProfile(key, init.signal) : await fetchUser360(key, init.signal);
    return withDetailTeam(legacy, { mode: support && legacy.acquisition?.h5DownloadClicks?.notCounted === "SANDBOX" ? "OUT_OF_SCOPE" : "LEGACY" });
  }
  if (!isJsonRecord(raw) || !isJsonRecord(raw.profile)) throw new Error("USER360_RESPONSE_INVALID:profile");
  const profile = raw.profile;
  if (!support && (!/^U?\d+$/i.test(key) || typeof profile.userNo !== "string" || !/^U\d+$/.test(profile.userNo)
      || (key.replace(/^u?0*/i, "") !== profile.userNo.replace(/^U0*/, "") && String(profile.id) !== key))) {
    throw new Error("USER360_RESPONSE_INVALID:profile");
  }
  // 在旧客户端归一 sourceStatus 和 countReasons 之前识别待统计、无首版及关系异常。
  const projection = parseDetailTeam(raw, support, expectedTeamVersion, growthCapability);
  const detail = withDetailTeam(raw, projection);
  if (support) return { ...normalizeSupportProfile(detail, key), detailTeam: projection };
  detail.profile = withCustomerPhoneFields(profile);
  return { ...normalizeUser360Detail(detail, parseInvitationInviterDetail), detailTeam: projection };
}

export type NotificationTimeEvidence = {
  notificationId: number;
  status: "MATCHED" | "NO_EVIDENCE" | "CONFLICT" | "UNSUPPORTED";
  reason: string;
  storedCreatedAt: string;
  deliveryFactTime: string | null;
  timeZone: string;
  facts: { eventId: string; eventName: string; timestampMillis: number }[];
};

function normalizeNotificationTimeEvidence(value: unknown, notificationId: number): NotificationTimeEvidence {
  const invalid = () => { throw new Error("通知证据读取异常，请重试"); };
  const validDate = (date: unknown): date is string => {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(date)) return false;
    const parsed = new Date(date.replace(" ", "T") + "Z");
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 19).replace("T", " ") === date;
  };
  if (!isJsonRecord(value) || value.notificationId !== notificationId
    || typeof value.status !== "string" || !["MATCHED", "NO_EVIDENCE", "CONFLICT", "UNSUPPORTED"].includes(value.status)
    || typeof value.reason !== "string" || !value.reason.trim() || value.reason.length > 256
    || value.timeZone !== "Asia/Shanghai" || !validDate(value.storedCreatedAt) || !Array.isArray(value.facts)) return invalid();
  const matched = value.status === "MATCHED";
  if (matched ? value.facts.length !== 3 || !validDate(value.deliveryFactTime)
    : value.facts.length !== 0 || value.deliveryFactTime !== null) return invalid();
  const facts = value.facts.map((fact: unknown) => {
    if (!isJsonRecord(fact) || typeof fact.eventId !== "string" || !/^[a-f0-9]{32}$/.test(fact.eventId)
      || typeof fact.eventName !== "string" || !["auth.register_completed", "nova.push_sent", "notification.delivered"].includes(fact.eventName)
      || typeof fact.timestampMillis !== "number" || !Number.isSafeInteger(fact.timestampMillis)
      || fact.timestampMillis < 946684800000 || fact.timestampMillis > 253402300799999) return invalid();
    return { eventId: fact.eventId, eventName: String(fact.eventName), timestampMillis: fact.timestampMillis };
  });
  if (new Set(facts.map(fact => fact.eventId)).size !== facts.length
    || new Set(facts.map(fact => fact.eventName)).size !== facts.length) return invalid();
  return { notificationId, status: value.status as NotificationTimeEvidence["status"], reason: value.reason,
    storedCreatedAt: value.storedCreatedAt, deliveryFactTime: value.deliveryFactTime as string | null, timeZone: "Asia/Shanghai", facts };
}

export function fetchNotificationTimeEvidence(userKey: string, notificationId: number, signal?: AbortSignal) {
  if (!Number.isSafeInteger(notificationId) || notificationId <= 0) throw new Error("通知编号无效");
  return usersRequest<unknown>(`/profiles/${encodeURIComponent(userKey)}/notifications/${notificationId}/time-evidence`, { signal })
    .then(value => normalizeNotificationTimeEvidence(value, notificationId));
}

export async function correctNotificationTime(userKey: string, preview: NotificationTimeEvidence, reason: string, commandKey: string) {
  if (!userKey.trim() || !Number.isSafeInteger(preview.notificationId) || preview.notificationId <= 0) throw new Error("通知时间校正信息无效，请刷新证据");
  const checked = normalizeNotificationTimeEvidence(preview, preview.notificationId);
  // classification-ok: 500 is the correction reason's character limit, not an HTTP outcome threshold.
  if (checked.status !== "MATCHED" || !reason.trim() || reason.trim().length > 500 || !commandKey.trim()
    || checked.storedCreatedAt === checked.deliveryFactTime) throw new Error("通知时间校正信息无效，请刷新证据");
  const result = await usersRequest<unknown>(`/profiles/${encodeURIComponent(userKey)}/notifications/${checked.notificationId}/time-correction`, {
    method: "POST", idempotencyKey: commandKey,
    body: JSON.stringify({ expectedCreatedAt: checked.storedCreatedAt, facts: checked.facts, reason: reason.trim() }),
  });
  if (!isJsonRecord(result) || result.notificationId !== checked.notificationId || result.status !== "CORRECTED"
    || result.previousCreatedAt !== checked.storedCreatedAt || result.correctedCreatedAt !== checked.deliveryFactTime
    || result.timeZone !== "Asia/Shanghai") throw new UsersOutcomeUnknownError(commandKey);
  return { notificationId: checked.notificationId, correctedCreatedAt: result.correctedCreatedAt as string };
}

export async function fetchC1Overview() {
  const value = await usersRequest<unknown>("/overview");
  if (!isJsonRecord(value)) throw new Error("USER360_RESPONSE_INVALID:c1Overview");
  return {
    totalUsers: requireNumber(value.totalUsers as number | string | null | undefined, "c1Overview.totalUsers"),
    frozen: requireNumber(value.frozenUsers as number | string | null | undefined, "c1Overview.frozenUsers"),
    riskAuthorityAvailable: value.riskAuthorityAvailable === true,
    highRisk: value.highRiskUsers == null
      ? null
      : requireNumber(value.highRiskUsers as number | string, "c1Overview.highRiskUsers"),
    highRiskThreshold: value.highRiskThreshold == null
      ? null
      : requireNumber(value.highRiskThreshold as number | string, "c1Overview.highRiskThreshold"),
  };
}

export async function fetchUserPaymentMethods(userId: number | string, includeUnbound = false, page = 1, pageSize = 20) {
  const value = await usersRequest<unknown>(`/profiles/${encodeURIComponent(String(userId))}/payment-methods${queryString({ includeUnbound, page, pageSize })}`);
  if (!isJsonRecord(value) || !Array.isArray(value.items)) {
    throw new Error("USER360_RESPONSE_INVALID:paymentMethods.items");
  }
  return {
    items: value.items as UserPaymentMethod[],
    page: requireNumber(value.page as number | string | null | undefined, "paymentMethods.page"),
    pageSize: requireNumber(value.pageSize as number | string | null | undefined, "paymentMethods.pageSize"),
    total: requireNumber(value.total as number | string | null | undefined, "paymentMethods.total"),
  };
}

export async function unbindUserPaymentMethod(
  userId: number | string,
  methodId: number,
  expectedVersion: number,
  reason: string,
  operator = currentAdminOperator(),
  commandKey = idempotencyKey("c1-payment-method-unbind"),
) {
  return usersRequest<JsonRecord>(`/profiles/${encodeURIComponent(String(userId))}/payment-methods/${methodId}/unbind`, {
    method: "POST",
    body: JSON.stringify({ expectedVersion, reason, operator }),
    idempotencyKey: commandKey,
  });
}

export async function notifyUserPaymentMethodRebind(
  userId: number | string,
  methodId: number,
  expectedVersion: number,
  reason: string,
  operator = currentAdminOperator(),
  commandKey = idempotencyKey("c1-payment-method-rebind-notice"),
) {
  return usersRequest<JsonRecord>(`/profiles/${encodeURIComponent(String(userId))}/payment-methods/${methodId}/rebind-notification`, {
    method: "POST",
    body: JSON.stringify({ expectedVersion, reason, operator }),
    idempotencyKey: commandKey,
  });
}

export async function resetUserNickname(
  userId: number | string,
  expectedNickname: string,
  reason: string,
  operator = currentAdminOperator(),
  commandKey = idempotencyKey("c1-nickname-reset"),
) {
  return usersRequest<{ userId: number; nickname: string; status: string }>(`/profiles/${encodeURIComponent(String(userId))}/nickname/reset`, {
    method: "POST",
    body: JSON.stringify({ reason, expectedValue: expectedNickname, operator }),
    idempotencyKey: commandKey,
  });
}

function c2ResponseInvalid(): never {
  throw new Error(formatAdminApiError("C2_RESPONSE_INVALID", "C2_RESPONSE_INVALID"));
}

function normalizeC2ReadonlySessionTimes(session: JsonRecord) {
  for (const key of ["createdAt", "expiresAt", "endedAt"]) {
    const value = session[key];
    if (typeof value === "string") session[key] = new Date(parseBusinessTime(value)).toISOString();
  }
  return session;
}

function withImpersonationIdentities(row: UserImpersonationSession): UserImpersonationSession {
  return { ...row, operatorIdentity: parseAdminIdentity(row.operatorIdentity), endedByIdentity: parseAdminIdentity(row.endedByIdentity) };
}

function withAccountListCreator(row: UserAccountListEntry): UserAccountListEntry {
  return { ...withCustomerPhoneFields(row), createdByIdentity: parseAdminIdentity(row.createdByIdentity) };
}

function withFreezeOperator<T extends UserAccountControlFact>(row: T) {
  return { ...row, freezeOperatorIdentity: parseAdminIdentity(row.freezeOperatorIdentity) };
}

function requireC2Overview(value: unknown): UserAccountActionOverview {
  if (!isJsonRecord(value)
    || !Array.isArray(value.accounts)
    || !Array.isArray(value.accountLists)
    || !Array.isArray(value.sessions)
    || !Array.isArray(value.impersonations)
    || !Array.isArray(value.controlFacts)
    || !Array.isArray(value.sources)
    || !Array.isArray(value.redlines)) return c2ResponseInvalid();

  for (const key of [
    "frozenUsers",
    "activeSessions",
    "trustListCount",
    "blockedListCount",
    "activeImpersonations",
    "totalAccounts",
    "totalAccountLists",
    "totalSessions",
    "totalImpersonations",
  ]) {
    if (!c3Numeric(value[key])) return c2ResponseInvalid();
  }
  if (value.sources.some((source) => typeof source !== "string" || !source.trim())
    || value.redlines.some((redline) => typeof redline !== "string" || !redline.trim())
    || value.accounts.some((account) => !isJsonRecord(account)
      || (typeof account.id !== "number" && typeof account.id !== "string")
      || typeof account.userNo !== "string"
      || typeof account.status !== "string")
    || value.accountLists.some((entry) => !isJsonRecord(entry)
      || (typeof entry.userId !== "number" && typeof entry.userId !== "string")
      || typeof entry.kind !== "string"
      || typeof entry.status !== "string")
    || value.sessions.some((session) => !isJsonRecord(session)
      || (typeof session.userId !== "number" && typeof session.userId !== "string")
      || typeof session.refreshTokenId !== "string"
      || typeof session.status !== "string")
    || value.impersonations.some((session) => !isJsonRecord(session)
      || typeof session.sessionNo !== "string"
      || typeof session.status !== "string")
    || value.controlFacts.some((fact) => !isJsonRecord(fact)
      || (typeof fact.userId !== "number" && typeof fact.userId !== "string"))) {
    return c2ResponseInvalid();
  }
  value.impersonations.forEach(normalizeC2ReadonlySessionTimes);
  return { ...value, accounts: value.accounts.map(withCustomerPhoneFields), accountLists: value.accountLists.map(withAccountListCreator),
    impersonations: value.impersonations.map(withImpersonationIdentities), controlFacts: value.controlFacts.map(withFreezeOperator) } as UserAccountActionOverview;
}

export async function fetchUserAccountActionOverview() {
  return requireC2Overview(await usersRequest<unknown>("/account-actions/overview"));
}

export async function fetchUserAccountActionPage(status: UserAccountActionStatus = "FROZEN", pageNum = 1, pageSize = 20, customer?: string): Promise<UserPage<UserAccountActionRow>> {
  const raw = await usersRequest<PageResult<unknown>>(`/account-actions/accounts${queryString({ status, pageNum, pageSize, customer })}`);
  const page = normalizeAuthoritativePage(raw, pageNum, pageSize);
  const records = page.records.map(value => {
    if (!isJsonRecord(value) || !Number.isSafeInteger(value.id) || Number(value.id) < 1
      || typeof value.userNo !== "string" || !value.userNo.trim() || value.status !== status
      || !Number.isSafeInteger(value.d2FrozenWithdrawalCount) || Number(value.d2FrozenWithdrawalCount) < 0) return c2ResponseInvalid();
    for (const key of ["nickname", "registeredAt", "freezeSource", "freezeSourceRef", "freezeReason", "freezeOperator", "frozenAt"]) {
      if (value[key] !== null && typeof value[key] !== "string") return c2ResponseInvalid();
    }
    return withFreezeOperator(withCustomerPhoneFields(value as UserAccountActionRow));
  });
  return { ...page, records };
}

export async function fetchUserAccountActionAccount(userKey: string) {
  return withCustomerPhoneFields(await usersRequest<User360Profile>(`/account-actions/accounts/${encodeURIComponent(userKey)}`));
}

export async function fetchUserAccountActionContext(userKey: string) {
  const context = await usersRequest<UserAccountActionContext>(`/account-actions/accounts/${encodeURIComponent(userKey)}/context`);
  if (context?.account) context.account = withCustomerPhoneFields(context.account);
  if (context?.accountList) context.accountList = withAccountListCreator(context.accountList);
  if (context?.controlFact) context.controlFact = withFreezeOperator(context.controlFact);
  if (context?.impersonations) context.impersonations = context.impersonations.map(withImpersonationIdentities);
  return context;
}

export async function fetchUserProfilesPage(query: UserProfilePresenceQuery = {}): Promise<UserProfilesPage> {
  return readProfiles(query, false);
}

/** C1 主表独用。导出计数、C5 与 F1 保留原入口。 */
export async function fetchC1TeamProfilesPage(query: C1TeamProfilesQuery = {}, previous?: TeamContext): Promise<C1TeamProfilesPage> {
  const { teamSort = "DEFAULT", teamDirection = "ASC", teamWindow, expectedTeamVersion, growthCapability, ...base } = query;
  checkTeamSort(teamSort, teamDirection);
  const request = { ...base, teamSort, teamDirection, expectedTeamVersion: expectedTeamVersion ?? teamVersionQuery(previous).expectedTeamVersion,
    ...teamGrowthParams(growthCapability, teamSort, teamWindow) };
  try {
    // 直接恢复深页时先取首页的版本，首屏结果不拼进目标页。
    if ((base.pageNum ?? 1) > 1 && !request.expectedTeamVersion && previous?.mode !== "NO_STATS" && previous?.mode !== "NO_ACCESS") {
      const first = await readProfiles({ ...request, pageNum: 1 }, true, growthCapability);
      Object.assign(request, teamVersionQuery(first.team));
    }
    return await readProfiles(request, true, growthCapability);
  } catch (error) {
    if (growthCapability !== "supported" && error instanceof UsersRequestError && error.status === 404 && isUsersRouteAbsent(error)) {
      return readProfiles(base, false);
    }
    throw error;
  }
}

async function readProfiles(query: C1TeamProfilesQuery, withTeam: boolean, growthCapability?: CapabilityStatus): Promise<C1TeamProfilesPage> {
  const path = withTeam ? "/team-stats/profiles" : "/profiles";
  const pageNum = query.pageNum ?? 1;
  const pageSize = query.pageSize ?? 50;
  const { usdtMin, usdtMax, nexMin, nexMax, includeRobots, ...rest } = query;
  const page = await usersRequest<PageResult<User360Profile> & JsonRecord>(`${path}${queryString({
    ...rest,
    ...(includeRobots !== undefined ? { includeRobots } : {}),
    walletUsdtMin: usdtMin,
    walletUsdtMax: usdtMax,
    walletNexMin: nexMin,
    walletNexMax: nexMax,
    pageNum,
    pageSize,
  })}`);
  const normalized = normalizePage(page, pageNum, pageSize);
  let exportOptions: UserProfileExportOptions | undefined;
  if (page.exportOptions != null) {
    const options = page.exportOptions;
    if (!isJsonRecord(options) || typeof options.advisorColumns !== "boolean" || typeof options.maskingSelectable !== "boolean"
      || (options.advisorAliasColumn !== undefined && typeof options.advisorAliasColumn !== "boolean")
      || (options.advisorAliasColumn && !options.advisorColumns)) {
      throw new Error("AUTHORITATIVE_PAGE_INVALID:exportOptions");
    }
    exportOptions = { advisorColumns: options.advisorColumns, advisorAliasColumn: options.advisorAliasColumn === true, maskingSelectable: options.maskingSelectable };
  }
  const team: TeamContext = withTeam ? parseTeamContext(page, query.expectedTeamVersion, growthCapability) : { mode: "LEGACY" };
  const records = normalized.records.map(profile => {
    const inviter = profile?.inviter === undefined ? undefined : supportObject(profile.inviter, "profile.inviter");
    const { presence, invitationCounts, teamStatus, teamStats, ...fields } = profile;
    const robot = profile.robot === true;
    return {
      ...withCustomerPhoneFields(fields),
      ...parseListTeamRow({ teamStatus, teamStats, robot }, team),
      robot,
      ...(robot ? {} : { presence: parseUserPresence(presence) }),
      ...(invitationCounts === undefined ? {} : { invitationCounts: parseInvitationCounts(invitationCounts) }),
      ...(inviter === undefined ? {} : { inviter: Object.hasOwn(inviter, "navigable")
        ? parseInvitationInviterDetail(inviter) : parseInvitationInviter(inviter) }),
      ...(profile?.supportAdvisor === undefined ? {} : { supportAdvisor: parseSupportAdvisor(supportObject(profile.supportAdvisor, "profile.supportAdvisor")) }),
      ...(profile && Object.hasOwn(profile, "funds") ? { funds: parseSupportListFunds(profile.funds, true) } : {}),
      ...(profile && Object.hasOwn(profile, "lastLoginIp") ? { lastLoginIp: readLastLoginIp(profile.lastLoginIp) } : {}),
    };
  });
  return { ...normalized, records, exportOptions, team };
}

function filenameFromDisposition(disposition: string | null, fallback: string) {
  if (!disposition) return fallback;
  const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  }
  return disposition.match(/filename="?([^";]+)"?/i)?.[1] ?? fallback;
}

export async function exportUserProfilesCsv(
  query: UserProfilePresenceQuery = {},
  exportKey: string,
  reason: string,
  masked: boolean,
  operator = currentAdminOperator(),
) {
  const { usdtMin, usdtMax, nexMin, nexMax, includeRobots: _includeRobots, ...rest } = query;
  void _includeRobots;
  const response = await guardedFetch("/api/admin/users/profiles/export", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": exportKey,
    },
    body: JSON.stringify({
      ...rest,
      walletUsdtMin: usdtMin,
      walletUsdtMax: usdtMax,
      walletNexMin: nexMin,
      walletNexMax: nexMax,
      reason: reason.trim(),
      masked,
      operator,
    }),
    cache: "no-store",
  });

  const contentType = response.headers.get("Content-Type") || "";
  if (!response.ok || contentType.includes("application/json")) {
    const result = (await response.json().catch(() => null)) as ApiResult<unknown> | null;
    if (isAdminAuthFailure(response.status, result?.message)) {
      resetAdminSession();
    }
    // 带上 HTTP 状态和接口码，页面才分得清明确拒绝和结果未知（OP-91）。HTTP 2xx 却回了 JSON 错误时，状态取接口的 code。
    throw new UsersRequestError(
      response.ok ? Number(result?.code) || 0 : response.status,
      result?.message ?? undefined,
      formatAdminApiError(result?.message, `USERS_EXPORT_FAILED_${response.status}`),
    );
  }

  const maskingHeader = response.headers.get("X-Export-Masking");
  const masking: UserProfileExportMasking | undefined = maskingHeader === "MASKED" || maskingHeader === "NONE" ? maskingHeader : undefined;
  const rowCount = parseUserExportRowCount(response.headers.get("X-Export-Row-Count"));
  return {
    blob: await response.blob(),
    fileName: filenameFromDisposition(
      response.headers.get("Content-Disposition"),
      `c1-masked-users-${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}.csv`,
    ),
    masking,
    rowCount,
  };
}

export async function fetchUserAssetAdjustmentOverview() {
  return requireC3Overview(await usersRequest<unknown>("/asset-adjustments/overview"));
}

export async function fetchUserAssetAdjustments(query: UserAssetAdjustmentQuery = {}) {
  const pageNum = query.pageNum ?? 1;
  const pageSize = query.pageSize ?? 10;
  const page = await usersRequest<PageResult<UserAssetAdjustment>>(`/asset-adjustments${queryString({ ...query, pageNum, pageSize })}`);
  const normalized = normalizePage(page, pageNum, pageSize);
  normalized.records = normalized.records.map((record) => requireC3Adjustment(record, query.status));
  return normalized;
}

export async function fetchUserAssetAdjustmentDetail(adjustmentNo: string) {
  return requireC3Detail(await usersRequest<unknown>(`/asset-adjustments/${encodeURIComponent(adjustmentNo)}`));
}

export async function fetchUserAssetAdjustmentAccounts(keyword?: string, customerFilter: CustomerListQuery = {}) {
  const page = await usersRequest<PageResult<User360Profile>>(
    `/asset-adjustments/accounts${queryString({ keyword, ...customerFilter, pageNum: 1, pageSize: 20 })}`,
  );
  const normalized = normalizePage(page, 1, 20);
  return { ...normalized, records: normalized.records.map(withCustomerPhoneFields) };
}

export async function fetchUserAssetAdjustmentContext(userId: number | string) {
  return requireC3Context(await usersRequest<unknown>(
    `/profiles/${encodeURIComponent(String(userId))}/asset-adjustment-context`,
  ));
}

export async function fetchUserSecurityOverview(query: UserSecurityQuery = {}) {
  const pageNum = query.pageNum ?? 1;
  const pageSize = query.pageSize ?? 10;
  const result = await usersRequest<unknown>(`/security/overview${queryString({ ...query, pageNum, pageSize })}`);
  return requireC5Overview(result);
}

function c5ResponseInvalid(): never {
  throw new Error(formatAdminApiError("C5_RESPONSE_INVALID", "C5_RESPONSE_INVALID"));
}

function requireC5Overview(value: unknown): UserSecurityOverview {
  if (!value || typeof value !== "object" || Array.isArray(value)) return c5ResponseInvalid();
  const overview = value as UserSecurityOverview;
  if (!overview.stats || typeof overview.stats !== "object"
    || !Array.isArray(overview.credentialParams)
    || !Array.isArray(overview.lockedUsers)
    || !overview.sessions || typeof overview.sessions !== "object"
    || !Array.isArray(overview.sessions.records)) {
    return c5ResponseInvalid();
  }
  const numeric = (candidate: unknown) => c3Numeric(candidate);
  for (const field of ["activeSessions", "twoFactorRatePct", "lockedShort", "lockedLong", "tokenReuseToday"] as const) {
    if (!numeric(overview.stats?.[field])) return c5ResponseInvalid();
  }
  const validUser = (candidate: unknown) => isJsonRecord(candidate)
    && (typeof candidate.userId === "number" || typeof candidate.userId === "string")
    && typeof candidate.userNo === "string"
    && typeof candidate.nickname === "string"
    && typeof candidate.twoFactorEnabled === "boolean"
    && numeric(candidate.loginFailCount)
    && typeof candidate.locked === "boolean"
    && typeof candidate.passwordResetRequired === "boolean";
  if (overview.selectedUser !== null && overview.selectedUser !== undefined && !validUser(overview.selectedUser)) {
    return c5ResponseInvalid();
  }
  if (!overview.credentialParams.every((param) => isJsonRecord(param)
    && typeof param.key === "string"
    && typeof param.name === "string"
    && typeof param.value === "string"
    && typeof param.unit === "string"
    && numeric(param.min)
    && numeric(param.max)
    && typeof param.readOnly === "boolean"
    && typeof param.note === "string"
    && typeof param.configKey === "string"
    && numeric(param.version))) return c5ResponseInvalid();
  if (!overview.sessions.records.every((session) => isJsonRecord(session)
    && typeof session.refreshTokenId === "string"
    && typeof session.deviceName === "string"
    && typeof session.status === "string"
    && ["ACTIVE", "REVOKED", "EXPIRED"].includes(session.status.toUpperCase())
    && typeof session.issuedAt === "string"
    && typeof session.expiresAt === "string")) return c5ResponseInvalid();
  if (!numeric(overview.sessions.total)
    || !numeric(overview.sessions.pageNum)
    || !numeric(overview.sessions.pageSize)
    || !overview.lockedUsers.every(validUser)
    || !Array.isArray(overview.sources)
    || !Array.isArray(overview.redlines)) return c5ResponseInvalid();
  if (overview.selectedUser) overview.selectedUser = withCustomerPhoneFields(overview.selectedUser);
  overview.lockedUsers = overview.lockedUsers.map(withCustomerPhoneFields);
  return overview;
}

function c6ResponseInvalid(): never {
  throw new Error(formatAdminApiError("C6_RESPONSE_INVALID", "C6_RESPONSE_INVALID"));
}

function c6Numeric(value: unknown) {
  return (typeof value === "number" || typeof value === "string" && value.trim() !== "")
    && Number.isSafeInteger(Number(value)) && Number(value) >= 0;
}

function requireC6Overview(value: unknown): UserRegistrationRiskOverview {
  if (!isJsonRecord(value)
    || !isJsonRecord(value.stats)
    || !Array.isArray(value.params)
    || !Array.isArray(value.k1Guards)
    || !Array.isArray(value.sources)
    || !Array.isArray(value.redlines)
    || !Number.isInteger(value.captchaAfterSends)
    || (value.captchaAfterSends as number) < 0
    || (value.captchaAfterSends as number) > 50
    || !c6Numeric(value.configVersion)) return c6ResponseInvalid();
  const stats = value.stats;
  // Optional on older backends; absence remains unknown rather than a false scope flag.
  for (const key of ["otpIncludesRegistration", "otpCountsSuccessfulSends", "captchaTriggeredProducerFound", "countsUseBusinessDay",
    "stuffingClusters7dIsCredentialStuffing", "stuffingClusters7dCountsMultiAccountThresholdHits", "stuffingClusters7dCountsFirstInsertedOnly", "stuffingClusters7dIncludesAllDispositions"]) {
    if (stats[key] != null && typeof stats[key] !== "boolean") return c6ResponseInvalid();
  }
  for (const key of ["h5RegisterCaptcha", "h5RegisterMissingDeviceCaptcha"]) {
    if (value[key] != null && typeof value[key] !== "boolean") return c6ResponseInvalid();
  }
  if ("inviteCodeRequired" in value && typeof value.inviteCodeRequired !== "boolean") return c6ResponseInvalid();
  if (value.captchaAlwaysScenes != null && (!Array.isArray(value.captchaAlwaysScenes)
    || value.captchaAlwaysScenes.some(scene => !["REGISTER", "LOGIN", "RESET"].includes(scene)))) return c6ResponseInvalid();
  if (value.authenticationBoundaries != null && (!isJsonRecord(value.authenticationBoundaries)
    || Object.values(value.authenticationBoundaries).some(note => typeof note !== "string"))) return c6ResponseInvalid();
  for (const key of ["otpToday", "captchaTriggeredToday", "lockedShort", "lockedLong", "locked", "stuffingClusters7d", "captchaRemainingSeconds"]) {
    if (!c6Numeric(stats[key])) return c6ResponseInvalid();
  }
  if (typeof stats.captchaTemporarilyDisabled !== "boolean" || typeof stats.captchaRestoreAt !== "string") {
    return c6ResponseInvalid();
  }
  // state() may retain an expired ISO deadline before the recovery scheduler
  // clears it. No window / malformed persisted window becomes "", false, 0.
  const deadline = stats.captchaRestoreAt;
  if (deadline !== "" && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(deadline) || !Number.isFinite(Date.parse(deadline)))
    || stats.captchaTemporarilyDisabled !== (Number(stats.captchaRemainingSeconds) > 0)
    || stats.captchaTemporarilyDisabled && deadline === "") return c6ResponseInvalid();
  if (!value.params.every((param) => isJsonRecord(param)
    && typeof param.group === "string"
    && typeof param.key === "string"
    && typeof param.name === "string"
    && typeof param.value === "string"
    && c6Numeric(param.min)
    && c6Numeric(param.max)
    && c6Numeric(param.secondaryMin)
    && c6Numeric(param.secondaryMax)
    && c6Numeric(param.version)
    && typeof param.readOnly === "boolean")) return c6ResponseInvalid();
  if (!value.k1Guards.every((guard) => isJsonRecord(guard)
    && typeof guard.name === "string"
    && typeof guard.k1Key === "string"
    && typeof guard.rejectCode === "string"
    && typeof guard.suggestedPath === "string")) return c6ResponseInvalid();
  const paramKeys = value.params.map((param) => String((param as JsonRecord).key));
  const guardKeys = value.k1Guards.map((guard) => String((guard as JsonRecord).k1Key));
  const requiredParamKeys = ["otpTtl", "otpCooldown", "otpMax24h", "lockShort", "lockLong"];
  const requiredGuardKeys = ["maxSignupPerIp24h", "maxAccountsPerDevice", "maxAccountsPerPaymentInstrument"];
  if (new Set(paramKeys).size !== requiredParamKeys.length
    || !requiredParamKeys.every((key) => paramKeys.includes(key))
    || new Set(guardKeys).size !== requiredGuardKeys.length
    || !requiredGuardKeys.every((key) => guardKeys.includes(key))
    || value.sources.length < 5
    || value.redlines.length < 3
    || value.sources.some((source) => typeof source !== "string" || !source.trim())
    || value.redlines.some((redline) => typeof redline !== "string" || !redline.trim())) return c6ResponseInvalid();
  return value as UserRegistrationRiskOverview;
}

export async function fetchUserRegistrationRiskOverview() {
  const result = await usersRequest<unknown>("/registration-risk/overview");
  return requireC6Overview(result);
}

export async function updateUserRegistrationRiskParam(
  paramKey: string,
  value: string,
  reason: string,
  operator: string,
  expectedVersion: number,
  commandKey?: string,
) {
  const stableIdempotencyKey = commandKey ?? idempotencyKey("c6-registration-risk-param");
  return usersRequest<UserRegistrationRiskParam>(`/registration-risk/params/${encodeURIComponent(paramKey)}`, {
    method: "PATCH",
    body: JSON.stringify({ value, reason, operator, expectedVersion }),
    idempotencyKey: stableIdempotencyKey,
    requireReadableOutcome: true,
  });
}

export async function updateUserCredentialParam(
  paramKey: string,
  value: string,
  reason: string,
  operator: string,
  expectedVersion: number,
  commandKey = idempotencyKey("c5-credential-param"),
) {
  return usersRequest<UserCredentialParam>(`/security/credential-params/${encodeURIComponent(paramKey)}`, {
    method: "PATCH",
    body: JSON.stringify({ value, reason, operator, expectedVersion }),
    idempotencyKey: commandKey,
  });
}

export async function revokeUserSession(refreshTokenId: string, reason: string, operator: string, commandKey?: string) {
  return usersRequest<UserSession>(`/sessions/${encodeURIComponent(refreshTokenId)}/revoke`, {
    method: "POST",
    body: JSON.stringify({ reason, operator }),
    idempotencyKey: commandKey ?? idempotencyKey("c5-user-session-revoke"),
  });
}

export async function disableUserTwoFactor(
  userId: number | string,
  reason: string,
  operator: string,
  evidence: UserSecurityActionEvidence,
  commandKey?: string,
) {
  return usersRequest<UserSecurityStatus>(`/profiles/${encodeURIComponent(String(userId))}/security/disable-2fa`, {
    method: "POST",
    body: JSON.stringify({ reason, operator, ...evidence, lockKind: null }),
    idempotencyKey: commandKey ?? idempotencyKey("c5-user-disable-2fa"),
  });
}

export async function unlockUserSecurity(
  userId: number | string,
  reason: string,
  operator: string,
  evidence: UserSecurityActionEvidence,
  commandKey?: string,
) {
  return usersRequest<UserSecurityStatus>(`/profiles/${encodeURIComponent(String(userId))}/security/unlock`, {
    method: "POST",
    body: JSON.stringify({ reason, operator, ...evidence }),
    idempotencyKey: commandKey ?? idempotencyKey("c5-user-unlock"),
  });
}

export async function createUserAssetAdjustment(
  userId: number | string,
  input: CreateUserAssetAdjustmentInput,
) {
  return usersRequest<JsonRecord>(`/profiles/${encodeURIComponent(String(userId))}/asset-adjustments`, {
    method: "POST",
    body: JSON.stringify({
      asset: input.asset,
      direction: input.direction,
      amount: input.amount,
      reasonCode: input.reasonCode,
      reason: input.reason,
      evidenceRef: input.evidenceRef,
      operator: input.operator,
    }),
    idempotencyKey: input.idempotencyKey,
  });
}

export async function reverseUserAssetAdjustment(
  adjustmentNo: string,
  reason: string,
  operator: string,
  idempotencyKey: string,
) {
  return usersRequest<JsonRecord>(`/asset-adjustments/${encodeURIComponent(adjustmentNo)}/reverse`, {
    method: "POST",
    body: JSON.stringify({ reason, operator }),
    idempotencyKey,
  });
}

export async function approveUserAssetAdjustment(
  adjustmentNo: string,
  reason: string,
  operator: string,
  commandKey = idempotencyKey("c3-asset-adjustment-approve"),
) {
  return usersRequest<UserAssetAdjustmentDetail>(`/asset-adjustments/${encodeURIComponent(adjustmentNo)}/approve`, {
    method: "POST",
    body: JSON.stringify({ reason, operator }),
    idempotencyKey: commandKey,
  }).then(detail => readAdjustmentReceipt(detail, commandKey));
}

export async function rejectUserAssetAdjustment(
  adjustmentNo: string,
  reason: string,
  operator: string,
  commandKey = idempotencyKey("c3-asset-adjustment-reject"),
) {
  return usersRequest<UserAssetAdjustmentDetail>(`/asset-adjustments/${encodeURIComponent(adjustmentNo)}/reject`, {
    method: "POST",
    body: JSON.stringify({ reason, operator }),
    idempotencyKey: commandKey,
  }).then(detail => readAdjustmentReceipt(detail, commandKey));
}

export async function withdrawUserAssetAdjustment(
  adjustmentNo: string,
  reason: string,
  operator: string,
  commandKey = idempotencyKey("c3-asset-adjustment-withdraw"),
) {
  return usersRequest<UserAssetAdjustmentDetail>(`/asset-adjustments/${encodeURIComponent(adjustmentNo)}/withdraw`, {
    method: "POST",
    body: JSON.stringify({ reason, operator }),
    idempotencyKey: commandKey,
  }).then(detail => readAdjustmentReceipt(detail, commandKey));
}

export async function executeUserDeviceTradein(
  userId: number | string,
  deviceId: number,
  operation: "replace" | "recycle",
  reason: string,
  operator = currentAdminOperator(),
  commandKey = idempotencyKey("c2-user-device-tradein"),
  sourceChannel?: string,
) {
  if (isGiftCodeTrial(sourceChannel)) throw new Error(GIFT_CODE_TRIAL_REASON);
  const response = await guardedFetch(
    `/api/admin/devices/users/${encodeURIComponent(String(userId))}/tradein/${operation}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": commandKey },
      body: JSON.stringify({ deviceId, reason, operator }),
      cache: "no-store",
    },
  ).catch(() => { throw new UsersOutcomeUnknownError(commandKey); });
  const result = (await response.json().catch(() => null)) as ApiResult<JsonRecord> | null;
  if (!response.ok || !result || result.code !== 0) {
    if (isAdminAuthFailure(response.status, result?.message)) resetAdminSession();
    if (isIdempotencyOutcomeOpen(result?.message)
      || response.headers.get("X-Nexion-Upstream-Outcome")?.toLowerCase() === "unknown"
      || outcomeStaysUnknown(response.status, result?.code)) {
      throw new UsersOutcomeUnknownError(commandKey);
    }
    throw Object.assign(new Error(formatAdminApiError(result?.message, `C2_DEVICE_COMMAND_FAILED_${response.status}`)), { status: response.status, reasonCode: result?.message });
  }
  return result.data as JsonRecord;
}

export async function updateUserStatus(userId: number | string, status: UserStatus, reasonCode: string | null, reason: string, operator: string, commandKey?: string) {
  return usersRequest<User360Profile>(`/profiles/${encodeURIComponent(String(userId))}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status, reasonCode, reason, operator }),
    ...(commandKey ? { idempotencyKey: commandKey } : { idempotencyPrefix: "c2-user-status" }),
  });
}

export function getPendingUserSessionRevocation(userId: number | string) {
  const prefix = `POST|/profiles/${encodeURIComponent(String(userId))}/sessions/revoke-all|`;
  const pending = pendingUserMutations.list().find((record) => record.fingerprint.startsWith(prefix));
  if (!pending) return undefined;
  // The existing fingerprint already holds the original payload; recover it by target,
  // so editing a reason cannot turn an unresolved logout into a second operation.
  const body = pending.fingerprint.slice(prefix.length);
  const payload: unknown = JSON.parse(body);
  if (!isJsonRecord(payload) || typeof payload.reason !== "string" || typeof payload.operator !== "string") {
    throw new Error("原操作信息不完整，请先到操作记录核对结果。");
  }
  return { body, reason: payload.reason, commandKey: pending.commandKey };
}

export async function revokeUserAccountActionSessions(userId: number | string, reason: string, operator: string) {
  const pending = getPendingUserSessionRevocation(userId);
  return usersRequest<JsonRecord>(`/profiles/${encodeURIComponent(String(userId))}/sessions/revoke-all`, {
    method: "POST",
    body: pending?.body ?? JSON.stringify({ reason, operator }),
    idempotencyPrefix: "c2-user-revoke-sessions",
  });
}

export async function revokeUserSessions(userId: number | string, reason: string, operator: string, commandKey?: string) {
  return usersRequest<JsonRecord>(`/profiles/${encodeURIComponent(String(userId))}/security/sessions/revoke-all`, {
    method: "POST",
    body: JSON.stringify({ reason, operator }),
    ...(commandKey ? { idempotencyKey: commandKey } : { idempotencyPrefix: "c5-user-revoke-sessions" }),
  });
}

export async function startUserImpersonation(userId: number | string, reasonCode: string, reason: string, operator: string, ttlMinutes = 15, commandKey?: string) {
  return usersRequest<JsonRecord>(`/profiles/${encodeURIComponent(String(userId))}/impersonations`, {
    method: "POST",
    body: JSON.stringify({ ttlMinutes, reasonCode, reason, operator }),
    ...(commandKey ? { idempotencyKey: commandKey } : { idempotencyPrefix: "c2-user-impersonation-start" }),
  });
}

export async function fetchImpersonationReadonlyView(accessToken: string, page = "HOME") {
  const response = await guardedFetch(`/api/impersonation/view?page=${encodeURIComponent(page)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const result = (await response.json().catch(() => null)) as ApiResult<JsonRecord> | null;
  if (!response.ok || !result || result.code !== 0 || !result.data) {
    throw new Error(formatAdminApiError(result?.message, `IMPERSONATION_VIEW_FAILED_${response.status}`));
  }
  return normalizeC2ReadonlySessionTimes(result.data);
}

export async function terminateUserImpersonation(sessionNo: string, reason: string, operator: string, commandKey?: string) {
  return usersRequest<UserImpersonationSession>(`/impersonations/${encodeURIComponent(sessionNo)}/terminate`, {
    method: "POST",
    body: JSON.stringify({ reason, operator }),
    ...(commandKey ? { idempotencyKey: commandKey } : { idempotencyPrefix: "c2-user-impersonation-end" }),
  });
}

export async function upsertUserAccountList(userId: number | string, kind: "ALLOW" | "BLOCK", reason: string, operator: string, expiresAt?: string | null, commandKey?: string) {
  return usersRequest<UserAccountListEntry>("/account-lists", {
    method: "POST",
    body: JSON.stringify({ userId, kind, reason, operator, expiresAt: expiresAt ?? null }),
    ...(commandKey ? { idempotencyKey: commandKey } : { idempotencyPrefix: "c2-account-list-upsert" }),
  });
}

export async function removeUserAccountList(userId: number | string, reason: string, operator: string, commandKey?: string) {
  return usersRequest<UserAccountListEntry>(`/account-lists/${encodeURIComponent(String(userId))}/remove`, {
    method: "POST",
    body: JSON.stringify({ reason, operator }),
    ...(commandKey ? { idempotencyKey: commandKey } : { idempotencyPrefix: "c2-account-list-remove" }),
  });
}

export async function requestUserPasswordReset(
  userId: number | string,
  reason: string,
  operator: string,
  evidence: UserSecurityActionEvidence,
  commandKey?: string,
) {
  return usersRequest<UserSecurityStatus>(`/profiles/${encodeURIComponent(String(userId))}/security/password-reset`, {
    method: "POST",
    body: JSON.stringify({ reason, operator, ...evidence, lockKind: null }),
    idempotencyKey: commandKey ?? idempotencyKey("c5-user-password-reset"),
  });
}
