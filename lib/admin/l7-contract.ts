/** B265 §5: L7 queries and response. */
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

export const L7_GRANULARITY_LABEL: Record<L7Granularity, string> = {
  day: "按日",
  week: "按周",
  month: "按月",
};

export const L7_MAX_DAYS = 366;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** 两个 YYYY-MM-DD 之间相隔的天数（同一天返回 0）。 */
export function daysBetween(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
}

export function shiftIsoDate(date: string, deltaDays: number): string {
  const time = Date.parse(`${date}T00:00:00Z`);
  return new Date(time + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

/**
 * 校验起止日期（含首尾最多 366 天，最晚到业务今天）。
 * 返回原因文案（不含「这次没有查询」，由展示处统一拼上）。
 */
export function validateL7DateRange(from: string, to: string, today: string): string | null {
  if (!isIsoDate(from) || !isIsoDate(to)) return "请先选好开始和结束日期";
  if (to < from) return "结束日期不能早于开始日期";
  if (daysBetween(from, to) + 1 > L7_MAX_DAYS) return "最长 366 天";
  if (from > today || to > today) return "最晚选到今天";
  return null;
}

export type L7Query = Pick<L7ClientDownloadsData, "granularity" | "from" | "to">;

export function isL7Granularity(value: unknown): value is L7Granularity {
  return value === "day" || value === "week" || value === "month";
}

export function l7Scope({ granularity, from, to }: L7Query): string {
  return `granularity=${granularity};from=${from};to=${to}`;
}

export function parseL7Scope(value: string): L7Query | null {
  const match = /^granularity=(day|week|month);from=(\d{4}-\d{2}-\d{2});to=(\d{4}-\d{2}-\d{2})$/.exec(value);
  if (!match) return null;
  const [, granularity, from, to] = match;
  if (!isL7Granularity(granularity) || !isIsoDate(from) || !isIsoDate(to) || from > to || daysBetween(from, to) >= L7_MAX_DAYS) return null;
  return { granularity, from, to };
}

export type L7WebsiteCoverageState = "counted" | "before-start" | "unavailable" | "not-yet-synced";
export type L7WebsiteCoverage = {
  totals: L7WebsiteCoverageState;
  rows: Record<string, L7WebsiteCoverageState>;
};

const COUNTS = {
  h5Clicks: ["ios", "android", "official"],
  websiteClicks: ["ios", "android", "webApp"],
  firstOpens: ["ios", "android"],
  registrations: ["ios", "android", "h5", "appUnknown", "unknown", "total"],
} as const;
const GROUPS = ["h5Clicks", "websiteClicks", "firstOpens", "registrations"] as const;
const STARTED_GROUPS = ["h5Clicks", "firstOpens"] as const;
const OFFSET_INSTANT = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

function invalid(): never {
  throw new Error("L7_RESPONSE_INVALID");
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}

function date(value: unknown): string {
  if (typeof value !== "string" || !isIsoDate(value)) invalid();
  return value;
}

function instant(value: unknown): string {
  if (typeof value !== "string" || !OFFSET_INSTANT.test(value)) invalid();
  date(value.slice(0, 10));
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) invalid();
  return value;
}

function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) invalid();
  return value;
}

function bucket(value: unknown): asserts value is L7Bucket {
  const row = object(value);
  for (const group of GROUPS) {
    if (group !== "registrations" && row[group] === null) continue;
    const counts = object(row[group]);
    const values = COUNTS[group].map(key => count(counts[key]));
    if (group === "registrations" && values.slice(0, -1).reduce((sum, n) => sum + n, 0) !== counts.total) invalid();
  }
}

function periodEnd(from: string, granularity: L7Granularity, to: string): string {
  if (granularity === "day") return from;
  const start = new Date(`${from}T00:00:00Z`);
  if (granularity === "week") start.setUTCDate(start.getUTCDate() + (7 - start.getUTCDay()) % 7);
  else start.setUTCMonth(start.getUTCMonth() + 1, 0);
  const end = start.toISOString().slice(0, 10);
  return end < to ? end : to;
}

