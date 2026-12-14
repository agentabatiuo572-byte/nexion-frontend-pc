import type { AdminSession } from "@/lib/store/admin-auth";

// H6 目标契约（PC PRD §13、B294）。权限名、枚举和回执字段集中在这里对齐。
export const H6_HEAD = "gift-codes";
const H6_BATCHES = `/${H6_HEAD}/batches`;
export const H6_EXPORT_HEADERS = {
  mode: "X-Export-Mode",
  range: "X-Export-Range",
  recordedAt: "X-Recorded-At",
} as const;
export const H6_SEGMENT_SIZE = 100_000;
export const H6_PAGE_SIZE = 20;
export const H6_PERMISSIONS = {
  read: "growth_h6_gift_read",
  create: "growth_h6_gift_submit",
  retry: "gift_h6_retry",
  view: "gift_h6_view",
  copy: "gift_h6_copy",
  export: "gift_h6_export",
  void: "gift_h6_void",
} as const;

const actionPermission = {
  RETRY: H6_PERMISSIONS.retry,
  VIEW: H6_PERMISSIONS.view,
  COPY: H6_PERMISSIONS.copy,
  EXPORT: H6_PERMISSIONS.export,
  VOID: H6_PERMISSIONS.void,
} as const;
export type H6Action = keyof typeof actionPermission;
const batchActions = ["RETRY", "VOID", "EXPORT"] as const;
const codeActions = ["VIEW", "COPY", "VOID"] as const;
export type H6ActionState =
  | { visible: false; enabled: false; reason: null }
  | { visible: true; enabled: false; reason: "ACTIONS_UNAVAILABLE" | "ACTION_NOT_ALLOWED" }
  | { visible: true; enabled: true; reason: null };

/** role 取 auth-client 校正后的会话值。列表、详情、确认和原操作重试均传当前对象的动作。 */
export function h6Access(session: Pick<AdminSession, "role" | "authorities"> | null) {
  const has = (code: string) => Array.isArray(session?.authorities) && session.authorities.includes(code);
  const isSuper = session?.role === "superadmin" || session?.role === "super";
  return {
    read: has(H6_PERMISSIONS.read),
    trialProducts: has(H6_PERMISSIONS.create),
    create: has(H6_PERMISSIONS.create) && has("platform_a2_proposal_create"),
    action(action: H6Action, actions: readonly H6Action[] | null | undefined): H6ActionState {
      if (!isSuper || !has(actionPermission[action])) return { visible: false, enabled: false, reason: null };
      if (!Array.isArray(actions)) return { visible: true, enabled: false, reason: "ACTIONS_UNAVAILABLE" };
      if (!actions.includes(action)) return { visible: true, enabled: false, reason: "ACTION_NOT_ALLOWED" };
      return { visible: true, enabled: true, reason: null };
    },
  };
}
export type H6Access = ReturnType<typeof h6Access>;

export const H6_BATCH_STATES = [
  "PENDING", "APPROVED", "GENERATING", "FAILED", "ACTIVE", "REJECTED", "WITHDRAWN", "EXPIRED", "VOIDED",
] as const;
export const H6_GROUPS = ["PENDING", "FAILED", "ACTIVE", "ENDED"] as const;
export const H6_CODE_STATES = ["UNCLAIMED", "CLAIMED", "EXPIRED", "VOIDED"] as const;
export const H6_REJECT_REASONS = [
  "GIFT_CODE_PRODUCT_UNAVAILABLE", "GIFT_CODE_OUT_OF_STOCK", "GIFT_CODE_COVERAGE_BELOW_REDLINE",
] as const;
export const H6_RECHECK_REASONS = [...H6_REJECT_REASONS, "GIFT_CODE_COVERAGE_UNAVAILABLE"] as const;
export const H6_AUDIT_UNAVAILABLE = "GIFT_CODE_AUDIT_UNAVAILABLE";
export const H6_OPERATION_CODE = "h6_gift_code_batch";
export type H6BatchState = typeof H6_BATCH_STATES[number];
export type H6Group = typeof H6_GROUPS[number];
export type H6CodeState = typeof H6_CODE_STATES[number];
export type H6RecheckReason = typeof H6_RECHECK_REASONS[number];

