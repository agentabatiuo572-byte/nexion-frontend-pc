"use client";

/**
 * 机器人详情 ·「申请」页签（画板 11 ④～⑦）：这个机器人提交的区域大使申请，一张表。
 * 列按 ST-01 排：编号、状态、业务字段（城市、活动日期、类别、材料）、预算、提交时间、操作（画板把预算放在类别前，按规范改，见报告）。
 * 待处理的行有「拒绝」「通过」（两种都不能撤销，确认框和待处理页共用 ./applications/confirm.tsx）；已处理的行在状态下面写处理时间和处理人。
 * 读取：打开时读一次（接口不分页），页头「刷新」（详情重读，detail 换新）后重读。迟到响应保护归 impl-c7read。
 */
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { CircleCheck, CircleX, Clock } from "lucide-react";
import { AdminIdentityInline, adminIdentityFullText, BlockState, Button, Cell, ListTime, Panel, StatusTag, Table, TableLoading, Td, Th, Tr } from "@/app/components/rd";
import { businessZone } from "@/lib/admin/business-time";
import { ambassadorBucketLabel, ambassadorMaterialStateLabel } from "@/lib/admin/f4-ambassador-display";
import { fetchRobotAmbassadorApplications, robotReceiptScope, type AmbassadorApplication } from "@/lib/admin/robots-api";
import { amountDisplay } from "@/lib/format";
import { toast } from "@/lib/store/ui";
import { c7CommandError, useC7CommandDialog } from "../c7-command";
import type { C7ConfirmError } from "../c7-confirm";
import { useC7Detail } from "../c7-detail-context";
import { C7_AMBASSADOR_TEXT as DECIDE, C7AmbassadorConfirm, c7AmbassadorDecidedError, type C7AmbassadorDecision } from "./applications/confirm";
import "./applications.css";

/** 画板 11 ④⑤ 的文字（copy.md 原样）；带「（加）」注释的是 copy 里没有、这次补的，报告里列出。 */
const T = {
  title: "区域大使申请",
  emptyTitle: "还没有区域大使申请", // （加）
  emptyDetail: "机器人在 App 提交区域大使申请后，会显示在这里。", // （加）照 12 ⑧
  failTitle: "区域大使申请加载失败", // （加）照 02a ③
  failDetail: "服务暂时不可用，请稍后重试。",
} as const;

/** 申请状态：待处理要人处理用注意色，已通过成功绿，已拒绝是结束的状态用灰（VS-20、VS-24）。 */
const STATUS: Record<AmbassadorApplication["status"], { label: string; tone: "warn" | "ok" | "done"; icon: typeof Clock }> = {
  PENDING: { label: "待处理", tone: "warn", icon: Clock },
  APPROVED: { label: "已通过", tone: "ok", icon: CircleCheck },
  REJECTED: { label: "已拒绝", tone: "done", icon: CircleX }, // （加）copy 只有已通过
};

const zero = (value: string) => /^[+-]?0*(?:\.0*)?$/.test(value);

