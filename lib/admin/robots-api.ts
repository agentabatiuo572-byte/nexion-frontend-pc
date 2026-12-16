import { adminAccountIdentity, parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { fetchDirectCommandReceiptDetails, type DirectCommandReceiptState } from "./direct-command-receipt";
import { formatAdminApiError } from "./error-messages";
import { INTERFACE_LANGUAGES, type InterfaceLanguageCode } from "./platform-experience-client";
import { usersRequest, UsersOutcomeUnknownError, UsersRequestError } from "./user360-client";

export { INTERFACE_LANGUAGES } from "./platform-experience-client";

const INVALID = Symbol("INVALID");
type Parser<T> = (value: unknown) => T | typeof INVALID;
type Output<P> = P extends Parser<infer T> ? T : never;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const guard = <T>(check: (value: unknown) => value is T): Parser<T> => (value) => check(value) ? value : INVALID;

const DECIMAL_RE = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;
const MAX_DECIMAL_EXPONENT = 1000;

/** Normalize a decimal string (including scientific notation like 1E-8 / 0E-8) into plain decimal notation at the read boundary (C7-02, TX-20). */
export function normalizeDecimalString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = DECIMAL_RE.exec(value);
  if (!match) return null;
  const [, sign, intRaw, fracRaw = "", expRaw] = match;
  let intPart = intRaw;
  let fracPart = fracRaw;
  if (expRaw !== undefined) {
    const exp = Number(expRaw);
    if (!Number.isSafeInteger(exp) || Math.abs(exp) > MAX_DECIMAL_EXPONENT) return null;
    const digits = intRaw + fracRaw;
    if (/^0+$/.test(digits)) return "0";
    const point = intRaw.length + exp;
    if (point <= 0) {
      intPart = "0";
      fracPart = "0".repeat(-point) + digits;
    } else if (point >= digits.length) {
      intPart = digits + "0".repeat(point - digits.length);
      fracPart = "";
    } else {
      intPart = digits.slice(0, point);
      fracPart = digits.slice(point);
    }
  }
  intPart = intPart.replace(/^0+(?=\d)/, "");
  fracPart = fracPart.replace(/0+$/, "");
  if (intPart === "0" && !fracPart) return "0";
  return `${sign}${intPart}${fracPart ? `.${fracPart}` : ""}`;
}

const isText = (value: unknown): value is string => typeof value === "string";
const isInteger = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value);

const text = guard(isText);
const boolean = guard((value): value is boolean => typeof value === "boolean");
const count = guard((value): value is number => isInteger(value) && value >= 0);
const positiveInt = guard((value): value is number => isInteger(value) && value > 0);
const POSITIVE_ID_RE = /^[1-9]\d*$/;
const id: Parser<number> = (value) => {
  if (isInteger(value) && value > 0) return value;
  if (isText(value) && POSITIVE_ID_RE.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed) && parsed > 0 && String(parsed) === value) return parsed;
  }
  return INVALID;
};
const pageSize = guard((value): value is number => isInteger(value) && value > 0 && value <= 100);
const decimal: Parser<string> = (value) => normalizeDecimalString(value) ?? INVALID;
const instant = guard((value): value is string =>
  isText(value) && /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)));
const date = guard((value): value is string => isText(value) && /^\d{4}-\d{2}-\d{2}$/.test(value));
const userNo = guard((value): value is string => isText(value) && /^U\d+$/.test(value));
const phone = guard((value): value is string => isText(value) && /^\d+$/.test(value));
const phoneMasked = guard((value): value is string => isText(value) && /^\d{3}\*{4}\d{4}$/.test(value));
const otp = guard((value): value is string => isText(value) && /^\d{6}$/.test(value));
const language = guard((value): value is InterfaceLanguageCode =>
  INTERFACE_LANGUAGES.some(option => option.code === value));

function oneOf<const T extends readonly string[]>(...options: T): Parser<T[number]> {
  return guard((value): value is T[number] => isText(value) && options.includes(value));
}

function nullable<T>(parse: Parser<T>): Parser<T | null> {
  return (value) => value === null ? null : parse(value);
}

function optional<T>(parse: Parser<T>): Parser<T | null | undefined> {
  return (value) => value === null || value === undefined ? value : parse(value);
}

