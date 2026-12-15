import { isInvitationCount, type InvitationCounts } from "./invitation-read-contract";
import { isUserTimestamp } from "./user-presence-contract";

export const TEAM_SORTS = ["DEFAULT", "TEAM_COUNT", "TEAM_PAID_COUNT", "TEAM_AMOUNT_USDT", "DIRECT_PAID_COUNT"] as const;
export type TeamSort = typeof TEAM_SORTS[number];
export type TeamDirection = "ASC" | "DESC";
export type TeamRelation = "ALL" | "DIRECT" | "INDIRECT";

export type TeamPublication =
  | { mode: "NO_STATS"; teamStatus: "UNAVAILABLE"; teamVersion: null; teamAsOf: null; teamLastUpdateFailed: boolean }
  | { mode: "PUBLISHED"; teamStatus: "READY" | "FAILED" | "DELAYED" | "PENDING"; teamVersion: string; teamAsOf: string; teamLastUpdateFailed: boolean };
export type TeamContext = TeamPublication | { mode: "LEGACY" | "NO_ACCESS" };

export function teamVersionQuery(team?: TeamContext) {
  return team?.mode === "PUBLISHED" ? { expectedTeamVersion: team.teamVersion } : {};
}

export function checkTeamSort(sort: TeamSort, direction: TeamDirection) {
  if (!TEAM_SORTS.includes(sort) || (direction !== "ASC" && direction !== "DESC")) throw new Error("TEAM_SORT_INVALID");
}

type RelationFailure = "CYCLE" | "ENVIRONMENT_CONFLICT" | "UNKNOWN_ENVIRONMENT";
export interface TeamGroup {
  count?: number;
  paidCount?: number;
  orderCount?: number;
  amountUsdt?: string;
  reason?: RelationFailure | "MEMBER_PAYMENT_UNKNOWN" | "REFUND_AMOUNT_UNKNOWN";
}
export interface TeamPayment {
  status: "PAID" | "UNPAID" | "UNKNOWN";
  orderCount: number | null;
  amountUsdt: string | null;
  firstPaidAt: string | null;
  reason: "ORDER_READ_INCOMPLETE" | "REFUND_AMOUNT_UNKNOWN" | null;
  firstPaidReason: "FIRST_PAYMENT_UNKNOWN" | "NO_VALID_PAID_ORDER" | null;
}
export interface TeamCounts {
  direct: TeamGroup;
  indirect: TeamGroup;
  total: TeamGroup;
}
export interface TeamStats extends TeamCounts {
  payment: TeamPayment;
  firstSeven: TeamGroup;
  beyondSeven: TeamGroup;
  levels: TeamGroup[];
  maxDepth?: number;
  reason?: RelationFailure;
}
export interface TeamRow {
  teamStatus?: "READY" | "PENDING" | "UNAVAILABLE";
  teamStats?: TeamStats | null;
}

type Row = Record<string, unknown>;
export function invalidTeamResponse(): never {
  throw new Error("INVITATION_RESPONSE_INVALID");
}

function object(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalidTeamResponse();
  return value as Row;
}

function wallTime(value: unknown): value is string {
  return isUserTimestamp(value) && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value);
}

export function parseTeamPublication(row: Row, expected?: string, memberPage = false): TeamPublication {
  const { teamVersion, teamStatus, teamAsOf, teamLastUpdateFailed } = row;
  if (typeof teamLastUpdateFailed !== "boolean" || (expected !== undefined && teamVersion !== expected)) invalidTeamResponse();
  if (teamVersion === null && teamAsOf === null && teamStatus === "UNAVAILABLE") {
    return { mode: "NO_STATS", teamVersion, teamStatus, teamAsOf, teamLastUpdateFailed };
  }
  if (typeof teamVersion !== "string" || !teamVersion.trim() || !wallTime(teamAsOf)
      || (teamStatus !== "READY" && teamStatus !== "DELAYED" && teamStatus !== "FAILED"
        && !(memberPage && teamStatus === "PENDING"))) invalidTeamResponse();
  return { mode: "PUBLISHED", teamVersion, teamStatus, teamAsOf, teamLastUpdateFailed };
}

export function parseTeamContext(row: Row, expected?: string): TeamContext {
  const keys = ["teamVersion", "teamAsOf", "teamStatus", "teamLastUpdateFailed"];
  return keys.some(key => Object.hasOwn(row, key)) ? parseTeamPublication(row, expected) : { mode: "NO_ACCESS" };
}

function amount(value: unknown): value is string {
  return typeof value === "string" && /^\d+(?:\.\d+)?(?:[Ee][+-]?\d{1,3})?$/.test(value);
}

