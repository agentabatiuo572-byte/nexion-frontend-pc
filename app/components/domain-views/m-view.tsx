"use client";

/**
 * M 客服中心 — 抽 I8(工单)+ I9(即时会话)重组的独立域。5 子页:
 *   M1 客服总览 / M2 客服工单 / M3 即时会话台 / M4 知识库与处理时限 / M5 话术与模板配置。
 * 业务数据读写后端 content 接口;I.support.* / I.session.* 仅作为子组件视图态适配键。
 * MC 显式 edit 契约:调参传 edit、处置不传。MessageThread 共享组件复用于 M2/M3。
 */
import { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useOptimistic, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { todoSessionReturnHref } from "@/lib/admin/support-todo-route";
import { supportHomeReturnHref } from "@/lib/nav/support-home";
import { useCanSeeHome } from "@/app/components/shell/console-menu";
import { canAccessResolvedPath, resolveVisibleDomains } from "@/lib/nav/console-nav";
import { tabs } from "./page-modules";
import "./m-domain.css";
import { ADMIN_ERROR_MESSAGES, displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { AdminIdentityInline } from "@/app/components/rd";
import { Icon, MessageThread, OperationConfirmModal, usePendingReplayDeadline, useToast, type PendingConfirmRecovery, type ThreadMessage } from "./design-kit";
import { DomainHeader, type DomainViewMeta } from "./domain-header";
import {
  agentIdForName,
  buildMLegacyParams,
  canReadScopedSupport,
  explicitMContentRejectionCode,
  fetchInbox,
  fetchMConversationSnapshot,
  fetchMConversationDetail,
  fetchM3CustomerConversations,
  parseM3ReplySnapshot,
  fetchMContentData,
  initialMContentData,
  readMContentConversations,
  readMContentRoster,
  readSupportRoster,
  readSupportKnowledge,
  readSupportTemplates,
  createMContentActions,
  mContentActions,
  replayMContentWriteRequest,
  sendMContentWriteRequest,
  type MContentData,
  type MLoadConfigWrite,
} from "@/lib/admin/m-client";
import { ORIGINAL_UNKNOWN_TEXT, RETRY_EXPIRED_TEXT, isRetryExpired } from "@/lib/admin/pending-mutation-store";
import { mCommands, type MCommandRecord } from "@/lib/admin/m-pending-commands";
import { blockingSharedWrite, blockingSharedWriteObjects, isMSharedWriteRequest, legacyM3ReleaseSnapshot, M3_ANNOTATION_KEY, M_WRITE_STORAGE_ERROR, m3SharedWriteDraft, mAnnotationObject, mConversationObject, mSharedWriteNext, mSharedWriteRecovery, readMSharedWriteOutcome, sharedAnnotationWrite, sharedWriteRecordObjects, verifyMSharedWriteResult } from "@/lib/admin/m-shared-write-recovery";
import { mQueryFailedText, mRecoveryView } from "@/lib/admin/m-recovery-copy";
import { PendingConfirmRejected } from "@/lib/admin/h-conflict-review";
import { MDomainLoadCoordinator } from "@/lib/admin/m-content-load-coordinator";
import { shouldStartM3ConversationRecovery } from "@/lib/admin/m-conversation-recovery-gate";
import { failClosedSupportAgentsAfterReload, preserveVerifiedSupportAgentsDuringReload } from "@/lib/admin/m-progressive-support-state";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { useConversationStream } from "@/lib/admin/use-conversation-stream";
import { KConfirmModal } from "./k-tabs/confirm-modal";
import { useSupportInboxAlerts } from "@/lib/admin/support-alerts";
import { supportUnboundPolicyClient } from "@/lib/admin/m-support-client";
import { STANDBY_POOL_LABEL, type AdvisorScript, type SessionConvo, type SessionMsg, type SessionReplyTpl, type SessionType, type SupportTicket, type SupportTicketCategory, type SupportTicketPriority } from "./m-tabs/data";
import { MAvatar, ownerLabel } from "./m-tabs/hd-ui";
import type { ConfirmReq, MCtx, M1LiveSource, MActionConfirmReq, MWriteFailure, MWriteFailureHandler, SupportScopeNotice } from "./m-tabs/types";
import { Button, Notice, PageHeader, RdPage } from "@/app/components/rd";
import { shouldSendOnEnter } from "@/lib/keyboard-submit";
import { supportClient, isSupportScopeDenial, supportAssignmentChanged, SupportClientError, agentSwitchText, type SupportMessageInput } from "@/lib/admin/m-support-client";
import { supportLengthHint, identifySavedCustomer, blocksNewSend, failedDraftCopies, closeFailedDraft, restoreFailedDraft, SUPPORT_MESSAGE_MAX_LENGTH, dockCommands, dockDraftKey, refusedMessage, readSavedSends, revokedPrivateTargets, redactCustomerSends, parseConversations as dockParseConvos, pendingSendCustomers, useSendJournalRevision } from "./m-tabs/m-message-journal";
import { MContentReadError } from "@/lib/admin/m-support-read-contract";

const { M1: M1AnalyticsWorkbench, M3: M3DedicatedChat, M4: M4KbSla, M5: M5Page } = tabs;

/**
 * M 域两类写入的命令号共用一张表,靠 fingerprint 前缀分命名空间:
 *   cmd|      逻辑命令 id(`m2:ticket:工单号:escalate:版本` 等,已带动作类型 + 目标 id);
 *             调用点不给 commandKey 时退化为 `参数键\0值\0理由`,参数键即目标对象。
 *   m3direct| M3 标签 / 备注直写(`m3:add-tag:会话号:标签`)
 * 落 sessionStorage:刷新后「写入失败或结果未知」的重试必须仍是同一命令号,后端才能去重。
 */
const commandSlot = (commandFingerprint: string) => `cmd|${commandFingerprint}`;
const directWriteSlot = (fingerprint: string) => `m3direct|${fingerprint}`;
const M_WRITE_INCOMPLETE_ERROR = "F4_PROPOSAL_ORIGINAL_INCOMPLETE";
const M_WRITE_REPLAY_REJECTED = "按原操作重试已被拒绝。原操作结果仍需核实。";
const M_WRITE_NOT_EXECUTED = "原操作没有生效。";
/** 确认框里查到原操作没生效：记录已清，原理由还在框里（OP-93 第 5 步、OP-152）。 */
const M_WRITE_NOT_EXECUTED_CONFIRM = "原操作没有生效，记录已解除，可以重新确认。";
const M_WRITE_READBACK = "原操作结果未知，请到操作记录与审批核对。";
class UnsentMWriteError extends Error {
  constructor(message: string, readonly blocked = false) { super(message); }
}

function sharedWriteBlockReason(record: MCommandRecord | undefined) {
  if (!record) return;
  if (record.replayRejection) return M_WRITE_REPLAY_REJECTED;
  return mSharedWriteRecovery.state(record).capability === "receipt" ? ORIGINAL_UNKNOWN_TEXT : M_WRITE_READBACK;
}

// 持续接待 dock 跨 M 子页 UI 态(只保留组件内存,切页不挂断)。
const DOCK_CONVO_KEY = "I.session.convos";
const DOCK_LAST_KEY = "I.session.ui.lastConvo";
const DOCK_OPEN_KEY = "I.session.ui.dockOpen"; // "1" = 展开面板,否则收为药丸
const DOCK_OFF_KEY = "I.session.ui.dockOff";   // 记录被关闭时的会话 id;坐席切到新会话即自动复现
const dockUiStorageKey = (adminId: number) => `nexion-admin-m-dock-ui-v1:${adminId}`;

function readDockUi(adminId: number): Record<string, string> {
  try {
    const saved = JSON.parse(sessionStorage.getItem(dockUiStorageKey(adminId)) ?? "{}");
    return Object.fromEntries([DOCK_LAST_KEY, DOCK_OPEN_KEY, DOCK_OFF_KEY]
      .filter((key) => typeof saved[key] === "string")
      .map((key) => [key, saved[key]]));
  } catch { return {}; }
}

function inboxQuery(tab: string, adminId?: number) {
  if (tab === "M3") return { summaryOnly: false };
  // M4/M5 也有未读提醒、跨页接待和私有草稿撤权核对。和 M1 一样只要索引和接待窗口的完整行。
  if (!["M1", "M4", "M5"].includes(tab) || !adminId) return undefined;
  return { summaryOnly: true, dock: readDockUi(adminId)[DOCK_LAST_KEY] };
}

// 索引行不带派单号；完整行里的 null 则明确表示没有派单。归属人始终要一致。
function sameConversationOwner(row: SessionConvo, updated: SessionConvo) {
  return row.ownerAdminId === updated.ownerAdminId && (row.assignmentId === undefined || row.assignmentId === updated.assignmentId);
}

function saveDockUi(adminId: number, params: Record<string, string>) {
  try {
    sessionStorage.setItem(dockUiStorageKey(adminId), JSON.stringify(Object.fromEntries(
      [DOCK_LAST_KEY, DOCK_OPEN_KEY, DOCK_OFF_KEY].map((key) => [key, params[key] ?? ""]),
    )));
  } catch { /* storage unavailable; current page still works */ }
}

const FOLD: Record<string, string> = {
  M1: "M1",
  M2: "M2",
  M3: "M3",
  M4: "M4",
  M5: "M5",
};

function templateStatus(value: string | undefined): AdvisorScript["status"] {
  return value === "published" ? "published" : value === "archived" ? "archived" : "draft";
}

/** 后台读了请求并拒绝：写入没有发生。其余（网络、5xx、幂等未决）都不能算没发生。 */
const refusedWrite = (error: unknown) => {
  if (!(error instanceof MContentReadError)) return false;
  const code = error.status === 200 ? error.apiCode : error.status;
  return [400, 403, 404, 409, 422].includes(code ?? 0) && !(error.backendMessage ?? "").startsWith("IDEMPOTENCY_");
};

const M3_SUMMARY = "和客户对话：先回待回复的，客户资料在右边。";

/** 权限刷新可能重挂页面，操作结果由父页面保留（OP-132）。换账号不显示，整页刷新才清。 */
let lastOperationNotice: { adminId?: number; text: string; tone: "danger" | "progress" | "warn" } | null = null;
let lastScopeNotice: (Exclude<SupportScopeNotice, string> & { adminId?: number }) | null = null;

export function MDomainView({ meta }: { meta: DomainViewMeta }) {
  const [toastNode, setToast] = useToast();
  const tab = useMemo(() => FOLD[meta.l2Id] ?? "M1", [meta.l2Id]);
  const authEpoch = useAdminAuth((state) => state.authEpoch);
  const session = useAdminAuth((state) => state.session);
  const search = useSearchParams();
  const fromList = tab === "M3" ? search.get("from") : null;
  const canSeeHome = useCanSeeHome();
  // Join the link's transition. A cancelled navigation releases the pause automatically.
  const [openingWorkbench, setOpeningWorkbench] = useOptimistic(false);
  useLayoutEffect(() => {
    if (tab !== "M3") return;
    const leaving = (event: MouseEvent) => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (link?.origin === location.origin && (link.pathname === "/service/overview" || link.pathname === "/") && !link.target) {
        startTransition(() => setOpeningWorkbench(true));
      }
    };
    window.addEventListener("click", leaving, true);
    return () => window.removeEventListener("click", leaving, true);
  }, [tab, setOpeningWorkbench]);
  const [mc, setActionConfirm] = useState<MActionConfirmReq | null>(null);
  const [replayBlockedConfirm, setReplayBlockedConfirm] = useState<MActionConfirmReq | null>(null);
  const [sharedWriteQueryErrors, setSharedWriteQueryErrors] = useState<Record<string, string>>({});
  const [failedSharedWrites, setFailedSharedWrites] = useState<Record<string, MCommandRecord>>({});
  const [annotationReplayed, setAnnotationReplayed] = useState<MCommandRecord>();
  const [, redrawSharedWrites] = useState(0);
  useSyncExternalStore(mSharedWriteRecovery.subscribe, mSharedWriteRecovery.getRevision, () => 0);
  const nextSharedWriteDeadline = mCommands.list().filter(record => record.sharedWrite && !isRetryExpired(record))
    .map(record => record.expiresAt).sort((left, right) => left - right)[0];
  usePendingReplayDeadline(nextSharedWriteDeadline);
  const [faqDeleteBlock, setFaqDeleteBlock] = useState<string>();
  const actionConfirmRunRef = useRef<MActionConfirmReq | null>(null);
  const confirmCommands = useRef(new WeakMap<MActionConfirmReq, string>());
  const [cf, setCf] = useState<ConfirmReq | null>(null);
  useLayoutEffect(() => {
    if (tab !== "M1" || actionConfirmRunRef.current) return;
    setActionConfirm(null); setReplayBlockedConfirm(null); setCf(null);
  }, [tab]);
  const [mData, setMData] = useState<MContentData | null>(null);
  const [operationNotice, setOperationNotice] = useState(lastOperationNotice);
  const [scopeNotice, setScopeNotice] = useState(lastScopeNotice);
  useEffect(() => {
    const path = tab === "M1" ? "/service/overview" : tab === "M3" ? "/service/sessions" : null;
    if (!path) return;
    return () => {
      // The login recheck remounts the page on the same path.
      if (lastScopeNotice?.page === tab && window.location.pathname !== path) lastScopeNotice = null;
    };
  }, [tab]);
  const [alertMinutes, setAlertMinutes] = useState<number>();
  const supervisesSupport = canReadScopedSupport(session, "service_m3_read")
    && Boolean(session?.supportReadModes?.some((mode) => mode === "MANAGED" || mode === "ALL"));
  useEffect(() => {
    if (!supervisesSupport) return;
    const controller = new AbortController();
    supportUnboundPolicyClient.read(controller.signal).then((policy) => setAlertMinutes(policy.alertMinutes)).catch(() => {
      if (!controller.signal.aborted) setAlertMinutes(undefined);
    });
    return () => controller.abort();
  }, [supervisesSupport, authEpoch]);
  const [conversationSnapshotRevision, setConversationSnapshotRevision] = useState(0);
  useSupportInboxAlerts(mData?.conversationsAvailable ? mData.conversations : null, session?.adminId ?? 0,
    supervisesSupport, alertMinutes ?? null, undefined, tab === "M3" || tab === "M1" ? mData?.inbox ?? null : undefined,
    tab === "M3" ? conversationSnapshotRevision : undefined);
  const [mLoading, setMLoading] = useState(true);
  const [mError, setMError] = useState<string | null>(null);
  const [uiParams, setUiParams] = useState<Record<string, string>>({});
  const mLoadCoordinator = useRef(new MDomainLoadCoordinator());
  const pageReads = useRef<AbortController | null>(null);
  const m1LiveReads = useRef<Partial<Record<M1LiveSource, { pending?: Promise<void>; result?: Partial<MContentData> }>>>({});
  const [liveSourceRefreshing, setLiveSourceRefreshing] = useState<MCtx["liveSourceRefreshing"]>({});
  const mDataAuthEpoch = useRef<number | null>(null);
  const currentAuthEpoch = useRef(authEpoch);
  currentAuthEpoch.current = authEpoch;
  const mDataRef = useRef<MContentData | null>(null);
  const [connectionRevision, setConnectionRevision] = useState(0);
  const safeMData = mDataAuthEpoch.current === authEpoch ? mData : null;
  mDataRef.current = safeMData;

  useEffect(() => {
    setUiParams(session?.adminId ? readDockUi(session.adminId) : {});
  }, [authEpoch, session?.adminId]);

  const reloadMContent = useCallback(async (purpose: "page" | "readback" = "page") => {
    if (currentAuthEpoch.current !== authEpoch) return;
    const generation = mLoadCoordinator.current.beginFullLoad();
    pageReads.current?.abort();
    const controller = purpose === "page" ? new AbortController() : null;
    pageReads.current = controller;
    const liveReads: typeof m1LiveReads.current = {};
    m1LiveReads.current = liveReads;
    if (tab === "M1" || tab === "M3") setLiveSourceRefreshing({});
    const isCurrent = () => !controller?.signal.aborted && currentAuthEpoch.current === authEpoch
      && mLoadCoordinator.current.isFullLoadCurrent(generation);
    // A targeted re-read may finish before the remaining full-load tasks.
    // Their progress must not replace a newer result for either M1 source.
    const applySnapshot = (next: MContentData) => setMData(previous => ({
      ...preserveVerifiedSupportAgentsDuringReload(previous, next),
      // Parallel sections may finish before inbox. Preserve only a pending
      // same-session read, never a failed or denied one.
      ...((tab === "M3" || tab === "M1") && previous?.conversationsAvailable && !next.conversationsAvailable && !next.conversationsFailure
        ? { conversations: previous.conversations, inbox: previous.inbox, conversationsAvailable: true } : {}),
      ...liveReads.conversations?.result,
      ...liveReads.roster?.result,
    }));
    // A changed authenticated session must never inherit the previous
    // operator's seat authority.  Same-session refreshes retain only a
    // previously validated M1 roster while the next M1 read is still pending.
    if (mDataAuthEpoch.current !== authEpoch) {
      mDataAuthEpoch.current = authEpoch;
      setMData(null);
    }
    setMError(null);
    setMLoading(true);
    try {
      // Start the required M3 bundle alongside the inbox instead of after the first response.
      if (tab === "M3") void import("./m-tabs/m3-dedicated-chat").catch(error =>
        console.warn("M3 module preload failed", error));
      const next = await fetchMContentData((partial) => {
        if (!isCurrent()) return;
        applySnapshot(partial);
      }, tab, inboxQuery(tab, useAdminAuth.getState().session?.adminId), controller?.signal);
      if (!isCurrent()) return;
      applySnapshot(next);
      setMError(null);
    } catch (error) {
      if (!isCurrent()) return;
      setMData((previous) => failClosedSupportAgentsAfterReload(previous));
      setMError(displayAdminError(error));
    } finally {
      if (isCurrent()) setMLoading(false);
    }
  }, [authEpoch, tab]);

  const refreshContent = useCallback(() => reloadMContent(tab === "M1" ? "readback" : "page"), [reloadMContent, tab]);

  const refreshLiveSource = useCallback(async (source: M1LiveSource) => {
    const auth = useAdminAuth.getState();
    const permission = source === "conversations" ? "service_m3_read" : "service_m1_read";
    if (tab !== "M1" && !(tab === "M3" && source === "roster")) return;
    if (auth.authEpoch !== authEpoch || !auth.session?.authorities.includes(permission)) return;
    const reads = m1LiveReads.current;
    const signal = pageReads.current?.signal;
    const read = reads[source] ?? (reads[source] = {});
    if (read.pending) return read.pending;
    setLiveSourceRefreshing(previous => ({ ...previous, [source]: true }));
    const conversationGeneration = source === "conversations" ? mLoadCoordinator.current.beginConversationSnapshot() : undefined;
    const completeRead = async () => {
      try {
        const result = source === "conversations" ? await readMContentConversations({ bounded: true, query: inboxQuery(tab, auth.session?.adminId), signal }) : await readMContentRoster(true);
        if (reads !== m1LiveReads.current || useAdminAuth.getState().authEpoch !== authEpoch) return;
        if (conversationGeneration && !mLoadCoordinator.current.isConversationSnapshotCurrent(conversationGeneration)) return;
        read.result = result;
        setMData(previous => ({ ...(previous ?? initialMContentData()), ...result }));
        if (conversationGeneration) setConversationSnapshotRevision(revision => revision + 1);
      } finally {
        read.pending = undefined;
        if (reads === m1LiveReads.current && useAdminAuth.getState().authEpoch === authEpoch) {
          setLiveSourceRefreshing(previous => ({ ...previous, [source]: false }));
        }
      }
    };
    read.pending = completeRead();
    return read.pending;
  }, [authEpoch, tab]);

  const refreshM5Roster = useCallback(async (fresh: boolean, isCurrent: () => boolean) => {
    const roster = await readSupportRoster(fresh);
    if (isCurrent() && currentAuthEpoch.current === authEpoch) {
      setMData(previous => ({
        ...(previous ?? initialMContentData()), ...roster, supportAgentsAvailable: true, supportAgentsError: "none",
      }));
    }
    return roster.supportAgents;
  }, [authEpoch]);

  const refreshKnowledge = useCallback(async () => {
    const next = await readSupportKnowledge();
    if (currentAuthEpoch.current === authEpoch) setMData((previous) => previous && { ...previous, ...next });
    return next.faqs;
  }, [authEpoch]);

  const refreshTemplates = useCallback(async (isCurrent: () => boolean = () => true, signal?: AbortSignal) => {
    const next = await readSupportTemplates(signal);
    if (isCurrent() && currentAuthEpoch.current === authEpoch) {
      setMData(previous => previous || tab === "M5" ? { ...(previous ?? initialMContentData()), ...next } : previous);
    }
  }, [authEpoch, tab]);

  const entryStream = useRef<AbortSignal | null>(null);
  useEffect(() => {
    void reloadMContent();
    // 只在本次进入后的第一次连接核对中复用，重连、撤权或主动重读不复用。
    entryStream.current = tab === "M3" || tab === "M1" ? mLoadCoordinator.current.conversationStreamSignal : null;
    const invalidateEntry = () => {
      if (document.visibilityState === "hidden") entryStream.current = null;
    };
    if (tab === "M3") {
      invalidateEntry();
      document.addEventListener("visibilitychange", invalidateEntry);
    }
    return () => {
      document.removeEventListener("visibilitychange", invalidateEntry);
      pageReads.current?.abort();
      if (tab === "M1") m1LiveReads.current = {};
    };
  }, [authEpoch, reloadMContent, tab]);

  const invalidateScope = useCallback((conversationNo?: string, customerId?: string, notice?: SupportScopeNotice, changedAssignmentKey?: string,
    knownThreads: Pick<SessionConvo, "id" | "customerId">[] = mDataRef.current?.conversations ?? [], assignmentId?: string) => {
    if (useAdminAuth.getState().session?.adminId !== session?.adminId) return;
    const actor = session?.adminId;
    if (changedAssignmentKey && actor) {
      const entry = readSavedSends(actor).find(item => item.row.commandKey === changedAssignmentKey);
      assignmentId = entry?.first?.assignmentId ?? entry?.reply?.expectedAssignmentId
        ?? failedDraftCopies.list().find(copy => copy.commandKey === changedAssignmentKey)?.assignmentId;
      if (!assignmentId) return;
    }
    if (typeof notice === "string" && notice) {
      lastOperationNotice = { adminId: actor, text: notice, tone: "danger" };
      setOperationNotice(lastOperationNotice);
    } else if (notice && typeof notice !== "string") {
      lastScopeNotice = { ...notice, adminId: actor };
      setScopeNotice(lastScopeNotice);
    }
    const cleared = session?.adminId ? redactCustomerSends(session.adminId, knownThreads, customerId, conversationNo, undefined, assignmentId) : undefined;
    customerId = cleared?.customerId ?? customerId;
    const affectedIds = cleared?.affected ?? [];
    if (cleared?.error) { lastOperationNotice = { adminId: session?.adminId, text: cleared.error, tone: "danger" }; setOperationNotice(lastOperationNotice); }
    if (actor && customerId && assignmentId === undefined) {
      const customer = customerId;
      for (const row of readSavedSends(actor)) {
        const id = row.locator.conversationId;
        if (!id || row.locator.customerId || knownThreads.some(thread => thread.id === id)) continue;
        void fetchMConversationDetail(id, undefined, false).then(thread => {
          if (!thread.customerId || useAdminAuth.getState().authEpoch !== authEpoch) return;
          identifySavedCustomer(actor, row.row.commandKey, id, thread.customerId);
          if (thread.customerId === customer) redactCustomerSends(actor, [thread], customer, id, row.row.commandKey, row.reply?.expectedAssignmentId);
        }).catch(() => { /* No customer proof yet. Retain the original for the next snapshot. */ });
      }
    }
    if (assignmentId !== undefined) {
      window.dispatchEvent(new CustomEvent("m3-assignment-invalidated", { detail: { conversationNo, customerId, changedAssignmentKey, cleared } }));
      return;
    }
    mLoadCoordinator.current.beginConversationSnapshot();
    window.dispatchEvent(new CustomEvent("support-scope-invalidated", { detail: { conversationNo, customerId, cleared, changedAssignmentKey } }));
    setMData((previous) => previous ? {
      ...previous,
      inbox: undefined,
      conversations: previous.conversations.filter((conversation) =>
        conversationNo || customerId
          ? conversation.id !== conversationNo && conversation.customerId !== customerId
          : false),
      tickets: previous.tickets.map((ticket) =>
        !conversationNo && !customerId
          || Boolean(conversationNo && ticket.sourceConversationNo === conversationNo)
          || Boolean(customerId && ticket.sourceConversationNo !== "DIRECT" && String(ticket.userId) === customerId)
          ? { ...ticket, contentRestricted: true, subject: "私聊内容仅当前专属客服和客服主管可阅", messages: ticket.messages.filter((message) => message.author === "internal" || message.author === "system") }
          : ticket),
    } : previous);
    void reloadMContent();
    setUiParams((previous) => {
      if ((conversationNo || customerId) && previous[DOCK_LAST_KEY] !== conversationNo && !affectedIds.includes(previous[DOCK_LAST_KEY])) return previous;
      const next = { ...previous, [DOCK_LAST_KEY]: "", [DOCK_OPEN_KEY]: "0" };
      if (session?.adminId) saveDockUi(session.adminId, next);
      return next;
    });
  }, [reloadMContent, session?.adminId, authEpoch]);
  const reconcileConversationSnapshot = useCallback(async (signal: AbortSignal, verifySet = true, handshake = false) => {
    if (signal.aborted) return;
    const checkEntry = handshake && entryStream.current === mLoadCoordinator.current.conversationStreamSignal;
    entryStream.current = null;
    // Let an in-flight M1 retry publish its result before recovery advances the snapshot generation.
    const pendingLiveRead = tab === "M1" ? m1LiveReads.current.conversations?.pending : undefined;
    if (pendingLiveRead) {
      let stopWaiting = () => {};
      const cancelled = new Promise<void>(resolve => { stopWaiting = () => resolve(); });
      signal.addEventListener("abort", stopWaiting, { once: true });
      try {
        await Promise.race([pendingLiveRead, cancelled]);
      } finally {
        signal.removeEventListener("abort", stopWaiting);
      }
      if (signal.aborted) return;
    }
    // 核对没变化时不打断并行中的会话详情；若要替换快照，发布前再让旧详情失效。
    let generation = checkEntry ? mLoadCoordinator.current.captureConversationSnapshot() : mLoadCoordinator.current.beginConversationSnapshot();
    const snapshotAuthEpoch = authEpoch;
    const query = inboxQuery(tab, session?.adminId);
    // A preview refresh can finish before the initial knowledge and template reads.
    // Preserve its scoped result (including denial) when those reads publish later.
    const publishConversations = (result: Partial<MContentData>) => {
      if (checkEntry) generation = mLoadCoordinator.current.beginConversationSnapshot();
      if (query) m1LiveReads.current.conversations = { result };
      setMData(previous => previous && { ...previous, ...result });
      setConversationSnapshotRevision(revision => revision + 1);
    };
    let inbox: MContentData["inbox"];
    if (query) {
      try {
        inbox = await fetchInbox(query, signal, verifySet ? mDataRef.current?.inbox : undefined);
      } catch (cause) {
        if (!signal.aborted && mLoadCoordinator.current.isConversationSnapshotCurrent(generation)
            && useAdminAuth.getState().authEpoch === snapshotAuthEpoch && cause instanceof MContentReadError
            && (cause.status === 403 || cause.apiCode === 403)) {
          publishConversations({ inbox: undefined, conversations: [], conversationsError: undefined,
            conversationsAvailable: false, conversationsDenied: true, conversationsFailure: "permission" });
        }
        throw cause;
      }
    }
    const conversations = inbox?.records ?? await fetchMConversationSnapshot(signal, verifySet);
    if (signal.aborted) return;
    if (!mLoadCoordinator.current.isConversationSnapshotCurrent(generation) || mDataAuthEpoch.current !== snapshotAuthEpoch) {
      throw new Error("M3_CONVERSATION_SNAPSHOT_SUPERSEDED");
    }
    const previousThreads = mDataRef.current?.conversations ?? [];
    // fetchInbox 仅在服务端确认范围和版本都没变时返回原对象。详情可能比列表先更新，另核对会话和归属。
    const unchanged = checkEntry && inbox && inbox === mDataRef.current?.inbox
      && previousThreads.length === conversations.length && previousThreads.every((thread, index) => {
        const row = conversations[index];
        return thread.id === row.id && thread.version === row.version && thread.customerId === row.customerId
          && thread.ownerAdminId === row.ownerAdminId && thread.assignmentId === row.assignmentId
          && thread.status === row.status && thread.lastPublicMessageId === row.lastPublicMessageId && thread.unread === row.unread;
      });
    if (!unchanged) {
      if (handshake && tab === "M3") setConnectionRevision(revision => revision + 1);
      publishConversations({ conversations, inbox, conversationsAvailable: true, conversationsError: undefined,
        conversationsFailure: undefined, conversationsDenied: false });
    }
    // Private drafts and pending sends still require independent revocation checks.
    if (!session?.adminId) return;
    const revoked = await revokedPrivateTargets(session.adminId, previousThreads, conversations, signal);
    if (!revoked.length || signal.aborted || useAdminAuth.getState().authEpoch !== snapshotAuthEpoch
      || !mLoadCoordinator.current.isConversationSnapshotCurrent(generation)) return;
    const knownThreads = [...previousThreads, ...conversations, ...revoked.flatMap(target =>
      target.conversationId ? [{ id: target.conversationId, customerId: target.customerId }] : [])];
    const clearedCustomers = new Set<string>();
    for (const { conversationId, customerId, assignmentId } of revoked) {
      const key = JSON.stringify([customerId, assignmentId, !customerId || assignmentId === "" ? conversationId : undefined]);
      if (clearedCustomers.has(key)) continue;
      invalidateScope(conversationId, customerId, undefined, undefined, knownThreads, assignmentId);
      clearedCustomers.add(key);
    }
  }, [authEpoch, session?.adminId, invalidateScope, tab]);
  const loadConversationDetail = useCallback(async (no: string, signal?: AbortSignal, includeCustomerProfile = true) => {
    const detailEpoch = authEpoch;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const generation = mLoadCoordinator.current.captureConversationSnapshot();
      const detail = await fetchMConversationDetail(no, signal, includeCustomerProfile);
      if (signal?.aborted) return;
      if (mDataAuthEpoch.current !== detailEpoch) throw new Error("会话身份已变化，请重新打开会话。");
      if (!mLoadCoordinator.current.isConversationSnapshotCurrent(generation)) continue;
      const row = mDataRef.current?.conversations.find((conversation) => conversation.id === no);
      if (!row || row.ownerAdminId !== detail.ownerAdminId || row.assignmentId !== detail.assignmentId) {
        throw new Error("会话归属或版本已变化，请刷新会话列表。");
      }
      if (row.version > detail.version) return;
      setMData((previous) => {
        if (!previous) return previous;
        const index = previous.conversations.findIndex((conversation) => conversation.id === no);
        if (index < 0 || previous.conversations[index].version > detail.version || previous.conversations[index].ownerAdminId !== detail.ownerAdminId || previous.conversations[index].assignmentId !== detail.assignmentId) return previous;
        const conversations = previous.conversations.slice();
        // Message-only history reads must not replace an already verified profile with list placeholders.
        const prior = conversations[index];
        const withHolder = { ...detail, holder: detail.holder === undefined ? prior.holder : detail.holder, robot: Boolean(detail.robot || prior.robot) };
        conversations[index] = includeCustomerProfile ? withHolder : { ...withHolder, profile: prior.profile, customer: prior.customer };
        return { ...previous, conversations };
      });
      return detail;
    }
    throw new Error("会话列表正在刷新，请稍后再打开详情。");
  }, [authEpoch]);
  const customerReads = useRef(new Map<string, { signal?: AbortSignal; again: boolean }>());
  const refreshLiveConversation = useCallback(async (no: string, signal?: AbortSignal) => {
    if (signal?.aborted) return;
    const row = mDataRef.current?.conversations.find(conversation => conversation.id === no);
    const requireSnapshot = async () => {
      if (signal) return true as const;
      await reconcileConversationSnapshot(new AbortController().signal);
    };
    if (!row?.customerId) return requireSnapshot();
    if (tab === "M1") {
      // 小窗接待中，其他客户的消息只更新那个客户，避免整份快照打断正在输入的草稿。
      const dock = uiParams[DOCK_LAST_KEY];
      const open = uiParams[DOCK_OPEN_KEY] === "1" && dock && uiParams[DOCK_OFF_KEY] !== dock;
      const active = open && mDataRef.current?.conversations.find(conversation => conversation.id === dock);
      if (!active || active.customerId === row.customerId) return requireSnapshot();
    }
    const customerId = row.customerId;
    const reads = customerReads.current;
    const running = reads.get(customerId);
    if (running && !running.signal?.aborted) { running.again = true; return; }
    const entry = { signal, again: false };
    reads.set(customerId, entry);
    try {
      do {
        entry.again = false;
        const generation = mLoadCoordinator.current.captureConversationSnapshot();
        const list = await fetchM3CustomerConversations(customerId, signal);
        if (signal?.aborted || useAdminAuth.getState().authEpoch !== authEpoch) return;
        if (!mLoadCoordinator.current.isConversationSnapshotCurrent(generation)) return requireSnapshot();
        const original = mDataRef.current?.conversations.filter(conversation => conversation.customerId === customerId) ?? [];
        const byNo = new Map(list?.map(conversation => [conversation.id, conversation]));
        if (!list || list.length !== original.length || original.some(conversation => {
          const updated = byNo.get(conversation.id);
          return !updated || !sameConversationOwner(conversation, updated);
        })) return requireSnapshot();
        setMData(previous => previous && {
          ...previous,
          inbox: undefined,
          conversations: previous.conversations.map(conversation => {
            const updated = byNo.get(conversation.id);
            return updated && conversation.customerId === customerId && sameConversationOwner(conversation, updated) && conversation.version <= updated.version
              ? { ...conversation, ...updated, previewId: undefined, robot: Boolean(updated.robot ?? conversation.robot), messages: conversation.messages, profile: conversation.profile,
                customer: conversation.customer, detailReady: conversation.id !== no && updated.version === conversation.version && conversation.detailReady,
                writeState: conversation.status === updated.status ? conversation.writeState : undefined }
              : conversation;
          }),
        });
      } while (entry.again && !signal?.aborted);
    } catch (cause) {
      if (signal?.aborted || useAdminAuth.getState().authEpoch !== authEpoch) return;
      if (isSupportScopeDenial(cause)) invalidateScope(no, customerId);
      else throw cause;
    } finally {
      if (reads.get(customerId) === entry) reads.delete(customerId);
    }
  }, [authEpoch, invalidateScope, reconcileConversationSnapshot, tab, uiParams]);

  const applyReplySnapshot = (no: string, receipt: unknown) => {
    const updated = parseM3ReplySnapshot(receipt);
    const original = mDataRef.current?.conversations.find(row => row.id === no);
    if (!updated || !original || updated.id !== no || updated.customerId !== original.customerId || updated.ownerAdminId !== original.ownerAdminId) {
      void refreshLiveConversation(no).catch(() => {});
      return;
    }
    setMData(previous => previous && {
      ...previous,
      conversations: previous.conversations.map(row => row.id === no && row.customerId === updated.customerId
        && row.ownerAdminId === updated.ownerAdminId && row.assignmentId === original.assignmentId && row.version < updated.version
        ? { ...row, detailReady: false, version: updated.version, lastTs: updated.lastTs, lastHumanTs: updated.lastHumanTs, lastPublicMessageId: updated.lastPublicMessageId,
          ownerAgentIdentity: updated.ownerAgentIdentity,
          lastPreview: updated.lastPreview, previewId: undefined, lastMessageKind: updated.lastMessageKind, unread: updated.unread,
          pendingReplyCount: updated.pendingReplyCount, pendingReplySince: updated.pendingReplySince, status: updated.status, robot: Boolean(updated.robot || row.robot) }
        : row),
    });
    if (!conversationStreamReady) void refreshLiveConversation(no).catch(() => {});
  };
  const m3RecoveryEnabled = shouldStartM3ConversationRecovery({
    hasM3ReadAuthority: canReadScopedSupport(session, "service_m3_read"),
    hasMContentSnapshot: Boolean(safeMData),
    isMContentLoading: mLoading,
  });
  const { ready: conversationStreamReady, reconnecting: conversationReconnecting, reconnectExhausted, retry: retryConversationStream } = useConversationStream({
    onEvent: refreshLiveConversation,
    onReconnectSnapshot: (signal, handshake) => reconcileConversationSnapshot(signal, true, handshake),
    onScopeInvalidated: invalidateScope,
    lifecycleSignal: mLoadCoordinator.current.conversationStreamSignal,
    enabled: m3RecoveryEnabled,
  });

  const legacyParams = useMemo(() => (safeMData ? buildMLegacyParams(safeMData) : {}), [safeMData]);
  const mergedParams = useMemo(
    () => ({ ...uiParams, ...legacyParams }),
    [uiParams, legacyParams],
  );
  const m3WriteQualifiedRef = useRef({ authEpoch, adminId: session?.adminId, qualified: false });
  const superOperator = session?.role === "super" || session?.role === "superadmin";
  m3WriteQualifiedRef.current = { authEpoch, adminId: session?.adminId, qualified: Boolean(session?.adminId
    && (superOperator || session?.authorities?.includes("service_m3_write"))
    && (superOperator || !session?.authorities?.includes("service_m1_read") || safeMData?.supportAgentsAvailable)) };

  const syncAnnotationWrite = useCallback(async () => {
    // Keep the open profile mounted so its other annotation draft survives.
    try {
      await reconcileConversationSnapshot(new AbortController().signal);
      if (currentAuthEpoch.current !== authEpoch) return false;
      lastOperationNotice = { adminId: session?.adminId, text: "客户标注已保存。", tone: "progress" };
    } catch (error) {
      if (currentAuthEpoch.current !== authEpoch) return false;
      if (error instanceof MContentReadError && [403, 404].includes(error.status)) invalidateScope();
      lastOperationNotice = { adminId: session?.adminId, text: `客户标注已保存，但会话刷新失败，请手动刷新 · ${displayAdminError(error)}`, tone: "warn" };
    }
    setOperationNotice(lastOperationNotice);
    return true;
  }, [authEpoch, reconcileConversationSnapshot, invalidateScope, session?.adminId]);

  const runMWrite = useCallback(
    async (key: string, value: string, meta?: { action?: string; reason?: string; idempotencyKey?: string; commandKey?: string; replayKey?: string; onBackendResult?: (result: unknown) => void; onFailure?: MWriteFailureHandler }): Promise<boolean> => {
      if (isMUiKey(key)) {
        setUiParams((prev) => {
          const next = { ...prev, [key]: value };
          if (session?.adminId) saveDockUi(session.adminId, next);
          return next;
        });
        return true;
      }
      const m3Write = ["I.session.convos", "I.session.ticket.__create", "I.session.archiveBatch.__create"].includes(key);
      const m3Annotation = key === M3_ANNOTATION_KEY;
      const activeConfirm = actionConfirmRunRef.current;
      const reportFailure = (message: string, kind: MWriteFailure["kind"] = "failed"): false => {
        if (meta?.onFailure) meta.onFailure(message, { kind, message });
        else setToast(message, kind === "failed" ? "error" : "warn");
        return false;
      };
      if (m3Write
        && (!m3WriteQualifiedRef.current.qualified || m3WriteQualifiedRef.current.authEpoch !== authEpoch || m3WriteQualifiedRef.current.adminId !== session?.adminId)) {
        return reportFailure(!session?.adminId || m3WriteQualifiedRef.current.authEpoch !== authEpoch || m3WriteQualifiedRef.current.adminId !== session?.adminId
          ? "当前登录身份未读取或已变化，暂不能执行此操作。请刷新页面重新登录后再操作。"
          : !superOperator && !session?.authorities?.includes("service_m3_write")
            ? "当前账号没有专属会话操作权限，暂不能执行此操作。请联系管理员核对账号权限。"
            : "当前坐席资料未成功读取，暂不能执行此操作。请刷新页面；仍失败时请联系管理员核对坐席配置。", "blocked");
      }
      if (m3Annotation && !superOperator && !session?.authorities?.includes("service_m3_write")) return reportFailure(displayAdminError("ADMIN_PERMISSION_DENIED"), "blocked");
      const fingerprint = `${key}\u0000${value}\u0000${meta?.reason?.trim() ?? ""}`;
      const requestedFingerprint = meta?.commandKey ?? fingerprint;
      const closeMatch = key === "I.session.convos" ? /^m3:close:(.+):(\d+)$/.exec(requestedFingerprint) : null;
      const reportReplayRejected = (): false => {
        if (activeConfirm && !m3Write && !m3Annotation) setReplayBlockedConfirm(activeConfirm);
        return reportFailure(M_WRITE_REPLAY_REJECTED, "blocked");
      };
      const records = mCommands.list();
      // Resolve an earlier end command before accepting a later version of that same conversation.
      const attempt = records.filter((record) => record.fingerprint === commandSlot(requestedFingerprint)
        || Boolean(closeMatch && /^cmd\|m3:close:(.+):\d+$/.exec(record.fingerprint)?.[1] === closeMatch[1]))
        .sort((left, right) => left.createdAt - right.createdAt)[0];
      const original = meta?.replayKey ? records.find((record) => record.commandKey === meta.replayKey)
        : attempt ?? (meta?.idempotencyKey
          ? records.find((record) => record.commandKey === meta.idempotencyKey)
          : records.find((record) => record.paramFingerprint === fingerprint));
      if (meta?.replayKey && !original) return reportFailure(displayAdminError("PENDING_QUERY_UNAVAILABLE"), "blocked");
      const idempotencyKey = original?.commandKey
        ?? meta?.idempotencyKey
        ?? `m-${Date.now()}-${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
      const requestedSlot = commandSlot(requestedFingerprint);
      const slot = original?.fingerprint ?? requestedSlot;
      if (original?.replayRejection) return reportReplayRejected();
      if (original && isRetryExpired(original)) return reportFailure(RETRY_EXPIRED_TEXT);
      let sent = false;
      let writeConfirmed = false;
      try {
        let backendResult: unknown;
        if (original) {
          const request = original.sharedWrite;
          if (!isMSharedWriteRequest(request, key) || m3Annotation && !sharedAnnotationWrite(original)) return reportFailure(displayAdminError(M_WRITE_INCOMPLETE_ERROR));
          if (key.startsWith("I.support.advisorAssignment.") && !superOperator && !session?.authorities?.includes("service_m1_write")) {
            return reportFailure(displayAdminError("ADMIN_PERMISSION_DENIED"), "blocked");
          }
          const replay = mSharedWriteNext(original, true);
          if (!replay.canRetry) return reportFailure(replay.block, "blocked");
          if (request.customerId) {
            try { await verifyMConversationOwner(request.customerId, session?.adminId); }
            catch (error) { return reportFailure(displayAdminError(error)); }
            if (isRetryExpired(original)) return reportFailure(RETRY_EXPIRED_TEXT);
          }
          if (useAdminAuth.getState().authEpoch !== authEpoch) return reportFailure(displayAdminError("ADMIN_AUTH_REQUIRED"));
          if (!mCommands.isDurablyStored(slot, idempotencyKey)) return reportFailure(displayAdminError(M_WRITE_STORAGE_ERROR));
          const blocking = sharedWriteBlockReason(blockingSharedWriteObjects(sharedWriteRecordObjects(original), idempotencyKey));
          if (blocking) return reportFailure(blocking, "blocked");
          backendResult = await mSharedWriteRecovery.replay(original, async () => {
            sent = true;
            const result = await replayMContentWriteRequest(request, idempotencyKey);
            verifyMSharedWriteResult(request, result);
            return result;
          });
        } else {
          const closeBaseline = closeMatch ? originalM3CloseBaseline(requestedFingerprint, value) : undefined;
          if (closeMatch && (!closeBaseline || meta?.reason === undefined)) {
            return reportFailure("原会话结束请求的版本或理由无法核对，请保留原操作并核对结果。");
          }
          let customerId: string | null = null;
          const writeActions = createMContentActions(async <T,>(path: string, init?: RequestInit) => {
            const request = { key, path, method: init?.method, body: init?.body, customerId };
            if (!isMSharedWriteRequest(request, key)) throw new UnsentMWriteError(M_WRITE_INCOMPLETE_ERROR);
            if (useAdminAuth.getState().authEpoch !== authEpoch) throw new UnsentMWriteError("ADMIN_AUTH_REQUIRED");
            const blocking = sharedWriteBlockReason(blockingSharedWrite(request));
            if (blocking) throw new UnsentMWriteError(blocking, true);
            mCommands.remember(slot, idempotencyKey, { paramFingerprint: fingerprint, sharedWrite: request });
            if (!mCommands.isDurablyStored(slot, idempotencyKey)) {
              mCommands.forget(slot, idempotencyKey);
              throw new UnsentMWriteError(M_WRITE_STORAGE_ERROR);
            }
            if (activeConfirm && m3Write) confirmCommands.current.set(activeConfirm, idempotencyKey);
            redrawSharedWrites(n => n + 1);
            sent = true;
            const result = await sendMContentWriteRequest<T>(request, idempotencyKey);
            verifyMSharedWriteResult(request, result);
            return result;
          });
          const baseline = closeBaseline ? { ...legacyParams, [key]: closeBaseline } : legacyParams;
          backendResult = await applyMBackendWrite(key, value, baseline, safeMData, { ...meta, idempotencyKey }, writeActions, (id) => { customerId = id; });
        }
        writeConfirmed = true;
        if (m3Annotation && original) {
          mSharedWriteRecovery.settleAcknowledged(original);
          if (currentAuthEpoch.current === authEpoch) setAnnotationReplayed(original);
          return syncAnnotationWrite();
        }
        if (key === "I.session.convos" || key === "I.session.archiveBatch.__create") {
          lastOperationNotice = { adminId: session?.adminId, text: closeMatch ? "会话已标记为已解决。" : `${meta?.action || "会话操作"}已完成。`, tone: "progress" };
          setOperationNotice(lastOperationNotice);
        }
        await reloadMContent("readback");
        if (original) mSharedWriteRecovery.settleAcknowledged(original);
        else {
          mCommands.forget(slot, idempotencyKey);
          redrawSharedWrites(n => n + 1);
        }
        if (closeMatch && attempt && slot !== requestedSlot) {
          if (activeConfirm) setActionConfirm((current) => current === activeConfirm ? null : current);
          setToast("原会话结束操作已确认，请刷新后重新确认当前会话。", "info");
          return false;
        }
        meta?.onBackendResult?.(backendResult);
        return true;
      } catch (error) {
        if (error instanceof UnsentMWriteError) return reportFailure(displayAdminError(error), error.blocked ? "blocked" : "failed");
        const rejectionCode = sent && !writeConfirmed ? explicitMContentRejectionCode(error) : undefined;
        if (rejectionCode && original) {
          if (!m3Annotation) await reloadMContent("readback");
          return reportReplayRejected();
        }
        const rejected = rejectionCode !== undefined;
        if (rejected) {
          mCommands.forget(slot, idempotencyKey);
          redrawSharedWrites(n => n + 1);
        }
        if (!m3Annotation) await reloadMContent("readback");
        const message = m3Write && error instanceof MContentReadError && error.backendMessage === "ADMIN_AUTH_REQUIRED"
          ? "登录已失效，请重新登录。" : displayAdminError(error);
        if (!sent || rejected || writeConfirmed) return reportFailure(message, "failed");
        const saved = mCommands.list().find(record => record.commandKey === idempotencyKey);
        const queryable = saved && mSharedWriteRecovery.state(saved).capability === "receipt";
        return reportFailure(queryable ? ORIGINAL_UNKNOWN_TEXT : M_WRITE_READBACK, "unknown");
      }
    },
    [legacyParams, safeMData, reloadMContent, setToast, session?.adminId, session?.authorities, superOperator, authEpoch, syncAnnotationWrite],
  );

  const runM3DirectWrite = useCallback(async (
    convoId: string,
    fingerprint: string,
    write: (actions: typeof mContentActions, idempotencyKey: string) => Promise<unknown>,
    onFailure?: (message: string) => void,
  ): Promise<boolean> => {
    if (currentAuthEpoch.current !== authEpoch) return false;
    const reportFailure = (message: string) => {
      if (onFailure) { onFailure(message); return false; }
      throw new Error(message);
    };
    const customerId = safeMData?.conversations.find(row => row.id === convoId)?.customerId;
    if (!customerId) return reportFailure(displayAdminError(M_WRITE_INCOMPLETE_ERROR));
    const blocking = sharedWriteBlockReason(blockingSharedWriteObjects([mConversationObject(convoId), mAnnotationObject(customerId)]));
    if (blocking) return reportFailure(blocking);

    const slot = directWriteSlot(fingerprint);
    const idempotencyKey = `m3-${Date.now()}-${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
    const activeConfirm = onFailure ? actionConfirmRunRef.current : null;
    let sent = false;
    const actions = createMContentActions(async <T,>(path: string, init?: RequestInit) => {
      const request = { key: M3_ANNOTATION_KEY, path, method: init?.method, body: init?.body, customerId };
      if (!isMSharedWriteRequest(request, M3_ANNOTATION_KEY)) throw new UnsentMWriteError(M_WRITE_INCOMPLETE_ERROR);
      mCommands.remember(slot, idempotencyKey, { sharedWrite: request });
      if (!mCommands.isDurablyStored(slot, idempotencyKey)) {
        mCommands.forget(slot, idempotencyKey);
        throw new UnsentMWriteError(M_WRITE_STORAGE_ERROR);
      }
      if (activeConfirm) confirmCommands.current.set(activeConfirm, idempotencyKey);
      redrawSharedWrites(n => n + 1);
      sent = true;
      return sendMContentWriteRequest<T>(request, idempotencyKey);
    });
    try {
      await write(actions, idempotencyKey);
    } catch (error) {
      if (currentAuthEpoch.current !== authEpoch) return false;
      const rejected = sent && refusedWrite(error);
      if (rejected) {
        mCommands.forget(slot, idempotencyKey);
        redrawSharedWrites(n => n + 1);
      }
      return reportFailure(!sent || rejected ? displayAdminError(error) : M_WRITE_READBACK);
    }
    if (currentAuthEpoch.current !== authEpoch) return false;
    mCommands.forget(slot, idempotencyKey);
    redrawSharedWrites(n => n + 1);
    return syncAnnotationWrite();
  }, [authEpoch, safeMData, syncAnnotationWrite]);

  const addCustomerTag = useCallback((convoId: string, tag: string) =>
    runM3DirectWrite(convoId, `m3:add-tag:${convoId}`,
      (actions, key) => actions.addCustomerTag(convoId, tag, "客服添加客户标签", key)), [runM3DirectWrite]);
  const removeCustomerTag = useCallback((convoId: string, tag: string) =>
    runM3DirectWrite(convoId, `m3:remove-tag:${convoId}`,
      (actions, key) => actions.removeCustomerTag(convoId, tag, "客服移除客户标签", key)), [runM3DirectWrite]);
  const addCustomerNote = useCallback((convoId: string, text: string) =>
    runM3DirectWrite(convoId, `m3:add-note:${convoId}`,
      (actions, key) => actions.addCustomerNote(convoId, text, "客服新增客户备注", key)), [runM3DirectWrite]);
  const removeCustomerNote = useCallback((convoId: string, noteId: string, reason = "客服删除客户备注", onFailure?: (message: string) => void) =>
    runM3DirectWrite(convoId, `m3:remove-note:${convoId}`,
      (actions, key) => actions.removeCustomerNote(convoId, noteId, reason, key), onFailure), [runM3DirectWrite]);
  const shownScopeNotice = scopeNotice && scopeNotice === lastScopeNotice && scopeNotice.adminId === session?.adminId && scopeNotice.page === tab ? scopeNotice.text : "";
  const dismissScopeNotice = () => { lastScopeNotice = null; setScopeNotice(null); };
  const ctx: MCtx = {
    openingWorkbench,
    actionConfirm: mc,
    unboundAlertMinutes: alertMinutes,
    pget: (k) => mergedParams[k] as string | undefined,
    params: mergedParams,
    setParam: runMWrite,
    refreshConversations: async (options) => {
      const controller = new AbortController();
      // The manual retry needs one complete scoped read. Reconnect still
      // verifies a stable set before consuming streamed invalidations.
      try { await reconcileConversationSnapshot(controller.signal, !options?.manualRetry); }
      catch (cause) {
        // A newer snapshot is already loading and will land instead; that is not a failure (M-10).
        if (cause instanceof Error && cause.message === "M3_CONVERSATION_SNAPSHOT_SUPERSEDED") return;
        throw cause;
      }
    },
    refreshConversation: applyReplySnapshot,
    refreshContent,
    refreshLiveSource,
    liveSourceRefreshing,
    refreshM5Roster,
    contentLoading: mLoading,
    refreshKnowledge,
    refreshTemplates,
    loadConversationDetail,
    invalidateScope,
    scopeNotice: shownScopeNotice ? { text: shownScopeNotice, dismiss: dismissScopeNotice } : undefined,
    commandReplayBlockReason: (prefix: string) => {
      const records = mCommands.list().filter((record) => record.fingerprint.startsWith(commandSlot(prefix)));
      if (records.some((record) => record.replayRejection)) return M_WRITE_REPLAY_REJECTED;
      return records.some(isRetryExpired) ? RETRY_EXPIRED_TEXT : undefined;
    },
    sharedWriteRecoveries: () => [
      ...mCommands.list().flatMap(record => {
        const objects = sharedWriteRecordObjects(record);
        return objects.length ? [{ record, objects, state: mSharedWriteRecovery.state(record), queryError: sharedWriteQueryErrors[record.commandKey] }] : [];
      }),
      ...Object.values(failedSharedWrites).filter(record => record.commandOwnerId === session?.adminId).map(record => ({
        record, objects: sharedWriteRecordObjects(record), state: mSharedWriteRecovery.state(record), failed: true,
      })),
    ],
    sharedWriteBlockReason: (...paths) => sharedWriteBlockReason(blockingSharedWriteObjects(paths)),
    querySharedWrite: async (record) => {
      const state = mSharedWriteRecovery.state(record);
      if (state.busy || state.capability !== "receipt") return;
      const setQueryError = (message: string) => setSharedWriteQueryErrors((errors) => ({ ...errors, [record.commandKey]: message }));
      setQueryError("");
      try {
        const result = await mSharedWriteRecovery.query(record, readMSharedWriteOutcome);
        if (result?.conclusion !== "succeeded" && result?.conclusion !== "not-executed") return;
        if (currentAuthEpoch.current !== authEpoch) return;
        await reloadMContent("readback");
        if (currentAuthEpoch.current !== authEpoch) return;
        const settled = mSharedWriteRecovery.settleFromQuery(record, result.conclusion);
        if (settled && result.conclusion === "succeeded") setToast("原操作已确认成功。", "success");
        if (settled && result.conclusion === "not-executed") {
          const draft = m3SharedWriteDraft(record);
          if (draft) setFailedSharedWrites(previous => ({ ...previous, [draft.key]: record }));
          else setToast(M_WRITE_NOT_EXECUTED, "info");
        }
        return settled ? result.conclusion : undefined;
      } catch (error) {
        setQueryError(mQueryFailedText(displayAdminReadError(error)));
        return undefined;
      }
    },
    retrySharedWrite: (record, onFailure) => runMWrite(record.sharedWrite?.key ?? "", "", { replayKey: record.commandKey, onFailure }),
    sharedWriteReleaseSnapshot: record => legacyM3ReleaseSnapshot(record) ?? mSharedWriteRecovery.releaseSnapshot(record)(),
    releaseRejectedSharedWrite: record => mSharedWriteRecovery.releaseRejectedReplay(record),
    releaseSharedWrite: record => {
      if (!legacyM3ReleaseSnapshot(record)) return mSharedWriteRecovery.releaseRejectedReplay(record);
      mCommands.forget(record.fingerprint, record.commandKey);
      redrawSharedWrites(n => n + 1);
      return !legacyM3ReleaseSnapshot(record);
    },
    annotationReplayed: annotationReplayed?.commandOwnerId === session?.adminId ? annotationReplayed : undefined,
    addCustomerTag,
    removeCustomerTag,
    addCustomerNote,
    removeCustomerNote,
    toast: setToast,
    openActionConfirm: setActionConfirm,
    closeActionConfirm: request => setActionConfirm(current => current === request ? null : current),
    openConfirm: setCf,
  };

  const pendingConfirmRecord = () => {
    const key = mc && confirmCommands.current.get(mc);
    return key ? mCommands.list().find(record => record.commandKey === key) : undefined;
  };
  const getM3PendingReason = () => {
    const record = pendingConfirmRecord();
    return record && m3SharedWriteDraft(record)?.reason;
  };
  const getM3PendingRecovery = (): PendingConfirmRecovery | undefined => {
    const record = pendingConfirmRecord();
    if (!mc || !record) return;
    const state = mSharedWriteRecovery.state(record);
    const canRetry = sharedAnnotationWrite(record)
      ? Boolean(superOperator || session?.authorities?.includes("service_m3_write")) : m3WriteQualifiedRef.current.qualified;
    const next = mSharedWriteNext(record, canRetry, state);
    const view = mRecoveryView(state, { last: sharedWriteQueryErrors[record.commandKey] });
    const statusText = next.kind === "unavailable" ? next.block
      : state.capability === "replay" && next.canRetry ? undefined : view.line;
    return {
      state, expiresAt: state.expiresAt, blockedReason: next.block, statusText: "",
      preserveReasonOnRejection: true,
      outcomeMessage: statusText ?? M_WRITE_READBACK,
      query: state.capability === "receipt" ? async () => {
        const outcome = await ctx.querySharedWrite(record);
        if (outcome === "succeeded") ctx.closeActionConfirm?.(mc);
        if (outcome === "not-executed") throw new PendingConfirmRejected(M_WRITE_NOT_EXECUTED_CONFIRM);
      } : undefined,
    };
  };
  const failedConfirmRecord = mc?.m3DraftKey ? failedSharedWrites[mc.m3DraftKey] : undefined;
  const failedConfirmDraft = failedConfirmRecord?.commandOwnerId === session?.adminId && failedConfirmRecord
    ? m3SharedWriteDraft(failedConfirmRecord) : undefined;

  const permissionUnknown = session?.role !== "superadmin" && session?.role !== "super"
    && session?.role === "support" && session.supportReadModes === undefined;
  const permission = session?.role === "superadmin" || session?.role === "super"
    ? "superadmin"
    : session?.supportReadModes?.includes("MANAGED")
      ? "supervisor" : "agent";

  // 实时计数:M1/M2/M3 的「实时计数/汇总」从后端会话 / 工单快照派生;
  // M4/M5 是描述标签(未声称计数)保留原文。
  const liveCount = useMemo(() => {
    if (tab !== "M2") return null;
    const convos = dockParseConvos(mergedParams["I.session.convos"] as string | undefined);
    const tickets = parseTicketsLive(mergedParams["I.support.tickets"] as string | undefined);
    const openConvos = convos.filter((c) => c.status === "open" && !c.archived).length;
    const unreadConvos = convos.filter((c) => c.unread > 0 && !c.archived).length;
    const openTickets = tickets.filter((t) => t.status !== "resolved" && t.status !== "closed").length;
    const ticketsAvailable = mergedParams["I.support.ticketsAvailable"] === "1";
    const conversationsAvailable = mergedParams["I.session.conversationsAvailable"] === "1";
    if (tab === "M2" && !ticketsAvailable) return "工单数据不可用";
    if (tab === "M2") return `处理中工单 ${openTickets}`;
    return null;
  }, [tab, mergedParams]);
  // M-44: only a live figure earns header space; the fixed descriptive tags repeated the page summary.
  const right = liveCount ? <span className="f-live"><span className="dot" />{liveCount}</span> : null;
  const home = fromList === "overview" && canSeeHome && supportHomeReturnHref(search.get("returnTo"));
  const canReturnToManagement = (fromList === "todo" || fromList === "customers") && session?.authorities.includes("service_m1_read")
    && session.supportReadModes?.some(mode => mode === "ALL" || mode === "MANAGED")
    && canAccessResolvedPath(resolveVisibleDomains(session), "/service/overview");
  const backToList = home ? <Link className="m-back-link" href={home}>‹ 返回今日概览</Link>
    : !canReturnToManagement ? undefined : fromList === "customers"
    ? <Link className="m-back-link" href="/service/overview?view=customers&restore=customers">‹ 返回负责组客户</Link>
    : <Link className="m-back-link" href={todoSessionReturnHref(search.get("returnTo"))}>‹ 返回待跟进</Link>;
  // 这三条提醒说的是整页的数据，放在专属会话的页头下面。
  const shownOperationNotice = operationNotice?.adminId === session?.adminId ? operationNotice?.text : "";
  const sessionsReachable = session?.authorities.includes("service_m3_read")
    && canAccessResolvedPath(resolveVisibleDomains(session), "/service/sessions");
  useSendJournalRevision();
  const hasM3Recovery = tab === "M3" && Boolean(session?.authorities.includes("service_m3_read")
    && (readSavedSends(session.adminId).length || ctx.sharedWriteRecoveries().some(({ objects }) => objects.some(path => path.startsWith("/conversations/")))));
  const m3NoticeText = shownScopeNotice || shownOperationNotice;
  const dismissM3Notice = () => {
    if (shownScopeNotice) dismissScopeNotice();
    else {
      lastOperationNotice = null;
      setOperationNotice(null);
    }
  };
  const m3Banner = tab === "M3" && (mError || permissionUnknown || reconnectExhausted || m3NoticeText) ? <>
    {m3NoticeText && <Notice tone={shownScopeNotice ? "danger" : operationNotice?.tone ?? "danger"} action={<Button size="sm" onClick={dismissM3Notice}>知道了</Button>}>{m3NoticeText}</Notice>}
    {mError && <Notice tone="danger" action={<Button size="sm" onClick={() => void reloadMContent()}>重试</Button>}>客服中心暂时无法同步数据,请稍后重试。</Notice>}
    {permissionUnknown && <Notice tone="warn" action={<Button size="sm" onClick={() => void reloadMContent()}>重试核对</Button>}>当前账号的客服查看范围未读取，对客操作和管理入口已暂停。请刷新页面，更新登录权限。</Notice>}
    {reconnectExhausted && <Notice tone="danger" action={<Button size="sm" onClick={retryConversationStream}>重新连接</Button>}>会话更新已暂停，当前信息可能不是最新状态。请点击“重新连接”或刷新页面。</Notice>}
  </> : null;

  const page = (
    <>
      {tab !== "M3" && tab !== "M1" && tab !== "M4" && tab !== "M5" && <DomainHeader {...meta} right={right} back={backToList} />}
      {tab !== "M3" && shownOperationNotice && <Notice tone={operationNotice?.tone ?? "danger"} action={<>{operationNotice?.tone === "danger" && sessionsReachable && <Link className="rd-link" href="/service/sessions">去专属会话处理 →</Link>}<Button size="sm" onClick={() => { lastOperationNotice = null; setOperationNotice(null); }}>知道了</Button></>}>{shownOperationNotice}</Notice>}
      {tab === "M3" && !safeMData && !hasM3Recovery && <PageHeader pageId="M3" title="专属会话" summary={M3_SUMMARY} back={backToList} />}

      {tab !== "M3" && tab !== "M4" && tab !== "M5" && mError && (
        <div className="card card-pad" style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Icon name="bell" size={16} />
          <span className="dim" style={{ fontSize: 13 }}>客服中心暂时无法同步数据,请稍后重试。</span>
          <span className="sp" />
          <button type="button" className="btn btn-sec btn-sm" onClick={() => void reloadMContent()}>
            <Icon name="arrow" size={16} />
            重试
          </button>
        </div>
      )}
      {(permissionUnknown && (tab === "M1" || tab === "M2") || tab === "M2" && safeMData && !safeMData.supportAgentsAvailable) && <div className="card card-pad" role="status">坐席身份暂时无法核对，对客操作和管理入口已暂缓显示。<button type="button" className="btn btn-sec btn-sm" onClick={() => void reloadMContent()}>重试核对</button></div>}

      {tab === "M3" && !safeMData && !hasM3Recovery && m3Banner}
      {tab === "M3" && (conversationStreamReady || conversationReconnecting) && !reconnectExhausted && safeMData?.conversationsAvailable && (
        <span className="sr-only" aria-live="polite">{conversationStreamReady ? "实时会话已连接" : "连接已断开，正在重连；下面是最近一次的数据"}</span>
      )}

      {tab === "M1" && <M1AnalyticsWorkbench key={authEpoch} permission={permission} ctx={ctx} />}
      {tab === "M4" && <M4KbSla onDeleteBlock={setFaqDeleteBlock} ctx={ctx} title={meta.l2Name} summary={meta.summary} loadError={mError} readAt={safeMData?.knowledgeReadAt} />}
      {tab === "M5" && <M5Page key={authEpoch} ctx={ctx} permission={permission} permissionUnknown={permissionUnknown} hasData={Boolean(safeMData)} loading={ctx.contentLoading} loadError={mError} title={meta.l2Name} summary={meta.summary} authEpoch={authEpoch} />}
      {/* 同步失败只在上面的横幅（M3）或重试卡（其余页签）说一次，这里不再重复（TX-40）。 */}
      {tab !== "M1" && tab !== "M4" && tab !== "M5" && !safeMData && !hasM3Recovery ? (mError ? null : (
        <div className="card card-pad">
          <span className="dim" style={{ fontSize: 13 }}>
            {mLoading ? "正在加载客服中心…" : "暂无可展示的客服信息"}
          </span>
        </div>
      )) : (safeMData || hasM3Recovery) && (
        <>
          {tab === "M2" && <p>工单服务已下线，请通过客户会话继续联系。</p>}
          {tab === "M3" && <M3DedicatedChat ctx={ctx} snapshotRevision={conversationSnapshotRevision} connectionRevision={connectionRevision} back={backToList} summary={M3_SUMMARY} banner={m3Banner} streamReady={conversationStreamReady} reconnecting={conversationReconnecting} reconnectExhausted={reconnectExhausted} />}
        </>
      )}

      {mc && (
        <OperationConfirmModal
          key={tab === "M4" ? mc.formKey : undefined}
          action={mc.action}
          getPendingReason={tab === "M3" ? getM3PendingReason : tab === "M4" || tab === "M5" ? mc.getPendingReason : undefined}
          getPendingRecovery={tab === "M3" ? getM3PendingRecovery : tab === "M4" ? mc.getPendingRecovery : undefined}
          initialReason={tab === "M3" ? failedConfirmDraft?.reason : tab === "M4" || tab === "M5" ? mc.initialReason : undefined}
          initialRejection={failedConfirmDraft ? new PendingConfirmRejected(M_WRITE_NOT_EXECUTED_CONFIRM) : undefined}
          returnFocus={tab === "M4" ? mc.returnFocus : undefined}
          title={mc.title}
          detail={mc.detail}
          amplifies={mc.amplifies}
          edit={mc.edit}
          businessForm={mc.businessForm}
          reasonMin={mc.reasonMin}
          reasonMax={mc.reasonMax}
          briefKind={mc.briefKind}
          effect={mc.effect}
          confirmLabel={mc.confirmLabel}
          confirmTone={mc.confirmTone}
          blockedReason={mc === replayBlockedConfirm ? M_WRITE_REPLAY_REJECTED : mc.blockedReason ?? (mc.briefKind === "faq-delete" ? faqDeleteBlock : undefined)}
          facts={mc.facts}
          statedBrief={mc.statedBrief}
          reasonPlaceholder={mc.reasonPlaceholder}
          onClose={() => setActionConfirm(null)}
          onConfirm={async (reason, newValue, businessValue) => {
            const confirming = mc;
            actionConfirmRunRef.current = confirming;
            try {
              const original = tab === "M3" ? pendingConfirmRecord() : undefined;
              const succeeded = original ? await ctx.retrySharedWrite(original, message => { throw new Error(message); })
                : await mc.run(reason, newValue, businessValue);
              if (succeeded !== false) {
                const draftKey = mc.m3DraftKey;
                if (draftKey) setFailedSharedWrites(previous => {
                  const next = { ...previous };
                  delete next[draftKey];
                  return next;
                });
                setActionConfirm((current) => current === confirming ? null : current);
              }
            } catch (error) {
              if (error instanceof Error && pendingConfirmRecord()
                && (error.message === ORIGINAL_UNKNOWN_TEXT || error.message === M_WRITE_READBACK)) error.name = "M3OutcomeUncertainError";
              throw error;
            } finally {
              if (actionConfirmRunRef.current === confirming) actionConfirmRunRef.current = null;
            }
          }}
        />
      )}
      {cf && <KConfirmModal req={cf} onClose={() => setCf(null)} />}
      {safeMData && <SessionDock m1Read={tab === "M1" ? { failed: !!mError, refreshing: mLoading || !!liveSourceRefreshing.conversations } : undefined} snapshotRevision={conversationSnapshotRevision} key={JSON.stringify([authEpoch, session?.adminId, mergedParams[DOCK_LAST_KEY], tab === "M3"])} ctx={ctx} hidden={tab === "M3"} onScopeInvalidated={invalidateScope} />}
      {toastNode}
    </>
  );
  return tab === "M3" || tab === "M1" || tab === "M4" || tab === "M5" ? <RdPage retainPortal={tab === "M1"} className={tab === "M4" ? "mdom m4-page" : tab === "M5" ? "mdom m5-page" : "mdom"}>{page}</RdPage> : <div className="dkpage mdom">{page}</div>;
}

/* ============ MP2 持续接待 dock —— 切页不挂断(M3 自身是全屏对话台,故 M3 不显)============ */
function parseTicketsLive(raw: string | undefined): SupportTicket[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SupportTicket[]) : [];
  } catch {
    return [];
  }
}

