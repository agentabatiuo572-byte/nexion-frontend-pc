import { AdminAuthEpochChangedError, adminAuthLifecycleEpoch } from "@/lib/admin/auth-lifecycle";
import { isAdminAuthFailure, resetAdminSession } from "@/lib/admin/auth-session";
import { absoluteUnitsText, decimalValues } from "@/lib/admin/b0-decimal";
import type { BusinessCalendarView } from "@/lib/admin/business-calendar-client";
import { businessClock, businessDay, businessStamp, parseBusinessTime } from "@/lib/admin/business-time";
import { visibleReasonLength } from "@/lib/admin/a2-client";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";

import { adminIdentityFromParts } from "./admin-identity";
import type { Coverage, DailyReportSnapshot, DateRange, ExportReceipt, Metrics, Operator, Remark, ReportDay } from "./daily-report-types";

export const DAILY_REPORT_PATH = "/overview/daily-report";

type ObjectRow = Record<string, unknown>;
const AMOUNTS = ["walletTopupUsdt", "directPurchaseUsdt", "depositUsdt", "withdrawalUsdt", "netDepositUsdt",
  "purchaseUsdt", "purchaseDirectUsdt", "purchaseBalanceUsdt"] as const;
const COUNTS = ["walletTopupCount", "directPurchaseCount", "depositCount", "withdrawalCount", "purchaseCount",
  "purchaseDirectCount", "purchaseBalanceCount", "purchaseFullDeductCount", "firstDepositCount"] as const;
type TrendPoint = { date: string; weekday: string; net: string; status: "full" | "partial"; dayIndex?: number };
export type HomeYesterday = {
  date: string;
  /** 业务昨天的年份（书脊用）。 */
  year: string;
  weekday: string;
  net: string | null;
  status: Coverage;
  asOf: string;
  asOfClock?: string;
  zoneLabel?: string;
  trendRange?: { from: string; to: string };
  trend: readonly TrendPoint[];
  activity: { name: string; from: string; to: string; day: number; days: number } | null;
};
export type HomeYesterdayIssue =
  | { kind: "not-ready" }
  | { kind: "calendar-error"; reason: string };

const DAY = 86_400_000;
const dayStamp = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const shiftDay = (day: string, offset: number) => new Date(dayStamp(day) + offset * DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => (dayStamp(to) - dayStamp(from)) / DAY;
const monthDay = (day: string) => day.slice(5);
const weekdayFormat = new Intl.DateTimeFormat("zh-CN", { weekday: "short", timeZone: "UTC" });
const weekday = (day: string) => weekdayFormat.format(dayStamp(day));

function invalid(): never {
  throw new Error("DAILY_REPORT_RESPONSE_INVALID");
}

function row(value: unknown): ObjectRow {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
  return value as ObjectRow;
}

export function isReportDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith("0000")
    && Number.isFinite(dayStamp(value)) && shiftDay(value, 0) === value;
}

function date(value: unknown): string {
  return isReportDate(value) ? value : invalid();
}

function timestamp(value: unknown): number {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return invalid();
  date(value.slice(0, 10));
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) return invalid();
  return instant;
}

function amount(value: unknown, signed = false): value is string {
  return typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value) && (signed || !value.startsWith("-"));
}

function amountSumMatches(total: string, parts: readonly string[]) {
  let remaining = total;
  for (const part of parts) {
    const { difference, scale } = decimalValues(remaining, part);
    remaining = `${difference < BigInt(0) ? "-" : ""}${absoluteUnitsText(difference, scale)}`;
  }
  return decimalValues(remaining, "0").difference === BigInt(0);
}

const countSumMatches = (total: number, parts: readonly number[]) =>
  BigInt(total) === parts.reduce((sum, part) => sum + BigInt(part), BigInt(0));
const positiveInteger = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

function parseOperator(value: unknown): Operator {
  const operator = row(value);
  if (typeof operator.name !== "string" || typeof operator.account !== "string") return invalid();
  const nameIdentity = adminIdentityFromParts(operator.name, operator.account, operator.alias);
  return { name: operator.name, account: operator.account, alias: nameIdentity?.alias, nameIdentity };
}

