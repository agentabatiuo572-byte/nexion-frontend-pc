import { supportContractMalformed } from "./m-support-read-contract.ts";
import { PERFORMANCE_VERSION, performanceInstant, performanceInteger, performanceObject, performanceText } from "./support-performance-contract.ts";

export const bindingSourceLabels = {
  INHERITED: "邀请继承", ADVISOR_CODE: "客服邀请码", ASSIGNED: "分配", MIGRATED: "历史迁移",
} as const;
export type BindingSource = keyof typeof bindingSourceLabels;
export type BindingScope = { mode: "PERSONAL" | "MANAGED" | "ALL"; groupId?: number };
export type BindingDays = 7 | 30;
const keys = Object.keys(bindingSourceLabels) as BindingSource[];

export function isBindingSource(value: unknown): value is BindingSource {
  return typeof value === "string" && Object.hasOwn(bindingSourceLabels, value);
}

function malformed(field: string): never { return supportContractMalformed(`bindingSources.${field}`); }
function fields(value: unknown, allowed: string) {
  const row = performanceObject(value);
  if (Object.keys(row).some(key => !allowed.split(" ").includes(key))) malformed("fields");
  return row;
}

function snapshot(value: unknown, scope: BindingScope, extra: string) {
  const row = fields(value, `mode groupId asOf queryVersion ${extra}`);
  if (row.mode !== scope.mode || row.groupId !== scope.groupId?.toString()) throw new Error("SUPPORT_READ_SCOPE_INVALID");
  const queryVersion = performanceText(row.queryVersion);
  if (!/^sbs-v1:[0-9a-f]{64}$/.test(queryVersion)) malformed("queryVersion");
  return { row, queryVersion, asOf: performanceInstant(row.asOf) };
}

function counts(value: unknown, total: number) {
  const row = performanceObject(value);
  if (Object.keys(row).length !== keys.length) malformed("sources");
  const result = { ADVISOR_CODE: performanceInteger(row.ADVISOR_CODE), INHERITED: performanceInteger(row.INHERITED),
    ASSIGNED: performanceInteger(row.ASSIGNED), MIGRATED: performanceInteger(row.MIGRATED) };
  if (keys.reduce((sum, key) => sum + result[key], 0) !== total) malformed("total");
  return result;
}

export function parseBindingSources(value: unknown, scope: BindingScope) {
  const { row, ...meta } = snapshot(value, scope, "boundTotal sources");
  const boundTotal = performanceInteger(row.boundTotal);
  const sources = counts(row.sources, boundTotal);
  return { ...meta, boundTotal, items: keys.filter(key => sources[key] > 0)
    .map(key => ({ key, label: bindingSourceLabels[key], count: sources[key] })) };
}

// 起止是业务日，不用浏览器时区切日，也不把正式起点之前的空缺补成 0。
export function parseDailyBindings(value: unknown, scope: BindingScope, window: BindingDays) {
  const { row, ...meta } = snapshot(value, scope,
    "metricVersion sourceVersion businessZone from to effectiveFrom effectiveTo publishedAt stale refreshFailed newlyBound days");
  const { stale, refreshFailed, metricVersion } = row;
  const sourceVersion = performanceText(row.sourceVersion), businessZone = performanceText(row.businessZone);
  if (metricVersion !== PERFORMANCE_VERSION || !/^[0-9a-f]{64}$/.test(sourceVersion)
    || typeof stale !== "boolean" || typeof refreshFailed !== "boolean" || !businessZone) malformed("publication");
  let businessDate: Intl.DateTimeFormat;
  try { businessDate = new Intl.DateTimeFormat("en-CA", { timeZone: businessZone, year: "numeric", month: "2-digit", day: "2-digit" }); }
  catch { malformed("businessZone"); }
  const effectiveFrom = performanceInstant(row.effectiveFrom), effectiveTo = performanceInstant(row.effectiveTo);
  const publishedAt = performanceInstant(row.publishedAt), newlyBound = performanceInteger(row.newlyBound);
  const from = performanceText(row.from), to = performanceText(row.to);
  const start = Date.parse(`${from}T00:00:00Z`);
  if (!Number.isFinite(start) || from < "2026-11-20" || Date.parse(effectiveFrom) >= Date.parse(effectiveTo)
    || businessDate.format(Date.parse(effectiveFrom)) !== from || businessDate.format(Date.parse(effectiveTo) - 1) !== to
    || Date.parse(effectiveTo) > Date.parse(meta.asOf) || !Array.isArray(row.days) || !row.days.length
    || row.days.length > window || (row.days.length < window && from !== "2026-11-20")) malformed("window");
  let sum = 0;
  const days = row.days.map((entry, index) => {
    const day = fields(entry, "date newlyBound sources");
    const date = new Date(start + index * 86_400_000).toISOString().slice(0, 10);
    if (day.date !== date) malformed("date");
    const count = performanceInteger(day.newlyBound);
    const sources = counts(day.sources, count);
    sum += count;
    return { dateLabel: date.slice(5), fullDate: date, isToday: date === to,
      advisorCode: sources.ADVISOR_CODE, inherited: sources.INHERITED, other: sources.ASSIGNED + sources.MIGRATED };
  });
  if (days[0].fullDate !== from || days[days.length - 1].fullDate !== to || sum !== newlyBound) malformed("days");
  return { ...meta, metricVersion, sourceVersion, businessZone, from, to, effectiveFrom, effectiveTo,
    stale, refreshFailed, publishedAt, newlyBound, days };
}
