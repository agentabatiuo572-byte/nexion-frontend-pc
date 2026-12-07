"use client";

/**
 * 机器人待处理 ·「提现」页签：画板 12 ①～⑤、⑧（审核中的提现列表、右侧处理抽屉、标已到账和退回的确认框）。
 * 外框传 reloadKey（页头「刷新」后加 1，按它重读）、canWrite（没有修改权限时决定区整个不显示，OP-124）、onDecided（处理完让外框重读两个页签的数量）。
 * 读取：打开时读一页，翻页、刷新重读；抽屉打开时读这个机器人的详情拿余额（退回的前后值要用）。网址、迟到响应保护归 impl-c7read。
 * 写入：做到 C7Confirm 打开为止，onConfirm 是 TODO(impl-c7cmd)；成功后调 afterDecided（重读列表、外框数量，抽屉跳到下一条）。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Copy, Wallet } from "lucide-react";
import { BlockState, Button, Cell, Decision, Drawer, Fact, Facts, Fold, IconButton, JudgmentPoints, ListTime, Notice, Pager, Panel, Table, TableLoading, Td, Th, Tr } from "@/app/components/rd";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { fetchPendingRobotWithdrawals, fetchRobotDetail, type RobotDetail, type RobotPage, type RobotPendingWithdrawal } from "@/lib/admin/robots-api";
import { amountDisplay } from "@/lib/format";
import { toast } from "@/lib/store/ui";
import type { C7ConfirmError, C7ConfirmPhase } from "../c7-confirm";
import { C7_DECIDE_TEXT, C7WithdrawalDecideConfirm, c7FeeParts as feeParts, c7Money as money, c7WithdrawalMethod as method, c7Zero as zero, type C7WithdrawalDecide as Decide } from "../detail-tabs/withdrawals/decide";
import "./withdrawals.css";

export interface C7PendingTabProps {
  reloadKey: number;
  canWrite: boolean;
  onDecided: () => void;
}

type Row = RobotPendingWithdrawal;

/** 画板 12 和 10 ② 的文字（copy.md 原样）；带「（加）」注释的是 copy 里没有、这次补的，报告里列出。 */
const TEXT = {
  title: "审核中的提现",
  order: "先提交的在前",
  emptyTitle: "没有审核中的提现",
  emptyDetail: "机器人在 App 提交提现后，会显示在这里。",
  failTitle: "审核中的提现加载失败", // （加）照 02a ③「机器人列表加载失败」
  failDetail: "服务暂时不可用，请稍后重试。",
  handle: "处理",
  view: "查看", // （加）只读角色的行入口（ST-06）
  status: "审核中，App 里也显示审核中",
  decideNote: "两种处理都不能撤销，点了会再确认一次。",
  balanceFailed: "加载失败",
  balanceFailedReason: "退回要用余额算前后值，先重试",
  detailFailed: "机器人详情加载失败。",
  returnBlocked: "余额加载失败，重试成功后才能退回",
  returnLoading: "余额还在加载", // （加）余额读回前「退回」不可点的原因
  ...C7_DECIDE_TEXT,
} as const;

/** 地址按 TX-29 写前 6 位…后 4 位，全文给悬停和复制。 */
const shortAddress = (address: string) => address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
const cardNo = (value: string) => value.replace(/\s+/g, "").replace(/(\d{4})(?=\d)/g, "$1 ");
const feeText = (row: Row) => feeParts(row).map((fee) => `${amountDisplay(fee.value)} ${fee.unit}`).join(" + ") || "0";
/** 退回回到余额的：提现金额（USDT）和抵扣手续费用掉的 UVT（PRD 第 4 节提现、第 6.3 节）。 */
const refundText = (row: Row) => zero(row.feeUvt)
  ? `${amountDisplay(row.amountUsdt)} USDT`
  : `${amountDisplay(row.amountUsdt)} USDT 和 ${amountDisplay(row.feeUvt)} UVT`;
const stamp = (value: string) => `${formatBusinessTimeCompact(value)}（${businessZone().label}）`;

function CopyValue({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <span className="c7p-withdrawals-copy">
      {children}
      <IconButton aria-label={`复制${label}`} onClick={() => void navigator.clipboard?.writeText(value).then(() => toast.success(`已复制${label}`), () => toast.error(`复制失败，请手动选择${label}`))}>
        <Copy size={14} aria-hidden />
      </IconButton>
    </span>
  );
}

