"use client";

import { useEffect, useState } from "react";
import { fetchC1LedgerRows, type C1LedgerSummary, type JsonRecord } from "@/lib/admin/user360-client";

/** 摘要随整档刷新或身份变化而替换。切回页签可复用本次读到的同一页，换页时不展示旧行。 */
export function useDetailLedger(summary: C1LedgerSummary | undefined, view: "EARNINGS" | "EXCHANGE",
  active: boolean, onDenial: (error: unknown) => boolean, readKey: string,
  pageNum = 1, pageSize = 50) {
  const [result, setResult] = useState<{
    readKey: string;
    summary: C1LedgerSummary;
    pageNum: number;
    pageSize: number;
    rows: JsonRecord[] | null;
  }>();
  const samePage = result && result.readKey === readKey && result.summary.userNo === summary?.userNo
    && result.pageNum === pageNum && result.pageSize === pageSize ? result : undefined;
  const current = samePage && samePage.summary === summary ? samePage : undefined;
  const total = view === "EARNINGS" ? summary?.earningsTotal : summary?.exchangeTotal;
  // 刷新期间已打开的抽屉等本页新行。表格只在同一流水上界、同一总数时保留原页，
  // 避免重读期间整表收成一行、滚动位置丢失。上界变化时新表格仍等当前页。
  const previous = active && total && !current ? samePage?.rows : undefined;
  const previousTotal = view === "EARNINGS" ? samePage?.summary.earningsTotal : samePage?.summary.exchangeTotal;
  const retained = samePage?.summary.throughId === summary?.throughId && previousTotal === total ? previous : undefined;

  useEffect(() => {
    if (!active || !summary || !total || current) return;
    const controller = new AbortController();
    const { signal } = controller;
    void fetchC1LedgerRows(summary, view, pageNum, pageSize, signal).then(rows => {
      if (signal.aborted) return;
      setResult({ readKey, summary, pageNum, pageSize, rows });
    }).catch(error => {
      if (!signal.aborted && !onDenial(error)) setResult({ readKey, summary, pageNum, pageSize, rows: null });
    });
    return () => controller.abort();
  }, [summary, view, active, onDenial, readKey, pageNum, pageSize, total, current]);

  return { rows: current?.rows ?? retained ?? [], previous, loading: active && !!total && !current, failed: current?.rows === null };
}
