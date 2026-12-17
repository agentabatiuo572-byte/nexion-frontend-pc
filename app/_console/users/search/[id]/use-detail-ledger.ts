"use client";

import { useEffect, useState } from "react";
import { fetchC1LedgerRows, type C1LedgerSummary, type JsonRecord } from "@/lib/admin/user360-client";

/** 摘要随整档刷新或身份变化而替换。切回页签可复用本次读到的同一页，换页时不展示旧行。 */
export function useDetailLedger(summary: C1LedgerSummary | undefined, view: "EARNINGS" | "EXCHANGE",
  active: boolean, onDenial: (error: unknown) => boolean, pageNum = 1, pageSize = 50) {
  const [result, setResult] = useState<{
    summary: C1LedgerSummary;
    pageNum: number;
    pageSize: number;
    rows: JsonRecord[] | null;
  }>();
  const current = result && result.summary === summary && result.pageNum === pageNum && result.pageSize === pageSize ? result : undefined;
  const total = view === "EARNINGS" ? summary?.earningsTotal : summary?.exchangeTotal;

  useEffect(() => {
    if (!active || !summary || !total || current) return;
    const controller = new AbortController();
    const { signal } = controller;
    void fetchC1LedgerRows(summary, view, pageNum, pageSize, signal).then(rows => {
      if (!signal.aborted) setResult({ summary, pageNum, pageSize, rows });
    }).catch(error => {
      if (!signal.aborted && !onDenial(error)) setResult({ summary, pageNum, pageSize, rows: null });
    });
    return () => controller.abort();
  }, [summary, view, active, onDenial, pageNum, pageSize, total, current]);

  return { rows: current?.rows ?? [], loading: !!total && !current, failed: current?.rows === null };
}
