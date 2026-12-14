"use client";

import type { StateTone } from "@/app/components/rd";
import {
  H6_SEGMENT_SIZE,
  type H6Access,
  type H6Batch,
  type H6Code,
  type H6CodeState,
  type H6ExportRequest,
  type H6RecheckReason,
  type H6Valuation,
} from "@/lib/admin/h6-contract";

export type H6ExportMode = H6ExportRequest["mode"];
import { fmtNum } from "@/lib/format";
import { formatH6FixedUsdt } from "../h6-batch-facts";
import { formatH6Decimal } from "./h6-display";

export const H6_CODE_PAGE_SIZES = [10, 20, 50, 100] as const;

export const H6_CODE_STATE_META: Record<H6CodeState, { label: string; tone: StateTone }> = {
  CLAIMED: { label: "已领", tone: "ok" },
  UNCLAIMED: { label: "未领", tone: "neutral" },
  VOIDED: { label: "已作废", tone: "danger" },
  EXPIRED: { label: "已过期", tone: "done" },
};

export type H6RecheckFailureCode = H6RecheckReason;

export interface H6ValuationRow {
  key: string;
  label: string;
  subLabel?: string;
  subLabelFull?: string;
  unit: string;
  submittedNum: string | null;
  submittedText: string;
  submittedFull?: string;
  checkedNum: string | null;
  checkedText: string | null;
  checkedFull?: string;
  changed: boolean;
  isCoverage?: boolean;
}

export interface H6ExportSegment {
  segment: number;
  start: number;
  end: number;
  rows: number;
}

export interface H6ExportMismatchState {
  expectedMode: H6ExportMode;
  expectedRange: string;
  actualMode: string | null;
  actualRange: string | null;
  missingHeader?: boolean;
}

export interface H6RetryBlockedState {
  reasonCode: H6RecheckFailureCode;
  detail?: string;
}

export type H6DirectWriteKind = "RETRY" | "VOID_BATCH" | "VOID_CODE";

/** 直接写操作（重试、整批作废、按张作废）结果未知时的待确认模型（OP-91 / OP-93 / contract.md）。 */
export interface H6PendingDirectWrite {
  commandKey: string;
  kind: H6DirectWriteKind;
  batchId: string;
  serial?: number;
  actionLabel: string;
  summary: string;
  submittedAt: string;
  checkedAt?: string | null;
  checkError?: string | null;
  verifying?: boolean;
  retrying?: boolean;
  expiresAt: number;
  replayRejection?: string;
  retryError?: string;
  detailUnavailable?: boolean;
  // undefined 尚未成功核对，null 表示核对后有更新的读取在途或失败。
  verifiedActions?: H6Batch["actions"] | H6Code["actions"] | null;
}

export type H6ExportResult =
  | { status: "ok"; mode: H6ExportMode; rangeStart: number; rangeEnd: number; rows: number; recordedAt: string }
  | ({ status: "header_mismatch" } & H6ExportMismatchState);

export type H6DirectWriteResult =
  | { status: "ok"; recordedAt: string; summary: string }
  | { status: "blocked"; reasonCode: H6RecheckFailureCode }
  | { status: "unknown"; pending: H6PendingDirectWrite; refusal?: unknown }
  | { status: "error"; message: string };

type CodeRequest = { batch: H6Batch; code: H6Code; reason: string };
type BatchRequest = { batch: H6Batch; reason: string };

export interface H6DetailActionHandlers {
  onViewPlaintext: (req: CodeRequest) => Promise<{ code: string; recordedAt: string }>;
  onCopyPlaintext: (req: CodeRequest) => Promise<{ recordedAt: string }>;
  onExportCodes: (req: {
    batch: H6Batch;
    mode: H6ExportMode;
    segment: number;
    rangeStart: number;
    rangeEnd: number;
    rows: number;
    reason: string;
  }) => Promise<H6ExportResult>;
  onVoidBatch: (req: BatchRequest) => Promise<H6DirectWriteResult>;
  onVoidCode: (req: CodeRequest) => Promise<H6DirectWriteResult>;
  onRetryBatch: (req: BatchRequest) => Promise<H6DirectWriteResult>;
  onVerifyPendingDirectWrite: (pending: H6PendingDirectWrite) => Promise<{
    applied: boolean; actions: H6PendingDirectWrite["verifiedActions"];
  }>;
  onRetryPendingDirectWrite: (pending: H6PendingDirectWrite, access: H6Access) => Promise<H6DirectWriteResult>;
  onReleasePendingDirectWrite: (pending: H6PendingDirectWrite) => boolean;
}

