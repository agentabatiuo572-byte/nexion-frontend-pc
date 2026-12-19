"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { rangeDates, rangeProblem, rangeStart } from "@/app/components/domain-views/m-tabs/m6-leaderboard-range";
import { boardExtra, leaderboardTotals } from "@/app/components/domain-views/m-tabs/perf-wiring";
import { businessListTime, businessZone } from "@/lib/admin/business-time";
import { supportContractMalformed } from "@/lib/admin/m-support-read-contract";
import { supportPerformanceAnalyticsClient } from "@/lib/admin/support-analytics-client";
import { PERFORMANCE_DELAY_NOTE } from "@/lib/admin/support-freshness";
import { ADMIN_ERROR_MESSAGES } from "@/lib/admin/error-messages";
import { capabilityStatus, readFirstPaymentCapability } from "@/lib/admin/support-home-capabilities";
import { LEADERBOARD_RANGE_CONTRACT, LeaderboardUpgrading, supportLeaderboardClient, type LeaderboardQuery } from "@/lib/admin/support-leaderboard-client";
import { replacePersonalFilter, supportHomeLeaderboardHref, supportHomeM1Href } from "@/lib/nav/support-home";
import { useSupportRead, type SupportHomeScope } from "../use-support-read";
import type { PersonalPerformanceCardProps, PersonalPerformancePeriod, PersonalRankCardProps } from "./types";

function preferredPeriod(key: string): PersonalPerformancePeriod {
  try {
    const period = localStorage.getItem(key);
    if (period === "today" || period === "week" || period === "lastMonth") return period;
  } catch { /* Browser preferences are optional. */ }
  return "thisMonth";
}

function dates(period: PersonalPerformancePeriod, zone: string) {
  if (period !== "week") return rangeDates({ preset: period }, zone);
  const { to } = rangeDates({ preset: "today" }, zone);
  const monday = new Date(to);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  return { from: monday.toISOString().slice(0, 10), to };
}

async function readBoard(actor: number, query: Pick<LeaderboardQuery, "board" | "month" | "from" | "to" | "includeFirstPaymentBreakdown">,
  signal: AbortSignal, dataStart?: string) {
  const page = await supportLeaderboardClient.page({ ...query, scope: "all", currency: "USDT",
    leaderboardContract: LEADERBOARD_RANGE_CONTRACT, pageNum: 1, pageSize: 5 }, signal,
  { negotiateRange: false, onRangeConfirmed: () => {}, dataStart });
  const row = page.self.row;
  if (page.generation !== "READY" || row && (row.id !== String(actor) || !row.performance)) {
    supportContractMalformed("home.leaderboard.self");
  }
  return page;
}

async function readPerformance(actor: number, period: PersonalPerformancePeriod, zone: string, signal: AbortSignal) {
  const range = dates(period, zone);
  const monthly = period === "thisMonth" || period === "lastMonth";
  let start: ReturnType<typeof rangeStart> | undefined;
  let dataStart: string | undefined;
  // 日历和能力并读，日历升级不依赖分项。
  const pending = readFirstPaymentCapability();
  if (period !== "thisMonth") {
    const calendar = await supportPerformanceAnalyticsClient.months(signal);
    if (calendar.generation === "UPGRADING") throw new LeaderboardUpgrading();
    const oldest = calendar.months.at(-1);
    if (calendar.generation !== "READY" || !oldest) supportContractMalformed("home.leaderboard.calendar");
    dataStart = oldest.from;
    start = rangeStart(dataStart, oldest.businessZone ?? zone);
  }
  // 时段超时只中止本卡的等待，不取消其他区块共享的能力请求。
  signal.throwIfAborted();
  const capability = await new Promise<Awaited<typeof pending>>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
  const from = start && start.day > range.from ? start.day : range.from;
  const to = range.to;
  if (rangeProblem(from, to, rangeDates({ preset: "today" }, zone).to, start)) supportContractMalformed("home.leaderboard.range");
  const query = monthly ? { month: to.slice(0, 7) } : { from, to };
  const page = await readBoard(actor, { board: "netContribution", ...query,
    includeFirstPaymentBreakdown: capability === "supported" ? true : undefined }, signal, dataStart);
  const target = monthly ? { month: page.rankMonth! } : { range: "custom" as const, from, to };
  return { page, target, capability, rangeNote: start && range.from <= start.day ? `数据从 ${start.text} 起` : undefined };
}

type PerformanceRead = ReturnType<typeof useSupportRead<Awaited<ReturnType<typeof readPerformance>>>>;
function boardState(read: PerformanceRead) {
  const page = read.data?.page;
  const status = read.cause instanceof LeaderboardUpgrading ? "upgrading"
    : page?.state === "COMPLETE" && !page.self.row ? "unranked" : read.status;
  return { status, onRetry: read.onRetry, retrying: read.retrying, errorDetail: read.errorDetail,
    asOf: page && businessListTime(page.asOf, page.businessZone).short,
    publishDetail: page?.stale && !page.refreshFailed ? PERFORMANCE_DELAY_NOTE : undefined,
    publishStatus: page?.refreshFailed ? "refreshFailed" : page?.stale ? "stale" : "fresh" } as const;
}

function subRank(read: ReturnType<typeof useSupportRead<Awaited<ReturnType<typeof readBoard>>>>) {
  if (read.cause instanceof LeaderboardUpgrading) return "数据正在升级";
  if (read.errorDetail) return "加载失败";
  if (!read.data) return "正在加载…";
  const row = read.data.self.row;
  if (!row) return read.data.state === "PROVISIONAL" ? "待核" : "未参榜";
  return row.rank === null ? "待核" : `${row.isTied ? "并列" : ""}第 ${row.rank}`;
}

