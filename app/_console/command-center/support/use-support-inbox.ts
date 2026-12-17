"use client";

import { useEffect, useMemo } from "react";
import type { SessionConvo } from "@/app/components/domain-views/m-tabs/data";
import { businessClock } from "@/lib/admin/business-time";
import { replyTimeout } from "@/lib/admin/customer-conversations";
import { ADMIN_ERROR_MESSAGES } from "@/lib/admin/error-messages";
import { fetchInbox, fetchMConversationTimeoutPolicy, readInboxPreviews, type ConversationTimeoutPolicy, type InboxRecord } from "@/lib/admin/m-client";
import type { SupportCustomer } from "@/lib/admin/m-support-client";
import { MContentReadError, supportContractMalformed } from "@/lib/admin/m-support-read-contract";
import { capabilityStatus, type CapabilityStatus } from "@/lib/admin/support-home-capabilities";
import { fmtNum } from "@/lib/format";
import { supportHomeM1Href, supportHomeSessionHref } from "@/lib/nav/support-home";
import type { SupportBannerSegment, SupportConclusionBannerProps, SupportWaitLaneProps } from "./types";
import { useSupportRead, type SupportHomeScope } from "./use-support-read";

export type InboxOptions = {
  /** 外层提醒用全份授权索引，不随组筛选重建基线。 */
  publishInbox?: (snapshot: { records: SessionConvo[]; readAt: number }) => void;
  /** 主管必须提供所选范围的当前组员；没读到不能把兼任并集当作组。 */
  memberIds?: ReadonlySet<number>;
  alertMinutes?: number | null;
  /** 最近会话和焦点行需要 M3 的消息类型；仅摘要索引不含类型。 */
  includeMessageKinds?: boolean;
  focus?: SupportCustomer;
  retryFailedTodo?: () => void;
  onToggleSevere?: () => void;
  severeOpen?: boolean;
  onSelf?: () => void;
};

function timeout(waitMinutes: number, policy?: ConversationTimeoutPolicy) {
  if (!policy) return;
  const label = replyTimeout(0, waitMinutes * 60_000, policy.warnMinutes, policy.closeMinutes);
  return label ? waitMinutes >= policy.closeMinutes ? "danger" : "warn" : undefined;
}

// 必须保留最早那条的会话号；M3 的合并行只保留最早时间，号可能属于别的会话。
function waits(rows: SessionConvo[], readAt: number, policy?: ConversationTimeoutPolicy) {
  const earliest = new Map<string, SessionConvo>();
  for (const row of rows) {
    if (!row.pendingReplyCount) continue;
    const previous = earliest.get(row.customerId!);
    if (!previous || row.pendingReplySince! < previous.pendingReplySince!) earliest.set(row.customerId!, row);
  }
  return Array.from(earliest.values()).sort((a, b) => a.pendingReplySince! - b.pendingReplySince!).map(row => {
    const minutes = Math.max(0, Math.floor((readAt - row.pendingReplySince!) / 60_000));
    return { customerId: row.customerId!, conversationNo: row.id, ownerId: row.ownerAdminId, owner: row.owner,
      name: row.customer, minutes, tone: timeout(minutes, policy) };
  });
}

// 先裁路由再按客户取最早一条。路由未知的未回客户不能用已知部分推算总数和最久等待。
export function unassignedWaits(records: InboxRecord[], readAt: number, groupId?: number) {
  const rows = records.filter(row => row.ownerUnbound && !row.archived && !row.robot);
  if (groupId === undefined) return { waits: waits(rows, readAt) };
  if (rows.some(row => !row.routing)) return { errorDetail: ADMIN_ERROR_MESSAGES.M3_CONVERSATION_PAGE_MALFORMED };
  const matched = rows.filter(row => row.routing?.routeState === "GROUP" && row.routing.routeGroupId === groupId);
  const confirmed = waits(matched, readAt);
  if (rows.some(row => row.pendingReplyCount && row.routing?.routeState === "UNKNOWN")) {
    // 确定已超时的客户仍触发横幅，但不把这一部分写成总数。
    return { confirmed, errorTitle: "— · 未知", errorDetail: "没人接的会话现在分不出属于哪个组" };
  }
  return { waits: confirmed };
}

export function severeTodoEntry(state: SupportHomeScope["state"], reach: SupportHomeScope["reach"], capability?: CapabilityStatus) {
  const href = supportHomeM1Href(state, reach, { view: "todo", filter: "SEVERE_OVERDUE" });
  if (!href) return { reason: "无权限" };
  if (capability === "supported") return { href };
  if (capability === "failed") return { reason: ADMIN_ERROR_MESSAGES.SUPPORT_CONTRACT_MALFORMED, failed: true };
  return { reason: capability === "unsupported" ? "暂未开放" : undefined };
}