function parseRows<T>(raw: string | undefined): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function originalM3CloseBaseline(commandFingerprint: string, value: string): string | undefined {
  const match = /^m3:close:(.+):(\d+)$/.exec(commandFingerprint);
  const version = Number(match?.[2]);
  const rows = parseRows<SessionConvo>(value);
  const target = match && rows.find((row) => row?.id === match[1]);
  if (!target || !Number.isSafeInteger(version) || version < 0 || target.version !== version
    || !["closed", "resolved"].includes(target.status)) return undefined;
  // This exact action is available only on an OPEN segment. The original value carries its CAS.
  return JSON.stringify(rows.map((row) => row?.id === target.id ? { ...row, status: "open" } : row));
}

function parseRecord<T>(raw: string | undefined): T | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as T) : null;
  } catch {
    return null;
  }
}

function isMUiKey(key: string) {
  return key === DOCK_LAST_KEY || key === DOCK_OPEN_KEY || key === DOCK_OFF_KEY;
}

function reasonOf(meta?: { action?: string; reason?: string; idempotencyKey?: string }) {
  const r = meta?.reason?.trim();
  return r && r !== "ui-state" && r.length >= 2 ? r : "M 客服中心后台操作留档";
}

function changedRow<T extends { id: string }>(prev: T[], next: T[]) {
  return next.find((row) => {
    const before = prev.find((item) => item.id === row.id);
    return before && JSON.stringify(before) !== JSON.stringify(row);
  });
}

