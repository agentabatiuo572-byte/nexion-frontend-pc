"use client";

import { useEffect } from "react";
import type { SessionConvo } from "@/app/components/domain-views/m-tabs/data";
import { watchSupportTodo } from "@/app/components/shell/use-service-badges";
import { businessClock } from "@/lib/admin/business-time";
import { replyTimeout } from "@/lib/admin/customer-conversations";
import { fetchInbox, fetchMConversationTimeoutPolicy, readInboxPreviews, type ConversationTimeoutPolicy } from "@/lib/admin/m-client";
import type { SupportCustomer } from "@/lib/admin/m-support-client";
import { supportContractMalformed } from "@/lib/admin/m-support-read-contract";
import { missingHomeData } from "@/lib/admin/support-home-client";
import { supportHomeSessionHref } from "@/lib/nav/support-home";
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
    return { tone: "danger", headline: `${severe.length} 位客户等回复已达 ${policy.closeMinutes} 分钟`,
      sub: "按本人范围的全部会话算，一位客户只算一次",
      action: href ? { href, label: write ? "去回复最久的一位" : "查看会话" } : undefined };
  }
  const segments: SupportBannerSegment[] = [];
  if (unassignedOverdue?.length) {
    const href = supportHomeSessionHref(state, reach, { tab: "unassigned" });
    segments.push({ id: "unassigned", text: `无人接待已达到 ${options.alertMinutes} 分钟提醒`,
      action: href ? { href, label: scope.assign ? "去分配" : "查看" } : undefined });
  }
  if (severe?.length) segments.push({ id: "severe", text: "组内有客户等回复已严重超时",
    action: { label: options.severeOpen ? "收起" : "查看", expanded: !!options.severeOpen, onClick: options.onToggleSevere } });
  if (self?.some(row => row.tone === "danger")) segments.push({ id: "self", text: "你本人也有客户严重超时",
    action: { label: write ? "去回复" : "查看", onClick: options.onSelf } });
  return segments.length ? { tone: "danger", segments, sub: "人数看下面的「现在」" } : null;
}

export function useSupportInbox(scope: SupportHomeScope, options: InboxOptions = {}) {
  const { state, refreshKey, sessionKey } = scope;
  const key = scope.m3 ? scope.key : null;
  const index = useSupportRead<Awaited<ReturnType<typeof fetchInbox>>>(key, refreshKey, async (signal, previous) => {
    const snapshot = await fetchInbox({ summaryOnly: !options.includeMessageKinds }, signal, previous);
    if (snapshot.mode !== (scope.dual ? "MANAGED" : state.mode)) throw new Error("M3_CONVERSATION_SCOPE_CHANGED");
    for (const row of snapshot.records) {
      if (row.archived || row.robot) continue;
      if (!row.customerId || (!row.ownerUnbound && !row.ownerAdminId) || row.pendingReplyCount == null
          || !Number.isSafeInteger(row.pendingReplyCount) || row.pendingReplyCount < 0
          || (row.pendingReplyCount > 0 && !Number.isFinite(row.pendingReplySince))) supportContractMalformed("home.inbox");
    }
    return snapshot;
  }, true);
  const thresholds = useSupportRead(key, refreshKey, fetchMConversationTimeoutPolicy);
  const { onRetry, readAt, data, errorDetail } = index;
  const { publishInbox, memberIds, focus, alertMinutes } = options;
  useEffect(() => {
    if (key) return watchSupportTodo(sessionKey, onRetry);
  }, [key, sessionKey, onRetry]);
  useEffect(() => {
    if (data && readAt && !errorDetail) publishInbox?.({ records: data.records, readAt });
  }, [data, readAt, publishInbox, errorDetail]);

  const policy = thresholds.data;
  const personal = state.mode === "PERSONAL", managed = state.mode === "MANAGED";
  const visible = data?.records.filter(row => !row.archived && !row.robot);
  const mine = scope.personal ? visible?.filter(row => row.ownerAdminId === scope.adminId) : undefined;
  const assigned = personal ? mine : managed && !memberIds ? undefined : visible?.filter(row => row.ownerAdminId != null
    && (!managed || memberIds!.has(row.ownerAdminId)));
  const waiting = assigned && waits(assigned, readAt!, policy);
  const self = managed && mine ? waits(mine, readAt!, policy) : undefined;
  const unassigned = personal || state.groupId ? undefined : visible && waits(visible.filter(row => row.ownerUnbound), readAt!);
  const severe = policy && waiting?.filter(row => row.tone === "danger");
  const unassignedOverdue = alertMinutes != null && alertMinutes > 0 ? unassigned?.filter(row => row.minutes >= alertMinutes) : undefined;
  const waitLane: SupportWaitLaneProps | null = waiting ? { waits: waiting.map(row => row.minutes), plain: !policy,
    marks: policy ? [{ minutes: policy.warnMinutes, label: "提醒", tone: "warn" },
      { minutes: policy.closeMinutes, label: "严重超时", tone: "danger" }] : [] } : null;
  const unassignedLane: SupportWaitLaneProps | null = unassigned ? { waits: unassigned.map(row => row.minutes), plain: !unassignedOverdue,
    marks: unassignedOverdue ? [{ minutes: alertMinutes!, label: "无人接待提醒", tone: "danger" }] : [] } : null;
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
    unassignedStatus: state.groupId ? missingHomeData("B317") : index.status,
    asOf: readAt ? `读取于 ${businessClock(readAt)}` : undefined,
    staleMessage: readAt && errorDetail ? `自动刷新失败，下面是 ${businessClock(readAt)} 的数据` : undefined,
    previewKind: selected?.lastMessageKind, preview: selected?.lastPreview || preview.data || undefined,
    replyTone: (minutes: number) => timeout(minutes, policy),
    replyHref: (row: SupportCustomer) => row.waitingReply && row.pendingConversationNo && !row.robot
      ? supportHomeSessionHref(state, scope.reach, { conversationNo: row.pendingConversationNo }) : null };
}
