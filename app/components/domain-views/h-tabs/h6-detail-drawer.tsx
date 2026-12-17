"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Ban,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Gift,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import {
  AdminIdentityInline,
  BlockState,
  Button,
  Cell,
  Drawer,
  ListTime,
  MoreMenu,
  Notice,
  Pager,
  RatioBar,
  SegmentBar,
  StatusTag,
  Table,
  TableLoading,
  Td,
  Th,
  Tr,
  type DrawerNav,
  type MoreMenuItem,
} from "@/app/components/rd";
import { businessClock, businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { fetchH6BatchDetail, fetchH6Codes } from "@/lib/admin/h-client";
import { isRetryExpired, ORIGINAL_UNKNOWN_TEXT, RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { H6InvalidResponseError, type H6Batch, type H6Code } from "@/lib/admin/h6-contract";
import { fmtNum } from "@/lib/format";
import { useH6A2Action, useReach } from "@/lib/nav/use-reach";
import {
  H6_STATE_META,
  MaskedGiftCode,
  formatH6Decimal,
  h6A2Href,
} from "./h6-display";
import {
  H6_CODE_PAGE_SIZES,
  H6_CODE_STATE_META,
  batchTrialProductLabel,
  buildValuationRows,
  describeRejectedReason,
  exportModeLabel,
  isCompletedH6Batch,
  isPendingDirectWriteRetryable,
  splitPlaintextGroups,
  type H6ExportMode,
  type H6PendingDirectWrite,
} from "./h6-detail-helpers";
import type { H6Ctx } from "./types";
import "./h6-detail.css";

export type H6DrawerNotice =
  | { kind: "void-code-done"; summary: string; recordedAt: string }
  | { kind: "shown"; serial: number; recordedAt: string }
  | { kind: "copied"; serial: number; recordedAt: string }
  | { kind: "export-done"; mode: H6ExportMode; rangeStart: number; rangeEnd: number; rows: number; recordedAt: string };

export interface H6DetailDrawerProps {
  open: boolean;
  batchId: string | null;
  seedBatch: H6Batch | null;
  pageItems: readonly H6Batch[];
  listLoading?: boolean;
  ctx: H6Ctx;
  returnTo: string;
  refreshToken: number;
  revealedCodes: Readonly<Record<number, string>>;
  highlightedSerial: number | null;
  drawerNotice: H6DrawerNotice | null;
  pendingDirectWrite: H6PendingDirectWrite | null;
  onClose: () => void;
  onSelectBatch: (batch: H6Batch) => void;
  closeAfterVoid: boolean;
  onPageChange: () => void;
  onReadFailure: (error: unknown) => void;
  onDetailRead: (id: string, batch: H6Batch | null) => void;
  onCodesRead: (id: string, from: number, limit: number, rows: H6Code[] | null) => void;
  onHidePlaintext: (serial: number) => void;
  onOpenViewCode: (batch: H6Batch, code: H6Code) => void;
  onOpenCopyCode: (batch: H6Batch, code: H6Code) => void;
  onOpenVoidCode: (batch: H6Batch, code: H6Code) => void;
  onOpenExport: (batch: H6Batch) => void;
  onOpenVoidBatch: (batch: H6Batch) => void;
  onOpenRetry: (batch: H6Batch) => void;
  onVerifyPendingDirectWrite?: (pending: H6PendingDirectWrite) => void;
  onRetryPendingDirectWrite?: (pending: H6PendingDirectWrite) => void;
  onReleasePendingDirectWrite?: (pending: H6PendingDirectWrite) => void;
}

// 原因句自带句号时去掉，再由外层句子接上，避免「。。」。
function withoutEndStop(text: string): string {
  return text.replace(/[。.]\s*$/, "");
}

function formatClock(raw: string): string {
  const ts = Date.parse(raw);
  return Number.isFinite(ts) ? businessClock(ts) : raw;
}

function renderRewardItems(batch: H6Batch) {
  const items: Array<{ key: string; node: React.ReactNode }> = [];
  if (batch.usdt !== null) {
    items.push({
      key: "usdt",
      node: (
        <>
          <b>{formatH6Decimal(batch.usdt)}</b>
          <span className="h6-detail-reward-unit">USDT</span>
        </>
      ),
    });
  }
  if (batch.uvt !== null) {
    items.push({
      key: "uvt",
      node: (
        <>
          <b>{formatH6Decimal(batch.uvt)}</b>
          <span className="h6-detail-reward-unit">UVT</span>
        </>
      ),
    });
  }
  if (batch.tickets !== null) {
    items.push({
      key: "tickets",
      node: (
        <>
          <span className="h6-detail-reward-unit">转盘票</span>
          <b>{fmtNum(batch.tickets)}</b>
          <span className="h6-detail-reward-unit">张</span>
        </>
      ),
    });
  }
  if (batch.productNo !== null && batch.trialDays !== null) {
    items.push({
      key: "trial",
      node: (
        <>
          <span className="h6-detail-reward-unit">试用</span>
          <b>{batchTrialProductLabel(batch)}</b>
          <b>{fmtNum(batch.trialDays)}</b>
          <span className="h6-detail-reward-unit">天</span>
        </>
      ),
    });
  }
  if (items.length === 0) {
    return <span className="h6-zero">—</span>;
  }
  return items.map((item) => (
    <span key={item.key} className="h6-detail-reward-item">
      {item.node}
    </span>
  ));
}

function renderDrawerNotice(notice: H6DrawerNotice) {
  const clock = formatClock(notice.recordedAt);
  switch (notice.kind) {
    case "shown":
      return (
        <Notice variant="bordered" tone="progress">
          {`这次查看已记录（${clock}，序号 ${fmtNum(notice.serial)}）。点「隐藏」或关上抽屉后不再显示；复制要另填理由。`}
        </Notice>
      );
    case "copied":
      return (
        <Notice variant="bordered" tone="ok">
          {`序号 ${fmtNum(notice.serial)} 原码已复制（不含空格）。${clock} 已记录。`}
        </Notice>
      );
    case "void-code-done":
      return (
        <Notice variant="bordered" tone="ok">
          {`${notice.summary}${clock} 已记录。`}
        </Notice>
      );
    case "export-done":
      return (
        <Notice variant="bordered" tone="ok">
          {`已导出并保存：${exportModeLabel(notice.mode)} · 序号 ${fmtNum(notice.rangeStart)}–${fmtNum(notice.rangeEnd)} · ${fmtNum(notice.rows)} 行（已和所选一致）。${clock} 已记录。`}
        </Notice>
      );
  }
}

export function H6PendingDirectWriteBanner({
  pending,
  retryable,
  onVerify,
  onRetry,
  onRelease,
}: {
  pending: H6PendingDirectWrite;
  retryable: boolean;
  onVerify?: (pending: H6PendingDirectWrite) => void;
  onRetry?: (pending: H6PendingDirectWrite) => void;
  onRelease?: (pending: H6PendingDirectWrite) => void;
}) {
  const expired = isRetryExpired(pending);
  return (
    <Notice
      variant="bordered"
      tone="warn"
      title={pending.replayRejection ? `上次「${pending.actionLabel}」没有生效` : `上次「${pending.actionLabel}」结果待确认`}
      actionBelow
      action={
        <>
          <Button
            size="sm"
            icon={<RefreshCw size={13} aria-hidden />}
            loading={pending.verifying}
            disabled={pending.retrying}
            onClick={() => onVerify?.(pending)}
          >
            刷新核对
          </Button>
          {retryable && (
            <Button
              size="sm"
              variant="primary"
              icon={<RotateCcw size={13} aria-hidden />}
              loading={pending.retrying}
              disabled={pending.verifying}
              onClick={() => onRetry?.(pending)}
            >
              按原操作重试
            </Button>
          )}
          {onRelease && pending.replayRejection && (
            <Button
              size="sm"
              variant="ghost"
              disabled={pending.verifying || pending.retrying}
              onClick={() => onRelease(pending)}
            >
              核实后解除
            </Button>
          )}
        </>
      }
    >
      <p>
        {pending.summary}
        {pending.replayRejection
          ? `按原操作重试被拒绝：${withoutEndStop(pending.replayRejection)}。核实批次当前状态后，可点「核实后解除」。`
          : expired
            ? `${RETRY_EXPIRED_TEXT}请先刷新核对当前状态。`
            : pending.retryError
              ? pending.retryError
              : retryable
                ? "请先刷新核对当前状态；确认未生效后可按原操作重试，不会重复执行。"
                : "请先刷新核对当前状态；刷新后若原操作仍可执行，会显示重试入口。"}
      </p>
      {pending.checkError && <p>{`刚才没读到批次当前状态：${withoutEndStop(pending.checkError)}。可以再点「刷新核对」。`}</p>}
      <details className="h6-pending-tech">
        <summary>
          <ChevronRight size={13} className="h6-pending-chevron" aria-hidden />
          <span>技术信息</span>
        </summary>
        <div className="h6-pending-tech-body">
          <span>
            命令号（Idempotency-Key）：<span className="h6-pending-mono">{pending.commandKey}</span>
          </span>
          <span>
            发起时间：<ListTime value={pending.submittedAt} />
            {pending.checkedAt ? (
              <>
                {" · 最近核对："}
                <ListTime value={pending.checkedAt} />
              </>
            ) : null}
          </span>
        </div>
      </details>
    </Notice>
  );
}

export function H6DetailDrawer({
  open,
  batchId,
  seedBatch,
  pageItems,
  listLoading = false,
  ctx,
  returnTo,
  refreshToken,
  revealedCodes,
  highlightedSerial,
  drawerNotice,
  pendingDirectWrite,
  onClose,
  onSelectBatch,
  closeAfterVoid,
  onPageChange,
  onReadFailure,
  onDetailRead,
  onCodesRead,
  onHidePlaintext,
  onOpenViewCode,
  onOpenCopyCode,
  onOpenVoidCode,
  onOpenExport,
  onOpenVoidBatch,
  onOpenRetry,
  onVerifyPendingDirectWrite,
  onRetryPendingDirectWrite,
  onReleasePendingDirectWrite,
}: H6DetailDrawerProps) {
  const zone = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const reach = useReach();
  const canReachA2 = reach("/platform/audit");
  const getH6A2Action = useH6A2Action();

  const [detail, setDetail] = useState<H6Batch | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailReloadTick, setDetailReloadTick] = useState(0);
  const detailSeqRef = useRef(0);

  const [codePage, setCodePage] = useState(1);
  const [codePageSize, setCodePageSize] = useState<number>(10);
  const [codes, setCodes] = useState<H6Code[]>([]);
  const [codesLoading, setCodesLoading] = useState(false);
  const [codesError, setCodesError] = useState<string | null>(null);
  const [codesReloadTick, setCodesReloadTick] = useState(0);
  const codesSeqRef = useRef(0);

  const activeBatch = useMemo(() => {
    if (detail && detail.batchId === batchId) return detail;
    if (seedBatch && seedBatch.batchId === batchId && !detailError) return seedBatch;
    return null;
  }, [detail, seedBatch, batchId, detailError]);

  const completed = activeBatch ? isCompletedH6Batch(activeBatch) : false;

  // 切换批次时重置码表分页与错误状态
  useEffect(() => {
    setCodePage(1);
    setCodes([]);
    setCodesError(null);
    setDetailError(null);
    if (!open || !batchId) {
      setDetail(null);
    }
  }, [open, batchId]);

  // 拉取最新批次详情（ST-27 竞态取消）
  useEffect(() => {
    if (!open || !batchId) return;
    const seq = ++detailSeqRef.current;
    onDetailRead(batchId, null);
    setDetailLoading(true);
    setDetailError(null);

    void fetchH6BatchDetail(batchId)
      .then((fresh) => {
        if (seq !== detailSeqRef.current) return;
        onDetailRead(batchId, fresh);
        setDetail(fresh);
        setDetailError(null);
        setDetailLoading(false);
      })
      .catch((err: unknown) => {
        if (seq !== detailSeqRef.current) return;
        setDetail(null);
        onReadFailure(err);
        setDetailError(displayAdminReadError(err));
        setDetailLoading(false);
      });
    return () => { detailSeqRef.current++; };
  }, [open, batchId, refreshToken, detailReloadTick, onReadFailure, onDetailRead]);

  // 完整批次拉取按序号分页码列表（ST-27 竞态取消；未完成或中途停止批次绝不请求码表）
  const activeBatchId = activeBatch?.batchId ?? null;
  const activeGenerated = activeBatch?.generated ?? 0;

  useEffect(() => {
    if (!open || !activeBatchId || !completed || activeGenerated <= 0) {
      setCodes([]);
      setCodesLoading(false);
      setCodesError(null);
      return;
    }
    const seq = ++codesSeqRef.current;
    const fromSerial = (codePage - 1) * codePageSize + 1;
    onCodesRead(activeBatchId, fromSerial, codePageSize, null);
    setCodesLoading(true);
    setCodesError(null);

    void fetchH6Codes(activeBatchId, { fromSerial, limit: codePageSize })
      .then((res) => {
        if (seq !== codesSeqRef.current) return;
        if (res.items.length !== Math.min(codePageSize, activeGenerated - fromSerial + 1)
          || res.items.some((item, i) => item.serial !== fromSerial + i)) throw new H6InvalidResponseError();
        onCodesRead(activeBatchId, fromSerial, codePageSize, res.items);
        setCodes(res.items);
        setCodesError(null);
        setCodesLoading(false);
      })
      .catch((err: unknown) => {
        if (seq !== codesSeqRef.current) return;
        setCodes([]);
        onReadFailure(err);
        setCodesError(displayAdminReadError(err));
        setCodesLoading(false);
      });
    return () => { codesSeqRef.current++; };
  }, [open, activeBatchId, completed, activeGenerated, codePage, codePageSize, refreshToken, codesReloadTick, onReadFailure, onCodesRead]);

  // 已确认的整批作废先同步打开的详情和码页，读回失败时保留原位重试入口。
  useEffect(() => {
    if (closeAfterVoid && detail?.batchId === batchId && detail?.state === "VOIDED" && !codesLoading && !codesError) onClose();
  }, [closeAfterVoid, detail, batchId, codesLoading, codesError, onClose]);

  const reloadDetail = useCallback(() => setDetailReloadTick((n) => n + 1), []);
  const reloadCodes = useCallback(() => setCodesReloadTick((n) => n + 1), []);

  // 水平「上一批 / 下一批」导航（只在当前列表页内切换）
  const nav = useMemo<DrawerNav | undefined>(() => {
    if (!batchId) return undefined;
    const idx = pageItems.findIndex((item) => item.batchId === batchId);
    const navState: DrawerNav["state"] = listLoading ? "loading" : idx === -1 ? "detached" : "ready";
    return {
      orientation: "horizontal",
      prevLabel: "上一批",
      nextLabel: "下一批",
      state: navState,
      hasPrev: idx > 0,
      hasNext: idx >= 0 && idx < pageItems.length - 1,
      firstReason: "已经是第一批",
      lastReason: "已经是最后一批",
      loadingReason: "批次列表正在加载",
      detachedReason: "当前批次不在筛选结果里",
      onPrev: () => {
        if (idx > 0) onSelectBatch(pageItems[idx - 1]);
      },
      onNext: () => {
        if (idx >= 0 && idx < pageItems.length - 1) onSelectBatch(pageItems[idx + 1]);
      },
    };
  }, [batchId, pageItems, listLoading, onSelectBatch]);

  const valuation = useMemo(() => (activeBatch ? buildValuationRows(activeBatch) : null), [activeBatch]);

  // 角色与权限判断（严格走 ctx.access）
  const retryAct = activeBatch ? ctx.access.action("RETRY", activeBatch.actions) : { visible: false, enabled: false };
  const exportAct = activeBatch ? ctx.access.action("EXPORT", activeBatch.actions) : { visible: false, enabled: false };
  const voidBatchAct = activeBatch ? ctx.access.action("VOID", activeBatch.actions) : { visible: false, enabled: false };
  const canRetry = retryAct.visible && retryAct.enabled;
  const canExport = exportAct.visible && exportAct.enabled;
  const canVoidBatch = voidBatchAct.visible && voidBatchAct.enabled;

  // 码表是否展示「操作」列：仅当当前用户对本页码有任一原码/作废可见权限时展示，只读审计员和增长运营完全看不到该列
  const showCodeActionCol = useMemo(() => {
    if (!completed) return false;
    return codes.some((code) => (
      ctx.access.action("VIEW", code.actions).visible
      || ctx.access.action("COPY", code.actions).visible
      || ctx.access.action("VOID", code.actions).visible
    ));
  }, [completed, codes, ctx.access]);

  const hasAnyCodeMenu = useMemo(() => {
    if (!showCodeActionCol) return false;
    return codes.some((code) => {
      const voidAct = ctx.access.action("VOID", code.actions);
      return voidAct.visible && voidAct.enabled;
    });
  }, [showCodeActionCol, codes, ctx.access]);

  const stateMeta = activeBatch ? H6_STATE_META[activeBatch.state] : null;
  const matchingPending = pendingDirectWrite && activeBatch && pendingDirectWrite.batchId === activeBatch.batchId
    ? pendingDirectWrite
    : null;
  const pendingRetryable = matchingPending && !detailLoading && !detailError
    ? isPendingDirectWriteRetryable(matchingPending, ctx.access)
    : false;

  const blocked = matchingPending ? ORIGINAL_UNKNOWN_TEXT
    : detailLoading || detail?.batchId !== batchId || closeAfterVoid ? "正在加载批次详情…" : undefined;
  const codeBlocked = blocked ?? (codesLoading ? "正在加载…" : undefined);

  const renderValuationCell = (num: string | null, unit: string, fallbackText: string, full?: string) => {
    if (!num) return fallbackText;
    const content = (
      <>
        <span className="h6-val-num">{num}</span>
        {" "}
        <span className="h6-val-unit">{unit}</span>
      </>
    );
    return full ? (
      <span className="h6-val-cell" title={full} aria-label={full}>
        {content}
      </span>
    ) : (
      <span className="h6-val-cell">{content}</span>
    );
  };

  const renderValuationSection = (batch: H6Batch) => {
    if (!valuation) return null;
    return (
      <section className="h6-val-section" aria-label="批次估值对照">
        <div className="h6-detail-sec-head">
          <h3 className="h6-detail-sec-title">估值</h3>
          {valuation.changed ? (
            <span className="h6-detail-sec-changed">
              <span className="h6-val-changed-dot" aria-hidden="true" />
              批准时重算过，以批准时为准
            </span>
          ) : (
            <span className="h6-detail-sec-sub">按提交时和批准时各算一次</span>
          )}
        </div>
        <div className="h6-val-wrap">
          <table className="h6-val-table">
            <thead>
              <tr>
                <th scope="col">项</th>
                <th scope="col">提交时</th>
                <th scope="col">批准时</th>
              </tr>
            </thead>
            <tbody>
              {valuation.rows.map((row, index) => (
                <tr key={row.key} data-coverage={row.isCoverage ? "true" : undefined}>
                  <td>
                    <span className="h6-val-label">{row.label}</span>
                    {row.subLabel && (
                      <span
                        className="h6-val-sub"
                        title={row.subLabelFull ?? row.subLabel}
                        aria-label={row.subLabelFull ?? row.subLabel}
                      >
                        {row.subLabel}
                      </span>
                    )}
                  </td>
                  <td>
                    {renderValuationCell(row.submittedNum, row.unit, row.submittedText, row.submittedFull)}
                  </td>
                  {valuation.approved ? (
                    <td data-changed={row.changed ? "true" : undefined}>
                      {row.checkedText
                        ? renderValuationCell(row.checkedNum, row.unit, row.checkedText, row.checkedFull)
                        : "—"}
                    </td>
                  ) : index === 0 ? (
                    <td rowSpan={valuation.rows.length} data-unapproved="true">
                      未批准
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  };

  const renderActorsBlock = (batch: H6Batch) => {
    const maker = batch.maker ?? `管理员 #${batch.makerId}`;
    const checker = batch.checker ?? (batch.checkerId ? `管理员 #${batch.checkerId}` : null);
    return (
      <section className="h6-val-section" aria-label="提交与批准信息">
        <div className="h6-detail-sec-head">
          <h3 className="h6-detail-sec-title">提交与批准</h3>
        </div>
        <div className="h6-detail-chamber">
          <dl className="h6-detail-kv-list">
            <div className="h6-detail-kv-row">
              <dt>提交</dt>
              <dd>
                <AdminIdentityInline identity={batch.makerIdentity} fallback={<span>{maker}</span>} />
                {batch.submittedAt && (
                  <span className="h6-detail-kv-time">
                    {" · "}
                    <ListTime value={batch.submittedAt} />
                  </span>
                )}
              </dd>
            </div>
            <div className="h6-detail-kv-row">
              <dt>批准</dt>
              <dd data-weak={checker || batch.checkerIdentity ? undefined : ""}>
                {checker || batch.checkerIdentity ? (
                  <>
                    <AdminIdentityInline identity={batch.checkerIdentity} fallback={<span>{checker}</span>} />
                    {batch.approvedAt && (
                      <span className="h6-detail-kv-time">
                        {" · "}
                        <ListTime value={batch.approvedAt} />
                      </span>
                    )}
                  </>
                ) : (
                  "未批准"
                )}
              </dd>
            </div>
            <div className="h6-detail-kv-row">
              <dt>审批单</dt>
              <dd>
                {canReachA2 ? (
                  <Link
                    href={h6A2Href(batch, returnTo)}
                    prefetch={false}
                    className="rd-link h6-a2-link"
                  >
                    <span data-mono="">{batch.proposalId}</span>
                    <span>· 在「操作记录与审批」查看</span>
                    <ExternalLink size={12} aria-hidden />
                  </Link>
                ) : (
                  <span data-mono="">{batch.proposalId}</span>
                )}
              </dd>
            </div>
          </dl>
        </div>
      </section>
    );
  };

  const renderNonCompletedStatusBlock = (batch: H6Batch) => {
    if (batch.state === "GENERATING" || batch.state === "FAILED") {
      const missing = Math.max(0, batch.total - batch.generated);
      const progressText = `已生成 ${fmtNum(batch.generated)} 张，共 ${fmtNum(batch.total)} 张`;
      return (
        <div className="h6-progress-card">
          <span className="h6-detail-kicker">生成进度</span>
          <div className="h6-progress-num-row">
            <span className="h6-progress-big">{fmtNum(batch.generated)}</span>
            <span className="h6-progress-total">{`/ ${fmtNum(batch.total)} 张`}</span>
          </div>
          <div className="h6-progress-bar-wrap">
            <RatioBar
              quiet
              label="生成进度"
              value={batch.generated}
              total={Math.max(1, batch.total)}
              valueText={progressText}
              tone={batch.state === "FAILED" ? "danger" : "progress"}
            />
          </div>
          <p className="h6-progress-caption">
            {batch.state === "GENERATING"
              ? "整批生成完才能领取，有效期从那一刻起算"
              : batch.generated > 0
                ? `生成失败，还缺 ${fmtNum(missing)} 张；重试只补缺的，不重码`
                : `生成失败，首张前中断，还缺 ${fmtNum(missing)} 张；重试只补缺的，不重码`}
          </p>
        </div>
      );
    }

    if (batch.state === "APPROVED") {
      return (
        <Notice variant="bordered" tone="progress">
          {`已批准，排队生成：0 / ${fmtNum(batch.total)} 张还没开始生成。整批生成完才能领取。`}
        </Notice>
      );
    }

    if (batch.state === "PENDING") {
      if (batch.checkResult === "GIFT_CODE_COVERAGE_UNAVAILABLE") {
        return (
          <Notice variant="bordered" tone="warn" title="覆盖率读不出，仍待审">
            上次审批复检未能读出兑付覆盖率，系统未自动驳回，批次仍保留在「待审批」。兑付覆盖率恢复后可到「操作记录与审批」重新批准。
          </Notice>
        );
      }
      return (
        <Notice variant="bordered" tone="warn">
          待另一位超级管理员在「操作记录与审批」批准后开始生成；批准前不生成码，有效期未起算。
        </Notice>
      );
    }

    if (batch.state === "REJECTED") {
      const info = describeRejectedReason(batch);
      return info.auto ? (
        <Notice variant="bordered" tone="done" title={info.title}>
          {info.body}
        </Notice>
      ) : (
        <Notice variant="bordered" tone="done">
          {info.title}
        </Notice>
      );
    }

    if (batch.state === "WITHDRAWN") {
      return (
        <Notice variant="bordered" tone="done">
          已撤回，这一批不生效，不会生成码。
        </Notice>
      );
    }

    if (batch.state === "VOIDED") {
      const stoppedCount = batch.stopped > 0 ? batch.stopped : Math.max(0, batch.total - batch.generated);
      return (
        <Notice variant="bordered" tone="done">
          {`已作废：已生成的 ${fmtNum(batch.generated)} 张全部作废，剩余 ${fmtNum(stoppedCount)} 张停止生成。没生成完，不能查看、复制、导出原码。`}
        </Notice>
      );
    }

    return null;
  };

  const renderFooter = (batch: H6Batch) => {
    const a2Action = getH6A2Action({ proposalId: batch.proposalId, makerId: batch.makerId, state: batch.state });

    if (completed) {
      if (batch.state === "ACTIVE") {
        if (canVoidBatch || canExport || showCodeActionCol) {
          return (
            <div className="h6-drawer-footer">
              <div className="h6-drawer-footer-left">
                {canVoidBatch && (
                  <Button
                    variant="danger-outline"
                    icon={<Ban size={14} aria-hidden />}
                    disabledReason={blocked}
                    onClick={() => onOpenVoidBatch(batch)}
                  >
                    整批作废…
                  </Button>
                )}
              </div>
              <p className="h6-drawer-footer-note">查看、复制、导出原码每次都要填理由，系统留记录。</p>
              <div className="h6-drawer-footer-right">
                {canExport && (
                  <Button
                    icon={<Download size={14} aria-hidden />}
                    disabledReason={blocked}
                    onClick={() => onOpenExport(batch)}
                  >
                    导出…
                  </Button>
                )}
              </div>
            </div>
          );
        }
        return (
          <div className="h6-drawer-footer">
            <p className="h6-drawer-footer-note">
              {ctx.access.create
                ? "增长运营只看打码后的码。查看、复制、导出原码和作废只有超级管理员能做。"
                : "只读查看：码打码显示，不能查看、复制、导出原码或作废。"}
            </p>
          </div>
        );
      }

      // EXPIRED 或完整生成后的 VOIDED
      const endedPrefix = batch.state === "EXPIRED" ? "已过期，不能再作废；" : "已整批作废，不能再作废；";
      if (canExport || showCodeActionCol) {
        return (
          <div className="h6-drawer-footer">
            <p className="h6-drawer-footer-note">{`${endedPrefix}查看、复制、导出原码每次都要填理由。`}</p>
            <div className="h6-drawer-footer-right">
              {canExport && (
                <Button
                  icon={<Download size={14} aria-hidden />}
                  disabledReason={blocked}
                  onClick={() => onOpenExport(batch)}
                >
                  导出…
                </Button>
              )}
            </div>
          </div>
        );
      }
      return (
        <div className="h6-drawer-footer">
          <p className="h6-drawer-footer-note">
            {ctx.access.create ? "增长运营只看打码后的码。" : "只读查看：码打码显示。"}
          </p>
        </div>
      );
    }

    if (batch.state === "GENERATING") {
      return (
        <div className="h6-drawer-footer">
          <div className="h6-drawer-footer-left">
            {canVoidBatch && (
              <Button
                variant="danger-outline"
                icon={<Ban size={14} aria-hidden />}
                disabledReason={blocked}
                onClick={() => onOpenVoidBatch(batch)}
              >
                整批作废…
              </Button>
            )}
          </div>
          <p className="h6-drawer-footer-note">
            {canVoidBatch
              ? "整批作废要填操作理由，不可撤销"
              : "正在生成中；只有超级管理员可以整批作废。"}
          </p>
        </div>
      );
    }

    if (batch.state === "FAILED") {
      if (canVoidBatch || canRetry) {
        return (
          <div className="h6-drawer-footer">
            <div className="h6-drawer-footer-left">
              {canVoidBatch && (
                <Button
                  variant="danger-outline"
                  icon={<Ban size={14} aria-hidden />}
                  disabledReason={blocked}
                  onClick={() => onOpenVoidBatch(batch)}
                >
                  整批作废…
                </Button>
              )}
            </div>
            <p className="h6-drawer-footer-note">重试和作废都要填操作理由</p>
            <div className="h6-drawer-footer-right">
              {canRetry && (
                <Button
                  variant="primary"
                  icon={<RotateCcw size={14} aria-hidden />}
                  disabledReason={blocked}
                  onClick={() => onOpenRetry(batch)}
                >
                  重试…
                </Button>
              )}
            </div>
          </div>
        );
      }
      return (
        <div className="h6-drawer-footer">
          <p className="h6-drawer-footer-note">等超级管理员处理：重试或整批作废。</p>
        </div>
      );
    }

    if (batch.state === "APPROVED") {
      return (
        <div className="h6-drawer-footer">
          <p className="h6-drawer-footer-note">开始生成后，超级管理员可以整批作废。</p>
        </div>
      );
    }

    if (batch.state === "PENDING") {
      return (
        <div className="h6-drawer-footer">
          <p className="h6-drawer-footer-note">
            {a2Action === "withdraw"
              ? `审批单 ${batch.proposalId} 待另一位超级管理员批准。`
              : a2Action === "approve"
                ? `审批单 ${batch.proposalId} 等待在「操作记录与审批」审批。`
                : `待审批 · 审批单 ${batch.proposalId}。`}
          </p>
          <div className="h6-drawer-footer-right">
            {a2Action === "withdraw" && (
              <Link
                className="rd-btn h6-row-link"
                data-variant="secondary"
                href={h6A2Href(batch, returnTo)}
                prefetch={false}
              >
                <span className="rd-btn-face">
                  去撤回
                  <ExternalLink size={13} aria-hidden />
                </span>
              </Link>
            )}
            {a2Action === "approve" && (
              <Link
                className="rd-btn h6-row-link"
                data-variant="primary"
                href={h6A2Href(batch, returnTo)}
                prefetch={false}
              >
                <span className="rd-btn-face">
                  去审批
                  <ExternalLink size={13} aria-hidden />
                </span>
              </Link>
            )}
          </div>
        </div>
      );
    }

    if (batch.state === "REJECTED" || batch.state === "WITHDRAWN") {
      const label = batch.state === "REJECTED" ? "驳回原因" : "撤回记录";
      return (
        <div className="h6-drawer-footer">
          <p className="h6-drawer-footer-note">{`${label}在「操作记录与审批」的审批单 ${batch.proposalId}`}</p>
          {canReachA2 && (
            <div className="h6-drawer-footer-right">
              <Link
                className="rd-btn h6-row-link"
                data-variant="secondary"
                href={h6A2Href(batch, returnTo)}
                prefetch={false}
              >
                <span className="rd-btn-face">
                  打开审批单
                  <ExternalLink size={13} aria-hidden />
                </span>
              </Link>
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="h6-drawer-footer">
        <p className="h6-drawer-footer-note">已作废，没有可做的操作。</p>
      </div>
    );
  };

  const renderCompletedRightCol = (batch: H6Batch) => {
    const distSegments = [
      { key: "claimed", label: "已领", value: batch.claimed, tone: "ok" as const, text: `已领 ${fmtNum(batch.claimed)} 张` },
      { key: "unclaimed", label: "未领", value: batch.unclaimed, tone: "neutral" as const, text: `未领 ${fmtNum(batch.unclaimed)} 张` },
      { key: "voided", label: "已作废", value: batch.voided, tone: "danger" as const, text: `已作废 ${fmtNum(batch.voided)} 张` },
      { key: "expired", label: "已过期", value: batch.expired, tone: "warn" as const, text: `已过期 ${fmtNum(batch.expired)} 张` },
    ];

    const distLegend = (
      <ul className="h6-dist-grid" aria-label="码状态计数">
        {distSegments.map((seg) => (
          <li key={seg.key} className="h6-dist-cell" data-zero={seg.value === 0 ? "true" : undefined}>
            <span className="h6-dist-label">
              <span
                className="rd-chart-swatch"
                data-tone={seg.tone}
                data-zero={seg.value === 0 ? "" : undefined}
                aria-hidden
              />
              {seg.label}
            </span>
            <span className="h6-dist-value">{fmtNum(seg.value)}</span>
          </li>
        ))}
      </ul>
    );

    return (
      <section className="h6-detail-col" aria-label="码列表">
        <div className="h6-detail-sec-head">
          <h3 className="h6-detail-sec-title">码 · 按序号</h3>
          <span className="h6-detail-sec-sub">四种状态合计 = 已生成张数</span>
        </div>

        <div className="h6-dist-wrap">
          {batch.generated > 0 ? (
            <SegmentBar quiet label="码状态分布" segments={distSegments} legend={distLegend} />
          ) : (
            distLegend
          )}
        </div>

        {drawerNotice && renderDrawerNotice(drawerNotice)}

        <div className="h6-code-table-wrap">
          {codesError ? (
            <BlockState
              state="error"
              title="码列表加载失败"
              detail={codesError}
              retrying={codesLoading}
              onRetry={reloadCodes}
            />
          ) : !codesLoading && codes.length === 0 ? (
            <BlockState state="empty" title="当前页没有可显示的码" />
          ) : (
            <>
              <Table label={`批次 ${batch.batchId} 礼品码列表`} className="h6-code-table">
                <thead>
                  <tr>
                    <Th>序号</Th>
                    <Th>码</Th>
                    <Th>状态</Th>
                    <Th>领取 · 用户编码</Th>
                    {showCodeActionCol && <Th align="right" sticky="end">操作</Th>}
                  </tr>
                </thead>
                <tbody>
                  {codesLoading && codes.length === 0 ? (
                    <TableLoading columns={showCodeActionCol ? 5 : 4} rows={5} />
                  ) : (
                    codes.map((code) => {
                      const codeMeta = H6_CODE_STATE_META[code.state];
                      const viewAct = ctx.access.action("VIEW", code.actions);
                      const revealed = viewAct.visible && viewAct.enabled ? revealedCodes[code.serial] : undefined;
                      const highlighted = Boolean(revealed) || highlightedSerial === code.serial;
                      const copyAct = ctx.access.action("COPY", code.actions);
                      const voidAct = ctx.access.action("VOID", code.actions);
                      const canVoidThis = voidAct.visible && voidAct.enabled;
                      const menuItems: MoreMenuItem[] = canVoidThis
                        ? [
                            {
                              key: "void-code",
                              label: "作废这张码…",
                              icon: <Ban size={14} aria-hidden />,
                              danger: true,
                              disabledReason: codeBlocked,
                              onSelect: () => onOpenVoidCode(batch, code),
                            },
                          ]
                        : [];

                      return (
                        <Tr key={code.serial} data-highlighted={highlighted ? "true" : undefined}>
                          <Td>
                            <span className="h6-code-serial">{fmtNum(code.serial)}</span>
                          </Td>
                          <Td>
                            {revealed ? (
                              <span className="h6-code-plain" aria-label={`序号 ${code.serial} 原码`}>
                                {splitPlaintextGroups(revealed).map((group, idx) => (
                                  <Fragment key={idx}>
                                    {idx > 0 && " "}
                                    <span className="h6-code-plain-group">{group}</span>
                                  </Fragment>
                                ))}
                              </span>
                            ) : (
                              <MaskedGiftCode code={code.maskedCode} />
                            )}
                          </Td>
                          <Td>
                            <StatusTag tone={codeMeta.tone}>{codeMeta.label}</StatusTag>
                          </Td>
                          <Td>
                            {code.claimedAt || code.userCode ? (
                              <Cell
                                main={code.claimedAt ? <ListTime value={code.claimedAt} /> : "—"}
                                sub={code.userCode ? <span className="h6-code-user">{code.userCode}</span> : undefined}
                              />
                            ) : (
                              <span className="h6-zero">—</span>
                            )}
                          </Td>
                          {showCodeActionCol && (
                            <Td align="right" sticky="end">
                              <span className="h6-code-actions">
                                {viewAct.visible && (
                                  revealed ? (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      icon={<EyeOff size={13} aria-hidden />}
                                      onClick={() => onHidePlaintext(code.serial)}
                                    >
                                      隐藏
                                    </Button>
                                  ) : (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      icon={<Eye size={13} aria-hidden />}
                                      disabled={!viewAct.enabled}
                                      disabledReason={codeBlocked}
                                      onClick={() => onOpenViewCode(batch, code)}
                                    >
                                      查看
                                    </Button>
                                  )
                                )}
                                {copyAct.visible && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    icon={<Copy size={13} aria-hidden />}
                                    disabled={!copyAct.enabled}
                                    disabledReason={codeBlocked}
                                    onClick={() => onOpenCopyCode(batch, code)}
                                  >
                                    复制
                                  </Button>
                                )}
                                {menuItems.length > 0 ? (
                                  <MoreMenu
                                    label={`序号 ${fmtNum(code.serial)} 更多操作`}
                                    items={menuItems}
                                    separateDanger
                                  />
                                ) : hasAnyCodeMenu ? (
                                  <span className="h6-code-more-gap" aria-hidden="true" />
                                ) : null}
                              </span>
                            </Td>
                          )}
                        </Tr>
                      );
                    })
                  )}
                </tbody>
              </Table>

              {batch.generated > 0 && (
                <div className="h6-code-pager">
                  <Pager
                    label="批次礼品码"
                    unit="张"
                    rangeLabel={({ from, to }) => `序号 ${fmtNum(from)}–${fmtNum(to)}`}
                    jump
                    total={batch.generated}
                    page={codePage}
                    pageSize={codePageSize}
                    sizes={H6_CODE_PAGE_SIZES}
                    loading={codesLoading}
                    onPage={(nextPage) => { onPageChange(); setCodes([]); setCodePage(nextPage); }}
                    onPageSize={(nextSize) => {
                      onPageChange();
                      setCodes([]);
                      setCodePageSize(nextSize);
                      setCodePage(1);
                    }}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </section>
    );
  };

  return (
    <Drawer
      open={open && Boolean(batchId)}
      onClose={onClose}
      title="批次详情"
      icon={Gift}
      tone="neutral"
      size={completed ? "wide" : "default"}
      nav={nav}
      sub={
        batchId ? (
          <span className="h6-drawer-sub-row">
            <span data-mono="">{batchId}</span>
            {stateMeta && (
              <StatusTag tone={stateMeta.tone} filled>
                {stateMeta.label}
              </StatusTag>
            )}
          </span>
        ) : undefined
      }
      footer={activeBatch ? renderFooter(activeBatch) : undefined}
    >
      {detailError && !activeBatch ? (
        <BlockState
          state="error"
          title="批次详情加载失败"
          detail={detailError}
          retrying={detailLoading}
          onRetry={reloadDetail}
        />
      ) : !activeBatch ? (
        <BlockState state="loading" title="正在加载批次详情…" />
      ) : completed ? (
        <div className="h6-detail-wide-grid">
          <div className="h6-detail-col">
            <div className="h6-detail-rewards">
              <span className="h6-detail-kicker">每张内容</span>
              <div className="h6-detail-reward-list">{renderRewardItems(activeBatch)}</div>
            </div>

            {matchingPending && (
              <H6PendingDirectWriteBanner
                pending={matchingPending}
                retryable={pendingRetryable}
                onVerify={onVerifyPendingDirectWrite}
                onRetry={onRetryPendingDirectWrite}
                onRelease={onReleasePendingDirectWrite}
              />
            )}

            <div className="h6-detail-chamber">
              <dl className="h6-detail-kv-list">
                <div className="h6-detail-kv-row">
                  <dt>生成</dt>
                  <dd>
                    已全部生成
                    {activeBatch.startsAt && (
                      <span className="h6-detail-kv-time">
                        {" · "}
                        <ListTime value={activeBatch.startsAt} />
                      </span>
                    )}
                  </dd>
                </div>
                <div className="h6-detail-kv-row">
                  <dt>每位用户最多领</dt>
                  <dd>{activeBatch.perUser === null ? "不限" : `${fmtNum(activeBatch.perUser)} 张`}</dd>
                </div>
                <div className="h6-detail-kv-row">
                  <dt>有效天数</dt>
                  <dd>{`${fmtNum(activeBatch.validDays)} 天`}</dd>
                </div>
                <div className="h6-detail-kv-row">
                  <dt>{`有效期（${zone.label}）`}</dt>
                  <dd data-weak={activeBatch.startsAt && activeBatch.endsAt ? undefined : ""}>
                    {activeBatch.startsAt && activeBatch.endsAt ? (
                      <span className="h6-detail-kv-stack">
                        <span>
                          <ListTime value={activeBatch.startsAt} /> 至
                        </span>
                        <span>
                          <ListTime value={activeBatch.endsAt} />
                        </span>
                      </span>
                    ) : (
                      "未起算"
                    )}
                  </dd>
                </div>
              </dl>
            </div>

            {renderValuationSection(activeBatch)}
            {renderActorsBlock(activeBatch)}
          </div>

          {renderCompletedRightCol(activeBatch)}
        </div>
      ) : (
        <div className="h6-detail-narrow">
          <div className="h6-detail-rewards">
            <span className="h6-detail-kicker">每张内容</span>
            <div className="h6-detail-reward-list">{renderRewardItems(activeBatch)}</div>
          </div>

          {matchingPending && (
            <H6PendingDirectWriteBanner
              pending={matchingPending}
              retryable={pendingRetryable}
              onVerify={onVerifyPendingDirectWrite}
              onRetry={onRetryPendingDirectWrite}
              onRelease={onReleasePendingDirectWrite}
            />
          )}

          {renderNonCompletedStatusBlock(activeBatch)}

          <div className="h6-detail-chamber">
            <dl className="h6-detail-kv-list">
              <div className="h6-detail-kv-row">
                <dt>张数</dt>
                <dd>
                  {`${fmtNum(activeBatch.total)} 张`}
                  {activeBatch.stopped > 0 && (
                    <span className="h6-detail-kv-time">
                      {` · 已生成 ${fmtNum(activeBatch.generated)} · 停止生成 ${fmtNum(activeBatch.stopped)}`}
                    </span>
                  )}
                </dd>
              </div>
              <div className="h6-detail-kv-row">
                <dt>每位用户最多领</dt>
                <dd>{activeBatch.perUser === null ? "不限" : `${fmtNum(activeBatch.perUser)} 张`}</dd>
              </div>
              <div className="h6-detail-kv-row">
                <dt>有效天数</dt>
                <dd>{`${fmtNum(activeBatch.validDays)} 天`}</dd>
              </div>
              <div className="h6-detail-kv-row">
                <dt>{`有效期至（${zone.label}）`}</dt>
                <dd data-weak={activeBatch.endsAt ? undefined : ""}>
                  {activeBatch.endsAt ? <ListTime value={activeBatch.endsAt} /> : "未起算"}
                </dd>
              </div>
              <div className="h6-detail-kv-row">
                <dt>提交人</dt>
                <dd>
                  <AdminIdentityInline identity={activeBatch.makerIdentity} fallback={<span>{activeBatch.maker ?? `管理员 #${activeBatch.makerId}`}</span>} />
                  {activeBatch.submittedAt && (
                    <span className="h6-detail-kv-time">
                      {" · "}
                      <ListTime value={activeBatch.submittedAt} />
                    </span>
                  )}
                </dd>
              </div>
              {(() => {
                const autoRejected = activeBatch.state === "REJECTED" && describeRejectedReason(activeBatch).auto;
                const checkerName = activeBatch.checker ?? (activeBatch.checkerId ? `管理员 #${activeBatch.checkerId}` : null);
                const hasChecker = Boolean(checkerName || activeBatch.checkerIdentity);
                return (
                  <div className="h6-detail-kv-row">
                    <dt>{autoRejected ? "驳回" : activeBatch.state === "REJECTED" && (activeBatch.checker || activeBatch.checkerIdentity) ? "驳回人" : "批准人"}</dt>
                    {autoRejected ? (
                      <dd>
                        <span>
                          {hasChecker ? <>系统自动（<AdminIdentityInline identity={activeBatch.checkerIdentity} fallback={checkerName} /> 批准时复检未通过）</> : "系统自动（批准时复检未通过）"}
                        </span>
                        {activeBatch.approvedAt && (
                          <span className="h6-detail-kv-time">
                            {" · "}
                            <ListTime value={activeBatch.approvedAt} />
                          </span>
                        )}
                      </dd>
                    ) : (
                      <dd data-weak={hasChecker ? undefined : ""}>
                        {hasChecker ? (
                          <>
                            <AdminIdentityInline identity={activeBatch.checkerIdentity} fallback={<span>{checkerName}</span>} />
                            {activeBatch.approvedAt && (
                              <span className="h6-detail-kv-time">
                                {" · "}
                                <ListTime value={activeBatch.approvedAt} />
                              </span>
                            )}
                          </>
                        ) : (
                          "未批准"
                        )}
                      </dd>
                    )}
                  </div>
                );
              })()}
              <div className="h6-detail-kv-row">
                <dt>审批单</dt>
                <dd>
                  {canReachA2
                    && activeBatch.state !== "PENDING"
                    && activeBatch.state !== "REJECTED"
                    && activeBatch.state !== "WITHDRAWN" ? (
                    <Link
                      href={h6A2Href(activeBatch, returnTo)}
                      prefetch={false}
                      className="rd-link h6-a2-link"
                    >
                      <span data-mono="">{activeBatch.proposalId}</span>
                      <span>· 在「操作记录与审批」查看</span>
                      <ExternalLink size={12} aria-hidden />
                    </Link>
                  ) : (
                    <span data-mono="">{activeBatch.proposalId}</span>
                  )}
                </dd>
              </div>
            </dl>
          </div>

          {renderValuationSection(activeBatch)}

          {(activeBatch.state === "GENERATING" || activeBatch.state === "FAILED") && (
            <Notice variant="bordered" tone="neutral">
              {`整批生成完之前，不能查看、复制、导出原码，也不能按张作废${canVoidBatch ? "；只能整批作废" : ""}。${
                activeBatch.generated > 0
                  ? `已生成的 ${fmtNum(activeBatch.generated)} 张都是未领。`
                  : "当前还没有生成可用码。"
              }`}
            </Notice>
          )}
        </div>
      )}
    </Drawer>
  );
}