export function C7PendingWithdrawalsTab({ reloadKey, canWrite, onDecided }: C7PendingTabProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [list, setList] = useState<RobotPage<Row> | "error" | null>(null);
  const [loading, setLoading] = useState(true);
  const [openNo, setOpenNo] = useState<string | null>(null);
  /** 处理完或翻页后要打开的位置：换来的新列表（不是 after 那份）到了以后打开这一位上的那一条，没有了就关抽屉。 */
  const [advanceTo, setAdvanceTo] = useState<{ index: number; after: typeof list } | null>(null);
  const reqSeq = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const prevQueryKey = useRef("");

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const seq = ++reqSeq.current;
    const queryKey = JSON.stringify([page, pageSize]);
    if (prevQueryKey.current && prevQueryKey.current !== queryKey) {
      setList(null);
    }
    prevQueryKey.current = queryKey;
    setLoading(true);
    try {
      const next = await fetchPendingRobotWithdrawals({ pageNum: page, pageSize }, controller.signal);
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      setList(next);
      const maxPage = Math.max(1, Math.ceil(next.total / pageSize));
      if (page > maxPage) setPage(maxPage);
    } catch {
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      setList("error");
    } finally {
      if (!controller.signal.aborted && seq === reqSeq.current) setLoading(false);
    }
  }, [page, pageSize]);
  useEffect(() => {
    void load();
    return () => { controllerRef.current?.abort(); };
  }, [load, reloadKey]);

  const rows = list && list !== "error" ? list.records : [];
  useEffect(() => {
    if (advanceTo === null || loading || list === null || list === advanceTo.after) return;
    setOpenNo(rows[advanceTo.index]?.withdrawalNo ?? null);
    setAdvanceTo(null);
  }, [advanceTo, loading, list, rows]);

  const index = rows.findIndex((row) => row.withdrawalNo === openNo);
  const current = index >= 0 ? rows[index] : undefined;
  const total = list && list !== "error" ? list.total : rows.length;
  /** 处理成功后（impl-c7cmd 调）：外框重读数量，列表重读，抽屉停在同一位，也就是原来的下一条。 */
  const afterDecided = () => { onDecided(); setAdvanceTo({ index, after: list }); void load(); };

  return (
    <Panel title={TEXT.title} sub={`${TEXT.order} · ${businessZone().label}`} flush>
      {list === "error" ? (
        <BlockState state="error" title={TEXT.failTitle} detail={TEXT.failDetail} onRetry={() => void load()} retrying={loading} />
      ) : list && list.total === 0 && !loading ? (
        <BlockState state="empty" title={TEXT.emptyTitle} detail={TEXT.emptyDetail} />
      ) : (
        <>
          <Table label={TEXT.title}>
            <thead><tr>
              <Th sticky="start">机器人</Th>
              <Th>方式</Th>
              <Th align="right">金额</Th>
              <Th align="right">手续费</Th>
              <Th>提交时间</Th>
              <Th sticky="end">操作</Th>
            </tr></thead>
            <tbody>
              {list === null ? <TableLoading columns={6} /> : rows.map((row) => {
                const [fee, fee2] = feeParts(row);
                return (
                  <Tr key={row.withdrawalNo} selected={row.withdrawalNo === openNo} onOpen={() => setOpenNo(row.withdrawalNo)}>
                    <Td sticky="start"><Cell main={row.nickname} sub={<span data-mono="">{row.userNo}</span>} title={row.nickname} /></Td>
                    <Td><Cell main={method(row)} sub={<span data-mono="">{row.withdrawalNo}</span>} /></Td>
                    <Td align="right"><Cell num main={money(row.amountUsdt, "USDT")} /></Td>
                    <Td align="right"><Cell num main={fee ? money(fee.value, fee.unit) : money("0")} sub={fee2 && money(fee2.value, fee2.unit)} /></Td>
                    <Td><ListTime value={row.submittedAt} /></Td>
                    <Td sticky="end"><Button size="sm" onClick={() => setOpenNo(row.withdrawalNo)}>{canWrite ? TEXT.handle : TEXT.view}</Button></Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
          {list !== null && (
            <Pager label={TEXT.title} total={list.total} page={page} pageSize={pageSize} sizes={[10, 20, 50]} loading={loading}
              onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
          )}
        </>
      )}
      {current && (
        <WithdrawalDrawer key={current.withdrawalNo} row={current} position={(page - 1) * pageSize + index + 1} total={total}
          canWrite={canWrite} reloadKey={reloadKey}
          nav={{
            hasPrev: index > 0 || page > 1,
            hasNext: index < rows.length - 1 || page * pageSize < total,
            onPrev: () => { if (index > 0) setOpenNo(rows[index - 1].withdrawalNo); else { setAdvanceTo({ index: pageSize - 1, after: list }); setPage(page - 1); } },
            onNext: () => { if (index < rows.length - 1) setOpenNo(rows[index + 1].withdrawalNo); else { setAdvanceTo({ index: 0, after: list }); setPage(page + 1); } },
          }}
          onClose={() => setOpenNo(null)}
          onRefreshList={() => { onDecided(); void load(); }}
          afterDecided={afterDecided} />
      )}
    </Panel>
  );
}

function WithdrawalDrawer({ row, position, total, canWrite, reloadKey, nav, onClose, onRefreshList, afterDecided }: {
  row: Row;
  position: number;
  total: number;
  canWrite: boolean;
  reloadKey: number;
  nav: { hasPrev: boolean; hasNext: boolean; onPrev: () => void; onNext: () => void };
  onClose: () => void;
  onRefreshList: () => void;
  afterDecided: (decision: Decide) => void;
}) {
  const [detail, setDetail] = useState<RobotDetail | "error" | null>(null);
  const [confirm, setConfirm] = useState<{ action: Decide; error?: C7ConfirmError; phase?: C7ConfirmPhase } | null>(null);
  const detailSeq = useRef(0);
  const detailController = useRef<AbortController | null>(null);
  const loadDetail = useCallback(async () => {
    detailController.current?.abort();
    const controller = new AbortController();
    detailController.current = controller;
    const seq = ++detailSeq.current;
    setDetail(null);
    try {
      const next = await fetchRobotDetail(row.userId, controller.signal);
      if (controller.signal.aborted || seq !== detailSeq.current) return;
      setDetail(next);
    } catch {
      if (controller.signal.aborted || seq !== detailSeq.current) return;
      setDetail("error");
    }
  }, [row.userId]);
  useEffect(() => {
    void loadDetail();
    return () => { detailController.current?.abort(); };
  }, [loadDetail, reloadKey]);

  const bank = row.rail === "BANK";
  const balance = detail && detail !== "error" ? detail : null;

  const submit = (note: string) => {
    void note;
    // TODO(impl-c7cmd)：confirm.action 是 "return" 调 returnRobotWithdrawal(row.withdrawalNo, key, { operationNote })，"arrive" 调 markRobotWithdrawalArrived。
    // 成功：toast.success(action === "return" ? TEXT.doneReturn : TEXT.doneArrive)，setConfirm(null)，afterDecided(action)。
    // ROBOT_PENDING_ALREADY_DECIDED：setConfirm({ action, error: decidedError(action) })。提交中、结果未知走 C7Confirm 的 phase。
  };
  const decidedError = (action: Decide): C7ConfirmError => ({
    tone: "warn",
    final: true,
    title: action === "return" ? TEXT.decidedReturn : TEXT.decidedArrive,
    text: TEXT.decided,
    action: <Button size="sm" onClick={() => { setConfirm(null); onRefreshList(); }}>{TEXT.refreshList}</Button>,
  });
  void decidedError;
  void afterDecided;

  return (
    <>
      <Drawer open onClose={onClose} icon={Wallet} tone="role-2" title={bank ? "银行卡提现" : "USDT 提现"}
        sub={<>{row.nickname} <span data-mono="">{row.userNo}</span> · 第 {position} / {total} 条</>}
        nav={nav}
        footer={canWrite && (
          <Decision note={TEXT.decideNote}
            danger={detail === "error"
              ? <span className="c7p-withdrawals-blocked"><Button variant="danger-outline" aria-disabled>{TEXT.returnLabel}</Button><span className="c7p-withdrawals-blocked-text">{TEXT.returnBlocked}</span></span>
              : <Button variant="danger-outline" disabledReason={balance ? undefined : TEXT.returnLoading} onClick={() => setConfirm({ action: "return" })}>{TEXT.returnLabel}</Button>}
            others={<Button variant="secondary" onClick={() => setConfirm({ action: "arrive" })}>{TEXT.arriveLabel}</Button>} />
        )}>
        <JudgmentPoints rows={[
          { label: "金额", value: `${amountDisplay(row.amountUsdt)} USDT · 手续费 ${feeText(row)}` },
          { label: "状态", value: TEXT.status },
          { label: "机器人", value: `${row.nickname} · ${row.userNo}` },
          detail === "error"
            ? { label: "现在的余额", value: TEXT.balanceFailed, state: "warn" as const, reason: TEXT.balanceFailedReason }
            : { label: "现在的余额", value: balance ? `${amountDisplay(balance.usdt)} USDT · ${amountDisplay(balance.uvt)} UVT` : "正在加载…" },
          ...(canWrite ? [{ label: "两种处理", value: `标已到账：钱不回余额；退回：${refundText(row)} 回余额` }] : []),
        ]} />
        {detail === "error" && (
          <Notice tone="warn" action={<Button size="sm" onClick={() => void loadDetail()}>重试</Button>}>{TEXT.detailFailed}</Notice>
        )}
        <Fold title="提现详情" summary={<>{bank ? "越南银行卡" : method(row)} · <span data-mono="">{row.withdrawalNo}</span></>} defaultOpen>
          <Facts>
            <Fact k="方式">{bank ? "越南银行卡" : method(row)}</Fact>
            {bank ? (
              <>
                <Fact k="户名">{row.accountName ?? "—"}</Fact>
                <Fact k="卡号">{row.accountNo ? <CopyValue label="卡号" value={row.accountNo}><span data-mono="">{cardNo(row.accountNo)}</span></CopyValue> : "—"}</Fact>
              </>
            ) : (
              <Fact k="地址">{row.address ? <CopyValue label="地址" value={row.address}><span data-mono="" title={row.address}>{shortAddress(row.address)}</span></CopyValue> : "—"}</Fact>
            )}
            <Fact k="提现单"><span data-mono="">{row.withdrawalNo}</span></Fact>
            <Fact k="提交时间">{stamp(row.submittedAt)}</Fact>
          </Facts>
        </Fold>
      </Drawer>
      {confirm && (
        <C7WithdrawalDecideConfirm action={confirm.action} row={row} robot={row} balance={balance}
          error={confirm.error} phase={confirm.phase} onCancel={() => setConfirm(null)} onConfirm={submit} />
      )}
    </>
  );
}
