"use client";

import { useEffect, useRef, useState } from "react";
import { businessClock } from "@/lib/admin/business-time";
import { supportClient } from "@/lib/admin/m-support-client";
import { supportContractMalformed } from "@/lib/admin/m-support-read-contract";
import { checkHomeOverview } from "@/lib/admin/support-home-client";
import { supportHomeM1Href, supportHomeSessionHref, type SupportHomeM1Entry } from "@/lib/nav/support-home";
import type { SupportHomeContext } from "../home-context";
import type { SupportCustomerIdentity } from "../types";
import { homeCustomer } from "../use-support-customers";
import { useSupportInbox } from "../use-support-inbox";
import { homeFailureDetail, useHomeAsOf, useSupportRead, type SupportHomeScope } from "../use-support-read";
import { readManagedAgents, type useManagedRoster } from "./use-managed-scope";
import type { ManagedBannerSectionProps, ManagedNowPanelProps, ManagedSeatWallProps } from "./types";

type Roster = ReturnType<typeof useManagedRoster>;
type Inbox = ReturnType<typeof useSupportInbox>;

function m1Href(scope: SupportHomeScope, entry: SupportHomeM1Entry) {
  return scope.m1 ? supportHomeM1Href(scope.state, scope.reach, entry) ?? undefined : undefined;
}

function useFollow(scope: SupportHomeScope) {
  const key = scope.m1 ? scope.key : null;
  const follow = useSupportRead(key, scope.refreshKey, async signal => {
    const snapshot = await supportClient.snapshot({ mode: "MANAGED", groupId: scope.customers?.groupId,
      filter: "TODO", pageNum: 1, pageSize: 1, signal });
    const overview = checkHomeOverview(scope.customers!, snapshot.overview);
    const { customers } = snapshot;
    if (!customers.available || customers.filter !== "TODO" || customers.pageNum !== 1 || customers.records.some(row => row.robot)) {
      supportContractMalformed("home.todo");
    }
    return { count: customers.total, asOf: customers.evaluatedAt, noCycle: overview.counts.dueMaintenanceCustomers === null };
  }, scope.sessionKey);
  const timeLabel = useHomeAsOf(follow.data?.asOf);
  return { ...follow, timeLabel };
}

