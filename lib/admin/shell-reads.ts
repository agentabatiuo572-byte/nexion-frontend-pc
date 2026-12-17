"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { adminAuthLifecycleEpoch, adminReadCurrent, adminWriteRevision, AdminAuthEpochChangedError } from "./auth-lifecycle";
import { readPendingApprovals } from "./a2-client";
import { fetchA3RuntimeFlags } from "./a3-client";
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

export const readShellApprovals = shellRead(readPendingApprovals);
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