/** ST-37: a successful response must cover the applied range in complete, consistent buckets. */
export function parseL7ClientDownloads(value: unknown, query: L7Query): {
  data: L7ClientDownloadsData;
  websiteCoverage: L7WebsiteCoverage;
} {
  const raw = object(value);
  const from = date(raw.from);
  const to = date(raw.to);
  if (raw.granularity !== query.granularity || from !== query.from || to < from) invalid();
  if (typeof raw.timezone !== "string" || !raw.timezone || /^[+-]/.test(raw.timezone)) invalid();
  let calendarDate: Intl.DateTimeFormat;
  try {
    calendarDate = new Intl.DateTimeFormat("en-CA", { timeZone: raw.timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  } catch {
    invalid();
  }
  const asOf = instant(raw.asOf);
  const businessDay = calendarDate.format(Date.parse(asOf));
  if (to !== (query.to < businessDay ? query.to : businessDay)) invalid();
  const rawSince = object(raw.since);
  const since = {
    h5Clicks: rawSince.h5Clicks === null ? null : date(rawSince.h5Clicks),
    websiteClicks: rawSince.websiteClicks === null ? null : date(rawSince.websiteClicks),
    firstOpens: rawSince.firstOpens === null ? null : date(rawSince.firstOpens),
  };
  const website = object(raw.website);
  if (website.status !== "OK" && website.status !== "UNAVAILABLE") invalid();
  const coveredUntil = website.coveredUntil === null ? null : instant(website.coveredUntil);
  // The waterline covers times strictly before it, so midnight alone gives no coverage for that day.
  const coveredDay = coveredUntil === null ? null : calendarDate.format(Date.parse(coveredUntil) - 1);

  function validatePeriod(values: L7Bucket, start: string, end: string): L7WebsiteCoverageState {
    for (const group of STARTED_GROUPS) {
      const sinceDate = since[group];
      if ((values[group] === null) !== (sinceDate === null || end < sinceDate)) invalid();
    }
    const sinceDate = since.websiteClicks;
    let state: L7WebsiteCoverageState;
    if (sinceDate && end < sinceDate) state = "before-start";
    else if (website.status === "UNAVAILABLE") state = "unavailable";
    else if (!sinceDate) state = "before-start";
    else {
      if (coveredDay === null) invalid();
      state = (start > sinceDate ? start : sinceDate) > coveredDay ? "not-yet-synced" : "counted";
    }
    if ((values.websiteClicks === null) !== (state !== "counted")) invalid();
    return state;
  }

  const totals = raw.totals;
  bucket(totals);
  const totalsCoverage = validatePeriod(totals, from, to);
  if (!Array.isArray(raw.rows)) invalid();
  const rowCoverage: L7WebsiteCoverage["rows"] = {};
  const rows: L7Row[] = [];
  let nextStart = from;
  for (const value of raw.rows) {
    const entry = object(value);
    const start = date(entry.from);
    const end = date(entry.to);
    if (nextStart > to || start !== nextStart || end !== periodEnd(start, query.granularity, to)) invalid();
    bucket(entry);
    rowCoverage[start] = validatePeriod(entry, start, end);
    rows.push({ ...entry, from: start, to: end });
    nextStart = shiftIsoDate(end, 1);
  }
  if (rows.at(-1)?.to !== to) invalid();
  for (const group of GROUPS) {
    const total = totals[group];
    if (total === null) continue;
    const values = object(total);
    for (const key of COUNTS[group]) {
      const sum = rows.reduce((sum, row) => {
        const rowCounts = row[group];
        return rowCounts === null ? sum : sum + (object(rowCounts)[key] as number);
      }, 0);
      if (sum !== values[key]) invalid();
    }
  }

  return {
    data: {
      granularity: query.granularity, from, to, timezone: raw.timezone, asOf, since,
      website: { status: website.status, coveredUntil }, totals, rows,
    },
    websiteCoverage: { totals: totalsCoverage, rows: rowCoverage },
  };
}