function useSeatWall(scope: SupportHomeScope, roster: Roster, inbox: Inbox, follow: ReturnType<typeof useFollow>) {
  const key = scope.m1 ? scope.key : null;
  const first = useSupportRead(key, scope.refreshKey, signal => readManagedAgents("FIRST_CONTACT", scope.state.groupId, signal));
  const due = useSupportRead(key, scope.refreshKey, signal => readManagedAgents("DUE", scope.state.groupId, signal));
  const firstContactAsOf = useHomeAsOf(first.data?.asOf);
  const dueMaintenanceAsOf = useHomeAsOf(due.data?.asOf);
  if (!key) return null;
  const policy = inbox?.thresholds.data;
  const byOwner = new Map<number, { count: number; longest: number }>();
  for (const wait of inbox?.waiting ?? []) {
    const current = byOwner.get(wait.ownerId!);
    if (current) current.count++;
    else byOwner.set(wait.ownerId!, { count: 1, longest: wait.minutes }); // 索引已按最长等待降序、按客户去重。
  }
  const href = m1Href(scope, { view: "todo" });
  const noMaintenanceCycle = follow.data?.noCycle;
  const replyLoadFailed = !!inbox?.index.errorDetail && !inbox.index.data;
  const failed = [first.errorDetail && { label: "首次待联系", read: first },
    !noMaintenanceCycle && due.errorDetail && { label: "待维护", read: due }].filter(item => !!item);
  const noticeParts: string[] = [];
  if (replyLoadFailed) {
    const okCols = [
      !first.errorDetail && "首次待联系",
      !noMaintenanceCycle && !due.errorDetail && !follow.errorDetail && "待维护",
    ].filter((label): label is string => Boolean(label));
    noticeParts.push(okCols.length
      ? `会话加载失败，待回复和最久等待写「—」；${okCols.join("、")}照常`
      : "会话加载失败，待回复和最久等待写「—」");
  }
  if (noMaintenanceCycle) noticeParts.push("待维护写「—」：没设维护周期");
  for (const item of failed) {
    noticeParts.push(`${item.label}加载失败：${item.read.errorDetail!.replace(/[。.]+$/, "")}`);
  }
  const hasRetryableFailure = replyLoadFailed || failed.length > 0;
  const notice = noticeParts.length ? {
    tone: replyLoadFailed ? "danger" as const : "warn" as const,
    message: noticeParts.join(" · "),
    onRetry: hasRetryableFailure ? () => {
      if (replyLoadFailed) inbox?.index.onRetry();
      failed.forEach(item => item.read.onRetry());
    } : undefined,
    retrying: hasRetryableFailure
      ? Boolean((replyLoadFailed && inbox?.index.retrying) || failed.some(item => item.read.retrying))
      : undefined,
  } : undefined;
  const props: ManagedSeatWallProps = {
    status: roster.status, errorDetail: roster.errorDetail, onRetry: roster.onRetry, retrying: roster.retrying,
    showReplyMetrics: scope.m3, replyReadAt: inbox?.asOf, replyLoadFailed,
    timeoutPolicy: policy && { remindMinutes: policy.warnMinutes, severeMinutes: policy.closeMinutes },
    noMaintenanceCycle, firstContactAsOf, dueMaintenanceAsOf: noMaintenanceCycle ? undefined : dueMaintenanceAsOf, notice,
    viewAll: href ? { label: "查看待跟进", href } : undefined,
    rows: roster.data?.agents.map(({ adminId, name, agentAccount }) => {
      const wait = byOwner.get(adminId);
      const id = String(adminId);
      return {
        id, agent: { name, account: agentAccount }, href: m1Href(scope, { view: "todo", agentId: id }),
        replyCount: inbox?.waiting ? wait?.count ?? 0 : null, maxWaitMinutes: wait?.longest,
        replyUnavailableReason: inbox?.index.errorDetail ?? "正在加载…",
        firstContactCount: first.data?.rows.get(adminId)?.funds.customerCount ?? null,
        firstContactUnavailableReason: first.status === "loading" ? "正在加载…" : first.errorDetail,
        // 只有工作台明确有周期才接受统计中的 0；没有配置时 DUE 筛选也可能返回空集合。
        dueMaintenanceCount: noMaintenanceCycle === false ? due.data?.rows.get(adminId)?.funds.customerCount ?? null : null,
        dueMaintenanceUnavailableReason: noMaintenanceCycle === undefined ? follow.errorDetail ?? "正在加载…"
          : due.status === "loading" ? "正在加载…" : due.errorDetail,
      };
    }) ?? [],
  };
  return { props, loading: first.retrying || due.retrying };
}

