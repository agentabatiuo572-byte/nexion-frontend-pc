"use client";

/**
 * 机器人详情 ·「申请」页签（画板 11 ④～⑦）：这个机器人提交的区域大使申请，一张表。
 * 列按 ST-01 排：编号、状态、业务字段（城市、活动日期、类别、材料）、预算、提交时间、操作（画板把预算放在类别前，按规范改，见报告）。
 * 待处理的行有「拒绝」「通过」（两种都不能撤销，确认框和待处理页共用 ./applications/confirm.tsx）；已处理的行在状态下面写处理时间和处理人。
 * 读取：打开时读一次（接口不分页），页头「刷新」（详情重读，detail 换新）后重读。迟到响应保护归 impl-c7read。
 * 写入：做到 C7Confirm 打开为止，onConfirm 是 TODO(impl-c7cmd)。
 */
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { CircleCheck, CircleX, Clock } from "lucide-react";
import { BlockState, Button, Cell, ListTime, Panel, StatusTag, Table, TableLoading, Td, Th, Tr } from "@/app/components/rd";
import { businessZone } from "@/lib/admin/business-time";
import { ambassadorBucketLabel, ambassadorMaterialStateLabel } from "@/lib/admin/f4-ambassador-display";
import { fetchRobotAmbassadorApplications, type AmbassadorApplication } from "@/lib/admin/robots-api";
import { amountDisplay } from "@/lib/format";
import type { C7ConfirmError, C7ConfirmPhase } from "../c7-confirm";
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
  const { detail, canWrite, writeBlocked, reload } = useC7Detail();
  const [records, setRecords] = useState<AmbassadorApplication[] | "error" | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirm, setConfirm] = useState<{ action: C7AmbassadorDecision; row: AmbassadorApplication; error?: C7ConfirmError; phase?: C7ConfirmPhase } | null>(null);
  const trigger = useRef<HTMLElement | null>(null);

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

  const refreshList = () => { setConfirm(null); reload(); };
  const decidedError = (action: C7AmbassadorDecision): C7ConfirmError => c7AmbassadorDecidedError(action, refreshList);
  void decidedError;

  const submit = (note: string) => {
    void note;
    // TODO(impl-c7cmd)：confirm.action 是 "approve" 调 approveRobotAmbassadorApplication(confirm.row.applicationId, key, { operationNote })，"reject" 调 rejectRobotAmbassadorApplication。
    // 成功：toast.success(action === "approve" ? DECIDE.doneApprove : DECIDE.doneReject)，setConfirm(null)，reload()（详情重读：页签上的待处理数跟着变，这张表也重读）。
    // ROBOT_PENDING_ALREADY_DECIDED：setConfirm({ ...confirm, error: decidedError(action) })。提交中、结果未知走 C7Confirm 的 phase。
  };

  const open = (event: MouseEvent<HTMLElement>, action: C7AmbassadorDecision, row: AmbassadorApplication) => {
    trigger.current = event.currentTarget;
    setConfirm({ action, row });
  };

  const rows = records && records !== "error" ? records : [];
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
            <Th>申请编号</Th>
            <Th>状态</Th>
            <Th>城市</Th>
            <Th>活动日期</Th>
            <Th>类别</Th>
            <Th>材料</Th>
            <Th align="right">预算</Th>
            <Th>提交时间</Th>
            {canWrite && <Th align="right">操作</Th>}
          </tr></thead>
          <tbody>
            {records === null ? <TableLoading columns={columns} /> : rows.map((row) => {
              const status = STATUS[row.status];
              // 处理人是名字时才写；接口给的是编号时不把编号当名字给运营看（TX-28），只写时间。
              const by = typeof row.decidedBy === "string" ? row.decidedBy : null;
              return (
                <Tr key={row.applicationId}>
                  <Td><Cell mono main={String(row.applicationId)} /></Td>
                  <Td>
                    <Cell main={<StatusTag tone={status.tone} icon={status.icon}>{status.label}</StatusTag>}
                      sub={row.status !== "PENDING" && row.decidedAt ? <><ListTime value={row.decidedAt} />{by && <> · {by}</>}</> : undefined} />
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
                    <Td align="right">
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
      {confirm && (
        <C7AmbassadorConfirm key={confirm.action} action={confirm.action} row={confirm.row} error={confirm.error} phase={confirm.phase}
          returnFocus={() => trigger.current} onCancel={() => setConfirm(null)} onConfirm={submit} />
      )}
    </Panel>
  );
}
