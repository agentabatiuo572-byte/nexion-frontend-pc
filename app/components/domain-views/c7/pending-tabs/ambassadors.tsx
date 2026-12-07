"use client";

/**
 * 机器人待处理 ·「区域大使申请」页签：画板 12 ⑥～⑧（待处理的区域大使申请、处理抽屉），确认框照画板 11 ⑥⑦。
 * 外框传 reloadKey（页头「刷新」后加 1，按它重读）、canWrite（没有修改权限时决定区整个不显示，OP-124）、onDecided（处理完让外框重读两个页签的数量）。
 * 读取：打开时读一页，翻页、刷新重读。网址、迟到响应保护归 impl-c7read。
 * 写入：走共用 C7 命令流程，成功后调 afterDecided（重读列表、外框数量，抽屉跳到下一条）。
 */
import { useState } from "react";
import { BadgeCheck } from "lucide-react";
import { BlockState, Button, Cell, Decision, Drawer, Fact, Facts, Fold, JudgmentPoints, ListTime, Pager, Panel, Table, TableLoading, Td, Th, Tr } from "@/app/components/rd";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { ambassadorBucketLabel, ambassadorMaterialStateLabel } from "@/lib/admin/f4-ambassador-display";
import { fetchPendingRobotAmbassadorApplications, robotReceiptScope, type AmbassadorApplication } from "@/lib/admin/robots-api";
import { amountDisplay } from "@/lib/format";
import { toast } from "@/lib/store/ui";
import { c7CommandError, c7RowLock, useC7CommandDialog, useC7CommandJournal, type C7Original } from "../c7-command";
import type { C7ConfirmError } from "../c7-confirm";
import { C7_AMBASSADOR_TEXT as DECIDE, C7AmbassadorConfirm, c7AmbassadorDecidedError, type C7AmbassadorDecision } from "../detail-tabs/applications/confirm";
import { useC7PendingQueue, type C7PendingTabProps } from "./queue";
import "./ambassadors.css";

type Row = AmbassadorApplication;
type Decide = C7AmbassadorDecision;

const rowId = (row: Row) => row.applicationId;
function isAmbassador(original: C7Original): original is C7Original<"AMBASSADOR_APPROVE" | "AMBASSADOR_REJECT"> {
  return original.kind === "AMBASSADOR_APPROVE" || original.kind === "AMBASSADOR_REJECT";
}
const originalId = (original: C7Original) => isAmbassador(original) ? original.args.applicationId : undefined;

/** 画板 12 ⑥⑦⑧ 的文字（copy.md 原样），确认框的文字（11 ⑥⑦）在 ../detail-tabs/applications/confirm.tsx；带「（加）」注释的是 copy 里没有、这次补的，报告里列出。 */
const TEXT = {
  title: "待处理的区域大使申请",
  order: "先提交的在前",
  emptyTitle: "没有待处理的区域大使申请", // （加）照 12 ⑧ 提现页签的写法
  emptyDetail: "机器人在 App 提交区域大使申请后，会显示在这里。", // （加）
  failTitle: "区域大使申请加载失败", // （加）照 02a ③
  failDetail: "服务暂时不可用，请稍后重试。",
  handle: "处理",
  view: "查看", // （加）只读角色的行入口（ST-06）
  outcome: "通过或拒绝后 App 跟着变；不发真实预算",
  decideNote: "两种处理都不能撤销，点了会再确认一次。",
} as const;

const zero = (value: string) => /^[+-]?0*(?:\.0*)?$/.test(value);
const stamp = (value: string) => `${formatBusinessTimeCompact(value)}（${businessZone().label}）`;

