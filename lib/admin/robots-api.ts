import { fetchDirectCommandReceiptDetails, type DirectCommandReceiptState } from "./direct-command-receipt";
import { formatAdminApiError } from "./error-messages";
import { INTERFACE_LANGUAGES, type InterfaceLanguageCode } from "./platform-experience-client";
import { usersRequest, UsersOutcomeUnknownError, UsersRequestError } from "./user360-client";

export { INTERFACE_LANGUAGES } from "./platform-experience-client";

type Guard<T> = (value: unknown) => value is T;
type Checked<G> = G extends Guard<infer T> ? T : never;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string";
const boolean = (value: unknown): value is boolean => typeof value === "boolean";
const integer = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value);
const count = (value: unknown): value is number => integer(value) && value >= 0;
const id = (value: unknown): value is number => integer(value) && value > 0;
const pageSize = (value: unknown): value is number => id(value) && value <= 100;
const decimal = (value: unknown): value is string => text(value) && /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value);
const instant = (value: unknown): value is string =>
  text(value) && /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const date = (value: unknown): value is string => text(value) && /^\d{4}-\d{2}-\d{2}$/.test(value);
const userNo = (value: unknown): value is string => text(value) && /^U\d+$/.test(value);
const phone = (value: unknown): value is string => text(value) && /^\d+$/.test(value);
const phoneMasked = (value: unknown): value is string => text(value) && /^\d{3}\*{4}\d{4}$/.test(value);
const otp = (value: unknown): value is string => text(value) && /^\d{6}$/.test(value);
const language = (value: unknown): value is InterfaceLanguageCode =>
  INTERFACE_LANGUAGES.some(option => option.code === value);

function oneOf<const T extends readonly string[]>(...options: T): Guard<T[number]> {
  return (value): value is T[number] => text(value) && options.includes(value);
}

function nullable<T>(check: Guard<T>): Guard<T | null> {
  return (value): value is T | null => value === null || check(value);
}

function optional<T>(check: Guard<T>): Guard<T | null | undefined> {
  return (value): value is T | null | undefined => value == null || check(value);
}

function list<T>(check: Guard<T>): Guard<T[]> {
  return (value): value is T[] => Array.isArray(value) && value.every(check);
}

type ObjectShape = Record<string, Guard<unknown>>;
type ObjectValue<S extends ObjectShape> =
  { [K in keyof S as undefined extends Checked<S[K]> ? never : K]: Checked<S[K]> }
  & { [K in keyof S as undefined extends Checked<S[K]> ? K : never]?: Exclude<Checked<S[K]>, undefined> };

function shape<S extends ObjectShape>(fields: S): Guard<ObjectValue<S>> {
  return (value): value is ObjectValue<S> => isRecord(value)
    && Object.entries(fields).every(([name, check]) => check(value[name]));
}

function page<T>(record: Guard<T>): Guard<RobotPage<T>> {
  return shape({ total: count, pageNum: id, pageSize, records: list(record) });
}

const status = oneOf("ENABLED", "DISABLED");
const rank = oneOf("V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8");
const tag = oneOf("DEMO", "TRAINING", "TEST");
const network = oneOf("USDT-BEP20", "USDT-ERC20");
const asset = oneOf("USDT", "UVT");
const leg = oneOf("A", "B");

export type RobotStatus = Checked<typeof status>;
export type RobotRank = Checked<typeof rank>;
export type RobotTag = Checked<typeof tag>;
export type RobotPayoutNetwork = Checked<typeof network>;
export type RobotAsset = Checked<typeof asset>;
export type RobotTeamLeg = Checked<typeof leg>;

