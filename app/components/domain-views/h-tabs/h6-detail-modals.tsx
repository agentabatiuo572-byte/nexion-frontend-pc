"use client";

import { useMemo } from "react";
import { Ban, Copy, Download, FileText, Layers, Lock, ShieldCheck } from "lucide-react";
import {
  Button,
  Fact,
  Facts,
  IrreversibleTag,
  Notice,
  ReleaseModal,
  Segments,
  StatusTag,
} from "@/app/components/rd";
import { h6ReasonLength } from "@/lib/admin/h-client";
import type { H6Batch, H6Code } from "@/lib/admin/h6-contract";
import { fmtNum } from "@/lib/format";
import { OperationConfirmModal, type IconName, type OperatorBriefKind } from "../design-kit";
import { H6_STATE_META, MaskedGiftCode, formatClaimRewards } from "./h6-display";
import {
  H6_CODE_STATE_META,
  computeExportSegments,
  describeRetryBlocked,
  exportModeLabel,
  type H6ExportMode,
  type H6ExportMismatchState,
  type H6PendingDirectWrite,
  type H6RetryBlockedState,
} from "./h6-detail-helpers";

export type H6ActiveModal =
  | {
      kind: "view";
      batch: H6Batch;
      code: H6Code;
      traceFail?: boolean;
      resetReason?: number;
      initialReason?: string;
      error?: string | null;
    }
  | {
      kind: "copy";
      batch: H6Batch;
      code: H6Code;
      traceFail?: boolean;
      resetReason?: number;
      initialReason?: string;
      error?: string | null;
    }
  | {
      kind: "export";
      batch: H6Batch;
      mode: H6ExportMode;
      segment: number;
      attemptSeq: number;
      mismatch?: H6ExportMismatchState | null;
      initialReason?: string;
      error?: string | null;
    }
  | {
      kind: "void-batch";
      batch: H6Batch;
      initialReason?: string;
      error?: string | null;
    }
  | {
      kind: "void-code";
      batch: H6Batch;
      code: H6Code;
      initialReason?: string;
      error?: string | null;
    }
  | {
      kind: "retry";
      batch: H6Batch;
      blocked?: H6RetryBlockedState | null;
      initialReason?: string;
      error?: string | null;
    };

export interface H6DetailModalsProps {
  modal: H6ActiveModal | null;
  canVoidBatch: boolean;
  releaseTarget: H6PendingDirectWrite | null;
  onCloseModal: () => void;
  onChangeExportMode: (mode: H6ExportMode) => void;
  onChangeExportSegment: (segment: number) => void;
  onSwapRetryToVoidBatch: (batch: H6Batch) => void;
  onSubmitModal: (modal: H6ActiveModal, reason: string) => Promise<void>;
  onCancelRelease: () => void;
  onConfirmRelease: (pending: H6PendingDirectWrite) => void;
}

function formatExportRangeWithRows(raw: string | null | undefined): string {
  if (!raw) return "—";
  const m = /^\s*(\d[\d,]*)\s*[-–—~]\s*(\d[\d,]*)\s*$/.exec(raw);
  if (m) {
    const start = Number(m[1].replace(/,/g, ""));
    const end = Number(m[2].replace(/,/g, ""));
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
      const rows = end - start + 1;
      return `序号 ${fmtNum(start)}–${fmtNum(end)} · ${fmtNum(rows)} 行`;
    }
  }
  return `序号 ${raw}`;
}

