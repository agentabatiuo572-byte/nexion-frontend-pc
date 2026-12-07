"use client";

/**
 * 机器人详情 ·「订单」页签（画板 09 ①②）：一张订单表，只有 App 里用余额买的已付订单（接口给 refundable）有「退款」，
 * 后台发设备和等级奖励的订单金额下面写「不扣余额」，没有退款按钮（PRD 第 6.3 节，画板 09 ①）。
 * 读取：打开时读一页，翻页、页头「刷新」（详情重读，detail 换新）后重读。网址、迟到响应保护归 impl-c7read。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, CircleDot, Undo2 } from "lucide-react";
import { BlockState, Button, Cell, Change, ListTime, Pager, Panel, StatusTag, Table, TableLoading, Td, Th, Tr } from "@/app/components/rd";
import { businessZone } from "@/lib/admin/business-time";
import { fetchRobotOrders, isRobotOrderRefundable, robotReceiptScope, type RobotOrder, type RobotPage } from "@/lib/admin/robots-api";
import { UsersRequestError } from "@/lib/admin/user360-client";
import { amountDisplay } from "@/lib/format";
import { toast } from "@/lib/store/ui";
import { c7CommandError, markC7ReopenMissing, useC7CommandDialog, type C7Reopen } from "../c7-command";
import { C7Confirm, C7RobotName, type C7ConfirmError } from "../c7-confirm";
import { useC7Detail } from "../c7-detail-context";
import { c7AddDecimal, c7Money } from "./withdrawals/decide";
import "./orders.css";

/** 画板 09 的文字（copy.md 原样）；带「（加）」注释的是 copy 里没有、这次补的，报告里列出。 */
export const C7_ORDERS_TEXT = {
  title: "订单",
  emptyTitle: "还没有订单", // （加）
  emptyDetail: "机器人在 App 下单或后台发设备后，会显示在这里。", // （加）
  failTitle: "订单加载失败", // （加）照 02a ③「机器人列表加载失败」
  failDetail: "服务暂时不可用，请稍后重试。",
  notDeducted: "不扣余额",
  refund: "退款",
  refundTitle: "给这笔订单退款",
  refundImpact: (quantity: number) => `退回订单金额到余额，对应的 ${quantity} 台设备停用，不还库存。`,
  reversedLabel: "自动冲回",
  reversed: "好友购买奖励、团队购买奖励、活动状态",
  unchangedLabel: "不变",
  unchanged: "团队等级、团队平衡奖励、团队激励池",
  refundConfirm: "确认退款",
  rejectedTitle: "没有退款",
  rejectedText: "这笔订单现在不能退款，可能已经退过了。",
  refreshOrders: "刷新订单",
  done: "已给这笔订单退款", // （加）成功提示，impl-c7cmd 用
} as const;
const T = C7_ORDERS_TEXT;

const SOURCE: Record<RobotOrder["source"], string> = { PURCHASE: "App 购买", GRANT: "后台发设备", RANK_REWARD: "等级奖励" };
/** 订单状态（接口是文本，见报告）：已付款绿，已发放中性，已退款已结束灰（VS-20、VS-24）；不认识的不把代码给运营看，写「—」。 */
const STATUS: Record<string, { label: string; tone: "ok" | "neutral" | "done"; icon: typeof CircleCheck }> = {
  PAID: { label: "已付款", tone: "ok", icon: CircleCheck },
  GRANTED: { label: "已发放", tone: "neutral", icon: CircleDot },
  REFUNDED: { label: "已退款", tone: "done", icon: Undo2 },
};