function addedRow<T extends { id: string }>(prev: T[], next: T[]) {
  return next.find((row) => !prev.some((item) => item.id === row.id));
}

function userIdFromProfile(convo: SessionConvo) {
  const raw = convo.profile?.uid || "";
  const match = raw.match(/\d+/);
  return match ? Number(match[0]) : undefined;
}

function firstAgentText(convo: SessionConvo) {
  return convo.messages.find((m) => m.sender === "agent" && m.sourceSenderType !== "SYSTEM" && m.kind !== "AGENT_SWITCH" && m.agentName !== "系统")?.text || convo.messages.at(-1)?.text || "客服已主动发起会话";
}

function ticketBody(ticket: SupportTicket) {
  return ticket.messages[0]?.body || ticket.subject || "客服工单已创建";
}

async function writeTicketRows(
  prev: SupportTicket[],
  next: SupportTicket[],
  reason: string,
  actions: typeof mContentActions,
  action?: string,
  data?: MContentData | null,
  idempotencyKey?: string,
) {
  const added = addedRow(prev, next);
  if (added) {
    const addedOwnerAdminId = added.ownerAdminId;
    if (typeof addedOwnerAdminId !== "number" || !Number.isSafeInteger(addedOwnerAdminId) || addedOwnerAdminId <= 0) {
      throw new Error("M2_TICKET_ASSIGNEE_ID_MISSING");
    }
    const fromConvo = added.subject.match(/由会话\s+([^\s]+)\s+转入/);
    if (fromConvo?.[1]) {
      const sourceConversation = data?.conversations.find((conversation) => conversation.id === fromConvo[1]);
      if (!sourceConversation) throw new Error("M3_TICKET_CONVERSION_SNAPSHOT_MISSING");
      await actions.convertConversationToTicket(
        fromConvo[1],
        {
          category: added.category,
          priority: added.priority,
          title: added.subject,
          assignedAdminId: addedOwnerAdminId,
          assignedAdminName: added.owner || "Unassigned",
          expectedStatus: sourceConversation.status,
          expectedVersion: sourceConversation.version,
        },
        reason,
        idempotencyKey,
      );
      return;
    }
    await actions.createTicket(
      {
        userId: added.userId,
        category: added.category,
        priority: added.priority,
        title: added.subject,
        body: ticketBody(added),
        assignedAdminId: addedOwnerAdminId,
        assignedAdminName: added.owner || "Unassigned",
      },
      reason,
      idempotencyKey,
    );
    return;
  }

  const row = changedRow(prev, next);
  if (!row) return;
  const before = prev.find((item) => item.id === row.id);
  if (!before) return;
  const newMessage = row.messages.length > before.messages.length ? row.messages[row.messages.length - 1] : null;
  if (newMessage?.author === "agent") {
    await actions.replyTicket(row.id, newMessage.body, before.status, before.version, reason, idempotencyKey);
    return;
  }
  if (row.status !== before.status) {
    await actions.updateTicketStatus(row.id, row.status, before.status, before.version, reason, idempotencyKey);
    return;
  }
  if (row.priority !== before.priority) {
    await actions.updateTicketPriority(row.id, row.priority, before.status, before.version, reason, idempotencyKey);
    return;
  }
  if (row.ownerAdminId !== before.ownerAdminId) {
    const nextOwnerAdminId = row.ownerAdminId;
    if (typeof nextOwnerAdminId !== "number" || !Number.isSafeInteger(nextOwnerAdminId) || nextOwnerAdminId <= 0) {
      throw new Error("M2_TICKET_ASSIGNEE_ID_MISSING");
    }
    await actions.assignTicket(
      row.id,
      row.owner,
      nextOwnerAdminId,
      before.status,
      before.version,
      reason,
      idempotencyKey,
    );
    return;
  }
  if (Boolean(row.archived) !== Boolean(before.archived)) {
    await actions.archiveTicket(
      row.id,
      Boolean(row.archived),
      before.status,
      before.version,
      reason,
      idempotencyKey,
    );
    return;
  }
  if (action?.includes("conversation_from_ticket")) return;
  await actions.replyTicket(
    row.id,
    "工单信息已同步更新",
    before.status,
    before.version,
    reason,
    idempotencyKey,
  );
}

