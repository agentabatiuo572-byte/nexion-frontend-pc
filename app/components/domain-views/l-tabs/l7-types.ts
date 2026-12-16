/**
 * L7「客户端与下载统计」类型与纯辅助函数。
 * 数据形状严格对齐 B265 §5（GET /api/admin/bi/client-downloads）。
 */
import type { ReactNode } from "react";

import { daysBetween, isIsoDate, type L7ClientDownloadsData, type L7Granularity, type L7Query, type L7Row, type L7WebsiteCoverage } from "@/lib/admin/l7-contract";
export {
  L7_GRANULARITY_LABEL,
  type L7ClientDownloadsData,
  type L7Granularity,
  type L7Row,
} from "@/lib/admin/l7-contract";

export type L7BodyState =
  | { kind: "loading" }
  | { kind: "error"; reason: string }
  | { kind: "ready"; data: L7ClientDownloadsData; websiteCoverage: L7WebsiteCoverage; refreshFailed?: { atClock: string; reason: string } };

export interface L7PendingExport {
  commandKey: string;
  granularity: L7Granularity;
  from: string;
  to: string;
  reason: string;
  createdAt: number;
  /** 查询原操作结果：undefined 未查；not-found 明确查无（可重试）；still-unknown 仍未证实。 */
  checkStatus?: "not-found" | "still-unknown";
  checkMessage?: string;
}

export type L7ExportReceipt = L7Query & ({ source: "submit"; id: string } | { source: "lookup" });

export type L7ExportFailure = L7Query & {
  status: "rejected" | "not-executed" | "rolled-back";
  reason?: string;
};

export const L7_TABLE_TITLE: Record<L7Granularity, string> = {
  day: "按日明细",
  week: "按周明细",
  month: "按月明细",
};

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

const ZONE_LABELS: Record<string, string> = {
  "Asia/Shanghai": "北京时间",
  "Asia/Ho_Chi_Minh": "越南时间",
  "Asia/Bangkok": "曼谷时间",
  "Asia/Tokyo": "东京时间",
  "Asia/Singapore": "新加坡时间",
  "Asia/Kolkata": "印度时间",
  UTC: "UTC",
};

export function l7ZoneLabel(timezone: string): string {
  return ZONE_LABELS[timezone] ?? timezone;
}

export function isoWeekday(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function isMonday(date: string): boolean {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 1;
}

/** 从带时区偏移的 ISO 时刻提取指定业务时区的 HH:mm 和 YYYY-MM-DD。 */
export function formatInstantInZone(iso: string | null | undefined, timeZone: string): { date: string; clock: string } | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ms);
  const clock = new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(ms);
  return { date, clock };
}

export function shortMd(date: string, showYear: boolean): string {
  return showYear ? date : date.slice(5);
}

/** 格式化时段标题（悬停提示、单点说明等）。 */
export function formatRowPeriod(row: Pick<L7Row, "from" | "to">, granularity: L7Granularity, showYear: boolean): string {
  if (granularity === "day") {
    return `${shortMd(row.from, showYear)} ${isoWeekday(row.from)}`;
  }
  if (granularity === "month") {
    const ym = row.from.slice(0, 7);
    const fullStart = `${ym}-01`;
    const [y, m] = ym.split("-").map(Number);
    const lastDay = String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0");
    const fullEnd = `${ym}-${lastDay}`;
    if (row.from === fullStart && row.to === fullEnd) return ym;
    return `${ym}（${shortMd(row.from, false)} 至 ${shortMd(row.to, false)}）`;
  }
  return `${shortMd(row.from, showYear)} 至 ${shortMd(row.to, showYear)}`;
}

/** 横轴刻度短标签。 */
export function formatAxisTick(row: Pick<L7Row, "from" | "to">, granularity: L7Granularity, showYear: boolean): string {
  if (granularity === "day") return shortMd(row.from, showYear);
  if (granularity === "month") return row.from.slice(0, 7);
  return shortMd(row.from, showYear);
}

export function isCurrentPeriod(row: Pick<L7Row, "from" | "to">, today: string): boolean {
  return row.from <= today && today <= row.to;
}

/** 取包住最大值的整齐纵轴上限（1 / 1.2 / 1.5 / 2 / 2.5 / 3 / 4 / 5 / 6 / 8 / 10 阶梯，确保 2 等分刻度是整数）。 */
export function niceAxisMax(maxVal: number): number {
  if (maxVal <= 0) return 2;
  if (maxVal <= 2) return 2;
  const pow = 10 ** Math.floor(Math.log10(maxVal));
  const steps = [1, 1.2, 1.5, 1.8, 2, 2.5, 3, 4, 5, 6, 8, 10];
  for (const s of steps) {
    const candidate = Math.round(s * pow);
    if (candidate >= maxVal && candidate % 2 === 0) return candidate;
  }
  return Math.ceil(maxVal / 2) * 2;
}

export type L7DateRangePresetText = {
  summary: string;
  isDefault30d: boolean;
  includesToday: boolean;
};

export function describeL7Range(from: string, to: string, today: string, timezone: string): L7DateRangePresetText {
  const days = isIsoDate(from) && isIsoDate(to) && to >= from ? daysBetween(from, to) + 1 : 0;
  const includesToday = to === today;
  const isDefault30d = includesToday && days === 30;
  const spanLabel = isDefault30d ? "近 30 天" : days > 0 ? `共 ${days} 天` : `${from} 至 ${to}`;
  const parts = [spanLabel, l7ZoneLabel(timezone), includesToday ? "含今天" : "含结束日", "最长 366 天"];
  return {
    summary: parts.join(" · "),
    isDefault30d,
    includesToday,
  };
}

export interface L7ClientDownloadsViewProps {
  title: string;
  summary: string;
  body: L7BodyState;
  calendarBlocked?: string;
  granularity: L7Granularity;
  appliedFrom: string;
  appliedTo: string;
  draftFrom: string;
  draftTo: string;
  /** 业务今天 YYYY-MM-DD（日期输入 max 与校验上限）。 */
  today: string;
  /** 业务时区（数据未加载时作为默认展示）。 */
  timezone: string;
  /** 外部/点击应用触发的日期校验错误（不合法时保留上次结果）。 */
  dateError?: string | null;
  page: number;
  pageSize: number;
  refreshing?: boolean;
  /** 有导出权限（bi_l7_write）；false 时不显示导出按钮并展示页头只读说明。 */
  canExport: boolean;
  /** 能否进入「数据导出与监管报告」（L5 菜单 + bi_l5_read）。 */
  canReachL5: boolean;
  pendingExport?: L7PendingExport | null;
  exportReceipt?: L7ExportReceipt | null;
  exportFailure?: L7ExportFailure | null;
  canReleasePending?: boolean;
  checkingPending?: boolean;
  retryingPending?: boolean;
  onGranularityChange: (next: L7Granularity) => void;
  onDraftFromChange: (value: string) => void;
  onDraftToChange: (value: string) => void;
  onApplyDate: () => void;
  onClearFilters: () => void;
  onRefresh: () => void;
  onRetry: () => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onOpenExport: () => void;
  onCheckPending?: () => void;
  onRetryPending?: () => void;
  onReleasePending?: () => void;
  onDismissReceipt?: () => void;
  onDismissExportFailure?: () => void;
  /** 额外弹层（例如测试/预览占位或自定义确认框）。 */
  overlays?: ReactNode;
}
