import type { PendingConfirmRecovery } from "../design-kit";
import { isA2OutcomeUncertainError } from "@/lib/admin/a2-client";
import { OutcomeUnknownError } from "@/lib/admin/outcome-classification";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { RETRY_EXPIRED_TEXT, type PendingMutationRecord, type PendingRecoveryState } from "@/lib/admin/pending-mutation-store";

export type RecoveryStateSource<T extends PendingMutationRecord> = {
  state: (original: T) => PendingRecoveryState;
  subscribe: (listener: () => void) => () => void;
  getRevision: () => number;
};

export type FQueryLine = { text: string; tone?: "warn" };
export const F1_RANK_HOW_MATCHED_PENDING_TEXT = "当前四项相符，请到「操作记录与审批」核对。";

/**
 * 「查询原操作」只发读取：没读到用读取口吻（OP-84、TX-14）。读到了、还没有结论时，原操作仍未知已经写在状态标签上，
 * 这一行只写下一步，不再说「结果未知……不要重新填写」（OP-93 第 6 条）：查询抛出的具体说明（queryMessage 句尾括号里，
 * 如「原审批单与保存的操作对不上，请到操作记录核对。」）照原样给，没有才用统一句。
 */
export function fQueryLine(error: unknown): FQueryLine {
  if (!isA2OutcomeUncertainError(error)) return { text: `查询没有成功：${displayAdminReadError(error)}` };
  const detail = error.queryMessage?.match(/（([^（）]*)）$/)?.[1];
  return { text: detail || "还没有原操作的确定结果，请保留原操作继续核对。", tone: "warn" };
}

/** A saved original already supplies the confirmation's recovery state. */
export function pendingConfirmError(error: unknown) {
  return isA2OutcomeUncertainError(error) ? new OutcomeUnknownError(error.message) : error;
}

export function fConfirmRecovery<T extends PendingMutationRecord>(source: RecoveryStateSource<T>, original: T, query?: () => Promise<unknown>, describeQueryError?: typeof fQueryLine): PendingConfirmRecovery {
  const state = source.state(original);
  return {
    state, expiresAt: state.expiresAt, subscribe: source.subscribe, getRevision: source.getRevision,
    query: query && (async () => { await query(); }),
    queryErrorMessage: describeQueryError && ((error) => describeQueryError(error).text),
    blockedReason: state.replayBlock === "expired" ? RETRY_EXPIRED_TEXT
      : state.replayBlock === "replay-rejected" ? "原请求重试已被拒绝，请核实原操作结果。"
        : state.replayBlock === "needs-not-found" ? "请先查询原操作，明确查不到后才能按原操作重试。"
          : state.replayBlock === "unavailable" ? "当前权限或原操作记录不足，暂时不能重试。" : undefined,
  };
}
