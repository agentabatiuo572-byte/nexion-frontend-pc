"use client";

/**
 * 区域大使申请的通过 / 拒绝确认框（画板 11 ⑥⑦，copy.md 原样），详情「申请」页签和待处理「区域大使申请」页签共用。
 * 两种处理都不能撤销（PRD 第 6 节操作方式），按 C7Confirm 的 irreversible；预算是关键数字（VS-102 对一笔待处理的钱做决定的例外）。
 * 发请求归 impl-c7cmd：调用方在 onConfirm 里调 approveRobotAmbassadorApplication / rejectRobotAmbassadorApplication。
 * 「刚被别人处理过」（ROBOT_PENDING_ALREADY_DECIDED）用 c7AmbassadorDecidedError：注意色、final（再提交也是同一个拒绝），下一步是刷新列表。
 */
import { Button } from "@/app/components/rd";
import { ambassadorBucketLabel, ambassadorMaterialStateLabel } from "@/lib/admin/f4-ambassador-display";
import type { AmbassadorApplication } from "@/lib/admin/robots-api";
import { amountDisplay } from "@/lib/format";
import { C7Confirm, C7RobotName, type C7ConfirmError, type C7ConfirmPhase } from "../../c7-confirm";

export type C7AmbassadorDecision = "approve" | "reject";

/** 带「（加）」注释的是 copy 里没有、这次补的，报告里列出。 */
export const C7_AMBASSADOR_TEXT = {
  rejectLabel: "拒绝",
  approveLabel: "通过",
  approveTitle: "通过这份区域大使申请",
  approveImpact: "App 里这份申请显示为已通过；不发真实预算。",
  approveConfirm: "确认通过",
  rejectTitle: "拒绝这份区域大使申请",
  rejectImpact: "App 里这份申请显示为没通过。",
  rejectConfirm: "确认拒绝",
  decided: "这份申请刚才已被处理，请刷新列表核对最新状态。", // （加）照 12 ② 提现那句
  decidedApprove: "没有通过", // （加）
  decidedReject: "没有拒绝", // （加）
  refreshList: "刷新列表",
  doneApprove: "已通过这份申请", // （加）成功提示
  doneReject: "已拒绝这份申请", // （加）成功提示
} as const;

const T = C7_AMBASSADOR_TEXT;

/** 刚被别人处理过：留在框里，确认停用，下一步是刷新列表（OP-81、OP-126、VS-107 注意色）。 */
export function c7AmbassadorDecidedError(action: C7AmbassadorDecision, onRefresh: () => void): C7ConfirmError {
  return {
    tone: "warn",
    final: true,
    title: action === "approve" ? T.decidedApprove : T.decidedReject,
    text: T.decided,
    action: <Button size="sm" onClick={onRefresh}>{T.refreshList}</Button>,
  };
}

export function C7AmbassadorConfirm({ action, row, error, phase, blockedReason, initialNote, returnFocus, onCancel, onConfirm }: {
  action: C7AmbassadorDecision;
  row: AmbassadorApplication;
  error?: C7ConfirmError;
  phase?: C7ConfirmPhase;
  blockedReason?: string;
  initialNote?: string;
  returnFocus?: () => HTMLElement | null;
  onCancel: () => void;
  onConfirm: (note: string) => void;
}) {
  const approve = action === "approve";
  return (
    <C7Confirm irreversible
      title={approve ? T.approveTitle : T.rejectTitle}
      impact={approve ? T.approveImpact : T.rejectImpact}
      confirmLabel={approve ? T.approveConfirm : T.rejectConfirm}
      lead={{ label: "预算", value: amountDisplay(row.budgetUsdt), unit: "USDT" }}
      facts={[
        { label: "机器人", value: <C7RobotName nickname={row.nickname} userNo={row.userNo} /> },
        { label: "申请", value: <><span data-mono="">{row.applicationId}</span> · {row.city} · {row.eventDate}</> },
        { label: "类别", value: ambassadorBucketLabel(row.bucket) },
        { label: "材料", value: ambassadorMaterialStateLabel(row.materialState) },
      ]}
      blockedReason={blockedReason} error={error} phase={phase} initialNote={initialNote}
      returnFocus={returnFocus} onCancel={onCancel} onConfirm={onConfirm} />
  );
}
