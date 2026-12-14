"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Notice } from "@/app/components/rd";
import { businessClock } from "@/lib/admin/business-time";
import { isAdminAuthFailure, resetAdminSession } from "@/lib/admin/auth-session";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { ORIGINAL_UNKNOWN_TEXT } from "@/lib/admin/pending-mutation-store";
import { h6DetailActions, h6Denied, h6Failure, h6Rejection, restoreH6Pending } from "./h6-detail-actions";
import { H6_AUDIT_UNAVAILABLE, type H6Batch, type H6Code } from "@/lib/admin/h6-contract";
import { fmtNum } from "@/lib/format";
import H6GiftCodes from "./h6-gift-codes";
import type { H6ListHooks } from "./h6-display";
import {
  computeExportSegments,
  exportModeLabel,
  isPendingDirectWriteRetryable,
  type H6DirectWriteResult,
  type H6DirectWriteKind,
  type H6ExportMode,
  type H6PendingDirectWrite,
} from "./h6-detail-helpers";
import {
  H6DetailDrawer,
  H6PendingDirectWriteBanner,
  type H6DrawerNotice,
} from "./h6-detail-drawer";
import { H6DetailModals, type H6ActiveModal } from "./h6-detail-modals";
import type { H6Ctx } from "./types";

type H6PageBanner =
  | { kind: "voided" | "void-code"; batchId: string; summary: string; recordedAt: string }
  | { kind: "retried"; batchId: string; summary: string; recordedAt: string }
  | { kind: "exported"; batchId: string; mode: H6ExportMode; rangeStart: number; rangeEnd: number; rows: number; recordedAt: string };

function formatBannerClock(raw: string): string {
  const ts = Date.parse(raw);
  return Number.isFinite(ts) ? businessClock(ts) : raw;
}

export interface H6GiftCodesWorkspaceProps {
  ctx: H6Ctx;
  /** 新建批次外壳（H6CreateHost）传入的 hooks：建批入口、建批结果横幅、新批次高亮。 */
  externalHooks?: H6ListHooks;
}