function renderExportMismatchNotice(mismatch: H6ExportMismatchState, segmentNumber: number) {
  const expectedRangePart = formatExportRangeWithRows(mismatch.expectedRange);
  const actualRangePart = formatExportRangeWithRows(mismatch.actualRange);
  const expectedText = `${exportModeLabel(mismatch.expectedMode)} · ${expectedRangePart}`;
  const actualText = `${mismatch.actualMode ? exportModeLabel(mismatch.actualMode) : "缺失"} · ${mismatch.actualRange ? actualRangePart : "缺失"}`;
  const mismatchKind =
    mismatch.actualMode
    && mismatch.actualMode !== mismatch.expectedMode
    && expectedRangePart === actualRangePart
      ? "模式不符"
      : "范围不符";
  const detail = mismatch.missingHeader
    ? `选的是「${expectedText}」，实际收到的模式是「${mismatch.actualMode ? exportModeLabel(mismatch.actualMode) : "缺失"}」、序号范围是「${mismatch.actualRange ? actualRangePart : "缺失"}」，无法确认是这一段。请重新导出第 ${fmtNum(segmentNumber)} 段，理由要重新填。`
    : `选的是「${expectedText}」，实际下载到的文件是「${actualText}」，${mismatchKind}。请重新导出第 ${fmtNum(segmentNumber)} 段，理由要重新填。`;
  return (
    <Notice variant="bordered" tone="danger" title="这次导出不算成功，文件没有保存。">
      {detail}
    </Notice>
  );
}