/**
 * 完整批次（1180px 双栏，含码表与码级操作）：
 * - ACTIVE / EXPIRED 均已完成生成；
 * - VOIDED 仅当 stopped === 0 && generated === total（完整生成后整批作废）时开放码表和原码/导出；
 * - 中途停止（stopped > 0 或 generated < total）与未生成完的各态均用窄 540px 抽屉。
 */
export function isCompletedH6Batch(batch: Pick<H6Batch, "state" | "generated" | "total" | "stopped">): boolean {
  if (batch.state === "ACTIVE" || batch.state === "EXPIRED") return true;
  return batch.state === "VOIDED" && batch.stopped === 0 && batch.generated === batch.total && batch.total > 0;
}

/** 24 位原码展示按 4 位一组拆分，供明文格在窄宽下按组折行（每组内不折行）。 */
export function splitPlaintextGroups(raw: string): string[] {
  const clean = stripPlaintextSpaces(raw);
  return clean.match(/.{1,4}/g) ?? [];
}

/** 24 位原码展示按 4 位一组加空格；复制时务必使用 stripPlaintextSpaces 去掉空格。 */
export function formatPlaintextGrouped(raw: string): string {
  return splitPlaintextGroups(raw).join(" ");
}

export function stripPlaintextSpaces(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

/** 按每段 100,000 行切分导出段（1-based 序号区间）。 */
export function computeExportSegments(total: number, segmentSize = H6_SEGMENT_SIZE): H6ExportSegment[] {
  const safeTotal = Math.max(0, Math.floor(total));
  if (safeTotal === 0) return [];
  const segSize = Math.max(1, Math.floor(segmentSize));
  const count = Math.ceil(safeTotal / segSize);
  const result: H6ExportSegment[] = [];
  for (let i = 0; i < count; i += 1) {
    const start = i * segSize + 1;
    const end = Math.min(safeTotal, (i + 1) * segSize);
    result.push({
      segment: i + 1,
      start,
      end,
      rows: end - start + 1,
    });
  }
  return result;
}

export function exportModeLabel(mode: H6ExportMode | string | null | undefined): string {
  if (mode === "FULL") return "完整";
  if (mode === "MASKED") return "脱敏";
  return mode ? String(mode) : "未知模式";
}

function decimalNum(raw: string | null | undefined): number {
  if (!raw) return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

function decimalsDiffer(a: string | null | undefined, b: string | null | undefined): boolean {
  if (a == null || b == null) return false;
  return formatH6Decimal(a) !== formatH6Decimal(b);
}

/**
 * 构建「估值」两列对照表（提交时 vs 批准时）：
 * - 按币种与奖励分项展示，绝不把不同币种合成一个总价值；
 * - 末行固定为「计入兑付覆盖率」（仅含直发 USDT + 试用设备预估收益，UVT 与转盘票不计入）；
 * - 若任意一行在批准时重算发生变化，标出 changed，供页面提示「批准时重算过，以批准时为准」。
 */
export function buildValuationRows(batch: H6Batch): { rows: H6ValuationRow[]; changed: boolean; approved: boolean } {
  const sub: H6Valuation = batch.submittedValue;
  const chk: H6Valuation | null = batch.checkedValue;
  const rows: H6ValuationRow[] = [];

  if (batch.usdt !== null || decimalNum(sub.directUsdt) > 0 || (chk && decimalNum(chk.directUsdt) > 0)) {
    const subNum = formatH6Decimal(sub.directUsdt);
    const chkNum = chk ? formatH6Decimal(chk.directUsdt) : null;
    rows.push({
      key: "usdt",
      label: "USDT 合计",
      unit: "USDT",
      submittedNum: subNum,
      submittedText: `${subNum} USDT`,
      checkedNum: chkNum,
      checkedText: chkNum !== null ? `${chkNum} USDT` : null,
      changed: chk !== null && decimalsDiffer(sub.directUsdt, chk.directUsdt),
    });
  }

  if (batch.uvt !== null || decimalNum(sub.uvt) > 0 || (chk && decimalNum(chk.uvt) > 0)) {
    const subNum = formatH6Decimal(sub.uvt);
    const chkNum = chk ? formatH6Decimal(chk.uvt) : null;
    rows.push({
      key: "uvt",
      label: "UVT 合计",
      unit: "UVT",
      submittedNum: subNum,
      submittedText: `${subNum} UVT`,
      checkedNum: chkNum,
      checkedText: chkNum !== null ? `${chkNum} UVT` : null,
      changed: chk !== null && decimalsDiffer(sub.uvt, chk.uvt),
    });
  }

  if (batch.tickets !== null || decimalNum(sub.tickets) > 0 || (chk && decimalNum(chk.tickets) > 0)) {
    const subNum = formatH6Decimal(sub.tickets);
    const chkNum = chk ? formatH6Decimal(chk.tickets) : null;
    rows.push({
      key: "tickets",
      label: "转盘票合计",
      unit: "张",
      submittedNum: subNum,
      submittedText: `${subNum} 张`,
      checkedNum: chkNum,
      checkedText: chkNum !== null ? `${chkNum} 张` : null,
      changed: chk !== null && decimalsDiffer(sub.tickets, chk.tickets),
    });
  }

  if (batch.productNo !== null || decimalNum(sub.deviceEstimateUsdt) > 0 || (chk && decimalNum(chk.deviceEstimateUsdt) > 0)) {
    const dailySub = decimalNum(sub.dailyEstimateUsdt) > 0 ? formatH6FixedUsdt(sub.dailyEstimateUsdt) : null;
    const dailyChk = chk && decimalNum(chk.dailyEstimateUsdt) > 0 ? formatH6FixedUsdt(chk.dailyEstimateUsdt) : null;
    const dailyChanged = chk !== null && decimalsDiffer(sub.dailyEstimateUsdt, chk.dailyEstimateUsdt);
    const subLabel = dailyChanged && dailySub && dailyChk
      ? `日均 ${dailySub.display} → ${dailyChk.display} USDT`
      : dailyChk
        ? `日均 ${dailyChk.display} USDT`
        : dailySub
          ? `日均 ${dailySub.display} USDT`
          : undefined;
    const subLabelFull = dailyChanged && dailySub && dailyChk && chk
      ? (dailySub.rounded || dailyChk.rounded
        ? `日均 ${formatH6Decimal(sub.dailyEstimateUsdt)} → ${formatH6Decimal(chk.dailyEstimateUsdt)} USDT`
        : undefined)
      : dailyChk && chk
        ? (dailyChk.rounded ? `日均 ${formatH6Decimal(chk.dailyEstimateUsdt)} USDT` : undefined)
        : dailySub
          ? (dailySub.rounded ? `日均 ${formatH6Decimal(sub.dailyEstimateUsdt)} USDT` : undefined)
          : undefined;
    const devSub = formatH6FixedUsdt(sub.deviceEstimateUsdt);
    const devChk = chk ? formatH6FixedUsdt(chk.deviceEstimateUsdt) : null;
    rows.push({
      key: "device",
      label: "试用设备预估收益",
      subLabel,
      subLabelFull,
      unit: "USDT",
      submittedNum: devSub.empty ? null : devSub.display,
      submittedText: devSub.empty ? "—" : `${devSub.display} USDT`,
      submittedFull: devSub.empty ? undefined : devSub.full,
      checkedNum: devChk && !devChk.empty ? devChk.display : null,
      checkedText: devChk ? (devChk.empty ? "—" : `${devChk.display} USDT`) : null,
      checkedFull: devChk && !devChk.empty ? devChk.full : undefined,
      changed: chk !== null && (decimalsDiffer(sub.deviceEstimateUsdt, chk.deviceEstimateUsdt) || dailyChanged),
    });
  }

  const covSub = formatH6FixedUsdt(sub.coverageIncrementUsdt);
  const covChk = chk ? formatH6FixedUsdt(chk.coverageIncrementUsdt) : null;
  rows.push({
    key: "coverage",
    label: "计入兑付覆盖率",
    unit: "USDT",
    submittedNum: covSub.empty ? null : covSub.display,
    submittedText: covSub.empty ? "—" : `${covSub.display} USDT`,
    submittedFull: covSub.empty ? undefined : covSub.full,
    checkedNum: covChk && !covChk.empty ? covChk.display : null,
    checkedText: covChk ? (covChk.empty ? "—" : `${covChk.display} USDT`) : null,
    checkedFull: covChk && !covChk.empty ? covChk.full : undefined,
    changed: chk !== null && decimalsDiffer(sub.coverageIncrementUsdt, chk.coverageIncrementUsdt),
    isCoverage: true,
  });

  return {
    rows,
    changed: rows.some((row) => row.changed),
    approved: chk !== null,
  };
}

/** 试用商品显示名称：有 productName 时显示名称，没有时退回 productNo。 */
export function batchTrialProductLabel(batch: Pick<H6Batch, "productName" | "productNo">): string {
  return batch.productName ?? batch.productNo ?? "试用商品";
}

/** 驳回状态结论（区分 3 种批准时自动驳回原因与人工驳回）。 */
export function describeRejectedReason(batch: Pick<H6Batch, "checkResult" | "productName" | "productNo" | "proposalId">): {
  auto: boolean;
  title: string;
  body: string;
} {
  const product = batchTrialProductLabel(batch);
  switch (batch.checkResult) {
    case "GIFT_CODE_COVERAGE_BELOW_REDLINE":
      return {
        auto: true,
        title: "批准时自动驳回：兑付覆盖率低于红线",
        body: "批准时自动复检显示兑付覆盖率不足，系统自动驳回，没有生成码。",
      };
    case "GIFT_CODE_PRODUCT_UNAVAILABLE":
      return {
        auto: true,
        title: "批准时自动驳回：试用商品不可选",
        body: `批准时自动复检发现试用商品「${product}」已不可选，系统自动驳回，没有生成码。`,
      };
    case "GIFT_CODE_OUT_OF_STOCK":
      return {
        auto: true,
        title: "批准时自动驳回：试用商品库存为 0",
        body: `批准时自动复检发现试用商品 ${product} 库存 0 件，系统自动驳回，没有生成码。`,
      };
    default:
      return {
        auto: false,
        title: "已驳回，这一批不生效，不会生成码。",
        body: "",
      };
  }
}

/** 重试生成复检不通过原因文案（供 retry-blocked 弹窗红底提示条使用）。 */
export function describeRetryBlocked(
  blocked: H6RetryBlockedState,
  batch: Pick<H6Batch, "productName" | "productNo">,
): { body: string; footerNote: string } {
  const product = batchTrialProductLabel(batch);
  if (blocked.detail) {
    const footerNote = blocked.reasonCode === "GIFT_CODE_OUT_OF_STOCK"
      ? "补库存后重新打开再试"
      : blocked.reasonCode === "GIFT_CODE_PRODUCT_UNAVAILABLE"
        ? "恢复商品可选后重新打开再试"
        : "覆盖率恢复后重新打开再试";
    return { body: blocked.detail, footerNote };
  }
  switch (blocked.reasonCode) {
    case "GIFT_CODE_OUT_OF_STOCK":
      return {
        body: `试用商品 ${product} 现在库存 0 件，这一批留在「生成失败」。请到「商品管理与上架条件」补库存后再试，或整批作废。`,
        footerNote: "补库存后重新打开再试",
      };
    case "GIFT_CODE_PRODUCT_UNAVAILABLE":
      return {
        body: `试用商品「${product}」当前已停售或不可选，需要恢复商品上架条件，或整批作废。`,
        footerNote: "恢复商品可选后重新打开再试",
      };
    case "GIFT_CODE_COVERAGE_BELOW_REDLINE":
      return {
        body: "当前兑付覆盖率低于红线，本次没有补生成，请等覆盖率恢复后再试，或整批作废。",
        footerNote: "覆盖率恢复后重新打开再试",
      };
    case "GIFT_CODE_COVERAGE_UNAVAILABLE":
      return {
        body: "当前未能读出兑付覆盖率，无法通过复检；请稍等恢复后再试，或整批作废。",
        footerNote: "覆盖率恢复后重新打开再试",
      };
  }
}

export function isRecheckFailureCode(code: string | null | undefined): code is H6RecheckFailureCode {
  return (
    code === "GIFT_CODE_PRODUCT_UNAVAILABLE"
    || code === "GIFT_CODE_OUT_OF_STOCK"
    || code === "GIFT_CODE_COVERAGE_BELOW_REDLINE"
    || code === "GIFT_CODE_COVERAGE_UNAVAILABLE"
  );
}

/** 判断待确认直接写操作是否仍允许按原操作重试（contract.md：先刷新批次状态，仅当对应动作仍在 actions 中时才显示）。 */
export function isPendingDirectWriteRetryable(
  pending: H6PendingDirectWrite,
  access: H6Access,
): boolean {
  if (pending.detailUnavailable || pending.replayRejection || pending.expiresAt <= Date.now() || !pending.verifiedActions) return false;
  return access.action(pending.kind === "RETRY" ? "RETRY" : "VOID", pending.verifiedActions).enabled;
}