type Waits = ReturnType<typeof waits>;
function conclusion(scope: SupportHomeScope, options: InboxOptions, failed: boolean, retry: () => void,
  severe?: Waits, self?: Waits, unassignedOverdue?: Waits, policy?: ConversationTimeoutPolicy): SupportConclusionBannerProps | null {
  const { state, reach, write } = scope;
  if (!scope.m3 || state.mode === "ALL") return null;
  const personal = state.mode === "PERSONAL";
  if (failed && options.retryFailedTodo) return { tone: "warn", headline: `${personal ? "待办" : "会话"}加载失败，现在不能确定有没有客户在等`,
    action: { label: "重试", onClick: () => { retry(); options.retryFailedTodo?.(); } } };
  if (failed) return null;
  if (personal) {
    if (!severe?.length || !policy) return null;
    const href = supportHomeSessionHref(state, reach, { conversationNo: severe[0].conversationNo });
    return { tone: "danger", headline: `${fmtNum(severe.length)} 位客户等回复已达 ${policy.closeMinutes} 分钟`,
      sub: "按本人范围的全部会话算，一位客户只算一次",
      action: href ? { href, label: write ? "去回复最久的一位" : "查看会话" } : undefined };
  }
  const segments: SupportBannerSegment[] = [];
  if (unassignedOverdue?.length) {
    const href = supportHomeSessionHref(state, reach, { tab: "unassigned" });
    segments.push({ id: "unassigned", text: `无人接待已达 ${options.alertMinutes} 分钟提醒`,
      action: href ? { href, label: scope.assign ? "去分配" : "查看" } : undefined });
  }
  if (severe?.length) segments.push({ id: "severe", text: policy ? `组内有客户等回复已达 ${policy.closeMinutes} 分钟` : "组内有客户等回复已严重超时",
    action: { label: options.severeOpen ? "收起" : "查看", expanded: !!options.severeOpen, onClick: options.onToggleSevere } });
  if (self?.some(row => row.tone === "danger")) segments.push({ id: "self", text: "你本人也有客户严重超时",
    action: { label: write ? "去回复" : "查看", onClick: options.onSelf } });
  return segments.length ? { tone: "danger", segments, sub: "负责组会话按客户去重 · 人数见下方「现在」", subTitle: "按负责组的全部会话算，一位客户只算一次；人数看下面的「现在」" } : null;
}