function list<T>(parse: Parser<T>): Parser<T[]> {
  return (value) => {
    if (!Array.isArray(value)) return INVALID;
    const out: T[] = [];
    for (const item of value) {
      const parsed = parse(item);
      if (parsed === INVALID) return INVALID;
      out.push(parsed);
    }
    return out;
  };
}

type ObjectShape = Record<string, Parser<unknown>>;
type ObjectValue<S extends ObjectShape> =
  { [K in keyof S as undefined extends Output<S[K]> ? never : K]: Output<S[K]> }
  & { [K in keyof S as undefined extends Output<S[K]> ? K : never]?: Exclude<Output<S[K]>, undefined> };

function shape<S extends ObjectShape>(fields: S): Parser<ObjectValue<S>> {
  return (value) => {
    if (!isRecord(value)) return INVALID;
    const out: Record<string, unknown> = {};
    for (const [name, parse] of Object.entries(fields)) {
      const parsed = parse(value[name]);
      if (parsed === INVALID) return INVALID;
      if (parsed !== undefined) out[name] = parsed;
    }
    return out as ObjectValue<S>;
  };
}

function refine<T>(parse: Parser<T>, predicate: (value: T) => boolean): Parser<T> {
  return (value) => {
    const parsed = parse(value);
    return parsed === INVALID || !predicate(parsed) ? INVALID : parsed;
  };
}

function page<T>(record: Parser<T>): Parser<RobotPage<T>> {
  return shape({ total: count, pageNum: positiveInt, pageSize, records: list(record) });
}

const status = oneOf("ENABLED", "DISABLED");
const rank = oneOf("V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8");
const tag = oneOf("DEMO", "TRAINING", "TEST");
const network = oneOf("USDT-BEP20", "USDT-ERC20");
const asset = oneOf("USDT", "UVT");
const leg = oneOf("A", "B");

export type RobotStatus = Output<typeof status>;
export type RobotRank = Output<typeof rank>;
export type RobotTag = Output<typeof tag>;
export type RobotPayoutNetwork = Output<typeof network>;
export type RobotAsset = Output<typeof asset>;
export type RobotTeamLeg = Output<typeof leg>;

const robotIdentity = { userId: id, userNo, nickname: text };
const robotRef = shape(robotIdentity);
const adminIdentity: Parser<AdminIdentity | null | undefined> = value => {
  try { return parseAdminIdentity(value); }
  catch { return INVALID; }
};
const supportAgent: Parser<{ id: number; name: string; nameIdentity?: AdminIdentity | null }> = value => {
  if (!isRecord(value)) return INVALID;
  const agentId = id(value.id), name = text(value.name);
  if (agentId === INVALID || name === INVALID) return INVALID;
  try { return { id: agentId, name, nameIdentity: adminAccountIdentity(name, value.username, value.alias) }; }
  catch { return INVALID; }
};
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
const robotRow = refine(robotRowShape, (value) => value.phoneNotice?.kind !== "NO_NUMBER" || value.phoneFull === null);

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
  inventoryCount: optional(count),
  descendantCount: count,
  pendingWithdrawals: count,
  pendingAmbassadorApplications: count,
});
const robotDetail = refine(robotDetailShape, (value) => value.phoneNotice?.kind !== "NO_NUMBER" || value.phoneFull === null);

const device = shape({
  deviceId: id, instanceNo: text, skuId: text, productName: text, phoneDevice: boolean, purchasedAt: date, status: text,
  slotState: oneOf("ACTIVE", "INVENTORY", "STOPPED"), dailyUsdt: decimal, dailyUvt: decimal, totalUsdt: decimal, totalUvt: decimal,
});
const bankFields = { bankCode: optional(text), bankName: optional(text) };
const withdrawalFields = {
  withdrawalNo: text, rail: oneOf("USDT", "BANK"), network: optional(text), address: optional(text),
  accountName: optional(text), accountNo: optional(text), ...bankFields, amountUsdt: decimal, feeUsdt: decimal, feeUvt: decimal,
  status: oneOf("REVIEWING", "ARRIVED", "RETURNED"), submittedAt: instant, finishedAt: optional(instant),
};
const withdrawal = shape(withdrawalFields);
const pendingWithdrawal = shape({ ...withdrawalFields, ...robotIdentity });
const decidedBy: Parser<string | number> = (value) => {
  const s = text(value);
  return s !== INVALID ? s : id(value);
};
const ambassadorApplication = shape({
  applicationId: id, ...robotIdentity, rank, city: text, eventDate: date, budgetUsdt: decimal,
  bucket: oneOf("venue", "kol", "print", "dev"), materialState: oneOf("NOT_SUBMITTED", "PENDING", "NEEDS_MORE", "PASSED"),
  submittedAt: instant, status: oneOf("PENDING", "APPROVED", "REJECTED"), decidedAt: optional(instant), decidedBy: optional(decidedBy), decidedByIdentity: adminIdentity,
});
const nonEmptyText = guard((value): value is string => isText(value) && value.trim().length > 0);
const robotBank = shape({ code: nonEmptyText, name: nonEmptyText });
const robotOptions = shape({
  supportAgents: list(supportAgent),
  products: list(shape({ skuId: text, name: text, phoneDevice: boolean, priceUsdt: decimal, dailyUsdt: decimal, dailyUvt: decimal })),
  tags: list(tag),
  payoutNetworks: list(network),
  banks: optional(list(robotBank)),
});

