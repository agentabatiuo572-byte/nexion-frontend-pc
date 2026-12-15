import { useAdminAuth, type AdminSession } from "@/lib/store/admin-auth";
import { parseBusinessTime } from "./business-time";
import { isInvitationCount, parseInvitationCounts, parseInvitationCoverage, type InvitationCounts, type InvitationCountsStatus } from "./invitation-read-contract";
import { LIST_FUND_LEAVES, type SupportListFunds } from "./support-funds";
import { isUserTimestamp, parseUserPresence, userPresenceLine, type UserPresence, type UserPresenceLine } from "./user-presence-contract";
import { parseSupportListFunds, parseSupportId, supportObject, supportRequest, SupportClientError, isSupportSessionExpired } from "./m-support-client";
import { canReadC1LoginIp, readLastLoginIp, usersRequest, usersErrorStatus, UsersRequestError } from "./user360-client";
import { isAdminAuthFailure, resetAdminSession } from "./auth-session";

export type { InvitationCounts, InvitationCountsStatus } from "./invitation-read-contract";

export function canReadSupportTeam(session: AdminSession | null) {
  return session?.role === "super" || session?.role === "superadmin" || !!session?.authorities.includes("service_customer_team_read");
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
  /** 旧名单省略整组新字段；新版允许部分字段显式为 null。 */
  userLevel?: string | null;
  vRank?: string | null;
  level: string;
  funds?: SupportListFunds;
  fundsOutOfScope: boolean;
  lastLoginAt?: string | null;
  lastLoginIp?: string | null;
  presence?: UserPresence | null;
  presenceLine?: UserPresenceLine;
  invitationCounts?: InvitationCounts;
}

type FundsVisibility = "ALL" | "OWN_CUSTOMERS" | "NONE";

