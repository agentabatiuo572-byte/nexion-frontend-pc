import { adminIdentityFromParts } from "./admin-identity";
import { PERFORMANCE_VERSION, legacyPerformanceSelectorError, performanceDecimal, performanceGeneration, performanceInteger, performanceMeasured, performanceTotals, performanceObject, type PerformanceTotals } from "./support-performance-contract";
import { MContentReadError, supportContractMalformed } from "./m-support-read-contract";
import { parseSupportApiEnvelope, readSupportResponseText, SupportClientError, supportRequest } from "./m-support-client.ts";
import { guardedFetch } from "./error-messages.ts";
import { businessStamp, businessZone } from "./business-time.ts";
import type { SupportBoardRow } from "../../app/components/domain-views/m-tabs/support-leaderboard";

const BOARDS = ["netContribution", "firstPayment", "customers"] as const;
const SCOPES = ["all", "ownGroup", "managedGroups"] as const;
const COVERAGE = ["COMPLETE", "PARTIAL", "UNKNOWN", "FAILED"] as const;
const REASONS = ["NONE", "SOURCE_INCOMPLETE", "HISTORY_UNKNOWN", "ATTRIBUTION_UNKNOWN", "REFUNDS_UNKNOWN", "SOURCE_FAILED", "CANDIDATES_INCOMPLETE", "METRIC_INCOMPLETE", "HISTORICAL_MONTH", "MONTH_START", "NO_BASELINE", "DEFINITION_CHANGED", "SCOPE_CHANGED", "MEMBERS_CHANGED", "NOT_A_CANDIDATE", "LEADER"] as const;
export const LEADERBOARD_RANGE_CONTRACT = "RANGE_V1";
export const LEADERBOARD_RANGE_MAX_DAYS = 92;
const RANGE_FIELDS = "leaderboardContract from to effectiveFrom effectiveTo excludedFirstPaymentCustomerCount";
const PARAMETERS = "board month currency scope groupId keyword pageNum pageSize expectedVersion metricVersion leaderboardContract from to";
const BASE = "/api/admin/content/support-workbench/leaderboard";
export type LeaderboardQuery = { board: typeof BOARDS[number]; month?: string; currency?: "USDT" | "UVT"; scope: typeof SCOPES[number]; groupId?: string; keyword?: string; pageNum?: number; pageSize?: number; expectedVersion?: string; metricVersion?: typeof PERFORMANCE_VERSION; leaderboardContract?: typeof LEADERBOARD_RANGE_CONTRACT; from?: string; to?: string; includeFirstPaymentBreakdown?: true };
export type LeaderboardScope = { scope: typeof SCOPES[number]; groups: { id: string; name: string }[] };
function invalid(field: string): never { return supportContractMalformed(`leaderboard.${field}`); }
function object(value: unknown, fields: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("object");
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some(key => !fields.split(" ").includes(key))) invalid("unexpectedField");
  return row;
}
function text(value: unknown): string { if (typeof value !== "string") invalid("text"); return value; }
function bool(value: unknown): boolean { if (typeof value !== "boolean") invalid("boolean"); return value; }
function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) invalid("integer"); return value; }
function id(value: unknown): string { const result = text(value); if (!/^[1-9]\d*$/.test(result) || BigInt(result) > BigInt(Number.MAX_SAFE_INTEGER)) invalid("id"); return result; }
function enumeration<const T extends readonly string[]>(value: unknown, allowed: T): T[number] { if (typeof value !== "string" || !allowed.includes(value)) invalid("enum"); return value as T[number]; }
function array<T>(value: unknown, parse: (value: unknown) => T): T[] { if (!Array.isArray(value)) invalid("array"); return value.map(parse); }
function unique<T>(rows: T[], key: (row: T) => string): T[] { if (new Set(rows.map(key)).size !== rows.length) invalid("duplicate"); return rows; }
function month(value: unknown): string { const result = text(value); if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(result)) invalid("month"); return result; }
export function isLeaderboardDate(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}
export function leaderboardRangeDays(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
}
function version(value: unknown): string { const result = text(value); if (!/^slb-v1:[a-f0-9]{64}$/.test(result)) invalid("version"); return result; }
function instant(value: unknown): string { const result = text(value); if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(result) || !Number.isFinite(Date.parse(result)) || new Date(result).toISOString().slice(0, 19) !== result.slice(0, 19)) invalid("instant"); return result; }
function instantKey(value: string) {
  const [seconds, fraction = ""] = value.slice(0, -1).split(".");
  return `${seconds}.${fraction.padEnd(9, "0")}`;
}
function midnightKey(day: string, zone: string, nextDay = false) {
  const nominal = Date.parse(day) + (nextDay ? 86_400_000 : 0);
  const offset = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
    .formatToParts(nominal).find(part => part.type === "timeZoneName")?.value;
  if (!offset) invalid("businessZone");
  return instantKey(new Date(`${new Date(nominal).toISOString().slice(0, 19)}${offset === "GMT" ? "Z" : offset.slice(3)}`).toISOString());
}
function decimal(value: unknown, signed = false): string | null { if (value === null) return null; const result = text(value); if (!(signed ? /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/ : /^(?:0|[1-9]\d*)(?:\.\d+)?$/).test(result)) invalid("decimal"); return result; }
const REASON_TEXT: Record<typeof REASONS[number], string> = {
  NONE: "", SOURCE_INCOMPLETE: "部分数据暂不可用", HISTORY_UNKNOWN: "历史记录未同步", ATTRIBUTION_UNKNOWN: "贡献归属未同步", REFUNDS_UNKNOWN: "退款记录未同步", SOURCE_FAILED: "数据暂不可用，请重试", CANDIDATES_INCOMPLETE: "参榜资料还在汇总", METRIC_INCOMPLETE: "成绩还在汇总", HISTORICAL_MONTH: "历史月份不比较每日变化", MONTH_START: "月初暂无同月可比名次", NO_BASELINE: "暂无昨日可比名次", DEFINITION_CHANGED: "统计口径已变化", SCOPE_CHANGED: "统计范围已变化", MEMBERS_CHANGED: "参榜人员已变化", NOT_A_CANDIDATE: "当前账号未参榜", LEADER: "已达到榜首成绩",
};
function reason(value: unknown): string { return REASON_TEXT[enumeration(value, REASONS)]; }
function coverage(value: unknown) { return enumeration(value, COVERAGE); }
function displayCoverage(value: typeof COVERAGE[number]) { return value === "COMPLETE" ? "complete" as const : value === "PARTIAL" ? "partial" as const : "unavailable" as const; }
function count(value: unknown) {
  const r = object(value, "value coverage reason"), state = coverage(r.coverage);
  const amount = r.value === null ? null : String(integer(r.value));
  if ((state === "UNKNOWN" || state === "FAILED") && amount !== null || state === "COMPLETE" && (amount === null || r.reason !== "NONE") || state !== "COMPLETE" && r.reason === "NONE") invalid("countCoverage");
  return { value: amount, coverage: displayCoverage(state), reason: reason(r.reason) };
}
const META_FIELDS = "viewVersion queryVersion sourceVersion definitionVersion board rankMonth referenceMonth currency scope businessZone asOf publishedAt state candidateCoverage stale refreshFailed selectableMonths currencies scopeOptions metricVersion generation exportReadiness";
function businessZoneId(value: unknown): string {
  const zone = text(value);
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
  } catch {
    invalid("businessZone");
  }
  return zone;
}

