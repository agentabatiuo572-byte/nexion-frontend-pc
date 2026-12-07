"use client";

/**
 * 机器人详情 ·「提现」页签（画板 10 ①②、16 ①～⑤）：上面是提现记录（审核中的行有「退回」「标已到账」），
 * 下面左右两块是预绑提现地址和越南银行卡（withdrawals/payout.tsx）。
 * 三块各自读、各自失败、各自重试（ST-40）；页头「刷新」（详情重读，detail 换新）后三块一起重读。网址、迟到响应保护归 impl-c7read。
 * 写入：做到 C7Confirm 打开为止，onConfirm 是 TODO(impl-c7cmd)。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, Clock3, Undo2 } from "lucide-react";
import { BlockState, Button, Cell, ListTime, Pager, Panel, StatusTag, Table, TableLoading, Td, Th, Tr } from "@/app/components/rd";
import { businessZone } from "@/lib/admin/business-time";
import { fetchRobotOptions, fetchRobotPayoutAccounts, fetchRobotWithdrawals, type RobotOptions, type RobotPage, type RobotPayoutAccounts, type Withdrawal } from "@/lib/admin/robots-api";
import type { C7ConfirmError, C7ConfirmPhase } from "../c7-confirm";
import { useC7Detail } from "../c7-detail-context";
import { C7_DECIDE_TEXT, C7WithdrawalDecideConfirm, c7FeeParts, c7Money, c7WithdrawalMethod, type C7WithdrawalDecide } from "./withdrawals/decide";
import { C7PayoutPanels } from "./withdrawals/payout";
import "./withdrawals.css";

/** 画板 10 的文字（copy.md 原样）；带「（加）」注释的是 copy 里没有、这次补的，报告里列出。 */
const T = {
  title: "提现记录",
  explain: "机器人的提现不会真实打款，也不进「提现审核」；审核中的在这里标已到账或退回，App 跟着变。",
  emptyTitle: "还没有提现", // （加）
  emptyDetail: "机器人在 App 提交提现后，会显示在这里。", // （加）照待处理页的空态
  failTitle: "提现记录加载失败", // （加）
  failDetail: "服务暂时不可用，请稍后重试。",
} as const;

const STATUS: Record<Withdrawal["status"], { label: string; tone: "warn" | "ok" | "done"; icon: typeof CircleCheck }> = {
  REVIEWING: { label: "审核中", tone: "warn", icon: Clock3 },
  ARRIVED: { label: "已到账", tone: "ok", icon: CircleCheck },
  RETURNED: { label: "已退回", tone: "done", icon: Undo2 },
};

