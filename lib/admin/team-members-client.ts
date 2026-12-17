import { useAdminAuth } from "@/lib/store/admin-auth";
import { normalizeAuthoritativePage } from "./authoritative-page-contract";
import { parseCustomerPhoneFields, type CustomerPhoneFields } from "./customer-phone";
import { isInvitationCount, parseInvitationCounts, type InvitationCounts } from "./invitation-read-contract";
import {
  fetchC1Invitees, fetchSupportInvitees, INVITEE_PAGE_SIZES,
  type InviteeRecord, type InviteesPage, type InviteesQuery,
} from "./invitees-client";
import { parseSupportListFunds, supportObject, supportQuery, supportRequest, supportWireId, SupportClientError } from "./m-support-client";
import {
  checkTeamSort, invalidTeamResponse as invalid, parseTeamCountsOnly, parseTeamPublication,
  parseTeamRow, parseTeamStats, teamGrowthParams, teamInvitationCounts, teamVersionQuery, type TeamWindow,
  type TeamContext, type TeamCounts, type TeamDirection, type TeamPublication, type TeamRelation,
  type TeamRow, type TeamSort, type TeamStats,
} from "./team-statistics";
import { isUserTimestamp, parseUserPresence, userPresenceLine } from "./user-presence-contract";
import { canReadC1LoginIp, readLastLoginIp, usersRequest, UsersRequestError } from "./user360-client";

import type { CapabilityStatus } from "./support-home-capabilities";

type Scope = "c1" | "support";
export interface TeamMembersQuery extends Omit<InviteesQuery, "relation"> {
  relation: TeamRelation;
  growthCapability?: CapabilityStatus;
  paymentStatus?: "ALL" | "PAID" | "UNPAID";
  keyword?: string;
  layer?: number;
  vRank?: string;
  registeredWithin?: TeamWindow;
  teamWindow?: TeamWindow;
  sortBy?: TeamSort;
  sortDirection?: TeamDirection;
  expectedTeamVersion?: string;
}

export type MemberInviter =
  | { state: "PRESENT"; userNo: string; nickname: string | null; navigable: boolean; customerId?: number }
  | { state: "DELETED"; userNo: string; navigable: false }
  | { state: "NONE" | "UNKNOWN"; navigable: false };

export type TeamMember = InviteeRecord & { inviter?: MemberInviter } & (
  | ({ navigable: true } & TeamRow & CustomerPhoneFields)
  | { navigable: false; teamStats: TeamCounts; teamStatus?: never }
);

export interface TeamMembersPage extends Pick<InviteesPage, "showIp" | "showFunds" | "hasMemberDetails" | "fundsVisibility"> {
  userNo: string;
  nickname: string | null;
  team: TeamPublication;
  teamStats: TeamStats | null;
  invitationCounts?: InvitationCounts;
  relation: TeamRelation;
  status: "AVAILABLE" | "PARTIAL" | "UNAVAILABLE";
  total: number | null;
  pageNum: number;
  pageSize: number;
  records: TeamMember[];
  readAt?: string;
}

/** 两个请求客户端保留各自的原错误，仅在显示边界统一判定。 */
export function teamReadFailure(error: unknown) {
  const status = error instanceof UsersRequestError || error instanceof SupportClientError ? error.status : undefined;
  const code = error instanceof UsersRequestError ? error.code : error instanceof SupportClientError ? error.backendMessage : undefined;
  const apiCode = error instanceof UsersRequestError ? error.businessStatus : error instanceof SupportClientError ? error.apiCode : undefined;
  const effective = status === 200 ? apiCode : status;
  const kind = effective === 409 && code === "TEAM_STATISTICS_CHANGED" ? "changed"
    : effective === 403 && code === "SUPPORT_SCOPE_FORBIDDEN" ? "out-of-scope"
    : effective === 403 && code === "TEAM_READ_FORBIDDEN" ? error instanceof UsersRequestError ? "user-forbidden" : "support-forbidden"
    : effective === 403 && code === "USER_TEAM_READ_FORBIDDEN" ? "user-forbidden"
    : effective === 403 && code === "SUPPORT_TEAM_READ_FORBIDDEN" ? "support-forbidden"
    : effective === 404 && code === "SUPPORT_CUSTOMER_NOT_FOUND" ? "out-of-scope"
    : effective === 404 && code === "USER_NOT_FOUND" ? "user-missing"
    : status === 404 && code === "RESOURCE_NOT_FOUND" ? "route-missing" : "other";
  return { status, apiCode, code, kind } as const;
}

