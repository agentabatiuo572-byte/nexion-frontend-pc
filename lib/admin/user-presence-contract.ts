import { businessStamp, parseBusinessTime } from "./business-time";
import { isIsoDate } from "./l7-contract";

const APP_CLIENTS = ["IOS", "ANDROID", "APP_UNKNOWN"] as const;
const SESSION_CLIENTS = [...APP_CLIENTS, "H5"] as const;
const REGISTRATION_CLIENTS = [...SESSION_CLIENTS, "UNKNOWN"] as const;
const PRESENCE_FILTERS = ["ONLINE", "ONLINE_IOS", "ONLINE_ANDROID", "ONLINE_H5", "OFFLINE"] as const;
const LOGIN_DEVICE_STATUSES = ["ONLINE", "LOGGED_IN", "SIGNED_OUT"] as const;

export type SessionClient = typeof SESSION_CLIENTS[number];
export type RegistrationClient = typeof REGISTRATION_CLIENTS[number];
export type UserPresenceFilter = typeof PRESENCE_FILTERS[number];
export type UserLoginDeviceStatus = typeof LOGIN_DEVICE_STATUSES[number];

export interface UserPresence {
  online: boolean;
  loggedIn: boolean;
  client: SessionClient | null;
  model: string | null;
  h5Sessions: number;
  lastSeenAt: string;
}

export interface UserPresenceSummary {
  online: number;
  ios: number;
  android: number;
  h5: number;
  appUnknown: number;
  asOf: string;
}

export type UserOnlineSessionCount =
  | { onlineSessionCountStatus?: undefined; onlineSessionCount?: undefined }
  | { onlineSessionCountStatus: "READY"; onlineSessionCount: number }
  | { onlineSessionCountStatus: "FAILED"; onlineSessionCount: null };

export type UserSessionPresence = {
  client?: SessionClient | null;
  model?: string | null;
  online?: boolean;
};

export interface UserDownloadDays {
  firstDate: string;
  lastDate: string;
  days: number;
}

export interface UserAcquisition {
  registration: { client: RegistrationClient; at: string };
  h5DownloadClicks: {
    since: string | null;
    notCounted: "SANDBOX" | null;
    ios: UserDownloadDays | null;
    android: UserDownloadDays | null;
    official: UserDownloadDays | null;
  };
  firstAppLogin: { client: typeof APP_CLIENTS[number]; model: string | null; at: string; newInstall: boolean | null } | null;
  earlierUnconfirmedSessions: boolean;
}

export type UserAcquisitionRead =
  | { acquisitionStatus?: undefined; acquisition?: undefined }
  | { acquisitionStatus: "READY"; acquisition: UserAcquisition }
  | { acquisitionStatus: "FAILED"; acquisition: null };

export interface UserLoginDevice {
  deviceKey: string;
  client: SessionClient | null;
  model: string | null;
  deviceName: string | null;
  mergedByName: boolean;
  firstLoginAt: string;
  lastActiveAt: string;
  loginCount: number;
  loginCountIncludesLegacy: boolean;
  lastIpMasked: string | null;
  status: UserLoginDeviceStatus;
}

export type UserPresenceLine =
  | { state: "BOT" | "EMPTY"; label: "Bot" | "—" }
  | {
    state: "ONLINE" | "LOGGED_IN" | "SIGNED_OUT";
    label: "在线" | "已登录" | "未登录";
    clientLabel: string;
    model: string | null;
    h5Sessions: number;
    lastSeen: { text: string; full: string } | null;
  };

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
  return options.some(option => option === value);
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function date(value: unknown): value is string {
  return typeof value === "string" && isIsoDate(value);
}

function timestamp(value: unknown): value is string {
  return typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})?$/.test(value)
    && isIsoDate(value.slice(0, 10)) && Number.isFinite(parseBusinessTime(value));
}

function nullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function sessionClient(value: unknown): value is SessionClient | null {
  return value === null || oneOf(value, SESSION_CLIENTS);
}

export function parseUserPresenceFilter(value: unknown): UserPresenceFilter | undefined {
  return oneOf(value, PRESENCE_FILTERS) ? value : undefined;
}

export function parseUserPresence(value: unknown): UserPresence | null {
  if (!record(value)) return null;
  const { online, loggedIn, client, model, h5Sessions, lastSeenAt } = value;
  if (typeof online !== "boolean" || typeof loggedIn !== "boolean" || (online && !loggedIn)
    || !sessionClient(client) || !nullableText(model) || !count(h5Sessions) || !timestamp(lastSeenAt)
    || (client === "H5" && loggedIn ? h5Sessions === 0 : h5Sessions !== 0)) return null;
  return { online, loggedIn, client, model, h5Sessions, lastSeenAt };
}

export function parseUserPresenceSummary(value: unknown): UserPresenceSummary {
  if (!record(value)) throw new Error("C1_PRESENCE_RESPONSE_INVALID");
  const { online, ios, android, h5, appUnknown, asOf } = value;
  if (!count(online) || !count(ios) || !count(android) || !count(h5) || !count(appUnknown)
    || online !== ios + android + h5 + appUnknown
    || !timestamp(asOf) || !/(?:Z|[+-]\d{2}:\d{2})$/.test(asOf)) throw new Error("C1_PRESENCE_RESPONSE_INVALID");
  return { online, ios, android, h5, appUnknown, asOf };
}

export function parseUserOnlineSessionCount(summary: Record<string, unknown>): UserOnlineSessionCount {
  const { onlineSessionCountStatus, onlineSessionCount } = summary;
  if (onlineSessionCountStatus === undefined && onlineSessionCount === undefined) return {};
  if (onlineSessionCountStatus === "READY" && count(onlineSessionCount)) return { onlineSessionCountStatus, onlineSessionCount };
  return { onlineSessionCountStatus: "FAILED", onlineSessionCount: null };
}

