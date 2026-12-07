"use client";

/**
 * 机器人详情 ·「设备」页签：画板 07（发设备、改单台日收益、补历史收益）。
 * 打开时读一次设备列表，详情刷新（detail 换了）时重读；翻页、网址、防迟到响应归 impl-c7read。
 * 没有修改权限时写按钮整个不显示、不留操作列（OP-124）；writeBlocked 有值时按钮停用，原因常显在标题行（OP-126）。
 * 列按 03 ST-01 排：设备 → 状态 → 类型 → 金额 → 购买日期 → 操作（画板的顺序和它不同，见报告）。
 */
import { useEffect, useRef, useState } from "react";
import { Ban, CircleCheck, Clock3 } from "lucide-react";
import { BlockState, Button, Cell, Pager, Panel, StatusTag, Table, TableLoading, TableMessage, Td, Th, Tr } from "@/app/components/rd";
import { amountDisplay } from "@/lib/format";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { fetchRobotDevices, type Device, type RobotBackfillResult, type RobotDevicesResult } from "@/lib/admin/robots-api";
import { useC7Detail } from "../c7-detail-context";
import { C7BackfillConfirm, C7BackfillResult, C7DailyEarningConfirm, C7GrantDrawer, deviceCode } from "./devices/dialogs";
import { C7_DEVICES_TEXT as T } from "./devices/text";
import "./devices.css";

type Dialog = { kind: "grant" } | { kind: "backfill" } | { kind: "daily"; device: Device } | { kind: "result"; result: RobotBackfillResult };

const PAGE_SIZES = [10, 20, 50] as const;