export function H6DetailModals({
  modal,
  canVoidBatch,
  releaseTarget,
  onCloseModal,
  onChangeExportMode,
  onChangeExportSegment,
  onSwapRetryToVoidBatch,
  onSubmitModal,
  onCancelRelease,
  onConfirmRelease,
}: H6DetailModalsProps) {
  const exportSegments = useMemo(() => {
    if (!modal || modal.kind !== "export") return [];
    return computeExportSegments(modal.batch.generated);
  }, [modal]);

  if (releaseTarget) {
    return (
      <ReleaseModal
        label={`${releaseTarget.actionLabel}（${releaseTarget.batchId}${releaseTarget.serial != null ? ` · 序号 ${fmtNum(releaseTarget.serial)}` : ""}）`}
        explain="请先刷新列表或批次详情，核实该操作是否已在服务端生效，再决定是否解除本地待确认条。"
        onCancel={onCancelRelease}
        onConfirm={() => onConfirmRelease(releaseTarget)}
      />
    );
  }

  if (!modal) return null;

  // 统一渲染在同一个 OperationConfirmModal 节点下，支持「重试复检不通过 → 整批作废」通过 inputScope 原位切换，不叠第二层弹窗（PG-38）
  let title = "";
  let action = "";
  let icon: IconName = "shield";
  let briefKind: OperatorBriefKind = "record";
  let statedBrief: { impact: string; check: string } = { impact: "", check: "" };
  let effect: React.ReactNode = null;
  let facts: React.ReactNode = null;
  let content: React.ReactNode = null;
  let confirmLabel = "确认提交";
  let confirmTone: "primary" | "danger" = "primary";
  let cancelLabel = "取消";
  let reasonPlaceholder = "写清工单号和核对原因";
  let footerNote: React.ReactNode = undefined;
  let footerAction: React.ReactNode = undefined;
  let wide = false;
  let inputsFrozen = false;
  let buttonDisabledReason: React.ReactNode = undefined;
  let inputScope = `${modal.kind}:${modal.batch.batchId}`;

  if (modal.kind === "view") {
    title = "查看原码";
    action = "查看礼品码原码";
    icon = "eye";
    briefKind = "record";
    statedBrief = {
      impact: "仅在当前抽屉临时显示这张原码，点「隐藏」、切换批次或关闭抽屉后不再显示。",
      check: "核对批次号、码序号与客服工单，理由写清查看依据。",
    };
    effect = (
      <>
        <StatusTag tone="neutral" icon={FileText} filled>每次都留记录</StatusTag>
        <StatusTag tone="neutral" icon={Lock} filled>只有超级管理员能看</StatusTag>
      </>
    );
    facts = (
      <Facts>
        <Fact k="批次"><span data-mono="">{modal.batch.batchId}</span></Fact>
        <Fact k="码序号"><span className="h6-tnum">{fmtNum(modal.code.serial)}</span></Fact>
        <Fact k="当前状态">{H6_CODE_STATE_META[modal.code.state].label}</Fact>
      </Facts>
    );
    content = (modal.traceFail || modal.error) ? (
      <div className="h6-modal-stack">
        {modal.traceFail && (
          <Notice variant="bordered" tone="danger" title="没显示原码：这次的操作记录没写进去。">
            记录写不进去就不给原码。理由还在，稍后再点一次。
          </Notice>
        )}
        {modal.error && (
          <Notice variant="bordered" tone="danger">{modal.error}</Notice>
        )}
      </div>
    ) : undefined;
    reasonPlaceholder = "写清工单号和核对原因";
    footerNote = "记录写不进去就不显示原码";
    confirmLabel = modal.traceFail ? "再试一次" : "显示原码";
    inputScope = `view:${modal.batch.batchId}:${modal.code.serial}:${modal.resetReason ?? 0}`;
  } else if (modal.kind === "copy") {
    title = "复制原码";
    action = "复制礼品码原码";
    icon = "doc";
    briefKind = "record";
    statedBrief = {
      impact: "将 24 位原码（不含空格）复制到剪贴板，供直接发给目标用户。",
      check: "核对批次号和码序号，复制后勿在非受控渠道转发。",
    };
    effect = (
      <>
        <StatusTag tone="neutral" icon={FileText} filled>每次都留记录</StatusTag>
        <StatusTag tone="neutral" icon={Copy} filled>和查看分开记录</StatusTag>
      </>
    );
    facts = (
      <Facts>
        <Fact k="批次"><span data-mono="">{modal.batch.batchId}</span></Fact>
        <Fact k="码序号"><span className="h6-tnum">{fmtNum(modal.code.serial)}</span></Fact>
        <Fact k="当前状态">{H6_CODE_STATE_META[modal.code.state].label}</Fact>
      </Facts>
    );
    content = (modal.traceFail || modal.error) ? (
      <div className="h6-modal-stack">
        {modal.traceFail && (
          <Notice variant="bordered" tone="danger" title="没复制原码：这次的操作记录没写进去。">
            记录写不进去就不给原码。理由还在，稍后再点一次。
          </Notice>
        )}
        {modal.error && (
          <Notice variant="bordered" tone="danger">{modal.error}</Notice>
        )}
      </div>
    ) : undefined;
    reasonPlaceholder = "写清工单号和核对原因";
    footerNote = "复制后系统外的转发无法记录";
    confirmLabel = modal.traceFail ? "再试一次" : "复制原码";
    inputScope = `copy:${modal.batch.batchId}:${modal.code.serial}:${modal.resetReason ?? 0}`;
  } else if (modal.kind === "export") {
    const selectedSeg = exportSegments.find((s) => s.segment === modal.segment) ?? exportSegments[0];
    wide = true;
    title = "导出礼品码";
    action = "导出礼品码（CSV）";
    icon = "download";
    briefKind = "export";
    statedBrief = {
      impact: "按所选模式与分段导出 CSV 文件；保存前核对实际模式与范围。",
      check: "确认导出模式、分段范围和接收人，理由写清用途。",
    };
    effect = (
      <>
        <StatusTag tone="neutral" icon={Layers} filled>每段最多 100,000 行</StatusTag>
        <StatusTag tone="neutral" icon={Download} filled>直接下载 CSV</StatusTag>
        <StatusTag tone="neutral" icon={FileText} filled>每次都留记录</StatusTag>
      </>
    );
    facts = (
      <Facts>
        <Fact k="批次"><span data-mono="">{modal.batch.batchId}</span></Fact>
        <Fact k="已生成"><span className="h6-tnum">{`${fmtNum(modal.batch.generated)} 张`}</span></Fact>
      </Facts>
    );
    content = (
      <div className="h6-modal-stack">
        {modal.mismatch && renderExportMismatchNotice(modal.mismatch, selectedSeg?.segment ?? modal.segment)}
        {modal.error && <Notice variant="bordered" tone="danger">{modal.error}</Notice>}

        <div className="h6-export-group">
          <span className="h6-export-label">导出内容</span>
          <Segments
            label="导出内容"
            value={modal.mode}
            onChange={onChangeExportMode}
            items={[
              { value: "FULL", label: "完整 · 原码" },
              { value: "MASKED", label: "脱敏 · 只显示前 4 位和后 4 位" },
            ]}
          />
        </div>

        <div className="h6-export-group">
          <span className="h6-export-label">
            选一段
            <span className="h6-export-label-hint">按码序号每 10 万张一段</span>
          </span>
          <div className="h6-seg-list" role="radiogroup" aria-label="导出分段">
            {exportSegments.map((seg) => {
              const checked = selectedSeg?.segment === seg.segment;
              return (
                <label
                  key={seg.segment}
                  className="h6-seg-option"
                  data-selected={checked ? "true" : undefined}
                >
                  <input
                    type="radio"
                    name="h6-export-segment"
                    checked={checked}
                    onChange={() => onChangeExportSegment(seg.segment)}
                  />
                  <span className="h6-seg-name">{`第 ${seg.segment} 段`}</span>
                  <span className="h6-seg-range">{`序号 ${fmtNum(seg.start)} – ${fmtNum(seg.end)}`}</span>
                  <span className="h6-seg-rows">{`${fmtNum(seg.rows)} 行`}</span>
                </label>
              );
            })}
          </div>
          <p className="h6-export-hint">
            CSV 共 3 列：序号、礼品码（完整导出是原码，脱敏导出是打码）、当前状态（未领、已领、已过期、已作废）。
          </p>
        </div>

        {modal.mode === "FULL" ? (
          <Notice variant="bordered" tone="warn" title="导出后在系统外的转发无法记录。">
            文件里是能直接领取的原码，只发给目标用户，妥善保管。
          </Notice>
        ) : (
          <Notice variant="bordered" tone="warn">
            脱敏导出仅包含前 4 位和后 4 位打码串，用于核对发放与领取状态；如需发放原码请切换到「完整 · 原码」。
          </Notice>
        )}
      </div>
    );
    reasonPlaceholder = "写清导出用途和接收人";
    footerNote = "下载后核对实际导出的模式和范围";
    confirmLabel = selectedSeg
      ? modal.mismatch
        ? `重新导出第 ${selectedSeg.segment} 段`
        : `导出第 ${selectedSeg.segment} 段 · ${fmtNum(selectedSeg.rows)} 行`
      : "导出";
    buttonDisabledReason = selectedSeg ? undefined : "当前批次没有可导出的码";
    // 导出头不符后递增 attemptSeq，通过 inputScope 清空理由，同时保留外层受控的 mode 和 segment
    inputScope = `export:${modal.batch.batchId}:${modal.attemptSeq}`;
  } else if (modal.kind === "void-batch") {
    const isActive = modal.batch.state === "ACTIVE";
    const isGenerating = modal.batch.state === "GENERATING";
    const stopCount = Math.max(0, modal.batch.total - modal.batch.generated);
    const unaffected = modal.batch.claimed + modal.batch.voided;

    title = "整批作废";
    action = "整批作废礼品码";
    icon = "alert";
    confirmTone = "danger";
    briefKind = "emergency";
    statedBrief = isActive
      ? {
          impact: "将作废这一批中尚未被领取的礼品码。",
          check: "核对批次号和将作废张数，理由写清作废依据。",
        }
      : isGenerating
        ? {
            impact: "将作废这一批已生成的码，并立即停止剩余张数的生成。",
            check: "核对批次号、已生成待作废张数与停止生成张数，理由写清作废依据。",
          }
        : {
            impact: "将作废这一批已生成的码，放弃补生成剩余张数。",
            check: "核对批次号、已生成待作废张数与停止生成张数，理由写清作废依据。",
          };
    const voidBatchNote = isActive
      ? "只作废未领取的码；作废后用户再输入这些码会看到「已作废」。一次完成：确认那一刻仍未领的码全部作废，没成功就一张都不作废。"
      : isGenerating
        ? "还没人领过，作废后这一批不再生成，也不能恢复。以确认时的实际数为准。一次完成：已生成的码全部作废、剩下的停止生成，没成功就都不变。"
        : "作废后不再重试，剩余张数不再生成，也不能恢复。一次完成：已生成的码全部作废、剩下的停止生成，没成功就都不变。";
    // VS-106：生效方式用进行中蓝「立即生效」，不可逆配红底「不可撤销」（定稿文案 h6-copy）
    effect = (
      <>
        <StatusTag tone="progress" filled>立即生效</StatusTag>
        <IrreversibleTag>不可撤销</IrreversibleTag>
      </>
    );
    facts = (
      <Facts>
        <Fact k="批次"><span data-mono="">{modal.batch.batchId}</span></Fact>
        <Fact k="每张内容">{formatClaimRewards(modal.batch)}</Fact>
        <Fact k="当前">
          <span className="h6-tnum">
            {isActive
              ? `已全部生成 · 共 ${fmtNum(modal.batch.total)} 张`
              : `${fmtNum(modal.batch.generated)} / ${fmtNum(modal.batch.total)} 张 · ${H6_STATE_META[modal.batch.state].label}`}
          </span>
        </Fact>
      </Facts>
    );
    content = (
      <div className="h6-modal-stack">
        {modal.error && <Notice variant="bordered" tone="danger">{modal.error}</Notice>}
        <div className="h6-impact-grid">
          <div className="h6-impact-tile" data-tone="danger">
            <span className="h6-impact-label">
              {isActive ? "未领取，将作废" : "已生成待作废"}
            </span>
            <div className="h6-impact-num-row">
              <span className="h6-impact-num">
                {fmtNum(isActive ? modal.batch.unclaimed : modal.batch.generated)}
              </span>
              <span className="h6-impact-unit">张</span>
            </div>
          </div>
          <div className="h6-impact-tile">
            <span className="h6-impact-label">{isActive ? "不计入" : "停止生成"}</span>
            <div className="h6-impact-num-row">
              <span className="h6-impact-num">{fmtNum(isActive ? unaffected : stopCount)}</span>
              <span className="h6-impact-unit">张</span>
            </div>
            {isActive && (
              <>
                <span className="h6-impact-sub">
                  {`已领取 ${fmtNum(modal.batch.claimed)} · 已作废 ${fmtNum(modal.batch.voided)}`}
                </span>
                <span className="h6-impact-sub">已领取的奖励不收回</span>
              </>
            )}
          </div>
        </div>
        <p className="h6-impact-note">{voidBatchNote}</p>
      </div>
    );
    reasonPlaceholder = "写清作废原因，如码外泄或活动取消";
    confirmLabel = "作废这一批";
    inputScope = `void-batch:${modal.batch.batchId}`;
  } else if (modal.kind === "void-code") {
    title = "作废这张码";
    action = "作废单张礼品码";
    icon = "alert";
    confirmTone = "danger";
    briefKind = "emergency";
    statedBrief = {
      impact: "作废后用户再输入这张码会看到「已作废」。只影响这一张，不影响同批其他码。",
      check: "核对批次号、码序号与打码值，理由写清作废原因。",
    };
    effect = (
      <>
        <StatusTag tone="progress" filled>立即生效</StatusTag>
        <IrreversibleTag>不能撤销</IrreversibleTag>
      </>
    );
    facts = (
      <Facts>
        <Fact k="批次"><span data-mono="">{modal.batch.batchId}</span></Fact>
        <Fact k="码序号"><span className="h6-tnum">{fmtNum(modal.code.serial)}</span></Fact>
        <Fact k="码"><MaskedGiftCode code={modal.code.maskedCode} /></Fact>
        <Fact k="当前状态">{H6_CODE_STATE_META[modal.code.state].label}</Fact>
      </Facts>
    );
    content = modal.error ? (
      <Notice variant="bordered" tone="danger">{modal.error}</Notice>
    ) : undefined;
    reasonPlaceholder = "写清作废原因，如码外泄或活动取消";
    confirmLabel = "作废这张码";
    inputScope = `void-code:${modal.batch.batchId}:${modal.code.serial}`;
  } else if (modal.kind === "retry") {
    const missing = Math.max(0, modal.batch.total - modal.batch.generated);
    const blockedInfo = modal.blocked ? describeRetryBlocked(modal.blocked, modal.batch) : null;

    title = "重试生成";
    action = "重试生成礼品码批次";
    icon = "clock";
    briefKind = "record";
    statedBrief = {
      impact: "重试前会自动复检试用商品库存和兑付覆盖率；只补生成缺失张数，不重码。",
      check: "确认生成中断原因已排查；若复检不通过，可补库存后再试或直接转整批作废。",
    };
    effect = (
      <>
        <StatusTag tone="neutral" icon={ShieldCheck} filled>只有超级管理员能重试</StatusTag>
        <StatusTag tone="neutral" icon={FileText} filled>留操作记录</StatusTag>
      </>
    );
    facts = (
      <Facts>
        <Fact k="批次"><span data-mono="">{modal.batch.batchId}</span></Fact>
        <Fact k="每张内容">{formatClaimRewards(modal.batch)}</Fact>
        <Fact k="已生成"><span className="h6-tnum">{`${fmtNum(modal.batch.generated)} / ${fmtNum(modal.batch.total)} 张`}</span></Fact>
        <Fact k="这次补生成"><span className="h6-tnum">{`${fmtNum(missing)} 张，不重码`}</span></Fact>
      </Facts>
    );
    content = (
      <div className="h6-modal-stack">
        {blockedInfo ? (
          <>
            <Notice variant="bordered" tone="danger" title="复检没通过，没有重试。">
              {blockedInfo.body}
            </Notice>
            <p className="h6-locked-help">复检没通过，理由已锁定。</p>
          </>
        ) : (
          <Notice variant="bordered" tone="neutral">
            没通过复检时保留在「生成失败」，可到「商品管理与上架条件」补货后再试，或整批作废。
          </Notice>
        )}
        {modal.error && <Notice variant="bordered" tone="danger">{modal.error}</Notice>}
      </div>
    );
    reasonPlaceholder = "写清重试原因";
    confirmLabel = "复检并重试";
    if (blockedInfo) {
      inputsFrozen = true;
      buttonDisabledReason = "复检未通过，当前不能重试";
      cancelLabel = "关闭";
      footerNote = blockedInfo.footerNote;
      footerAction = canVoidBatch ? (
        <Button
          variant="danger-outline"
          icon={<Ban size={14} aria-hidden />}
          onClick={() => onSwapRetryToVoidBatch(modal.batch)}
        >
          整批作废…
        </Button>
      ) : undefined;
    }
    inputScope = `retry:${modal.batch.batchId}`;
  }

  return (
    <OperationConfirmModal
      className="h6-confirm-modal"
      wide={wide}
      inputScope={inputScope}
      icon={icon}
      title={title}
      action={action}
      detail=""
      briefKind={briefKind}
      statedBrief={statedBrief}
      effect={effect}
      facts={facts}
      content={content}
      confirmLabel={confirmLabel}
      confirmTone={confirmTone}
      cancelLabel={cancelLabel}
      reasonPlaceholder={reasonPlaceholder}
      measureReason={h6ReasonLength}
      reasonMin={8}
      reasonMax={200}
      initialReason={modal.initialReason}
      inputsFrozen={inputsFrozen}
      buttonDisabledReason={buttonDisabledReason}
      footerAction={footerAction}
      footerNote={footerNote}
      onClose={onCloseModal}
      onConfirm={async (reason) => {
        await onSubmitModal(modal, reason);
      }}
    />
  );
}
