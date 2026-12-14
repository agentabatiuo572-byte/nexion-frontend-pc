"use client";

import { ChevronRight, Search, X } from "lucide-react";
import { Button, IconButton, Notice } from "@/app/components/rd";
import { businessClock } from "@/lib/admin/business-time";
import type { H6BatchState } from "@/lib/admin/h6-contract";
import { VerifiedReleaseButton } from "../verified-release";
import { describeFoundBatchOutcome } from "./h6-create-model";
import "./h6-create.css";

/** 建批提交结果未知时锁住页头「新建批次」按钮的原因（OP-91 / OP-126）。 */
export const H6_CREATE_PENDING_LOCK_REASON = "先查询原操作，查到结果后才能新建";

export type H6CreateBannerState =
  | {
      kind: "submitted";
      batchState: H6BatchState;
      batchId: string;
      proposalId: string;
    }
  | {
      kind: "unknown";
      commandKey: string;
      /** 如「2 USDT + 10 UVT + 试用设备 S9 Pro 7 天 × 2,000 张」。 */
      summary: string;
      submittedAt: number;
      querying?: boolean;
      queryError?: string | null;
    }
  | {
      kind: "unknown-miss";
      commandKey: string;
      summary: string;
      submittedAt: number;
      checkedAt: number;
      /** 超过首次尝试 24 小时且明确查无（A2_PROPOSAL_NOT_FOUND）时允许 OP-153 核实后解除。 */
      expired?: boolean;
      querying?: boolean;
      queryError?: string | null;
    }
  | {
      kind: "unknown-found";
      commandKey: string;
      batchId: string;
      proposalId: string;
      submittedAt: number;
      batchState: H6BatchState;
    };

