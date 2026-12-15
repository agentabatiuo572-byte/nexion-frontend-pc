"use client";

/**
 * 列表里的「邀请人数」单元格（一列两行：直接 N / 间接 M）。
 * - 非 0 人数为可点按钮（阻止冒泡，不触发整行点击，ST-06 / OP-06），点开邀请名单抽屉对应页签；
 * - 0 人不可点，弱化显示（--rd-ink-zero）；
 * - 人数未统计出来（PARTIAL / UNKNOWN / FAILED）显示「—」并带原因说明（Explain，ST-45 / CP-45）；
 * - 后端未返回（如机器人行或旧后端）静默显示「—」。
 */
import type { SyntheticEvent } from "react";
import { Explain } from "@/app/components/rd";
import { fmtNum } from "@/lib/format";
import type { InvitationCounts, InviteeRelation } from "@/lib/admin/invitees-client";
import type { CountsView } from "./invitation-view";
import "./invitation-view.css";

export type InvitationCountsCellView =
  | { kind: "ready"; direct: number; indirect: number }
  | { kind: "unavailable"; reason: string }
  | { kind: "absent" };

/** 列头「邀请人数」说明：按当前表是否传了名单回调区分，无权看名单时不写「点非零数字看名单」。 */
export function invitationCountsHeaderExplain(canOpenList: boolean): string {
  return canOpenList
    ? "直接邀请是他直接邀请的人（第 1 层），间接邀请是第 2 层及以下全部；点非零数字看名单。"
    : "直接邀请是他直接邀请的人（第 1 层），间接邀请是第 2 层及以下全部。";
}

const REASON_FAILED = "这次没读出邀请人数，稍后刷新再看。";
const REASON_PARTIAL = "部分成员暂时读不到，人数未统计完整，暂不显示；稍后刷新再看。";
const REASON_UPGRADING = "邀请人数正在统计升级中，稍后刷新再看。";
const REASON_ANOMALY = "邀请关系数据有异常，人数暂不显示；请联系值班人员核对。";
const REASON_UNKNOWN = "邀请人数暂时无法确认，稍后刷新再看。";

const ANOMALY_REASONS = new Set([
  "CYCLE",
  "DUPLICATE_EDGE",
  "CONFLICTING_EDGE",
  "INVALID_ROW",
  "ENVIRONMENT_CONFLICT",
  "UNKNOWN_ENVIRONMENT",
  "MISSING_ROOT",
]);

function unavailableReason(status: InvitationCounts["status"], reasons: readonly string[]): string {
  if (status === "FAILED" || reasons.includes("SOURCE_READ_FAILED")) return REASON_FAILED;
  if (status === "PARTIAL") return REASON_PARTIAL;
  if (reasons.includes("GENERATION_UPGRADING")) return REASON_UPGRADING;
  if (reasons.some((code) => ANOMALY_REASONS.has(code))) return REASON_ANOMALY;
  return REASON_UNKNOWN;
}

/** 从 C1 / M1 我的客户列表行的 `invitationCounts` 字段转为单元格显示状态。 */
export function invitationCountsView(counts: InvitationCounts | undefined): InvitationCountsCellView {
  if (!counts) return { kind: "absent" };
  if (counts.status === "AVAILABLE" && counts.direct !== null && counts.indirect !== null) {
    return { kind: "ready", direct: counts.direct, indirect: counts.indirect };
  }
  return { kind: "unavailable", reason: unavailableReason(counts.status, counts.reasons) };
}

/** 从 M1 客户统计现有的 `supportCountsView(row.invitations)` 转为单元格显示状态（间接 = total − direct）。 */
export function countsCellFromSupportView(
  view: CountsView,
  reasons?: readonly string[],
): InvitationCountsCellView {
  if (view.kind === "ready") {
    return { kind: "ready", direct: view.direct, indirect: Math.max(0, view.total - view.direct) };
  }
  if (view.kind === "partial") return { kind: "unavailable", reason: REASON_PARTIAL };
  if (view.kind === "anomaly") return { kind: "unavailable", reason: REASON_ANOMALY };
  if (view.kind === "failed") return { kind: "unavailable", reason: REASON_FAILED };
  if (view.kind === "absent" && reasons?.includes("GENERATION_UPGRADING")) {
    return { kind: "unavailable", reason: REASON_UPGRADING };
  }
  return { kind: "absent" };
}

const stopRow = (event: SyntheticEvent) => event.stopPropagation();

function CountLine({
  kindLabel,
  value,
  relation,
  subjectLabel,
  triggerKey,
  secondary,
  onOpen,
}: {
  kindLabel: string;
  value: number;
  relation: InviteeRelation;
  subjectLabel: string;
  triggerKey?: string;
  secondary?: boolean;
  onOpen?: (relation: InviteeRelation, trigger: HTMLButtonElement) => void;
}) {
  const formatted = fmtNum(value);
  const clickable = value > 0 && Boolean(onOpen);
  const relationName = relation === "DIRECT" ? "直接邀请" : "间接邀请";
  return (
    <span className={secondary ? "inv-cnt-row inv-cnt-sub" : "inv-cnt-row inv-cnt-main"}>
      <span className="inv-cnt-k">{kindLabel}</span>
      {clickable ? (
        <button
          type="button"
          className="inv-cnt-btn"
          data-invite-trigger={triggerKey ? `${triggerKey}:${relation}` : undefined}
          aria-label={`查看${subjectLabel}的${relationName}名单，共 ${formatted} 人`}
          title={`查看${relationName}名单（${formatted} 人）`}
          onClick={(event) => {
            event.stopPropagation();
            onOpen?.(relation, event.currentTarget);
          }}
        >
          {formatted}
        </button>
      ) : (
        <span
          className={value === 0 ? "inv-cnt-zero" : "inv-cnt-val"}
          aria-label={`${relationName} ${formatted} 人`}
          onClick={event => event.stopPropagation()}
        >
          {formatted}
        </span>
      )}
    </span>
  );
}

export function InvitationCountsCell({
  view,
  subjectName,
  triggerKey,
  onOpen,
  unavailableHint,
}: {
  view: InvitationCountsCellView;
  subjectName: string;
  triggerKey?: string;
  onOpen?: (relation: InviteeRelation, trigger: HTMLButtonElement) => void;
  /** 可选：人数不可用时替换「稍后刷新再看」的引导文案（如抽屉内改为「点上方『重试』再读一次」）；不传时 C1/M1 原文不变。 */
  unavailableHint?: string;
}) {
  if (view.kind === "absent") {
    return <span className="rd-weak">—</span>;
  }
  if (view.kind === "unavailable") {
    const reason = unavailableHint && view.reason.includes("稍后刷新再看")
      ? view.reason.replace("稍后刷新再看", unavailableHint)
      : view.reason;
    return (
      <span className="inv-cnt-tip" onClick={stopRow} onKeyDown={stopRow}>
        <Explain label={`邀请人数暂不显示：${reason}`} content={reason}>
          <span className="inv-cnt-dash">—</span>
        </Explain>
      </span>
    );
  }
  const label = subjectName.trim() || "该用户";
  return (
    <span className="inv-cnt-cell">
      <CountLine kindLabel="直接" value={view.direct} relation="DIRECT" subjectLabel={label} triggerKey={triggerKey} onOpen={onOpen} />
      <CountLine kindLabel="间接" value={view.indirect} relation="INDIRECT" subjectLabel={label} triggerKey={triggerKey} secondary onOpen={onOpen} />
    </span>
  );
}
