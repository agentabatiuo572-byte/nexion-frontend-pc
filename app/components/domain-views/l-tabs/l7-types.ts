/**
 * L7「客户端与下载统计」类型与纯辅助函数。
 * 数据形状严格对齐 BE-B263 §5（GET /api/admin/bi/client-downloads）。
 */
import type { ReactNode } from "react";

export type L7Granularity = "day" | "week" | "month";

export interface L7H5Clicks {
  ios: number;
  android: number;
  official: number;
}

export interface L7WebsiteClicks {
  ios: number;
  android: number;
  webApp: number;
}

export interface L7FirstOpens {
  ios: number;
  android: number;
}

export interface L7Registrations {
  ios: number;
  android: number;
  h5: number;
  appUnknown: number;
  unknown: number;
  total: number;
}

export interface L7Bucket {
  h5Clicks: L7H5Clicks | null;
  websiteClicks: L7WebsiteClicks | null;
  firstOpens: L7FirstOpens | null;
  registrations: L7Registrations;
}

export interface L7Row extends L7Bucket {
  from: string;
  to: string;
}

export interface L7Since {
  h5Clicks: string | null;
  websiteClicks: string | null;
  firstOpens: string | null;
}

export interface L7WebsiteState {
  status: "OK" | "UNAVAILABLE";
  coveredUntil: string | null;
}

export interface L7ClientDownloadsData {
  granularity: L7Granularity;
  from: string;
  to: string;
  timezone: string;
  asOf: string;
  since: L7Since;
  website: L7WebsiteState;
  totals: L7Bucket;
  rows: L7Row[];
}

export type L7BodyState =
  | { kind: "loading" }
  | { kind: "error"; reason: string }
  | { kind: "ready"; data: L7ClientDownloadsData; refreshFailed?: { atClock: string; reason: string } };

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

export interface L7ExportReceipt {
  id: string;
  granularity: L7Granularity;
  from: string;
  to: string;
}

export const L7_GRANULARITY_LABEL: Record<L7Granularity, string> = {
  day: "按日",
  week: "按周",
  month: "按月",
};

export const L7_TABLE_TITLE: Record<L7Granularity, string> = {
  day: "按日明细",
  week: "按周明细",
  month: "按月明细",
};

export const L7_MAX_DAYS = 366;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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

export function isIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** 两个 YYYY-MM-DD 之间相隔的天数（同一天返回 0）。 */
export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

export function shiftIsoDate(date: string, deltaDays: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function isoWeekday(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function isMonday(date: string): boolean {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 1;
}

/**
 * 校验起止日期（含首尾最多 366 天，最晚到业务今天）。
 * 返回原因文案（不含「这次没有查询」，由展示处统一拼上）。
 */
export function validateL7DateRange(from: string, to: string, today: string): string | null {
  if (!isIsoDate(from) || !isIsoDate(to)) return "请先选好开始和结束日期";
  if (to < from) return "结束日期不能早于开始日期";
  if (from > today || to > today) return "最晚选到今天";
  if (daysBetween(from, to) + 1 > L7_MAX_DAYS) return "最长 366 天";
  return null;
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
  const parts = [spanLabel, l7ZoneLabel(timezone), includesToday ? "含今天" : "含结束日"];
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
  onDismissReceipt?: () => void;
  /** 额外弹层（例如测试/预览占位或自定义确认框）。 */
  overlays?: ReactNode;
}
