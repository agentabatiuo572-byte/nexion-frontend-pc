"use client";

import { useEffect, useRef, useState } from "react";
import { adminAuthActivityAllowed, AdminAuthEpochChangedError } from "@/lib/admin/auth-lifecycle";
import { resetAdminSession } from "@/lib/admin/auth-session";
import { currentAdminOperator } from "@/lib/admin/current-operator";
import { eCommandRollbackConfirmed } from "@/lib/admin/e-command-investigation";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { fundCommandOrigin, fundCommandResult, type FundCommandOrigin } from "@/lib/admin/fund-command-investigation";
import { createL7Export, isLOutcomeUnknownError, type L7ReportInput } from "@/lib/admin/l-client";
import { l7Scope, parseL7Scope } from "@/lib/admin/l7-contract";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { isOriginalCommandOrigin, queryOriginalCommand } from "@/lib/admin/original-command-query";
import { isDeterministicRejection } from "@/lib/admin/outcome-classification";
import { createPendingMutationStore, isRetryExpired, RETRY_EXPIRED_TEXT, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { buildL7ExportConfirmReq, L7_EXPORT_COLUMNS_TEXT, L7_EXPORT_RECIPIENT } from "./l7-export";
import type { L7BodyState, L7ExportReceipt, L7PendingExport } from "./l7-types";
import type { LCtx } from "./types";

const EXPORT_SCOPE = "l7-export";
const ORIGIN = { originalMethod: "POST", originalPath: "/api/admin/bi/reports", readAuthority: "bi_l7_read" } as const;
type Command = PendingMutationRecord & {
  input: L7ReportInput;
  reason: string;
  operator: string;
  commandOrigin: FundCommandOrigin;
};

const commands = createPendingMutationStore<Command>({
  storageKey: "nexion-admin-l7-export-commands-v1",
  retainExpiredRecords: true,
  isValidRecord(record) {
    const { input, commandOrigin, operator, reason } = record;
    return record.fingerprint === EXPORT_SCOPE && !!input && typeof input === "object"
      && !!parseL7Scope(l7Scope(input)) && input.exportType === "CLIENT_DOWNLOADS"
      && input.piiLevel === "NONE" && input.maskPolicy === "NONE" && input.ticket === "L7-CLIENT-DOWNLOADS"
      && [input.timeRange, input.fields, input.recipient, operator, reason].every(value => typeof value === "string" && value.trim().length > 0)
      && !!commandOrigin && isOriginalCommandOrigin(commandOrigin, ORIGIN)
      && commandOrigin.originalAdminId === String(record.commandOwnerId);
  },
});

function canWrite(owner: string) {
  const { session, isAuthenticated } = useAdminAuth.getState();
  return isAuthenticated && adminAuthActivityAllowed() && String(session?.adminId) === owner
    && session?.authorities.includes("bi_l7_read") && session.authorities.includes("bi_l7_write");
}

export function useL7Export(ctx: LCtx, body: L7BodyState, refreshing: boolean, today: string) {
  const [pending, setPending] = useState<Command | null>(null);
  const [receipt, setReceipt] = useState<L7ExportReceipt | null>(null);
  const [checkStatus, setCheckStatus] = useState<L7PendingExport["checkStatus"]>();
  const [checkMessage, setCheckMessage] = useState<string>();
  const [checking, setChecking] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const busy = useRef(false);
  const draft = useRef<Command | null>(null);
  const source = body.kind === "ready" && !body.refreshFailed && !refreshing ? body.data : null;
  const latestSource = useRef(source);
  latestSource.current = source;

  useEffect(() => { setPending(commands.list()[0] ?? null); }, []);
  useEffect(() => {
    if (!pending || isRetryExpired(pending)) return;
    const timer = setTimeout(() => {
      setCheckStatus(undefined);
      setCheckMessage(RETRY_EXPIRED_TEXT);
    }, pending.expiresAt - Date.now());
    return () => clearTimeout(timer);
  }, [pending]);

  function complete(record: Command, id?: string) {
    commands.forget(EXPORT_SCOPE, record.commandKey);
    setPending(null);
    setCheckStatus(undefined);
    setCheckMessage(undefined);
    draft.current = null;
    const { granularity, from, to } = record.input;
    setReceipt({ id, granularity, from, to });
  }

  async function send(record: Command, replay: boolean) {
    const { input, reason, operator, commandKey, commandOrigin } = record;
    try {
      complete(record, await createL7Export(input, reason, operator, commandKey));
    } catch (error) {
      const failure = error as { status?: number; reasonCode?: string };
      const rejected = !isLOutcomeUnknownError(error) && !failure.reasonCode?.startsWith("IDEMPOTENCY_")
        && isDeterministicRejection(failure.status ?? 0);
      if (rejected && replay) {
        const message = displayAdminError(error);
        commands.markReplayRejected(EXPORT_SCOPE, commandKey, message);
        setCheckMessage(`重试被拒绝：${message} 请核对原操作。`);
      } else if (rejected) {
        commands.forget(EXPORT_SCOPE, commandKey);
      }
      if (String(useAdminAuth.getState().session?.adminId) === commandOrigin.originalAdminId) {
        setPending(commands.list()[0] ?? null);
      }
      if (failure.status === 403) {
        ctx.closeActionConfirm?.();
        announcePermissionDenied();
        return;
      }
      if (rejected && !replay) throw error;
    }
  }

  function openConfirm() {
    if (!ctx.canExport || !source || busy.current || commands.get(EXPORT_SCOPE)) return;
    const { granularity, from, to, timezone, website } = source;
    const input: L7ReportInput = {
      exportType: "CLIENT_DOWNLOADS", from, to, granularity,
      timeRange: "当前时间范围", fields: L7_EXPORT_COLUMNS_TEXT,
      piiLevel: "NONE", maskPolicy: "NONE", recipient: L7_EXPORT_RECIPIENT, ticket: "L7-CLIENT-DOWNLOADS",
    };
    const commandOrigin = fundCommandOrigin(ORIGIN.originalMethod, ORIGIN.originalPath, ORIGIN.readAuthority);
    if (!canWrite(commandOrigin.originalAdminId)) return;
    setReceipt(null);
    const confirm = buildL7ExportConfirmReq({
      granularity, from, to, timezone, includesToday: to === today, websiteUnavailable: website.status === "UNAVAILABLE",
      async onSubmit(reason) {
        if (!canWrite(commandOrigin.originalAdminId)) {
          announcePermissionDenied();
          return;
        }
        if (!latestSource.current || l7Scope(latestSource.current) !== l7Scope(input)) throw new Error("已应用的统计范围或读取状态有变化，请关闭后重新打开导出。");
        if (busy.current || commands.get(EXPORT_SCOPE)) throw new Error("请先查询原操作，再提交新的导出。");
        const operator = currentAdminOperator("");
        if (!operator) throw new Error("没有读取到操作者，暂时不能导出。");
        const commandKey = `l7-export-${crypto.randomUUID()}`;
        commands.remember(EXPORT_SCOPE, commandKey, { input, reason, operator, commandOrigin });
        const record = commands.list().find(item => item.commandKey === commandKey);
        if (!record || !commands.isDurablyStored(EXPORT_SCOPE, commandKey)) {
          commands.forget(EXPORT_SCOPE, commandKey);
          throw new Error("浏览器存不下这次操作，没有提交。换一个窗口再试。");
        }
        busy.current = true;
        try {
          await send(record, false);
        } finally {
          busy.current = false;
        }
      },
    });
    const original = draft.current;
    ctx.openActionConfirm({
      ...confirm,
      initialReason: original?.commandOrigin.originalAdminId === commandOrigin.originalAdminId
        && l7Scope(original.input) === l7Scope(input) ? original.reason : undefined,
    });
  }

  async function checkOriginal() {
    if (!pending || busy.current) return;
    busy.current = true;
    setChecking(true);
    setCheckStatus(undefined);
    setCheckMessage(undefined);
    try {
      const result = await queryOriginalCommand(pending, ORIGIN, pending.commandOrigin.originalAdminId);
      const verdict = fundCommandResult(result);
      if (verdict === "SUCCEEDED") {
        complete(pending);
      } else if (verdict === "REJECTED" || verdict === "NOT_EXECUTED" || eCommandRollbackConfirmed(result)) {
        commands.forget(EXPORT_SCOPE, pending.commandKey);
        draft.current = pending;
        setPending(null);
        ctx.toast("原操作没有生成文件。重新打开导出时会保留原理由，请核对后再提交。", "warn");
      } else if (result === null && isRetryExpired(pending)) {
        setCheckMessage(RETRY_EXPIRED_TEXT);
      } else if (result === null && !pending.replayRejection) {
        setCheckStatus("not-found");
        setCheckMessage("没有查到原操作记录。");
      } else {
        setCheckStatus("still-unknown");
        setCheckMessage(pending.replayRejection
          ? `重试被拒绝：${pending.replayRejection} 请到「操作记录与审批」核对。`
          : "原操作的结果仍未确认，请稍后再查询。");
      }
    } catch (error) {
      const status = (error as { status?: number })?.status;
      if (status === 401 || error instanceof AdminAuthEpochChangedError) resetAdminSession();
      if (status === 403) announcePermissionDenied({ silent: true });
      setCheckStatus("still-unknown");
      setCheckMessage(displayAdminReadError(error));
    } finally {
      setChecking(false);
      busy.current = false;
    }
  }

  async function retryOriginal() {
    if (!pending || busy.current || pending.replayRejection || checkStatus !== "not-found"
      || !canWrite(pending.commandOrigin.originalAdminId)) return;
    if (isRetryExpired(pending)) {
      setCheckStatus(undefined);
      setCheckMessage(RETRY_EXPIRED_TEXT);
      return;
    }
    if (!commands.isDurablyStored(EXPORT_SCOPE, pending.commandKey)) {
      setCheckStatus(undefined);
      setCheckMessage("浏览器里读不到这条记录，这次没有重发。请到「操作记录与审批」核对。");
      return;
    }
    busy.current = true;
    setRetrying(true);
    setCheckStatus(undefined);
    setCheckMessage(undefined);
    try {
      await send(pending, true);
    } finally {
      setRetrying(false);
      busy.current = false;
    }
  }

  const expired = pending && isRetryExpired(pending);
  const pendingExport: L7PendingExport | null = pending && {
    ...pending.input,
    commandKey: pending.commandKey,
    createdAt: pending.createdAt,
    reason: pending.reason,
    checkStatus: expired || pending.replayRejection ? undefined : checkStatus,
    checkMessage: checkMessage ?? (expired ? RETRY_EXPIRED_TEXT : pending.replayRejection),
  };
  return { openConfirm, pendingExport, receipt, checking, retrying, checkOriginal, retryOriginal, dismissReceipt: () => setReceipt(null) };
}