const robotIdentity = { userId: id, userNo, nickname: text };
const robotRef = shape(robotIdentity);
const supportAgent = shape({ id, name: text });
const slots = shape({ used: count, cap: count });
const balances = { usdt: decimal, uvt: decimal };
const pendingCounts = shape({ withdrawals: count, ambassadorApplications: count });
const phoneNotice = shape({ kind: oneOf("AUTO_CHANGED", "NO_NUMBER"), oldPhoneMasked: phoneMasked, changedAt: instant });
const rowFields = {
  ...robotIdentity,
  phoneFull: nullable(phone),
  rank,
  rankSource: oneOf("MANUAL", "AUTO"),
  ...balances,
  deviceCount: count,
  sponsor: nullable(robotRef),
  directCount: count,
  supportAgent,
  tags: list(tag),
  status,
  registeredAt: instant,
  pendingCount: count,
  phoneNotice: nullable(phoneNotice),
};
const robotRowShape = shape(rowFields);
const robotRow: Guard<Checked<typeof robotRowShape>> = (value): value is Checked<typeof robotRowShape> =>
  robotRowShape(value) && (value.phoneNotice?.kind !== "NO_NUMBER" || value.phoneFull === null);

const robotDetailShape = shape({
  ...rowFields,
  fixedOtp: otp,
  inviteCode: text,
  language,
  avatarUrl: nullable(text),
  remark: nullable(text),
  earliestPurchasedAt: nullable(date),
  conversationNo: nullable(text),
  slots,
  descendantCount: count,
  pendingWithdrawals: count,
  pendingAmbassadorApplications: count,
});
const robotDetail: Guard<Checked<typeof robotDetailShape>> = (value): value is Checked<typeof robotDetailShape> =>
  robotDetailShape(value) && (value.phoneNotice?.kind !== "NO_NUMBER" || value.phoneFull === null);

const device = shape({
  deviceId: id, instanceNo: text, skuId: text, productName: text, phoneDevice: boolean, purchasedAt: date, status: text,
  slotState: oneOf("ACTIVE", "INVENTORY"), dailyUsdt: decimal, dailyUvt: decimal, totalUsdt: decimal, totalUvt: decimal,
});
const withdrawalFields = {
  withdrawalNo: text, rail: oneOf("USDT", "BANK"), network: optional(text), address: optional(text),
  accountName: optional(text), accountNo: optional(text), amountUsdt: decimal, feeUsdt: decimal, feeUvt: decimal,
  status: oneOf("REVIEWING", "ARRIVED", "RETURNED"), submittedAt: instant, finishedAt: optional(instant),
};
const withdrawal = shape(withdrawalFields);
const pendingWithdrawal = shape({ ...withdrawalFields, ...robotIdentity });
const decidedBy = (value: unknown): value is string | number => text(value) || id(value);
const ambassadorApplication = shape({
  applicationId: id, ...robotIdentity, rank, city: text, eventDate: date, budgetUsdt: decimal,
  bucket: oneOf("venue", "kol", "print", "dev"), materialState: oneOf("NOT_SUBMITTED", "PENDING", "NEEDS_MORE", "PASSED"),
  submittedAt: instant, status: oneOf("PENDING", "APPROVED", "REJECTED"), decidedAt: optional(instant), decidedBy: optional(decidedBy),
});
const robotOptions = shape({
  supportAgents: list(supportAgent),
  products: list(shape({ skuId: text, name: text, phoneDevice: boolean, priceUsdt: decimal, dailyUsdt: decimal, dailyUvt: decimal })),
  tags: list(tag),
  payoutNetworks: list(network),
});

