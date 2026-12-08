import { AdminAuthEpochChangedError, adminAuthLifecycleEpoch } from "@/lib/admin/auth-lifecycle";
import { isAdminAuthFailure, resetAdminSession } from "@/lib/admin/auth-session";
import { absoluteUnitsText, decimalValues } from "@/lib/admin/b0-decimal";
import { fetchBusinessCalendar, type BusinessCalendarView } from "@/lib/admin/business-calendar-client";
import { businessClock, businessDay, businessStamp, parseBusinessTime } from "@/lib/admin/business-time";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";

export const DAILY_REPORT_PATH = "/overview/daily-report";

type ObjectRow = Record<string, unknown>;
type Coverage = "full" | "partial" | "none";
const AMOUNTS = ["walletTopupUsdt", "directPurchaseUsdt", "depositUsdt", "withdrawalUsdt", "netDepositUsdt",
  "purchaseUsdt", "purchaseDirectUsdt", "purchaseBalanceUsdt"] as const;
const COUNTS = ["walletTopupCount", "directPurchaseCount", "depositCount", "withdrawalCount", "purchaseCount",
  "purchaseDirectCount", "purchaseBalanceCount", "purchaseFullDeductCount", "firstDepositCount"] as const;
type ReportMetrics = Record<(typeof AMOUNTS)[number], string> & Record<(typeof COUNTS)[number], number>;
type ReportDay = { dayDate: string } & (
  { status: "none"; metrics: null } | { status: "full" | "partial"; metrics: ReportMetrics }
);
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

const DAY = 86_400_000;
const dayStamp = (day: string) => Date.parse(`${day}T00:00:00Z`);
const shiftDay = (day: string, offset: number) => new Date(dayStamp(day) + offset * DAY).toISOString().slice(0, 10);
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

function date(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)
    || !Number.isFinite(dayStamp(value)) || shiftDay(value, 0) !== value) return invalid();
  return value;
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
const positiveInteger = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

function checkRemarkOperator(value: unknown) {
  const operator = row(value);
  if (typeof operator.name !== "string" || typeof operator.account !== "string") return invalid();
}

function averageMatches(value: unknown, total: string, count: number) {
  if (count === 0) return value === null;
  if (!amount(value) || !/^\d+(?:\.\d{1,2})?$/.test(value)) return false;
  const { currentUnits, scale } = decimalValues(total, "0");
  const cents = currentUnits * BigInt(100) / (BigInt(10) ** BigInt(scale) * BigInt(count));
  return decimalValues(value, absoluteUnitsText(cents, 2)).difference === BigInt(0);
}

function reportMetrics(value: unknown): ReportMetrics {
  const raw = row(value);
  if (!AMOUNTS.every((key) => amount(raw[key], key === "netDepositUsdt"))
    || !COUNTS.every((key) => typeof raw[key] === "number" && Number.isSafeInteger(raw[key]) && raw[key] >= 0)) return invalid();
  const m = raw as ReportMetrics;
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
    if (status !== "none") return { dayDate, status, metrics: reportMetrics(day.metrics) };
    if (day.metrics !== null) return invalid();
    return { dayDate, status, metrics: null };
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

export async function fetchHomeYesterday(): Promise<HomeYesterday> {
  const epoch = adminAuthLifecycleEpoch();
  const calendar = await fetchBusinessCalendar();
  if (epoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
  const today = businessDay(0, calendar.currentZoneId);
  const yesterday = shiftDay(today, -1);
  const from = shiftDay(yesterday, -6);
  const query = new URLSearchParams({ from, to: yesterday });
  const response = await guardedFetch(`/api/admin/overview/daily-report?${query}`, { cache: "no-store" });
  const body = await response.json().catch(() => null) as { code?: number; message?: string; data?: unknown } | null;
  if (epoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
  if (response.ok && typeof body?.code !== "number") return invalid();
  if (!response.ok || body?.code !== 0) {
    if (isAdminAuthFailure(response.status, body?.message)) resetAdminSession();
    throw Object.assign(new Error(formatAdminApiError(body?.message, "DAILY_REPORT_UNAVAILABLE", "read")), {
      httpStatus: response.status,
      apiCode: body?.code,
      reasonCode: body?.message,
    });
  }

  const raw = row(body.data);
  const asOf = raw.asOf;
  if (typeof asOf !== "string" || typeof raw.timezone !== "string" || !Array.isArray(raw.remarks)) return invalid();
  const instant = timestamp(asOf);
  const statsStart = date(raw.statisticsStart);
  const responseToday = date(raw.today);
  const asOfZone = cutoffZone(calendar, instant, raw.timezone);
  let cutoffDay: string;
  let asOfClock: string;
  try {
    cutoffDay = businessStamp(instant, asOfZone).slice(0, 10);
    asOfClock = businessClock(instant, raw.timezone);
  } catch {
    return invalid();
  }
  if (cutoffDay > responseToday) return invalid();
  const reportFrom = statsStart > from ? statsStart : from;
  const reportTo = responseToday < yesterday ? responseToday : yesterday;
  const days = reportDays(raw, reportFrom, reportTo, cutoffDay);
  checkTotals(raw.total, days);
  const latest = days.find((day) => day.dayDate === yesterday);
  const trend: TrendPoint[] = [];
  for (const day of days.slice().reverse()) {
    if (day.status !== "none") {
      trend.push({ date: monthDay(day.dayDate), weekday: weekday(day.dayDate), net: day.metrics.netDepositUsdt, status: day.status,
        dayIndex: daysBetween(from, day.dayDate) });
    }
  }

  let activity: HomeYesterday["activity"] = null;
  let nextRemarkStart: string | undefined;
  for (const entry of raw.remarks) {
    const remark = row(entry);
    const start = date(remark.startDate);
    const end = date(remark.endDate);
    const remarkDays = days.filter((day) => start <= day.dayDate && day.dayDate <= end);
    if (start > end || start < statsStart || !remarkDays.length || (nextRemarkStart && end >= nextRemarkStart)
      || !positiveInteger(remark.id) || !positiveInteger(remark.version) || typeof remark.name !== "string" || !remark.name.trim()
      || (remark.description !== null && typeof remark.description !== "string") || remark.daysInRange !== remarkDays.length
      || remark.totalDays !== daysBetween(start, end) + 1 || remark.totalDays > 366) return invalid();
    checkRemarkOperator(remark.createdBy);
    checkRemarkOperator(remark.updatedBy);
    timestamp(remark.createdAt);
    timestamp(remark.updatedAt);
    checkTotals(remark.subtotal, remarkDays);
    nextRemarkStart = start;
    if (start <= yesterday && yesterday <= end) {
      // 起或止不在今年（业务时区）时两头都写完整日期，否则只写月-日（TX-26）。
      const fullDates = start.slice(0, 4) !== today.slice(0, 4) || end.slice(0, 4) !== today.slice(0, 4);
      activity = { name: remark.name, from: fullDates ? start : monthDay(start), to: fullDates ? end : monthDay(end), day: daysBetween(start, yesterday) + 1, days: remark.totalDays };
    }
  }

  return {
    date: monthDay(yesterday), year: yesterday.slice(0, 4), weekday: weekday(yesterday), net: latest?.metrics?.netDepositUsdt ?? null, status: latest?.status ?? "none", asOf,
    asOfClock,
    zoneLabel: raw.timezone === calendar.currentZoneId ? calendar.currentZoneLabel : raw.timezone,
    trendRange: trend.length ? { from: trend[0].date, to: trend[trend.length - 1].date } : undefined,
    trend, activity,
  };
}