type PageQuery = { pageNum?: number; pageSize?: number; batchId?: string };
export type H6BatchQuery = PageQuery & (
  | { group?: H6Group; state?: never }
  | { group?: never; state?: H6BatchState }
);
export type H6ClaimQuery = PageQuery & { userKey?: string };
export type H6CodeQuery = { fromSerial: number; limit: number };
export type H6Reason = { reason: string };
export type H6CreateValues = {
  total: number; perUser: number | null; validDays: number;
  usdt?: string; uvt?: string; tickets?: number;
} & ({ productNo: string; trialDays: number } | { productNo?: never; trialDays?: never });
export type H6CreateRequest = H6Reason & { values: H6CreateValues };
export type H6PlaintextRequest = H6Reason & { purpose: "VIEW" | "COPY" };
export type H6ExportRequest = H6Reason & { segment: number; mode: "FULL" | "MASKED" };
export type H6ExportFile = {
  bytes: ArrayBuffer;
  // 保留实际回传（包括缺失和不匹配）。页面核对模式和序号范围之后才能保存。
  mode: string | null; range: string | null; recordedAt: string | null;
};

function h6BatchPath(batchId: string) {
  return `${H6_BATCHES}/${encodeURIComponent(batchId)}`;
}

function h6Page({ pageNum = 1, pageSize = H6_PAGE_SIZE, batchId }: H6BatchQuery | H6ClaimQuery) {
  if (!Number.isSafeInteger(pageNum) || pageNum < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) throw new Error("REQUEST_PARAMETER_INVALID");
  const query = new URLSearchParams({ pageNum: String(pageNum), pageSize: String(pageSize) });
  if (batchId) query.set("batchId", batchId);
  return query;
}

