"use client";

import { useMemo } from "react";
import { Ban, Copy, FileText, Layers, Lock, ShieldCheck } from "lucide-react";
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
      initialReason?: string;
      error?: string | null;
    }
  | {
      kind: "copy";
      batch: H6Batch;
      code: H6Code;
      traceFail?: boolean;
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

function formatExportRange(raw: string | null | undefined): string {
  if (!raw) return "—";
  const m = /^\s*(\d+)\s*[-–—~]\s*(\d+)\s*$/.exec(raw);
  if (m) return `${fmtNum(Number(m[1]))}–${fmtNum(Number(m[2]))}`;
  return raw;
}

function renderExportMismatchNotice(mismatch: H6ExportMismatchState) {
  const expectedText = `${exportModeLabel(mismatch.expectedMode)} · 序号 ${formatExportRange(mismatch.expectedRange)}`;
  const detail = mismatch.missingHeader
    ? `你选的是「${expectedText}」，但响应缺少实际模式或序号范围头，无法核对。文件没保存；已保留所选段，请重新填理由再试。`
    : `你选的是「${expectedText}」，实际返回「${exportModeLabel(mismatch.actualMode)} · 序号 ${formatExportRange(mismatch.actualRange)}」。文件没保存；本次操作已留记录，已保留所选段，请重新填理由再试。`;
  return (
    <Notice variant="bordered" tone="danger" title="没保存文件：后端实际返回的和选的不一致。">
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
      impact: "仅在当前抽屉临时显示这张原码，切换批次或关闭抽屉后立即隐藏；每次查看单独留记录。",
      check: "核对批次号、码序号与客服工单，理由写清查看依据。",
    };
    effect = (
      <>
        <StatusTag tone="neutral" icon={FileText} filled>每次都记录</StatusTag>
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
    inputScope = `view:${modal.batch.batchId}:${modal.code.serial}`;
  } else if (modal.kind === "copy") {
    title = "复制原码";
    action = "复制礼品码原码";
    icon = "doc";
    briefKind = "record";
    statedBrief = {
      impact: "复制 24 位原码（不含空格）到剪贴板，和「查看原码」分开记录操作日志。",
      check: "核对批次号和码序号，复制后勿在非受控渠道转发。",
    };
    effect = (
      <>
        <StatusTag tone="neutral" icon={FileText} filled>每次都记录</StatusTag>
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
    inputScope = `copy:${modal.batch.batchId}:${modal.code.serial}`;
  } else if (modal.kind === "export") {
    const selectedSeg = exportSegments.find((s) => s.segment === modal.segment) ?? exportSegments[0];
    wide = true;
    title = "导出礼品码";
    action = "导出礼品码（CSV）";
    icon = "download";
    briefKind = "export";
    statedBrief = {
      impact: "按所选模式与 100,000 行分段生成 CSV 文件并记录操作日志；保存前核对实际导出模式与序号范围。",
      check: "确认导出模式、分段范围和接收人，理由写清用途。",
    };
    effect = (
      <>
        <StatusTag tone="neutral" icon={Layers} filled>每段最多 100,000 行</StatusTag>
        <StatusTag tone="neutral" icon={FileText} filled>每次都记录</StatusTag>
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
        {modal.mismatch && renderExportMismatchNotice(modal.mismatch)}
        {modal.error && <Notice variant="bordered" tone="danger">{modal.error}</Notice>}

        <div className="h6-export-group">
          <span className="h6-export-label">导出模式</span>
          <Segments
            label="导出模式"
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
            {`选择导出段（每段最多 100,000 行 · 共 ${fmtNum(exportSegments.length)} 段）`}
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
            CSV 包含 3 列：序号、码、当前状态（导出后状态变化不会同步到文件）。
          </p>
        </div>

        <Notice variant="bordered" tone="warn">
          {modal.mode === "FULL"
            ? "导出原码后请妥善保管，外泄可能导致奖励被冒领。可以随时回详情页按张作废或整批作废。"
            : "脱敏导出仅包含前 4 位和后 4 位打码串，用于核对发放与领取状态；如需发放原码请切换到「完整 · 原码」。"}
        </Notice>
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
    const stopCount = Math.max(0, modal.batch.total - modal.batch.generated);
    const unaffected = modal.batch.claimed + modal.batch.voided;

    title = "整批作废";
    action = "整批作废礼品码";
    icon = "alert";
    confirmTone = "danger";
    briefKind = "emergency";
    statedBrief = isActive
      ? {
          impact: "未领取的码立即全部作废，用户再输入会提示「已作废」；已领取的奖励不会收回。",
          check: "核对批次号和将作废张数，理由写清作废依据。",
        }
      : {
          impact: "已生成的码立即全部作废，剩余未生成的张数停止生成，不再补生成。",
          check: "核对批次号、已生成待作废张数与停止生成张数，理由写清作废依据。",
        };
    // VS-106：生效方式用进行中蓝「立即生效」，不可逆配红底「不能撤销」
    effect = (
      <>
        <StatusTag tone="progress" filled>立即生效</StatusTag>
        <IrreversibleTag>不能撤销</IrreversibleTag>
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
              <span className="h6-impact-sub">
                {`已领取 ${fmtNum(modal.batch.claimed)} · 已作废 ${fmtNum(modal.batch.voided)}`}
              </span>
            )}
          </div>
        </div>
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
