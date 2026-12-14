/**
 * 邀请人数与分页名单客户端占位（契约：invite-counts-pager/_contract.md）。
 *
 * 待接线：
 * 1. 本文件当前仅提供类型契约与最小占位读取；Codex 接线时替换为正式请求封装、错误字典映射与严格回包校验。
 * 2. C1 列表行 `invitationCounts` 待 Codex 在 `lib/admin/user360-client.ts` 的 `fetchUserProfilesPage` 中正式解析校验。
 * 3. M1「我的客户」列表行 `invitationCounts` 待 Codex 在 `lib/admin/m-support-client.ts` 的 `customer()` 中正式解析透传。
 * 4. C1 名单代理路径 `/api/admin/users/profiles/{userKey}/invitees` 待 Codex 在 `app/api/admin/users/[...path]/route.ts` 的 `isC1ReadPath` 中放行。
 */

export type InvitationCountsStatus = "AVAILABLE" | "PARTIAL" | "UNKNOWN" | "FAILED";

export interface InvitationCounts {
  status: InvitationCountsStatus;
  direct: number | null;
  indirect: number | null;
  reasons: readonly string[];
}

export type InviteeRelation = "DIRECT" | "INDIRECT";

export const INVITEE_PAGE_SIZES = [20, 50, 100] as const;
export type InviteePageSize = (typeof INVITEE_PAGE_SIZES)[number];
export const DEFAULT_INVITEE_PAGE_SIZE: InviteePageSize = 20;

export interface InviteeRecord {
  userNo: string;
  nickname: string | null;
  layer: number;
  registeredAt: string | null;
  status: string | null;
  /** 仅客服接口且 navigable=true 时返回；C1 接口不带该字段。 */
  customerId?: number | string | null;
  navigable: boolean;
}

export interface InviteesPage {
  relation: InviteeRelation;
  status: InvitationCountsStatus;
  reasons: readonly string[];
  /** status=FAILED 时为 null；PARTIAL 时为读到的条数。 */
  total: number | null;
  pageNum: number;
  pageSize: number;
  records: readonly InviteeRecord[];
}

export interface InviteesQuery {
  relation: InviteeRelation;
  pageNum: number;
  pageSize: InviteePageSize;
  signal?: AbortSignal;
}

export class InviteesRequestError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "InviteesRequestError";
    this.status = status;
    this.code = code;
  }
}

export function isSupportTeamReadForbidden(error: unknown): boolean {
  return (
    error instanceof InviteesRequestError
    && error.status === 403
    && (error.code === "SUPPORT_TEAM_READ_FORBIDDEN" || error.message.includes("SUPPORT_TEAM_READ_FORBIDDEN"))
  );
}

const COUNT_STATUSES: readonly InvitationCountsStatus[] = ["AVAILABLE", "PARTIAL", "UNKNOWN", "FAILED"];