export function C7OrdersTab() {
  const { detail, canWrite, writeBlocked, reload, recovery, clearRecovery } = useC7Detail();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [list, setList] = useState<RobotPage<RobotOrder> | { error: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<RobotOrder | null>(null);
  const [checkedRecovery, setCheckedRecovery] = useState<C7Reopen>();
  const original = recovery?.original.kind === "ORDER_REFUND" ? recovery.original : undefined;
  const orderRecovery = original ? recovery : undefined;
  const close = () => { setSelected(null); if (original) clearRecovery(); };
  const command = useC7CommandDialog(close);
  const cancel = () => { command.clear(); close(); };
  const trigger = useRef<HTMLElement | null>(null);
  const reqSeq = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const prevQueryKey = useRef("");
  const lastLoadRef = useRef<{ load: (recover?: C7Reopen) => Promise<void>; recovery?: C7Reopen } | null>(null);
  const skipLoadRef = useRef<{ detail: typeof detail; page: number; pageSize: number; recovery?: C7Reopen } | null>(null);
  const clearRecoveryRef = useRef(clearRecovery);
  clearRecoveryRef.current = clearRecovery;

  const load = useCallback(async (recover?: C7Reopen) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    inFlightRef.current = true;
    const seq = ++reqSeq.current;
    const queryKey = JSON.stringify([detail.userId, page, pageSize]);
    if (prevQueryKey.current && prevQueryKey.current !== queryKey) {
      setList(null);
    }
    prevQueryKey.current = queryKey;
    setLoading(true);
    try {
      let next = await fetchRobotOrders(detail.userId, { pageNum: page, pageSize }, controller.signal);
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      const maxPage = Math.max(1, Math.ceil(next.total / pageSize));
      let targetPage = Math.min(page, maxPage);
      if (page > maxPage) {
        next = await fetchRobotOrders(detail.userId, { pageNum: targetPage, pageSize }, controller.signal);
        if (controller.signal.aborted || seq !== reqSeq.current) return;
      }
      const target = recover?.original.kind === "ORDER_REFUND" ? recover.original : undefined;
      if (target) {
        const matches = (order: RobotOrder) => order.orderNo === target.args.orderNo;
        let found = next.records.some(matches);
        if (!found) {
          for (let candidate = 1; candidate <= maxPage; candidate++) {
            if (candidate === targetPage) continue;
            const other = await fetchRobotOrders(detail.userId, { pageNum: candidate, pageSize }, controller.signal);
            if (controller.signal.aborted || seq !== reqSeq.current) return;
            if (!other.records.some(matches)) continue;
            next = other;
            targetPage = candidate;
            found = true;
            break;
          }
        }
        if (!found) {
          markC7ReopenMissing(target, T.rejectedText);
          clearRecoveryRef.current();
        } else {
          setCheckedRecovery(recover);
        }
      }
      setList(next);
      inFlightRef.current = false;
      if (targetPage !== page) {
        prevQueryKey.current = JSON.stringify([detail.userId, targetPage, pageSize]);
        skipLoadRef.current = { detail, page: targetPage, pageSize, recovery: recover };
        setPage(targetPage);
      }
    } catch (error) {
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      const detailText = error instanceof UsersRequestError && error.code === "C7_RESPONSE_INVALID" ? error.message : T.failDetail;
      setList({ error: detailText });
    } finally {
      if (!controller.signal.aborted && seq === reqSeq.current) {
        inFlightRef.current = false;
        setLoading(false);
      }
    }
  }, [detail, page, pageSize]);
  useEffect(() => {
    const skip = skipLoadRef.current;
    if (skip && skip.detail === detail && skip.page === page && skip.pageSize === pageSize && skip.recovery === orderRecovery) {
      skipLoadRef.current = null;
      lastLoadRef.current = { load, recovery: orderRecovery };
      return;
    }
    skipLoadRef.current = null;
    if (!orderRecovery && lastLoadRef.current?.load === load) return;
    lastLoadRef.current = { load, recovery: orderRecovery };
    void load(orderRecovery);
    return () => {
      if (inFlightRef.current) lastLoadRef.current = null;
      controllerRef.current?.abort();
    };
  }, [detail, load, orderRecovery, page, pageSize]);

  /** 后台拒绝（ROBOT_ORDER_NOT_REFUNDABLE，画板 09 ②）：框不关，确认停用，下一步是刷新订单（OP-81、OP-126）。 */
  const rejected = (): C7ConfirmError => ({
    title: T.rejectedTitle,
    text: T.rejectedText,
    final: true,
    action: <Button size="sm" onClick={() => { cancel(); void load(); }}>{T.refreshOrders}</Button>,
  });

  const listError = list && "error" in list ? list.error : null;
  const listPage = list && !("error" in list) ? list : null;
  const rows = listPage ? listPage.records : [];
  const current = rows.find((order) => order.orderNo === (original?.args.orderNo ?? selected?.orderNo));
  const locating = !!orderRecovery && checkedRecovery !== orderRecovery;
  const confirm = original ? (locating ? undefined : current ?? original.draft as RobotOrder | undefined) : selected;
  const currentRefundable = !!current && isRobotOrderRefundable(current);
  const blocked = writeBlocked ?? (loading ? "正在加载…" : listError ? T.failTitle : undefined);
  const submit = (note: string) => {
    if (!current || !isRobotOrderRefundable(current)) return;
    const { userId, userNo, nickname } = detail;
    const { orderNo } = current;
    void command.submit<"ORDER_REFUND">({
      kind: "ORDER_REFUND", scope: robotReceiptScope("ORDER_REFUND", orderNo),
      args: { userId, orderNo, body: { operationNote: note } },
      targets: [{ userId, userNo, nickname }],
      origin: { page: "detail", tab: "orders" }, object: `${T.refund} · ${orderNo}`, draft: current,
    }, {
      title: T.refundTitle, writeBlocked: blocked,
      onSuccess: () => {
        close();
        toast.success(T.done);
        void reload().then((refreshed) => { if (!refreshed) void load(); });
      },
      onRejected: (code, message) => code === "ROBOT_ORDER_NOT_REFUNDABLE" ? rejected()
        : c7CommandError(code, T.refundTitle, message),
    });
  };

  const columns = canWrite ? 8 : 7;
  return (
    <Panel title={T.title} sub={businessZone().label} flush
      actions={canWrite && writeBlocked && <span className="c7-orders-locked">{writeBlocked}</span>}>
      {listError ? (
        <BlockState state="error" title={T.failTitle} detail={listError} onRetry={() => void load(orderRecovery)} retrying={loading} />
      ) : listPage && listPage.total === 0 && !loading ? (
        <BlockState state="empty" title={T.emptyTitle} detail={T.emptyDetail} />
      ) : (
        <>
          <Table label={T.title}>
            <thead><tr>
              <Th>订单号</Th>
              <Th>来源</Th>
              <Th>商品</Th>
              <Th>状态</Th>
              <Th align="right">数量</Th>
              <Th align="right">订单金额</Th>
              <Th>下单时间</Th>
              {canWrite && <Th align="right">操作</Th>}
            </tr></thead>
            <tbody>
              {listPage === null ? <TableLoading columns={columns} /> : rows.map((order) => {
                const status = STATUS[order.status];
                return (
                  <Tr key={order.orderNo}>
                    <Td><Cell mono main={order.orderNo} /></Td>
                    <Td>{SOURCE[order.source]}</Td>
                    <Td><Cell main={order.productName} title={order.productName} /></Td>
                    <Td>{status ? <StatusTag tone={status.tone} icon={status.icon}>{status.label}</StatusTag> : "—"}</Td>
                    <Td align="right"><span className="c7-orders-num">{order.quantity}</span></Td>
                    <Td align="right"><Cell num main={c7Money(order.amountUsdt, "USDT")} sub={order.source === "PURCHASE" ? undefined : T.notDeducted} /></Td>
                    <Td><ListTime value={order.purchasedAt} /></Td>
                    {canWrite && (
                      <Td align="right">
                        {isRobotOrderRefundable(order) && (
                          <Button size="sm" variant="secondary" disabledReason={blocked}
                            onClick={(event) => { trigger.current = event.currentTarget; setSelected(order); }}>{T.refund}</Button>
                        )}
                      </Td>
                    )}
                  </Tr>
                );
              })}
            </tbody>
          </Table>
          {listPage !== null && (
            <Pager label={T.title} total={listPage.total} page={page} pageSize={pageSize} sizes={[10, 20, 50]} loading={loading}
              onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
          )}
        </>
      )}
      {canWrite && confirm && (
        <C7Confirm key={original?.commandKey} irreversible title={T.refundTitle} impact={T.refundImpact(confirm.quantity)}
          lead={{ label: "退款金额", value: amountDisplay(confirm.amountUsdt), unit: "USDT" }}
          facts={[
            { label: "机器人", value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> },
            { label: "订单", value: <><span data-mono="">{confirm.orderNo}</span> · {confirm.productName} × {confirm.quantity}</> },
            { label: "USDT 余额", value: <Change from={amountDisplay(detail.usdt)} to={`${amountDisplay(c7AddDecimal(detail.usdt, confirm.amountUsdt))} USDT`} /> },
            { label: T.reversedLabel, value: T.reversed },
            { label: T.unchangedLabel, value: T.unchanged },
          ]}
          confirmLabel={T.refundConfirm} error={command.error} phase={command.phase}
          initialNote={original?.args.body.operationNote} blockedReason={blocked ?? (!currentRefundable ? T.rejectedText : undefined)}
          returnFocus={() => trigger.current}
          onCancel={cancel} onConfirm={submit} />
      )}
    </Panel>
  );
}
