"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchM3MessagePage, type M3MessagePage } from "@/lib/admin/m-client";
import { isSupportSessionExpired } from "@/lib/admin/m-support-client";
import { displayAdminError } from "@/lib/admin/error-messages";
import { compareM3Messages } from "@/lib/admin/m3-message-order";
import type { ConversationWriteState, SessionConvo, SessionMsg } from "./data";
import type { MCtx } from "./types";

export function mergeM3Messages(previous: SessionMsg[], next: SessionMsg[]): SessionMsg[] {
  return [...new Map([...previous, ...next].map(message => [message.id, message])).values()].sort(compareM3Messages);
}
export type M3PagesState = { key: string; page: M3MessagePage | null; messages: SessionMsg[]; hasMore: boolean; cursor: number | null; loading: boolean; error: string; failed: "reset" | "older" | "latest"; change: "reset" | "older" | "latest"; revision: number; gap: boolean };
const empty = (key: string): M3PagesState => ({ key, page: null, messages: [], hasMore: false, cursor: null, loading: false, error: "", failed: "reset", change: "reset", revision: 0, gap: false });

/** Pages are private to the current identity/customer/assignment and never persisted. */
export function useM3MessagePages(summary: SessionConvo | null, scope: string, opening: number, connectionRevision: number, onDenied: (no: string, customer?: string) => void, loadDetail: MCtx["loadConversationDetail"]) {
  const key = summary ? `${scope}:${summary.id}:${summary.customerId}:${summary.ownerAdminId}:${summary.assignmentId}:${opening}` : "";
  const keyRef = useRef(key); keyRef.current = key;
  const summaryRef = useRef(summary); summaryRef.current = summary;
  const deniedRef = useRef(onDenied); deniedRef.current = onDenied;
  const loadDetailRef = useRef(loadDetail); loadDetailRef.current = loadDetail;
  const [writeState, setWriteState] = useState<{ key: string; value?: ConversationWriteState | null }>({ key: "" });
  const writeStateRef = useRef(writeState); writeStateRef.current = writeState;
  const writeKey = summary ? `${key}:${summary.status}` : "";
  const detailController = useRef<AbortController | null>(null), detailSerial = useRef(0);
  const [state, setState] = useState(() => empty(key));
  const stateRef = useRef(state); stateRef.current = state.key === key ? state : empty(key);
  const controller = useRef<AbortController | null>(null), serial = useRef(0);
  const readCursor = useRef<number | undefined>(undefined);
  // A reconnect must catch up the open thread even if the inbox version did not advance.
  const version = summary ? `${connectionRevision}:${summary.id}:${summary.version}:${summary.lastPublicMessageId ?? ""}:${summary.status}:${summary.unread}` : "";
  const versionRef = useRef(version);
  const invalidateWriteState = useCallback((no: string) => {
    if (summaryRef.current?.id !== no) return;
    detailController.current?.abort(); detailSerial.current++;
    setWriteState({ key: keyRef.current });
  }, []);
  const request = useCallback(async (kind: "reset" | "older" | "latest", supersede = false, contextCursor?: number) => {
    const current = summaryRef.current, requestKey = keyRef.current;
    if (!current || !requestKey || controller.current && !supersede) return;
    const before = stateRef.current;
    if (kind === "older" && (!before.page || !before.hasMore || before.cursor === null)) return;
    controller.current?.abort();
    const abort = new AbortController(), generation = ++serial.current;
    controller.current = abort;
    const isCurrent = () => !abort.signal.aborted && generation === serial.current && keyRef.current === requestKey;
    const requestWriteKey = `${requestKey}:${current.status}`;
    if (kind !== "older" && (kind === "reset" || writeStateRef.current.key !== requestWriteKey || !writeStateRef.current.value)) {
      detailController.current?.abort();
      const detailAbort = new AbortController(), detailGeneration = ++detailSerial.current;
      detailController.current = detailAbort;
      setWriteState({ key: requestKey });
      // Read metadata beside the message page, without delaying or replacing its messages.
      void loadDetailRef.current(current.id, detailAbort.signal, false).then(detail => {
        if (!detailAbort.signal.aborted && detailGeneration === detailSerial.current && keyRef.current === requestKey) {
          setWriteState({ key: requestWriteKey, value: detail?.writeState });
        }
      }).catch(() => {
        // This optional read cannot establish reply authority on failure: keep it unknown.
      });
    }
    // Preserve the same conversation while revalidating messages and write authority.
    setState(previous => ({ ...(previous.key !== requestKey ? empty(requestKey) : previous), loading: true, error: "", failed: kind }));
    try {
      const cursor = kind === "older" ? before.cursor! : contextCursor;
      const page = await fetchM3MessagePage(current.id, cursor, abort.signal);
      if (!isCurrent()) return;
      const reassigned = page.conversation.ownerAdminId !== current.ownerAdminId || page.conversation.assignmentId !== current.assignmentId;
      // 切回页面时消息可能先于收件箱返回，旧归属对不上不等于没有权限，等新收件箱换归属后重读。
      const revalidating = kind === "reset" && before.page !== null;
      if (page.conversation.customerId !== current.customerId || reassigned && !revalidating) throw Object.assign(new Error("会话范围已变化，请重新核对。"), { status: 403 });
      if (reassigned || page.conversation.version < current.version) throw Object.assign(new Error("会话刚有变化，请重新加载。"), { status: 409 });
      readCursor.current = cursor;
      setState(previous => {
        const base = kind === "reset" || previous.key !== requestKey ? empty(requestKey) : previous;
        const overlaps = !base.messages.length || page.messages.some(message => base.messages.some(old => old.id === message.id));
        // A burst larger than ten must not create a hidden hole between the old tail and latest page.
        const disconnected = kind === "latest" && base.messages.length > 0 && page.messages.length > 0 && !overlaps;
        const gap = base.gap || disconnected;
        const latest = kind === "latest" && base.page !== null;
        return { ...base, page, messages: disconnected ? base.messages : mergeM3Messages(base.messages, page.messages),
          hasMore: latest ? base.hasMore : page.hasMore, cursor: latest ? base.cursor : page.nextBeforeMessageId,
          loading: false, error: "", change: kind, revision: base.revision + 1, gap };
      });
    } catch (cause) {
      if (!isCurrent() || isSupportSessionExpired(cause)) return;
      const status = cause && typeof cause === "object" && "status" in cause ? Number(cause.status) : 0;
      if (status === 403 || status === 404) {
        setState(empty("")); deniedRef.current(current.id, current.customerId);
      } else setState(previous => ({ ...previous, loading: false, error: displayAdminError(cause), failed: kind }));
    } finally { if (generation === serial.current) controller.current = null; }
  }, []);
  useEffect(() => {
    serial.current++; controller.current?.abort(); controller.current = null;
    versionRef.current = version;
    if (!key) setState(empty(key));
    else if (stateRef.current.page) {
      // Reconnect after the parent starts this visit's inbox generation.
      const generation = serial.current;
      queueMicrotask(() => { if (generation === serial.current) void request("reset"); });
    } else void request("reset");
    return () => {
      setWriteState({ key: "" });
      setState(previous => previous.page ? { ...previous, loading: true, failed: "reset" } : previous);
      serial.current++; controller.current?.abort(); controller.current = null;
      detailSerial.current++; detailController.current?.abort(); detailController.current = null;
    };
  }, [key, request]);
  useEffect(() => {
    if (versionRef.current === version) return;
    versionRef.current = version;
    if (key) void request(stateRef.current.page ? "latest" : "reset", true);
  }, [version, key, request]);
  const safe = state.key === key ? state : empty(key);
  return { ...safe,
    writeState: writeState.key === writeKey && writeState.value ? summary?.writeState ?? writeState.value : undefined,
    readCursor: readCursor.current,
    readReady: Boolean(safe.page && safe.page.conversation.id === summary?.id && (safe.failed === "older" || !safe.loading && !safe.error) && safe.page.conversation.version >= (summary?.version ?? 0)),
    contextReady: Boolean(safe.page && safe.page.conversation.id === summary?.id && !safe.gap && (safe.failed === "older" || !safe.loading && !safe.error) && safe.page.conversation.version >= (summary?.version ?? 0)),
    loadOlder: () => request("older"), retry: () => request(safe.failed), refresh: () => request("latest"), newest: () => request("reset", true),
    invalidateWriteState,
    refreshReadContexts: (page: { beforeMessageId?: number }) => request("latest", true, page.beforeMessageId),
  };
}
