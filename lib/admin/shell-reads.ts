"use client";

import { useEffect, useState, type RefObject } from "react";
import { usePathname } from "next/navigation";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { adminAuthLifecycleEpoch, adminReadCurrent, adminWriteRevision, AdminAuthEpochChangedError } from "./auth-lifecycle";
import { readPendingApprovalSummary, readPendingApprovals, type A2OperationRow } from "./a2-client";
import { displayAdminReadError } from "./error-messages";
import { announcePermissionDenied, isPermissionDenied } from "./operation-confirm-error";
import { fetchA3RuntimeFlags } from "./a3-runtime";
import { useBDomainDashboard } from "./b-client";
import { fetchBusinessCalendar } from "./business-calendar-client";

export const SHELL_REFRESH_EVENT = "admin:shell-refresh";

// Only these shell reads can skip navigation. A2/A3 pages and write verification use their own clients.
function shellRead<T>(load: (signal: AbortSignal) => Promise<T>) {
  type Read = { revision: number; controller: AbortController; task: Promise<T>; successAt?: number; replacement?: Promise<T> };
  let latest: Read | undefined;
  useAdminAuth.subscribe((state, previous) => {
    if (!state.logoutPending && state.authEpoch === previous.authEpoch) return;
    latest?.controller.abort();
    latest = undefined;
  });
  return (force = false): Promise<T> => {
    const previous = latest;
    const revision = adminWriteRevision();
    if (!force && previous?.revision === revision && (previous.successAt === undefined || Date.now() - previous.successAt < 60_000)) {
      return previous.task;
    }
    const epoch = adminAuthLifecycleEpoch();
    const controller = new AbortController();
    const read: Read = { revision, controller, task: load(controller.signal).then(value => {
      if (!adminReadCurrent(epoch)) throw new AdminAuthEpochChangedError();
      if (read.replacement) return read.replacement;
      read.successAt = Date.now();
      return value;
    }).catch((error: unknown) => {
      if (read.replacement) return read.replacement;
      if (latest === read) latest = undefined;
      throw error;
    }) };
    latest = read;
    if (previous && previous.successAt === undefined) {
      // Both the bell and a mounted home block must follow the newer read.
      previous.replacement = read.task;
      previous.controller.abort();
    }
    return read.task;
  };
}

type ApprovalData = Awaited<ReturnType<typeof readPendingApprovalSummary>> & { rows?: A2OperationRow[] };
type ApprovalRead = Promise<ApprovalData>;
const approvalReaders = new Map<(read: ApprovalRead) => void, RefObject<boolean> | undefined>();
const readApprovals = shellRead<ApprovalData>(async signal => {
  if (![...approvalReaders.values()].some(drawer => drawer?.current)) return readPendingApprovalSummary(signal);
  // The open drawer, badge and home must describe the same queue. Preserve the drawer's server order.
  const rows = await readPendingApprovals(signal);
  const oldest = [...rows].sort((a, b) => Date.parse(a.rawTs ?? "") - Date.parse(b.rawTs ?? "") || a.ts.localeCompare(b.ts))[0] ?? null;
  return { total: rows.length, oldest, rows };
});

// Every subscriber joins the same summary or complete pending read, including on retries.
function loadApprovals(force: boolean) {
  const read = readApprovals(force);
  approvalReaders.forEach((_, join) => join(read));
}
const reloadApprovals = () => loadApprovals(true);

const emptyApprovals = { data: null, error: null, loading: false };
export function useShellApprovals(enabled: boolean, trigger: { pathname: string; drawer?: RefObject<boolean> } | { refreshKey: number }) {
  const pathname = "pathname" in trigger ? trigger.pathname : undefined;
  const drawer = "drawer" in trigger ? trigger.drawer : undefined;
  const refreshKey = "refreshKey" in trigger ? trigger.refreshKey : undefined;
  const home = refreshKey !== undefined;
  const [state, setState] = useState<{ data: ApprovalData | null; error: string | null; loading: boolean }>({ ...emptyApprovals, loading: enabled });
  useEffect(() => {
    if (!enabled) {
      setState(emptyApprovals);
      return;
    }
    let current: ApprovalRead | undefined;
    const epoch = adminAuthLifecycleEpoch();
    const join = (read: ApprovalRead) => {
      if (current === read) return;
      current = read;
      setState(previous => ({ ...previous, loading: true, error: home ? null : previous.error }));
      read.then(data => {
        if (current === read && adminReadCurrent(epoch)) setState({ data, loading: false, error: null });
      }, (cause: unknown) => {
        if (current !== read || !adminReadCurrent(epoch)) return;
        if (home && isPermissionDenied(cause)) announcePermissionDenied({ silent: true });
        setState({ ...emptyApprovals, error: displayAdminReadError(cause) });
      });
    };
    approvalReaders.set(join, drawer);
    return () => {
      current = undefined;
      approvalReaders.delete(join);
    };
  }, [enabled, home, drawer]);
  useEffect(() => {
    if (enabled) loadApprovals(Boolean(refreshKey));
  }, [enabled, pathname, refreshKey]);
  return { ...(enabled ? state : emptyApprovals), reload: reloadApprovals };
}

export const readShellCalendar = shellRead(() => fetchBusinessCalendar());
export const readShellFlags = shellRead(fetchA3RuntimeFlags);

export function useShellDashboard(enabled: boolean) {
  const dashboard = useBDomainDashboard(enabled, "default", usePathname());
  const { reload } = dashboard;
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => void reload(false); // bell and coverage share the same in-flight GET
    window.addEventListener(SHELL_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(SHELL_REFRESH_EVENT, refresh);
  }, [enabled, reload]);
  return dashboard;
}