export interface InviteesPage {
  hasMemberDetails: boolean;
  fundsVisibility: FundsVisibility;
  showFunds: boolean;
  showIp: boolean;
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

export function inviteesDenial(error: unknown): "session" | "support-team" | "generic" | undefined {
  if (error instanceof SupportClientError) {
    if (isSupportSessionExpired(error)) return "session";
    if ((error.status === 200 ? error.apiCode : error.status) === 403) {
      return error.backendMessage === "SUPPORT_TEAM_READ_FORBIDDEN" ? "support-team" : "generic";
    }
  }
  if (error instanceof UsersRequestError) {
    if (isAdminAuthFailure(usersErrorStatus(error) ?? error.status, error.code)) {
      resetAdminSession();
      return "session";
    }
    if (usersErrorStatus(error) === 403) return "generic";
  }
}

function invalid(): never {
  throw new Error("INVITATION_RESPONSE_INVALID");
}

function nullableText(value: unknown) {
  if (value === null || typeof value === "string") return value;
  return invalid();
}

function parseInviteeFunds(value: unknown): SupportListFunds {
  const row = supportObject(value, "invitees.funds");
  // 共享解析器会把格式异常也降级为 ERROR，名单须先核实是否为真实的整批读取失败。
  if (row.status === "ERROR") {
    if (row.evaluatedAt !== null || row.usdtAvailable !== null || row.uvtAvailable !== null
        || row.deposit !== null || row.withdrawal !== null || row.unfinished !== null) invalid();
    const statuses = supportObject(row.fieldStatuses, "invitees.funds.fieldStatuses");
    const reasons = supportObject(row.reasons, "invitees.funds.reasons");
    const paths = Object.keys(LIST_FUND_LEAVES);
    if (Object.keys(statuses).length !== paths.length || Object.keys(reasons).length !== paths.length
        || paths.some(path => statuses[path] !== "ERROR" || reasons[path] !== "READ_FAILED")) invalid();
  }
  const funds = parseSupportListFunds(row, true);
  if (funds.status !== row.status) invalid();
  return funds;
}

function parseInviteesPage(raw: unknown, query: InviteesQuery, support: boolean): InviteesPage {
  const row = supportObject(raw, "invitees");
  const { relation, pageNum, pageSize } = query;
  const { status, reasons } = parseInvitationCoverage(row);
  const { total, records } = row;
  if (row.relation !== relation || row.pageNum !== pageNum || row.pageSize !== pageSize
      || !Array.isArray(records) || records.length > pageSize) invalid();
  if (status === "FAILED" || status === "UNKNOWN") {
    if (total !== null || (status === "FAILED" && records.length)) invalid();
  } else if (!isInvitationCount(total) || records.length !== Math.min(pageSize, Math.max(0, total - (pageNum - 1) * pageSize))) {
    invalid();
  }
  const hasMemberDetails = Object.hasOwn(row, "fundsVisibility");
  const fundsVisibility = hasMemberDetails ? row.fundsVisibility : "NONE";
  if (fundsVisibility !== "ALL" && fundsVisibility !== "OWN_CUSTOMERS" && fundsVisibility !== "NONE") invalid();
  if (support && fundsVisibility === "ALL") invalid();

  const readAt = Date.now();
  const members = records.map((entry): InviteeRecord => {
    const item = supportObject(entry, "invitees.record");
    const { userNo, layer, navigable } = item;
    if (typeof userNo !== "string" || !userNo.trim() || typeof navigable !== "boolean"
        || !isInvitationCount(layer) || (relation === "DIRECT" ? layer !== 1 : layer < 2)) invalid();
    const registeredAt = nullableText(item.registeredAt);
    if (registeredAt !== null && !Number.isFinite(parseBusinessTime(registeredAt))) invalid();
    if (Object.hasOwn(item, "customerId") !== (support && navigable)) invalid();
    const member = {
      userNo, layer, navigable, registeredAt, nickname: nullableText(item.nickname), status: nullableText(item.status),
      ...(support && navigable ? { customerId: parseSupportId(item.customerId, "invitees.customerId") } : {}),
    };
    if (!hasMemberDetails) return { ...member, level: "—", fundsOutOfScope: false };

    // 主管可打开组内客户资料，但只有本人名下客户带资金。
    const hasFunds = Object.hasOwn(item, "funds");
    if ((fundsVisibility === "ALL" && !hasFunds) || (fundsVisibility === "NONE" && hasFunds)
        || (fundsVisibility === "OWN_CUSTOMERS" && hasFunds && !navigable)) invalid();
    const fundsOutOfScope = fundsVisibility === "OWN_CUSTOMERS" && !hasFunds;
    const funds = hasFunds ? parseInviteeFunds(item.funds) : undefined;

    const userLevel = nullableText(item.userLevel);
    const vRank = nullableText(item.vRank);
    const { lastLoginAt } = item;
    if (lastLoginAt !== null && !isUserTimestamp(lastLoginAt)) invalid();
    const hasIp = Object.hasOwn(item, "lastLoginIp");
    const lastLoginIp = readLastLoginIp(item.lastLoginIp);
    if (hasIp && (fundsVisibility !== "ALL" || (item.lastLoginIp !== null && !lastLoginIp))) invalid();
    const presence = parseUserPresence(item.presence);
    if (item.presence !== null && !presence) invalid();
    return {
      ...member, userLevel, vRank, level: `${userLevel || "—"} · ${vRank || "—"}`,
      fundsOutOfScope, ...(funds ? { funds } : {}),
      lastLoginAt, ...(hasIp ? { lastLoginIp } : {}),
      presence, presenceLine: userPresenceLine({ robot: false, presence }, readAt),
      invitationCounts: parseInvitationCounts(item.invitationCounts),
    };
  });
  return {
    relation, status, reasons, total, pageNum, pageSize, records: members,
    hasMemberDetails, fundsVisibility, showFunds: fundsVisibility !== "NONE",
    showIp: canReadC1LoginIp(useAdminAuth.getState().session?.role) && members.some(member => Object.hasOwn(member, "lastLoginIp")),
  };
}

function inviteesQuery({ relation, pageNum, pageSize }: InviteesQuery) {
  if (!["DIRECT", "INDIRECT"].includes(relation) || !Number.isSafeInteger(pageNum) || pageNum < 1
      || !INVITEE_PAGE_SIZES.includes(pageSize)) throw new Error("INVITEE_QUERY_INVALID");
  return new URLSearchParams({ relation, pageNum: String(pageNum), pageSize: String(pageSize) });
}

export async function fetchC1Invitees(userKey: string, query: InviteesQuery): Promise<InviteesPage> {
  const path = `/profiles/${encodeURIComponent(userKey)}/invitees?${inviteesQuery(query)}`;
  return parseInviteesPage(await usersRequest<unknown>(path, { signal: query.signal }), query, false);
}

export async function fetchSupportInvitees(customerId: string | number, query: InviteesQuery): Promise<InviteesPage> {
  const id = parseSupportId(customerId, "customerId");
  return supportRequest(`/support-workbench/customers/${id}/invitees?${inviteesQuery(query)}`,
    value => parseInviteesPage(value, query, true), { signal: query.signal });
}
