"use client";

import { useLayoutEffect } from "react";

// Browser Back restores the source for this visit. Shell links reuse only the URL.
export function overviewEntryState(path: string) {
  return typeof window !== "undefined" && window.history.state?.overviewEntry === path
    ? { overviewEntry: path } : null;
}

export function useOverviewEntry(path: string, param: string, inbound: boolean) {
  useLayoutEffect(() => {
    if (!inbound || window.location.pathname !== path) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has(param)) return;
    url.searchParams.delete(param);
    window.history.replaceState({ overviewEntry: path }, "", url);
  }, [path, param, inbound]);
  return inbound || Boolean(overviewEntryState(path));
}