const robotPage = shape({ total: count, pageNum: id, pageSize, records: list(robotRow), phoneNoticeCount: count });
const avatarResult = shape({ avatarUrl: text });
const passwordResult = shape({ loginPasswordReset: boolean, paymentPinReset: boolean });
const sessionsResult = shape({ revokedSessions: count });
const phoneResult = shape({ phoneFull: phone });
const statusPreview = shape({ targets: list(robotRef), alreadyInState: list(robotRef) });
const statusResult = shape({
  succeeded: list(robotRef),
  skipped: list(shape({ ...robotIdentity, reason: text })),
  failed: list(shape({ ...robotIdentity, code: text })),
});
const balanceResult = shape(balances);
const rankResult = shape({ rank, source: oneOf("MANUAL") });
const autoRankResult = shape({ rank, source: oneOf("AUTO") });
const quantity = (value: unknown): value is string | number => decimal(value) || count(value);
const rankPreviewShape = shape({
  rank, firstReach: boolean,
  rewards: list(shape({ type: oneOf("UVT", "SKU", "VOUCHER", "OTHER"), name: text, quantity })),
});
const rankPreview: Guard<Checked<typeof rankPreviewShape>> = (value): value is Checked<typeof rankPreviewShape> =>
  rankPreviewShape(value) && (value.firstReach || value.rewards.length === 0);
const bill = shape({ billNo: text, at: instant, category: text, asset, amount: decimal, balanceAfter: decimal });
const devices = shape({ slots, page: page(device) });
const grantResult = shape({ orderNo: text, deviceIds: list(id) });
const backfillResult = shape({
  creditedDays: count, skippedDays: count, ...balances, referralUsdt: decimal, referralUvt: decimal,
});
const team = shape({
  sponsor: nullable(robotRef), directs: list(shape({ ...robotIdentity, rank, f3Leg: nullable(leg), status })),
  descendantCount: count, disabledDescendantCount: count,
});
const teamTree = shape({
  nodes: list(shape({ ...robotIdentity, rank, level: count, parentUserId: nullable(id), status })),
});
const teamLegResult = shape({ memberUserId: id, leg });
const order = shape({
  orderNo: text, productName: text, quantity: id, amountUsdt: decimal, source: oneOf("PURCHASE", "GRANT", "RANK_REWARD"),
  purchasedAt: instant, status: oneOf("PAID", "GRANTED", "REFUNDED"), refundable: boolean,
});
const payoutAccounts = shape({
  addresses: list(shape({ network, address: text, effectiveAt: instant, inUse: boolean })),
  bankCard: nullable(shape({ accountName: text, accountNo: text, effectiveAt: instant, inUse: boolean })),
});
const ambassadorApplications = shape({ records: list(ambassadorApplication) });

export type RobotLogValue = null | boolean | string | number | RobotLogValue[] | { [key: string]: RobotLogValue };
const jsonValue = (value: unknown): value is RobotLogValue =>
  value === null || boolean(value) || text(value) || typeof value === "number"
  || Array.isArray(value) || isRecord(value);
const robotLog = shape({
  at: instant, operator: text, action: text, before: jsonValue, after: jsonValue,
  note: nullable(text), commandKey: nullable(text),
});

export type RobotRef = Checked<typeof robotRef>;
export type RobotRow = Checked<typeof robotRow>;
export type RobotDetail = Checked<typeof robotDetail>;
export type Device = Checked<typeof device>;
export type Withdrawal = Checked<typeof withdrawal>;
export type RobotPendingWithdrawal = Checked<typeof pendingWithdrawal>;
export type AmbassadorApplication = Checked<typeof ambassadorApplication>;
export type RobotOptions = Checked<typeof robotOptions>;
export type RobotPendingCounts = Checked<typeof pendingCounts>;
export type RobotListResult = Checked<typeof robotPage>;
export type RobotAvatarResult = Checked<typeof avatarResult>;
export type RobotPasswordsResult = Checked<typeof passwordResult>;
export type RobotSessionsResult = Checked<typeof sessionsResult>;
export type RobotPhoneResult = Checked<typeof phoneResult>;
export type RobotStatusPreview = Checked<typeof statusPreview>;
export type RobotStatusResult = Checked<typeof statusResult>;
export type RobotBalanceResult = Checked<typeof balanceResult>;
export type RobotRankResult = Checked<typeof rankResult>;
export type RobotAutoRankResult = Checked<typeof autoRankResult>;
export type RobotRankPreview = Checked<typeof rankPreview>;
export type RobotBill = Checked<typeof bill>;
export type RobotDevicesResult = Checked<typeof devices>;
export type RobotGrantDevicesResult = Checked<typeof grantResult>;
export type RobotBackfillResult = Checked<typeof backfillResult>;
export type RobotTeam = Checked<typeof team>;
export type RobotTeamTree = Checked<typeof teamTree>;
export type RobotTeamLegResult = Checked<typeof teamLegResult>;
export type RobotOrder = Checked<typeof order>;
export type RobotPayoutAccounts = Checked<typeof payoutAccounts>;
export type RobotAmbassadorApplications = Checked<typeof ambassadorApplications>;
export type RobotLog = Checked<typeof robotLog>;

