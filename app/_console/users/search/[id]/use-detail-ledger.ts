"use client";

import { useEffect, useState } from "react";
import { fetchC1LedgerRows, type C1LedgerSummary, type JsonRecord } from "@/lib/admin/user360-client";

/** 摘要随整档刷新或身份变化而替换。切回页签可复用本次读到的同一页，换页时不展示旧行。 */
export function useDetailLedger(summary: C1LedgerSummary | undefined, view: "EARNINGS" | "EXCHANGE",
  active: boolean, onDenial: (error: unknown) => boolean, readKey: string,
  replaceRows: (kind: "earning" | "exchange", before: JsonRecord[], after: JsonRecord[]) => void,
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
  // 仅供刷新期间已经点开的抽屉使用。新表格始终等待当前页，不能把旧行当作新结果。
  const previous = active && total && !current ? samePage?.rows : undefined;

  useEffect(() => {
    if (!active || !summary || !total || current) return;
    const controller = new AbortController();
    const { signal } = controller;
    void fetchC1LedgerRows(summary, view, pageNum, pageSize, signal).then(rows => {
      if (signal.aborted) return;
      replaceRows(view === "EARNINGS" ? "earning" : "exchange", previous ?? [], rows);
      setResult({ readKey, summary, pageNum, pageSize, rows });
    }).catch(error => {
      if (!signal.aborted && !onDenial(error)) setResult({ readKey, summary, pageNum, pageSize, rows: null });
    });
    return () => controller.abort();
  }, [summary, view, active, onDenial, readKey, replaceRows, pageNum, pageSize, total, current, previous]);

  return { rows: current?.rows ?? [], previous, loading: !!total && !current, failed: current?.rows === null };
}