function nonNegInt(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/**
 * 待接线：从列表行读取可选的 `invitationCounts`。
 * C1 与 M1「我的客户」在正式客户端校验接入前，用此函数安全读取契约字段，不改现有请求逻辑。
 */
export function readInvitationCounts(row: unknown): InvitationCounts | undefined {
  if (!row || typeof row !== "object") return undefined;
  const raw = (row as Record<string, unknown>).invitationCounts;
  if (raw === undefined || raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const status = COUNT_STATUSES.find((item) => item === obj.status);
  if (!status) return { status: "FAILED", direct: null, indirect: null, reasons: ["INVALID_ROW"] };
  const reasons = Array.isArray(obj.reasons) ? obj.reasons.filter((item): item is string => typeof item === "string") : [];
  if (status !== "AVAILABLE") {
    return { status, direct: null, indirect: null, reasons };
  }
  const direct = nonNegInt(obj.direct);
  const indirect = nonNegInt(obj.indirect);
  if (direct === null || indirect === null) {
    return { status: "FAILED", direct: null, indirect: null, reasons: ["INVALID_ROW"] };
  }
  return { status, direct, indirect, reasons };
}

function unwrapEnvelope(body: unknown): unknown {
  if (body && typeof body === "object" && !Array.isArray(body) && "data" in body && "code" in body) {
    return (body as { data: unknown }).data;
  }
  return body;
}

function parseInviteesPage(raw: unknown, fallback: InviteesQuery): InviteesPage {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new InviteesRequestError(502, "收到的数据不完整，已停止显示");
  }
  const obj = raw as Record<string, unknown>;
  const status = COUNT_STATUSES.find((item) => item === obj.status);
  if (!status) {
    throw new InviteesRequestError(502, "收到的数据不完整，已停止显示");
  }
  const relation: InviteeRelation = obj.relation === "DIRECT" || obj.relation === "INDIRECT" ? obj.relation : fallback.relation;
  const reasons = Array.isArray(obj.reasons) ? obj.reasons.filter((item): item is string => typeof item === "string") : [];
  const total = obj.total === null ? null : nonNegInt(obj.total);
  const pageNum = nonNegInt(obj.pageNum) ?? fallback.pageNum;
  const pageSize = nonNegInt(obj.pageSize) ?? fallback.pageSize;
  const rawRecords = Array.isArray(obj.records) ? obj.records : [];
  const records: InviteeRecord[] = rawRecords.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const item = entry as Record<string, unknown>;
    const userNo = typeof item.userNo === "string" ? item.userNo.trim() : "";
    if (!userNo) return [];
    const nickname = typeof item.nickname === "string" ? item.nickname : null;
    const layer = typeof item.layer === "number" && Number.isSafeInteger(item.layer) && item.layer >= 1 ? item.layer : relation === "DIRECT" ? 1 : 2;
    const registeredAt = typeof item.registeredAt === "string" ? item.registeredAt : null;
    const accountStatus = typeof item.status === "string" ? item.status : null;
    const navigable = item.navigable === true;
    const customerId = (typeof item.customerId === "number" || typeof item.customerId === "string") ? item.customerId : undefined;
    return [{ userNo, nickname, layer, registeredAt, status: accountStatus, navigable, ...(customerId !== undefined ? { customerId } : {}) }];
  });
  return { relation, status, reasons, total, pageNum, pageSize, records };
}

async function requestInvitees(url: string, query: InviteesQuery): Promise<InviteesPage> {
  const params = new URLSearchParams({
    relation: query.relation,
    pageNum: String(query.pageNum),
    pageSize: String(query.pageSize),
  });
  const response = await fetch(`${url}?${params.toString()}`, {
    method: "GET",
    cache: "no-store",
    credentials: "include",
    signal: query.signal,
  });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const message = body && typeof body === "object" && "message" in body && typeof (body as { message?: unknown }).message === "string"
    ? String((body as { message: string }).message)
    : "";
  const code = body && typeof body === "object" && "errorCode" in body && typeof (body as { errorCode?: unknown }).errorCode === "string"
    ? String((body as { errorCode: string }).errorCode)
    : message || undefined;
  if (!response.ok) {
    throw new InviteesRequestError(response.status, message || `HTTP ${response.status}`, code);
  }
  if (body && typeof body === "object" && "code" in body && typeof (body as { code?: unknown }).code === "number" && (body as { code: number }).code !== 0 && (body as { code: number }).code !== 200) {
    throw new InviteesRequestError((body as { code: number }).code, message || "REQUEST_FAILED", code);
  }
  return parseInviteesPage(unwrapEnvelope(body), query);
}

/** 待接线：C1 邀请分页名单读取占位（正式接入由 Codex 补齐代理放行、401 会话失效与错误映射）。 */
export function fetchC1Invitees(userKey: string, query: InviteesQuery): Promise<InviteesPage> {
  return requestInvitees(`/api/admin/users/profiles/${encodeURIComponent(userKey)}/invitees`, query);
}

/** 待接线：客服工作台邀请分页名单读取占位（正式接入由 Codex 补齐 401 会话失效、权限校验与严格契约解析）。 */
export function fetchSupportInvitees(customerId: string | number, query: InviteesQuery): Promise<InviteesPage> {
  return requestInvitees(`/api/admin/content/support-workbench/customers/${encodeURIComponent(String(customerId))}/invitees`, query);
}
