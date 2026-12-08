"use client";

/**
 * 机器人待处理 ·「提现」页签：画板 12 ①～⑤、⑧（审核中的提现列表、右侧处理抽屉、标已到账和退回的确认框）。
 * 外框传 reloadKey（页头「刷新」后加 1，按它重读）、canWrite（没有修改权限时决定区整个不显示，OP-124）、onDecided（处理完让外框重读两个页签的数量）。
 * 读取：打开时读一页，翻页、刷新重读；抽屉打开时读这个机器人的详情拿余额（退回的前后值要用）。网址、迟到响应保护归 impl-c7read。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Copy, Wallet } from "lucide-react";
import { BlockState, Button, Cell, Decision, Drawer, Fact, Facts, Fold, IconButton, JudgmentPoints, ListTime, Notice, Pager, Panel, Table, TableLoading, Td, Th, Tr } from "@/app/components/rd";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { fetchPendingRobotWithdrawals, fetchRobotDetail, type RobotDetail, type RobotPendingWithdrawal } from "@/lib/admin/robots-api";
import { amountDisplay } from "@/lib/format";
import { toast } from "@/lib/store/ui";
import { c7RowLock, useC7CommandJournal, type C7Original } from "../c7-command";
import type { C7ConfirmError } from "../c7-confirm";
import { C7_DECIDE_TEXT, C7WithdrawalDecideConfirm, c7BankDisplayName, c7FeeParts as feeParts, c7HasBankField, c7Money as money, c7WithdrawalMethod as method, c7Zero as zero, useC7WithdrawalCommand, type C7WithdrawalDecide as Decide } from "../detail-tabs/withdrawals/decide";
import { useC7PendingQueue, type C7PendingTabProps } from "./queue";
import "./withdrawals.css";

type Row = RobotPendingWithdrawal;

const rowId = (row: Row) => row.withdrawalNo;
function isWithdrawal(original: C7Original): original is C7Original<"WITHDRAWAL_RETURN" | "WITHDRAWAL_ARRIVE"> {
  return original.kind === "WITHDRAWAL_RETURN" || original.kind === "WITHDRAWAL_ARRIVE";
}
const originalId = (original: C7Original) => isWithdrawal(original) ? original.args.withdrawalNo : undefined;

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

export function C7PendingWithdrawalsTab(props: C7PendingTabProps) {
  const { reloadKey, canWrite, onDecided } = props;
  const { originals } = useC7CommandJournal();
  const {
    page, setPage, pageSize, setPageSize, list, loading, openId: openNo, open: setOpenNo, reopened,
    setAdvanceTo, load, rows, index, current, total, afterDecided,
  } = useC7PendingQueue(props, fetchPendingRobotWithdrawals, rowId, originalId);
  const recovery = reopened && isWithdrawal(reopened.original) ? reopened.original : undefined;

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
                const lock = canWrite ? c7RowLock(originals, row.userId) : undefined;
                return (
                  <Tr key={row.withdrawalNo} selected={row.withdrawalNo === openNo} onOpen={() => setOpenNo(row.withdrawalNo)}>
                    <Td sticky="start"><Cell main={row.nickname} sub={<span data-mono="">{row.userNo}</span>} title={row.nickname} /></Td>
                    <Td><Cell main={<span className="c7p-withdrawals-method">{method(row)}</span>} sub={<span data-mono="">{row.withdrawalNo}</span>} /></Td>
                    <Td align="right"><Cell num main={money(row.amountUsdt, "USDT")} /></Td>
                    <Td align="right"><Cell num main={fee ? money(fee.value, fee.unit) : money("0")} sub={fee2 && money(fee2.value, fee2.unit)} /></Td>
                    <Td><ListTime value={row.submittedAt} /></Td>
                    <Td sticky="end"><Button size="sm" disabledReason={lock} onClick={() => setOpenNo(row.withdrawalNo)}>{canWrite ? TEXT.handle : TEXT.view}</Button></Td>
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
        <WithdrawalDrawer key={reopened ? `${current.withdrawalNo}:${reopened.version}` : current.withdrawalNo} row={current} recovery={recovery} position={(page - 1) * pageSize + index + 1} total={total}
          canWrite={canWrite} reloadKey={reloadKey}
          lock={c7RowLock(originals, current.userId)} listLoading={loading}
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

function WithdrawalDrawer({ row, recovery, position, total, canWrite, reloadKey, lock, listLoading, nav, onClose, onRefreshList, afterDecided }: {
  row: Row;
  recovery?: C7Original<"WITHDRAWAL_RETURN" | "WITHDRAWAL_ARRIVE">;
  position: number;
  total: number;
  canWrite: boolean;
  reloadKey: number;
  lock?: string;
  listLoading: boolean;
  nav: { hasPrev: boolean; hasNext: boolean; onPrev: () => void; onNext: () => void };
  onClose: () => void;
  onRefreshList: () => void;
  afterDecided: () => void;
}) {
  const [detail, setDetail] = useState<RobotDetail | "error" | null>(null);
  const [decision, setDecision] = useState<{ action: Decide; note?: string } | null>(() => recovery ? {
    action: recovery.kind === "WITHDRAWAL_RETURN" ? "return" : "arrive",
    note: recovery.args.body.operationNote,
  } : null);
  const action = decision?.action;
  const command = useC7WithdrawalCommand(() => setDecision(null));
  const cancel = () => { command.clear(); setDecision(null); };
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
  const writeBlocked = lock ?? (listLoading ? "正在加载…" : undefined);
  const returnBlocked = writeBlocked ?? (balance ? undefined : detail === "error" ? TEXT.returnBlocked : TEXT.returnLoading);

  const submit = (note: string) => {
    if (!action || row.status !== "REVIEWING") return;
    command.decide({
      action, withdrawalNo: row.withdrawalNo, robot: row, page: "pending", note,
      writeBlocked: action === "return" ? returnBlocked : writeBlocked,
      alreadyDecided: () => decidedError(action),
      onSuccess: () => {
        setDecision(null);
        toast.success(action === "return" ? TEXT.doneReturn : TEXT.doneArrive);
        afterDecided();
      },
    });
  };
  const decidedError = (action: Decide): C7ConfirmError => ({
    tone: "warn",
    final: true,
    title: action === "return" ? TEXT.decidedReturn : TEXT.decidedArrive,
    text: TEXT.decided,
    action: <Button size="sm" onClick={() => { cancel(); onRefreshList(); }}>{TEXT.refreshList}</Button>,
  });

  return (
    <>
      <Drawer open onClose={onClose} busy={command.phase === "submitting"} icon={Wallet} tone="role-2" title={bank ? "银行卡提现" : "USDT 提现"}
        sub={<>{row.nickname} <span data-mono="">{row.userNo}</span> · 第 {position} / {total} 条</>}
        nav={nav}
        footer={canWrite && (
          <Decision note={lock ?? TEXT.decideNote}
            danger={detail === "error"
              ? <span className="c7p-withdrawals-blocked"><Button variant="danger-outline" aria-disabled>{TEXT.returnLabel}</Button><span className="c7p-withdrawals-blocked-text">{TEXT.returnBlocked}</span></span>
              : <Button variant="danger-outline" disabledReason={returnBlocked} onClick={() => setDecision({ action: "return" })}>{TEXT.returnLabel}</Button>}
            others={<Button variant="secondary" disabledReason={writeBlocked} onClick={() => setDecision({ action: "arrive" })}>{TEXT.arriveLabel}</Button>} />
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
                {c7HasBankField(row) && <Fact k="开户银行">{c7BankDisplayName(row)}</Fact>}
                <Fact k="户名">{row.accountName ?? "—"}</Fact>
                {/* 银行卡只显示脱敏尾号、不给复制（TX-30），写法同操作记录。 */}
                <Fact k="卡号">{row.accountNo ? <span data-mono="">{`尾号 ${row.accountNo.replace(/\s+/g, "").slice(-4)}`}</span> : "—"}</Fact>
              </>
            ) : (
              <Fact k="地址">{row.address ? <CopyValue label="地址" value={row.address}><span data-mono="" title={row.address}>{shortAddress(row.address)}</span></CopyValue> : "—"}</Fact>
            )}
            <Fact k="提现单"><span data-mono="">{row.withdrawalNo}</span></Fact>
            <Fact k="提交时间">{stamp(row.submittedAt)}</Fact>
          </Facts>
        </Fold>
      </Drawer>
      {canWrite && action && (
        <C7WithdrawalDecideConfirm action={action} row={row} robot={row} balance={balance} initialNote={decision?.note}
          error={command.error} phase={command.phase} blockedReason={action === "return" ? returnBlocked : writeBlocked}
          onCancel={cancel} onConfirm={submit} />
      )}
    </>
  );
}