export function supportReadVersionChanged(error: unknown) {
  const { status, apiCode, code } = teamReadFailure(error);
  return (status === 200 ? apiCode : status) === 409
    && ["TEAM_STATISTICS_CHANGED", "SUPPORT_BINDING_SOURCES_CHANGED", "SUPPORT_PAYABLE_VERSION_CHANGED", "SUPPORT_ANALYTICS_QUERY_CHANGED", "SUPPORT_ANALYTICS_VERSION_UNVERIFIABLE"].includes(code ?? "");
}

/** 首页和 M1 的无版本首读：只在指定换版错误时用原条件重读一次。 */
export async function readSupportFirstPage<T>(read: () => Promise<T>, signal: AbortSignal) {
  try { return await read(); }
  catch (error) {
    if (signal.aborted || !supportReadVersionChanged(error)) throw error;
    return read();
  }
}

function nullableText(value: unknown) {
  return typeof value === "string" || value === null ? value : invalid();
}

function userCode(value: unknown) {
  return typeof value === "string" && /^U\d+$/.test(value) ? value : invalid();
}

function customerKey(row: Record<string, unknown>, required: boolean) {
  if (!required) return {};
  if (!isInvitationCount(row.customerId) || !row.customerId) invalid();
  return { customerId: row.customerId };
}

function memberInviter(value: unknown, support: boolean): MemberInviter {
  const row = supportObject(value, "team.inviter");
  const { state, navigable } = row;
  if (typeof navigable !== "boolean") invalid();
  if (state === "PRESENT") {
    return { state, navigable, userNo: userCode(row.userNo), nickname: nullableText(row.nickname), ...customerKey(row, support && navigable) };
  }
  if (navigable) invalid();
  if (state === "DELETED") return { state, navigable, userNo: userCode(row.userNo) };
  if (state === "NONE" || state === "UNKNOWN") return { state, navigable };
  return invalid();
}

