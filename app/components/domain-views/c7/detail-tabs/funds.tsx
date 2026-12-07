"use client";

/**
 * 机器人详情 ·「资金」页签（画板 05）：资金流水表（币种筛选、清除筛选、翻页），标题行右侧「调余额」开抽屉，确认框叠在抽屉上。
 * 读取只做最简单的一次：打开时读一页，换币种、翻页、页头刷新（detail 换了一份）重读；网址和迟到响应归 impl-c7read。
 * 余额来自外框的详情（useC7Detail）。写成功或被拒后重读余额失败时，页面按旧数据处理（ST-36、OP-128）：
 * 外框现在读失败会整页换成错误卡，还报不出「旧数据」，balance 状态先留在这里，由 impl-c7read / impl-c7cmd 接（见报告）。
 */
import { useCallback, useEffect, useState } from "react";
import { BlockState, Button, FilterBar, ListTime, Notice, Pager, Panel, Select, Table, TableLoading, Td, Th } from "@/app/components/rd";
import { businessClock, businessZone } from "@/lib/admin/business-time";
import { fetchRobotBills, type RobotAsset, type RobotBill, type RobotPage } from "@/lib/admin/robots-api";
import { amountDisplay } from "@/lib/format";
import { useC7Detail } from "../c7-detail-context";
import { BalanceDrawer } from "./funds/balance-drawer";
import { FUNDS_TEXT as T, billCategory, type BalanceDraft } from "./funds/text";
import "./funds.css";

/** fresh：余额是最新的；stale：重读失败，下面是 at 那次读到的（ST-36）；failed：余额没读到（OP-128）。 */
type BalanceRead = { kind: "fresh" } | { kind: "stale"; at: number; line: string } | { kind: "failed" };

const zero = (value: string) => /^[+-]?0*(?:\.0*)?$/.test(value);
const signed = (value: string) => value.startsWith("-") ? amountDisplay(value) : `+${amountDisplay(value)}`;

export function C7FundsTab() {
  const { detail, canWrite, writeBlocked, reload, reloading } = useC7Detail();
  const [asset, setAsset] = useState<"" | RobotAsset>("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [bills, setBills] = useState<RobotPage<RobotBill> | "error" | null>(null);
  const [loading, setLoading] = useState(true);
  /** TODO(impl-c7read / impl-c7cmd)：写成功或被拒后重读详情失败时设 stale（带那次读到的时间和第二句：T.staleAfterWrite / staleAfterReject / staleAfterReceipt），余额没读到设 failed；外框要先能报出这两种（见报告）。 */
  const [balance, setBalance] = useState<BalanceRead>({ kind: "fresh" });
  const [drawer, setDrawer] = useState<{ draft?: BalanceDraft; confirm?: Parameters<typeof BalanceDrawer>[0]["initialConfirm"] } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setBills(await fetchRobotBills(detail.userId, { pageNum: page, pageSize, asset: asset || undefined }));
    } catch {
      setBills("error");
    } finally {
      setLoading(false);
    }
  }, [detail, page, pageSize, asset]);
  useEffect(() => { void load(); }, [load]);
  /** 外框读到新的一份详情，余额就是最新的了（哪处重试成功都一起恢复，画板 05 ⑨）。 */
  useEffect(() => { setBalance({ kind: "fresh" }); }, [detail]);

  const rows = bills && bills !== "error" ? bills.records : [];
  const balanceReady = balance.kind === "fresh";
  const blocked = writeBlocked ?? (balance.kind === "stale" ? T.blockedStale : balance.kind === "failed" ? T.blockedFailed : undefined);
  const clear = () => { setAsset(""); setPage(1); };

  return (
    <>
      {balance.kind === "stale" && (
        <Notice tone="warn" title={T.staleTitle(businessClock(balance.at))}
          action={<Button size="sm" loading={reloading} loadingText="重试中…" onClick={reload}>{T.retry}</Button>}>
          {balance.line}
        </Notice>
      )}
      <Panel title={T.title} sub={businessZone().label} flush
        actions={canWrite && (
          <>
            {blocked && <span className="c7-funds-reason">{blocked}</span>}
            {balance.kind === "failed" && !writeBlocked && <Button size="sm" loading={reloading} loadingText="重试中…" onClick={reload}>{T.retry}</Button>}
            <Button size="sm" aria-disabled={blocked ? true : undefined} onClick={blocked ? undefined : () => setDrawer({})}>{T.adjust}</Button>
          </>
        )}>
        <div className="c7-funds-filter">
          <FilterBar onClear={clear} canClear={asset !== ""}
            scope={<Select aria-label={T.colAsset} value={asset} onChange={(value) => { setAsset(value as "" | RobotAsset); setPage(1); }}
              options={[{ value: "", label: T.allAssets }, { value: "USDT", label: "USDT" }, { value: "UVT", label: "UVT" }]} />} />
        </div>
        {bills === "error" ? (
          <BlockState state="error" title={T.failTitle} detail={T.failDetail} onRetry={() => void load()} retrying={loading} />
        ) : bills && bills.total === 0 && !loading ? (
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
                {bills === null ? <TableLoading columns={5} /> : rows.map((row) => (
                  <tr key={row.billNo}>
                    <Td><ListTime value={row.at} /></Td>
                    <Td>{billCategory(row.category)}</Td>
                    <Td>{row.asset}</Td>
                    <Td align="right"><span className={zero(row.amount) ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow"} data-num="">{signed(row.amount)}</span></Td>
                    <Td align="right"><span className={zero(row.balanceAfter) ? "rd-cat-hold rd-cat-zero" : "rd-cat-hold"} data-num="">{amountDisplay(row.balanceAfter)}</span></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {bills !== null && (
              <Pager label={T.title} total={bills.total} page={page} pageSize={pageSize} sizes={[10, 20, 50]} loading={loading}
                onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
            )}
          </>
        )}
      </Panel>
      {drawer && (
        <BalanceDrawer detail={detail} balanceReady={balanceReady} retrying={reloading} onRetryBalance={reload}
          initialDraft={drawer.draft} initialConfirm={drawer.confirm} onClose={() => setDrawer(null)} />
      )}
    </>
  );
}