export type RobotPageQuery = { pageNum: number; pageSize: number };
export type RobotPage<T> = RobotPageQuery & { total: number; records: T[] };
export type RobotListQuery = RobotPageQuery & {
  keyword?: string;
  tag?: RobotTag;
  status?: RobotStatus;
  rank?: RobotRank;
  supportAgentId?: number;
  phoneNotice?: true;
};
export type RobotBillsQuery = RobotPageQuery & { asset?: RobotAsset };
export type RobotOperationNote = { operationNote?: string };
export type RobotProfileRequest = RobotOperationNote & {
  nickname?: string;
  language?: InterfaceLanguageCode;
  tags?: RobotTag[];
  remark?: string;
  registeredAt?: string;
};
export type CreateRobotRequest = RobotProfileRequest & {
  nickname: string;
  language: InterfaceLanguageCode;
  loginPassword: string;
  paymentPin: string;
  supportAgentId: number;
  sponsorUserId?: number;
};
export type RobotAvatarRequest = RobotOperationNote & { file: File };
export type RobotPasswordsRequest = RobotOperationNote & (
  { loginPassword: string; paymentPin?: string } | { loginPassword?: string; paymentPin: string }
);
export type RobotStatusSelection =
  | { userIds: number[]; rootUserId?: never; scope?: never }
  | { userIds?: never; rootUserId: number; scope: "TREE" };
export type RobotStatusPreviewRequest = RobotStatusSelection & { action: "DISABLE" | "ENABLE" };
export type RobotStatusRequest = RobotStatusPreviewRequest & RobotOperationNote;
export type RobotBalanceRequest = RobotOperationNote & {
  asset: RobotAsset; direction: "INCREASE" | "DECREASE" | "SET"; amount: string;
};
export type RobotRankPreviewRequest = { rank: RobotRank };
export type RobotRankRequest = RobotRankPreviewRequest & RobotOperationNote;
export type RobotGrantDevicesRequest = RobotOperationNote & {
  skuId: string; quantity: number; purchasedAt: string; settleUpline?: boolean;
};
export type RobotDailyEarningRequest = RobotOperationNote & { dailyUsdt: string; dailyUvt: string };
export type RobotBackfillRequest = RobotOperationNote & { days: number };
export type RobotSponsorRequest = RobotOperationNote & { sponsorUserId: number | null };
export type RobotTeamLegRequest = RobotOperationNote & { memberUserId: number; leg: RobotTeamLeg };
export type RobotPayoutAddressRequest = RobotOperationNote & { address: string };
export type RobotBankCardRequest = RobotOperationNote & { accountName: string; accountNo: string };
export type RobotSupportAgentRequest = RobotOperationNote & { supportAgentId: number };

type RobotReceiptObjectAction =
  | "PROFILE" | "AVATAR" | "PASSWORDS" | "SESSIONS_REVOKE" | "PHONE_REASSIGN" | "BALANCE" | "RANK" | "RANK_AUTO"
  | "DEVICES_GRANT" | "DEVICE_DAILY_EARNING" | "EARNINGS_BACKFILL" | "SPONSOR" | "F3_LEG" | "PAYOUT_ADDRESS"
  | "PAYOUT_BANK_CARD" | "AMBASSADOR_APPROVE" | "AMBASSADOR_REJECT" | "SUPPORT_AGENT";
