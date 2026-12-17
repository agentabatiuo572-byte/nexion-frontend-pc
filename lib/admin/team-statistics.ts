import { isInvitationCount, type InvitationCounts } from "./invitation-read-contract";
import { isUserTimestamp } from "./user-presence-contract";
import type { CapabilityStatus } from "./support-home-capabilities";
import { compareDecimal } from "./f1-rank-benefit";

// 两窗同属 teamVersion / teamAsOf，业务日边界只由发布端计算。
export const TEAM_WINDOWS = ["7d", "30d"] as const;
export type TeamWindow = typeof TEAM_WINDOWS[number];
export const DEFAULT_TEAM_WINDOW: TeamWindow = "7d";
export function isTeamWindow(value: unknown): value is TeamWindow {
  return value === "7d" || value === "30d";
}

const cumulativeSorts = ["DEFAULT", "TEAM_COUNT", "TEAM_PAID_COUNT", "TEAM_AMOUNT_USDT", "DIRECT_PAID_COUNT"] as const;
export const TEAM_GROWTH_SORTS = ["RECENT_TEAM_COUNT", "RECENT_TEAM_PAID_COUNT", "RECENT_TEAM_AMOUNT_USDT"] as const;
export type TeamSort = typeof cumulativeSorts[number] | typeof TEAM_GROWTH_SORTS[number];
export function teamSorts(growth: boolean): readonly TeamSort[] {
  return growth ? [...cumulativeSorts, ...TEAM_GROWTH_SORTS] : cumulativeSorts;
}

export function teamGrowthParams(capability: CapabilityStatus | undefined, sort?: TeamSort, teamWindow: TeamWindow = DEFAULT_TEAM_WINDOW, registeredWithin?: TeamWindow): {
  includeTeamGrowth?: "true"; teamWindow?: TeamWindow; registeredWithin?: TeamWindow;
} {
  if (capability !== "supported") {
    if (registeredWithin || TEAM_GROWTH_SORTS.some(key => key === sort)) throw new Error("TEAM_SORT_INVALID");
    return {};
  }
  if (!isTeamWindow(teamWindow) || (registeredWithin !== undefined && !isTeamWindow(registeredWithin))) throw new Error("INVITEE_QUERY_INVALID");
  return {
    includeTeamGrowth: "true",
    ...(TEAM_GROWTH_SORTS.some(key => key === sort) ? { teamWindow } : {}),
    ...(registeredWithin ? { registeredWithin } : {}),
  };
}

export type TeamDirection = "ASC" | "DESC";
export type TeamRelation = "ALL" | "DIRECT" | "INDIRECT";

export type TeamPublication =
  | { mode: "NO_STATS"; teamStatus: "UNAVAILABLE"; teamVersion: null; teamAsOf: null; teamLastUpdateFailed: boolean }
  | { mode: "PUBLISHED"; growthCapability?: CapabilityStatus; teamStatus: "READY" | "FAILED" | "DELAYED" | "PENDING"; teamVersion: string; teamAsOf: string; teamLastUpdateFailed: boolean };
export type TeamContext = TeamPublication | { mode: "LEGACY" | "NO_ACCESS" };

export function teamVersionQuery(team?: TeamContext) {
  return team?.mode === "PUBLISHED" ? { expectedTeamVersion: team.teamVersion } : {};
}

