"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { rangeDates, rangeStart } from "@/app/components/domain-views/m-tabs/m6-leaderboard-range";
import { absoluteUnitsText } from "@/lib/admin/b0-decimal";
import { businessListTime, businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";
import { displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { isSupportScopeDenial, isSupportSessionExpired, SupportClientError } from "@/lib/admin/m-support-client";
import { supportContractMalformed } from "@/lib/admin/m-support-read-contract";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { supportPerformanceAnalyticsClient } from "@/lib/admin/support-analytics-client";
import {
  bindLeaderboardQuery, LEADERBOARD_RANGE_CONTRACT, LeaderboardUpgrading, supportLeaderboardClient,
  type LeaderboardPage, type LeaderboardQuery,
} from "@/lib/admin/support-leaderboard-client";
import { PERFORMANCE_VERSION } from "@/lib/admin/support-performance-contract";
import { PERFORMANCE_DELAY_NOTE } from "@/lib/admin/support-freshness";
import { replacePersonalFilter, supportHomeLeaderboardHref } from "@/lib/nav/support-home";
import { homeFailureDetail, useSupportRead, type SupportHomeScope } from "../use-support-read";
import type { ManagedGroupOption, ManagedGroupPerformanceProps, ManagedPerfGroupRow, ManagedPerfMemberRow,
  ManagedPerfPeriod, ManagedPerfTotalData } from "./types";

type Row = LeaderboardPage["rows"][number];
const periods: ManagedPerfPeriod[] = ["today", "week", "month", "lastMonth"];
const periodOf = (value: string | null) => value === "thisMonth" ? "month" : periods.find(period => period === value);

function usePeriod(adminId: number | undefined) {
  const params = useSearchParams();
  const preference = `nexion-support-home-performance:${adminId}`;
  const [saved, setSaved] = useState(() => {
    try { return periodOf(localStorage.getItem(preference)); } catch { return undefined; }
  });
  // period 是 A6 运营区的条件，不能跟着组业绩一起改。
  const values = params.getAll("performancePeriod");
  const period = (values.length === 0 ? saved : values.length === 1 && periodOf(values[0])) || "month";
  function onPeriodChange(next: ManagedPerfPeriod) {
    const value = next === "month" ? "thisMonth" : next;
    replacePersonalFilter({ performancePeriod: value });
    setSaved(next);
    try { localStorage.setItem(preference, value); } catch { /* 网址仍保留本次选择。 */ }
  }
  return { period, onPeriodChange };
}

function boardPeriod(period: ManagedPerfPeriod, zone: string) {
  const { to } = rangeDates({ preset: period === "lastMonth" ? "lastMonth" : "today" }, zone);
  if (period === "month" || period === "lastMonth") return { month: to.slice(0, 7) };
  const day = new Date(to);
  if (period === "week") day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
  return { range: "custom" as const, from: day.toISOString().slice(0, 10), to };
}

// 原串按最大小数位对齐再相加，负数和小于一分的金额都不提前舍入。
function sumMoney(rows: Row[], field: "amount" | "inflow" | "withdrawal") {
  const values = rows.map(row => row.performance?.[field].value);
  if (values.some(value => value == null)) return null;
  const parts = values.map(value => value!.split("."));
  const scale = parts.reduce((max, [, fraction]) => Math.max(max, fraction?.length ?? 0), 0);
  const sum = parts.reduce((result, [whole, fraction = ""]) => result + BigInt(whole + fraction.padEnd(scale, "0")), BigInt(0));
  return (sum < BigInt(0) ? "-" : "") + absoluteUnitsText(sum, scale);
}

function firstPayment(row: Row) {
  return row.firstPayment.coverage === "complete" && row.firstPayment.value !== null ? Number(row.firstPayment.value) : null;
}

function sumBoard(rows: Row[]): ManagedPerfTotalData {
  const firstCharge = rows.reduce<number | null>((total, row) => {
    const value = firstPayment(row);
    return total === null || value === null ? null : total + value;
  }, 0);
  return {
    netUsdt: sumMoney(rows, "amount"), depositUsdt: sumMoney(rows, "inflow"), withdrawUsdt: sumMoney(rows, "withdrawal"),
    firstChargeCount: Number.isSafeInteger(firstCharge) ? firstCharge : null,
    netUnavailableReason: "部分组员的业绩额还未确认", depositUnavailableReason: "部分组员的客户入金还未确认",
    withdrawUnavailableReason: "部分组员的客户提现还未确认", firstChargeUnavailableReason: "部分组员的首充人数还未确认",
  };
}

function member(row: Row, href: string): ManagedPerfMemberRow {
  const move = row.movement;
  const rankChange = move.kind === "up" ? move.places : move.kind === "down" ? -move.places : move.kind === "same" ? 0 : move.kind === "new" ? "new" : null;
  return {
    id: row.id, agent: { name: row.name, account: row.account }, avatarUrl: row.avatarUrl, avatarVersion: row.avatarVersion, href,
    rank: row.rank, tied: row.isTied, rankPending: row.rank === null, rankChange, rankChangeReason: move.kind === "new" ? undefined : move.explanation,
    netUsdt: row.performance?.amount.value ?? null, depositUsdt: row.performance?.inflow.value ?? null,
    withdrawUsdt: row.performance?.withdrawal.value ?? null, firstChargeCount: firstPayment(row),
    newBindingsCount: row.extra?.newlyBound.value ?? null,
  };
}

function scopeChanged(error: unknown) {
  return isSupportScopeDenial(error) || isSupportSessionExpired(error)
    || (error instanceof SupportClientError && error.backendMessage === "SUPPORT_LEADERBOARD_SCOPE_CHANGED");
}

async function readBoard(query: LeaderboardQuery, signal: AbortSignal, dataStart?: string, restart = true): Promise<{
  first: LeaderboardPage; rows: Row[]; provisional: boolean; total: ManagedPerfTotalData | null; error?: string;
}> {
  const pageOptions = { negotiateRange: false, onRangeConfirmed: () => undefined, dataStart };
  const first = await supportLeaderboardClient.page(query, signal, pageOptions);
  const rows = [...first.rows];
  const provisional = first.state === "PROVISIONAL" || first.candidateCoverage !== "COMPLETE";
  if (first.generation !== "READY" || first.matched !== first.total || rows.length !== Math.min(first.total, first.pageSize)) {
    supportContractMalformed("home.board");
  }
  const bound = bindLeaderboardQuery(first, query);
  try {
    for (let pageNum = 2; rows.length < first.total; pageNum++) {
      const next = await supportLeaderboardClient.page({ ...bound, pageNum }, signal, pageOptions);
      if (next.queryVersion !== first.queryVersion || next.state !== first.state || next.total !== first.total
          || next.matched !== first.total || next.rows.length !== Math.min(first.pageSize, first.total - rows.length)) {
        supportContractMalformed("home.boardPage");
      }
      rows.push(...next.rows);
    }
    if (new Set(rows.map(row => row.id)).size !== first.total) supportContractMalformed("home.boardRows");
  } catch (cause) {
    if (signal.aborted || scopeChanged(cause)) throw cause;
    if (restart && cause instanceof SupportClientError && (cause.status === 200 ? cause.apiCode : cause.status) === 409
        && cause.backendMessage === "SUPPORT_LEADERBOARD_VERSION_CHANGED") {
      return readBoard(query, signal, dataStart, false);
    }
    // 暂定榜不展示合计；后页失败仍可用第一页展示组员。
    if (provisional) return { first, rows: first.rows, provisional, total: null, error: undefined };
    // 首屏名次已由这一版确认；后续页失效不能再拼，保留第一页，重试从头取。
    return { first, rows: first.rows, provisional, total: null, error: supportContractReadError(cause) ?? displayAdminReadError(cause) };
  }
  // 只取分页 rows；self 和 podium 都是重复的行。
  return { first, rows, provisional, total: provisional ? null : sumBoard(rows), error: undefined };
}

async function readGroup(group: ManagedGroupOption, query: LeaderboardQuery, signal: AbortSignal, dataStart?: string): Promise<ManagedPerfGroupRow> {
  const base = { groupId: group.id, groupName: group.name };
  const incomplete = { ...base, incomplete: true, netUsdt: null, depositUsdt: null, withdrawUsdt: null, firstChargeCount: null };
  try {
    const result = await readBoard({ ...query, groupId: group.id }, signal, dataStart);
    if (result.provisional) return { ...incomplete, incompleteMessage: "这一版名次未定" };
    const { first } = result;
    const asOf = businessListTime(first.asOf, first.businessZone).full;
    const delay = first.refreshFailed ? "最新一版没有发布成功" : first.stale ? PERFORMANCE_DELAY_NOTE : undefined;
    return result.total ? { ...base, ...result.total, asOf, delay } : { ...incomplete, incompleteReason: result.error };
  } catch (cause) {
    if (signal.aborted || isSupportSessionExpired(cause)) throw cause;
    if (scopeChanged(cause)) {
      announcePermissionDenied({ silent: true });
      return { ...incomplete, incompleteMessage: "负责范围已变化，请刷新核对" };
    }
    if (cause instanceof LeaderboardUpgrading) return { ...incomplete, incompleteMessage: "数据正在升级" };
    return { ...incomplete, incompleteMessage: "这个组这次不写：业绩榜加载失败",
      incompleteReason: supportContractReadError(cause) ?? displayAdminReadError(cause) };
  }
}

export function useManagedPerformance(scope: SupportHomeScope, groups: ManagedGroupOption[]) {
  const { period, onPeriodChange } = usePeriod(scope.adminId);
  const { state, refreshKey } = scope;
  const zone = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const key = scope.key && supportHomeLeaderboardHref(state, scope.reach) ? `${scope.key}|${period}|${zone.zoneId}` : null;
  const board = useSupportRead(key, refreshKey, async signal => {
    const dates = boardPeriod(period, zone.zoneId);
    let dataStart: string | undefined;
    let from = dates.from;
    if (from) {
      const calendar = await supportPerformanceAnalyticsClient.months(signal);
      if (calendar.generation === "UPGRADING") throw new LeaderboardUpgrading();
      const oldest = calendar.months.at(-1);
      if (calendar.generation !== "READY" || !oldest) supportContractMalformed("home.boardCalendar");
      dataStart = oldest.from;
      const start = rangeStart(dataStart, oldest.businessZone ?? zone.zoneId);
      if (start.day > from) from = start.day;
    }
    const query: LeaderboardQuery = {
      board: "netContribution", metricVersion: PERFORMANCE_VERSION, leaderboardContract: LEADERBOARD_RANGE_CONTRACT,
      currency: "USDT", scope: "managedGroups", groupId: state.groupId, pageNum: 1, pageSize: 100,
      month: dates.month, from, to: dates.to,
    };
    return { ...await readBoard(query, signal, dataStart), dates, query, dataStart, refreshKey };
  });
  const data = board.data;
  const dates = data?.dates ?? boardPeriod(period, zone.zoneId);
  const href = supportHomeLeaderboardHref(state, scope.reach, dates.range && data?.query.from
    ? { ...dates, from: data.query.from } : dates);
  const breakdown = !!data && !data.provisional && !state.groupId && groups.length > 1;
  const [retry, setRetry] = useState<{ groupId: string; refreshKey: number; attempt: number }>();
  const groupKey = breakdown ? `${key}|${data.query.month ?? data.query.to}|${groups.map(g => g.id).join(",")}` : null;
  const lastRetry = useRef<typeof retry>(undefined);
  const parts = useSupportRead<ManagedPerfGroupRow[]>(groupKey, `${data?.refreshKey}:${retry?.attempt ?? 0}`, (signal, previous) => {
    // 单组重试只作用一次；重显时即使沿用上次的条件，也要重读全部组。
    const single = retry !== lastRetry.current && retry?.refreshKey === refreshKey ? retry.groupId : undefined;
    lastRetry.current = retry;
    return Promise.all(groups.map((group, index) => {
      if (previous && single && single !== group.id) return previous[index];
      return readGroup(group, data!.query, signal, data!.dataStart);
    }));
  });
  if (!key || !href || isSupportScopeDenial(board.cause)) return null;
  const page = data?.first;
  const delay = page?.refreshFailed ? "最新一版没有发布成功"
    : page?.stale ? PERFORMANCE_DELAY_NOTE : undefined;
  const groupDelay = parts.data?.some(row => row.delay) ? "部分组的榜单发布延迟或更新失败" : undefined;
  const props: ManagedGroupPerformanceProps = {
    status: board.cause instanceof LeaderboardUpgrading ? "upgrading" : page?.total === 0 ? "empty" : board.status,
    period, onPeriodChange, asOf: page && businessListTime(page.asOf, page.businessZone).short,
    publishDelayNotice: delay,
    groupPublishDelayNotice: groupDelay,
    provisional: data?.provisional, total: data?.total, totalHidden: !!data?.error,
    totalHiddenReason: homeFailureDetail("业绩榜有一页加载失败，按榜相加会少算；各组和组员照常", data?.error),
    onRetryTotal: board.onRetry, retryingTotal: board.retrying,
    showGroupBreakdown: breakdown,
    groups: parts.data?.map(row => ({ ...row, retrying: parts.retrying && retry?.groupId === row.groupId,
      onRetry: row.incompleteReason ? () => setRetry(old => ({ groupId: row.groupId, refreshKey, attempt: (old?.attempt ?? 0) + 1 })) : undefined })),
    members: data?.rows.map(row => member(row, href)) ?? [],
    totalMemberCount: page?.candidateCoverage === "COMPLETE" ? page.total : undefined,
    viewAll: { label: "查看全部", href }, errorDetail: board.errorDetail, onRetry: board.onRetry, retrying: board.retrying,
  };
  return { props, loading: board.retrying || parts.retrying };
}
