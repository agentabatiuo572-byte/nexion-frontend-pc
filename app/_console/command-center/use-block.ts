"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { runOverviewRead } from "@/lib/admin/overview-read-scheduling";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";

export type Block<T> = { data: T | null; error: string | null; denied?: boolean; loading: boolean; readAt: number | null; reload: () => void };

/**
 * 一块数据的读取。每块各自加载、各自报错，一块失败不挡别的块（5.6）。
 * enabled 为 false 时不发请求。刷新时保留旧内容，失败才清掉（T09）。
 * load 要稳定：传模块级函数。refreshKey 变了就重读。
 */
export function useBlock<T>(load: (signal?: AbortSignal) => Promise<T>, enabled: boolean, refreshKey = 0, hideOnDenied = false): Block<T> {
  const empty = { data: null, error: null, loading: false, readAt: null };
  const [state, setState] = useState<Omit<Block<T>, "reload">>({ ...empty, loading: enabled });
  const request = useRef<AbortController | null>(null);
  const reload = useCallback(() => {
    if (!enabled) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setState((current) => ({ ...current, error: null, loading: true }));
    const read = () => load(signal).then(
      (data) => { if (!signal.aborted) setState({ data, error: null, loading: false, readAt: Date.now() }); },
      (cause: unknown) => {
        if (signal.aborted) return;
        const status = cause as { status?: number; httpStatus?: number; apiCode?: number } | null;
        const denied = isPermissionDenied(cause) || Boolean(hideOnDenied &&
          (status?.status === 403 || status?.httpStatus === 403 || status?.apiCode === 403));
        if (denied) announcePermissionDenied({ silent: true });
        setState({ data: null, error: denied && hideOnDenied ? null : displayAdminReadError(cause), denied, loading: false, readAt: null });
      },
    );
    runOverviewRead(load, () => { if (!signal.aborted) void read(); });
  }, [enabled, hideOnDenied, load]);
  useEffect(() => {
    if (!enabled) {
      setState({ data: null, error: null, loading: false, readAt: null });
      return undefined;
    }
    reload();
    return () => { request.current?.abort(); };
  }, [enabled, refreshKey, reload]);
  return { ...(enabled ? state : empty), reload };
}
