import type { LeaderboardPage } from "@/lib/admin/support-leaderboard-client";
import type { SupportAnalyticsResponse } from "@/lib/admin/support-analytics-client";
import { PERFORMANCE_CHANNEL_LABELS, type PerformanceTotals, type ProfilePerformance, type performanceEvents, type performanceMeasured } from "@/lib/admin/support-performance-contract";
import { amountDisplay } from "@/lib/format";
import type { LeaderboardExtra } from "@/lib/admin/support-leaderboard-client";
import { PERF_UNAVAILABLE, PERF_UNAVAILABLE_VALUE, type AnalyticsPerf, type BoardExtra, type PerfCount, type PerfEvents, type PerfTotals, type PerfValue } from "./perf-view";

const UPGRADING = "数据正在升级";
const NO_PROJECTION: Extract<PerfValue, { state: "unavailable" }> = { state: "unavailable", reason: "暂时无法确认" };

function measurement<T extends string | number>(value: ReturnType<typeof performanceMeasured<T>>) {
  const reason = value.reasons.includes("GENERATION_UPGRADING") ? UPGRADING : "暂时无法确认";
  if (value.status === "COMPLETE" && value.value !== null) return { state: "complete" as const, value: value.value };
  if (value.status === "PARTIAL") return { state: "partial" as const, observed: value.observed, missing: "部分数据还在核对" };
  return { state: "unavailable" as const, reason };
}

export function boardTotals(value: PerformanceTotals): PerfTotals {
  return { amount: measurement(value.amount), inflow: measurement(value.inflow), withdrawal: measurement(value.withdrawal) };
}

/** 业绩榜只用：后端 UNKNOWN（没有已核小计）是这一版还没核完，写「待核」；明确失败（FAILED）、升级中和不适用照旧（decided-build-1）。只改显示，不改解析。 */
function leaderboardMeasurement<T extends string | number>(value: ReturnType<typeof performanceMeasured<T>>) {
  if (value.status === "UNKNOWN" && !value.reasons.includes("GENERATION_UPGRADING") && !value.reasons.includes("NOT_APPLICABLE"))
    return { state: "partial" as const, observed: value.observed, missing: "部分数据还在核对" };
  return measurement(value);
}

/** 业绩榜每行的业绩额、入金合计、提现合计（显示映射同 leaderboardMeasurement）。 */
export function leaderboardTotals(value: PerformanceTotals): PerfTotals {
  return { amount: leaderboardMeasurement(value.amount), inflow: leaderboardMeasurement(value.inflow), withdrawal: leaderboardMeasurement(value.withdrawal) };
}

/** B 档四项（B167）：后端没交付时为 undefined；差距为 null 是这一行没有前一名（第一名）。 */
export function boardExtra(value?: LeaderboardExtra): BoardExtra | undefined {
  return value && { newlyBound: leaderboardMeasurement(value.newlyBound), withInflow: leaderboardMeasurement(value.withInflow), withWithdrawal: leaderboardMeasurement(value.withWithdrawal),
    gapToPrevious: value.gapToPrevious && leaderboardMeasurement(value.gapToPrevious) };
}

export type BoardPerf = { kind: "ready"; byAgent: Record<string, PerfTotals>; extra: Record<string, BoardExtra> } | { kind: "unavailable"; reason: string };
export function leaderboardPerf(page: LeaderboardPage): BoardPerf {
  if (page.generation !== "READY") return { kind: "unavailable", reason: PERF_UNAVAILABLE };
  const rows = [...page.rows, ...(page.podium?.rows ?? []), ...(page.self.row ? [page.self.row] : [])];
  return { kind: "ready", byAgent: Object.fromEntries(rows.flatMap(row => row.performance ? [[row.id, leaderboardTotals(row.performance)]] : [])),
    extra: Object.fromEntries(rows.flatMap(row => row.extra ? [[row.id, boardExtra(row.extra)!]] : [])) };
}