export function C7PendingAmbassadorsTab(props: C7PendingTabProps) {
  const { canWrite, onDecided } = props;
  const { originals } = useC7CommandJournal();
  const {
    page, setPage, pageSize, setPageSize, list, loading, openId, open: setOpenId, reopened,
    setAdvanceTo, load, rows, index, current, total, afterDecided,
  } = useC7PendingQueue(props, fetchPendingRobotAmbassadorApplications, rowId, originalId);
  const recovery = reopened && isAmbassador(reopened.original) ? reopened.original : undefined;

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
              <Th>城市</Th>
              <Th>活动日期</Th>
              <Th>类别</Th>
              <Th>材料</Th>
              <Th align="right">预算</Th>
              <Th>提交时间</Th>
              <Th sticky="end">操作</Th>
            </tr></thead>
            <tbody>
              {list === null ? <TableLoading columns={8} /> : rows.map((row) => {
                const rowLock = c7RowLock(originals, row.userId);
                return (
                <Tr key={row.applicationId} selected={row.applicationId === openId} onOpen={() => setOpenId(row.applicationId)}>
                  <Td sticky="start"><Cell main={row.nickname} sub={<span data-mono="">{row.userNo}</span>} title={row.nickname} /></Td>
                  <Td><Cell main={row.city} title={row.city} /></Td>
                  <Td><Cell num main={row.eventDate} /></Td>
                  <Td><Cell main={ambassadorBucketLabel(row.bucket)} /></Td>
                  <Td><Cell main={ambassadorMaterialStateLabel(row.materialState)} /></Td>
                  <Td align="right"><Cell num main={<><span className={zero(row.budgetUsdt) ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow"}>{amountDisplay(row.budgetUsdt)}</span><span className="rd-weak"> USDT</span></>} /></Td>
                  <Td><ListTime value={row.submittedAt} /></Td>
                  <Td sticky="end"><Button size="sm" disabledReason={canWrite ? rowLock : undefined} onClick={() => setOpenId(row.applicationId)}>{canWrite ? TEXT.handle : TEXT.view}</Button></Td>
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
        <ApplicationDrawer key={reopened ? `${current.applicationId}:${reopened.version}` : current.applicationId} row={current} recovery={recovery} position={(page - 1) * pageSize + index + 1} total={total}
          canWrite={canWrite} lock={c7RowLock(originals, current.userId) ?? (loading ? "正在加载…" : undefined)}
          nav={{
            hasPrev: index > 0 || page > 1,
            hasNext: index < rows.length - 1 || page * pageSize < total,
            onPrev: () => { if (index > 0) setOpenId(rows[index - 1].applicationId); else { setAdvanceTo({ index: pageSize - 1, after: list }); setPage(page - 1); } },
            onNext: () => { if (index < rows.length - 1) setOpenId(rows[index + 1].applicationId); else { setAdvanceTo({ index: 0, after: list }); setPage(page + 1); } },
          }}
          onClose={() => setOpenId(null)}
          onRefreshList={() => { onDecided(); void load(); }}
          afterDecided={afterDecided} />
      )}
    </Panel>
  );
}

function ApplicationDrawer({ row, recovery, position, total, canWrite, lock, nav, onClose, onRefreshList, afterDecided }: {
  row: Row;
  recovery?: C7Original<"AMBASSADOR_APPROVE" | "AMBASSADOR_REJECT">;
  position: number;
  total: number;
  canWrite: boolean;
  lock?: string;
  nav: { hasPrev: boolean; hasNext: boolean; onPrev: () => void; onNext: () => void };
  onClose: () => void;
  onRefreshList: () => void;
  afterDecided: (decision: Decide) => void;
}) {
  const [confirm, setConfirm] = useState<{ action: Decide; note?: string } | null>(() => recovery ? {
    action: recovery.kind === "AMBASSADOR_APPROVE" ? "approve" : "reject",
    note: recovery.args.body.operationNote,
  } : null);
  const command = useC7CommandDialog(() => setConfirm(null));
  const bucket = ambassadorBucketLabel(row.bucket);
  const material = ambassadorMaterialStateLabel(row.materialState);
  const budget = amountDisplay(row.budgetUsdt);

  const closeConfirm = () => { setConfirm(null); command.clear(); };
  const decidedError = (action: Decide): C7ConfirmError => c7AmbassadorDecidedError(action, () => { closeConfirm(); onRefreshList(); });

  const submit = (note: string) => {
    if (!confirm) return;
    const { action } = confirm;
    const kind = action === "approve" ? "AMBASSADOR_APPROVE" : "AMBASSADOR_REJECT";
    const title = action === "approve" ? DECIDE.decidedApprove : DECIDE.decidedReject;
    void command.submit(
      {
        kind,
        scope: robotReceiptScope(kind, row.applicationId),
        args: { applicationId: row.applicationId, body: { operationNote: note } },
        targets: [{ userId: row.userId, userNo: row.userNo, nickname: row.nickname }],
        origin: { page: "pending", tab: "ambassadors" },
        object: `${action === "approve" ? DECIDE.approveLabel : DECIDE.rejectLabel}区域大使申请 ${row.applicationId}`,
        draft: row,
      },
      {
        title,
        writeBlocked: lock,
        onSuccess: () => {
          closeConfirm();
          toast.success(action === "approve" ? DECIDE.doneApprove : DECIDE.doneReject);
          afterDecided(action);
        },
        onRejected: (code, text) => code === "ROBOT_PENDING_ALREADY_DECIDED"
          ? decidedError(action)
          : c7CommandError(code, title, text),
      },
    );
  };

  return (
    <>
      <Drawer open onClose={onClose} icon={BadgeCheck} tone="role-3" title="区域大使申请"
        sub={<>{row.nickname} <span data-mono="">{row.userNo}</span> · 第 {position} / {total} 条</>}
        nav={nav}
        footer={canWrite && (
          <Decision note={lock ?? TEXT.decideNote}
            danger={<Button variant="danger-outline" disabledReason={lock} onClick={() => { if (lock) return; command.clear(); setConfirm({ action: "reject" }); }}>{DECIDE.rejectLabel}</Button>}
            others={<Button variant="secondary" disabledReason={lock} onClick={() => { if (lock) return; command.clear(); setConfirm({ action: "approve" }); }}>{DECIDE.approveLabel}</Button>} />
        )}>
        <JudgmentPoints rows={[
          { label: "机器人", value: `${row.nickname} · 团队等级 ${row.rank}` },
          { label: "活动", value: `${row.city} · ${row.eventDate} · ${bucket}` },
          { label: "预算", value: `${budget} USDT` },
          { label: "材料", value: material },
          ...(canWrite ? [{ label: "两种处理", value: TEXT.outcome }] : []),
        ]} />
        <Fold title="申请详情" summary={<span data-mono="">{row.applicationId}</span>} defaultOpen>
          <Facts>
            <Fact k="申请编号"><span data-mono="">{row.applicationId}</span></Fact>
            <Fact k="城市">{row.city}</Fact>
            <Fact k="活动日期">{row.eventDate}</Fact>
            <Fact k="提交时间">{stamp(row.submittedAt)}</Fact>
          </Facts>
        </Fold>
      </Drawer>
      {canWrite && confirm && <C7AmbassadorConfirm key={confirm.action} action={confirm.action} row={row} initialNote={confirm.note}
        error={command.error} phase={command.phase} blockedReason={lock}
        onCancel={closeConfirm} onConfirm={submit} />}
    </>
  );
}