export function parseUser360Session(value: unknown): Record<string, unknown> & UserSessionPresence {
  if (!record(value)) throw new Error("C1_PRESENCE_RESPONSE_INVALID");
  const { client, model, online, ...session } = value;
  if (client === undefined && model === undefined && online === undefined) return session;
  if (!sessionClient(client) || !nullableText(model) || typeof online !== "boolean") throw new Error("C1_PRESENCE_RESPONSE_INVALID");
  return { ...session, client, model, online };
}

function isDownloadDays(value: unknown): value is UserDownloadDays | null {
  return value === null || (record(value) && date(value.firstDate) && date(value.lastDate)
    && value.firstDate <= value.lastDate && count(value.days) && value.days > 0);
}

function isAcquisition(value: unknown): value is UserAcquisition {
  if (!record(value)) return false;
  const { registration, h5DownloadClicks, firstAppLogin, earlierUnconfirmedSessions } = value;
  return record(registration) && oneOf(registration.client, REGISTRATION_CLIENTS) && timestamp(registration.at)
    && record(h5DownloadClicks) && (h5DownloadClicks.since === null || date(h5DownloadClicks.since))
    && (h5DownloadClicks.notCounted === null || h5DownloadClicks.notCounted === "SANDBOX")
    && isDownloadDays(h5DownloadClicks.ios) && isDownloadDays(h5DownloadClicks.android) && isDownloadDays(h5DownloadClicks.official)
    && (firstAppLogin === null || (record(firstAppLogin) && oneOf(firstAppLogin.client, APP_CLIENTS)
      && nullableText(firstAppLogin.model) && timestamp(firstAppLogin.at)
      && (firstAppLogin.newInstall === null || typeof firstAppLogin.newInstall === "boolean")))
    && typeof earlierUnconfirmedSessions === "boolean";
}

export function parseUserAcquisition(detail: Record<string, unknown>): UserAcquisitionRead {
  const { acquisitionStatus, acquisition } = detail;
  if (acquisitionStatus === undefined && acquisition === undefined) return {};
  if (acquisitionStatus === "READY" && isAcquisition(acquisition)) return { acquisitionStatus, acquisition };
  return { acquisitionStatus: "FAILED", acquisition: null };
}

export function parseUserLoginDevice(value: unknown): UserLoginDevice {
  if (!record(value)) throw new Error("C1_PRESENCE_RESPONSE_INVALID");
  const { deviceKey, client, model, deviceName, mergedByName, firstLoginAt, lastActiveAt,
    loginCount, loginCountIncludesLegacy, lastIpMasked, status } = value;
  if (typeof deviceKey !== "string" || !deviceKey.trim() || !sessionClient(client) || !nullableText(model)
    || !nullableText(deviceName) || typeof mergedByName !== "boolean" || !timestamp(firstLoginAt) || !timestamp(lastActiveAt)
    || !count(loginCount) || typeof loginCountIncludesLegacy !== "boolean" || !nullableText(lastIpMasked)
    || !oneOf(status, LOGIN_DEVICE_STATUSES)) throw new Error("C1_PRESENCE_RESPONSE_INVALID");
  return { deviceKey, client, model, deviceName, mergedByName, firstLoginAt, lastActiveAt,
    loginCount, loginCountIncludesLegacy, lastIpMasked, status };
}

export function parseUserExportRowCount(header: string | null): number | null {
  if (header === null || !/^\d+$/.test(header)) return null;
  const value = Number(header);
  return count(value) ? value : null;
}

const CLIENT_LABELS: Record<RegistrationClient, string> = {
  IOS: "iOS", ANDROID: "Android", H5: "H5", APP_UNKNOWN: "App（系统未知）", UNKNOWN: "来源未知",
};

export function userClientLabel(client: RegistrationClient | null | undefined): string {
  return client == null ? "—" : CLIENT_LABELS[client];
}

function lastSeenLabel(lastSeenAt: string, now: number) {
  const timestamp = parseBusinessTime(lastSeenAt);
  const full = businessStamp(timestamp);
  const elapsed = Math.max(0, now - timestamp);
  if (elapsed > 30 * 86_400_000) return { text: full.slice(0, 10), full };
  if (elapsed >= 86_400_000) return { text: `${Math.floor(elapsed / 86_400_000)} 天前`, full };
  if (elapsed >= 3_600_000) return { text: `${Math.floor(elapsed / 3_600_000)} 小时前`, full };
  if (elapsed >= 60_000) return { text: `${Math.floor(elapsed / 60_000)} 分钟前`, full };
  return { text: "刚刚", full };
}

export function userPresenceLine(row: { robot?: boolean; presence?: UserPresence | null }, now: number): UserPresenceLine {
  if (row.robot) return { state: "BOT", label: "Bot" };
  const { presence } = row;
  if (!presence) return { state: "EMPTY", label: "—" };
  const { client, model, h5Sessions, lastSeenAt } = presence;
  const device = { clientLabel: userClientLabel(client), model: client === "H5" ? null : model, h5Sessions };
  if (presence.online) return { state: "ONLINE", label: "在线", ...device, lastSeen: null };
  const lastSeen = lastSeenLabel(lastSeenAt, now);
  if (presence.loggedIn) return { state: "LOGGED_IN", label: "已登录", ...device, lastSeen };
  return { state: "SIGNED_OUT", label: "未登录", ...device, lastSeen };
}