function parseMember(value: unknown, support: boolean, query: TeamMembersQuery,
  visibility: TeamMembersPage["fundsVisibility"], readAt: number): TeamMember {
  const row = supportObject(value, "team.member");
  const { layer, navigable, registeredAt, lastLoginAt } = row;
  if (typeof navigable !== "boolean" || !isInvitationCount(layer) || layer < 1
      || (query.relation === "DIRECT" && layer !== 1) || (query.relation === "INDIRECT" && layer < 2)
      || (query.layer !== undefined && layer !== query.layer)) invalid();
  if (registeredAt !== null && (!isUserTimestamp(registeredAt) || registeredAt[10] !== "T")) invalid();
  if (query.registeredWithin && registeredAt === null) invalid();
  if (lastLoginAt !== null && !isUserTimestamp(lastLoginAt)) invalid();
  const userLevel = nullableText(row.userLevel), vRank = nullableText(row.vRank);
  const presence = parseUserPresence(row.presence);
  if (row.presence !== null && !presence) invalid();
  const base = {
    userNo: userCode(row.userNo), nickname: nullableText(row.nickname), status: nullableText(row.status),
    userLevel, vRank, level: `${userLevel || "—"} · ${vRank || "—"}`, layer, registeredAt, lastLoginAt,
    presence, presenceLine: userPresenceLine({ presence }, readAt),
    ...(query.relation === "DIRECT" ? {} : { inviter: memberInviter(row.inviter, support) }),
  };
  if (!navigable) {
    const teamStats = parseTeamCountsOnly(row.teamStats, query.growthCapability);
    return { ...base, navigable, teamStats, invitationCounts: teamInvitationCounts(teamStats), fundsOutOfScope: visibility === "OWN_CUSTOMERS" };
  }
  const team = parseTeamRow(row, query.growthCapability);
  const hasFunds = Object.hasOwn(row, "funds");
  if ((visibility === "ALL" && !hasFunds) || (visibility === "NONE" && hasFunds)) invalid();
  const hasIp = Object.hasOwn(row, "lastLoginIp");
  const lastLoginIp = readLastLoginIp(row.lastLoginIp);
  if (hasIp && (visibility !== "ALL" || (row.lastLoginIp !== null && !lastLoginIp))) invalid();
  return {
    ...base, navigable, ...customerKey(row, support), ...team, invitationCounts: teamInvitationCounts(team.teamStats),
    ...parseCustomerPhoneFields(row), ...(hasIp ? { lastLoginIp } : {}),
    fundsOutOfScope: visibility === "OWN_CUSTOMERS" && !hasFunds,
    ...(hasFunds ? { funds: parseSupportListFunds(row.funds, true) } : {}),
  };
}

function parseMembersPage(value: unknown, query: TeamMembersQuery, support: boolean): TeamMembersPage {
  const row = supportObject(value, "team.members");
  const { relation, pageNum, pageSize } = query;
  const { status, total, records, readAt, fundsVisibility } = row;
  if (row.relation !== relation || row.pageNum !== pageNum || row.pageSize !== pageSize || !Array.isArray(records)) invalid();
  const team = parseTeamPublication(row, query.expectedTeamVersion, true);
  const teamStats = row.teamStats === null ? null : parseTeamStats(row.teamStats, query.growthCapability);
  if ((team.mode === "NO_STATS" || team.teamStatus === "PENDING") !== (teamStats === null)) invalid();
  const root = { team, teamStats, userNo: userCode(row.userNo), nickname: nullableText(row.nickname), relation, pageNum, pageSize };
  if (status === "UNAVAILABLE") {
    if (total !== null || records.length || (teamStats && !teamStats.reason)) invalid();
    return {
      ...root, status, total, records: [], hasMemberDetails: false, fundsVisibility: "NONE", showFunds: false, showIp: false,
      ...(team.mode === "NO_STATS" ? { invitationCounts: parseInvitationCounts(row.invitationCounts) } : {}),
    };
  }
  if ((status !== "AVAILABLE" && status !== "PARTIAL") || !teamStats || teamStats.reason || !isInvitationCount(total)) invalid();
  // 完整、同范围才对平。部分只给已读数，不拿它替换根的统计。单层另由分析接口核对。
  if (query.registeredWithin && !query.keyword && !query.vRank && (!query.paymentStatus || query.paymentStatus === "ALL")
      && query.layer === undefined && relation !== "INDIRECT") {
    const groups = teamStats.growth?.[query.registeredWithin];
    const expected = groups?.[relation === "ALL" ? "total" : "direct"].count.value;
    if (expected != null && (total > expected || (status === "AVAILABLE" && total !== expected))) invalid();
  }
  if (!isUserTimestamp(readAt) || !readAt.endsWith("Z")) invalid();
  if (fundsVisibility !== "NONE" && fundsVisibility !== "OWN_CUSTOMERS" && !(fundsVisibility === "ALL" && !support)) invalid();
  const page = normalizeAuthoritativePage(row, pageNum, pageSize);
  const at = Date.parse(readAt);
  const members = page.records.map(item => parseMember(item, support, query, fundsVisibility, at));
  return {
    ...root, readAt, status, total, records: members, hasMemberDetails: true, fundsVisibility, showFunds: fundsVisibility !== "NONE",
    showIp: canReadC1LoginIp(useAdminAuth.getState().session?.role) && members.some(member => Object.hasOwn(member, "lastLoginIp")),
  };
}

