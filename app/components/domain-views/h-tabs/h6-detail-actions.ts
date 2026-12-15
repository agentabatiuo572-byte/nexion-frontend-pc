"use client";

import { businessStamp } from "@/lib/admin/business-time";
import { displayAdminError } from "@/lib/admin/error-messages";
import {
  exportH6Codes, fetchH6BatchDetail, fetchH6Codes, requestH6Plaintext,
  retryH6Batch, voidH6Batch, voidH6Code,
} from "@/lib/admin/h-client";
import { explicitRejectionCode } from "@/lib/admin/explicit-rejection";
import { H6InvalidResponseError, type H6Batch } from "@/lib/admin/h6-contract";
import { isAdminAuthFailure } from "@/lib/admin/auth-session";
import { isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import {
  createPendingMutationStore, isRetryExpired, ORIGINAL_UNKNOWN_TEXT, RETRY_EXPIRED_TEXT,
  type PendingMutationRecord,
} from "@/lib/admin/pending-mutation-store";
import { fmtNum } from "@/lib/format";
import {
  batchTrialProductLabel, isPendingDirectWriteRetryable, isRecheckFailureCode, stripPlaintextSpaces,
  type H6DetailActionHandlers, type H6DirectWriteKind, type H6DirectWriteResult, type H6PendingDirectWrite,
} from "./h6-detail-helpers";

interface Original extends PendingMutationRecord {
  kind: H6DirectWriteKind;
  batchId: string;
  serial?: number;
  reason: string;
  productName: string | null;
  productNo: string | null;
}

const originals = createPendingMutationStore<Original>({
  storageKey: "nexion-h6-direct-writes",
  retainExpiredRecords: true,
  isValidRecord: r => typeof r.batchId === "string" && !!r.batchId && r.batchId === r.fingerprint
    && typeof r.reason === "string" && !!r.reason.trim()
    && (r.kind === "VOID_CODE" ? Number.isSafeInteger(r.serial) && Number(r.serial) > 0
      : (r.kind === "VOID_BATCH" || r.kind === "RETRY") && r.serial == null),
});

const REPLAY_REJECTION_REASONS: Readonly<Record<string, string>> = {
  GIFT_CODE_NOT_VOIDABLE: "当前状态不能作废",
  GIFT_CODE_SERIAL_NOT_FOUND: "找不到这个序号的礼品码",
  GIFT_CODE_BATCH_NOT_FOUND: "找不到这个礼品码批次",
  GIFT_CODE_BATCH_INCOMPLETE: "这一批还没有整批生成完成",
  GIFT_CODE_BATCH_NOT_FAILED: "这一批当前不是「生成失败」状态",
  GIFT_CODE_COVERAGE_BELOW_REDLINE: "当前兑付覆盖率低于红线",
  GIFT_CODE_COVERAGE_UNAVAILABLE: "兑付覆盖率暂时读不到",
};

function replayRejectionReason(
  code: string | undefined,
  record: Pick<Original, "productName" | "productNo">,
): string | undefined {
  if (!code) return undefined;
  if (code === "GIFT_CODE_OUT_OF_STOCK") {
    return `试用商品 ${batchTrialProductLabel(record)} 现在库存 0 件`;
  }
  if (code === "GIFT_CODE_PRODUCT_UNAVAILABLE") {
    return `试用商品「${batchTrialProductLabel(record)}」当前已停售或不可选`;
  }
  return REPLAY_REJECTION_REASONS[code] ?? displayAdminError(code);
}

function pendingFor(record: Original): H6PendingDirectWrite {
  const { commandKey, kind, batchId, serial, createdAt, expiresAt, replayRejection } = record;
  const actionLabel = { RETRY: "重试生成", VOID_BATCH: "整批作废", VOID_CODE: "作废这张码" }[kind];
  const target = serial == null ? batchId : `${batchId} · 序号\u00A0${fmtNum(serial)}`;
  const rejection = replayRejectionReason(replayRejection, record);
  return {
    commandKey, kind, batchId, serial, actionLabel, expiresAt,
    submittedAt: new Date(createdAt).toISOString(),
    summary: `${businessStamp(createdAt)} · ${target} · ${actionLabel}。`,
    replayRejection: rejection,
  };
}

export function restoreH6Pending() {
  return originals.list().map(pendingFor);
}

export function h6Failure(error: unknown) {
  return (error instanceof Error ? error : {}) as {
    status?: number; apiCode?: number; reasonCode?: string; bodyUnreadable?: boolean; unknownOutcome?: boolean;
  };
}

export function h6Denied(error: unknown) {
  const { status, apiCode, reasonCode } = h6Failure(error);
  return isAdminAuthFailure(status ?? 0, reasonCode) || status === 403 || apiCode === 401 || apiCode === 403
    || isPermissionDenied(error) || reasonCode === "GIFT_CODE_FORBIDDEN" || reasonCode === "GIFT_CODE_SUPER_ADMIN_REQUIRED";
}

// B294 GiftCodeOperations.mutate 改状态前先做资金复检，读不出覆盖率时 503 拒绝、不写入，这一个 503 可以确定没执行。
const H6_REJECTED_BEFORE_WRITE_503 = "GIFT_CODE_COVERAGE_UNAVAILABLE";

// B294 的 ApiResult.code 与 HTTP 错误状态一致。矛盾回包、权限和同键冲突都不能证明原命令没有执行。
export function h6Rejection(error: unknown) {
  const { status, apiCode, bodyUnreadable, reasonCode } = h6Failure(error);
  if (status === 503 && apiCode === 503 && !bodyUnreadable && reasonCode === H6_REJECTED_BEFORE_WRITE_503) return reasonCode;
  if (!status || status >= 500 || status !== apiCode || bodyUnreadable || h6Denied(error)) return;
  const code = explicitRejectionCode(error);
  if (code && code !== "GIFT_CODE_REQUEST_CONFLICT" && code.trim()) return code;
}

function originalFor(pending: Pick<H6PendingDirectWrite, "batchId" | "commandKey">) {
  const record = originals.list().find(r => r.commandKey === pending.commandKey && r.batchId === pending.batchId);
  if (!record) throw new Error("COMMAND_INVESTIGATION_FORBIDDEN");
  return record;
}

function recordedTime(value: string | null) {
  return value && Number.isFinite(Date.parse(value)) ? value : "—";
}

async function execute(record: Original, replay: boolean): Promise<H6DirectWriteResult> {
  const { batchId, kind, reason, commandKey } = record;
  try {
    let summary: string;
    let recordedAt: string | null;
    if (kind === "RETRY") {
      const result = await retryH6Batch(batchId, { reason }, commandKey);
      recordedAt = result.recordedAt;
      summary = `已重新发起补生成 ${fmtNum(result.rows)} 张。`;
    } else if (kind === "VOID_BATCH") {
      const result = await voidH6Batch(batchId, { reason }, commandKey);
      recordedAt = result.recordedAt;
      summary = result.stopped === 0
        ? `${fmtNum(result.voided)} 张未领码已作废；已领取的奖励不收回。`
        : `已生成的 ${fmtNum(result.voided)} 张全部作废，剩余 ${fmtNum(result.stopped)} 张停止生成。`;
    } else {
      const result = await voidH6Code(batchId, record.serial!, { reason }, commandKey);
      recordedAt = result.recordedAt;
      summary = `序号\u00A0${fmtNum(result.serial)} 已作废，当前状态：已作废。`;
    }
    originals.forget(batchId, commandKey);
    return { status: "ok", recordedAt: recordedTime(recordedAt), summary };
  } catch (error) {
    const reasonCode = h6Rejection(error);
    if (!reasonCode) return { status: "unknown", pending: pendingFor(record), refusal: error };
    if (replay) {
      // OP-93(8)：明确拒绝后仍要人工核实才能解除。
      originals.markReplayRejected(batchId, commandKey, reasonCode);
      return { status: "unknown", pending: pendingFor({ ...record, replayRejection: reasonCode }) };
    }
    originals.forget(batchId, commandKey);
    if (kind === "RETRY" && isRecheckFailureCode(reasonCode)) return { status: "blocked", reasonCode };
    throw error;
  }
}

async function submit(kind: H6DirectWriteKind, { batch, reason }: { batch: H6Batch; reason: string }, serial?: number): Promise<H6DirectWriteResult> {
  const { batchId, productNo, productName } = batch;
  if (originals.get(batchId)) return { status: "error", message: ORIGINAL_UNKNOWN_TEXT };
  const commandKey = crypto.randomUUID();
  originals.remember(batchId, commandKey, { kind, batchId, serial, reason, productNo, productName });
  if (!originals.isDurablyStored(batchId, commandKey)) {
    originals.forget(batchId, commandKey);
    return { status: "error", message: displayAdminError("H8_REQUEST_STORAGE_UNAVAILABLE") };
  }
  return execute(originalFor({ batchId, commandKey }), false);
}

export const h6DetailActions: H6DetailActionHandlers = {
  async onViewPlaintext({ batch, code, reason }) {
    const result = await requestH6Plaintext(batch.batchId, code.serial, { purpose: "VIEW", reason }, crypto.randomUUID());
    return { code: result.code, recordedAt: recordedTime(result.recordedAt) };
  },
  async onCopyPlaintext({ batch, code, reason }) {
    const result = await requestH6Plaintext(batch.batchId, code.serial, { purpose: "COPY", reason }, crypto.randomUUID());
    try {
      await navigator.clipboard.writeText(stripPlaintextSpaces(result.code));
    } catch {
      throw Object.assign(new Error("复制失败，请手动复制"), { delivered: true });
    }
    return { recordedAt: recordedTime(result.recordedAt) };
  },
  async onExportCodes({ batch, segment, mode, reason, rangeStart, rangeEnd, rows }) {
    const file = await exportH6Codes(batch.batchId, { segment, mode, reason }, crypto.randomUUID());
    const expectedRange = `${rangeStart}-${rangeEnd}`;
    if (file.mode !== mode || file.range !== expectedRange) {
      return {
        status: "header_mismatch", expectedMode: mode, expectedRange, actualMode: file.mode,
        actualRange: file.range, missingHeader: !file.mode || !file.range,
      };
    }
    const link = document.createElement("a");
    link.download = `gift-codes-${file.range}.csv`;
    link.href = URL.createObjectURL(new Blob([file.bytes], { type: "text/csv;charset=UTF-8" }));
    try {
      link.click();
    } finally {
      setTimeout(() => URL.revokeObjectURL(link.href), 0);
    }
    return { status: "ok", mode, rangeStart, rangeEnd, rows, recordedAt: recordedTime(file.recordedAt) };
  },
  onVoidBatch: req => submit("VOID_BATCH", req),
  onVoidCode: req => submit("VOID_CODE", req, req.code.serial),
  onRetryBatch: req => submit("RETRY", req),
  async onVerifyPendingDirectWrite(pending) {
    // B294 没有按键的只读回执入口。核对原记录指定的对象，不能把动作消失本身当作成功。
    const record = originalFor(pending);
    const batch = await fetchH6BatchDetail(record.batchId);
    let actions: H6PendingDirectWrite["verifiedActions"] = batch.actions;
    let applied: boolean;
    if (record.kind === "VOID_CODE") {
      const serial = record.serial!;
      const { items } = await fetchH6Codes(record.batchId, { fromSerial: serial, limit: 1 });
      if (items.length !== 1 || items[0].serial !== serial) throw new H6InvalidResponseError();
      applied = items[0].state === "VOIDED" && !items[0].actions.includes("VOID");
      actions = items[0].state === "UNCLAIMED" ? items[0].actions : [];
    } else if (record.kind === "VOID_BATCH") {
      applied = batch.state === "VOIDED" && !batch.actions.includes("VOID");
    } else {
      applied = !batch.actions.includes("RETRY") && (batch.state === "GENERATING"
        || (batch.generated === batch.total && ["ACTIVE", "EXPIRED", "VOIDED"].includes(batch.state)));
    }
    if (applied) originals.forget(record.batchId, record.commandKey);
    return { applied, actions };
  },
  async onRetryPendingDirectWrite(pending, access) {
    const record = originalFor(pending);
    if (!isPendingDirectWriteRetryable(pending, access) || record.replayRejection || isRetryExpired(record)
      || !originals.isDurablyStored(record.batchId, record.commandKey)) {
      return { status: "error", message: isRetryExpired(record) ? RETRY_EXPIRED_TEXT : ORIGINAL_UNKNOWN_TEXT };
    }
    return execute(record, true);
  },
  onReleasePendingDirectWrite(pending) {
    const record = originalFor(pending);
    if (!record.replayRejection) return false;
    originals.forget(record.batchId, record.commandKey);
    return true;
  },
};