async function verifyMConversationOwner(customerId: string, adminId?: number) {
  const owner = await supportClient.customerDetail(customerId);
  if (!adminId || owner.agentAdminId !== adminId || !owner.assignmentId) throw new Error("客户归属已变化，请刷新后重试");
  return owner.assignmentId;
}

async function writeConversationRows(
  prev: SessionConvo[], next: SessionConvo[], reason: string, idempotencyKey: string | undefined,
  actions: typeof mContentActions, setCustomerId: (id: string) => void,
) {
  const added = addedRow(prev, next);
  if (added) {
    throw new Error("请从本人客户详情发起新会话，当前入口不能指定专属客服");
  }

  const row = changedRow(prev, next);
  if (!row) return;
  const before = prev.find((item) => item.id === row.id);
  if (!before) return;
  const currentAdminId = useAdminAuth.getState().session?.adminId;
  if (!before.customerId || !currentAdminId || before.ownerAdminId !== currentAdminId) {
    throw new Error("当前账号不是该客户的专属客服，不能执行对客操作");
  }
  const assignmentId = await verifyMConversationOwner(before.customerId, currentAdminId);
  setCustomerId(before.customerId);

  if (!before.transfer && row.transfer) {
    throw new Error("请由客服主管使用正式转绑入口");
  }
  if (before.transfer && !row.transfer) {
    throw new Error("旧会话转接已停用，请联系主管正式转绑");
  }
  if (before.transfer && row.transfer && JSON.stringify(before.transfer) !== JSON.stringify(row.transfer)) {
    throw new Error("旧会话转接已停用，请联系主管正式转绑");
  }

  const newMessage = row.messages.length > before.messages.length ? row.messages[row.messages.length - 1] : null;
  if (newMessage?.sender === "agent") {
    if (!newMessage.clientMessageId) throw new Error("消息缺少稳定提交编号，请保留草稿重试");
    if (newMessage.kind === "IMAGE" && !newMessage.attachmentId) throw new Error("图片尚未上传成功");
    const body = newMessage.ctaHref ? `${newMessage.text} ${newMessage.ctaHref}` : newMessage.text;
    await actions.replyConversation(row.id, body, before.status, before.version, reason, idempotencyKey, {
      kind: newMessage.kind,
      attachmentId: newMessage.attachmentId,
      intent: newMessage.intent,
      clientMessageId: newMessage.clientMessageId,
      replyTargets: newMessage.replyTargets,
      expectedAssignmentId: assignmentId,
    });
    return;
  }
  if (row.status !== before.status) {
    await actions.updateConversationStatus(row.id, row.status, before.status, before.version, reason, idempotencyKey);
    return;
  }
  if (Boolean(row.archived) !== Boolean(before.archived)) {
    await actions.archiveConversation(row.id, Boolean(row.archived), before.status, before.version, reason, idempotencyKey);
    return;
  }
  // 客户标签(customTags)与备注(notes)走 ctx.addCustomerTag/addCustomerNote 专用端点持久化,
  // 不经会话写链,不污染会话消息流。此处无需处理 profile 字段变化。
}

