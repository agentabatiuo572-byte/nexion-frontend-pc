"use client";

/**
 * L7「客户端与下载统计」导出确认框参数构造 + 框外待确认条 + 成功回执（两种取件说明）。
 * 照 L1（l-tabs/l1-kpi.tsx:294-323）走 design-kit 的 OperationConfirmModal，接口与持久化恢复由 wire-l7 接入。
 */
import Link from "next/link";
import { SearchCheck } from "lucide-react";
import { Button, Fact, Facts, Notice, StatusTag } from "@/app/components/rd";
import { formatBusinessTimeCompact } from "@/lib/admin/business-time";
import type { ActionConfirmReq } from "./types";
import {
  L7_GRANULARITY_LABEL,
  l7ZoneLabel,
  type L7ExportReceipt,
  type L7Granularity,
  type L7PendingExport,
} from "./l7-types";

export const L7_EXPORT_PAGE_PATH = "/analytics/export";
export const L7_EXPORT_RECIPIENT = "数据分析管理员";

export const L7_EXPORT_COLUMNS_TEXT =
  "日期、H5 下载点击（iOS / Android / 去官网）、官网下载点击（iOS / Android / Web App）、App 首次打开（iOS / Android）、注册（iOS / Android / H5 / App（系统未知）/ 来源未知 / 合计）、备注";

export function buildL7ExportConfirmReq({
  granularity,
  from,
  to,
  timezone,
  includesToday = false,
  websiteUnavailable,
  onSubmit,
}: {
  granularity: L7Granularity;
  from: string;
  to: string;
  timezone: string;
  includesToday?: boolean;
  websiteUnavailable: boolean;
  onSubmit: (reason: string) => void | Promise<void>;
}): ActionConfirmReq {
  const granLabel = L7_GRANULARITY_LABEL[granularity];
  const zoneLabel = l7ZoneLabel(timezone);
  const endLabel = includesToday ? "含今天" : "含结束日";
  return {
    briefKind: "export",
    action: "导出客户端与下载汇总",
    title: "导出客户端与下载汇总",
    detail: "按提交时的数据生成，当天的数可能比页面上新。聚合汇总数据，不含用户个人信息；提交后直接生成文件，到「数据导出与监管报告」下载。",
    statedBrief: {
      impact: "生成一个 CSV 导出任务，不改任何业务数据，操作记录里留痕。",
      check: "核对导出粒度和日期范围；整段范围导出，不受明细表分页影响。",
    },
    effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
    reasonPlaceholder: "写这份数据给谁、做什么用，例如：给增长组做渠道下载周报复盘",
    facts: (
      <Facts>
        <Fact k="粒度">{granLabel}</Fact>
        <Fact k="日期范围">{`${from} 至 ${to}（${zoneLabel} · ${endLabel}，不受分页影响）`}</Fact>
        <Fact k="导出列">
          {L7_EXPORT_COLUMNS_TEXT}
          {websiteUnavailable ? "（当前官网数据读取失败，官网三列留空并在备注列写「官网数据读取失败」）" : ""}
        </Fact>
        <Fact k="文件格式">CSV</Fact>
        <Fact k="接收人">{L7_EXPORT_RECIPIENT}</Fact>
        <Fact k="数据说明">按提交时的数据生成，当天的数可能比页面上新</Fact>
      </Facts>
    ),
    confirmLabel: "确认导出",
    reasonMin: 8,
    reasonMax: 200,
    getPendingReason: () => undefined,
    run: (reason) => onSubmit(reason),
  };
}

/**
 * 导出结果未知待确认条 + 成功回执条（两种取件说明）。
 */
export function L7ExportNotices({
  pendingExport,
  exportReceipt,
  canExport,
  canReachL5,
  checkingPending,
  retryingPending,
  onCheckPending,
  onRetryPending,
  onDismissReceipt,
}: {
  pendingExport?: L7PendingExport | null;
  exportReceipt?: L7ExportReceipt | null;
  canExport: boolean;
  canReachL5: boolean;
  checkingPending?: boolean;
  retryingPending?: boolean;
  onCheckPending?: () => void;
  onRetryPending?: () => void;
  onDismissReceipt?: () => void;
}) {
  if (!pendingExport && !exportReceipt) return null;

  const canRetryPending = Boolean(pendingExport && pendingExport.checkStatus === "not-found" && canExport);
  const scopeText = pendingExport
    ? `${L7_GRANULARITY_LABEL[pendingExport.granularity]} · ${pendingExport.from} 至 ${pendingExport.to}`
    : "";

  return (
    <div className="l7-export-notices">
      {pendingExport && (
        <Notice
          tone="warn"
          title="导出客户端与下载汇总结果未知"
          actionBelow
          action={
            <>
              <Button
                size="sm"
                icon={<SearchCheck size={14} aria-hidden />}
                loading={checkingPending}
                loadingText="查询中…"
                disabled={retryingPending}
                onClick={onCheckPending}
              >
                查询原操作
              </Button>
              {canExport && (
                <Button
                  size="sm"
                  loading={retryingPending}
                  loadingText="重试中…"
                  disabledReason={canRetryPending ? undefined : "先查询原操作，明确查不到才能重试"}
                  onClick={onRetryPending}
                >
                  按原操作重试
                </Button>
              )}
              {canReachL5 && (
                <Link className="rd-link l7-notice-link" href={L7_EXPORT_PAGE_PATH}>
                  到「数据导出与监管报告」核对
                </Link>
              )}
            </>
          }
        >
          <p>
            {`${formatBusinessTimeCompact(new Date(pendingExport.createdAt).toISOString(), "—")} 提交（${scopeText}），未收到确定结果。任务可能已经生成，不要重新导出。`}
            {!canExport && "这个账号没有导出权限，不能重试，请有权限的同事处理。"}
          </p>
          {pendingExport.checkMessage && <p>{pendingExport.checkMessage}</p>}
          <p className="l7-pending-meta">理由：{pendingExport.reason}</p>
        </Notice>
      )}

      {exportReceipt && !pendingExport && (
        <Notice
          tone="ok"
          title="导出客户端与下载汇总"
          action={
            onDismissReceipt ? (
              <Button size="sm" onClick={onDismissReceipt}>知道了</Button>
            ) : undefined
          }
        >
          {canReachL5 ? (
            <>
              已生成，
              <Link className="rd-link" href={L7_EXPORT_PAGE_PATH}>
                到「数据导出与监管报告」下载
              </Link>
            </>
          ) : (
            "已生成。你没有「数据导出与监管报告」的查看权限，请有权限的同事下载。"
          )}
        </Notice>
      )}
    </div>
  );
}
