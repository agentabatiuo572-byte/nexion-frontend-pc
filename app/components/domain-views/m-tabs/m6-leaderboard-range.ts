import { businessDay, businessStamp } from "@/lib/admin/business-time";
import { isLeaderboardDate, leaderboardRangeDays, LEADERBOARD_RANGE_MAX_DAYS, type LeaderboardQuery } from "@/lib/admin/support-leaderboard-client";

export const RANGE_PRESETS = [
  { value: "today", label: "今天" }, { value: "yesterday", label: "昨天" }, { value: "last7", label: "近 7 天" },
  { value: "thisMonth", label: "本月" }, { value: "lastMonth", label: "上月" }, { value: "custom", label: "自定义" },
] as const;
export type RangePreset = typeof RANGE_PRESETS[number]["value"];
type DatePair = { from: string; to: string };
export type BoardRange = { preset: "thisMonth"; explicit?: true }
  | { preset: Exclude<RangePreset, "custom" | "thisMonth"> } | ({ preset: "custom" } & DatePair);

function dayBefore(day: string) {
  return new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
}

export function rangeDates(range: BoardRange, timeZone: string): DatePair {
  if (range.preset === "custom") return { from: range.from, to: range.to };
  const today = businessDay(0, timeZone);
  const monthStart = `${today.slice(0, 7)}-01`;
  switch (range.preset) {
    case "today": return { from: today, to: today };
    case "yesterday": {
      const yesterday = dayBefore(today);
      return { from: yesterday, to: yesterday };
    }
    case "last7": return { from: businessDay(-6, timeZone), to: today };
    case "thisMonth": return { from: monthStart, to: today };
    case "lastMonth": {
      const to = dayBefore(monthStart);
      return { from: `${to.slice(0, 7)}-01`, to };
    }
  }
}

const MATCH_ORDER = ["thisMonth", "today", "yesterday", "last7", "lastMonth"] as const;
export function recognizeRange(from: string, to: string, timeZone: string): BoardRange {
  const preset = MATCH_ORDER.find(preset => {
    const dates = rangeDates({ preset }, timeZone);
    return dates.from === from && dates.to === to;
  });
  return preset === "thisMonth" ? { preset, explicit: true } : preset ? { preset } : { preset: "custom", from, to };
}

export function rangeStart(instant: string, timeZone: string) {
  const stamped = businessStamp(Date.parse(instant), timeZone);
  const day = stamped.slice(0, 10);
  const [, month, date] = day.split("-");
  return { day, text: `${Number(month)} 月 ${Number(date)} 日 ${stamped.slice(11)}` };
}

export function rangeFromMonth(month: string, timeZone: string, firstDay?: string): BoardRange | undefined {
  const currentMonth = businessDay(0, timeZone).slice(0, 7);
  if (month > currentMonth || firstDay && month < firstDay.slice(0, 7)) return undefined;
  if (month === currentMonth) return { preset: "thisMonth", explicit: true };
  if (month === rangeDates({ preset: "lastMonth" }, timeZone).to.slice(0, 7)) return { preset: "lastMonth" };

  const from = `${month}-01`;
  const nextMonth = new Date(from);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  return { preset: "custom", from: firstDay && firstDay > from ? firstDay : from, to: dayBefore(nextMonth.toISOString().slice(0, 10)) };
}

export function rangeProblem(from: string, to: string, today?: string, dataStart?: ReturnType<typeof rangeStart>) {
  if (!isLeaderboardDate(from) || !isLeaderboardDate(to)) return "请选择有效的开始和结束日期。";
  const days = leaderboardRangeDays(from, to);
  if (days < 1) return "开始日期不能晚于结束日期。";
  if (days > LEADERBOARD_RANGE_MAX_DAYS) return `一次最多选 ${LEADERBOARD_RANGE_MAX_DAYS} 天，现在选了 ${days} 天。`;
  if (dataStart && from < dataStart.day) return `最早只能选 ${dataStart.text.replace(/ \d{2}:\d{2}$/, "")}。`;
  if (today && to > today) return "最晚只能选到今天。";
}

