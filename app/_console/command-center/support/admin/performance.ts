import { boardTotals, leaderboardTotals } from "@/app/components/domain-views/m-tabs/perf-wiring";
import { perfNote } from "@/app/components/domain-views/m-tabs/perf-view";
import { decimalValues } from "@/lib/admin/b0-decimal";
import { businessListTime } from "@/lib/admin/business-time";
import { SupportClientError } from "@/lib/admin/m-support-client";
import { supportContractMalformed } from "@/lib/admin/m-support-read-contract";
import { supportPerformanceAnalyticsClient as analytics } from "@/lib/admin/support-analytics-client";
import {
  bindLeaderboardQuery, LEADERBOARD_RANGE_CONTRACT, supportLeaderboardClient,
  type LeaderboardPage, type LeaderboardQuery,
} from "@/lib/admin/support-leaderboard-client";
import type { AdminSupportGroupRow, AdminSupportPersonRow } from "./types";

export async function readGroupPerformance(month: string, signal: AbortSignal) {
  const calendar = await analytics.months(signal);
  const period = calendar.months.find(entry => entry.month === month);
  if (calendar.generation !== "READY" || !period) throw new SupportClientError(503, undefined, "SUPPORT_ANALYTICS_HISTORY_INCOMPLETE");
  const result = await analytics.query({
    view: "OVERVIEW", basis: "PERIOD_EVENT", from: period.from, to: period.to,
    currency: "USDT", pageNum: 1, pageSize: 1, signal,
  }, calendar.generation);
  if (result.scopeSummary.mode !== "ALL") throw new Error("SUPPORT_READ_SCOPE_INVALID");
  const performance = result.performance;
  if (performance?.window.month !== month) supportContractMalformed("home.groupMonth");
  const rows = result.scopeSummary.groups.map(({ groupId, name }): AdminSupportGroupRow => {
    const group = performance.groups[groupId]?.period;
    if (!group) supportContractMalformed("home.groupPeriod");
    const amount = boardTotals(group).amount;
    return {
      groupId, name: name || "组名未同步",
      performanceUsdt: group.amount.value, performanceUnavailableReason: perfNote(amount),
      firstDepositCount: group.first.value,
      firstDepositUnavailableReason: group.first.status === "PARTIAL" ? "部分数据还在核对" : "暂时无法确认",
    };
  });
  rows.sort(({ performanceUsdt: a }, { performanceUsdt: b }) => {
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    const { difference } = decimalValues(a, b);
    return difference > 0 ? -1 : difference < 0 ? 1 : 0;
  });
  return { rows, asOf: result.asOf };
}

function person(row: LeaderboardPage["rows"][number]): AdminSupportPersonRow {
  if (!row.performance) supportContractMalformed("home.leaderboardPerformance");
  const amount = leaderboardTotals(row.performance).amount;
  return {
    staffId: row.id, agent: { name: row.name, account: row.account }, avatarUrl: row.avatarUrl,
    rank: row.rank, tied: row.isTied,
    performanceUsdt: row.performance.amount.value, performanceUnavailableReason: perfNote(amount),
    pendingAudit: amount.state === "partial",
    firstDepositCount: row.firstPayment.coverage === "complete" && row.firstPayment.value !== null ? Number(row.firstPayment.value) : null,
    firstDepositUnavailableReason: row.firstPayment.reason,
  };
}

async function readRanking(month: string, hasGroups: boolean, signal: AbortSignal) {
  const query: LeaderboardQuery = { board: "netContribution", scope: "all", currency: "USDT", month,
    leaderboardContract: LEADERBOARD_RANGE_CONTRACT, pageNum: 1, pageSize: 20 };
  const read = (q: LeaderboardQuery) => supportLeaderboardClient.page(q, signal, {
    negotiateRange: false, onRangeConfirmed: () => {},
  });
  const first = await read(query);
  const bound = bindLeaderboardQuery(first, query);
  const limit = hasGroups ? 5 : 9;
  const rows: AdminSupportPersonRow[] = [];
  let page = first;
  for (;;) {
    const offset = (page.pageNum - 1) * page.pageSize;
    if (page.matched !== first.matched || page.rows.length !== Math.min(page.pageSize, first.matched - offset)) {
      supportContractMalformed("home.leaderboardPage");
    }
    for (const row of page.rows) {
      if (hasGroups && row.groupName) continue;
      rows.push(person(row));
      if (rows.length === limit) break;
    }
    if (rows.length === limit || offset + page.rows.length >= first.matched) break;
    page = await read({ ...bound, pageNum: page.pageNum + 1 });
  }
  return {
    rows, provisional: page.state === "PROVISIONAL",
    asOf: `截至 ${businessListTime(page.asOf, page.businessZone).short}`,
    statusNote: page.refreshFailed ? "当前显示上次发布的榜单 · 最新一版没有发布成功"
      : page.stale ? "当前显示上次发布的榜单" : undefined,
  };
}

/** 后续页换版时丢弃整份摘录；如重读期间再次换版，交给区块重试。 */
export async function readPeoplePerformance(month: string, hasGroups: boolean, signal: AbortSignal) {
  try {
    return await readRanking(month, hasGroups, signal);
  } catch (error) {
    if (signal.aborted || !(error instanceof SupportClientError) || (error.status === 200 ? error.apiCode : error.status) !== 409
        || !["SUPPORT_LEADERBOARD_VERSION_CHANGED", "SUPPORT_LEADERBOARD_SCOPE_CHANGED"].includes(error.backendMessage ?? "")) throw error;
    return readRanking(month, hasGroups, signal);
  }
}
