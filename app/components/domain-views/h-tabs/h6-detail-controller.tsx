"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Notice } from "@/app/components/rd";
import { businessClock } from "@/lib/admin/business-time";
import type { H6Batch, H6Code } from "@/lib/admin/h6-contract";
import { fmtNum } from "@/lib/format";
import H6GiftCodes from "./h6-gift-codes";
import type { H6ListHooks } from "./h6-display";
import {
  computeExportSegments,
  exportModeLabel,
  isPendingDirectWriteRetryable,
  type H6DetailActionHandlers,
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
  | { kind: "voided"; batchId: string; summary: string; recordedAt: string }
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
  /** 待接线：后续逻辑任务通过 handlers 注入原码查看/复制、导出、作废、重试与结果未知重放实现。 */
  handlers?: H6DetailActionHandlers;
}

export function H6GiftCodesWorkspace({
  ctx,
  externalHooks,
  handlers,
}: H6GiftCodesWorkspaceProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [seedBatch, setSeedBatch] = useState<H6Batch | null>(null);
  const [loadedBatch, setLoadedBatch] = useState<H6Batch | null>(null);
  const [loadedCodes, setLoadedCodes] = useState<readonly H6Code[]>([]);
  const [pageItems, setPageItems] = useState<readonly H6Batch[]>([]);

  const [revealedCodes, setRevealedCodes] = useState<Record<number, string>>({});
  const [highlightedSerial, setHighlightedSerial] = useState<number | null>(null);
  const [drawerNotice, setDrawerNotice] = useState<H6DrawerNotice | null>(null);
  const [pageBanner, setPageBanner] = useState<H6PageBanner | null>(null);
  const [pendingDirectWrite, setPendingDirectWrite] = useState<H6PendingDirectWrite | null>(null);
  const [releaseTarget, setReleaseTarget] = useState<H6PendingDirectWrite | null>(null);
  const [modal, setModal] = useState<H6ActiveModal | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const topNoticeRef = useRef<HTMLDivElement>(null);

  // 整批作废/重试/导出产生页级提示条后，若列表曾向下滚过，自动滚回可见位置以免遗漏结果反馈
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
    setSeedBatch(batch);
    setLoadedBatch(null);
    setLoadedCodes([]);
    setActiveBatchId(batch.batchId);
    setDrawerOpen(true);
  }, [clearTransientDrawerState]);

  const handleSelectBatch = useCallback((batch: H6Batch) => {
    clearTransientDrawerState();
    setSeedBatch(batch);
    setLoadedBatch(null);
    setLoadedCodes([]);
    setActiveBatchId(batch.batchId);
  }, [clearTransientDrawerState]);

  const handleCloseDrawer = useCallback(() => {
    clearTransientDrawerState();
    setDrawerOpen(false);
    setActiveBatchId(null);
    setSeedBatch(null);
    setLoadedBatch(null);
    setLoadedCodes([]);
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
    setModal((prev) => (prev?.kind === "export" ? { ...prev, mode, error: null } : prev));
  }, []);

  const handleChangeExportSegment = useCallback((segment: number) => {
    setModal((prev) => (prev?.kind === "export" ? { ...prev, segment, error: null } : prev));
  }, []);

  const handleSwapRetryToVoidBatch = useCallback((batch: H6Batch) => {
    setModal({ kind: "void-batch", batch, error: null });
  }, []);

  const handleSubmitModal = useCallback(async (active: H6ActiveModal, reason: string) => {
    if (active.kind === "view") {
      if (!handlers?.onViewPlaintext) {
        // 待接线：调用 requestH6Plaintext(batchId, serial, { purpose: "VIEW", reason }, key)
        ctx.toast(`查看序号 ${fmtNum(active.code.serial)} 原码接口待接线`, "info");
        return;
      }
      const res = await handlers.onViewPlaintext({ batch: active.batch, code: active.code, reason });
      if (res.status === "ok") {
        setRevealedCodes((prev) => ({ ...prev, [active.code.serial]: res.code }));
        setHighlightedSerial(active.code.serial);
        setDrawerNotice({ kind: "shown", serial: active.code.serial, recordedAt: res.recordedAt });
        setModal(null);
      } else if (res.status === "audit_unavailable") {
        setModal((prev) => (prev?.kind === "view" ? { ...prev, traceFail: true, error: null } : prev));
      } else {
        setModal((prev) => (prev?.kind === "view" ? { ...prev, traceFail: false, error: res.message } : prev));
      }
      return;
    }

    if (active.kind === "copy") {
      if (!handlers?.onCopyPlaintext) {
        // 待接线：调用 requestH6Plaintext(batchId, serial, { purpose: "COPY", reason }, key) 并写入剪贴板（去空格 24 位）
        ctx.toast(`复制序号 ${fmtNum(active.code.serial)} 原码接口待接线`, "info");
        return;
      }
      const res = await handlers.onCopyPlaintext({ batch: active.batch, code: active.code, reason });
      if (res.status === "ok") {
        setDrawerNotice({ kind: "copied", serial: active.code.serial, recordedAt: res.recordedAt });
        setModal(null);
      } else if (res.status === "audit_unavailable") {
        setModal((prev) => (prev?.kind === "copy" ? { ...prev, traceFail: true, error: null } : prev));
      } else {
        setModal((prev) => (prev?.kind === "copy" ? { ...prev, traceFail: false, error: res.message } : prev));
      }
      return;
    }

    if (active.kind === "export") {
      const segments = computeExportSegments(active.batch.generated);
      const seg = segments.find((s) => s.segment === active.segment) ?? segments[0];
      if (!seg) return;
      if (!handlers?.onExportCodes) {
        // 待接线：调用 exportH6Codes(batchId, { mode, segment, reason }, key)，校验响应头后保存 CSV
        ctx.toast(`导出第 ${seg.segment} 段（${fmtNum(seg.rows)} 行）接口待接线`, "info");
        return;
      }
      const res = await handlers.onExportCodes({
        batch: active.batch,
        mode: active.mode,
        segment: seg.segment,
        rangeStart: seg.start,
        rangeEnd: seg.end,
        rows: seg.rows,
        reason,
      });
      if (res.status === "ok") {
        if (drawerOpen && activeBatchId === active.batch.batchId) {
          setDrawerNotice({
            kind: "export-done",
            mode: res.mode,
            rangeStart: res.rangeStart,
            rangeEnd: res.rangeEnd,
            rows: res.rows,
            recordedAt: res.recordedAt,
          });
        } else {
          setPageBanner({
            kind: "exported",
            batchId: active.batch.batchId,
            mode: res.mode,
            rangeStart: res.rangeStart,
            rangeEnd: res.rangeEnd,
            rows: res.rows,
            recordedAt: res.recordedAt,
          });
        }
        setModal(null);
      } else if (res.status === "header_mismatch") {
        setModal((prev) => (
          prev?.kind === "export"
            ? {
                ...prev,
                attemptSeq: prev.attemptSeq + 1,
                mismatch: {
                  expectedMode: res.expectedMode,
                  expectedRange: res.expectedRange,
                  actualMode: res.actualMode,
                  actualRange: res.actualRange,
                  missingHeader: res.missingHeader,
                },
                error: null,
              }
            : prev
        ));
      } else {
        setModal((prev) => (prev?.kind === "export" ? { ...prev, error: res.message } : prev));
      }
      return;
    }

    if (active.kind === "void-batch") {
      if (!handlers?.onVoidBatch) {
        // 待接线：调用 voidH6Batch(batchId, { reason }, key)，处理明确结果与结果未知（OP-91/93）
        ctx.toast(`整批作废 ${active.batch.batchId} 接口待接线`, "info");
        return;
      }
      const res = await handlers.onVoidBatch({ batch: active.batch, reason });
      if (res.status === "ok") {
        const summary = res.summary ?? (
          active.batch.state === "ACTIVE"
            ? `${fmtNum(active.batch.unclaimed)} 张未领码已作废；已领取的奖励不收回。`
            : `已生成的 ${fmtNum(active.batch.generated)} 张全部作废，剩余 ${fmtNum(Math.max(0, active.batch.total - active.batch.generated))} 张停止生成。`
        );
        setPageBanner({
          kind: "voided",
          batchId: active.batch.batchId,
          summary,
          recordedAt: res.recordedAt,
        });
        setPendingDirectWrite((prev) => (prev?.batchId === active.batch.batchId ? null : prev));
        setModal(null);
        handleCloseDrawer();
        setRefreshToken((n) => n + 1);
      } else if (res.status === "unknown") {
        setPendingDirectWrite(res.pending);
        setModal(null);
      } else {
        setModal((prev) => (prev?.kind === "void-batch" ? { ...prev, error: res.message } : prev));
      }
      return;
    }

    if (active.kind === "void-code") {
      if (!handlers?.onVoidCode) {
        // 待接线：调用 voidH6Code(batchId, serial, { reason }, key)，处理明确结果与结果未知（OP-91/93）
        ctx.toast(`作废序号 ${fmtNum(active.code.serial)} 接口待接线`, "info");
        return;
      }
      const res = await handlers.onVoidCode({ batch: active.batch, code: active.code, reason });
      if (res.status === "ok") {
        setHighlightedSerial(active.code.serial);
        setDrawerNotice({ kind: "void-code-done", serial: active.code.serial, recordedAt: res.recordedAt });
        setPendingDirectWrite((prev) => (
          prev?.batchId === active.batch.batchId && prev.serial === active.code.serial ? null : prev
        ));
        setModal(null);
        setRefreshToken((n) => n + 1);
      } else if (res.status === "unknown") {
        setPendingDirectWrite(res.pending);
        setModal(null);
      } else {
        setModal((prev) => (prev?.kind === "void-code" ? { ...prev, error: res.message } : prev));
      }
      return;
    }

    if (active.kind === "retry") {
      if (!handlers?.onRetryBatch) {
        // 待接线：调用 retryH6Batch(batchId, { reason }, key)，处理复检失败与结果未知（OP-91/93）
        ctx.toast(`重试生成 ${active.batch.batchId} 接口待接线`, "info");
        return;
      }
      const res = await handlers.onRetryBatch({ batch: active.batch, reason });
      if (res.status === "ok") {
        setPageBanner({
          kind: "retried",
          batchId: active.batch.batchId,
          summary: res.summary ?? `已重新发起补生成 ${fmtNum(Math.max(0, active.batch.total - active.batch.generated))} 张。`,
          recordedAt: res.recordedAt,
        });
        setPendingDirectWrite((prev) => (prev?.batchId === active.batch.batchId ? null : prev));
        setModal(null);
        setRefreshToken((n) => n + 1);
      } else if (res.status === "blocked") {
        setModal((prev) => (
          prev?.kind === "retry"
            ? {
                ...prev,
                blocked: { reasonCode: res.reasonCode, detail: res.detail },
                error: null,
              }
            : prev
        ));
      } else if (res.status === "unknown") {
        setPendingDirectWrite(res.pending);
        setModal(null);
      } else {
        setModal((prev) => (prev?.kind === "retry" ? { ...prev, error: res.message } : prev));
      }
    }
  }, [handlers, ctx, drawerOpen, activeBatchId, handleCloseDrawer]);

  const handleVerifyPending = useCallback((pending: H6PendingDirectWrite) => {
    if (!handlers?.onVerifyPendingDirectWrite) {
      // 待接线：刷新批次详情/码列表核对直接写操作结果，并更新待确认记录状态
      setRefreshToken((n) => n + 1);
      ctx.toast("已触发刷新核对；待确认状态回写逻辑待接线", "info");
      return;
    }
    void handlers.onVerifyPendingDirectWrite(pending);
  }, [handlers, ctx]);

  const handleRetryPending = useCallback((pending: H6PendingDirectWrite) => {
    if (!handlers?.onRetryPendingDirectWrite) {
      // 待接线：携带原 Idempotency-Key 与原参数按原操作重试（仅在 actions 仍包含该动作时可触发）
      ctx.toast(`按原操作重试「${pending.actionLabel}」接口待接线`, "info");
      return;
    }
    void handlers.onRetryPendingDirectWrite(pending);
  }, [handlers, ctx]);

  const handleConfirmRelease = useCallback((pending: H6PendingDirectWrite) => {
    if (handlers?.onReleasePendingDirectWrite) {
      handlers.onReleasePendingDirectWrite(pending);
    }
    setPendingDirectWrite((prev) => (prev?.commandKey === pending.commandKey ? null : prev));
    setReleaseTarget(null);
  }, [handlers]);

  const modalCanVoidBatch = useMemo(() => {
    if (!modal) return false;
    const act = ctx.access.action("VOID", modal.batch.actions);
    return act.visible && act.enabled;
  }, [modal, ctx.access]);

  const pagePendingBatch = useMemo(() => {
    if (!pendingDirectWrite) return null;
    if (loadedBatch && loadedBatch.batchId === pendingDirectWrite.batchId) return loadedBatch;
    if (seedBatch && seedBatch.batchId === pendingDirectWrite.batchId) return seedBatch;
    return pageItems.find((item) => item.batchId === pendingDirectWrite.batchId) ?? null;
  }, [pendingDirectWrite, loadedBatch, seedBatch, pageItems]);

  const topNoticeNode = useMemo(() => {
    const showPagePending = pendingDirectWrite && (!drawerOpen || activeBatchId !== pendingDirectWrite.batchId);
    const hasOwn = Boolean(pageBanner || showPagePending);
    if (!hasOwn && !externalHooks?.topNotice) return undefined;

    return (
      <div ref={topNoticeRef} className="h6-modal-stack">
        {externalHooks?.topNotice}
        {showPagePending && (
          <H6PendingDirectWriteBanner
            pending={pendingDirectWrite}
            retryable={isPendingDirectWriteRetryable(pendingDirectWrite, pagePendingBatch, loadedCodes)}
            onVerify={handleVerifyPending}
            onRetry={handleRetryPending}
            onRelease={(p) => setReleaseTarget(p)}
          />
        )}
        {pageBanner?.kind === "voided" && (
          <Notice
            variant="bordered"
            tone="ok"
            action={
              <Button size="sm" variant="ghost" onClick={() => setPageBanner(null)}>
                知道了
              </Button>
            }
          >
            {`批次 ${pageBanner.batchId} 已整批作废。${pageBanner.summary} ${formatBannerClock(pageBanner.recordedAt)} 已记录。`}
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
    pendingDirectWrite,
    drawerOpen,
    activeBatchId,
    pagePendingBatch,
    loadedCodes,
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
    refreshToken: (externalHooks?.refreshToken ?? 0) + refreshToken,
  }), [
    externalHooks,
    handleOpenDetail,
    drawerOpen,
    activeBatchId,
    handleOpenRetry,
    handleOpenExport,
    handleOpenVoidBatch,
    topNoticeNode,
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
        ctx={ctx}
        returnTo={currentReturnTo}
        refreshToken={(externalHooks?.refreshToken ?? 0) + refreshToken}
        revealedCodes={revealedCodes}
        highlightedSerial={highlightedSerial}
        drawerNotice={drawerNotice}
        pendingDirectWrite={pendingDirectWrite}
        onClose={handleCloseDrawer}
        onSelectBatch={handleSelectBatch}
        onBatchLoaded={setLoadedBatch}
        onCodesLoaded={setLoadedCodes}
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