function reason(value?: { state: string; reason?: string } | null) {
  return value?.state === "partial" ? "部分数据还在核对" : value?.reason || "暂时无法确认";
}

export function usePersonalBoards(scope: SupportHomeScope) {
  const { state, reach, refreshKey, adminId } = scope;
  const key = supportHomeLeaderboardHref(state, reach) ? scope.key : null;
  const preference = `nexion-support-home-performance:${adminId}`;
  const [saved, setSaved] = useState(() => preferredPeriod(preference));
  const hasPeriod = useSearchParams().has("performancePeriod");
  const period = state.performancePeriod ?? (hasPeriod ? "thisMonth" : saved);
  const onPeriodChange = (next: PersonalPerformancePeriod) => {
    setSaved(next);
    try { localStorage.setItem(preference, next); } catch { /* Keep the URL selection. */ }
    replacePersonalFilter({ performancePeriod: next });
  };
  const zone = businessZone().zoneId;
  // 子组件的读榜 effect 先于父级能力刷新，先让两份榜单加入同一次重试。
  const previousRefresh = useRef(refreshKey);
  const { data, onRetry } = scope.capabilities;
  useEffect(() => {
    if (key && previousRefresh.current !== refreshKey && capabilityStatus("B313", data) === "failed") onRetry();
    previousRefresh.current = refreshKey;
  }, [key, refreshKey, data, onRetry]);
  const current = useSupportRead(key, refreshKey,
    signal => readPerformance(adminId!, "thisMonth", zone, signal));
  const first = useSupportRead(key, refreshKey, signal => readBoard(adminId!, {
    board: "firstPayment", month: dates("thisMonth", zone).to.slice(0, 7),
  }, signal));
  const customers = useSupportRead(key, refreshKey, signal => readBoard(adminId!, { board: "customers" }, signal));
  const other = useSupportRead(key && period !== "thisMonth" ? `${key}|${zone}|${period}` : null, refreshKey,
    signal => readPerformance(adminId!, period, zone, period === "today" || period === "week"
      ? AbortSignal.any([signal, AbortSignal.timeout(3000)]) : signal));
  if (!key) return null;

  const leaderboardLink = (read: PerformanceRead) => {
    const href = read.data && supportHomeLeaderboardHref(state, reach, read.data.target);
    return href ? { href, label: "查看业绩榜" } : undefined;
  };
  const page = current.data?.page;
  const self = page?.self.row;
  const movement = self?.movement;
  const gap = boardExtra(self?.extra)?.gapToPrevious;
  const rank: PersonalRankCardProps = {
    ...boardState(current), leaderboardLink: leaderboardLink(current),
    publishedAt: page && businessListTime(page.publishedAt, page.businessZone).full,
    rank: self?.rank ?? null, isTied: self?.isTied, totalCandidates: page?.candidateCoverage === "COMPLETE" ? page.total : null,
    provisional: page?.state === "PROVISIONAL",
    movement: movement && movement.kind !== "unavailable" ? { direction: movement.kind, places: "places" in movement ? movement.places : undefined } : null,
    gapToHigherUsdt: self?.extra?.gapToPrevious?.value, gapReason: reason(gap),
    gapStatus: gap?.state === "complete" ? "ready" : gap?.state === "partial" ? "pending" : "unavailable",
    firstPaymentBoardRank: subRank(first), customersBoardRank: subRank(customers),
  };
  const read = period === "thisMonth" ? current : other;
  const row = read.data?.page.self.row;
  const totals = row?.performance;
  const mapped = totals && leaderboardTotals(totals);
  const extra = boardExtra(row?.extra);
  const myData = supportHomeM1Href(state, reach, { view: "my-data" });
  const performance: PersonalPerformanceCardProps = {
    ...boardState(read), period, onPeriodChange, rangeNote: read.data?.rangeNote,
    // 无本人行时沿用榜单状态，不依赖首充分项。
    ...(row && read.data?.capability === "failed" && { status: "error", errorDetail: ADMIN_ERROR_MESSAGES.SUPPORT_CONTRACT_MALFORMED }),
    onRetry: () => {
      if (capabilityStatus("B313", data) === "failed") onRetry();
      read.onRetry();
    },
    unrankedTitle: period === "thisMonth" ? undefined : "这段时间没有业绩数据",
    leaderboardLink: leaderboardLink(read), myDataLink: myData ? { label: "在我的数据看按月明细", href: myData } : undefined,
    netContributionUsdt: totals?.amount.value ?? null, netUnavailableReason: reason(mapped?.amount),
    depositUsdt: totals?.inflow.value ?? null, depositUnavailableReason: reason(mapped?.inflow),
    withdrawUsdt: totals?.withdrawal.value ?? null, withdrawUnavailableReason: reason(mapped?.withdrawal),
    depositCustomerCount: row?.extra?.withInflow.value ?? null, depositCountReason: reason(extra?.withInflow),
    withdrawCustomerCount: row?.extra?.withWithdrawal.value ?? null, withdrawCountReason: reason(extra?.withWithdrawal),
    firstPaymentCount: row?.firstPayment.coverage === "complete" && row.firstPayment.value !== null ? Number(row.firstPayment.value) : null,
    firstPaymentBreakdown: row?.firstPaymentBreakdown && { status: "ready", ...row.firstPaymentBreakdown },
    firstPaymentUnavailableReason: row?.firstPayment.reason || "暂时无法确认",
    newBoundCount: row?.extra?.newlyBound.value ?? null, newBoundUnavailableReason: reason(extra?.newlyBound),
  };
  return { rank, performance, loading: [current, first, customers, read].some(block => block.retrying) };
}