const robotPage = shape({ total: count, pageNum: positiveInt, pageSize, records: list(robotRow), phoneNoticeCount: count });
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
const quantity: Parser<string> = (value) => {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return INVALID;
    return normalizeDecimalString(String(value)) ?? INVALID;
  }
  if (isText(value)) {
    if (value.startsWith("-")) return INVALID;
    return normalizeDecimalString(value) ?? INVALID;
  }
  return INVALID;
};
const rankPreviewShape = shape({
  rank, firstReach: boolean,
  rewards: list(shape({ type: oneOf("USDT", "UVT", "SKU", "VOUCHER", "OTHER"), name: text, quantity })),
});
const rankPreview = refine(rankPreviewShape, (value) => value.firstReach || value.rewards.length === 0);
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
const orderShape = shape({
  orderNo: text, productName: text, quantity: positiveInt, amountUsdt: decimal, source: oneOf("PURCHASE", "GRANT", "RANK_REWARD"),
  purchasedAt: date, status: oneOf("PAID", "GRANTED", "REFUNDED"), refundable: boolean,
});
/** 只有 App 购买且已付款且 refundable=true 的订单才可退款（PRD §6.3、C7-10）。 */
export function isRobotOrderRefundable(value: Pick<RobotOrder, "source" | "status" | "refundable">): boolean {
  return value.source === "PURCHASE" && value.status === "PAID" && value.refundable;
}
/** 发放类或非已付订单却返回 refundable=true 属于自相矛盾回包，按 ST-37 读取失败处理。 */
const order = refine(orderShape, (value) => !value.refundable || (value.source === "PURCHASE" && value.status === "PAID"));
const payoutAccounts = shape({
  addresses: list(shape({ network, address: text, effectiveAt: instant, inUse: boolean })),
  bankCard: nullable(shape({ accountName: text, accountNo: text, ...bankFields, effectiveAt: instant, inUse: boolean })),
});
const ambassadorApplications = shape({ records: list(ambassadorApplication) });

export type RobotLogValue = null | boolean | string | number | RobotLogValue[] | ({ [key: string]: RobotLogValue } & { supportAgentIdentity?: AdminIdentity | null });
const jsonValue = guard((value): value is RobotLogValue =>
  value === null || typeof value === "boolean" || isText(value) || typeof value === "number"
  || Array.isArray(value) || isRecord(value));
const logValue: Parser<RobotLogValue> = value => {
  const parsed = jsonValue(value);
  if (!isRecord(parsed) || parsed.supportAgentIdentity === undefined) return parsed;
  const identity = adminIdentity(parsed.supportAgentIdentity);
  if (identity === INVALID || identity === undefined) return INVALID;
  return { ...parsed, supportAgentIdentity: identity && { ...identity } };
};
const robotLog = shape({
  at: instant, operator: text, operatorIdentity: adminIdentity, action: text, before: logValue, after: logValue,
  note: nullable(text), commandKey: nullable(text),
});