export function C7ApplicationsTab() {
  const { detail, canWrite, writeBlocked, reload, recovery, clearRecovery } = useC7Detail();
  const [records, setRecords] = useState<AmbassadorApplication[] | "error" | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirm, setConfirm] = useState<{ action: C7AmbassadorDecision; row: AmbassadorApplication; initialNote?: string } | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const command = useC7CommandDialog(() => { setConfirm(null); clearRecovery(); });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRecords((await fetchRobotAmbassadorApplications(detail.userId)).records);
    } catch {
      setRecords("error");
    } finally {
      setLoading(false);
    }
  }, [detail]);
  useEffect(() => { void load(); }, [load]);

  const rows = records && records !== "error" ? records : [];
  const original = recovery?.original;
  useEffect(() => {
    if (!canWrite || !original) return;
    if (original.kind !== "AMBASSADOR_APPROVE" && original.kind !== "AMBASSADOR_REJECT") return;
    const row = rows.find((item) => item.applicationId === original.args.applicationId)
      ?? (original.draft as AmbassadorApplication | undefined);
    if (!row) return;
    command.clear();
    setConfirm({
      action: original.kind === "AMBASSADOR_APPROVE" ? "approve" : "reject",
      row,
      initialNote: original.args.body.operationNote,
    });
  }, [canWrite, original?.commandKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const closeConfirm = () => { setConfirm(null); command.clear(); clearRecovery(); };
  const refreshList = () => { closeConfirm(); void reload(); };
  const decidedError = (action: C7AmbassadorDecision): C7ConfirmError => c7AmbassadorDecidedError(action, refreshList);

  const submit = (note: string) => {
    if (!confirm) return;
    const { action, row } = confirm;
    const kind = action === "approve" ? "AMBASSADOR_APPROVE" : "AMBASSADOR_REJECT";
    const title = action === "approve" ? DECIDE.decidedApprove : DECIDE.decidedReject;
    void command.submit(
      {
        kind,
        scope: robotReceiptScope(kind, row.applicationId),
        args: { applicationId: row.applicationId, body: { operationNote: note } },
        targets: [{ userId: detail.userId, userNo: detail.userNo, nickname: detail.nickname }],
        origin: { page: "detail", tab: "applications" },
        object: `${action === "approve" ? DECIDE.approveLabel : DECIDE.rejectLabel}区域大使申请 ${row.applicationId}`,
        draft: row,
      },
      {
        title,
        writeBlocked,
        onSuccess: () => {
          closeConfirm();
          toast.success(action === "approve" ? DECIDE.doneApprove : DECIDE.doneReject);
          void reload();
        },
        onRejected: (code, text) => code === "ROBOT_PENDING_ALREADY_DECIDED"
          ? decidedError(action)
          : c7CommandError(code, title, text),
      },
    );
  };

  const open = (event: MouseEvent<HTMLElement>, action: C7AmbassadorDecision, row: AmbassadorApplication) => {
    if (!canWrite || writeBlocked) return;
    trigger.current = event.currentTarget;
    command.clear();
    clearRecovery();
    setConfirm({ action, row });
  };
  const columns = canWrite ? 9 : 8;
  return (
    <Panel title={T.title} sub={businessZone().label} flush
      actions={canWrite && writeBlocked && <span className="c7-applications-locked">{writeBlocked}</span>}>
      {records === "error" ? (
        <BlockState state="error" title={T.failTitle} detail={T.failDetail} onRetry={() => void load()} retrying={loading} />
      ) : records && records.length === 0 && !loading ? (
        <BlockState state="empty" title={T.emptyTitle} detail={T.emptyDetail} />
      ) : (
        <Table label={T.title}>
          <thead><tr>
            <Th sticky="start">申请编号</Th>
            <Th>状态</Th>
            <Th>城市</Th>
            <Th>活动日期</Th>
            <Th>类别</Th>
            <Th>材料</Th>
            <Th align="right">预算</Th>
            <Th>提交时间</Th>
            {canWrite && <Th sticky="end" align="right">操作</Th>}
          </tr></thead>
          <tbody>
            {records === null ? <TableLoading columns={columns} /> : rows.map((row) => {
              const status = STATUS[row.status];
              // 处理人是名字时才写；接口给的是编号时不把编号当名字给运营看（TX-28），只写时间。
              const by = typeof row.decidedBy === "string" ? row.decidedBy : null;
              const byIdentity = row.decidedByIdentity;
              const hasDecider = Boolean(byIdentity || by);
              return (
                <Tr key={row.applicationId}>
                  <Td sticky="start"><Cell mono main={String(row.applicationId)} /></Td>
                  <Td>
                    <Cell
                      full={Boolean(byIdentity && !byIdentity.alias)}
                      title={byIdentity ? adminIdentityFullText(byIdentity) : undefined}
                      main={<StatusTag tone={status.tone} icon={status.icon}>{status.label}</StatusTag>}
                      sub={row.status !== "PENDING" && row.decidedAt ? (
                        byIdentity ? (
                          <span className="c7-applications-sub">
                            <span className="c7-applications-time"><ListTime value={row.decidedAt} /> · </span>
                            <AdminIdentityInline identity={byIdentity} fallback={by} clip wrap={false} showTitle={false} />
                          </span>
                        ) : <><ListTime value={row.decidedAt} />{hasDecider && <> · {by}</>}</>
                      ) : undefined}
                    />
                  </Td>
                  <Td><Cell main={row.city} title={row.city} /></Td>
                  <Td><Cell num main={row.eventDate} /></Td>
                  <Td><Cell main={ambassadorBucketLabel(row.bucket)} /></Td>
                  <Td><Cell main={ambassadorMaterialStateLabel(row.materialState)} /></Td>
                  <Td align="right">
                    <Cell num main={<><span className={zero(row.budgetUsdt) ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow"}>{amountDisplay(row.budgetUsdt)}</span><span className="rd-weak"> USDT</span></>} />
                  </Td>
                  <Td><ListTime value={row.submittedAt} /></Td>
                  {canWrite && (
                    <Td sticky="end" align="right">
                      {row.status === "PENDING" && (
                        <span className="c7-applications-actions">
                          <Button size="sm" variant="danger-outline" disabledReason={writeBlocked} onClick={(event) => open(event, "reject", row)}>{DECIDE.rejectLabel}</Button>
                          <Button size="sm" variant="secondary" disabledReason={writeBlocked} onClick={(event) => open(event, "approve", row)}>{DECIDE.approveLabel}</Button>
                        </span>
                      )}
                    </Td>
                  )}
                </Tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {canWrite && confirm && (
        <C7AmbassadorConfirm key={`${confirm.action}-${confirm.row.applicationId}-${original?.commandKey ?? ""}`}
          action={confirm.action} row={confirm.row} error={command.error} phase={command.phase}
          blockedReason={writeBlocked} initialNote={confirm.initialNote}
          returnFocus={() => trigger.current} onCancel={closeConfirm} onConfirm={submit} />
      )}
    </Panel>
  );
}