export function H6GiftCodesWorkspace({
  ctx,
  externalHooks,
}: H6GiftCodesWorkspaceProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [seedBatch, setSeedBatch] = useState<H6Batch | null>(null);
  const [pageItems, setPageItems] = useState<readonly H6Batch[]>([]);
  const [listLoading, setListLoading] = useState(false);

  const [revealedCodes, setRevealedCodes] = useState<Record<number, string>>({});
  const [highlightedSerial, setHighlightedSerial] = useState<number | null>(null);
  const [drawerNotice, setDrawerNotice] = useState<H6DrawerNotice | null>(null);
  const [pageBanner, setPageBanner] = useState<H6PageBanner | null>(null);
  const [pendingWrites, setPendingWrites] = useState(restoreH6Pending);
  const pendingDirectWrite = pendingWrites.find(item => item.batchId === activeBatchId) ?? null;
  const [closeAfterVoid, setCloseAfterVoid] = useState(false);
  const currentBatch = useRef<string | null>(null);
  const [releaseTarget, setReleaseTarget] = useState<H6PendingDirectWrite | null>(null);
  const [modal, setModal] = useState<H6ActiveModal | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const topNoticeRef = useRef<HTMLDivElement>(null);

  // 打开页面期间越过 24 小时也要收起重放入口，不删除原记录。
  useEffect(() => {
    const now = Date.now();
    const next = Math.min(...pendingWrites.map(p => p.expiresAt).filter(t => t > now));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => setPendingWrites(prev => [...prev]), next - now);
    return () => window.clearTimeout(timer);
  }, [pendingWrites]);

  // 作废/重试/导出产生页级提示条后，若列表曾向下滚过，自动滚回可见位置以免遗漏结果反馈
  useEffect(() => {
    if (!pageBanner) return;
    topNoticeRef.current?.scrollIntoView({ block: "nearest" });
  }, [pageBanner]);

  const clearTransientDrawerState = useCallback(() => {
    setRevealedCodes({});
    setHighlightedSerial(null);
    setDrawerNotice(null);
  }, []);

  const handleOpenDetail = useCallback((batch: H6Batch, items: readonly H6Batch[]) => {
    clearTransientDrawerState();
    setPageItems(items);
    currentBatch.current = batch.batchId;
    setCloseAfterVoid(false);
    setSeedBatch(batch);
    setActiveBatchId(batch.batchId);
    setDrawerOpen(true);
  }, [clearTransientDrawerState]);

  const handleSelectBatch = useCallback((batch: H6Batch) => {
    clearTransientDrawerState();
    currentBatch.current = batch.batchId;
    setCloseAfterVoid(false);
    setSeedBatch(batch);
    setActiveBatchId(batch.batchId);
  }, [clearTransientDrawerState]);

  const handleCloseDrawer = useCallback(() => {
    clearTransientDrawerState();
    currentBatch.current = null;
    setCloseAfterVoid(false);
    setDrawerOpen(false);
    setActiveBatchId(null);
    setSeedBatch(null);
  }, [clearTransientDrawerState]);

  const handleHidePlaintext = useCallback((serial: number) => {
    setRevealedCodes((prev) => {
      if (!(serial in prev)) return prev;
      const next = { ...prev };
      delete next[serial];
      return next;
    });
    setHighlightedSerial((prev) => (prev === serial ? null : prev));
    setDrawerNotice((prev) => (prev?.kind === "shown" && prev.serial === serial ? null : prev));
  }, []);

  const handleOpenViewCode = useCallback((batch: H6Batch, code: H6Code) => {
    setModal({ kind: "view", batch, code });
  }, []);

  const handleOpenCopyCode = useCallback((batch: H6Batch, code: H6Code) => {
    setModal({ kind: "copy", batch, code });
  }, []);

  const handleOpenVoidCode = useCallback((batch: H6Batch, code: H6Code) => {
    setModal({ kind: "void-code", batch, code });
  }, []);

  const handleOpenExport = useCallback((batch: H6Batch) => {
    setModal({
      kind: "export",
      batch,
      mode: "FULL",
      segment: 1,
      attemptSeq: 1,
      mismatch: null,
      error: null,
    });
  }, []);

  const handleOpenVoidBatch = useCallback((batch: H6Batch) => {
    setModal({ kind: "void-batch", batch, error: null });
  }, []);

  const handleOpenRetry = useCallback((batch: H6Batch) => {
    setModal({ kind: "retry", batch, blocked: null, error: null });
  }, []);

  const handleChangeExportMode = useCallback((mode: H6ExportMode) => {
    setModal((prev) => (prev?.kind === "export" ? { ...prev, mode, mismatch: null, error: null } : prev));
  }, []);

  const handleChangeExportSegment = useCallback((segment: number) => {
    setModal((prev) => (prev?.kind === "export" ? { ...prev, segment, mismatch: null, error: null } : prev));
  }, []);

  const handleSwapRetryToVoidBatch = useCallback((batch: H6Batch) => {
    setModal({ kind: "void-batch", batch, error: null });
  }, []);

  const updatePending = useCallback((pending: H6PendingDirectWrite) => {
    setPendingWrites(prev => [...prev.filter(item => item.commandKey !== pending.commandKey), pending]);
  }, []);

  const forgetPending = useCallback((pending: H6PendingDirectWrite) => {
    setPendingWrites(prev => prev.filter(item => item.commandKey !== pending.commandKey));
  }, []);

  const handleDenial = useCallback((error: unknown) => {
    if (!h6Denied(error)) return false;
    const { status, reasonCode } = h6Failure(error);
    clearTransientDrawerState();
    setModal(null);
    announcePermissionDenied(reasonCode ? displayAdminError(error) : undefined);
    if (isAdminAuthFailure(status ?? 0, reasonCode)) resetAdminSession();
    return true;
  }, [clearTransientDrawerState]);

  const handleBatchPage = useCallback((items: readonly H6Batch[] | null, loading: boolean) => {
    setListLoading(loading);
    if (loading) return;
    setPageItems(items ?? []);
    // 抽屉内用详情和目标序号，页级的整批操作用最新列表行。读列表不能代替首次主动核对。
    const activeId = currentBatch.current;
    setPendingWrites(prev => prev.map(p => {
      if (p.batchId === activeId || p.kind === "VOID_CODE" || p.verifiedActions === undefined) return p;
      const row = items?.find(item => item.batchId === p.batchId);
      if (items && !row) return p;
      return { ...p, verifiedActions: row?.actions ?? null };
    }));
  }, []);

  const handleDetailRead = useCallback((id: string, batch: H6Batch | null) => {
    setPendingWrites(prev => prev.map(p => {
      if (p.batchId !== id || p.verifiedActions === undefined) return p;
      if (p.kind === "VOID_CODE") return { ...p, detailUnavailable: batch?.state !== "ACTIVE" };
      return { ...p, verifiedActions: batch?.actions ?? null };
    }));
  }, []);

  const handleCodesRead = useCallback((id: string, from: number, limit: number, rows: H6Code[] | null) => {
    setPendingWrites(prev => prev.map(p => {
      if (p.batchId !== id || p.verifiedActions === undefined || p.kind !== "VOID_CODE"
        || p.serial == null || p.serial < from || p.serial >= from + limit) return p;
      const row = rows?.find(item => item.serial === p.serial);
      return { ...p, verifiedActions: row?.state === "UNCLAIMED" ? row.actions : null };
    }));
  }, []);

  const recordSuccess = useCallback((
    kind: H6DirectWriteKind, batchId: string, serial: number | undefined,
    result: Extract<H6DirectWriteResult, { status: "ok" }>,
  ) => {
    const { recordedAt, summary } = result;
    const banner = kind === "VOID_CODE" ? "void-code" : kind === "VOID_BATCH" ? "voided" : "retried";
    setPageBanner({ kind: banner, batchId, summary, recordedAt });
    if (currentBatch.current === batchId) {
      if (kind === "VOID_CODE" && serial != null) {
        setHighlightedSerial(serial);
        setDrawerNotice({ kind: "void-code-done", summary, recordedAt });
      }
      if (kind === "VOID_BATCH") setCloseAfterVoid(true);
    }
    setRefreshToken(n => n + 1);
  }, []);

  const handleSubmitModal = useCallback(async (active: H6ActiveModal, reason: string) => {
    const { batch } = active;
    const { batchId } = batch;
    if (pendingWrites.some(item => item.batchId === batchId)) throw new Error(ORIGINAL_UNKNOWN_TEXT);
    const action = { view: "VIEW", copy: "COPY", export: "EXPORT", retry: "RETRY", "void-code": "VOID", "void-batch": "VOID" } as const;
    if (!ctx.access.action(action[active.kind], "code" in active ? active.code.actions : batch.actions).enabled) {
      handleDenial(Object.assign(new Error("GIFT_CODE_FORBIDDEN"), { status: 403 }));
      return;
    }
    try {
      if (active.kind === "view" || active.kind === "copy") {
        const { code } = active;
        const req = { batch, code, reason };
        if (active.kind === "view") {
          const result = await h6DetailActions.onViewPlaintext(req);
          if (currentBatch.current !== batchId) return;
          setRevealedCodes(prev => ({ ...prev, [code.serial]: result.code }));
          setHighlightedSerial(code.serial);
          setDrawerNotice({ kind: "shown", serial: code.serial, recordedAt: result.recordedAt });
        } else {
          const result = await h6DetailActions.onCopyPlaintext(req);
          if (currentBatch.current !== batchId) return;
          setDrawerNotice({ kind: "copied", serial: code.serial, recordedAt: result.recordedAt });
        }
      } else if (active.kind === "export") {
        const seg = computeExportSegments(batch.generated).find(s => s.segment === active.segment);
        if (!seg) throw new Error("GIFT_CODE_EXPORT_INVALID");
        const result = await h6DetailActions.onExportCodes({
          batch, mode: active.mode, segment: seg.segment, rangeStart: seg.start, rangeEnd: seg.end, rows: seg.rows, reason,
        });
        if (result.status === "header_mismatch") {
          setModal({ ...active, attemptSeq: active.attemptSeq + 1, mismatch: result, error: null });
          return;
        }
        if (currentBatch.current === batchId) setDrawerNotice({ ...result, kind: "export-done" });
        else setPageBanner({ ...result, kind: "exported", batchId });
      } else {
        const req = { batch, reason };
        const result = active.kind === "void-code"
          ? await h6DetailActions.onVoidCode({ ...req, code: active.code })
          : active.kind === "void-batch" ? await h6DetailActions.onVoidBatch(req) : await h6DetailActions.onRetryBatch(req);
        if (result.status === "blocked" && active.kind === "retry") {
          setModal({ ...active, blocked: { reasonCode: result.reasonCode }, error: null });
          return;
        }
        if (result.status === "error") {
          setModal({ ...active, error: result.message });
          return;
        }
        if (result.status === "unknown") {
          updatePending(result.pending);
          handleDenial(result.refusal);
        }
        if (result.status === "ok") {
          const kind = active.kind === "retry" ? "RETRY" : active.kind === "void-code" ? "VOID_CODE" : "VOID_BATCH";
          recordSuccess(kind, batchId, active.kind === "void-code" ? active.code.serial : undefined, result);
        }
      }
      setModal(null);
    } catch (error) {
      if (handleDenial(error)) return;
      const message = displayAdminError(error);
      if (active.kind === "view" || active.kind === "copy") {
        const traceFail = h6Failure(error).reasonCode === H6_AUDIT_UNAVAILABLE;
        const lostReceipt = !traceFail && !h6Rejection(error) && !(error instanceof Error && "delivered" in error);
        setModal({ ...active, traceFail, error: traceFail ? null : message,
          resetReason: lostReceipt ? (active.resetReason ?? 0) + 1 : active.resetReason });
      } else if (active.kind === "export") {
        setModal({ ...active, attemptSeq: active.attemptSeq + 1, mismatch: null, error: message });
      } else {
        setModal({ ...active, error: message });
      }
    }
  }, [ctx.access, pendingWrites, recordSuccess, updatePending, handleDenial]);

  const handleVerifyPending = useCallback(async (pending: H6PendingDirectWrite) => {
    if (pending.verifying || pending.retrying) return;
    const checking = { ...pending, verifiedActions: undefined, retryError: undefined };
    updatePending({ ...checking, verifying: true });
    try {
      const { applied, actions } = await h6DetailActions.onVerifyPendingDirectWrite(pending);
      if (applied) {
        forgetPending(pending);
        // 只读核对没有操作回执，不用提交时间冒充服务端记录时间或推算作废张数。
        const result = pending.kind === "VOID_CODE" ? `序号 ${fmtNum(pending.serial!)} 已作废。`
          : pending.kind === "VOID_BATCH" ? "已整批作废。" : "已发起重试生成。";
        ctx.toast(`批次 ${pending.batchId} ${result}`, "success");
      } else {
        updatePending({ ...checking, checkedAt: new Date().toISOString(), verifiedActions: actions, detailUnavailable: false,
          checkError: null });
      }
      setRefreshToken(n => n + 1);
    } catch (error) {
      handleDenial(error);
      updatePending({ ...checking, checkError: displayAdminReadError(error) });
    }
  }, [ctx, forgetPending, updatePending, handleDenial]);

  const handleRetryPending = useCallback(async (pending: H6PendingDirectWrite) => {
    if (pending.verifying || pending.retrying || !isPendingDirectWriteRetryable(pending, ctx.access)) return;
    updatePending({ ...pending, retrying: true });
    try {
      const result = await h6DetailActions.onRetryPendingDirectWrite(pending, ctx.access);
      if (result.status === "ok") {
        forgetPending(pending);
        recordSuccess(pending.kind, pending.batchId, pending.serial, result);
      } else if (result.status === "unknown") {
        if (result.refusal) handleDenial(result.refusal);
        updatePending({ ...result.pending, checkedAt: pending.checkedAt });
      } else if (result.status === "error") {
        updatePending({ ...pending, verifiedActions: undefined, retryError: result.message });
      }
    } catch (error) {
      handleDenial(error);
      updatePending({ ...pending, verifiedActions: undefined, retryError: displayAdminError(error) });
    }
  }, [ctx.access, updatePending, forgetPending, recordSuccess, handleDenial]);

  const handleConfirmRelease = useCallback((pending: H6PendingDirectWrite) => {
    if (pending.replayRejection && h6DetailActions.onReleasePendingDirectWrite(pending)) {
      forgetPending(pending);
      setRefreshToken(n => n + 1);
    }
    setReleaseTarget(null);
  }, [forgetPending]);

  const modalCanVoidBatch = useMemo(() => {
    if (!modal) return false;
    const act = ctx.access.action("VOID", modal.batch.actions);
    return act.visible && act.enabled;
  }, [modal, ctx.access]);

  const topNoticeNode = useMemo(() => {
    const pagePending = pendingWrites.filter(item => item.batchId !== activeBatchId);
    const hasOwn = Boolean(pageBanner || pagePending.length);
    if (!hasOwn && !externalHooks?.topNotice) return undefined;

    return (
      <div ref={topNoticeRef} className="h6-modal-stack">
        {externalHooks?.topNotice}
        {pagePending.map(pending => (
          <H6PendingDirectWriteBanner
            key={pending.commandKey}
            pending={pending}
            retryable={!listLoading && isPendingDirectWriteRetryable(pending, ctx.access)}
            onVerify={handleVerifyPending}
            onRetry={handleRetryPending}
            onRelease={(p) => setReleaseTarget(p)}
          />
        ))}
        {(pageBanner?.kind === "voided" || pageBanner?.kind === "void-code") && (
          <Notice
            variant="bordered"
            tone="ok"
            action={
              <Button size="sm" variant="ghost" onClick={() => setPageBanner(null)}>
                知道了
              </Button>
            }
          >
            {`批次 ${pageBanner.batchId} ${pageBanner.kind === "voided" ? "已整批作废。" : ""}${pageBanner.summary} ${formatBannerClock(pageBanner.recordedAt)} 已记录。`}
          </Notice>
        )}
        {pageBanner?.kind === "retried" && (
          <Notice
            variant="bordered"
            tone="ok"
            action={
              <Button size="sm" variant="ghost" onClick={() => setPageBanner(null)}>
                知道了
              </Button>
            }
          >
            {`批次 ${pageBanner.batchId} 已发起重试生成。${pageBanner.summary} ${formatBannerClock(pageBanner.recordedAt)} 已记录。`}
          </Notice>
        )}
        {pageBanner?.kind === "exported" && (
          <Notice
            variant="bordered"
            tone="ok"
            action={
              <Button size="sm" variant="ghost" onClick={() => setPageBanner(null)}>
                知道了
              </Button>
            }
          >
            {`批次 ${pageBanner.batchId} 已导出并保存：${exportModeLabel(pageBanner.mode)} · 序号 ${fmtNum(pageBanner.rangeStart)}–${fmtNum(pageBanner.rangeEnd)} · ${fmtNum(pageBanner.rows)} 行（已和所选一致）。${formatBannerClock(pageBanner.recordedAt)} 已记录。`}
          </Notice>
        )}
      </div>
    );
  }, [
    externalHooks?.topNotice,
    pendingWrites,
    listLoading,
    ctx.access,
    activeBatchId,
    handleVerifyPending,
    handleRetryPending,
    pageBanner,
  ]);

  const mergedHooks = useMemo<H6ListHooks>(() => ({
    ...externalHooks,
    onOpenDetail: externalHooks?.onOpenDetail ?? handleOpenDetail,
    selectedBatchId: (drawerOpen ? activeBatchId : null) ?? externalHooks?.selectedBatchId ?? null,
    onRetryBatch: externalHooks?.onRetryBatch ?? handleOpenRetry,
    onExportBatch: externalHooks?.onExportBatch ?? handleOpenExport,
    onVoidBatch: externalHooks?.onVoidBatch ?? handleOpenVoidBatch,
    topNotice: topNoticeNode,
    pendingBatchIds: pendingWrites.map(item => item.batchId),
    onReadFailure: handleDenial,
    onBatchPage: handleBatchPage,
    onRefreshDetail: () => setRefreshToken(n => n + 1),
    refreshToken: (externalHooks?.refreshToken ?? 0) + refreshToken,
  }), [
    externalHooks,
    handleOpenDetail,
    handleDenial,
    handleBatchPage,
    drawerOpen,
    activeBatchId,
    handleOpenRetry,
    handleOpenExport,
    handleOpenVoidBatch,
    topNoticeNode,
    pendingWrites,
    refreshToken,
  ]);

  const currentReturnTo = typeof window !== "undefined"
    ? `${window.location.pathname}${window.location.search}`
    : "/growth/gift-codes";

  return (
    <>
      <H6GiftCodes ctx={ctx} hooks={mergedHooks} />

      <H6DetailDrawer
        open={drawerOpen}
        batchId={activeBatchId}
        seedBatch={seedBatch}
        pageItems={pageItems}
        listLoading={listLoading}
        onDetailRead={handleDetailRead}
        onCodesRead={handleCodesRead}
        ctx={ctx}
        returnTo={currentReturnTo}
        refreshToken={(externalHooks?.refreshToken ?? 0) + refreshToken}
        revealedCodes={revealedCodes}
        highlightedSerial={highlightedSerial}
        drawerNotice={drawerNotice}
        pendingDirectWrite={pendingDirectWrite}
        onClose={handleCloseDrawer}
        onSelectBatch={handleSelectBatch}
        closeAfterVoid={closeAfterVoid}
        onPageChange={clearTransientDrawerState}
        onReadFailure={handleDenial}
        onHidePlaintext={handleHidePlaintext}
        onOpenViewCode={handleOpenViewCode}
        onOpenCopyCode={handleOpenCopyCode}
        onOpenVoidCode={handleOpenVoidCode}
        onOpenExport={handleOpenExport}
        onOpenVoidBatch={handleOpenVoidBatch}
        onOpenRetry={handleOpenRetry}
        onVerifyPendingDirectWrite={handleVerifyPending}
        onRetryPendingDirectWrite={handleRetryPending}
        onReleasePendingDirectWrite={(p) => setReleaseTarget(p)}
      />

      <H6DetailModals
        modal={modal}
        canVoidBatch={modalCanVoidBatch}
        releaseTarget={releaseTarget}
        onCloseModal={() => setModal(null)}
        onChangeExportMode={handleChangeExportMode}
        onChangeExportSegment={handleChangeExportSegment}
        onSwapRetryToVoidBatch={handleSwapRetryToVoidBatch}
        onSubmitModal={handleSubmitModal}
        onCancelRelease={() => setReleaseTarget(null)}
        onConfirmRelease={handleConfirmRelease}
      />
    </>
  );
}