export const DEFAULT_RANGE: BoardRange = { preset: "thisMonth" };
const DEFAULT_BOARD = "netContribution";
const DEFAULT_PAGE_SIZE = 20;
const PAGE_SIZES = [5, 10, 20];
const URL_FIELDS = ["board", "range", "from", "to", "page", "pageSize", "scope", "groupId", "month"] as const;

function validAddressMonth(month: string, hasRange: boolean) {
  return !hasRange && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month);
}

export function readBoardAddress(params: URLSearchParams) {
  const [board, preset, from, to, page, pageSize, scope, groupId, month] = URL_FIELDS.map(field => params.get(field));
  const validBoard = board === null || board === DEFAULT_BOARD || board === "firstPayment" || board === "customers";
  const validSize = pageSize === null || PAGE_SIZES.some(size => String(size) === pageSize);
  const validPage = page === null || /^[1-9]\d*$/.test(page) && Number.isSafeInteger(Number(page));
  const validScope = scope === null || scope === "all" || scope === "ownGroup" || scope === "managedGroups";
  const validGroup = groupId === null || scope !== null && scope !== "all" && /^[1-9]\d*$/.test(groupId) && Number.isSafeInteger(Number(groupId));
  const validRange = preset === "custom" ? !rangeProblem(from ?? "", to ?? "")
    : from === null && to === null && (preset === null || RANGE_PRESETS.some(item => item.value === preset));
  const validMonth = month === null || validAddressMonth(month, preset !== null || from !== null || to !== null);
  const repeated = URL_FIELDS.some(field => params.getAll(field).length > 1);
  const invalid = repeated || !validBoard || !validRange || !validPage || !validSize || !validScope || !validGroup || !validMonth;
  const range: BoardRange = !validRange || repeated || preset === null ? DEFAULT_RANGE
    : preset === "thisMonth" ? { preset, explicit: true }
    : preset === "custom" ? { preset, from: from!, to: to! } : { preset: preset as Exclude<RangePreset, "custom" | "thisMonth"> };
  const query: LeaderboardQuery = { board: !repeated && validBoard ? board ?? DEFAULT_BOARD : DEFAULT_BOARD, currency: "USDT",
    scope: !repeated && validScope && validGroup ? scope ?? "all" : "all",
    groupId: !repeated && validScope && validGroup ? groupId ?? undefined : undefined,
    pageNum: !invalid && page ? Number(page) : 1,
    pageSize: !repeated && validSize && pageSize ? Number(pageSize) : DEFAULT_PAGE_SIZE };
  const agents = params.getAll("agentId");
  const agentId = agents.length === 1 && /^[1-9]\d*$/.test(agents[0]) && Number.isSafeInteger(Number(agents[0])) ? agents[0] : undefined;
  // 不能把无效范围恢复成全员后继续定位。定位链接只沿用范围和每页条数。
  if (agentId && validScope && validGroup && !repeated) {
    return { query: { ...query, board: DEFAULT_BOARD, pageNum: 1 } satisfies LeaderboardQuery, range: DEFAULT_RANGE, agentId, invalid: false };
  }
  return { query, range, month: !repeated && validMonth ? month ?? undefined : undefined, invalid, invalidAgent: agents.length > 0 && !agentId };
}

export function writeBoardAddress(url: URL, query: LeaderboardQuery, range: BoardRange, month?: string) {
  const preset = range.preset === "thisMonth" && !range.explicit ? undefined : range.preset;
  const values = {
    board: query.board === DEFAULT_BOARD ? undefined : query.board,
    range: preset,
    from: range.preset === "custom" ? range.from : undefined,
    to: range.preset === "custom" ? range.to : undefined,
    page: query.pageNum && query.pageNum > 1 ? String(query.pageNum) : undefined,
    pageSize: query.pageSize && query.pageSize !== DEFAULT_PAGE_SIZE ? String(query.pageSize) : undefined,
    scope: query.scope === "all" ? undefined : query.scope,
    groupId: query.groupId,
    month: month && validAddressMonth(month, preset !== undefined) ? month : undefined,
  };
  for (const field of URL_FIELDS) {
    const value = values[field];
    if (value) url.searchParams.set(field, value);
    else url.searchParams.delete(field);
  }
}
