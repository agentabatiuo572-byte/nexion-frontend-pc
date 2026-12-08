"use client";

/**
 * 机器人详情 ·「资金」页签（画板 05）：资金流水表（币种筛选、清除筛选、翻页），标题行右侧「调余额」开抽屉，确认框叠在抽屉上。
 * 读取只做最简单的一次：打开时读一页，换币种、翻页、页头刷新（detail 换了一份）重读；网址和迟到响应归 impl-c7read。
 * 余额来自外框的详情（useC7Detail）。写成功或被拒后重读余额失败时，页面按旧数据处理（ST-36、OP-128）：
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BlockState, Button, FilterBar, ListTime, Pager, Panel, Select, Table, TableLoading, Td, Th } from "@/app/components/rd";
import { businessZone } from "@/lib/admin/business-time";
import { fetchRobotBills, type RobotAsset, type RobotBill, type RobotPage } from "@/lib/admin/robots-api";
import { UsersRequestError } from "@/lib/admin/user360-client";
import { amountDisplay } from "@/lib/format";
import { useC7Detail } from "../c7-detail-context";
import { BalanceDrawer } from "./funds/balance-drawer";
import { FUNDS_TEXT as T, billCategory, type BalanceDraft } from "./funds/text";
import "./funds.css";

/** fresh：余额是最新的；stale：重读失败，下面是 at 那次读到的（ST-36）；failed：余额没读到（OP-128）。 */
type BalanceRead = { kind: "fresh" } | { kind: "stale"; at: number; line: string } | { kind: "failed" };

const zero = (value: string) => /^[+-]?0*(?:\.0*)?$/.test(value);
const signed = (value: string) => value.startsWith("-") ? amountDisplay(value) : `+${amountDisplay(value)}`;
function balanceState(stale: boolean, loadedAt: number, staleLine?: string): BalanceRead {
  return stale ? { kind: "stale", at: loadedAt, line: staleLine ?? "" } : { kind: "fresh" };
}

const PAGE_SIZES = [10, 20, 50] as const;
const DEFAULT_PAGE_SIZE = 20;

function readFundsUrl(search: string): { asset: "" | RobotAsset; page: number; pageSize: number } {
  const params = new URLSearchParams(search);
  const rawAsset = params.get("asset") ?? "";
  const asset: "" | RobotAsset = rawAsset === "USDT" || rawAsset === "UVT" ? rawAsset : "";
  const rawPage = Number(params.get("fundsPage") ?? "");
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const rawPageSize = Number(params.get("fundsPageSize") ?? "");
  const pageSize = (PAGE_SIZES as readonly number[]).includes(rawPageSize) ? rawPageSize : DEFAULT_PAGE_SIZE;
  return { asset, page, pageSize };
}

function writeFundsUrl(asset: "" | RobotAsset, page: number, pageSize: number): string {
  const params = new URLSearchParams(window.location.search);
  if (asset) params.set("asset", asset); else params.delete("asset");
  if (page > 1) params.set("fundsPage", String(page)); else params.delete("fundsPage");
  if (pageSize !== DEFAULT_PAGE_SIZE) params.set("fundsPageSize", String(pageSize)); else params.delete("fundsPageSize");
  const search = params.toString();
  const next = `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`;
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(window.history.state, "", next);
  }
  return search;
}