type RobotReceiptReferenceAction = "ORDER_REFUND" | "WITHDRAWAL_ARRIVE" | "WITHDRAWAL_RETURN";
type RobotReceiptTarget =
  | [action: "CREATE"]
  | [action: "STATUS", selection: RobotStatusSelection]
  | [action: RobotReceiptObjectAction, objectId: number]
  | [action: RobotReceiptReferenceAction, objectId: string];
export type RobotReceiptScope = `C7_ROBOT_${RobotReceiptTarget[0]}${"" | `:${string}`}`;
export type RobotReceipt = { state: "REJECTED"; businessCode: number; businessMessage: string }
  | { state: Exclude<DirectCommandReceiptState, "REJECTED" | "NOT_EXECUTED"> };

const PREFIX = "/robots";
const INVALID_RESPONSE = "C7_RESPONSE_INVALID";

export function robotReceiptScope(...target: RobotReceiptTarget): RobotReceiptScope {
  const [action, subject] = target;
  const objectId = action === "STATUS"
    ? subject.rootUserId ?? (subject.userIds?.length === 1 ? subject.userIds[0] : undefined)
    : subject;
  return objectId === undefined ? `C7_ROBOT_${action}` : `C7_ROBOT_${action}:${objectId}`;
}

/** Generate once per confirmed operation. Reuse the same key and body after a recoverable unknown result. */
export function newRobotCommandKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `c7-robot-${Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")}`;
}

export async function fetchRobotReceipt(scope: RobotReceiptScope, commandKey: string, actorId: number): Promise<RobotReceipt> {
  const result = await fetchDirectCommandReceiptDetails(scope, commandKey, actorId);
  if (result.state === "NOT_EXECUTED") throw new Error("INVESTIGATION_RECEIPT_UNREADABLE");
  if (result.state !== "REJECTED") return { state: result.state };
  const { businessCode, businessMessage } = result;
  if (businessCode === undefined || businessMessage === undefined) throw new Error("INVESTIGATION_RECEIPT_UNREADABLE");
  return { state: result.state, businessCode, businessMessage };
}

function segment(value: number | string) {
  return encodeURIComponent(String(value));
}

function query(params: Record<string, string | number | boolean | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, String(value));
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

function invalidResponse(commandKey?: string): never {
  if (commandKey) throw new UsersOutcomeUnknownError(commandKey);
  throw new UsersRequestError(200, INVALID_RESPONSE, formatAdminApiError(INVALID_RESPONSE, "", "read"));
}

async function request<T>(path: string, check: Guard<T>, init?: RequestInit & { idempotencyKey?: string; readOnly?: boolean }) {
  const timeout = AbortSignal.timeout(30_000);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  const raw = await usersRequest<unknown>(`${PREFIX}${path}`, {
    ...init, signal, requireReadableOutcome: init?.idempotencyKey !== undefined,
  });
  if (!check(raw)) return invalidResponse(init?.idempotencyKey);
  return raw;
}

function read<T>(path: string, check: Guard<T>, signal?: AbortSignal) {
  return request(path, check, { signal });
}

function preview<T>(path: string, check: Guard<T>, body: object, signal?: AbortSignal) {
  return request(path, check, { method: "POST", body: JSON.stringify(body), readOnly: true, signal });
}

function write<T>(method: "POST" | "PATCH" | "PUT", path: string, check: Guard<T>, commandKey: string, body: object) {
  if (!commandKey.trim() || commandKey.length > 128) throw new Error("IDEMPOTENCY_KEY_INVALID");
  return request(path, check, { method, body: body instanceof FormData ? body : JSON.stringify(body), idempotencyKey: commandKey });
}