function averageMatches(value: unknown, total: string, count: number) {
  if (count === 0) return value === null;
  if (!amount(value) || !/^\d+(?:\.\d{1,2})?$/.test(value)) return false;
  const { currentUnits, scale } = decimalValues(total, "0");
  const cents = currentUnits * BigInt(100) / (BigInt(10) ** BigInt(scale) * BigInt(count));
  return decimalValues(value, absoluteUnitsText(cents, 2)).difference === BigInt(0);
}

function reportMetrics(value: unknown): Metrics {
  const raw = row(value);
  if (!AMOUNTS.every((key) => amount(raw[key], key === "netDepositUsdt"))
    || !COUNTS.every((key) => typeof raw[key] === "number" && Number.isSafeInteger(raw[key]) && raw[key] >= 0)) return invalid();
  const m = raw as Metrics;
  if (!amountSumMatches(m.depositUsdt, [m.walletTopupUsdt, m.directPurchaseUsdt])
    || !amountSumMatches(m.depositUsdt, [m.netDepositUsdt, m.withdrawalUsdt])
    || !amountSumMatches(m.purchaseUsdt, [m.purchaseDirectUsdt, m.purchaseBalanceUsdt])
    || !countSumMatches(m.depositCount, [m.walletTopupCount, m.directPurchaseCount])
    || !countSumMatches(m.purchaseCount, [m.purchaseDirectCount, m.purchaseBalanceCount, m.purchaseFullDeductCount])
    || !averageMatches(raw.avgDepositUsdt, m.depositUsdt, m.depositCount)
    || !averageMatches(raw.avgWithdrawalUsdt, m.withdrawalUsdt, m.withdrawalCount)) return invalid();
  return m;
}

function checkTotals(value: unknown, days: readonly ReportDay[]) {
  const total = reportMetrics(value);
  const metrics = days.flatMap((day) => day.metrics ? [day.metrics] : []);
  if (!AMOUNTS.every((key) => amountSumMatches(total[key], metrics.map((day) => day[key])))
    || !COUNTS.every((key) => countSumMatches(total[key], metrics.map((day) => day[key])))) return invalid();
  return total;
}

function reportDays(raw: ObjectRow, from: string, to: string, cutoffDay: string): ReportDay[] {
  if (!Array.isArray(raw.days)) return invalid();
  if (from > to) {
    if (raw.from !== null || raw.to !== null || raw.days.length) return invalid();
    return [];
  }
  if (raw.from !== from || raw.to !== to || raw.days.length !== daysBetween(from, to) + 1) return invalid();
  return raw.days.map((entry, index): ReportDay => {
    const day = row(entry);
    const dayDate = date(day.date);
    const status = dayDate < cutoffDay ? "full" : dayDate === cutoffDay ? "partial" : "none";
    if (dayDate !== shiftDay(to, -index) || day.coverage !== status) return invalid();
    if (status !== "none") return { date: dayDate, coverage: status, metrics: reportMetrics(day.metrics) };
    if (day.metrics !== null) return invalid();
    return { date: dayDate, coverage: status, metrics: null };
  });
}

/** 截至时刻的归属日按当时生效的 LEGACY 日历版本，回包 timezone 是现在的时区。 */
function cutoffZone(calendar: BusinessCalendarView, instant: number, timezone: string) {
  let zone = timezone;
  let effectiveAt = -Infinity;
  for (const version of calendar.history) {
    if (version.track !== "LEGACY" && version.track !== "GLOBAL") continue;
    const at = parseBusinessTime(version.effectiveStorageAt);
    if (at <= instant && at > effectiveAt) {
      zone = version.zoneId;
      effectiveAt = at;
    }
  }
  return zone;
}

const API = "/api/admin/overview/daily-report";

export class DailyReportError extends Error {
  constructor(readonly httpStatus: number, readonly reasonCode: string, readonly data: unknown) {
    super(formatAdminApiError(reasonCode, "DAILY_REPORT_UNAVAILABLE", "read"));
  }
}

export class DailyReportOutcomeUnknown extends Error {}

export type DailyReportMutationRequest = {
  method: "POST" | "PUT" | "DELETE";
  path: string;
  body?: string;
};