export function H6CreateBanner({
  banner,
  onQueryOriginal,
  onRequestRelease,
  onDismiss,
}: {
  banner: H6CreateBannerState;
  /** 只读查询原建批操作，不重发。 */
  onQueryOriginal?: (commandKey: string) => void;
  /** 超过 24 小时且明确查无后打开 OP-153「解除原操作记录」核实弹窗。 */
  onRequestRelease?: (banner: Extract<H6CreateBannerState, { kind: "unknown-miss" }>) => void;
  /** 关闭已确认结果横幅（仅 submitted / unknown-found 允许关闭；结果未知横幅不可手动关闭）。 */
  onDismiss?: () => void;
}) {
  if (banner.kind === "submitted") {
    const outcome = banner.batchState === "PENDING" ? null : describeFoundBatchOutcome(banner.batchState);
    const isEndedNeutral = banner.batchState === "REJECTED" || banner.batchState === "WITHDRAWN";
    return (
      <div className="h6c-banner">
        <Notice
          variant="bordered"
          tone={isEndedNeutral ? "done" : "ok"}
          title={outcome?.label ?? "已提交，等待审批后执行"}
          action={
            onDismiss ? (
              <IconButton data-size="sm" aria-label="关闭提示" onClick={onDismiss}>
                <X size={14} aria-hidden />
              </IconButton>
            ) : undefined
          }
        >
          <p className="h6c-banner-body">
            批次 <span className="h6c-mono">{banner.batchId}</span> · 审批单{" "}
            <span className="h6c-mono">{banner.proposalId}</span> · {outcome
              ? `${outcome.label}。${outcome.nextStep}`
              : "待审批。下一步：另一位超级管理员在「操作记录与审批」批准后开始生成。"}
            {banner.batchState === "REJECTED" && (
              <>
                驳回原因在「操作记录与审批」的审批单 <span className="h6c-mono">{banner.proposalId}</span>。
              </>
            )}
          </p>
        </Notice>
      </div>
    );
  }

  if (banner.kind === "unknown") {
    const submittedClock = businessClock(banner.submittedAt);
    return (
      <div className="h6c-banner">
        <Notice
          variant="bordered"
          tone="warn"
          title="新建批次的提交结果未知"
          action={
            <Button
              size="sm"
              icon={<Search size={14} aria-hidden />}
              loading={Boolean(banner.querying)}
              loadingText="查询中…"
              onClick={() => onQueryOriginal?.(banner.commandKey)}
            >
              查询原操作
            </Button>
          }
        >
          <p className="h6c-banner-body">
            {`${submittedClock} 提交的「${banner.summary}」没有收到结果，可能已提交。先查询原操作，不要重新新建。`}
          </p>
          {banner.queryError && (
            <p className="h6c-banner-err" role="alert">
              {banner.queryError}
            </p>
          )}
          <BannerTechInfo commandKey={banner.commandKey} defaultOpen={false} />
        </Notice>
      </div>
    );
  }

  if (banner.kind === "unknown-miss") {
    const submittedClock = businessClock(banner.submittedAt);
    const checkedClock = businessClock(banner.checkedAt);
    return (
      <div className="h6c-banner">
        <Notice
          variant="bordered"
          tone="warn"
          title="新建批次的提交结果未知"
          action={
            <>
              <Button
                size="sm"
                icon={<Search size={14} aria-hidden />}
                loading={Boolean(banner.querying)}
                loadingText="查询中…"
                onClick={() => onQueryOriginal?.(banner.commandKey)}
              >
                再查一次
              </Button>
              {banner.expired && onRequestRelease && (
                <VerifiedReleaseButton
                  disabled={Boolean(banner.querying)}
                  onClick={() => onRequestRelease(banner)}
                />
              )}
            </>
          }
        >
          <p className="h6c-banner-body">
            {banner.expired
              ? `${submittedClock} 提交的「${banner.summary}」已超过 24 小时，仍没有查到（${checkedClock} 查询）。请先到「操作记录与审批」核实结果，核实后可解除本页记录，不要直接重新新建。`
              : `${submittedClock} 提交的「${banner.summary}」还没有查到（${checkedClock} 查询）。原操作已保留，不要重新新建，稍后再查一次；一直查不到请联系值班人员。`}
          </p>
          {banner.queryError && (
            <p className="h6c-banner-err" role="alert">
              {banner.queryError}
            </p>
          )}
          <BannerTechInfo commandKey={banner.commandKey} defaultOpen />
        </Notice>
      </div>
    );
  }

  // unknown-found：按真实批次状态反馈结果（不硬编码「待审批」）
  const submittedClock = businessClock(banner.submittedAt);
  const outcome = describeFoundBatchOutcome(banner.batchState);
  const isEndedNeutral = banner.batchState === "REJECTED" || banner.batchState === "WITHDRAWN";
  return (
    <div className="h6c-banner">
      <Notice
        variant="bordered"
        tone={isEndedNeutral ? "done" : "ok"}
        title={`查到了：${submittedClock} 的新建批次已提交`}
        action={
          onDismiss ? (
            <IconButton data-size="sm" aria-label="关闭提示" onClick={onDismiss}>
              <X size={14} aria-hidden />
            </IconButton>
          ) : undefined
        }
      >
        <p className="h6c-banner-body">
          批次 <span className="h6c-mono">{banner.batchId}</span> · 审批单{" "}
          <span className="h6c-mono">{banner.proposalId}</span> · {outcome.label}。{outcome.nextStep}
          {banner.batchState === "REJECTED" && (
            <>
              驳回原因在「操作记录与审批」的审批单 <span className="h6c-mono">{banner.proposalId}</span>。
            </>
          )}
        </p>
        <BannerTechInfo commandKey={banner.commandKey} defaultOpen={false} />
      </Notice>
    </div>
  );
}

function BannerTechInfo({ commandKey, defaultOpen }: { commandKey: string; defaultOpen: boolean }) {
  return (
    <details className="h6c-tech" open={defaultOpen}>
      <summary className="h6c-tech-summary">
        <ChevronRight size={12} className="h6c-tech-chev" aria-hidden />
        <span>技术信息</span>
      </summary>
      <div className="h6c-tech-body">
        操作编号 <span className="h6c-mono">{commandKey}</span>
      </div>
    </details>
  );
}
