import type { StateTone } from "@/app/components/rd";
import type { DirectCommandReceiptState } from "@/lib/admin/direct-command-receipt";
import type { PendingRecoveryState } from "@/lib/admin/pending-mutation-store";
import { RETRY_REJECTED_STATUS } from "@/lib/admin/retry-rejected";
import { eCommandCanConcludeRejected, eCommandClosureRequests, type ECommandEvidence, type ECommandInvestigation } from "@/lib/admin/e-command-investigation";
import type { PendingConfirmRecovery } from "../design-kit";
import { SETTLED_REJECTED, closureLine, foundReceiptNext, pendingReplayReason, receiptExplain, rejectedStatus } from "../recovery-panel";

/**
 * A6、A7 直写记录「查询原操作」后留在这一行的结论（记录还保留时）。
 * state 是最小状态（ERROR＝这次没查成）；receipt 是被拒时再读的详细结果，没读到是 undefined。
 */
export type RbacOutcome = { state: DirectCommandReceiptState | "ERROR"; receipt?: ECommandInvestigation | null };
type RbacOutcomeView = { tone: StateTone; label: string; line: string; more?: string };

export function rbacRecoveryView(outcome: RbacOutcome | undefined, state: PendingRecoveryState, canClose: boolean) {
  return state.replayRejection ? rbacRejectedReplayView(outcome, { expired: state.expired, canClose })
    : outcome && rbacOutcomeView(outcome, { expired: state.expired, canRetry: !state.replayBlock, canClose, queryBeforeRetry: true });
}

/** Use the row's latest receipt and the same send gate in the existing confirmation. */
export function rbacPendingConfirmation(
  state: PendingRecoveryState, shown: RbacOutcomeView | undefined, query: () => Promise<void>,
  initialMessage: string, unavailable: string, writeReason?: string,
): PendingConfirmRecovery {
  const blockedReason = pendingReplayReason(state, unavailable);
  const detail = shown ? `${shown.label}。${shown.line}` : undefined;
  return {
    state, expiresAt: state.expiresAt, query, queryOnly: !!state.replayBlock, blockedReason,
    statusText: [...new Set([detail ?? blockedReason, writeReason].filter(Boolean))].join(" ") || undefined,
    outcomeMessage: shown ? undefined : initialMessage,
  };
}

/** Available requests, not a guarantee of closure: only the server can verify the rollback marker. */
export function rbacClosureConclusions(outcome: RbacOutcome | undefined, expired: boolean): ECommandEvidence["conclusion"][] {
  return eCommandClosureRequests(outcome?.receipt, expired).conclusions;
}

export function rbacRejectedReplayView(outcome: RbacOutcome | undefined, { expired, canClose }: { expired: boolean; canClose: boolean }): RbacOutcomeView {
  if (!outcome) return RETRY_REJECTED_STATUS;
  const { state, receipt } = outcome;
  if (state === "SUCCEEDED" || receipt?.originalStatus === "CONFIRMED_SUCCEEDED") {
    return { ...RETRY_REJECTED_STATUS, line: `已查到原回执，后台已处理，业务结果待核对。${RETRY_REJECTED_STATUS.line}` };
  }
  if (state === "FAILED" || state === "NOT_EXECUTED" || receipt?.originalStatus === "CONFIRMED_NOT_EXECUTED") {
    const label = state === "FAILED" ? "记为失败" : "未执行";
    return { ...RETRY_REJECTED_STATUS, line: `${label}。${RETRY_REJECTED_STATUS.line}` };
  }
  const observed = rbacOutcomeView(outcome, { expired, canRetry: false, canClose, queryBeforeRetry: true });
  return { ...observed, line: `${observed.line}${RETRY_REJECTED_STATUS.line}` };
}

/** 这一行的标签和一句话。句子沿用共用恢复面板定稿的说法（rejectedStatus、A4 同类行）。 */
export function rbacOutcomeView(outcome: RbacOutcome, { expired, canRetry, canClose, queryBeforeRetry = false }: { expired: boolean; canRetry: boolean; canClose: boolean; queryBeforeRetry?: boolean }): RbacOutcomeView {
  const { state, receipt } = outcome;
  const checkAgain = "这不代表没执行，记录保留，稍后再查。";
  if (state === "REJECTED") {
    // 只有原回包是后台拒绝的（eCommandCanConcludeRejected）过期后能按「后台拒绝」结案；别的被拒没有结案这条路。
    const closable = !!receipt && eCommandCanConcludeRejected(receipt);
    if (queryBeforeRetry && !expired) {
      const next = foundReceiptNext(receipt, canClose && closable);
      return { tone: "warn", label: "后台拒绝", line: next ?? "后台拒绝了，不保证没有改动；详细结果没读到，稍后再查询。" };
    }
    if (!expired || closable) return { ...rejectedStatus({ expired, canRetry, canClose }), more: receiptExplain(receipt) };
    return { tone: "warn", label: "后台拒绝", line: receipt ? "后台拒绝了，不保证没有改动；已过 24 小时，到操作记录与审批核对。" : "后台拒绝了，不保证没有改动；详细结果没读到，稍后再查询。" };
  }
  if (state === "PROCESSING") return { tone: "progress", label: "还在执行", line: "稍后再查，执行完之前不要重试。" };
  // 仍未知、过期的记为失败：读到详细结果时按结案框能选的结论说（结不了案时指向行上的技术信息）。
  const step = receipt ? closureLine(eCommandClosureRequests(receipt, expired), receipt, canClose) : undefined;
  if (state === "UNKNOWN") return { tone: "warn", label: "仍未知", line: step ?? (expired ? "系统也没有结果；已过 24 小时，到操作记录与审批核对。" : queryBeforeRetry ? checkAgain : "系统也没有结果；24 小时内可以按原操作重试。") };
  // 查询成功、原操作记为失败：只有过期的会留在这里（24 小时内的查到失败即解除）。
  if (state === "FAILED" && expired && step) return { tone: "neutral", label: "记为失败", line: step };
  if (state === "NOT_FOUND") return { tone: "warn", label: "没有查到", line: expired ? "查不到不等于没执行，到操作记录与审批核对，不要另做一次。" : queryBeforeRetry && !canRetry ? checkAgain : "查不到不等于没执行；按原操作重试不会重复执行。" };
  return { tone: "danger", label: "查询失败", line: checkAgain };
}

/** 按详细结果解除记录后的一句轻提示。A6 新建、改资料、启停被拒时后端证明整次修改已回滚，才说「没有生效」。 */
export function rbacSettledText(receipt: ECommandInvestigation) {
  if (receipt.originalStatus === "CONFIRMED_REJECTED") return SETTLED_REJECTED;
  if (receipt.originalStatus === "CONFIRMED_SUCCEEDED") return "核查确认已执行，记录已解除，不要再做一次。";
  if (receipt.originalStatus === "CONFIRMED_NOT_EXECUTED") return "查到原结果：没有执行，记录已解除。";
  if (receipt.originalStatus === "FAILED") return "查到原结果：后台拒绝了，没有生效，记录已解除。";
  return "原操作已执行，记录已解除，不要再做一次。";
}
