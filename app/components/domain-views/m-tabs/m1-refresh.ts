import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { isSupportSessionExpired, SupportClientError } from "@/lib/admin/m-support-client";

// Activity reconnects layout effects before paint. Only reset confirmations on
// re-entry: a new URL mounts a new instance and must still consume its intent.
export function useM1Resume(resume: () => void) {
  const visited = useRef(false);
  const reconnect = useEffectEvent(resume);
  useLayoutEffect(() => {
    if (visited.current) reconnect();
    visited.current = true;
  }, []);
}

export type M1SectionRead = {
  scopeBlock?: string;
  onRefreshingChange?: (reading: boolean) => void;
};

// Only the displayed section contributes to the workbench header.
export function useM1SectionRead(reading: boolean, report?: M1SectionRead["onRefreshingChange"]) {
  useLayoutEffect(() => {
    report?.(reading);
    return () => report?.(false);
  }, [reading, report]);
}

// Never keep a snapshot across a denial, a changed query/version or a malformed response.
export function m1MayKeep(error: unknown) {
  if (isSupportSessionExpired(error)) return false;
  if (error instanceof SupportClientError) {
    const status = error.status === 200 ? error.apiCode : error.status;
    return status === 408 || status === 429 || status !== undefined && status >= 500 && status < 600;
  }
  return error instanceof TypeError || error instanceof DOMException && error.name === "TimeoutError";
}

export function m1Stale(at: string) {
  return `以下是 ${formatBusinessTimeCompact(at, "—")} 的数据，刷新失败`;
}