function responseObject(value: unknown, fields: string) {
  const raw = performanceObject(value);
  return object(raw, raw.leaderboardContract === LEADERBOARD_RANGE_CONTRACT ? `${fields} ${RANGE_FIELDS}` : fields);
}

function metadata(r: Record<string, unknown>, q: LeaderboardQuery) {
  const leaderboardContract = r.leaderboardContract === undefined ? undefined : enumeration(r.leaderboardContract, [LEADERBOARD_RANGE_CONTRACT]);
  const hasDates = ["from", "to", "effectiveFrom", "effectiveTo"].some(key => Object.hasOwn(r, key));
  const dateRange = hasDates ? (() => {
    if (!isLeaderboardDate(r.from) || !isLeaderboardDate(r.to)) invalid("queryMismatch");
    return { from: r.from, to: r.to, effectiveFrom: instant(r.effectiveFrom), effectiveTo: instant(r.effectiveTo) };
  })() : undefined;
  const result = {
    generation: q.metricVersion ? performanceGeneration(r) : "LEGACY" as const,
    leaderboardContract, dateRange,
    excludedFirstPaymentCustomerCount: r.excludedFirstPaymentCustomerCount === undefined ? undefined : integer(r.excludedFirstPaymentCustomerCount),
    viewVersion: version(r.viewVersion), queryVersion: version(r.queryVersion), sourceVersion: text(r.sourceVersion), definitionVersion: text(r.definitionVersion),
    board: enumeration(r.board, BOARDS), rankMonth: r.rankMonth === null ? null : month(r.rankMonth), referenceMonth: r.referenceMonth === null && dateRange ? null : month(r.referenceMonth), currency: enumeration(r.currency, ["USDT", "UVT"] as const), scope: enumeration(r.scope, SCOPES),
    businessZone: businessZoneId(r.businessZone), asOf: instant(r.asOf), publishedAt: instant(r.publishedAt), state: enumeration(r.state, ["COMPLETE", "PROVISIONAL"] as const), candidateCoverage: coverage(r.candidateCoverage), stale: bool(r.stale), refreshFailed: bool(r.refreshFailed),
    selectableMonths: unique(array(r.selectableMonths, month), x => x), currencies: unique(array(r.currencies, v => enumeration(v, ["USDT", "UVT"] as const)), x => x),
    scopeOptions: unique(array(r.scopeOptions, value => { const s = object(value, "scope groups"); return { scope: enumeration(s.scope, SCOPES), groups: unique(array(s.groups, value => { const g = object(value, "id name"); return { id: id(g.id), name: text(g.name) }; }), g => g.id) }; }), s => s.scope),
  };
  if (result.queryVersion !== result.viewVersion || !result.sourceVersion || !result.definitionVersion || Date.parse(result.publishedAt) < Date.parse(result.asOf)
    || (dateRange ? result.board === "customers" || result.rankMonth !== null || result.referenceMonth !== null
      || instantKey(dateRange.effectiveFrom) >= instantKey(dateRange.effectiveTo) || instantKey(dateRange.effectiveTo) > instantKey(result.asOf)
      : result.board === "customers" ? result.rankMonth !== null : result.rankMonth === null || result.rankMonth !== result.referenceMonth)
    || result.excludedFirstPaymentCustomerCount !== undefined && (result.scope !== "all" || result.refreshFailed)
    || !result.currencies.includes(result.currency) || !result.scopeOptions.some(s => s.scope === result.scope)
    || result.scopeOptions.some(s => s.scope === "all" ? s.groups.length !== 0 : s.scope === "ownGroup" ? s.groups.length !== 1 : s.groups.length === 0)
    || result.state === "COMPLETE" && result.candidateCoverage !== "COMPLETE") invalid("metadata");
  return result;
}
export type LeaderboardMetadata = ReturnType<typeof metadata>;
/** B167：同一版的列表、前三名、本人和详情共用同一行计量数据。 */
function leaderboardExtra(value: unknown, board: LeaderboardMetadata["board"], rank: number | null) {
  const p = performanceObject(value);
  const gap = p.gapToPrevious == null ? null : performanceMeasured(p.gapToPrevious, raw => {
    if (board !== "netContribution") return String(performanceInteger(raw));
    const amount = performanceDecimal(raw);
    if (amount.startsWith("-")) invalid("gapToPrevious");
    return amount;
  });
  const noPreviousReason = rank === null ? "RANKING_PROVISIONAL" : rank === 1 ? "LEADER" : undefined;
  if (gap && noPreviousReason && (gap.status !== "UNKNOWN" || gap.reasons.length !== 1 || gap.reasons[0] !== noPreviousReason)) {
    invalid("gapToPrevious");
  }
  if (gap && !noPreviousReason && gap.reasons.some(reason => reason === "LEADER" || reason === "RANKING_PROVISIONAL")) {
    invalid("gapToPrevious");
  }
  const newlyBound = p.newlyBound === undefined ? undefined : performanceMeasured(p.newlyBound, performanceInteger);
  const withInflow = p.withInflow === undefined ? undefined : performanceMeasured(p.withInflow, performanceInteger);
  const withWithdrawal = p.withWithdrawal === undefined ? undefined : performanceMeasured(p.withWithdrawal, performanceInteger);
  if (!newlyBound || !withInflow || !withWithdrawal || !noPreviousReason && !gap) return undefined;
  return { newlyBound, withInflow, withWithdrawal, gapToPrevious: noPreviousReason ? null : gap };
}
export type LeaderboardExtra = NonNullable<ReturnType<typeof leaderboardExtra>>;
export function parseFirstPaymentBreakdown(value: unknown, total: string | null) {
  const r = object(value, "depositCount purchaseCount");
  if (total === null) {
    if (r.depositCount !== null || r.purchaseCount !== null) invalid("firstPaymentBreakdown");
    return { depositCount: null, purchaseCount: null };
  }
  const depositCount = integer(r.depositCount), purchaseCount = integer(r.purchaseCount);
  if (String(depositCount + purchaseCount) !== total) invalid("firstPaymentBreakdown");
  return { depositCount, purchaseCount };
}
function row(value: unknown, meta: LeaderboardMetadata, breakdown = false): SupportBoardRow & {
  performance?: PerformanceTotals; extra?: LeaderboardExtra; firstPaymentBreakdown?: ReturnType<typeof parseFirstPaymentBreakdown>;
} {
  const fields = "agentId name agentAccount alias avatarUrl avatarVersion groupName qualification rank isTied rankMetricCoverage firstPayment customers amount movement canViewCustomers performance";
  const r = object(value, breakdown ? `${fields} firstPaymentBreakdown` : fields);
  const qualification = enumeration(r.qualification, ["ACTIVE", "DISABLED", "REMOVED", "HANDOVER_REQUIRED", "UNKNOWN"] as const);
  const projection = meta.generation === "READY" ? performanceTotals(r.performance) : undefined;
  if (projection && (meta.currency !== "USDT" || performanceObject(r.performance).month !== meta.referenceMonth)) invalid("performanceMonth");
  const legacy = projection ? undefined : object(r.amount, "value currency month kind coverage reason");
  const state = projection?.amount.status ?? coverage(legacy?.coverage);
  const amount = { value: projection ? projection.amount.value ?? projection.amount.observed : decimal(legacy?.value, true),
    currency: projection ? "USDT" : enumeration(legacy?.currency, ["USDT", "UVT"] as const),
    periodLabel: projection ? meta.referenceMonth ?? `${meta.dateRange!.from} 至 ${meta.dateRange!.to}` : month(legacy?.month), sourceVersion: meta.sourceVersion,
    coverage: displayCoverage(state), reason: projection ? (state === "COMPLETE" ? "" : "成绩还在汇总") : reason(legacy?.reason) };
  if (legacy) {
    enumeration(legacy.kind, ["NET_CONTRIBUTION"] as const);
    if (amount.currency !== meta.currency || amount.periodLabel !== meta.referenceMonth || (state === "UNKNOWN" || state === "FAILED") && amount.value !== null || state === "COMPLETE" && (amount.value === null || legacy.reason !== "NONE") || state !== "COMPLETE" && legacy.reason === "NONE") invalid("amount");
  }
  const firstPayment = count(r.firstPayment), customers = count(r.customers), main = meta.board === "firstPayment" ? firstPayment : meta.board === "customers" ? customers : amount;
  const metricState = coverage(r.rankMetricCoverage), rank = r.rank === null ? null : integer(r.rank, 1), tied = bool(r.isTied);
  const confirmed = meta.state === "COMPLETE" && meta.candidateCoverage === "COMPLETE" && metricState === "COMPLETE" && main.coverage === "complete" && main.value !== null && rank !== null;
  const mainCoverage = meta.board === "firstPayment" ? coverage(object(r.firstPayment, "value coverage reason").coverage) : meta.board === "customers" ? coverage(object(r.customers, "value coverage reason").coverage) : state;
  const provisionalCount = meta.generation === "READY" && meta.state === "PROVISIONAL" && meta.board !== "netContribution"
    && metricState === "PARTIAL" && mainCoverage === "UNKNOWN" && main.value === null;
  if (meta.state === "COMPLETE" && !confirmed || !confirmed && (rank !== null || tied) || metricState !== mainCoverage && !provisionalCount) invalid("rank");
  const m = object(r.movement, "kind places previousRank baselineAt baselineVersion reason"), kind = enumeration(m.kind, ["UP", "DOWN", "SAME", "NEW", "UNAVAILABLE"] as const);
  const previousRank = m.previousRank === null ? null : integer(m.previousRank, 1), baselineAt = m.baselineAt === null ? null : instant(m.baselineAt), baselineVersion = m.baselineVersion === null ? null : version(m.baselineVersion);
  const places = m.places === null ? null : integer(m.places);
  if (kind === "UNAVAILABLE" ? places !== null || previousRank !== null || baselineAt !== null || baselineVersion !== null || m.reason === "NONE"
    : !confirmed || m.reason !== "NONE" || baselineAt === null || baselineVersion === null || Date.parse(baselineAt) >= Date.parse(meta.asOf)
      || (kind === "NEW" ? places !== null || previousRank !== null : previousRank === null || places === null
        || (kind === "SAME" ? places !== 0 || previousRank !== rank : places < 1 || (kind === "UP" ? previousRank - rank! !== places : rank! - previousRank !== places)))) invalid("movement");
  const movementReason = meta.dateRange && kind === "UNAVAILABLE" && m.reason === "HISTORICAL_RANGE" ? "历史时间段不比较每日变化" : reason(m.reason);
  const explanation = [movementReason, baselineAt ? `对比截至 ${businessStamp(Date.parse(baselineAt))}（${businessZone().label}）的名次` : "", previousRank ? `原名次 ${previousRank}` : ""].filter(Boolean).join("；");
  const movement: SupportBoardRow["movement"] = kind === "UP" || kind === "DOWN" ? { kind: kind === "UP" ? "up" : "down", places: places!, explanation } : { kind: kind === "SAME" ? "same" : kind === "NEW" ? "new" : "unavailable", explanation };
  const agentId = id(r.agentId), name = text(r.name);
  if (!name.trim()) invalid("name");
  const avatarUrl = r.avatarUrl === null ? undefined : text(r.avatarUrl);
  const avatarVersion = r.avatarVersion == null ? undefined : integer(r.avatarVersion);
  // B259：客服登录账号，后端上线前不带这个字段；带了就必须是非空字符串。
  const account = r.agentAccount === undefined || r.agentAccount === null ? undefined : text(r.agentAccount).trim() || invalid("agentAccount");
  const firstPaymentBreakdown = breakdown ? parseFirstPaymentBreakdown(r.firstPaymentBreakdown,
    firstPayment.coverage === "complete" ? firstPayment.value : null) : undefined;
  return { firstPaymentBreakdown, performance: projection, extra: projection ? leaderboardExtra(r.performance, meta.board, rank) : undefined, id: agentId, name, account, nameIdentity: adminIdentityFromParts(name, account ?? "", r.alias), groupName: text(r.groupName), avatarUrl, avatarVersion, qualification, rank, isTied: tied, rankStatus: confirmed ? "confirmed" : main.coverage === "unavailable" ? "unavailable" : "provisional", amount, firstPayment, customers, movement, unavailableReason: confirmed ? undefined : "名次未确定", canViewCustomers: bool(r.canViewCustomers) };
}
export function leaderboardQueryString(input: LeaderboardQuery): string {
  const q = object(input, `${PARAMETERS} includeFirstPaymentBreakdown`), params = new URLSearchParams();
  params.set("board", enumeration(q.board, BOARDS)); params.set("scope", enumeration(q.scope, SCOPES));
  if (q.metricVersion !== undefined) params.set("metricVersion", enumeration(q.metricVersion, [PERFORMANCE_VERSION]));
  if (q.leaderboardContract !== undefined) params.set("leaderboardContract", enumeration(q.leaderboardContract, [LEADERBOARD_RANGE_CONTRACT]));
  if (q.month !== undefined) { if (q.board === "customers") invalid("customersMonth"); params.set("month", month(q.month)); }
  if (q.from !== undefined || q.to !== undefined) {
    if (q.leaderboardContract !== LEADERBOARD_RANGE_CONTRACT || q.month !== undefined || q.board === "customers" || !isLeaderboardDate(q.from) || !isLeaderboardDate(q.to)) invalid("range");
    const days = leaderboardRangeDays(q.from, q.to);
    if (days < 1 || days > LEADERBOARD_RANGE_MAX_DAYS) invalid("range");
    params.set("from", q.from);
    params.set("to", q.to);
  }
  if (q.includeFirstPaymentBreakdown !== undefined) {
    if (q.includeFirstPaymentBreakdown !== true || q.metricVersion !== PERFORMANCE_VERSION || (q.month === undefined && q.from === undefined)) invalid("firstPaymentBreakdown");
    params.set("includeFirstPaymentBreakdown", "true");
  }
  if (q.currency !== undefined) params.set("currency", enumeration(q.currency, ["USDT", "UVT"] as const));
  if (q.groupId !== undefined) { if (q.scope === "all") invalid("allGroup"); params.set("groupId", id(q.groupId)); }
  if (q.keyword !== undefined) { const keyword = text(q.keyword); if (keyword.length > 200 || /[\x00-\x1f\x7f-\x9f]/.test(keyword)) invalid("keyword"); if (keyword.trim()) params.set("keyword", keyword.trim()); }
  if (q.pageNum !== undefined) params.set("pageNum", String(integer(q.pageNum, 1)));
  if (q.pageSize !== undefined) params.set("pageSize", String(integer(q.pageSize, 1, 100)));
  if (q.expectedVersion !== undefined) params.set("expectedVersion", version(q.expectedVersion));
  if (integer(q.pageNum ?? 1, 1) > 1 && q.expectedVersion === undefined) invalid("versionRequired");
  return `?${params}`;
}
function matches(meta: LeaderboardMetadata, q: LeaderboardQuery) {
  if ((meta.generation === "READY") !== Boolean(q.metricVersion) || meta.board !== q.board || meta.scope !== q.scope || q.currency !== undefined && meta.currency !== q.currency || q.month !== undefined && meta.rankMonth !== q.month || q.expectedVersion !== undefined && meta.viewVersion !== q.expectedVersion
    || meta.leaderboardContract !== q.leaderboardContract || meta.dateRange?.from !== q.from || meta.dateRange?.to !== q.to) invalid("queryMismatch");
  if (q.groupId && !meta.scopeOptions.find(s => s.scope === q.scope)?.groups.some(g => g.id === q.groupId)) invalid("groupMismatch");
}
export function bindLeaderboardQuery(meta: LeaderboardMetadata, query: LeaderboardQuery): LeaderboardQuery {
  return { ...query, metricVersion: meta.generation === "READY" ? PERFORMANCE_VERSION : undefined,
    leaderboardContract: meta.leaderboardContract, month: meta.rankMonth ?? undefined, from: meta.dateRange?.from, to: meta.dateRange?.to,
    currency: meta.currency, expectedVersion: meta.viewVersion };
}
function positiveRankMetric(row: SupportBoardRow, board: LeaderboardMetadata["board"]) {
  const value = (board === "customers" ? row.customers : board === "firstPayment" ? row.firstPayment : row.amount).value;
  return value !== null && !value.startsWith("-") && /[1-9]/.test(value);
}
export function parseLeaderboardPage(value: unknown, q: LeaderboardQuery, dataStart?: string) {
  const r = responseObject(value, META_FIELDS + " total ranked unranked matched pageNum pageSize rows self podium"), meta = metadata(r, q); matches(meta, q);
  if (meta.dateRange) {
    const { from, to, effectiveFrom, effectiveTo } = meta.dateRange;
    const dayStart = midnightKey(from, meta.businessZone);
    const dayEnd = midnightKey(to, meta.businessZone, true);
    const actualStart = instantKey(effectiveFrom), asOf = instantKey(meta.asOf);
    if (actualStart < dayStart || instantKey(effectiveTo) !== (dayEnd < asOf ? dayEnd : asOf)) invalid("effectiveRange");
    if (dataStart) {
      const historyStart = instantKey(dataStart);
      if (actualStart !== (dayStart > historyStart ? dayStart : historyStart)) invalid("effectiveRange");
    } else if (actualStart > dayStart) {
      throw new LeaderboardRangeDataStartUnavailable();
    }
  }
  const total = integer(r.total), ranked = integer(r.ranked), unranked = integer(r.unranked), matched = integer(r.matched), pageNum = integer(r.pageNum, 1), pageSize = integer(r.pageSize, 1, 100);
  const parseRow = (value: unknown) => row(value, meta, q.includeFirstPaymentBreakdown);
  const rows = unique(array(r.rows, parseRow), r => r.id), s = object(r.self, "row gap reason pageNum");
  const self = { row: s.row === null ? null : parseRow(s.row), gap: decimal(s.gap), reason: reason(s.reason), pageNum: s.pageNum === null ? null : integer(s.pageNum, 1) };
  if (meta.leaderboardContract && r.podium === undefined) invalid("podium");
  const podium = r.podium === undefined ? undefined : (() => {
    const p = object(r.podium, "total rows"), total = integer(p.total);
    const winners = unique(array(p.rows, parseRow), r => r.id);
    if (total > ranked || winners.length !== Math.min(total, 4) || meta.state !== "COMPLETE" && total !== 0
      || !meta.leaderboardContract && meta.state === "COMPLETE" && total < Math.min(ranked, 3)) invalid("podium");
    winners.forEach((winner, index) => {
      const previous = winners[index - 1];
      if (winner.rank === null || winner.rank > 3 || winner.rank !== (previous?.rank === winner.rank ? previous.rank : index + 1)
        || previous?.rank === winner.rank && BigInt(previous.id) >= BigInt(winner.id)
        || meta.leaderboardContract && !positiveRankMetric(winner, meta.board)) invalid("podiumRank");
      const same = rows.find(row => row.id === winner.id) ?? (self.row?.id === winner.id ? self.row : undefined);
      if (same && JSON.stringify(same) !== JSON.stringify(winner)) invalid("podiumMismatch");
    });
    const last = winners.at(-1);
    for (const known of [...rows, ...(self.row ? [self.row] : [])]) {
      if (known.rank === null || known.rank > 3 || meta.leaderboardContract && !positiveRankMetric(known, meta.board)
        || winners.some(winner => winner.id === known.id)) continue;
      if (total <= 4 || last && (known.rank < last.rank! || known.rank === last.rank && BigInt(known.id) < BigInt(last.id))) invalid("podiumMissingWinner");
    }
    return { total, rows: winners };
  })();
  if (ranked + unranked !== total || matched > total || rows.length > pageSize || rows.length > matched || pageNum !== (q.pageNum ?? 1) || pageSize !== (q.pageSize ?? 20) || (self.row === null ? self.pageNum !== null || self.gap !== null : self.pageNum === null) || meta.state !== "COMPLETE" && (ranked !== 0 || self.gap !== null)) invalid("page");
  const acceptedQuery = bindLeaderboardQuery(meta, q);
  const selfOnPage = self.row && rows.find(row => row.id === self.row?.id);
  if (selfOnPage && JSON.stringify(selfOnPage) !== JSON.stringify(self.row)) invalid("selfMismatch");
  for (const r of rows) if (r.rank !== null && r.rank > total) invalid("rankRange");
  for (const r of rows) if (r.avatarUrl) publicLeaderboardAvatar(r.avatarUrl, r.id, acceptedQuery, meta.viewVersion);
  for (const r of podium?.rows ?? []) if (r.avatarUrl) publicLeaderboardAvatar(r.avatarUrl, r.id, acceptedQuery, meta.viewVersion);
  if (self.row?.avatarUrl) publicLeaderboardAvatar(self.row.avatarUrl, self.row.id, acceptedQuery, meta.viewVersion);
  return { ...meta, total, ranked, unranked, matched, pageNum, pageSize, rows, self, podium };
}
export type LeaderboardPage = ReturnType<typeof parseLeaderboardPage>;
export function parseLeaderboardDetail(value: unknown, q: LeaderboardQuery, agentId: string) {
  const r = responseObject(value, META_FIELDS + " row"), meta = metadata(r, q); matches(meta, q); const detailRow = row(r.row, meta, q.includeFirstPaymentBreakdown);
  if (detailRow.id !== id(agentId)) invalid("detailIdentity");
  if (detailRow.avatarUrl) publicLeaderboardAvatar(detailRow.avatarUrl, agentId, bindLeaderboardQuery(meta, q), meta.viewVersion);
  return { ...meta, row: detailRow };
}
export type LeaderboardDetail = ReturnType<typeof parseLeaderboardDetail>;
export function publicLeaderboardAvatar(url: string, agentId: string, q: LeaderboardQuery, expectedVersion: string): string {
  let target: URL;
  try {
    target = new URL(url, "https://leaderboard.invalid");
  } catch {
    return invalid("avatarPath");
  }
  if (!url.startsWith(`${BASE}/`) || target.origin !== "https://leaderboard.invalid" || target.pathname !== `${BASE}/${id(agentId)}/avatar` || target.hash) invalid("avatarPath");
  const found = new Set<string>(); const raw: Record<string, string> = {};
  for (const [key, value] of target.searchParams) { if (!PARAMETERS.split(" ").includes(key) || found.has(key)) invalid("avatarQuery"); found.add(key); raw[key] = value; }
  const expected = new URLSearchParams(leaderboardQueryString({ board: q.board, scope: q.scope, metricVersion: q.metricVersion, currency: q.currency, month: q.month, groupId: q.groupId,
    leaderboardContract: q.leaderboardContract, from: q.from, to: q.to, expectedVersion: version(expectedVersion) }).slice(1));
  if (found.size !== [...expected.keys()].length || [...expected].some(([key, value]) => raw[key] !== value)) invalid("avatarBinding");
  return url;
}
export async function fetchLeaderboardAvatar(url: string, agentId: string, q: LeaderboardQuery, expectedVersion: string, signal: AbortSignal): Promise<Blob | null> {
  const source = publicLeaderboardAvatar(url, agentId, q, expectedVersion);
  const response = await guardedFetch(`${source}&size=96`, { signal, credentials: "same-origin", cache: "no-store" });
  if (!response.ok || !["image/jpeg", "image/png", "image/webp"].includes((response.headers.get("Content-Type") ?? "").split(";")[0].toLowerCase())) {
    try { parseSupportApiEnvelope(response.status, await readSupportResponseText(response), false); }
    catch (error) {
      if (error instanceof MContentReadError && error.status === 404 && error.apiCode === 404) return null;
      if (error instanceof MContentReadError) throw new SupportClientError(error.status, error.apiCode, error.backendMessage);
      throw error;
    }
    invalid("avatarType");
  }
  const blob = await response.blob(); if (!blob.size) invalid("avatarEmpty"); return blob;
}
export function locateLeaderboardSelf(page: LeaderboardPage, q: LeaderboardQuery): LeaderboardQuery | null { return page.self.pageNum === null ? null : { ...q, keyword: undefined, pageNum: page.self.pageNum, expectedVersion: page.viewVersion }; }
export class LeaderboardUpgrading extends Error {
  constructor(readonly leaderboardContract?: typeof LEADERBOARD_RANGE_CONTRACT) { super("数据正在升级"); }
}
export class LeaderboardRangeDataStartUnavailable extends Error {}
function oldLeaderboardSelector(error: unknown) {
  return legacyPerformanceSelectorError(error, "SUPPORT_LEADERBOARD_QUERY_INVALID", "SUPPORT_METRIC_VERSION_UNSUPPORTED", "SUPPORT_LEADERBOARD_INVALID_QUERY");
}
export function boundLeaderboardSelectorError(error: unknown, query: LeaderboardQuery) {
  return !query.leaderboardContract && query.metricVersion === PERFORMANCE_VERSION && !!query.expectedVersion && oldLeaderboardSelector(error);
}
export const supportLeaderboardClient = {
  async page(q: LeaderboardQuery, signal: AbortSignal, { dataStart, negotiateRange, onRangeConfirmed }: {
    dataStart?: string; negotiateRange: boolean; onRangeConfirmed: () => void;
  }): Promise<LeaderboardPage> {
    const read = (input: LeaderboardQuery) => supportRequest(`/support-workbench/leaderboard${leaderboardQueryString(input)}`, value => value, { signal });
    if (q.expectedVersion || q.currency === "UVT") return parseLeaderboardPage(await read(q), q, dataStart);
    const monthly = { ...q, leaderboardContract: undefined, from: undefined, to: undefined, month: q.leaderboardContract ? undefined : q.month };
    const legacy = { ...monthly, metricVersion: undefined };
    const next = { ...q, metricVersion: PERFORMANCE_VERSION } satisfies LeaderboardQuery;
    let accepted = next;
    let response;
    try {
      response = await read(next);
    } catch (error) {
      if (next.includeFirstPaymentBreakdown) throw error;
      if (next.leaderboardContract) {
        const unsupported = (cause: unknown) => cause instanceof SupportClientError && cause.status === 422 && cause.apiCode === 422 && cause.data == null
          && ["SUPPORT_LEADERBOARD_QUERY_INVALID", "SUPPORT_LEADERBOARD_CONTRACT_UNSUPPORTED", "SUPPORT_METRIC_VERSION_UNSUPPORTED"].includes(cause.backendMessage ?? "");
        if (!negotiateRange || !unsupported(error)) throw error;
        // The old backend rejects the marker even on a valid month read. A date-only
        // rejection does not establish that the server lacks RANGE_V1.
        if (q.from || q.month) {
          const probe = await read({ ...monthly, metricVersion: PERFORMANCE_VERSION, leaderboardContract: q.leaderboardContract }).catch(probeError => {
            if (!unsupported(probeError)) throw probeError;
          });
          if (probe !== undefined) {
            if (performanceObject(probe).leaderboardContract === LEADERBOARD_RANGE_CONTRACT) onRangeConfirmed();
            throw error;
          }
        }
        accepted = { ...monthly, metricVersion: PERFORMANCE_VERSION };
        try { response = await read(accepted); }
        catch (fallbackError) {
          if (!oldLeaderboardSelector(fallbackError)) throw fallbackError;
          return parseLeaderboardPage(await read(legacy), legacy);
        }
      } else {
        if (!oldLeaderboardSelector(error)) throw error;
        return parseLeaderboardPage(await read(legacy), legacy);
      }
    }
    if (accepted.leaderboardContract) {
      const marker = performanceObject(response).leaderboardContract;
      if (marker === LEADERBOARD_RANGE_CONTRACT) onRangeConfirmed();
      else if (marker === undefined && negotiateRange && !accepted.from && !accepted.month) accepted = { ...accepted, leaderboardContract: undefined };
      else invalid("queryMismatch");
    }
    const generation = performanceGeneration(response);
    if (generation === "UPGRADING") {
      const root = object(response, accepted.leaderboardContract ? "metricVersion generation board leaderboardContract" : "metricVersion generation board");
      if (root.board !== q.board || root.leaderboardContract !== accepted.leaderboardContract) invalid("queryMismatch");
      throw new LeaderboardUpgrading(accepted.leaderboardContract);
    }
    if (generation === "LEGACY") {
      if (accepted.leaderboardContract || accepted.includeFirstPaymentBreakdown) invalid("queryMismatch");
      parseLeaderboardPage(response, legacy);
      return parseLeaderboardPage(await read(legacy), legacy);
    }
    return parseLeaderboardPage(response, accepted, dataStart);
  },
  detail(agentId: string, q: LeaderboardQuery, signal?: AbortSignal): Promise<LeaderboardDetail> {
    id(agentId);
    if (!q.expectedVersion) invalid("detailVersion");
    return supportRequest(`/support-workbench/leaderboard/${agentId}${leaderboardQueryString(q)}`, value => parseLeaderboardDetail(value, q, agentId), { signal });
  },
};