export function analyticsPerf(data: SupportAnalyticsResponse | null, personalPeriod: SupportAnalyticsResponse | null): AnalyticsPerf {
  const none = data?.generation === "READY" ? NO_PROJECTION
    : data?.generation === "UPGRADING" ? { state: "unavailable" as const, reason: UPGRADING } : PERF_UNAVAILABLE_VALUE;
  const amount = (record?: PerformanceTotals) => record ? measurement(record.amount) : none;
  const projection = data?.performance, period = personalPeriod?.performance?.period;
  const customers = data?.view === "OVERVIEW" || data?.view === "CUSTOMERS" || data?.view === "ACTIVITY" ? data.records : [];
  return {
    period: period ? {
      totals: boardTotals(period.totals), first: measurement(period.first),
      inflow: period.inflow.flatMap(row => {
        const label = PERFORMANCE_CHANNEL_LABELS[row.channel];
        const main = { label, value: measurement(row.net) };
        const correction = row.correction.value ?? row.correction.observed;
        return correction !== null && /[1-9]/.test(correction)
          ? [main, { label: `${label} · 其中本期更正`, value: measurement(row.correction), sub: true }] : [main];
      }),
      withdrawals: period.withdrawals.map(row => ({
        label: PERFORMANCE_CHANNEL_LABELS[row.channel], walletDebited: measurement(row.walletDebited), fee: measurement(row.fee), received: measurement(row.received),
      })),
    } : { unavailable: personalPeriod?.generation === "UPGRADING" ? UPGRADING : none.reason },
    customers: Object.fromEntries(customers.map(row => [row.customerId, amount(row.performance)])),
    agents: Object.fromEntries(data?.view === "AGENTS" ? data.records.map(row => [row.accountId, amount(row.performance)]) : []),
    agentPeriods: Object.fromEntries(data?.view === "AGENTS" ? data.records.flatMap(row => row.periodPerformance
      ? [[row.accountId, amount(row.periodPerformance)]] : []) : []),
    groups: Object.fromEntries(Object.entries(projection?.groups ?? {}).map(([id, row]) => [id, { period: amount(row.period), current: amount(row.current) }])),
    scope: { period: projection?.period ? boardTotals(projection.period.totals) : { amount: none, inflow: none, withdrawal: none }, current: amount(projection?.current) },
    attribution: projection?.attribution && { unassigned: amount(projection.attribution.unassigned), unknown: amount(projection.attribution.unknown) },
  };
}

const EVENT_LABELS = { INFLOW: "入金", WITHDRAWAL: "提现", CORRECTION: "更正", DEVICE_PURCHASE: "购机", REFUND: "退款", MANUAL_CREDIT: "钱包加款", REWARD: "奖励" };
export function eventsPerf(events: Awaited<ReturnType<typeof performanceEvents>>): PerfEvents {
  const summary = (part: typeof events.totals): { amount: PerfValue; count: PerfCount; customers: PerfCount } => ({
    amount: measurement(part.amount), count: measurement(part.count), customers: measurement(part.customers),
  });
  return {
    from: events.window.from, to: events.window.to, total: summary(events.totals),
    visible: summary(events.visible), restricted: summary(events.restricted),
    rows: events.rows.map(row => ({
      id: row.id, at: row.at, customer: row.customer ?? "—", customerNo: row.customerNo ?? "—", kind: EVENT_LABELS[row.kind],
      detail: row.status === "PENDING_REVIEW" ? "待核对" : (row.channel && PERFORMANCE_CHANNEL_LABELS[row.channel]) || "—",
      business: row.business === null ? null : `${amountDisplay(row.business)} ${row.currency ?? ""}`.trim(), delta: row.delta,
    })),
  };
}

export function profilePerf(profile?: ProfilePerformance) {
  const value = profile?.finance ?? profile?.statistics;
  return {
    cumulative: value ? measurement(value.amount) : profile?.generation === "UPGRADING" ? { state: "unavailable" as const, reason: UPGRADING } : PERF_UNAVAILABLE_VALUE,
    both: Boolean(profile?.finance && profile.statistics),
    firstSource: profile?.firstChannel ? PERFORMANCE_CHANNEL_LABELS[profile.firstChannel] : undefined,
  };
}