export function C7WithdrawalsTab() {
  const { detail, canWrite, writeBlocked } = useC7Detail();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [list, setList] = useState<RobotPage<Withdrawal> | "error" | null>(null);
  const [loading, setLoading] = useState(true);
  const [options, setOptions] = useState<RobotOptions | "error" | null>(null);
  const [accounts, setAccounts] = useState<RobotPayoutAccounts | "error" | null>(null);
  const [payoutLoading, setPayoutLoading] = useState(true);
  const [confirm, setConfirm] = useState<{ action: C7WithdrawalDecide; row: Withdrawal; error?: C7ConfirmError; phase?: C7ConfirmPhase } | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const listSeq = useRef(0);
  const listController = useRef<AbortController | null>(null);
  const prevQueryKey = useRef("");
  const payoutSeq = useRef(0);
  const payoutController = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    listController.current?.abort();
    const controller = new AbortController();
    listController.current = controller;
    const seq = ++listSeq.current;
    const queryKey = JSON.stringify([detail.userId, page, pageSize]);
    if (prevQueryKey.current && prevQueryKey.current !== queryKey) {
      setList(null);
    }
    prevQueryKey.current = queryKey;
    setLoading(true);
    try {
      const next = await fetchRobotWithdrawals(detail.userId, { pageNum: page, pageSize }, controller.signal);
      if (controller.signal.aborted || seq !== listSeq.current) return;
      setList(next);
      const maxPage = Math.max(1, Math.ceil(next.total / pageSize));
      if (page > maxPage) setPage(maxPage);
    } catch {
      if (controller.signal.aborted || seq !== listSeq.current) return;
      setList("error");
    } finally {
      if (!controller.signal.aborted && seq === listSeq.current) setLoading(false);
    }
  }, [detail, page, pageSize]);
  useEffect(() => {
    void load();
    return () => { listController.current?.abort(); };
  }, [load]);

  const loadPayout = useCallback(async () => {
    payoutController.current?.abort();
    const controller = new AbortController();
    payoutController.current = controller;
    const seq = ++payoutSeq.current;
    setPayoutLoading(true);
    await Promise.all([
      fetchRobotOptions(controller.signal).then(
        (next) => { if (!controller.signal.aborted && seq === payoutSeq.current) setOptions(next); },
        () => { if (!controller.signal.aborted && seq === payoutSeq.current) setOptions("error"); },
      ),
      fetchRobotPayoutAccounts(detail.userId, controller.signal).then(
        (next) => { if (!controller.signal.aborted && seq === payoutSeq.current) setAccounts(next); },
        () => { if (!controller.signal.aborted && seq === payoutSeq.current) setAccounts("error"); },
      ),
    ]);
    if (!controller.signal.aborted && seq === payoutSeq.current) setPayoutLoading(false);
  }, [detail]);
  useEffect(() => {
    void loadPayout();
    return () => { payoutController.current?.abort(); };
  }, [loadPayout]);

  /** 「刚被别人处理过」（ROBOT_PENDING_ALREADY_DECIDED）：框不关，确认停用，下一步是刷新列表（VS-107 橙黄）。 */
  const decidedError = (action: C7WithdrawalDecide): C7ConfirmError => ({
    tone: "warn",
    final: true,
    title: action === "return" ? C7_DECIDE_TEXT.decidedReturn : C7_DECIDE_TEXT.decidedArrive,
    text: C7_DECIDE_TEXT.decided,
    action: <Button size="sm" onClick={() => { setConfirm(null); void load(); }}>{C7_DECIDE_TEXT.refreshList}</Button>,
  });
  void decidedError;

  const submit = (note: string) => {
    void note;
    // TODO(impl-c7cmd)：confirm.action 是 "return" 调 returnRobotWithdrawal(row.withdrawalNo, key, { operationNote })，"arrive" 调 markRobotWithdrawalArrived。
    // 成功：toast.success(action === "return" ? C7_DECIDE_TEXT.doneReturn : C7_DECIDE_TEXT.doneArrive)，setConfirm(null)，
    //   reload()（余额、页签上的数变）；结案后地址和银行卡的「在用」会变，三块都要重读（detail 换新会带着重读）。
    // ROBOT_PENDING_ALREADY_DECIDED：setConfirm({ ...confirm, error: decidedError(action) })。提交中、结果未知走 C7Confirm 的 phase。
  };

  const rows = list && list !== "error" ? list.records : [];
  const columns = canWrite ? 8 : 7;
  const open = (action: C7WithdrawalDecide, row: Withdrawal) => (event: { currentTarget: HTMLElement }) => { trigger.current = event.currentTarget; setConfirm({ action, row }); };

  return (
    <div className="c7-withdrawals">
      <Panel title={T.title} explain={T.explain} sub={businessZone().label} flush
        actions={canWrite && writeBlocked && <span className="c7-withdrawals-locked">{writeBlocked}</span>}>
        {list === "error" ? (
          <BlockState state="error" title={T.failTitle} detail={T.failDetail} onRetry={() => void load()} retrying={loading} />
        ) : list && list.total === 0 && !loading ? (
          <BlockState state="empty" title={T.emptyTitle} detail={T.emptyDetail} />
        ) : (
          <>
            <Table label={T.title}>
              <thead><tr>
                <Th>提现单号</Th>
                <Th>方式</Th>
                <Th>状态</Th>
                <Th align="right">金额</Th>
                <Th align="right">手续费</Th>
                <Th>提交时间</Th>
                <Th>完成时间</Th>
                {canWrite && <Th align="right">操作</Th>}
              </tr></thead>
              <tbody>
                {list === null ? <TableLoading columns={columns} /> : rows.map((row) => {
                  const status = STATUS[row.status];
                  const [fee, fee2] = c7FeeParts(row);
                  return (
                    <Tr key={row.withdrawalNo}>
                      <Td><Cell mono main={row.withdrawalNo} /></Td>
                      <Td><Cell main={c7WithdrawalMethod(row)} /></Td>
                      <Td><StatusTag tone={status.tone} icon={status.icon}>{status.label}</StatusTag></Td>
                      <Td align="right"><Cell num main={c7Money(row.amountUsdt, "USDT")} /></Td>
                      <Td align="right"><Cell num main={fee ? c7Money(fee.value, fee.unit) : c7Money("0")} sub={fee2 && c7Money(fee2.value, fee2.unit)} /></Td>
                      <Td><ListTime value={row.submittedAt} /></Td>
                      <Td>{row.finishedAt ? <ListTime value={row.finishedAt} /> : <span className="rd-list-time">—</span>}</Td>
                      {canWrite && (
                        <Td align="right">
                          {row.status === "REVIEWING" && (
                            <span className="c7-withdrawals-ops">
                              <Button size="sm" variant="secondary" disabledReason={writeBlocked} onClick={open("return", row)}>{C7_DECIDE_TEXT.returnLabel}</Button>
                              <Button size="sm" variant="secondary" disabledReason={writeBlocked} onClick={open("arrive", row)}>{C7_DECIDE_TEXT.arriveLabel}</Button>
                            </span>
                          )}
                        </Td>
                      )}
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
            {list !== null && (
              <Pager label={T.title} total={list.total} page={page} pageSize={pageSize} sizes={[10, 20, 50]} loading={loading}
                onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
            )}
          </>
        )}
      </Panel>

      <C7PayoutPanels detail={detail} canWrite={canWrite} writeBlocked={writeBlocked} options={options} accounts={accounts}
        loading={payoutLoading} onRetry={() => void loadPayout()} onReload={() => void loadPayout()} />

      {confirm && (
        <C7WithdrawalDecideConfirm action={confirm.action} row={confirm.row} robot={detail} balance={detail}
          error={confirm.error} phase={confirm.phase} returnFocus={() => trigger.current}
          onCancel={() => setConfirm(null)} onConfirm={submit} />
      )}
    </div>
  );
}