export function fetchRobots(params: RobotListQuery, signal?: AbortSignal) {
  return read(query(params), robotPage, signal);
}
export function fetchRobotOptions(signal?: AbortSignal) {
  return read("/options", robotOptions, signal);
}
export function fetchRobotPendingCounts(signal?: AbortSignal) {
  return read("/pending/counts", pendingCounts, signal);
}
export function createRobot(input: CreateRobotRequest, key: string) {
  return write("POST", "", robotDetail, key, input);
}
export function fetchRobotDetail(userKey: string | number, signal?: AbortSignal) {
  return read(`/${segment(userKey)}`, robotDetail, signal);
}
export function updateRobotProfile(userId: number, input: RobotProfileRequest, key: string) {
  return write("PATCH", `/${segment(userId)}/profile`, robotDetail, key, input);
}
export function uploadRobotAvatar(userId: number, input: RobotAvatarRequest, key: string) {
  const body = new FormData();
  body.append("file", input.file);
  if (input.operationNote !== undefined) body.append("operationNote", input.operationNote);
  return write("POST", `/${segment(userId)}/avatar`, avatarResult, key, body);
}
export function resetRobotPasswords(userId: number, input: RobotPasswordsRequest, key: string) {
  return write("POST", `/${segment(userId)}/passwords`, passwordResult, key, input);
}
export function revokeRobotSessions(userId: number, key: string, input: RobotOperationNote = {}) {
  return write("POST", `/${segment(userId)}/sessions/revoke`, sessionsResult, key, input);
}
export function reassignRobotPhone(userId: number, key: string, input: RobotOperationNote = {}) {
  return write("POST", `/${segment(userId)}/phone/reassign`, phoneResult, key, input);
}
export function ackRobotPhoneNotice(userId: number) {
  return request(`/${segment(userId)}/phone-notice/ack`, robotDetail, { method: "POST" });
}
export function previewRobotStatus(input: RobotStatusPreviewRequest, signal?: AbortSignal) {
  return preview("/status/preview", statusPreview, input, signal);
}
export function setRobotStatus(input: RobotStatusRequest, key: string) {
  return write("POST", "/status", statusResult, key, input);
}
export function adjustRobotBalance(userId: number, input: RobotBalanceRequest, key: string) {
  return write("POST", `/${segment(userId)}/balance`, balanceResult, key, input);
}
export function setRobotRank(userId: number, input: RobotRankRequest, key: string) {
  return write("POST", `/${segment(userId)}/rank`, rankResult, key, input);
}
export function previewRobotRank(userId: number, input: RobotRankPreviewRequest, signal?: AbortSignal) {
  return preview(`/${segment(userId)}/rank/preview`, rankPreview, input, signal);
}
export function restoreRobotAutoRank(userId: number, key: string, input: RobotOperationNote = {}) {
  return write("POST", `/${segment(userId)}/rank/auto`, autoRankResult, key, input);
}
export function fetchRobotBills(userId: number, params: RobotBillsQuery, signal?: AbortSignal) {
  return read(`/${segment(userId)}/bills${query(params)}`, page(bill), signal);
}
export function fetchRobotDevices(userId: number, params: RobotPageQuery, signal?: AbortSignal) {
  return read(`/${segment(userId)}/devices${query(params)}`, devices, signal);
}
export function grantRobotDevices(userId: number, input: RobotGrantDevicesRequest, key: string) {
  return write("POST", `/${segment(userId)}/devices`, grantResult, key, input);
}
export function updateRobotDailyEarning(deviceId: number, input: RobotDailyEarningRequest, key: string) {
  return write("PATCH", `/devices/${segment(deviceId)}/daily-earning`, device, key, input);
}
export function backfillRobotEarnings(userId: number, input: RobotBackfillRequest, key: string) {
  return write("POST", `/${segment(userId)}/earnings/backfill`, backfillResult, key, input);
}
export function fetchRobotTeam(userId: number, signal?: AbortSignal) {
  return read(`/${segment(userId)}/team`, team, signal);
}
export function fetchRobotTeamTree(userId: number, depth: number, signal?: AbortSignal) {
  return read(`/${segment(userId)}/team/tree${query({ depth })}`, teamTree, signal);
}
export function updateRobotSponsor(userId: number, input: RobotSponsorRequest, key: string) {
  return write("PATCH", `/${segment(userId)}/sponsor`, robotDetail, key, input);
}
export function assignRobotTeamLeg(userId: number, input: RobotTeamLegRequest, key: string) {
  return write("POST", `/${segment(userId)}/f3-legs`, teamLegResult, key, input);
}
export function fetchRobotOrders(userId: number, params: RobotPageQuery, signal?: AbortSignal) {
  return read(`/${segment(userId)}/orders${query(params)}`, page(order), signal);
}
export function refundRobotOrder(userId: number, orderNo: string, key: string, input: RobotOperationNote = {}) {
  return write("POST", `/${segment(userId)}/orders/${segment(orderNo)}/refund`, order, key, input);
}
export function fetchRobotWithdrawals(userId: number, params: RobotPageQuery, signal?: AbortSignal) {
  return read(`/${segment(userId)}/withdrawals${query(params)}`, page(withdrawal), signal);
}
export function fetchPendingRobotWithdrawals(params: RobotPageQuery, signal?: AbortSignal) {
  return read(`/withdrawals/pending${query(params)}`, page(pendingWithdrawal), signal);
}
export function markRobotWithdrawalArrived(withdrawalNo: string, key: string, input: RobotOperationNote = {}) {
  return write("POST", `/withdrawals/${segment(withdrawalNo)}/arrive`, withdrawal, key, input);
}
export function returnRobotWithdrawal(withdrawalNo: string, key: string, input: RobotOperationNote = {}) {
  return write("POST", `/withdrawals/${segment(withdrawalNo)}/return`, withdrawal, key, input);
}
export function fetchRobotPayoutAccounts(userId: number, signal?: AbortSignal) {
  return read(`/${segment(userId)}/payout-accounts`, payoutAccounts, signal);
}
export function putRobotPayoutAddress(userId: number, network: RobotPayoutNetwork, input: RobotPayoutAddressRequest, key: string) {
  return write("PUT", `/${segment(userId)}/payout-accounts/addresses/${segment(network)}`, payoutAccounts, key, input);
}
export function putRobotBankCard(userId: number, input: RobotBankCardRequest, key: string) {
  return write("PUT", `/${segment(userId)}/payout-accounts/bank-card`, payoutAccounts, key, input);
}
export function fetchRobotAmbassadorApplications(userId: number, signal?: AbortSignal) {
  return read(`/${segment(userId)}/ambassador-applications`, ambassadorApplications, signal);
}
export function fetchPendingRobotAmbassadorApplications(params: RobotPageQuery, signal?: AbortSignal) {
  return read(`/ambassador-applications/pending${query(params)}`, page(ambassadorApplication), signal);
}
export function approveRobotAmbassadorApplication(applicationId: number, key: string, input: RobotOperationNote = {}) {
  return write("POST", `/ambassador-applications/${segment(applicationId)}/approve`, ambassadorApplication, key, input);
}
export function rejectRobotAmbassadorApplication(applicationId: number, key: string, input: RobotOperationNote = {}) {
  return write("POST", `/ambassador-applications/${segment(applicationId)}/reject`, ambassadorApplication, key, input);
}
export function updateRobotSupportAgent(userId: number, input: RobotSupportAgentRequest, key: string) {
  return write("PATCH", `/${segment(userId)}/support-agent`, robotDetail, key, input);
}
export function fetchRobotLogs(userId: number, params: RobotPageQuery, signal?: AbortSignal) {
  return read(`/${segment(userId)}/logs${query(params)}`, page(robotLog), signal);
}