export function C7FundsTab() {
  const { detail, loadedAt, stale, staleLine, canWrite, writeBlocked, reload, reloading, recovery, clearRecovery } = useC7Detail();
  const searchParams = useSearchParams();
  const searchStr = searchParams.toString();
  const [initial] = useState(() => readFundsUrl(typeof window !== "undefined" ? window.location.search : searchStr));
  const [asset, setAsset] = useState<"" | RobotAsset>(initial.asset);
  const [page, setPage] = useState(initial.page);
  const [pageSize, setPageSize] = useState(initial.pageSize);
  const [bills, setBills] = useState<RobotPage<RobotBill> | { error: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [drawer, setDrawer] = useState(false);
  const reqSeq = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const prevQueryKey = useRef("");
  const lastWrittenSearch = useRef<string | null>(null);
  const prevSearchStr = useRef(searchStr);

  useEffect(() => {
    lastWrittenSearch.current = writeFundsUrl(asset, page, pageSize);
  }, [asset, page, pageSize]);

  useEffect(() => {
    if (prevSearchStr.current === searchStr) return;
    prevSearchStr.current = searchStr;
    if (lastWrittenSearch.current === searchStr) return;
    lastWrittenSearch.current = searchStr;
    const next = readFundsUrl(searchStr);
    setAsset(next.asset);
    setPage(next.page);
    setPageSize(next.pageSize);
  }, [searchStr]);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const seq = ++reqSeq.current;
    const queryKey = JSON.stringify([detail.userId, page, pageSize, asset]);
    if (prevQueryKey.current && prevQueryKey.current !== queryKey) {
      setBills(null);
    }
    prevQueryKey.current = queryKey;
    setLoading(true);
    try {
      const next = await fetchRobotBills(detail.userId, { pageNum: page, pageSize, asset: asset || undefined }, controller.signal);
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      setBills(next);
      const maxPage = Math.max(1, Math.ceil(next.total / pageSize));
      if (page > maxPage) setPage(maxPage);
    } catch (error) {
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      const detailText = error instanceof UsersRequestError && error.code === "C7_RESPONSE_INVALID" ? error.message : T.failDetail;
      setBills({ error: detailText });
    } finally {
      if (!controller.signal.aborted && seq === reqSeq.current) setLoading(false);
    }
  }, [detail, page, pageSize, asset]);
  useEffect(() => {
    void load();
    return () => { controllerRef.current?.abort(); };
  }, [load]);

  const balance: BalanceRead = balanceState(stale, loadedAt, staleLine);

  const billsError = bills && "error" in bills ? bills.error : null;
  const billsPage = bills && !("error" in bills) ? bills : null;
  const rows = billsPage ? billsPage.records : [];
  const balanceReady = balance.kind === "fresh";
  // 旧数据的提示条在外框汇总带上方（所有页签共用）；这里只写资金自己的停用原因（画板 05 ⑤⑨⑬）。
  const blocked = balance.kind === "stale" ? T.blockedStale : writeBlocked ?? (balance.kind === "failed" ? T.blockedFailed : undefined);
  const clear = () => { setAsset(""); setPage(1); };
  const original = recovery?.original.kind === "BALANCE" ? recovery.original : undefined;
  const close = () => {
    setDrawer(false);
    if (original) clearRecovery();
  };

  return (
    <>
      <Panel title={T.title} sub={businessZone().label} flush
        actions={canWrite && (
          <>
            {blocked && <span className="c7-funds-reason">{blocked}</span>}
            {balance.kind === "failed" && !writeBlocked && <Button size="sm" loading={reloading} loadingText="重试中…" onClick={() => void reload()}>{T.retry}</Button>}
            <Button size="sm" aria-disabled={blocked ? true : undefined} onClick={blocked ? undefined : () => setDrawer(true)}>{T.adjust}</Button>
          </>
        )}>
        <div className="c7-funds-filter">
          <FilterBar onClear={clear} canClear={asset !== ""}
            scope={<Select aria-label={T.colAsset} value={asset} onChange={(value) => { setAsset(value as "" | RobotAsset); setPage(1); }}
              options={[{ value: "", label: T.allAssets }, { value: "USDT", label: "USDT" }, { value: "UVT", label: "UVT" }]} />} />
        </div>
        {billsError ? (
          <BlockState state="error" title={T.failTitle} detail={billsError} onRetry={() => void load()} retrying={loading} />
        ) : billsPage && billsPage.total === 0 && !loading ? (
          asset ? <BlockState state="empty" title={T.emptyFilteredTitle} /> : <BlockState state="empty" title={T.emptyTitle} detail={T.emptyDetail} />
        ) : (
          <>
            <Table label={T.title}>
              <thead><tr>
                <Th>{T.colTime}</Th>
                <Th>{T.colType}</Th>
                <Th>{T.colAsset}</Th>
                <Th align="right">{T.colAmount}</Th>
                <Th align="right">{T.colAfter}</Th>
              </tr></thead>
              <tbody>
                {billsPage === null ? <TableLoading columns={5} /> : rows.map((row) => (
                  <tr key={row.billNo}>
                    <Td><ListTime value={row.at} /></Td>
                    <Td>{billCategory(row.category, row.amount)}</Td>
                    <Td>{row.asset}</Td>
                    <Td align="right"><span className={zero(row.amount) ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow"} data-num="">{signed(row.amount)}</span></Td>
                    <Td align="right"><span className={zero(row.balanceAfter) ? "rd-cat-hold rd-cat-zero" : "rd-cat-hold"} data-num="">{amountDisplay(row.balanceAfter)}</span></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {billsPage !== null && (
              <Pager label={T.title} total={billsPage.total} page={page} pageSize={pageSize} sizes={PAGE_SIZES} loading={loading}
                onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
            )}
          </>
        )}
      </Panel>
      {canWrite && (drawer || original) && (
        <BalanceDrawer key={original?.commandKey} detail={detail} balanceReady={balanceReady} retrying={reloading}
          writeBlocked={blocked} reload={reload} onRetryBalance={() => void reload()}
          initialDraft={original?.draft as BalanceDraft | undefined} initialNote={original?.args.body.operationNote} onClose={close} />
      )}
    </>
  );
}