function currentLoadPayload(data: MContentData | null): MLoadConfigWrite {
  if (!data) {
    throw new Error("M_LOAD_CONFIG_BACKEND_SNAPSHOT_MISSING");
  }
  const { version, ...loadConfig } = data.loadConfig;
  return {
    ...loadConfig,
    expectedVersion: version,
    agentState: data.agentState,
  };
}

async function applyMBackendWrite(
  key: string,
  value: string,
  legacyParams: Record<string, string>,
  data: MContentData | null,
  meta: { action?: string; reason?: string; idempotencyKey: string },
  actions: typeof mContentActions,
  setCustomerId: (id: string) => void,
) {
  const reason = reasonOf(meta);
  const { action, idempotencyKey } = meta;
  if (key === "I.session.ticket.__create") {
    const payload = parseRecord<{
      conversationNo?: string;
      category?: SupportTicket["category"];
      priority?: SupportTicket["priority"];
      title?: string;
      assignedAdminId?: number;
      assignedAdminName?: string;
      expectedStatus?: SessionConvo["status"];
      expectedVersion?: number;
    }>(value);
    if (!payload?.conversationNo || !payload.category || !payload.priority || !payload.title || !payload.expectedStatus || !Number.isSafeInteger(payload.expectedVersion)) throw new Error("M3_TICKET_CONVERSION_PAYLOAD_INVALID");
    return await actions.convertConversationToTicket(payload.conversationNo, {
      category: payload.category,
      priority: payload.priority,
      title: payload.title,
      assignedAdminId: payload.assignedAdminId,
      assignedAdminName: payload.assignedAdminName || "Unassigned",
      expectedStatus: payload.expectedStatus,
      expectedVersion: payload.expectedVersion!,
    }, reason, idempotencyKey);
  }
  if (key === "I.session.archiveBatch.__create") {
    const payload = parseRecord<{ conversationNos?: string[]; expectedVersions?: Record<string, number> }>(value);
    if (!payload?.conversationNos?.length || !payload.expectedVersions || payload.conversationNos.some((id) => !Number.isSafeInteger(payload.expectedVersions?.[id]))) throw new Error("M3_ARCHIVE_BATCH_PAYLOAD_INVALID");
    await actions.archiveConversations(payload.conversationNos, payload.expectedVersions, reason, idempotencyKey);
    return;
  }
  if (key === "I.support.load.__bulk") {
    const payload = parseRecord<MLoadConfigWrite>(value);
    if (payload) await actions.updateLoadConfig(payload, reason, idempotencyKey);
    return;
  }
  if (key === "I.support.load.__rebalance") {
    const payload = parseRecord<{ rows?: Record<string, unknown>[]; expectedVersion?: number }>(value);
    if (!payload || !Array.isArray(payload.rows) || !Number.isSafeInteger(payload.expectedVersion) || payload.expectedVersion! < 0) {
      throw new Error("M_LOAD_REBALANCE_PAYLOAD_INVALID");
    }
    await actions.rebalanceLoad(payload.rows, payload.expectedVersion!, reason, idempotencyKey);
    return;
  }
  if (key === "I.support.agentProfile.__update") {
    const payload = parseRecord<{
      adminId?: number;
      serviceTypes?: Array<"support" | "advisor">;
      tags?: string[];
      maxConcurrent?: number;
      maxConcurrentUnlimited?: boolean;
      enabled?: boolean;
      transferable?: boolean;
      busy?: boolean;
      expectedVersion?: number;
    }>(value);
    if (payload?.adminId && Number.isSafeInteger(payload.expectedVersion)) {
      await actions.updateSupportAgentProfile(payload.adminId, { ...payload, expectedVersion: payload.expectedVersion! }, reason, idempotencyKey);
    }
    return;
  }
  if (key === "I.support.advisorAssignment.__create") {
    const payload = parseRecord<{ adminId?: number; userId?: number; userIds?: number[] }>(value);
    const userIds = Array.isArray(payload?.userIds)
      ? payload.userIds
      : payload?.userId
        ? [payload.userId]
        : [];
    if (payload?.adminId && userIds.length > 0) await actions.assignAdvisorUsers(payload.adminId, userIds, reason, idempotencyKey);
    return;
  }
  if (key === "I.support.advisorAssignment.__delete") {
    const payload = parseRecord<{ adminId?: number; assignmentId?: number }>(value);
    if (payload?.adminId && payload.assignmentId) await actions.deactivateAdvisorAssignment(payload.adminId, payload.assignmentId, reason, idempotencyKey);
    return;
  }
  if (key.startsWith("I.support.load.")) {
    const field = key.replace("I.support.load.", "") as keyof MLoadConfigWrite;
    const payload = currentLoadPayload(data);
    if (field === "autoBalance" || field === "quietHourBalance") (payload[field] as boolean) = value === "1";
    else if (field === "defaultCap" || field === "burstCap" || field === "warnPct") (payload[field] as number) = Number(value);
    else if (field === "overflowQueue") payload.overflowQueue = value;
    await actions.updateLoadConfig(payload, reason, idempotencyKey);
    return;
  }
  const agentMatch = key.match(/^I\.support\.agent\.(.+)\.(cap|busy)$/);
  if (agentMatch) {
    const [, name, field] = agentMatch;
    const id = agentIdForName(name, data);
    const payload = currentLoadPayload(data);
    payload.agentState = { ...payload.agentState, [id]: { ...(payload.agentState[id] ?? { cap: payload.defaultCap, busy: false }) } };
    if (field === "cap") payload.agentState[id].cap = Number(value);
    else payload.agentState[id].busy = value === "1";
    await actions.updateLoadConfig(payload, reason, idempotencyKey);
    return;
  }
  if (key === "I.support.tickets") {
    await writeTicketRows(
      parseRows<SupportTicket>(legacyParams[key]),
      parseRows<SupportTicket>(value),
      reason,
      actions,
      action,
      data,
      idempotencyKey,
    );
    return;
  }
  if (key === "I.support.ticketEscalation.__create") {
    const payload = parseRecord<{
      ticketNo?: string;
      ownerAgentId?: string;
      ownerAgentName?: string;
      expectedStatus?: SupportTicket["status"];
      expectedVersion?: number;
    }>(value);
    if (
      !payload?.ticketNo
      || !payload.ownerAgentId
      || !payload.expectedStatus
      || !Number.isSafeInteger(payload.expectedVersion)
      || Number(payload.expectedVersion) < 0
    ) throw new Error("M2_TICKET_ESCALATION_PAYLOAD_INVALID");
    await actions.escalateTicket(
      payload.ticketNo,
      { ownerAgentId: payload.ownerAgentId, ownerAgentName: payload.ownerAgentName || "客服台" },
      payload.expectedStatus,
      Number(payload.expectedVersion),
      reason,
      idempotencyKey,
    );
    return;
  }
  if (key === "I.support.ticketInternalNote.__create") {
    const payload = parseRecord<{
      ticketNo?: string;
      body?: string;
      expectedStatus?: SupportTicket["status"];
      expectedVersion?: number;
    }>(value);
    if (
      !payload?.ticketNo
      || !payload.body?.trim()
      || !payload.expectedStatus
      || !Number.isSafeInteger(payload.expectedVersion)
      || Number(payload.expectedVersion) < 0
    ) throw new Error("M2_TICKET_INTERNAL_NOTE_PAYLOAD_INVALID");
    await actions.addInternalNote(
      payload.ticketNo,
      payload.body.trim(),
      payload.expectedStatus,
      Number(payload.expectedVersion),
      reason,
      idempotencyKey,
    );
    return;
  }
  if (key === "I.session.convos") {
    return writeConversationRows(parseRows<SessionConvo>(legacyParams[key]), parseRows<SessionConvo>(value), reason, idempotencyKey, actions, setCustomerId);
  }
  const catMatch = key.match(/^I\.session\.cat\.(.+)\.enabled$/);
  if (catMatch) {
    if (catMatch[1] === "support") throw new Error("历史兼容项不能单独启停，请使用专属客服开关");
    await actions.updateCategory(catMatch[1] as SessionType, value === "on", legacyParams[key] === "on", reason, idempotencyKey);
    return;
  }
  const policyMatch = key.match(/^I\.session\.advisor\.policy\.(.+)$/);
  if (policyMatch) {
    await actions.updateAdvisorPolicy(policyMatch[1], value, legacyParams[key] ?? "", reason, idempotencyKey);
    return;
  }
  const workbenchPolicyMatch = key.match(/^I\.session\.workbench\.(.+)$/);
  if (workbenchPolicyMatch) {
    await actions.updateWorkbenchPolicy(workbenchPolicyMatch[1], value, legacyParams[key] ?? "", reason, idempotencyKey);
    return;
  }
  if (key === "I.session.script.__create") {
    const payload = parseRecord<{ scriptGroup?: AdvisorScript["group"]; text?: string; ctaPath?: string; audience?: string; status?: AdvisorScript["status"] }>(value);
    if (payload?.text) {
      const audience = payload.audience?.trim();
      if (!audience) {
        throw new Error("请选择可用受众");
      }
      await actions.createScript(
        {
          scriptGroup: payload.scriptGroup || "开场",
          text: payload.text,
          ctaPath: payload.ctaPath || "—",
          audience,
          status: payload.status || "draft",
        },
        reason,
        idempotencyKey,
      );
    }
    return;
  }
  const scriptStatusMatch = key.match(/^I\.session\.script\.(.+)\.status$/);
  if (scriptStatusMatch) {
    const nextStatus = value === "archived" ? "archived" : value === "published" ? "published" : "draft";
    const expectedStatus = templateStatus(legacyParams[key]);
    await actions.updateScriptStatus(scriptStatusMatch[1], nextStatus, expectedStatus, reason, idempotencyKey);
    return;
  }
  const scriptAudienceMatch = key.match(/^I\.session\.script\.(.+)\.audience$/);
  if (scriptAudienceMatch) {
    await actions.updateScriptAudience(scriptAudienceMatch[1], value, legacyParams[key] ?? "", reason, idempotencyKey);
    return;
  }
  const tplStatusMatch = key.match(/^I\.session\.tpl\.(.+)\.status$/);
  if (tplStatusMatch) {
    const nextStatus = value === "archived" ? "archived" : value === "published" ? "published" : "draft";
    const expectedStatus = templateStatus(legacyParams[key]);
    await actions.updateReplyTemplateStatus(tplStatusMatch[1], nextStatus, expectedStatus, reason, idempotencyKey);
    return;
  }
  if (key === "I.session.replyTemplates") {
    const prev = parseRows<SessionReplyTpl>(legacyParams[key]);
    const next = parseRows<SessionReplyTpl>(value);
    const added = addedRow(prev, next);
    if (added) await actions.createReplyTemplate({ type: added.type, text: added.text, status: added.status }, reason, idempotencyKey);
    return;
  }
  throw new Error(`M_BACKEND_ROUTE_MISSING:${key}`);
}
function dockRelWhen(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.max(1, Math.floor(diff / 60_000))} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${Math.floor(diff / 86_400_000)} 天前`;
}

/** 小窗被挡时的一句：为什么不能发、要去哪里。客户认不出的旧记录也挡，那时不说「这位客户」。 */
const DOCK_BLOCKED = "上一条消息发送结果未知，确认前不能再发。";
const DOCK_BLOCKED_OTHER = "有一条消息发送结果未知，确认前不能再发。";
const DOCK_NOT_YOURS_SENT = "消息没有发出：这位客户已不归你接待，原文已清除。";
/** 403/404 只说明现在不能接待，不一定是转走。 */
const DOCK_NO_ACCESS_SENT = "消息没有发出：你已不能接待这位客户，原文已清除。";

function SessionDock({ ctx, hidden, onScopeInvalidated, snapshotRevision, m1Read }: { m1Read?: { failed: boolean; refreshing: boolean }; snapshotRevision: number; ctx: MCtx; hidden: boolean; onScopeInvalidated: MCtx["invalidateScope"] }) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [detailRetry, setDetailRetry] = useState(0);
  const sendInFlight = useRef(false);
  const identityGeneration = useRef(0);
  const authorities = useAdminAuth((state) => state.session?.authorities);
  const supportReadModes = useAdminAuth((state) => state.session?.supportReadModes);
  const currentRole = useAdminAuth((state) => state.session?.role ?? state.role);
  const currentAdminId = useAdminAuth((state) => state.session?.adminId);
  const authEpoch = useAdminAuth((state) => state.authEpoch);
  const lastId = ctx.pget(DOCK_LAST_KEY);
  const convos = useMemo(() => dockParseConvos(ctx.pget(DOCK_CONVO_KEY)), [ctx.params]);
  useSendJournalRevision();
  const conv = convos.find(c => c.id === lastId);
  const open = ctx.pget(DOCK_OPEN_KEY) === "1";
  const offFor = ctx.pget(DOCK_OFF_KEY);
  const isSuperAdmin = currentRole === "super" || currentRole === "superadmin";
  const canWriteM3 = isSuperAdmin || Boolean(authorities?.includes("service_m3_write"));
  const conversationsAvailable = ctx.pget("I.session.conversationsAvailable") === "1";
  const owned = Boolean(conv?.customerId && currentAdminId && conv.ownerAdminId === currentAdminId && conv.type !== "ai" && conv.status === "open");
  const [draftScope, setDraftScope] = useState<{ revision: number | null; customerId: string; assignmentId: string } | null>(null);
  const closedDockKeys = failedDraftCopies.list().filter(copy => copy.source === "dock" && copy.conversationId === lastId && copy.commandOwnerId === currentAdminId).map(copy => copy.commandKey).join("|");
  const assignmentId = draftScope?.revision === snapshotRevision ? draftScope.assignmentId : undefined;
  // M1 可以继续编辑同一绑定的草稿；发送仍需本轮归属和占用核对成功。
  // 会话摘要不带绑定号，使用这个浮窗上一次核对的客户详情。
  const retainDraft = !!m1Read && !!draftScope && draftScope.customerId === conv?.customerId;
  const draftAssignmentId = retainDraft ? draftScope.assignmentId : assignmentId;
  useEffect(() => {
    if (hidden || !open || !owned || !conv?.customerId) return;
    const controller = new AbortController();
    setDraftScope(previous => previous && { ...previous, revision: null });
    supportClient.customerDetail(conv.customerId, controller.signal).then(detail => {
      if (controller.signal.aborted) return;
      if (detail.customerId !== conv.customerId || detail.agentAdminId !== currentAdminId || !detail.assignmentId) {
        onScopeInvalidated(conv.id, conv.customerId);
      } else {
        setDraftScope({ revision: snapshotRevision, customerId: detail.customerId, assignmentId: detail.assignmentId });
        for (const key of closedDockKeys.split("|").filter(Boolean)) restoreFailedDraft(currentAdminId!, key, detail);
      }
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (isSupportScopeDenial(error)) onScopeInvalidated(conv.id, conv.customerId);
      else { if (m1Read) setDraftScope(null); setSendError(displayAdminError(error)); }
    });
    return () => controller.abort();
  }, [hidden, open, owned, conv?.id, conv?.customerId, currentAdminId, snapshotRevision, closedDockKeys, detailRetry, onScopeInvalidated]);
  const [checkedHold, setCheckedHold] = useState<{ revision: number | null; other: boolean } | null>(null);
  useEffect(() => {
    if (hidden || !open || !owned || !conv?.customerId || conv.holder !== undefined) return;
    const controller = new AbortController();
    setCheckedHold(previous => previous && { ...previous, revision: null });
    supportClient.sessionHold(conv.customerId, controller.signal).then(hold => {
      if (!controller.signal.aborted) setCheckedHold({ revision: snapshotRevision, other: hold.state === "OTHER" });
    }).catch(cause => { if (!controller.signal.aborted) { setCheckedHold(null); setSendError(displayAdminError(cause)); } });
    return () => controller.abort();
  }, [hidden, open, owned, conv?.customerId, conv?.holder, snapshotRevision, detailRetry]);
  const heldByOther = conv?.holder === undefined ? checkedHold?.revision === snapshotRevision && checkedHold.other : Boolean(conv.holder && conv.holder.adminId !== currentAdminId);
  const holderKnown = conv?.holder !== undefined || checkedHold?.revision === snapshotRevision;
  const detailRefreshing = retainDraft && !conv?.detailReady && !detailError;
  const canDraft = !m1Read?.failed && (holderKnown ? !heldByOther : retainDraft && checkedHold?.other === false) && Boolean(draftAssignmentId) && canWriteM3 && Boolean(supportReadModes?.includes("PERSONAL")) && conversationsAvailable && owned && (conv?.detailReady === true || detailRefreshing) && conv.writeState?.canReply !== false;
  const refreshingDraft = m1Read?.refreshing || (retainDraft && canDraft && (detailRefreshing || !holderKnown || !assignmentId));
  const canWrite = canDraft && conv.detailReady === true && holderKnown && Boolean(assignmentId) && !refreshingDraft;
  const dockSlot = `dock|${currentAdminId}|${lastId}`;
  const draftKey = currentAdminId && conv?.customerId && draftAssignmentId ? dockDraftKey(currentAdminId, conv.customerId, conv.id, draftAssignmentId) : "";
  const newSendBlocked = !!currentAdminId && !!conv?.customerId && blocksNewSend(pendingSendCustomers(currentAdminId, convos), conv.customerId);
  const sharedDockBlock = conv && ctx.sharedWriteBlockReason(mConversationObject(conv.id));
  // 只决定显示哪句：被挡的是不是这位客户自己的消息。
  const blockedHere = newSendBlocked && pendingSendCustomers(currentAdminId!, convos).has(conv!.customerId);
  const dockBlocked = Boolean(newSendBlocked || sharedDockBlock) && !sending;
  const dockError = heldByOther ? ADMIN_ERROR_MESSAGES.SUPPORT_SESSION_BUSY : dockBlocked && sendError === DOCK_BLOCKED ? "" : sendError;
  const lengthHint = canDraft && !newSendBlocked && !sharedDockBlock ? supportLengthHint(draft) : null;
  const updateDraft = (value: string) => {
    setDraft(value);
    try {
      if (value) sessionStorage.setItem(draftKey, value);
      else sessionStorage.removeItem(draftKey);
    } catch { setSendError("草稿保存不可用；当前输入仍保留在此页面。"); }
  };
  useLayoutEffect(() => {
    if (newSendBlocked) return;
    if (draftKey && owned) {
      try { setDraft(sessionStorage.getItem(draftKey) ?? ""); }
      catch { setDraft(""); }
    } else setDraft("");
  }, [draftKey, owned, newSendBlocked]);
  useLayoutEffect(() => {
    const restored = (event: Event) => {
      const copy = (event as CustomEvent<{ key: string; body: string }>).detail;
      if (copy.key === draftKey) setDraft(copy.body);
    };
    window.addEventListener("dock-draft-restored", restored);
    return () => window.removeEventListener("dock-draft-restored", restored);
  }, [draftKey]);
  const lastAssignmentId = draftScope?.assignmentId;
  useLayoutEffect(() => {
    sendInFlight.current = false;
    setSending(false);
    setSendError("");
    const invalidate = (event: Event) => {
      const target = (event as CustomEvent<{ conversationNo?: string; customerId?: string }>).detail;
      if ((target?.customerId || target?.conversationNo) && target.customerId !== conv?.customerId && target.conversationNo !== lastId) return;
      identityGeneration.current++;
      setDraft("");
    };
    const assignmentChanged = (event: Event) => {
      const target = (event as CustomEvent<{ customerId?: string; cleared: ReturnType<typeof redactCustomerSends> }>).detail;
      if (target.customerId === conv?.customerId && target.cleared.assignmentId === lastAssignmentId) {
        identityGeneration.current++;
        setDraftScope(null); setDraft(""); setDetailRetry(value => value + 1);
      }
    };
    window.addEventListener("m3-assignment-invalidated", assignmentChanged);
    window.addEventListener("support-scope-invalidated", invalidate);
    return () => {
      window.removeEventListener("m3-assignment-invalidated", assignmentChanged);
      identityGeneration.current++;
      window.removeEventListener("support-scope-invalidated", invalidate);
    };
  }, [lastAssignmentId, owned, lastId, conv?.customerId]);

  const loadConversationDetail = ctx.loadConversationDetail;
  useEffect(() => {
    if (hidden || !open || !conv || conv.detailReady || !conversationsAvailable || detailError) return;
    const controller = new AbortController();
    void loadConversationDetail(conv.id, controller.signal).catch((cause: unknown) => {
      if (!controller.signal.aborted) {
        if (isSupportScopeDenial(cause)) onScopeInvalidated(conv.id, conv.customerId);
        else setDetailError(displayAdminError(cause));
      }
    });
    return () => controller.abort();
  }, [hidden, open, conv?.id, conv?.version, conv?.detailReady, conversationsAvailable, authEpoch, detailRetry, detailError, loadConversationDetail, onScopeInvalidated]);
  useEffect(() => { setDetailError(""); }, [conv?.id, authEpoch]);

  // M3 在台 / 无活跃会话 / 已被关闭(且仍是同一会话)→ 不显
  if (hidden || !conv || !owned || offFor === conv.id) return null;

  const setOpen = (v: boolean) => ctx.setParam(DOCK_OPEN_KEY, v ? "1" : "0", { action: "持续接待窗口 展开/收起", reason: "ui-state" });
  const closeDock = () => ctx.setParam(DOCK_OFF_KEY, conv.id, { action: "持续接待窗口 关闭", reason: "ui-state" });
  const send = async () => {
    const text = draft.trim();
    if (!text || !canWrite || newSendBlocked || sendInFlight.current || !currentAdminId || !conv.customerId
      || ctx.sharedWriteBlockReason(mConversationObject(conv.id))) return;
    if (text.length > SUPPORT_MESSAGE_MAX_LENGTH) { setSendError(ADMIN_ERROR_MESSAGES.REPLY_BODY_TOO_LONG); return; }
    const generation = identityGeneration.current;
    const sameAccount = () => useAdminAuth.getState().session?.adminId === currentAdminId;
    const currentDock = () => sameAccount() && useAdminAuth.getState().authEpoch === authEpoch && generation === identityGeneration.current;
    let key: string | undefined;
    sendInFlight.current = true;
    setSending(true);
    setSendError("");
    try {
      const owner = await supportClient.customerDetail(conv.customerId);
      if (!currentDock()) return;
      if (owner.agentAdminId !== currentAdminId || !owner.assignmentId) throw new SupportClientError(403, undefined, "SUPPORT_CUSTOMER_SCOPE_CHANGED");
      if (owner.assignmentId !== assignmentId) { setDraftScope({ revision: snapshotRevision, customerId: owner.customerId, assignmentId: owner.assignmentId }); sessionStorage.removeItem(draftKey); return; }
      const [state, hold] = await Promise.all([supportClient.conversationState(conv.id), supportClient.sessionHold(conv.customerId)]);
      if (!currentDock()) return;
      if (hold.state === "OTHER") { setSendError(ADMIN_ERROR_MESSAGES.SUPPORT_SESSION_BUSY); await ctx.refreshConversations(); return; }
      if (state.status !== "OPEN") { setSendError("当前会话已结束，请刷新会话列表后重新选择。"); return; }
      if (state.version !== conv.version) {
        setSendError("会话有新消息，请核对刷新后的详情再发送。原文已保留。");
        try { await ctx.refreshConversations(); }
        catch { if (generation === identityGeneration.current) setSendError("会话有新消息，列表刷新失败。原文已保留，请刷新会话后重试。"); }
        return;
      }
      if (blocksNewSend(pendingSendCustomers(currentAdminId, convos), conv.customerId)) return;
      if (ctx.sharedWriteBlockReason(mConversationObject(conv.id))) return;
      key = crypto.randomUUID();
      const latest = [...conv.messages].reverse().find((message) => message.sender === "user" && message.sourceSenderType !== "SYSTEM" && message.sourceSenderType !== "INTERNAL" && Number.isSafeInteger(message.id));
      const input: SupportMessageInput = {
        kind: "TEXT", content: text, intent: "SERVICE", clientMessageId: crypto.randomUUID(),
        expectedAssignmentId: owner.assignmentId, expectedVersion: state.version,
        replyTargets: latest?.sender === "user" && Number.isSafeInteger(latest.id)
          ? [{ conversationNo: conv.id, throughMessageId: latest.id! }] : undefined,
      };
      dockCommands.remember(dockSlot, key, { payload: JSON.stringify(input), conversationNo: conv.id, customerId: conv.customerId, originalDraft: draft !== text ? draft : undefined, draftAssignmentId: assignmentId });
      if (!dockCommands.isDurablyStored(dockSlot, key)) { dockCommands.forget(dockSlot, key); setSendError("浏览器无法保存这次发送的记录，消息还没发出；请检查浏览器设置后重试。"); return; }
      updateDraft("");
      await supportClient.sendConversationReply(conv.id, input, key);
      if (!sameAccount()) return;
      dockCommands.forget(dockSlot, key);
      window.dispatchEvent(new Event("support-todo-changed"));
      if (!currentDock()) return;
      ctx.toast(`${conv.id} 已回复`, "success");
      try { await ctx.refreshConversations(); }
      catch { setSendError("消息已发送，但会话列表暂未刷新。请刷新会话查看最新消息。"); }
    } catch (error) {
      if (!sameAccount()) return;
      if (key && supportAssignmentChanged(error)) {
        onScopeInvalidated(conv.id, conv.customerId, DOCK_NOT_YOURS_SENT, key);
        dockCommands.forget(dockSlot, key);
        return;
      }
      const rejected = key && refusedMessage(error, true);
      const scopeLost = error instanceof SupportClientError && [403, 404].includes(error.status);
      if (rejected && key) {
        if (scopeLost) dockCommands.forget(dockSlot, key);
        else {
          let restored = false;
          try {
            const copy = closeFailedDraft(currentAdminId, key, conv.customerId);
            if (copy) {
              const detail = await supportClient.customerDetail(conv.customerId);
              if (!sameAccount()) return;
              if (detail.assignmentId !== copy.assignmentId || detail.agentAdminId !== currentAdminId) {
                onScopeInvalidated(conv.id, conv.customerId, DOCK_NOT_YOURS_SENT, key);
                return;
              }
              restored = Boolean(restoreFailedDraft(currentAdminId, key, detail));
            }
          } catch (cause) {
            if (!sameAccount()) return;
            if (isSupportScopeDenial(cause)) { onScopeInvalidated(conv.id, conv.customerId); return; }
            if (currentDock()) setSendError(displayAdminError(cause));
            return;
          }
          if (!restored && currentDock()) { setSendError("这条消息没发出。客户仍归你时，原文会放回原来的输入框。"); return; }
        }
      }
      if (scopeLost) {
        onScopeInvalidated(conv.id, conv.customerId, rejected || !key ? DOCK_NO_ACCESS_SENT : "消息发送结果未知：你已不能接待这位客户，原文已清除，只能查询结果。");
      } else if (currentDock()) {
        setSendError(rejected ? `没有发出，原文已放回输入框，可以改了再发。原因：${displayAdminError(error)}` : key ? DOCK_BLOCKED : displayAdminError(error));
      }
    } finally {
      if (generation === identityGeneration.current) { sendInFlight.current = false; setSending(false); }
    }
  };

  const customer = conv.customer ?? conv.agentName;

  if (!open) {
    return (
      <button
        type="button"
        data-proof="session-dock-pill"
        onClick={() => setOpen(true)}
        className="card m-dock-pill"
        data-top={hidden ? "" : undefined}
        title="持续接待：换页后还能继续回复"
      >
        <MAvatar name={customer} size="sm" />
        <span style={{ fontSize: 12.5, fontWeight: 500, maxWidth: 150, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{customer}</span>
        {conv.unread > 0 && <span className="cv-unread">{conv.unread}</span>}
        <span style={{ display: "inline-flex", transform: "rotate(-90deg)" }}><Icon name="chevron" size={14} /></span>
      </button>
    );
  }

  const threadMessages = conv.messages.map((m): ThreadMessage => {
    const isAgent = m.sender === "agent";
    // System rows are known by their source, not by a display name: 「客服已切换」 carries the new handler's name.
    const isSystem = isAgent && (m.sourceSenderType === "SYSTEM" || m.kind === "AGENT_SWITCH" || m.agentName === "系统");
    return {
      ts: m.ts,
      fromAgent: isAgent,
      system: isSystem,
      role: isAgent ? (conv.type === "advisor" ? "advisor" : "support") : "user",
      agentName: m.agentName,
      senderName: isAgent ? m.agentName : customer,
      senderIdentity: m.senderIdentity,
      body: m.kind === "AGENT_SWITCH" ? agentSwitchText(m.agentName, m.senderRole) : m.kind === "IMAGE" ? "[图片]" : m.text,
      cta: m.kind === "IMAGE" ? { kind: "link", label: "打开完整会话查看图片", onClick: () => window.location.assign(`/service/sessions?conversationNo=${encodeURIComponent(conv.id)}`) } : undefined,
      ctaHref: m.ctaHref,
      strongReminder: m.strongReminder,
    };
  });

  return (
    <div
      data-proof="session-dock-panel"
      className="card m-dock-panel"
      data-top={hidden ? "" : undefined}
    >
      <div style={{ padding: "9px 12px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 8, background: "var(--m-bg-2)" }}>
        <span style={{ display: "inline-flex", width: 8, height: 8, borderRadius: "50%", background: "var(--m-hd)", animation: "m-hd-pulse-blue 1.8s ease-out infinite" }} />
        <span style={{ fontSize: 12, color: "var(--m-hd-2)", fontWeight: 500 }}>持续接待</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setOpen(false)} title="收起"><Icon name="chevron" size={15} /></button>
        <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={closeDock} title="关闭"><Icon name="x" size={15} /></button>
      </div>
      <div style={{ padding: "10px 12px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 9 }}>
        <MAvatar name={customer} size="sm" />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <b style={{ fontSize: 13, fontWeight: 500 }}>{customer}</b>
            <span className="chip" style={{ height: 18, fontSize: 11 }}>{conv.type === "advisor" ? "专属客服" : "专属客服"}</span>
          </div>
          <div className="dim2 m-dock-meta" title={`会话编号 ${conv.id}`}>接待 <AdminIdentityInline identity={conv.owner !== "Unassigned" ? conv.ownerAgentIdentity : undefined} fallback={ownerLabel(conv.owner)} /> · {dockRelWhen(conv.lastTs)}</div>
        </div>
      </div>
      <div className="ChatBody" style={{ flex: 1, minHeight: 0 }}>
        {conv.detailReady ? <MessageThread messages={threadMessages} relWhen={dockRelWhen} resetKey={conv.id} /> : <div role={detailError ? "alert" : "status"} className="itint">{detailError ? `会话详情加载失败：${detailError}` : "正在加载会话消息…"} {detailError && <button type="button" className="btn btn-sec btn-sm" onClick={() => { setDetailError(""); setDetailRetry((value) => value + 1); }}>重新加载详情</button>}</div>}
      </div>
      {dockBlocked && <div role="status" className="m-dock-blocked"><span>{sharedDockBlock ?? (blockedHere ? DOCK_BLOCKED : DOCK_BLOCKED_OTHER)}</span><Link className="rd-link" href={`/service/sessions?conversationNo=${encodeURIComponent(conv.id)}`}>去专属会话处理 →</Link></div>}
      {dockError && <div role="alert" className="m-dock-error">{dockError}{sendError.startsWith("消息已发送") && <button type="button" className="btn btn-ghost btn-sm" onClick={() => void ctx.refreshConversations().then(() => setSendError("")).catch(() => setSendError("消息已发送，但会话列表刷新失败。请稍后再试。"))}>刷新会话</button>}</div>}
      {!canWriteM3 && <div role="status" style={{ padding: "8px 11px", fontSize: 12 }}>你只能查看会话，发消息需要会话操作权限。</div>}
      {canWriteM3 && owned && conv.writeState?.canReply === false && <div role="status" className="m-dock-note">这不是客户当前的会话，不能在这里回复；到「专属会话」查看。</div>}
      <div style={{ padding: "9px 11px", borderTop: "1px solid var(--border)", display: "flex", gap: 8, alignItems: "flex-end" }}>
        <textarea
          className="ta"
          data-proof="session-dock-reply"
          rows={1}
          value={newSendBlocked ? "" : draft}
          aria-label={`回复会话 ${conv.id}`}
          disabled={!canDraft || newSendBlocked || Boolean(sharedDockBlock) || sending}
          onChange={(e) => updateDraft(e.target.value)}
          onKeyDown={(e) => {
            if (!shouldSendOnEnter(e)) return;
            e.preventDefault();
            void send();
          }}
          placeholder={newSendBlocked ? "上一条消息确认前不能发" : "回车发送，Shift+回车换行"}
          style={{ maxHeight: 80 }}
        />
        <button type="button" className="btn btn-pri btn-sm" aria-label="发送会话回复" title={refreshingDraft ? "正在刷新会话，读完再发送" : undefined} disabled={!canWrite || newSendBlocked || Boolean(sharedDockBlock) || !draft.trim() || sending} onClick={() => void send()}><Icon name="arrow" size={16} /></button>
      </div>
      {lengthHint && <div className="m-dock-count" data-over={lengthHint.over ? "" : undefined} role={lengthHint.over ? "alert" : "status"}>{lengthHint.text}</div>}
    </div>
  );
}
