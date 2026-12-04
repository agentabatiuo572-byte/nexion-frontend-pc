import { DOutcomeUnknownError } from "./d-client";
import { isExplicitRejection } from "./explicit-rejection";
import { isPermissionDenied } from "./operation-confirm-error";
import { updatePayoutVndConfig } from "./payout-vnd-client";
import { createPendingMutationStore, type PendingMutationRecord } from "./pending-mutation-store";
import { dConfigCommandOrigin, isDConfigCommandOrigin, queryDConfigCommand } from "./d-config-command-investigation";
import type { FundCommandOrigin, FundCommandEvidence } from "./fund-command-investigation";
import { rememberWithdrawalProcessing, type WithdrawalReplayObservation } from "./withdrawal-config-approval";
import { PAYOUT_VND_FIELDS, type PayoutVndValues } from "./payout-vnd-contract";

const KEYS = Object.keys(PAYOUT_VND_FIELDS) as (keyof PayoutVndValues)[];

/** 直接保存的原操作：结果未知时原样保存，重试只能发这一份（OP-92、OP-94）。 */
type DirectCommand = { values: PayoutVndValues; expectedVersion: number; reason: string; forceInverted: boolean };
export type DirectRecord = PendingMutationRecord & WithdrawalReplayObservation & DirectCommand & { commandOrigin?: FundCommandOrigin };
export const DIRECT_SCOPE = "config";

export const directCommands = createPendingMutationStore<DirectRecord>({
  storageKey: "nexion-admin-d7-payout-config-commands-v1",
  // 过了 24 小时不能再用原号重试，但记录和修改入口的锁都留着，到操作记录核对（OP-96）。
  retainExpiredRecords: true,
  isValidRecord: (record) => typeof record.reason === "string" && record.reason.length > 0
    && Number.isSafeInteger(record.expectedVersion) && typeof record.forceInverted === "boolean"
    && !!record.values && KEYS.every((key) => typeof record.values[key] === "number" && Number.isFinite(record.values[key]))
    && isDConfigCommandOrigin(record.commandOrigin, "D7"),
});

export async function queryD7DirectCommand(record: DirectRecord, evidence?: FundCommandEvidence) {
  const saved = directCommands.list().find(row => row.commandKey === record.commandKey);
  if (!saved) throw new Error("INVESTIGATION_ORIGINAL_NOT_FOUND_REMAINS_LOCKED");
  const result = await queryDConfigCommand(saved, "D7", evidence);
  if (result.settled) directCommands.forget(saved.fingerprint, saved.commandKey);
  else rememberWithdrawalProcessing(directCommands, saved, result.receipt);
  return result;
}

function newCommandKey() {
  const uuid = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return `d7-config-${uuid.replaceAll("-", "").slice(0, 16)}`;
}

export async function sendD7Config({ values, expectedVersion, reason, forceInverted }: DirectCommand) {
  if (directCommands.get(DIRECT_SCOPE)) throw new Error("上一次提交的结果未知，处理完再改");
  const key = newCommandKey();
  directCommands.remember(DIRECT_SCOPE, key, { values, expectedVersion, reason, forceInverted, commandOrigin: dConfigCommandOrigin("D7") });
  if (!directCommands.isDurablyStored(DIRECT_SCOPE, key)) {
    directCommands.forget(DIRECT_SCOPE, key);
    throw new Error("浏览器存不下这次操作，没有提交。换一个窗口再试。");
  }
  try {
    await updatePayoutVndConfig(values, expectedVersion, reason, forceInverted, key);
    directCommands.forget(DIRECT_SCOPE, key);
  } catch (cause) {
    const rejected = isExplicitRejection(cause);
    if (rejected) directCommands.forget(DIRECT_SCOPE, key);
    if (rejected || isPermissionDenied(cause)) throw cause;
    throw new DOutcomeUnknownError(key);
  }
}
