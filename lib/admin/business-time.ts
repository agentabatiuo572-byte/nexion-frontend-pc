/**
 * R-1: the business time zone comes from the backend (A3 业务时区). Until it loads, and whenever it cannot be
 * read, the console keeps the historical Beijing time. Storage timestamps stay Asia/Shanghai local time.
 */
export type BusinessZone = { zoneId: string; label: string; offset: string };
const DEFAULT_ZONE: BusinessZone = { zoneId: "Asia/Shanghai", label: "北京时间", offset: "UTC+8" };
let current = DEFAULT_ZONE;
const listeners = new Set<() => void>();

export function businessZone(): BusinessZone { return current; }

export function setBusinessZone(next: BusinessZone | null) {
  const value = next && next.zoneId ? next : DEFAULT_ZONE;
  if (value.zoneId === current.zoneId && value.label === current.label && value.offset === current.offset) return;
  current = value;
  listeners.forEach((listener) => listener());
}

/** Notifies when the super admin's zone change is picked up; returns the unsubscribe function. Kept framework-free. */
export function subscribeBusinessZone(listener: () => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }

/** "越南时间（UTC+7）" for captions that state the zone once. */
export function businessZoneText(zone: BusinessZone = current): string { return `${zone.label}（${zone.offset}）`; }

/** Fixed offset of the business zone in minutes (only zones without daylight saving are offered). */
export function businessOffsetMinutes(zone: BusinessZone = current): number {
  const match = /^UTC([+-])(\d{1,2})(?::(\d{2}))?$/.exec(zone.offset);
  if (!match) return 480;
  return (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3] ?? 0));
}

/** Interpret a datetime-local input in the configured business zone. */
export function parseBusinessDateTimeInput(value: string): number {
  return Date.parse(`${value}Z`) - businessOffsetMinutes() * 60_000;
}

/** Format an instant for a minute-precision datetime-local input in the business zone. */
export function formatBusinessDateTimeInput(timestamp: number): string {
  return new Date(timestamp + businessOffsetMinutes() * 60_000).toISOString().slice(0, 16);
}

/** 业务日历的日期 YYYY-MM-DD，offsetDays 传 -1 是昨天。业务时区都没有夏令时，按整天减就行。 */
export function businessDay(offsetDays = 0, timeZone = current.zoneId): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now() + offsetDays * 86_400_000);
}

/** 读取时间「09:21」，按业务时区。 */
export function businessClock(timestamp: number, timeZone = current.zoneId): string {
  return new Intl.DateTimeFormat("zh-CN", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(timestamp);
}

/** 后端给的「本次读取」时刻（字符串）写成「09:21」（04 CP-44），时区由调用方写一次；读不出的照 businessListTime 写「—」或「时间待核验」。 */
export function businessReadClock(value: unknown): string {
  const time = businessListTime(value);
  return time.iso ? businessClock(Date.parse(time.iso)) : time.short;
}

/** 业务时区的「2026-11-05 14:30」（TX-26），传时间戳。时区由调用方写一次。 */
export function businessStamp(timestamp: number, timeZone = current.zoneId): string {
  return `${new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(timestamp)} ${businessClock(timestamp, timeZone)}`;
}

/** Backend LocalDateTime has no offset and uses the Asia/Shanghai storage clock. */
export function parseBusinessTime(value: string): number {
  const unzoned = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?)$/.exec(value);
  return Date.parse(unzoned ? `${unzoned[1]}T${unzoned[2]}+08:00` : value);
}

/** Display business-local and offset timestamps consistently, independently of the browser zone. */
export function formatBusinessTime(value: unknown, options: Intl.DateTimeFormatOptions, fallback = "-"): string {
  if (typeof value !== "string" || !value.trim()) return fallback;
  const timestamp = parseBusinessTime(value.trim());
  if (!Number.isFinite(timestamp)) return fallback;
  return `${new Intl.DateTimeFormat("zh-CN", { ...options, timeZone: current.zoneId, hourCycle: "h23" }).format(timestamp)}（${current.label}）`;
}

/** 完整时间「2026-10-19 19:18:05」（TX-26），时区由调用方写一次。 */
export function formatBusinessTimeFull(value: unknown, fallback = "-"): string {
  if (typeof value !== "string" || !value.trim()) return fallback;
  const timestamp = parseBusinessTime(value.trim());
  if (!Number.isFinite(timestamp)) return fallback;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: current.zoneId, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(timestamp).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

/** Compact business-local stamp ("2026-10-19 19:18") for dense side panels; the zone is stated once by the caller (M-12). */
export function formatBusinessTimeCompact(value: unknown, fallback = "-"): string {
  if (typeof value !== "string" || !value.trim()) return fallback;
  const timestamp = parseBusinessTime(value.trim());
  if (!Number.isFinite(timestamp)) return fallback;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: current.zoneId, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(timestamp).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

export type BusinessListTime = { short: string; full: string; iso?: string };

/**
 * 列表、卡片、记录里的时间（TX-26、ST-76）：今年「11-05 14:30」，不是今年「2025-11-05 14:30」，「今年」按业务时区算。
 * full 是悬停看的到分钟完整时间，和 businessStamp 同一个写法；iso 给 <time dateTime>。
 * 传原始值：后端 ISO、无时区的存储时刻（按 UTC+8 解释）或毫秒。空值、只有「—」「-」的占位、毫秒 0（不显示成 1970 年）写「—」；
 * 解析不了写「时间待核验」。这两种没有 iso。rd 的 ListTime 用它渲染，页面一般直接用 ListTime。
 */
export function businessListTime(value: unknown, timeZone = current.zoneId): BusinessListTime {
  const text = typeof value === "string" ? value.trim() : "";
  if (value == null || (typeof value === "number" && value <= 0) || (typeof value === "string" && (!text || text === "—" || text === "-"))) return { short: "—", full: "—" };
  const timestamp = typeof value === "number" ? value : typeof value === "string" ? parseBusinessTime(text) : Number.NaN;
  if (!Number.isFinite(timestamp)) return { short: "时间待核验", full: "时间待核验" };
  const full = businessStamp(timestamp, timeZone);
  return { short: full.slice(0, 4) === businessDay(0, timeZone).slice(0, 4) ? full.slice(5) : full, full, iso: new Date(timestamp).toISOString() };
}