export const h6Paths = {
  batches(filters: H6BatchQuery) {
    const query = h6Page(filters);
    if (filters.group && filters.state) throw new Error("REQUEST_PARAMETER_INVALID");
    if (filters.group) query.set("group", filters.group);
    if (filters.state) query.set("state", filters.state);
    return `${H6_BATCHES}?${query}`;
  },
  create: H6_BATCHES,
  detail: h6BatchPath,
  proposal: (proposalId: string) => `/${H6_HEAD}/proposals/${encodeURIComponent(proposalId)}`,
  codes(batchId: string, { fromSerial, limit }: H6CodeQuery) {
    if (!Number.isSafeInteger(fromSerial) || fromSerial < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error("REQUEST_PARAMETER_INVALID");
    const query = new URLSearchParams({ fromSerial: String(fromSerial), limit: String(limit) });
    return `${h6BatchPath(batchId)}/codes?${query}`;
  },
  plaintext: (id: string, serial: number) => `${h6BatchPath(id)}/codes/${serial}/plaintext`,
  export: (id: string) => `${h6BatchPath(id)}/exports`,
  retry: (id: string) => `${h6BatchPath(id)}/retry`,
  voidBatch: (id: string) => `${h6BatchPath(id)}/void`,
  voidCode: (id: string, serial: number) => `${h6BatchPath(id)}/codes/${serial}/void`,
  claims(filters: H6ClaimQuery) {
    const query = h6Page(filters);
    if (filters.userKey) {
      if (!/^[Uu]?[0-9]{1,19}$/.test(filters.userKey)) throw new Error("REQUEST_PARAMETER_INVALID");
      query.set("userKey", filters.userKey);
    }
    return `/${H6_HEAD}/claims?${query}`;
  },
  trialProducts: `/${H6_HEAD}/trial-products`,
};

/** ST-37。写操作遇到不完整回执时，由调用方按 OP-91 保留原操作。 */
export class H6InvalidResponseError extends Error {
  readonly bodyUnreadable = true;
  constructor() { super("收到的数据不完整，已停止显示。"); }
}
function invalid(): never { throw new H6InvalidResponseError(); }
function object(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value : invalid();
}
function count(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : invalid();
}
function positive(value: unknown) {
  const n = count(value);
  return n > 0 ? n : invalid();
}
function decimal(value: unknown) {
  return typeof value === "string" && /^\d+(?:\.\d{1,12})?$/.test(value) ? value : invalid();
}
function oneOf<T extends string>(value: unknown, options: readonly T[]): T {
  return typeof value === "string" && options.includes(value as T) ? value as T : invalid();
}
function rows<T>(value: unknown, parse: (row: Record<string, unknown>) => T) {
  return Array.isArray(value) ? value.map(item => parse(object(item))) : invalid();
}
function actions<T extends H6Action>(value: unknown, allowed: readonly T[]) {
  return Array.isArray(value) ? value.map(action => oneOf(action, allowed)) : invalid();
}
function optionalText(value: unknown) { return value == null ? null : text(value); }

export function isH6RewardAmount(value: string) {
  return /^\d{1,12}(?:\.\d{1,6})?$/.test(value) && /[1-9]/.test(value);
}

function rewardAmount(value: unknown) {
  if (value == null) return null;
  return typeof value === "string" && isH6RewardAmount(value) ? value : invalid();
}

function rewards(row: Record<string, unknown>) {
  const usdt = rewardAmount(row.usdt);
  const uvt = rewardAmount(row.uvt);
  const tickets = row.tickets == null ? null : positive(row.tickets);
  const productNo = optionalText(row.productNo);
  const productName = optionalText(row.productName);
  const trialDays = row.trialDays == null ? null : positive(row.trialDays);
  if ((productNo === null) !== (trialDays === null) || !(usdt || uvt || tickets || productNo)) invalid();
  return { usdt, uvt, tickets, productNo, productName, trialDays };
}
export type H6Rewards = ReturnType<typeof rewards>;

// 估值合计和每日估算可有 12 位小数，票数合计也是字符串。
export function parseH6Valuation(value: unknown) {
  const v = object(value);
  return {
    directUsdt: decimal(v.directUsdt), dailyEstimateUsdt: decimal(v.dailyEstimateUsdt),
    deviceEstimateUsdt: decimal(v.deviceEstimateUsdt), coverageIncrementUsdt: decimal(v.coverageIncrementUsdt),
    uvt: decimal(v.uvt), tickets: decimal(v.tickets),
  };
}
export type H6Valuation = ReturnType<typeof parseH6Valuation>;

/** GiftCodeQueries.proposal 移除了 actions。只读审批快照不赋予 H6 的操作能力。 */
export function parseH6BatchSnapshot(value: unknown) {
  const row = object(value);
  const total = positive(row.total);
  const generated = count(row.generated);
  const claimed = count(row.claimed);
  const unclaimed = count(row.unclaimed);
  const voided = count(row.voided);
  const expired = count(row.expired);
  const stopped = count(row.stopped);
  if (claimed + unclaimed + voided + expired !== generated || generated + stopped > total) invalid();
  return {
    batchId: text(row.batchId), proposalId: text(row.proposalId), state: oneOf(row.state, H6_BATCH_STATES),
    ...rewards(row), total, perUser: row.perUser === null ? null : positive(row.perUser), validDays: positive(row.validDays),
    generated, claimed, unclaimed, voided, expired, stopped,
    makerId: positive(row.makerId), maker: optionalText(row.maker), submittedAt: text(row.submittedAt),
    checkerId: row.checkerId == null ? null : positive(row.checkerId), checker: optionalText(row.checker),
    approvedAt: optionalText(row.approvedAt), startsAt: optionalText(row.startsAt), endsAt: optionalText(row.endsAt),
    checkResult: row.checkResult == null ? null : oneOf(row.checkResult, ["APPROVED", ...H6_RECHECK_REASONS] as const),
    submittedValue: parseH6Valuation(row.submittedValue),
    checkedValue: row.checkedValue == null ? null : parseH6Valuation(row.checkedValue),
  };
}
export type H6BatchSnapshot = ReturnType<typeof parseH6BatchSnapshot>;

export function parseH6Proposal(value: unknown, proposalId: string) {
  const row = object(value);
  const giftCodeBatch = parseH6BatchSnapshot(row.giftCodeBatch);
  if (row.operationCode !== H6_OPERATION_CODE || giftCodeBatch.proposalId !== proposalId) invalid();
  return { operationCode: H6_OPERATION_CODE, giftCodeBatch } as const;
}
export type H6Proposal = ReturnType<typeof parseH6Proposal>;

/** 批准回包必须同时核对 HTTP 和业务裁决。按单号读取时直接看快照，不套用批准的 HTTP 状态。 */
export function h6ApprovalResult(httpStatus: number, { state, checkResult }: H6BatchSnapshot) {
  if (httpStatus === 200 && checkResult === "APPROVED" && state !== "PENDING" && state !== "REJECTED" && state !== "WITHDRAWN") {
    return "APPROVED";
  }
  if (httpStatus === 503 && state === "PENDING" && checkResult === "GIFT_CODE_COVERAGE_UNAVAILABLE") return "PENDING";
  if (httpStatus === 409 && state === "REJECTED" && H6_REJECT_REASONS.some(reason => reason === checkResult)) return "REJECTED";
  return null;
}

function batch(row: Record<string, unknown>) {
  return { ...parseH6BatchSnapshot(row), actions: actions(row.actions, batchActions) };
}
export type H6Batch = ReturnType<typeof batch>;

function pagination(data: Record<string, unknown>) {
  return { total: count(data.total), pageNum: positive(data.pageNum), pageSize: positive(data.pageSize) };
}

export function parseH6Batches(value: unknown) {
  const data = object(value);
  const g = object(data.groups);
  return {
    items: rows(data.items, batch), ...pagination(data),
    groups: { PENDING: count(g.PENDING), FAILED: count(g.FAILED), ACTIVE: count(g.ACTIVE), ENDED: count(g.ENDED) },
  };
}
export type H6BatchPage = ReturnType<typeof parseH6Batches>;

export function parseH6BatchDetail(value: unknown, batchId: string) {
  const result = batch(object(value));
  return result.batchId === batchId ? result : invalid();
}

function masked(value: unknown) {
  const code = text(value);
  return /^[A-HJKMNP-Z2-9]{4}\*{16}[A-HJKMNP-Z2-9]{4}$/.test(code) ? code : invalid();
}

export function parseH6Codes(value: unknown) {
  return {
    items: rows(object(value).items, row => ({
      serial: positive(row.serial), maskedCode: masked(row.maskedCode), state: oneOf(row.state, H6_CODE_STATES),
      claimedAt: optionalText(row.claimedAt), userCode: optionalText(row.userCode), actions: actions(row.actions, codeActions),
    })),
  };
}
export type H6CodePage = ReturnType<typeof parseH6Codes>;
export type H6Code = H6CodePage["items"][number];

export function parseH6Claims(value: unknown) {
  const data = object(value);
  return {
    ...pagination(data),
    items: rows(data.items, row => ({
      claimId: text(row.claimId), claimedAt: text(row.claimedAt), userCode: text(row.userCode), batchId: text(row.batchId),
      serial: positive(row.serial), maskedCode: masked(row.maskedCode), ...rewards(row),
      usdtStatus: row.usdtStatus == null ? null : oneOf(row.usdtStatus, ["AVAILABLE", "PENDING_REVIEW"]),
      instanceNo: optionalText(row.instanceNo),
      deviceState: row.deviceState == null ? null : oneOf(row.deviceState, ["ACTIVE", "ENDED"]),
      endReason: optionalText(row.endReason), endedAt: optionalText(row.endedAt), endsAt: optionalText(row.endsAt),
    })),
  };
}
export type H6ClaimPage = ReturnType<typeof parseH6Claims>;
export type H6Claim = H6ClaimPage["items"][number];

export function parseH6TrialProducts(value: unknown) {
  return {
    items: rows(object(value).items, row => ({
      productNo: text(row.productNo), name: text(row.name), productType: oneOf(row.productType, ["DEVICE", "SERVER"]),
      dailyUvt: row.dailyUvt == null ? null : decimal(row.dailyUvt), stock: positive(row.stock),
      dailyEstimateUsdt: row.dailyEstimateUsdt == null ? null : decimal(row.dailyEstimateUsdt),
    })),
  };
}
export type H6TrialProduct = ReturnType<typeof parseH6TrialProducts>["items"][number];

export function parseH6Created(value: unknown) {
  const r = object(value);
  return { batchId: text(r.batchId), proposalId: text(r.proposalId) };
}
export function parseH6Plaintext(value: unknown, serial: number) {
  const r = object(value);
  const code = text(r.code);
  if (r.serial !== serial || !/^[A-HJKMNP-Z2-9]{24}$/.test(code)) invalid();
  return { serial, code, recordedAt: optionalText(r.recordedAt) };
}
export function parseH6Retry(value: unknown) {
  const r = object(value);
  if (r.state !== "GENERATING") invalid();
  return { state: r.state, rows: count(r.rows), generated: count(r.generated), recordedAt: optionalText(r.recordedAt) } as const;
}
export function parseH6BatchVoid(value: unknown) {
  const r = object(value);
  if (r.state !== "VOIDED" || r.rows !== r.voided) invalid();
  return { state: r.state, rows: count(r.rows), voided: count(r.voided), stopped: count(r.stopped), recordedAt: optionalText(r.recordedAt) } as const;
}
export function parseH6CodeVoid(value: unknown, serial: number) {
  const r = object(value);
  if (r.serial !== serial || r.state !== "VOIDED" || r.rows !== 1) invalid();
  return { serial, state: r.state, rows: r.rows, recordedAt: optionalText(r.recordedAt) } as const;
}