/** 一格两行的钱（VS-17 往来的钱用青；0 淡一档）：主行 USDT，第二行 UVT，单位弱文字。 */
function Money({ value, unit, note }: { value: string; unit: string; note?: string }) {
  const zero = Number(value) === 0;
  return (
    <span className={zero ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow"}>
      {amountDisplay(value)}<span className="c7-devices-unit"> {unit}</span>
      {note && <span className="c7-devices-unit"> · {note}</span>}
    </span>
  );
}

const isDeviceStopped = (device: Device) => device.slotState === "STOPPED" || device.status === "STOPPED" || device.status === "DISABLED";

function DeviceStatus({ device }: { device: Device }) {
  if (isDeviceStopped(device)) return <StatusTag tone="done" icon={Ban}>{T.stopped}</StatusTag>;
  return device.slotState === "ACTIVE"
    ? <StatusTag tone="ok" icon={CircleCheck}>{T.running}</StatusTag>
    : <StatusTag tone="neutral" icon={Clock3}>{T.inventory}</StatusTag>;
}

export function C7DevicesTab() {
  const { detail, canWrite, writeBlocked, recovery, recoveryDevice, clearRecovery, reload, backfillReplay, clearBackfillReplay, deviceRefreshKey } = useC7Detail();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(20);
  const [data, setData] = useState<RobotDevicesResult | null>(null);
  /** 读取失败时是给运营看的原因（ST-34），没失败是 false。 */
  const [failed, setFailed] = useState<string | false>(false);
  const [loading, setLoading] = useState(true);
  const [retryKey, setRetryKey] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const reqSeq = useRef(0);
  const prevQueryKey = useRef("");

  useEffect(() => {
    const controller = new AbortController();
    const seq = ++reqSeq.current;
    const queryKey = JSON.stringify([detail.userId, page, pageSize]);
    if (prevQueryKey.current && prevQueryKey.current !== queryKey) {
      setData(null);
    }
    prevQueryKey.current = queryKey;
    setLoading(true);
    setFailed(false);
    fetchRobotDevices(detail.userId, { pageNum: page, pageSize }, controller.signal).then((next) => {
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      setData(next);
      setLoading(false);
      const maxPage = Math.max(1, Math.ceil(next.page.total / pageSize));
      if (page > maxPage) setPage(maxPage);
    }, (error: unknown) => {
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      setData(null);
      setFailed(displayAdminReadError(error));
      setLoading(false);
    });
    return () => controller.abort();
  }, [detail, page, pageSize, retryKey, deviceRefreshKey]);

  const open = (next: Dialog) => (event: { currentTarget: HTMLElement }) => { trigger.current = event.currentTarget; setDialog(next); };
  const original = recovery?.original;
  const grant = original?.kind === "DEVICES_GRANT" ? original : undefined;
  const backfill = original?.kind === "EARNINGS_BACKFILL" ? original : undefined;
  const daily = original?.kind === "DEVICE_DAILY_EARNING" ? original : undefined;
  const recovered = grant ?? backfill ?? daily;
  const close = () => {
    setDialog(null);
    if (recovered) clearRecovery();
    if (backfillReplay) clearBackfillReplay();
  };
  const reloadDevices = () => setRetryKey((key) => key + 1);
  const refresh = async () => { if (!await reload()) reloadDevices(); };
  const refreshRejectedBackfill = async () => {
    const [balance, devices] = await Promise.all([
      reload(), fetchRobotDevices(detail.userId, { pageNum: page, pageSize }).then(() => true, () => false),
    ]);
    if (!balance) reloadDevices();
    return balance && devices;
  };
  const shared = { detail, writeBlocked, returnFocus: () => trigger.current, onClose: close };
  const slots = data?.slots ?? detail.slots;
  const rows = data?.page.records ?? [];
  const listBlocked = failed ? T.listFailedBlock : loading ? T.loading : undefined;
  const listDailyBlocked = failed ? T.listFailedDaily : loading ? T.loading : undefined;
  const noDevices = data?.page.total === 0;
  const backfillReason = writeBlocked ?? listBlocked ?? (noDevices ? T.empty : undefined);
  const dailyReason = writeBlocked ?? listDailyBlocked;
  const selected = daily ? rows.find((device) => device.deviceId === daily.args.deviceId) ?? recoveryDevice
    : dialog?.kind === "daily" ? rows.find((device) => device.deviceId === dialog.device.deviceId) ?? dialog.device : undefined;
  const active = backfillReplay ? "result" : grant ? "grant" : backfill ? "backfill" : daily ? "daily" : dialog?.kind;
  const result = backfillReplay ?? (dialog?.kind === "result" ? dialog.result : undefined);
  const columns = canWrite ? 7 : 6;

  return (
    <>
      <Panel className="c7-devices" title={T.title} sub={T.zoneSub} flush
        actions={canWrite && <>
          {(writeBlocked || noDevices) && <span className="c7-devices-locked">{writeBlocked ?? T.empty}</span>}
          <Button size="sm" variant="secondary" disabledReason={backfillReason} onClick={open({ kind: "backfill" })}>{T.backfill}</Button>
          <Button size="sm" variant="secondary" disabledReason={writeBlocked} onClick={open({ kind: "grant" })}>{T.grant}</Button>
        </>}>
        {failed && !data ? (
          <BlockState state="error" title={T.readFailed} detail={failed} onRetry={() => setRetryKey((key) => key + 1)} retrying={loading} />
        ) : (
          <Table label={T.title}>
            <thead>
              <tr>
                <Th>{T.colDevice}</Th>
                <Th>{T.colStatus}</Th>
                <Th>{T.colType}</Th>
                <Th align="right">{T.colDaily}</Th>
                <Th align="right">{T.colTotal}</Th>
                <Th>{T.colDate}</Th>
                {canWrite && <Th sticky="end">{T.colAction}</Th>}
              </tr>
            </thead>
            <tbody>
              {loading && !data ? <TableLoading columns={columns} />
                : rows.length === 0 ? (
                  <TableMessage columns={columns}>
                    <div className="c7-devices-empty">
                      <span>{T.empty}</span>
                      {canWrite && <span className="c7-devices-unit">{T.emptyHint}</span>}
                    </div>
                  </TableMessage>
                ) : rows.map((device) => (
                  <Tr key={device.deviceId}>
                    <Td><Cell main={device.productName} sub={<span data-mono="">{deviceCode(device)}</span>} /></Td>
                    <Td><DeviceStatus device={device} /></Td>
                    <Td>{device.phoneDevice ? T.phoneType : T.boxType}</Td>
                    <Td align="right">
                      <Cell num main={<Money value={device.dailyUsdt} unit="USDT" />}
                        sub={<Money value={device.dailyUvt} unit="UVT" note={device.slotState === "INVENTORY" && !isDeviceStopped(device) ? T.slotLater : undefined} />} />
                    </Td>
                    <Td align="right"><Cell num main={<Money value={device.totalUsdt} unit="USDT" />} sub={<Money value={device.totalUvt} unit="UVT" />} /></Td>
                    <Td><span className="c7-devices-date">{device.purchasedAt}</span></Td>
                    {canWrite && (
                      <Td sticky="end">
                        <Button size="sm" variant="secondary" disabledReason={dailyReason ?? (isDeviceStopped(device) ? T.dailyStopped : undefined)} onClick={open({ kind: "daily", device })}>{T.editDaily}</Button>
                      </Td>
                    )}
                  </Tr>
                ))}
            </tbody>
          </Table>
        )}
        {data && (
          <Pager label={T.title} total={data.page.total} page={page} pageSize={pageSize} sizes={PAGE_SIZES} loading={loading}
            onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
        )}
      </Panel>

      {canWrite && active === "grant" && <C7GrantDrawer key={grant?.commandKey} {...shared} slots={slots}
        initialDraft={grant?.args.body} onDone={() => { close(); void refresh(); }} />}
      {canWrite && active === "backfill" && <C7BackfillConfirm key={backfill?.commandKey} {...shared} running={slots.used}
        writeBlocked={backfillReason} initialDraft={backfill?.args.body} onRefresh={refreshRejectedBackfill}
        onDone={(result) => { close(); setDialog({ kind: "result", result }); void refresh(); }} />}
      {canWrite && active === "daily" && selected && <C7DailyEarningConfirm key={daily?.commandKey} {...shared} device={selected}
        writeBlocked={dailyReason ?? (isDeviceStopped(selected) ? T.dailyStopped : undefined)} initialDraft={daily?.args.body} onDone={() => { close(); reloadDevices(); }} />}
      {result && <C7BackfillResult result={result} onClose={close} />}
    </>
  );
}