function bannerProps(scope: SupportHomeScope, inbox: Inbox, roster: Roster, alertMinutes: number | null,
  expanded: boolean, close: () => void, openQuickView: (customer: SupportCustomerIdentity) => void): ManagedBannerSectionProps {
  const banner = inbox?.banner;
  if (!inbox || !banner) return {};
  if (banner.tone === "warn") return { sessionFailure: { headline: banner.headline, action: banner.action } };
  const segment = (id: string) => banner.segments?.find(item => item.id === id);
  const group = segment("severe"), self = segment("self"), unassigned = segment("unassigned");
  const policy = inbox.thresholds.data;
  const agents = new Map(roster.data?.agents.map(agent => [agent.adminId, agent]));
  return {
    sub: "负责组会话按客户去重 · 人数见下方「现在」",
    subTitle: "按负责组的全部会话算，一位客户只算一次；人数看下面的「现在」",
    unassignedAlert: unassigned && alertMinutes !== null ? { thresholdMinutes: alertMinutes, action: unassigned.action } : null,
    selfSevereAlert: self && { action: self.action },
    groupSevereAlert: group && policy && { thresholdMinutes: policy.closeMinutes, expanded, action: group.action },
    severeList: group && expanded ? {
      open: true, status: "ready", readAt: inbox.asOf, onClose: close,
      rows: inbox.severe?.map(wait => {
        const customer = homeCustomer(wait.customerId, wait.name);
        const agent = agents.get(wait.ownerId!);
        const href = supportHomeSessionHref(scope.state, scope.reach, { conversationNo: wait.conversationNo });
        return { customer, advisor: agent ? { name: agent.name, account: agent.agentAccount }
          : !wait.owner?.trim() || wait.owner === "Unassigned" ? null : { name: wait.owner },
          waitMinutes: wait.minutes, onOpenQuickView: () => openQuickView(customer),
          sessionAction: href ? { label: scope.write ? "打开会话" : "查看会话", href } : undefined };
      }) ?? [],
    } : null,
  };
}