export type RobotRef = Output<typeof robotRef>;
export type RobotRow = Output<typeof robotRow>;
export type RobotDetail = Output<typeof robotDetail>;
export type Device = Output<typeof device>;
export type Withdrawal = Output<typeof withdrawal>;
export type RobotPendingWithdrawal = Output<typeof pendingWithdrawal>;
export type AmbassadorApplication = Output<typeof ambassadorApplication>;
export type RobotBank = Output<typeof robotBank>;
export type RobotOptions = Output<typeof robotOptions>;
export type RobotPendingCounts = Output<typeof pendingCounts>;
export type RobotListResult = Output<typeof robotPage>;
export type RobotAvatarResult = Output<typeof avatarResult>;
export type RobotPasswordsResult = Output<typeof passwordResult>;
export type RobotSessionsResult = Output<typeof sessionsResult>;
export type RobotPhoneResult = Output<typeof phoneResult>;
export type RobotStatusPreview = Output<typeof statusPreview>;
export type RobotStatusResult = Output<typeof statusResult>;
export type RobotBalanceResult = Output<typeof balanceResult>;
export type RobotRankResult = Output<typeof rankResult>;
export type RobotAutoRankResult = Output<typeof autoRankResult>;
export type RobotRankPreview = Output<typeof rankPreview>;
export type RobotBill = Output<typeof bill>;
export type RobotDevicesResult = Output<typeof devices>;
export type RobotGrantDevicesResult = Output<typeof grantResult>;
export type RobotBackfillResult = Output<typeof backfillResult>;
export type RobotTeam = Output<typeof team>;
export type RobotTeamTree = Output<typeof teamTree>;
export type RobotTeamLegResult = Output<typeof teamLegResult>;
export type RobotOrder = Output<typeof order>;
export type RobotPayoutAccounts = Output<typeof payoutAccounts>;
export type RobotAmbassadorApplications = Output<typeof ambassadorApplications>;
export type RobotLog = Output<typeof robotLog>;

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
export type RobotBankCardRequest = RobotOperationNote & { accountName: string; accountNo: string; bankCode?: string };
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
export type RobotReceipt = { state: "REJECTED"; businessCode: number; businessMessage: string; backfillSummary?: RobotBackfillResult }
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
  const isBackfill = scope.startsWith("C7_ROBOT_EARNINGS_BACKFILL:");
  const result = await fetchDirectCommandReceiptDetails(scope, commandKey, actorId, isBackfill);
  if (result.state === "NOT_EXECUTED") throw new Error("INVESTIGATION_RECEIPT_UNREADABLE");
  if (result.state !== "REJECTED") return { state: result.state };
  const { businessCode, businessMessage } = result;
  if (businessCode === undefined || businessMessage === undefined) throw new Error("INVESTIGATION_RECEIPT_UNREADABLE");
  // An unreadable optional summary must not hide a settled rejection: drop it and fall back to the no-summary line.
  const backfillSummary = parseRobotBackfillSummary(result.rejectionData);
  return { state: result.state, businessCode, businessMessage, ...(backfillSummary && { backfillSummary }) };
}

export function parseRobotBackfillSummary(data: unknown): RobotBackfillResult | undefined {
  const summary = backfillResult(data);
  return summary === INVALID ? undefined : summary;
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

async function request<T>(path: string, parse: Parser<T>, init?: RequestInit & { idempotencyKey?: string; readOnly?: boolean; includeRejectionData?: boolean }) {
  const timeout = AbortSignal.timeout(30_000);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  const raw = await usersRequest<unknown>(`${PREFIX}${path}`, {
    ...init, signal, requireReadableOutcome: init?.idempotencyKey !== undefined,
  });
  const parsed = parse(raw);
  if (parsed === INVALID) return invalidResponse(init?.idempotencyKey);
  return parsed;
}

function read<T>(path: string, parse: Parser<T>, signal?: AbortSignal) {
  return request(path, parse, { signal });
}

function preview<T>(path: string, parse: Parser<T>, body: object, signal?: AbortSignal) {
  return request(path, parse, { method: "POST", body: JSON.stringify(body), readOnly: true, signal });
}

function write<T>(method: "POST" | "PATCH" | "PUT", path: string, parse: Parser<T>, commandKey: string, body: object, includeRejectionData = false) {
  if (!commandKey.trim() || commandKey.length > 128) throw new Error("IDEMPOTENCY_KEY_INVALID");
  return request(path, parse, { method, body: body instanceof FormData ? body : JSON.stringify(body), idempotencyKey: commandKey, includeRejectionData });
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
  return write("POST", `/${segment(userId)}/earnings/backfill`, backfillResult, key, input, true);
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
