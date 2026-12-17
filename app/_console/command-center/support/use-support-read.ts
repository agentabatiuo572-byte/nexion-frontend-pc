"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { watchSupportTodo } from "@/app/components/shell/use-service-badges";
import { businessDay, businessStamp, parseBusinessTime } from "@/lib/admin/business-time";
import { displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { isSupportSessionExpired, SupportClientError } from "@/lib/admin/m-support-client";
import { MContentReadError } from "@/lib/admin/m-support-read-contract";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import { readCapabilities } from "@/lib/admin/support-home-capabilities";
import type { HomeCustomerScope } from "@/lib/admin/support-home-client";
import { teamFreshness, teamFreshUntil } from "@/lib/admin/team-display";
import { teamReadFailure } from "@/lib/admin/team-members-client";
import type { TeamContext } from "@/lib/admin/team-statistics";
import { supportHomeSessionHref, supportHomeVersion, type SupportHomeState } from "@/lib/nav/support-home";
import { useReach } from "@/lib/nav/use-reach";
import { useAdminAuth } from "@/lib/store/admin-auth";

/** 主管入口在核对组范围前、无负责组时传 enabled=false。组员集合只用于裁剪并集，不授予读取权限。 */
export function useSupportHomeScope(state: SupportHomeState, refreshKey: number, enabled = true) {
  const session = useAdminAuth(s => s.session);
  const epoch = useAdminAuth(s => s.authEpoch);
  const authenticated = useAdminAuth(s => s.isAuthenticated && !s.logoutPending);
  const reach = useReach();
  const sessionKey = adminShellSessionKey(session, epoch);
  const { mode } = state;
  const valid = enabled && authenticated && !!session && mode !== "DEFAULT" && supportHomeVersion(session, state.view) === mode;
  const can = (authority: string) => valid && !!session?.authorities.includes(authority);
  const m1 = can("service_m1_read"), m3 = can("service_m3_read");
  const groupId = mode === "MANAGED" && state.groupId ? Number(state.groupId) : undefined;
  const key = m1 || m3 ? `${sessionKey}|${mode}|${groupId ?? ""}` : null;
  const customers: HomeCustomerScope | null = key && session && (mode === "PERSONAL" || mode === "MANAGED")
    ? { mode, groupId, adminId: session.adminId } : null;
  const personal = mode !== "ALL" && !!session?.supportReadModes?.includes("PERSONAL");
  const capabilities = useSupportRead(key && `${key}|${refreshKey}`, refreshKey, signal => readCapabilities("support", signal));
  return { state, refreshKey, sessionKey, key, customers, reach, capabilities, m1, m3, personal, adminId: session?.adminId,
    dual: personal && !!session?.supportReadModes?.includes("MANAGED"), team: can("service_customer_team_read"),
    write: m3 && can("service_m3_write"), assign: m1 && can("service_m1_write") };
}
export type SupportHomeScope = ReturnType<typeof useSupportHomeScope>;

export function customerSession(scope: SupportHomeScope, customerId: string, label: "联系" | "发消息") {
  const href = scope.m3 && supportHomeSessionHref(scope.state, scope.reach, { customerId });
  return href ? { href, label: scope.write ? label : "查看会话" } : undefined;
}

export function homeFailureDetail(consequence: string, reason?: string) {
  return reason ? `${consequence} · ${reason.replace(/[。.]+$/, "")}` : undefined;
}

type ReadState<T> = { key: string; data?: T; readAt?: number; loading: boolean; error?: string; cause?: unknown };

/** 请求键只包含会改变数据范围的条件，列组合等展示偏好不触发重读。切换时同步隔离旧结果。 */
export function useSupportRead<T>(key: string | null, refreshKey: number | string,
  load: (signal: AbortSignal, previous?: T) => Promise<T>, polling: boolean | string = false) {
  const [result, setResult] = useState<ReadState<T>>();
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  const current = result?.key === key ? result : undefined;
  const run = useEffectEvent(async (signal: AbortSignal, requestKey: string) => {
    const previous = current?.data;
    setResult({ ...current, key: requestKey, loading: true });
    try {
      const data = await load(signal, previous);
      if (!signal.aborted) setResult({ key: requestKey, loading: false, data, readAt: Date.now() });
    } catch (cause) {
      if (signal.aborted || isSupportSessionExpired(cause)) return;
      const code = cause instanceof SupportClientError || cause instanceof MContentReadError ? cause.backendMessage
        : cause instanceof Error ? cause.message : undefined;
      const denied = code === "M3_CONVERSATION_SCOPE_CHANGED" || code === "M3_CONVERSATION_IDENTITY_CHANGED"
        || code === "SUPPORT_READ_SCOPE_INVALID" || isPermissionDenied(cause)
        || ((cause instanceof SupportClientError || cause instanceof MContentReadError) && (cause.status === 403 || cause.apiCode === 403));
      if (denied) announcePermissionDenied({ silent: true });
      const error = supportContractReadError(cause) ?? displayAdminReadError(cause);
      setResult({ ...(polling && !denied ? current : undefined), key: requestKey, loading: false, error, cause });
    }
  });
  useEffect(() => {
    if (!key) { setResult(undefined); return; }
    const controller = new AbortController();
    const start = () => run(controller.signal, key);
    if (typeof polling !== "string") {
      void start();
      return () => controller.abort();
    }
    // 会话类读者把当前请求交给推送同步，首轮 ready 也能复用挂载首读。
    let pending: Promise<void> | undefined;
    const reconcile = async (initial: boolean) => {
      // 事件发生前就开始的定时读取不能代表这次变化，等它结束后再读。
      if (!initial && pending) await pending;
      if (controller.signal.aborted) return;
      return pending ??= start().finally(() => { pending = undefined; });
    };
    void reconcile(true);
    const stop = watchSupportTodo(polling, retry, reconcile);
    return () => { stop(); controller.abort(); };
  }, [key, refreshKey, attempt, polling, retry]);
  const status = current?.error ? "error" : current?.data === undefined ? "loading" : "ready";
  return { status, data: current?.data, cause: current?.cause, errorDetail: current?.error,
    readAt: current?.readAt, retrying: current?.loading ?? false, onRetry: retry } as const;
}

/** 统计换版只重新取当前条件的第一页，不保留旧版的行或版本号。 */
export async function readHomeFirstPage<T>(read: () => Promise<T>, signal: AbortSignal) {
  try { return await read(); }
  catch (error) {
    const { status, apiCode, code } = teamReadFailure(error);
    if (signal.aborted || (status === 200 ? apiCode : status) !== 409
        || !["TEAM_STATISTICS_CHANGED", "SUPPORT_ANALYTICS_QUERY_CHANGED", "SUPPORT_ANALYTICS_VERSION_UNVERIFIABLE"].includes(code ?? "")) throw error;
    return read();
  }
}

// 一次性到期提示，不轮询统计，也不把团队的业务墙钟当成存储时区。
function useExpired(deadline: number) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!Number.isFinite(deadline) || Date.now() > deadline) return;
    const timer = window.setTimeout(() => tick(n => n + 1), deadline + 1 - Date.now());
    return () => window.clearTimeout(timer);
  }, [deadline]);
  return Date.now() > deadline;
}

export function useHomeAsOf(value?: string) {
  const time = value ? parseBusinessTime(value) : NaN;
  const delayed = useExpired(time + 120_000);
  if (!Number.isFinite(time)) return;
  const stamp = businessStamp(time);
  return `截至 ${stamp.startsWith(businessDay()) ? stamp.slice(11) : stamp}${delayed ? " · 统计更新延迟" : ""}`;
}

export function useHomeTeamAsOf(context?: TeamContext) {
  useExpired(context?.mode === "PUBLISHED" ? teamFreshUntil(context.teamAsOf) : NaN);
  const freshness = context && teamFreshness(context, Date.now());
  if (freshness?.state === "delayed") return freshness.text.replace("统计延迟", "统计更新延迟");
  return freshness?.text;
}
