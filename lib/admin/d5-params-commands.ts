import { isExplicitRejection } from "./explicit-rejection";
import { isPermissionDenied } from "./operation-confirm-error";
import { createPendingMutationStore, type PendingMutationRecord } from "./pending-mutation-store";
import { dConfigCommandOrigin, isDConfigCommandOrigin, queryDConfigCommand } from "./d-config-command-investigation";
import type { FundCommandOrigin, FundCommandEvidence } from "./fund-command-investigation";
import { rememberWithdrawalProcessing, type WithdrawalReplayObservation } from "./withdrawal-config-approval";
import { updateD5WithdrawalLimits, type D5OwnedChanges } from "./d-client";

/** 收紧（直接生效）的原操作。结果未知时原样保存，重试只能发这一份（OP-92、OP-94）。版本可能已变，确认前整页不能再改。 */
export type TightenRecord = PendingMutationRecord & WithdrawalReplayObservation & {
  label: string;
  changes: D5OwnedChanges;
  expectedVersion: number;
  reason: string;
  operator: string;
  commandOrigin?: FundCommandOrigin;
  trc20FeeBefore?: number;
};
export const TIGHTEN_SCOPE = "d5|limits";
export const tightenCommands = createPendingMutationStore<TightenRecord>({
  storageKey: "nexion-admin-d5-withdrawal-commands-v1",
  // 过了 24 小时不能再用原号重试，记录和锁都留着，到操作记录核对（OP-96）。
  retainExpiredRecords: true,
  isValidRecord: (record) => typeof record.label === "string" && record.label.length > 0
    && typeof record.reason === "string" && record.reason.length > 0
    && typeof record.operator === "string"
    && Number.isSafeInteger(record.expectedVersion)
    && !!record.changes && typeof record.changes === "object" && !Array.isArray(record.changes)
    && isDConfigCommandOrigin(record.commandOrigin, "D5"),
});

export async function queryD5DirectCommand(record: TightenRecord, evidence?: FundCommandEvidence) {
  const saved = tightenCommands.list().find(row => row.commandKey === record.commandKey);
  if (!saved) throw new Error("INVESTIGATION_ORIGINAL_NOT_FOUND_REMAINS_LOCKED");
  const result = await queryDConfigCommand(saved, "D5", evidence);
  if (result.settled) tightenCommands.forget(saved.fingerprint, saved.commandKey);
  else rememberWithdrawalProcessing(tightenCommands, saved, result.receipt);
  return result;
}

export function tightenKey() {
  const uuid = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return `d5-limits-${uuid.replaceAll("-", "").slice(0, 16)}`;
}

/** 收紧走这里：先存原操作再发（OP-92）。明确失败丢号留在框里；结果未知保号，转成页面上方的待确认（OP-93）。 */
export async function sendD5Tighten(record: Omit<TightenRecord, keyof PendingMutationRecord>, retry = false) {
  const retained = tightenCommands.get(TIGHTEN_SCOPE);
  if (retained && !retry) throw new Error("这页有修改的结果未知，先到上方查询原操作");
  const key = retained ?? tightenKey();
  tightenCommands.remember(TIGHTEN_SCOPE, key, { ...record, commandOrigin: retained ? record.commandOrigin : dConfigCommandOrigin("D5") });
  if (!tightenCommands.isDurablyStored(TIGHTEN_SCOPE, key)) {
    if (!retained) tightenCommands.forget(TIGHTEN_SCOPE, key);
    throw new Error("浏览器存不下这次操作，没有提交。换一个窗口再试。");
  }
  try {
    await updateD5WithdrawalLimits(record.changes, record.expectedVersion, record.reason, record.operator, key, retry);
    tightenCommands.forget(TIGHTEN_SCOPE);
    return "done" as const;
  } catch (cause) {
    // 只有后端明确拒绝才丢号；读不懂、断开、本地出错都按结果未知留着（F03）。
    const rejected = isExplicitRejection(cause);
    if (rejected && !retained) tightenCommands.forget(TIGHTEN_SCOPE, key);
    if (rejected || isPermissionDenied(cause)) throw cause;
    return "unknown" as const;
  }
}
