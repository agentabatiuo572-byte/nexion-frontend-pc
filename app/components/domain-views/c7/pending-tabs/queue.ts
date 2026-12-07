"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { RobotPage, RobotPageQuery } from "@/lib/admin/robots-api";
import type { C7Original, C7Reopen } from "../c7-command";

type QueueId = number | string;

export type C7QueueReadback = (original: C7Original, succeeded: boolean) => Promise<boolean>;
export type C7QueueReadState = "loading" | "ready" | "failed";

export interface C7PendingTabProps {
  reloadKey: number;
  canWrite: boolean;
  onDecided: () => void;
  readback: RefObject<C7QueueReadback | null>;
  reopen?: C7Reopen;
  onReopenMissing: (original: C7Original) => void;
  paging: RobotPageQuery;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  onQueueState: (state: C7QueueReadState) => void;
  onQueueUserIds: (ids: readonly number[]) => void;
}

export function useC7PendingQueue<Row extends { userId: number }, Id extends QueueId>(
  { reloadKey, onDecided, readback, reopen, onReopenMissing, paging, setPage, setPageSize, onQueueState, onQueueUserIds }: C7PendingTabProps,
  fetchPage: (query: RobotPageQuery, signal: AbortSignal) => Promise<RobotPage<Row>>,
  rowId: (row: Row) => Id,
  originalId: (original: C7Original) => Id | undefined,
) {
  const { pageNum: page, pageSize } = paging;
  const [list, setList] = useState<RobotPage<Row> | "error" | null>(null);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<Id | null>(null);
  const [reopened, setReopened] = useState<{ original: C7Original; version: number }>();
  const handledReopen = useRef<C7Reopen>(undefined);
  const reopenVersion = useRef(0);
  const [advanceTo, setAdvanceTo] = useState<{ index: number; after: typeof list } | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const prevQueryKey = useRef("");

  const open = useCallback((id: Id | null) => {
    setReopened(undefined);
    setOpenId(id);
  }, []);

  const load = useCallback(async (recover?: C7Original) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;
    const readPage = (pageNum: number) => fetchPage({ pageNum, pageSize }, signal);
    const queryKey = JSON.stringify([page, pageSize]);
    if (prevQueryKey.current && prevQueryKey.current !== queryKey) setList(null);
    prevQueryKey.current = queryKey;
    setLoading(true);
    onQueueState("loading");
    try {
      const next = await readPage(page);
      if (signal.aborted) return false;
      const maxPage = Math.max(1, Math.ceil(next.total / pageSize));
      let currentPage = next;
      let pageNum = page;
      if (recover) {
        const id = originalId(recover);
        const matches = (row: Row) => rowId(row) === id;
        if (!currentPage.records.some(matches)) {
          // The item may have moved to another page while its result was unknown.
          for (let candidate = 1; candidate <= maxPage; candidate++) {
            if (candidate === page) continue;
            const other = await readPage(candidate);
            if (signal.aborted) return false;
            if (!other.records.some(matches)) continue;
            currentPage = other;
            pageNum = candidate;
            break;
          }
        }
        setAdvanceTo(null);
        if (id !== undefined && currentPage.records.some(matches)) {
          setOpenId(id);
          setReopened({ original: recover, version: ++reopenVersion.current });
        } else {
          setOpenId((current) => current === id ? null : current);
          onReopenMissing(recover);
        }
      }
      setList(currentPage);
      onQueueUserIds(currentPage.records.map((row) => row.userId));
      onQueueState("ready");
      if (pageNum !== page || page > maxPage) setPage(Math.min(pageNum, maxPage));
      return true;
    } catch {
      if (!signal.aborted) {
        setList("error");
        onQueueState("failed");
      }
      return false;
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [fetchPage, onQueueState, onQueueUserIds, onReopenMissing, originalId, page, pageSize, rowId, setPage]);

  useEffect(() => {
    const original = reopen !== handledReopen.current ? reopen?.original : undefined;
    handledReopen.current = reopen;
    void load(original);
    return () => { controllerRef.current?.abort(); };
  }, [load, reloadKey, reopen]);

  const rows = list && list !== "error" ? list.records : [];
  const index = rows.findIndex((row) => rowId(row) === openId);
  useEffect(() => {
    if (advanceTo === null || loading || list === null || list === advanceTo.after) return;
    const next = rows[advanceTo.index];
    open(next ? rowId(next) : null);
    setAdvanceTo(null);
  }, [advanceTo, loading, list, rows, open, rowId]);

  const refreshAfterDecision = useCallback((id: Id | undefined) => {
    if (id !== undefined && id === openId && index >= 0) setAdvanceTo({ index, after: list });
    return load();
  }, [index, list, load, openId]);
  const readCommand = useCallback<C7QueueReadback>((original, succeeded) => succeeded
    ? refreshAfterDecision(originalId(original))
    : load(), [load, originalId, refreshAfterDecision]);
  useEffect(() => {
    readback.current = readCommand;
    return () => { readback.current = null; };
  }, [readback, readCommand]);

  const afterDecided = () => { onDecided(); void refreshAfterDecision(openId ?? undefined); };
  return {
    page, setPage, pageSize, setPageSize, list, loading, openId, open, reopened, setAdvanceTo, load, rows,
    index, current: rows[index], total: list && list !== "error" ? list.total : 0, afterDecided,
  };
}