async function requestReport(path: string, init?: RequestInit) {
  let response: Response;
  try {
    response = await guardedFetch(`${API}${path}`, { ...init, cache: "no-store" });
  } catch (error) {
    if (init?.signal?.aborted || error instanceof AdminAuthEpochChangedError) throw error;
    throw new DailyReportError(0, "NETWORK_FAILURE", null);
  }
  const body = await response.json().catch(() => null) as { code?: number; message?: string; data?: unknown } | null;
  if (init?.method && (response.status >= 500 || response.headers.get("X-Nexion-Upstream-Outcome")?.toLowerCase() === "unknown"
      || typeof body?.code !== "number" || body.code >= 500
      || body.message === "IDEMPOTENCY_REQUEST_IN_PROGRESS" || body.message === "IDEMPOTENCY_RESULT_UNKNOWN")) {
    throw new DailyReportOutcomeUnknown();
  }
  if (response.ok && typeof body?.code !== "number") return invalid();
  if (!response.ok || body?.code !== 0) {
    const status = response.ok ? body?.code ?? response.status : response.status;
    if (isAdminAuthFailure(status, body?.message)) resetAdminSession();
    throw new DailyReportError(status, body?.message ?? "DAILY_REPORT_UNAVAILABLE", body?.data);
  }
  return body.data;
}

export function parseRemark(value: unknown, timezone: string, today: string): Remark {
  const remark = row(value);
  const startDate = date(remark.startDate);
  const endDate = date(remark.endDate);
  const totalDays = daysBetween(startDate, endDate) + 1;
  if (totalDays < 1 || totalDays > 366 || !positiveInteger(remark.id) || !positiveInteger(remark.version)
    || typeof remark.name !== "string" || visibleReasonLength(remark.name) < 1 || visibleReasonLength(remark.name) > 20
    || (remark.description !== null && (typeof remark.description !== "string" || visibleReasonLength(remark.description) > 200))) return invalid();
  const createdBy = parseOperator(remark.createdBy);
  timestamp(remark.createdAt);
  const updatedBy = parseOperator(remark.updatedBy);
  const full = businessStamp(timestamp(remark.updatedAt), timezone);
  return {
    id: remark.id, version: remark.version, startDate, endDate,
    name: remark.name, description: remark.description,
    createdBy, updatedBy, updatedAtText: { full, short: full.slice(0, 4) === today.slice(0, 4) ? full.slice(5) : full },
    totalDays,
  };
}

function checkRemarkOrder(remarks: readonly Remark[], statisticsStart: string) {
  const ids = new Set<number>();
  for (const [i, remark] of remarks.entries()) {
    if (remark.startDate < statisticsStart || ids.has(remark.id)
      || (i > 0 && remark.endDate >= remarks[i - 1].startDate)) return invalid();
    ids.add(remark.id);
  }
}

export async function fetchReport(range: DateRange, calendar: BusinessCalendarView, signal?: AbortSignal) {
  const raw = row(await requestReport(`?${new URLSearchParams({ from: range.from, to: range.to })}`, { signal }));
  const { asOf, timezone } = raw;
  if (typeof asOf !== "string" || timezone !== calendar.currentZoneId || !Array.isArray(raw.remarks)) return invalid();
  const instant = timestamp(asOf);
  const statisticsStart = date(raw.statisticsStart);
  const today = date(raw.today);
  const cutoffDay = businessStamp(instant, cutoffZone(calendar, instant, timezone)).slice(0, 10);
  const asOfText = businessStamp(instant, timezone);
  if (cutoffDay > today) return invalid();
  const from = statisticsStart > range.from ? statisticsStart : range.from;
  const to = today < range.to ? today : range.to;
  const days = reportDays(raw, from, to, cutoffDay);
  const total = checkTotals(raw.total, days);
  const remarks = raw.remarks.map((value) => {
    const entry = row(value);
    const remark = parseRemark(entry, timezone, today);
    const included = days.filter((day) => remark.startDate <= day.date && day.date <= remark.endDate);
    if (!included.length || entry.daysInRange !== included.length || entry.totalDays !== remark.totalDays) return invalid();
    return { ...remark, daysInRange: entry.daysInRange, subtotal: checkTotals(entry.subtotal, included) };
  });
  checkRemarkOrder(remarks, statisticsStart);
  const report: DailyReportSnapshot | null = days.length ? {
    from, to, today, statisticsStart, days, total, remarks, timezone, zoneLabel: calendar.currentZoneLabel,
    asOf, asOfText, asOfClock: asOfText.slice(11), asOfDay: cutoffDay < today ? "yesterday" : "today",
  } : null;
  return { report, statisticsStart, today, asOf, asOfText };
}

