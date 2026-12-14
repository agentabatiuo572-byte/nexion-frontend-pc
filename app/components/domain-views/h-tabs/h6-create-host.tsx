"use client";

import { useCallback, useMemo, useState } from "react";
import {
  A2ProposalReceiptIncompleteError,
  a2H6Status,
  createA2CommandKey,
  fetchA2ProposalByKey,
} from "@/lib/admin/a2-client";
import { isH6ProposalId } from "@/lib/admin/a2-policy";
import { ADMIN_ERROR_MESSAGES, displayAdminReadError } from "@/lib/admin/error-messages";
import { createH6Batch } from "@/lib/admin/h-client";
import { H6_OPERATION_CODE, H6InvalidResponseError, type H6Batch, type H6CreateRequest } from "@/lib/admin/h6-contract";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import {
  createPendingMutationStore,
  isRetryExpired,
  type PendingMutationRecord,
} from "@/lib/admin/pending-mutation-store";
import { fmtNum } from "@/lib/format";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { useVerifiedRelease } from "../verified-release";
import type { H6ListHooks } from "./h6-gift-codes";
import { H6GiftCodesWorkspace } from "./h6-detail-controller";
import {
  H6CreateBanner,
  H6_CREATE_PENDING_LOCK_REASON,
  type H6CreateBannerState,
} from "./h6-create-banners";
import { H6CreateDrawer, type H6CreateSubmitPayload } from "./h6-create-drawer";
import type { H6Ctx } from "./types";

type PendingCreate = PendingMutationRecord & { body: H6CreateRequest; summary: string };

// H6 PRD §14：同一发起人只锁新建。过期后仍可按原键查询，不重发建批。
const pending = createPendingMutationStore<PendingCreate>({
  storageKey: "nexion-admin-h6-pending-create",
  retainExpiredRecords: true,
  isValidRecord: row => row.fingerprint === H6_OPERATION_CODE && typeof row.summary === "string" && !!row.summary,
});

// 查原操作被拒（403）后外壳会重读权限并重挂本页，组件状态会丢；按原键记在本标签页内存里，重挂后横幅仍说明没有权限查。
const forbiddenQueries = new Map<string, string>();

function unknownBanner(record: PendingCreate) {
  return {
    kind: "unknown" as const,
    commandKey: record.commandKey,
    summary: record.summary,
    submittedAt: record.createdAt,
    queryError: forbiddenQueries.get(record.commandKey) ?? null,
  };
}

// 建批专用（R04）：异参冲突说明这次没提交，旧单要运营自己到 A2 核对，不按通用冲突句提示「查询原操作」。
const H6_CREATE_CONFLICT_TEXT = "这个操作编号之前提交过不同的内容，这次没有提交。请到「操作记录与审批」核对你提交过的礼品码审批单，再决定是否新建。";

function createFailure(error: unknown) {
  if (!(error instanceof Error)) return "unknown";
  const { status, apiCode, reasonCode, bodyUnreadable, unknownOutcome } = error as Error & {
    status?: number;
    apiCode?: number;
    reasonCode?: string;
    bodyUnreadable?: boolean;
    unknownOutcome?: boolean;
  };
  // 兼容 2xx 包业务错误。HTTP 错误与正文矛盾时，不能按其中一方清掉原键。
  if (bodyUnreadable || unknownOutcome || typeof status !== "number" || typeof apiCode !== "number"
    || !Number.isInteger(apiCode) || apiCode < 400 || apiCode >= 500
    || (status !== apiCode && !(status >= 200 && status < 300))) return "unknown";
  if (apiCode === 401) return "unauthorized";
  if (apiCode === 403 || isPermissionDenied(error)) return "forbidden";
  // H6 建批专例：A2 明确拒绝这次不同的内容，不能把原键对应的旧审批单当成本次提交。
  if (apiCode === 409 && reasonCode === "IDEMPOTENCY_KEY_PAYLOAD_MISMATCH") return "conflict";
  if (reasonCode === "OPERATION_RESULT_UNKNOWN") return "unknown";
  return isExplicitRejection(status === apiCode ? error : { status: apiCode, reasonCode }) ? "rejected" : "unknown";
}