export function useSupportInbox(scope: SupportHomeScope, options: InboxOptions = {}) {
  const { state, refreshKey, sessionKey, capabilities } = scope;
  const key = scope.m3 ? scope.key : null;
  const capability = capabilities.data && capabilityStatus("B317", capabilities.data);
  const groupId = scope.customers?.groupId;
  const summaryOnly = !options.includeMessageKinds;
  const singleGroup = scope.m3 && summaryOnly && state.mode === "MANAGED" && groupId !== undefined;
  const includeRouting = singleGroup && capability === "supported";
  // 能力与组目录并读。旧版或能力读取失败仍读基础索引，不能挡住组内待回复。
  const indexKey = singleGroup && !capability ? null : includeRouting ? `${key}|routing` : key;
  const index = useSupportRead<Awaited<ReturnType<typeof fetchInbox>>>(indexKey, refreshKey, async (signal, previous) => {
    const query = { summaryOnly, includeRouting };
    const snapshot = await fetchInbox(query, signal, previous).catch(cause => {
      if (!includeRouting || signal.aborted || !(cause instanceof MContentReadError) || cause.backendMessage !== "M3_CONVERSATION_SNAPSHOT_UNSTABLE"
          || (cause.status === 200 ? cause.apiCode : cause.status) !== 409) throw cause;
      return fetchInbox(query, signal);
    });
    if (snapshot.mode !== (scope.dual ? "MANAGED" : state.mode)) throw new Error("M3_CONVERSATION_SCOPE_CHANGED");
    for (const row of snapshot.records) {
      if (row.archived || row.robot) continue;
      if (!row.customerId || (!row.ownerUnbound && !row.ownerAdminId) || row.pendingReplyCount == null
          || !Number.isSafeInteger(row.pendingReplyCount) || row.pendingReplyCount < 0
          || (row.pendingReplyCount > 0 && !Number.isFinite(row.pendingReplySince))) supportContractMalformed("home.inbox");
    }
    return snapshot;
  }, sessionKey);
  const thresholds = useSupportRead(key, refreshKey, fetchMConversationTimeoutPolicy);
  const { onRetry, readAt, data, errorDetail } = index;
  const { publishInbox, memberIds, focus, alertMinutes } = options;
  // 重显时同一份旧索引不能充当新一轮提醒的基线。
  const snapshot = useMemo(() => data && readAt ? { records: data.records, readAt } : null, [data, readAt]);
  useEffect(() => {
    if (snapshot && !errorDetail) publishInbox?.(snapshot);
  }, [snapshot, publishInbox, errorDetail]);

  const policy = thresholds.data;
  const personal = state.mode === "PERSONAL", managed = state.mode === "MANAGED";
  const visible = data?.records.filter(row => !row.archived && !row.robot);
  const mine = scope.personal ? visible?.filter(row => row.ownerAdminId === scope.adminId) : undefined;
  const assigned = personal ? mine : managed && !memberIds ? undefined : visible?.filter(row => row.ownerAdminId != null
    && (!managed || memberIds!.has(row.ownerAdminId)));
  const waiting = assigned && waits(assigned, readAt!, policy);
  const self = managed && mine ? waits(mine, readAt!, policy) : undefined;
  const routed = !personal && data && (!singleGroup || includeRouting) ? unassignedWaits(data.records, readAt!, groupId) : undefined;
  const unassigned = routed?.waits;
  const routingFailed = singleGroup && capability === "failed";
  const unassignedStatus = singleGroup && capability === "unsupported" ? "unavailable" as const
    : routingFailed || routed?.errorDetail ? "error" as const : unassigned ? "ready" as const : index.status;
  const severe = policy && waiting?.filter(row => row.tone === "danger");
  const unassignedOverdue = alertMinutes != null && alertMinutes > 0
    ? (unassigned ?? routed?.confirmed)?.filter(row => row.minutes >= alertMinutes) : undefined;
  const waitLane: SupportWaitLaneProps | null = waiting ? { waits: waiting.map(row => row.minutes), plain: !policy,
    marks: policy ? [{ minutes: policy.warnMinutes, label: "提醒", tone: "warn" },
      { minutes: policy.closeMinutes, label: "严重超时", tone: "danger" }] : [] } : null;
  const unassignedLane: SupportWaitLaneProps | null = unassigned ? { waits: unassigned.map(row => row.minutes), plain: !unassignedOverdue,
    marks: unassignedOverdue ? [{ minutes: alertMinutes!, label: "提醒", tone: "danger" }] : [] } : null;
  const banner = conclusion(scope, options, !!errorDetail, onRetry, severe, self, unassignedOverdue, policy);

  // 焦点行和回复动作都以 B116 的最新待回号为准，不跟随横幅的最早号。
  const selected = personal && focus?.waitingReply && !focus.robot ? mine?.find(row => row.customerId === focus.customerId
    && row.id === focus.pendingConversationNo && row.pendingReplyCount) : undefined;
  const preview = useSupportRead(selected?.previewId ? `${key}|${selected.id}|${selected.version}` : null, refreshKey, async signal => {
    const [item] = await readInboxPreviews([selected!.previewId!], signal);
    if (!item || item.id !== selected!.previewId || item.version !== selected!.version || item.conversationNo !== selected!.id) {
      throw new Error("M3_CONVERSATION_SNAPSHOT_UNSTABLE");
    }
    return item.lastMessage ?? "";
  });
  if (!key) return null;
  return { index, thresholds, waitLane, unassignedLane, banner, waiting, self, severe, unassigned, unassignedOverdue,
    unassignedRead: { status: unassignedStatus, errorTitle: routed?.errorTitle,
      errorDetail: routingFailed ? ADMIN_ERROR_MESSAGES.SUPPORT_CONTRACT_MALFORMED : routed?.errorDetail ?? errorDetail,
      onRetry: routingFailed ? capabilities.onRetry : onRetry, retrying: routingFailed ? capabilities.retrying : index.retrying },
    severeEntry: severeTodoEntry(state, scope.reach, capability),
    asOf: readAt ? `读取于 ${businessClock(readAt)}` : undefined,
    staleMessage: readAt && errorDetail ? `自动刷新失败，下面是 ${businessClock(readAt)} 的数据` : undefined,
    previewLoading: preview.retrying, previewKind: selected?.lastMessageKind, preview: selected?.lastPreview || preview.data || undefined,
    replyTone: (minutes: number) => timeout(minutes, policy),
    replyHref: (row: SupportCustomer) => row.waitingReply && row.pendingConversationNo && !row.robot
      ? supportHomeSessionHref(state, scope.reach, { conversationNo: row.pendingConversationNo }) : null };
}
