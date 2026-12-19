import { createElement, type ReactNode } from "react";
import { businessDay } from "@/lib/admin/business-time";
import { supportGroupClient } from "@/lib/admin/support-group-client";
import { supportAnalyticsClient } from "@/lib/admin/support-analytics-client";
import { PERFORMANCE_DELAY_MINUTES } from "@/lib/admin/support-freshness";
import { fmtNum } from "@/lib/format";
import { supportHomeLeaderboardHref, supportHomeSessionHref } from "@/lib/nav/support-home";
import { adminSupportPendingRows, type PendingFailure, type PendingRow } from "../../pending";
import type { Block } from "../../use-block";
import type { SupportHomeContext } from "../home-context";
import type { SupportBlockStatus } from "../types";
import { useHomeFeatureRead, useSupportBindings } from "../use-support-bindings";
import { useSupportInbox } from "../use-support-inbox";
import { useHomeAsOf, useSupportHomeScope, useSupportRead, type SupportHomeScope } from "../use-support-read";
import { AdminSupportCard } from "./admin-support-card";
import { readGroupPerformance, readPeoplePerformance } from "./performance";

type Read = Pick<Block<unknown>, "data" | "error" | "loading">;
export type AdminHomeExtension = {
  rows: (PendingRow | PendingFailure)[];
  /** Only pending sources affect the pending total. Card reads affect the header independently. */
  reads: Read[];
  cardReads: Read[];
  polling: boolean;
  card: ReactNode;
};

function source(read: Pick<ReturnType<typeof useSupportRead>, "data" | "errorDetail" | "retrying" | "onRetry"> & { status: SupportBlockStatus }) {
  return { data: read.data ?? null, error: read.errorDetail ?? null,
    loading: read.status === "loading" || read.retrying, reload: read.onRetry };
}

function useAdminPending(scope: SupportHomeScope, home: SupportHomeContext) {
  const { unboundPolicy, publishInbox } = home;
  const inbox = useSupportInbox(scope, { publishInbox, alertMinutes: unboundPolicy.data?.alertMinutes ?? null });
  if (!inbox) return { rows: [], reads: [], polling: false };

  const index = source(inbox.index);
  function pending(count: number | undefined, policy: Read & { reload: () => void }, href: string | null) {
    const error = policy.error ?? index.error;
    const loading = policy.loading || index.loading;
    const read = { data: count ?? null, error, loading };
    if (error) {
      const reason = count !== undefined && inbox?.staleMessage ? `${inbox.staleMessage} · ${fmtNum(count)} 位` : error;
      const onRetry = () => {
        if (policy.error) policy.reload();
        if (index.error) index.reload();
      };
      return { read, item: { status: "unknown" as const, reason, onRetry, retrying: loading } };
    }
    return { read, item: count === undefined ? undefined : { status: "ready" as const, count, href: href ?? undefined } };
  }

  const { state, reach } = scope;
  const unassigned = pending(inbox.unassignedOverdue?.length, unboundPolicy,
    supportHomeSessionHref(state, reach, { tab: "unassigned" }));
  const severe = pending(inbox.severe?.length, source(inbox.thresholds), inbox.severeEntry.href ?? null);
  const severeOverdue = severe.item?.status === "ready"
    ? { ...severe.item, inWaitingReplyFallback: false, sub: inbox.severeEntry.reason } : severe.item;
  const rows = adminSupportPendingRows({ unassignedOverdue: unassigned.item, severeOverdue });
  return {
    rows: rows.map(row => "onRetry" in row || !inbox.asOf ? row : { ...row, sub: row.sub ? `${row.sub} · ${inbox.asOf}` : inbox.asOf }),
    reads: [unassigned.read, severe.read], polling: true,
  };
}

/** ALL only. Use refreshKey for page refresh, the failed source's reload for each retry. */
export function useAdminHomeExtension(home: SupportHomeContext): AdminHomeExtension {
  const scope = useSupportHomeScope(home.state, home.refreshKey, home.state.mode === "ALL");
  const pending = useAdminPending(scope, home);
  const { state, key, reach, m1, refreshKey } = scope;
  const boardHref = supportHomeLeaderboardHref(state, reach);
  const performanceKey = boardHref ? key : null;
  const directoryKey = m1 ? performanceKey : null;
  const directory = useSupportRead(directoryKey, refreshKey, async signal =>
    (await supportGroupClient.groups(signal)).some(group => group.status === "ENABLED"));
  // 只有目录确认没有有效组时才切全员前九；目录失败只在各组报错，待分组仍读榜单。
  const hasGroups = directory.data !== false;
  const awaitingDirectory = directoryKey && directory.status === "loading";
  const groupKey = hasGroups && !awaitingDirectory && !directory.errorDetail ? performanceKey : null;
  const peopleKey = performanceKey && !awaitingDirectory ? `${performanceKey}|${hasGroups}` : null;
  const groups = useSupportRead(groupKey, refreshKey, async signal => {
    const month = businessDay().slice(0, 7);
    return { month, ...await readGroupPerformance(month, signal) };
  });
  const people = useSupportRead(peopleKey, refreshKey, async signal => {
    const month = businessDay().slice(0, 7);
    return { month, ...await readPeoplePerformance(month, hasGroups, signal) };
  });
  const month = groups.data?.month ?? people.data?.month ?? businessDay().slice(0, 7);
  const groupAsOf = useHomeAsOf(groups.data?.asOf, PERFORMANCE_DELAY_MINUTES);
  const groupSource = directory.errorDetail ? directory : groups;
  const cardReads: Read[] = [];
  if (directoryKey) cardReads.push(source(directory));
  if (groupKey) cardReads.push(source(groups));
  if (peopleKey) cardReads.push(source(people));
  const coverage = useHomeFeatureRead(scope, "B315", key, supportAnalyticsClient.platformCoverage);
  const coverageAsOf = useHomeAsOf(coverage.data?.asOf);
  if (key && coverage.status !== "unavailable") cardReads.push(source(coverage));
  const { current, daily, asOf, items, bindings } = useSupportBindings(scope, home.replace);
  if (key && current.status !== "unavailable") cardReads.push(source(current), source(daily));
  const card = key && createElement(AdminSupportCard, {
    performance: performanceKey && boardHref ? {
      monthLabel: `${Number(month.slice(5))} 月`, hasGroups,
      groups: hasGroups ? {
        status: groupSource.status, rows: groups.data?.rows ?? [], asOf: groupAsOf,
        errorDetail: groupSource.errorDetail, onRetry: groupSource.onRetry, retrying: groupSource.retrying,
      } : undefined,
      people: {
        status: people.status, rows: people.data?.rows ?? [], asOf: people.data?.asOf,
        provisional: people.data?.provisional, statusNote: people.data?.statusNote,
        leaderboardLink: { label: "查看全部", href: boardHref },
        errorDetail: people.errorDetail, onRetry: people.onRetry, retrying: people.retrying,
      },
    } : null,
    coverage: { status: coverage.status, asOf: coverageAsOf && `当前 · ${coverageAsOf}`, counts: coverage.data?.counts,
      errorDetail: coverage.errorDetail, onRetry: coverage.onRetry, retrying: coverage.retrying },
    sources: { status: current.status, asOf: asOf && `当前 · ${asOf}`, items,
      errorDetail: current.errorDetail, onRetry: current.onRetry, retrying: current.retrying },
    bindings, bindingsPublishedAt: bindings.publishedAt,
    statisticsStart: daily.data?.from === "2026-11-20" ? daily.data.from : undefined,
  });
  return { ...pending, cardReads, card };
}