export function checkTeamSort(sort: TeamSort, direction: TeamDirection) {
  if (!teamSorts(true).includes(sort) || (direction !== "ASC" && direction !== "DESC")) throw new Error("TEAM_SORT_INVALID");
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
type GrowthMetric<T, R extends string> = { value: T; reason?: never } | { value: null; reason: R };
export type TeamNewMembers = GrowthMetric<number, "REGISTRATION_TIME_UNKNOWN">;
export type TeamGrowthCounts = { count: TeamNewMembers };
export type TeamGrowthGroup = TeamGrowthCounts & {
  paidCount: GrowthMetric<number, "FIRST_PAYMENT_UNKNOWN" | "ORDER_READ_INCOMPLETE" | "ONLY_PENDING_ORDERS" | "EARLIER_ORDER_POSSIBLE">;
  amountUsdt: GrowthMetric<string, "PAYMENT_TIME_UNKNOWN" | "ORDER_READ_INCOMPLETE" | "REFUND_AMOUNT_UNKNOWN">;
};
export type TeamGrowth<T = TeamGrowthGroup> = Record<TeamWindow, { total: T; direct: T }>;

export interface TeamCounts {
  growth?: TeamGrowth<TeamGrowthCounts> | null;
  direct: TeamGroup;
  indirect: TeamGroup;
  total: TeamGroup;
}
export interface TeamStats extends TeamCounts {
  growth?: TeamGrowth | null;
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

export function parseTeamContext(row: Row, expected?: string, growthCapability?: CapabilityStatus): TeamContext {
  const keys = ["teamVersion", "teamAsOf", "teamStatus", "teamLastUpdateFailed"];
  if (!keys.some(key => Object.hasOwn(row, key))) {
    // 没有增长请求时，后端撤权会整块省略团队元数据（即使传了上次版本）。
    if (growthCapability === "supported") invalidTeamResponse();
    return { mode: "NO_ACCESS" };
  }
  const publication = parseTeamPublication(row, expected);
  return publication.mode === "PUBLISHED" ? { ...publication, growthCapability } : publication;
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

function growthMetric<T, R extends string>(input: unknown, valid: (v: unknown) => v is T, reasons: readonly R[]): GrowthMetric<T, R> {
  const metric = object(input);
  if (Object.keys(metric).some(key => key !== "value" && key !== "reason")) invalidTeamResponse();
  const { value, reason } = metric;
  if (valid(value) && reason === undefined) return { value };
  const known = reasons.find(key => key === reason);
  if (value === null && known) return { value, reason: known };
  return invalidTeamResponse();
}

export function parseTeamNewMembers(input: unknown, size: number): TeamNewMembers {
  const count = growthMetric(input, isInvitationCount, ["REGISTRATION_TIME_UNKNOWN"]);
  if (count.value === null ? !size : count.value > size) invalidTeamResponse();
  return count;
}

function growthGroup(input: unknown, base: TeamGroup): TeamGrowthGroup {
  const row = object(input);
  if (Object.keys(row).some(key => !["count", "paidCount", "amountUsdt"].includes(key))) invalidTeamResponse();
  const count = parseTeamNewMembers(row.count, base.count!);
  const paidCount = growthMetric(row.paidCount, isInvitationCount,
    ["FIRST_PAYMENT_UNKNOWN", "ORDER_READ_INCOMPLETE", "ONLY_PENDING_ORDERS", "EARLIER_ORDER_POSSIBLE"]);
  const amountUsdt = growthMetric(row.amountUsdt, amount, ["PAYMENT_TIME_UNKNOWN", "ORDER_READ_INCOMPLETE", "REFUND_AMOUNT_UNKNOWN"]);
  if (paidCount.value === null ? !base.count : paidCount.value > (base.paidCount ?? base.count!)) invalidTeamResponse();
  if (amountUsdt.value === null ? !base.count : base.amountUsdt !== undefined && compareDecimal(amountUsdt.value, base.amountUsdt) === 1) invalidTeamResponse();
  if (paidCount.value && amountUsdt.value !== null && !/[1-9]/.test(amountUsdt.value.split(/[Ee]/)[0])) invalidTeamResponse();
  return { count, paidCount, amountUsdt };
}

function growthWindows<T extends TeamGrowthCounts & Partial<TeamGrowthGroup>>(input: unknown, total: TeamGroup, direct: TeamGroup,
  parse: (input: unknown, base: TeamGroup) => T): TeamGrowth<T> {
  const windows = object(input);
  if (!Object.keys(windows).every(isTeamWindow)) invalidTeamResponse();
  const read = (window: TeamWindow) => {
    const groups = object(windows[window]);
    if (Object.keys(groups).some(key => key !== "direct" && key !== "total")) invalidTeamResponse();
    return { total: parse(groups.total, total), direct: parse(groups.direct, direct) };
  };
  const week = read("7d"), month = read("30d");
  // 注册时间未知同时影响两窗；首付、净额逐窗独立判。只对比有确数的同一指标。
  if ((week.total.count.value === null) !== (month.total.count.value === null)
      || (week.direct.count.value === null) !== (month.direct.count.value === null)) invalidTeamResponse();
  for (const [small, large] of [[week.direct, week.total], [month.direct, month.total], [week.total, month.total], [week.direct, month.direct]]) {
    if (large.count.value !== null && (small.count.value === null || small.count.value > large.count.value)) invalidTeamResponse();
    const paid = small.paidCount?.value, paidLimit = large.paidCount?.value;
    const net = small.amountUsdt?.value, netLimit = large.amountUsdt?.value;
    if (paid != null && paidLimit != null && paid > paidLimit) invalidTeamResponse();
    if (net != null && netLimit != null && compareDecimal(net, netLimit) === 1) invalidTeamResponse();
  }
  return { "7d": week, "30d": month };
}

export function parseTeamGrowth(input: unknown, total: TeamGroup, direct: TeamGroup): TeamGrowth {
  return growthWindows(input, total, direct, growthGroup);
}

// 未请求的扩展是契约错误。已请求的近期字段损坏只影响这份投影，null 表示读取失败。
export function recentProjection<T>(read: () => T): T | null {
  try { return read(); } catch (error) {
    if (error instanceof Error && error.message === "INVITATION_RESPONSE_INVALID") return null;
    throw error;
  }
}

function growthProjection<T>(row: Row, capability: CapabilityStatus | undefined, read: () => T) {
  if (capability === "supported") return recentProjection(read);
  if (Object.hasOwn(row, "growth")) invalidTeamResponse();
  return capability === "failed" ? null : undefined;
}

export function parseTeamStats(value: unknown, capability?: CapabilityStatus): TeamStats {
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
    growth: growthProjection(row, reason ? undefined : capability, () => parseTeamGrowth(row.growth, total, direct)),
    firstSeven: parseGroup(row.firstSeven, reason), beyondSeven: parseGroup(row.beyondSeven, reason),
    levels: levels.map(group => parseGroup(group, reason)), reason, maxDepth,
  };
}

// 范围外成员只读人数，不进入付款、层级、付款原因等字段的解析。
export function parseTeamCountsOnly(value: unknown, capability?: CapabilityStatus): TeamCounts {
  const row = object(value);
  const read = (group: unknown) => {
    const { count } = object(group);
    if (!isInvitationCount(count)) invalidTeamResponse();
    return { count };
  };
  const direct = read(row.direct), indirect = read(row.indirect), total = read(row.total);
  if (direct.count + indirect.count !== total.count) invalidTeamResponse();
  const growth = growthProjection(row, capability, () => growthWindows(row.growth, total, direct, (input, base) => {
    const group = object(input);
    if (Object.keys(group).some(key => key !== "count")) invalidTeamResponse();
    return { count: parseTeamNewMembers(group.count, base.count!) };
  }));
  return { direct, indirect, total, growth };
}

export function parseTeamRow(row: Row, capability?: CapabilityStatus): TeamRow {
  const { teamStatus } = row;
  if (teamStatus === "PENDING" && row.teamStats === null) return { teamStatus, teamStats: null };
  if (teamStatus !== "READY" && teamStatus !== "UNAVAILABLE") invalidTeamResponse();
  const teamStats = parseTeamStats(row.teamStats, capability);
  if ((teamStatus === "UNAVAILABLE") !== !!teamStats.reason) invalidTeamResponse();
  return { teamStatus, teamStats };
}

// 本人表与 C1 不是整行白名单；不投影的行也不能悄悄吞掉未请求的增长字段。
export function parseListTeamRow(row: Row, team?: TeamContext): TeamRow {
  if (team?.mode === "PUBLISHED" && row.robot !== true) return parseTeamRow(row, team.growthCapability);
  if (row.teamStats && typeof row.teamStats === "object" && Object.hasOwn(row.teamStats, "growth")) invalidTeamResponse();
  return {};
}

// 现有两行人数格只消费这两个确数。旧接口与无首版仍直接使用原 invitationCounts。
export function teamInvitationCounts(stats?: TeamCounts | null): InvitationCounts | undefined {
  if (stats?.direct.count === undefined || stats.indirect.count === undefined) return undefined;
  return { status: "AVAILABLE", direct: stats.direct.count, indirect: stats.indirect.count, reasons: [] };
}