/** H6「礼品码」建批宿主：将新建批次抽屉、提交审批确认框与顶部结果/未知横幅接到列表页的 H6ListHooks。 */
export function H6CreateHost({
  ctx,
  hooks,
}: {
  ctx: H6Ctx;
  /** 外部（如并行的批次详情模块）可透传其余 hooks，与建批槽位合并。 */
  hooks?: H6ListHooks;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [banner, setBanner] = useState<H6CreateBannerState | null>(() => {
    const [record] = pending.list();
    return record ? unknownBanner(record) : null;
  });
  const [refreshToken, setRefreshToken] = useState(0);
  const release = useVerifiedRelease(ctx.toast);

  const isCreateUnknown = banner?.kind === "unknown" || banner?.kind === "unknown-miss";
  const createPendingReason =
    hooks?.createPendingReason ?? (isCreateUnknown ? H6_CREATE_PENDING_LOCK_REASON : null);

  const handleOpenCreate = useCallback(() => {
    if (!ctx.access.create || createPendingReason) return;
    setCreateOpen(true);
  }, [ctx.access.create, createPendingReason]);

  const handleSubmitBatch = useCallback(
    async ({ values, reason, valuation }: H6CreateSubmitPayload) => {
      if (pending.get(H6_OPERATION_CODE)) throw new Error(H6_CREATE_PENDING_LOCK_REASON);
      const commandKey = createA2CommandKey("h6-create");
      const body = { values, reason };
      const summary = `${valuation.perCodeSummary} × ${fmtNum(values.total)} 张`;
      pending.remember(H6_OPERATION_CODE, commandKey, { body, summary });
      const [record] = pending.list();
      if (record?.commandKey !== commandKey || !pending.isDurablyStored(H6_OPERATION_CODE, commandKey)) {
        pending.forget(H6_OPERATION_CODE, commandKey);
        throw new Error(ADMIN_ERROR_MESSAGES.H7_REQUEST_STORAGE_UNAVAILABLE);
      }

      try {
        const receipt = await createH6Batch(body, commandKey);
        if (!isH6ProposalId(receipt.proposalId)) throw new H6InvalidResponseError();
        pending.forget(H6_OPERATION_CODE, commandKey);
        setBanner({ kind: "submitted", ...receipt, batchState: "PENDING" });
        setRefreshToken(value => value + 1);
      } catch (cause) {
        const failure = createFailure(cause);
        if (failure === "rejected" || failure === "conflict") {
          pending.forget(H6_OPERATION_CODE, commandKey);
          if (failure === "conflict") throw new Error(H6_CREATE_CONFLICT_TEXT);
          throw cause;
        }
        setBanner(unknownBanner(record));
        if (failure === "unauthorized") useAdminAuth.getState().signOut();
        if (failure === "forbidden") announcePermissionDenied("GIFT_CODE_FORBIDDEN");
      }
      setCreateOpen(false);
    },
    [],
  );

  const handleQueryOriginal = useCallback(
    async (commandKey: string) => {
      const [record] = pending.list();
      if (record?.commandKey !== commandKey) return;
      // 先清掉上次的没权限说明再取横幅底稿，这次查到、查无或别的错误都不带旧说明。
      forbiddenQueries.delete(commandKey);
      const original = unknownBanner(record);
      const expired = isRetryExpired(record);
      setBanner(current => current?.kind === "unknown-miss"
        ? { ...current, querying: true, queryError: null }
        : { ...original, querying: true });
      try {
        const ticket = await fetchA2ProposalByKey(commandKey, true, "metadata");
        if (!ticket) {
          // 只有过期后发起的查询明确返回 A2_PROPOSAL_NOT_FOUND 才允许核实解除。
          setBanner({ ...original, kind: "unknown-miss", checkedAt: Date.now(), expired });
          return;
        }
        const batch = ticket.giftCodeBatch;
        if (!ticket.mine || ticket.operationCode !== H6_OPERATION_CODE || !batch
          || batch.makerId !== record.commandOwnerId || batch.batchId !== ticket.obj
          || batch.proposalId !== ticket.id || a2H6Status(batch) !== ticket.status) {
          throw new A2ProposalReceiptIncompleteError();
        }
        pending.forget(record.fingerprint, commandKey);
        setBanner({
          kind: "unknown-found", commandKey, submittedAt: record.createdAt,
          batchId: batch.batchId, proposalId: ticket.id, batchState: batch.state,
        });
        setRefreshToken(value => value + 1);
      } catch (error) {
        const forbidden = error instanceof Error && "status" in error && error.status === 403;
        if (forbidden) forbiddenQueries.set(commandKey, ADMIN_ERROR_MESSAGES.A2_PROPOSAL_READ_FORBIDDEN);
        setBanner({ ...original, queryError: forbidden
          ? ADMIN_ERROR_MESSAGES.A2_PROPOSAL_READ_FORBIDDEN
          : displayAdminReadError(error) });
        if (forbidden) announcePermissionDenied({ silent: true });
      }
    },
    [],
  );

  // OP-153：超过 24 小时且明确查无后打开核实弹窗，勾选「我已核实原操作的结果」才解除本标签页记录（不重发）。
  const handleRequestRelease = useCallback(
    (item: Extract<H6CreateBannerState, { kind: "unknown-miss" }>) => {
      if (!item.expired || item.querying) return;
      release.ask({
        operation: "提交新批次审批",
        targetLabel: "批次内容",
        target: item.summary,
        expiredNotFound: true,
        createdAt: item.submittedAt,
        getSnapshot: () => pending.list().find(row => row.commandKey === item.commandKey && isRetryExpired(row))?.commandKey,
        release: () => {
          pending.forget(H6_OPERATION_CODE, item.commandKey);
          if (pending.get(H6_OPERATION_CODE)) return false;
          setBanner(null);
          return true;
        },
      });
    },
    [release],
  );

  const handleBatchesLoaded = useCallback((items: readonly H6Batch[]) => {
    setBanner(current => {
      if (current?.kind !== "submitted" && current?.kind !== "unknown-found") return current;
      const batch = items.find(item => item.batchId === current.batchId && item.proposalId === current.proposalId);
      return batch && batch.state !== current.batchState ? { ...current, batchState: batch.state } : current;
    });
  }, []);

  const highlightedBatchId =
    hooks?.selectedBatchId
    ?? (banner && (banner.kind === "submitted" || banner.kind === "unknown-found")
      ? banner.batchId
      : null);

  const topNotice = useMemo(() => {
    if (hooks?.topNotice) return hooks.topNotice;
    if (!banner) return undefined;
    return (
      <H6CreateBanner
        banner={banner}
        onQueryOriginal={handleQueryOriginal}
        onRequestRelease={handleRequestRelease}
        onDismiss={
          banner.kind === "submitted" || banner.kind === "unknown-found"
            ? () => setBanner(null)
            : undefined
        }
      />
    );
  }, [hooks?.topNotice, banner, handleQueryOriginal, handleRequestRelease]);

  const mergedHooks: H6ListHooks = {
    ...hooks,
    onOpenCreate: hooks?.onOpenCreate ?? handleOpenCreate,
    createPendingReason,
    topNotice,
    selectedBatchId: highlightedBatchId,
    batchRefreshToken: refreshToken,
    onBatchesLoaded: handleBatchesLoaded,
  };

  return (
    <>
      <H6GiftCodesWorkspace ctx={ctx} externalHooks={mergedHooks} />
      <H6CreateDrawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        ctx={ctx}
        onSubmitBatch={handleSubmitBatch}
      />
      {release.dialog}
    </>
  );
}