function memberSearch(query: TeamMembersQuery) {
  const { relation, pageNum, pageSize, paymentStatus = "ALL", layer, expectedTeamVersion, sortBy = "DEFAULT", sortDirection = "ASC" } = query;
  const vRank = query.vRank?.trim() || undefined;
  if (!["DIRECT", "INDIRECT", "ALL"].includes(relation) || !["ALL", "PAID", "UNPAID"].includes(paymentStatus)
      || !Number.isInteger(pageNum) || pageNum < 1 || pageNum > 2147483647 || !INVITEE_PAGE_SIZES.includes(pageSize)
      || (vRank !== undefined && !/^V[0-8]$/.test(vRank))
      || (layer !== undefined && (!Number.isInteger(layer) || layer > 2147483647 || relation === "DIRECT" || layer < (relation === "ALL" ? 1 : 2)))) {
    throw new Error("INVITEE_QUERY_INVALID");
  }
  checkTeamSort(sortBy, sortDirection);
  return supportQuery({ relation, paymentStatus, keyword: query.keyword?.trim(), layer, vRank, sortBy, sortDirection, pageNum, pageSize, expectedTeamVersion,
    ...teamGrowthParams(query.growthCapability, sortBy, query.teamWindow, query.registeredWithin) });
}

export async function fetchTeamMembers(scope: Scope, targetId: string, query: TeamMembersQuery) {
  const search = memberSearch(query);
  const init = { signal: query.signal };
  if (scope === "support") {
    const id = supportWireId(targetId, "team.customerId");
    return supportRequest(`/support-workbench/customers/${id}/team-members${search}`, value => parseMembersPage(value, query, true), init);
  }
  const path = `/profiles/${encodeURIComponent(targetId)}/team-members${search}`;
  return parseMembersPage(await usersRequest<unknown>(path, init), query, false);
}

/** 分析页独立读取二期名单。深页没有版本时先取同条件首页，只交付目标页或不可用状态。 */
export async function fetchTeamMembersAtPage(scope: Scope, targetId: string, query: TeamMembersQuery,
  onVersion?: (userNo: string, team: TeamPublication) => void) {
  const first = !query.expectedTeamVersion && query.pageNum > 1
    ? await fetchTeamMembers(scope, targetId, { ...query, pageNum: 1 }) : null;
  if (first?.status === "UNAVAILABLE") return first;
  if (first) {
    query.signal?.throwIfAborted();
    onVersion?.(first.userNo, first.team);
  }
  const page = await fetchTeamMembers(scope, targetId, first ? { ...query, ...teamVersionQuery(first.team) } : query);
  if (first && (first.userNo !== page.userNo || first.team.teamAsOf !== page.team.teamAsOf)) invalid();
  return page;
}

/** 从列表打开时由列表决定版本。未接二期的调用方保持一期，不把有版本的名单降级。 */
export async function fetchInviteesForTeam(scope: Scope, targetId: string, query: TeamMembersQuery, team?: TeamContext) {
  if (team?.mode === "NO_ACCESS") throw new Error(scope === "c1" ? "USER_TEAM_READ_FORBIDDEN" : "SUPPORT_TEAM_READ_FORBIDDEN");
  if (team?.mode === "PUBLISHED") return fetchTeamMembers(scope, targetId, { ...query, ...teamVersionQuery(team) });
  if (query.relation === "ALL") throw new Error("INVITEE_QUERY_INVALID");
  const legacy: InviteesQuery = { relation: query.relation, pageNum: query.pageNum, pageSize: query.pageSize, signal: query.signal };
  return scope === "c1" ? fetchC1Invitees(targetId, legacy) : fetchSupportInvitees(targetId, legacy);
}