function parsePayment(value: unknown): TeamPayment {
  const { status, orderCount, amountUsdt, firstPaidAt, reason, firstPaidReason } = object(value);
  if (status !== "UNPAID" && status !== "PAID" && status !== "UNKNOWN") invalidTeamResponse();
  if (reason !== null && reason !== "ORDER_READ_INCOMPLETE" && reason !== "REFUND_AMOUNT_UNKNOWN") invalidTeamResponse();
  if (firstPaidReason !== null && firstPaidReason !== "FIRST_PAYMENT_UNKNOWN" && firstPaidReason !== "NO_VALID_PAID_ORDER") invalidTeamResponse();
  if (orderCount !== null && !isInvitationCount(orderCount)) invalidTeamResponse();
  if (amountUsdt !== null && !amount(amountUsdt)) invalidTeamResponse();
  if (firstPaidAt !== null && !wallTime(firstPaidAt)) invalidTeamResponse();
  if (reason ? orderCount !== null || amountUsdt !== null : orderCount === null || amountUsdt === null) invalidTeamResponse();
  if ((firstPaidAt === null) !== (firstPaidReason !== null)) invalidTeamResponse();
  if (status === "UNKNOWN" && (!reason || firstPaidReason !== "FIRST_PAYMENT_UNKNOWN")) invalidTeamResponse();
  if (status === "UNPAID" && (orderCount !== 0 || !amountUsdt || !/^0+(?:\.0+)?$/.test(amountUsdt)
      || firstPaidReason !== "NO_VALID_PAID_ORDER")) invalidTeamResponse();
  if (status === "PAID" && (reason === "ORDER_READ_INCOMPLETE" || firstPaidReason === "NO_VALID_PAID_ORDER"
      || orderCount === 0 || (amountUsdt !== null && !/[1-9]/.test(amountUsdt.split(/[Ee]/)[0])))) invalidTeamResponse();
  return { status, orderCount, amountUsdt, firstPaidAt, reason, firstPaidReason };
}

function parseGroup(value: unknown, failure?: RelationFailure): TeamGroup {
  const { count, paidCount, orderCount, amountUsdt, reason } = object(value);
  if (failure) {
    if (reason !== failure || count !== undefined || paidCount !== undefined || orderCount !== undefined || amountUsdt !== undefined) invalidTeamResponse();
    return { reason: failure };
  }
  if (!isInvitationCount(count)) invalidTeamResponse();
  if (reason === "MEMBER_PAYMENT_UNKNOWN" && paidCount === undefined && orderCount === undefined && amountUsdt === undefined) return { count, reason };
  if (!isInvitationCount(paidCount) || paidCount > count) invalidTeamResponse();
  if (reason === "REFUND_AMOUNT_UNKNOWN" && orderCount === undefined && amountUsdt === undefined) return { count, paidCount, reason };
  if (reason !== undefined || !isInvitationCount(orderCount) || orderCount < paidCount || !amount(amountUsdt)) invalidTeamResponse();
  return { count, paidCount, orderCount, amountUsdt };
}

export function parseTeamStats(value: unknown): TeamStats {
  const row = object(value);
  const { reason, levels, maxDepth } = row;
  if (reason !== undefined && reason !== "CYCLE" && reason !== "ENVIRONMENT_CONFLICT" && reason !== "UNKNOWN_ENVIRONMENT") invalidTeamResponse();
  if (!Array.isArray(levels) || levels.length !== 7) invalidTeamResponse();
  const direct = parseGroup(row.direct, reason);
  const indirect = parseGroup(row.indirect, reason);
  const total = parseGroup(row.total, reason);
  if (total.count !== undefined && total.count !== direct.count! + indirect.count!) invalidTeamResponse();
  if (maxDepth !== undefined && (!isInvitationCount(maxDepth) || maxDepth < 1)) invalidTeamResponse();
  if (Boolean(total.count) !== (maxDepth !== undefined)) invalidTeamResponse();
  return {
    direct, indirect, total, payment: parsePayment(row.payment),
    firstSeven: parseGroup(row.firstSeven, reason), beyondSeven: parseGroup(row.beyondSeven, reason),
    levels: levels.map(group => parseGroup(group, reason)), reason, maxDepth,
  };
}

// 范围外成员只读三个 count，不进入付款、层级、原因等字段的解析。
export function parseTeamCountsOnly(value: unknown): TeamCounts {
  const row = object(value);
  const read = (group: unknown) => {
    const { count } = object(group);
    if (!isInvitationCount(count)) invalidTeamResponse();
    return { count };
  };
  const direct = read(row.direct), indirect = read(row.indirect), total = read(row.total);
  if (direct.count + indirect.count !== total.count) invalidTeamResponse();
  return { direct, indirect, total };
}

export function parseTeamRow(row: Row): TeamRow {
  const { teamStatus } = row;
  if (teamStatus === "PENDING" && row.teamStats === null) return { teamStatus, teamStats: null };
  if (teamStatus !== "READY" && teamStatus !== "UNAVAILABLE") invalidTeamResponse();
  const teamStats = parseTeamStats(row.teamStats);
  if ((teamStatus === "UNAVAILABLE") !== !!teamStats.reason) invalidTeamResponse();
  return { teamStatus, teamStats };
}

// 现有两行人数格只消费这两个确数。旧接口与无首版仍直接使用原 invitationCounts。
export function teamInvitationCounts(stats?: TeamCounts | null): InvitationCounts | undefined {
  if (stats?.direct.count === undefined || stats.indirect.count === undefined) return undefined;
  return { status: "AVAILABLE", direct: stats.direct.count, indirect: stats.indirect.count, reasons: [] };
}
