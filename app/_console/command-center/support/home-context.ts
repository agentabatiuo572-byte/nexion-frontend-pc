"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { reconcileSupportTodo } from "@/app/components/shell/use-service-badges";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import { canReadScopedSupport } from "@/lib/admin/m-client";
import { supportUnboundPolicyClient } from "@/lib/admin/m-support-client";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import type { PageGuideContent } from "@/lib/admin/page-guides";
import { useSupportInboxAlerts, type AlertConversation } from "@/lib/admin/support-alerts";
import { useConversationStream } from "@/lib/admin/use-conversation-stream";
import { readSupportHomeState, supportHomeHref, type SupportHomeState } from "@/lib/nav/support-home";
import { useAdminAuth, type AdminSession } from "@/lib/store/admin-auth";
import { useBlock } from "../use-block";

type HomeParameters = Omit<SupportHomeState, "mode">;
type InboxRead = { records: readonly AlertConversation[]; readAt: number };

// Wait for the subscribed reads so M3's dirty loop can merge events. watchSupportTodo owns the 30s fallback.
function useHomeConnection(enabled: boolean, session: AdminSession | null) {
  const epoch = useAdminAuth(s => s.authEpoch);
  const sessionKey = adminShellSessionKey(session, epoch);
  const connectionSignal = useRef<AbortSignal | null>(null);
  const stream = useConversationStream({
    enabled,
    onEvent: async () => true,
    fallbackPolling: false,
    onReconnectSnapshot: async signal => {
      if (signal.aborted) return;
      const initial = connectionSignal.current !== signal;
      connectionSignal.current = signal;
      await reconcileSupportTodo(sessionKey, initial);
    },
    onScopeInvalidated: () => announcePermissionDenied({ silent: true }),
  });
  // M3 reports terminal authorization failure without an exhaustion reason. Never retry that ticket.
  const denied = stream.reconnectExhausted && !stream.reconnectReason;
  useEffect(() => {
    if (enabled && denied) announcePermissionDenied({ silent: true });
  }, [enabled, denied]);
  if (!enabled || denied) return;
  // Both panels consume the same notice: personal uses onReconnect, managed uses action.
  if (stream.reconnectExhausted) return {
    status: "exhausted",
    notice: {
      exhausted: true, onReconnect: stream.retry,
      message: "连接已断开；下面是最近一次的数据 · 每 30 秒自动刷新",
      action: { label: "重新连接", onClick: stream.retry },
    },
  } as const;
  if (stream.reconnecting) return {
    status: "reconnecting",
    notice: { reconnecting: true, message: "连接已断开，正在重连；下面是最近一次的数据 · 每 30 秒自动刷新" },
  } as const;
  if (stream.ready) return { status: "connected", notice: null } as const;
}

export function useSupportHomeContext(session: AdminSession | null, state: SupportHomeState) {
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => setRefreshKey(key => key + 1), []);
  const replace = useCallback((patch: HomeParameters) => {
    const url = new URL(window.location.href);
    const next = supportHomeHref({ ...readSupportHomeState(session, url.searchParams), ...patch });
    const valid = readSupportHomeState(session, new URL(next, url).searchParams);
    // Leave the operations period and other unrelated page parameters alone.
    for (const key of ["view", "groupId", "opportunity", "days"] as const) {
      const value = valid[key];
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(null, "", url);
  }, [session]);

  const canRead = state.mode !== "DEFAULT" && canReadScopedSupport(session, "service_m3_read");
  const supervisor = canRead && !!session?.supportReadModes?.some(mode => mode === "ALL" || mode === "MANAGED");
  const unboundPolicy = useBlock(supportUnboundPolicyClient.read, supervisor, refreshKey);
  const connection = useHomeConnection(canRead, session);
  // The entry publishes the authorized B308 union before view/group filtering, not just the visible rows.
  const [inbox, publishInbox] = useState<InboxRead>();
  useSupportInboxAlerts(canRead ? inbox?.records ?? null : null, canRead && session ? session.adminId : 0,
    supervisor, unboundPolicy.data?.alertMinutes ?? null, inbox?.readAt, inbox ?? null);

  if (!session) return null;
  return { session, state, replace, refresh, refreshKey, connection, publishInbox, unboundPolicy };
}

export type SupportHomeContext = NonNullable<ReturnType<typeof useSupportHomeContext>>;
export type SupportHomeEntryProps = SupportHomeContext & {
  guideContent: PageGuideContent;
  operationsLoading: boolean;
};