export function useManagedService(home: SupportHomeContext, scope: SupportHomeScope, roster: Roster,
  memberIds: ReadonlySet<number> | undefined, openQuickView: (customer: SupportCustomerIdentity) => void) {
  const { state, unboundPolicy } = home;
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  const toggle = () => {
    if (!expanded) trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setExpanded(value => !value);
  };
  // 横幅仍原位展开名单；收起后回到原触发处。切回页面时名单没有变化，不抢焦点。
  const focusedFor = useRef(expanded);
  useEffect(() => {
    if (focusedFor.current === expanded) return;
    focusedFor.current = expanded;
    if (expanded) document.querySelector<HTMLButtonElement>(".sh-sup-sevlist button")?.focus();
    else trigger.current?.focus();
  }, [expanded]);
  const self = () => home.replace({ view: "self" });
  const alertMinutes = unboundPolicy.data?.alertMinutes ?? null;
  const follow = useFollow(scope);
  const pool = useSupportRead(scope.m1 ? scope.key : null, scope.refreshKey, async signal => {
    const page = await supportClient.bindingPool({ groupId: scope.customers?.groupId, pageNum: 1, pageSize: 1, signal });
    if (page.pageNum !== 1 || page.records.some(row => row.robot)) supportContractMalformed("home.pool");
    return page.total;
  });
  const inbox = useSupportInbox(scope, { publishInbox: home.publishInbox, memberIds, alertMinutes, severeOpen: expanded,
    onToggleSevere: toggle, onSelf: self, retryFailedTodo: follow.errorDetail ? follow.onRetry : undefined });
  const banner = bannerProps(scope, inbox, roster, alertMinutes, expanded, () => setExpanded(false), openQuickView);
  const wall = useSeatWall(scope, roster, inbox, follow);
  const unassignedHref = inbox && supportHomeSessionHref(state, scope.reach, { tab: "unassigned" });
  const replyHref = m1Href(scope, { view: "todo", filter: "WAITING_REPLY" });
  const staleInbox = inbox?.staleMessage ? `会话${inbox.staleMessage}` : undefined;
  const severeEntry = inbox?.severe?.length && !staleInbox ? inbox.severeEntry : undefined;
  const followClock = follow.readAt ? businessClock(follow.readAt) : undefined;
  const staleFollow = follow.errorDetail && follow.data
    ? `待跟进自动刷新失败，下面是${followClock ? ` ${followClock} ` : "上次加载"}的数据`
    : undefined;
  const stale = [staleInbox, staleFollow].filter(Boolean).join("；");
  const now: ManagedNowPanelProps = {
    status: "ready", sessionReadAt: inbox?.asOf, reconnectingNotice: home.connection?.notice,
    subtitle: state.groupId && inbox ? "当前 · 所选组组员名下和分到本组没人接的会话，一位客户只算一次" : undefined,
    staleNotice: stale ? { message: stale, onRetry: () => {
      if (staleInbox) inbox?.index.onRetry();
      if (staleFollow) follow.onRetry();
    }, retrying: !!staleInbox && inbox?.index.retrying || !!staleFollow && follow.retrying } : undefined,
    sessionError: inbox?.index.errorDetail && !inbox.index.data && !state.groupId ? {
      detail: homeFailureDetail("无人接待和组内待回复暂时不能确定，不代表没有客户在等", inbox.index.errorDetail),
      onRetry: inbox.index.onRetry, retrying: inbox.index.retrying,
    } : null,
    unassigned: inbox && {
      ...inbox.unassignedRead,
      count: inbox.unassigned?.length, maxWaitMinutes: inbox.unassigned?.[0]?.minutes, lane: inbox.unassignedLane,
      exceededThreshold: !!inbox.unassignedOverdue?.length,
      thresholdError: unboundPolicy.error ? { onRetry: unboundPolicy.reload, retrying: unboundPolicy.loading } : null,
      actionLink: unassignedHref ? { label: scope.assign ? "去分配" : "查看", href: unassignedHref } : undefined,
    },
    groupReply: inbox && {
      status: inbox.waiting ? "ready" : inbox.index.errorDetail || (scope.m1 && roster.errorDetail) ? "error" : "loading",
      count: inbox.waiting?.length, lane: inbox.waitLane, severeCount: inbox.severe?.length ?? null,
      severeAction: severeEntry?.href ? { label: "查看严重超时", href: severeEntry.href } : undefined,
      actionLink: replyHref ? { label: "去待跟进", href: replyHref } : undefined,
      policyError: inbox.thresholds.errorDetail ? { onRetry: inbox.thresholds.onRetry, retrying: inbox.thresholds.retrying }
        : severeEntry?.reason ? { message: `严重超时 · ${severeEntry.reason}`,
          onRetry: severeEntry.failed ? scope.capabilities.onRetry : undefined, retrying: severeEntry.failed && scope.capabilities.retrying } : null,
      errorDetail: inbox.index.errorDetail ?? roster.errorDetail,
      onRetry: inbox.index.errorDetail ? inbox.index.onRetry : roster.onRetry,
      retrying: inbox.index.errorDetail ? inbox.index.retrying : roster.retrying,
    },
    pendingAssign: scope.m1 ? { status: pool.status, count: pool.data ?? null, href: m1Href(scope, { view: "pool" }),
      timeLabel: pool.readAt ? businessClock(pool.readAt) : undefined, unavailableReason: pool.errorDetail, onRetry: pool.onRetry, retrying: pool.retrying } : null,
    pendingFollow: scope.m1 ? { status: follow.data ? "ready" : follow.status, count: follow.data?.count ?? null,
      href: m1Href(scope, { view: "todo" }), timeLabel: follow.timeLabel, unavailableReason: follow.errorDetail,
      onRetry: follow.onRetry, retrying: follow.retrying } : null,
    receivableStaff: scope.m1 ? { status: roster.status, available: roster.data?.available ?? null, total: roster.data?.agents.length ?? null,
      href: m1Href(scope, { view: "team" }), readAt: roster.readAt ? businessClock(roster.readAt) : undefined,
      unavailableReason: roster.errorDetail, onRetry: roster.onRetry, retrying: roster.retrying } : null,
    selfReminder: inbox?.self?.length ? { waitingCount: inbox.self.length, maxWaitMinutes: inbox.self[0].minutes,
      waitSeverity: inbox.self[0].tone === "danger" ? "danger" : inbox.self[0].tone === "warn" ? "warn" : "normal", onClick: self } : null,
  };
  return { banner, now, wall: wall?.props, inboxRetry: inbox?.index.onRetry,
    loading: !!(inbox?.index.retrying || inbox?.thresholds.retrying || pool.retrying || follow.retrying || roster.retrying || wall?.loading) };
}
