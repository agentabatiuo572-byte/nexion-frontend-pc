import { AdminAuthEpochChangedError, adminAuthLifecycleEpoch } from "@/lib/admin/auth-lifecycle";
import { isAdminAuthFailure, resetAdminSession } from "@/lib/admin/auth-session";
import { absoluteUnitsText, decimalValues } from "@/lib/admin/b0-decimal";
import { fetchBusinessCalendar } from "@/lib/admin/business-calendar-client";
import { businessClock, businessDay } from "@/lib/admin/business-time";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";

export const DAILY_REPORT_PATH = "/overview/daily-report";

type ObjectRow = Record<string, unknown>;
type Coverage = "full" | "partial" | "none";
type ReportDay = { dayDate: string } & (
  { status: "none"; net: null } | { status: "full" | "partial"; net: string }
);
type TrendPoint = { date: string; weekday: string; net: string; status: "full" | "partial"; dayIndex?: number };
export type HomeYesterday = {
  date: string;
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

function netAmount(value: unknown): string {
  if (typeof value !== "string" || !/^-?\d+(?:\.\d+)?$/.test(value)) return invalid();
  return value;
}

function reportNet(value: unknown): string {
  const metrics = row(value);
  const net = netAmount(metrics.netDepositUsdt);
  const deposit = netAmount(metrics.depositUsdt);
  const withdrawal = netAmount(metrics.withdrawalUsdt);
  if (deposit.startsWith("-") || withdrawal.startsWith("-")) return invalid();
  const { difference, scale } = decimalValues(deposit, withdrawal);
  const expected = `${difference < 0 ? "-" : ""}${absoluteUnitsText(difference, scale)}`;
  if (decimalValues(expected, net).difference !== BigInt(0)) return invalid();
  return net;
}

function reportDays(raw: ObjectRow, requestedFrom: string, yesterday: string): ReportDay[] {
  const statisticsStart = date(raw.statisticsStart);
  const expectedFrom = statisticsStart > requestedFrom ? statisticsStart : requestedFrom;
  const empty = expectedFrom > yesterday;
  if (!Array.isArray(raw.days) || !Array.isArray(raw.remarks)) return invalid();
  if (empty) {
    if (raw.from !== null || raw.to !== null || raw.days.length || raw.remarks.length) return invalid();
    return [];
  }
  if (raw.from !== expectedFrom || raw.to !== yesterday || raw.days.length !== daysBetween(expectedFrom, yesterday) + 1) return invalid();
  return raw.days.map((entry, index): ReportDay => {
    const day = row(entry);
    const dayDate = date(day.date);
    const expected = shiftDay(yesterday, -index);
    if (dayDate !== expected) return invalid();
    if (day.coverage === "none" && day.metrics === null) return { dayDate, status: "none", net: null };
    if (day.coverage !== "full" && day.coverage !== "partial") return invalid();
    return { dayDate, status: day.coverage, net: reportNet(day.metrics) };
  });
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
  if (response.ok && !body) return invalid();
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
  if (typeof asOf !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/.test(asOf) || !Number.isFinite(Date.parse(asOf))
    || typeof raw.timezone !== "string" || !Array.isArray(raw.remarks)) return invalid();
  const days = reportDays(raw, from, yesterday);
  const [latest] = days;
  const trend: TrendPoint[] = [];
  for (const day of days.toReversed()) {
    if (day.status !== "none") {
      trend.push({ date: monthDay(day.dayDate), weekday: weekday(day.dayDate), net: day.net, status: day.status,
        dayIndex: daysBetween(from, day.dayDate) });
    }
  }

  let activity: HomeYesterday["activity"] = null;
  for (const entry of raw.remarks) {
    const remark = row(entry);
    const start = date(remark.startDate);
    const end = date(remark.endDate);
    if (start > end || typeof remark.name !== "string" || !remark.name.trim()
      || remark.totalDays !== daysBetween(start, end) + 1) return invalid();
    if (start <= yesterday && yesterday <= end) {
      if (activity) return invalid();
      // 起或止不在今年（业务时区）时两头都写完整日期，否则只写月-日（TX-26）。
      const fullDates = start.slice(0, 4) !== today.slice(0, 4) || end.slice(0, 4) !== today.slice(0, 4);
      activity = { name: remark.name, from: fullDates ? start : monthDay(start), to: fullDates ? end : monthDay(end), day: daysBetween(start, yesterday) + 1, days: remark.totalDays };
    }
  }

  return {
    date: monthDay(yesterday), weekday: weekday(yesterday), net: latest?.net ?? null, status: latest?.status ?? "none", asOf,
    asOfClock: businessClock(Date.parse(asOf), raw.timezone),
    zoneLabel: raw.timezone === calendar.currentZoneId ? calendar.currentZoneLabel : raw.timezone,
    trendRange: trend.length ? { from: trend[0].date, to: trend[trend.length - 1].date } : undefined,
    trend, activity,
  };
}