export async function fetchReportRemarks(calendar: BusinessCalendarView, signal?: AbortSignal) {
  const raw = row(await requestReport("/remarks", { signal }));
  const statisticsStart = date(raw.statisticsStart);
  if (!Array.isArray(raw.remarks)) return invalid();
  const today = businessDay(0, calendar.currentZoneId);
  const remarks = raw.remarks.map((value) => parseRemark(value, calendar.currentZoneId, today));
  checkRemarkOrder(remarks, statisticsStart);
  return { remarks, statisticsStart };
}

export async function sendDailyReportMutation(request: DailyReportMutationRequest, commandKey: string) {
  try {
    return await requestReport(request.path, {
      method: request.method,
      headers: {
        "Idempotency-Key": commandKey,
        ...(request.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: request.body,
    });
  } catch (error) {
    if (error instanceof DailyReportError && error.reasonCode === "NETWORK_FAILURE") throw new DailyReportOutcomeUnknown();
    throw error;
  }
}

export function parseExportReceipt(raw: unknown): ExportReceipt {
  const { exportNo, recordedAt, operator } = row(raw);
  if (typeof exportNo !== "string" || !/^B6-EXP-[A-Fa-f0-9]{32}$/.test(exportNo) || typeof recordedAt !== "string") return invalid();
  timestamp(recordedAt);
  return { exportNo, recordedAt, operator: parseOperator(operator) };
}

export async function fetchHomeYesterday(calendarRead: Promise<BusinessCalendarView>): Promise<HomeYesterday | HomeYesterdayIssue> {
  const epoch = adminAuthLifecycleEpoch();
  let calendar: BusinessCalendarView;
  try {
    calendar = await calendarRead;
  } catch (error) {
    const status = (error as { httpStatus?: number } | null)?.httpStatus;
    if (status === 401 || status === 403 || epoch !== adminAuthLifecycleEpoch()) throw error;
    const message = error instanceof Error ? error.message : "";
    const reason = message === "BUSINESS_CALENDAR_RESPONSE_INVALID" ? "收到的数据不完整，已停止显示。"
      : message.includes("网络连接失败") ? "网络连接失败，请检查网络后重试。"
        : "暂时没有加载到数据，请稍后重试。";
    return { kind: "calendar-error", reason };
  }
  if (epoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
  const today = businessDay(0, calendar.currentZoneId);
  const yesterday = shiftDay(today, -1);
  const from = shiftDay(yesterday, -6);
  const result = await fetchReport({ from, to: yesterday }, calendar).catch((error: unknown) => {
    if (error instanceof DailyReportError && error.reasonCode === "DAILY_REPORT_NOT_READY") return null;
    throw error;
  });
  if (epoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
  if (!result) return { kind: "not-ready" };
  const { report, asOf, asOfText } = result;
  const days = report?.days ?? [];
  const latest = days.find((day) => day.date === yesterday);
  const trend = days.slice().reverse().flatMap((day): TrendPoint[] =>
    day.coverage !== "none" && day.metrics ? [{
      date: monthDay(day.date), weekday: weekday(day.date), net: day.metrics.netDepositUsdt,
      status: day.coverage, dayIndex: daysBetween(from, day.date),
    }] : []);
  const remark = report?.remarks.find((entry) => entry.startDate <= yesterday && yesterday <= entry.endDate);
  const fullDates = remark && [remark.startDate, remark.endDate].some((day) => day.slice(0, 4) !== today.slice(0, 4));
  return {
    date: monthDay(yesterday), year: yesterday.slice(0, 4), weekday: weekday(yesterday), net: latest?.metrics?.netDepositUsdt ?? null,
    status: latest?.coverage ?? "none", asOf, asOfClock: asOfText.slice(11), zoneLabel: calendar.currentZoneLabel,
    trendRange: trend.length ? { from: trend[0].date, to: trend[trend.length - 1].date } : undefined,
    trend,
    activity: remark ? {
      name: remark.name, from: fullDates ? remark.startDate : monthDay(remark.startDate),
      to: fullDates ? remark.endDate : monthDay(remark.endDate),
      day: daysBetween(remark.startDate, yesterday) + 1, days: remark.totalDays,
    } : null,
  };
}
