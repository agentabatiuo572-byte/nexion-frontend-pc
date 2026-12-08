/**
 * 占位：wire-c1 接真实接口后删除
 *
 * 类型照 docs/PRD/L7-B0-C1-客户端与下载统计-20261208.md「接口」表 C1 三行与 BE-B263-B264.md 第 9 条：
 * - 行 presence: { online, loggedIn, client, model, h5Sessions, lastSeenAt } | null（机器人行不带）
 * - 汇总 GET /api/admin/users/presence-summary: { online, ios, android, h5, appUnknown, asOf }
 * - 筛选参数 presence: ONLINE | ONLINE_IOS | ONLINE_ANDROID | ONLINE_H5 | OFFLINE
 */

export type PresenceClient = "IOS" | "ANDROID" | "H5" | "APP_UNKNOWN";

export type PresenceFilter = "ONLINE" | "ONLINE_IOS" | "ONLINE_ANDROID" | "ONLINE_H5" | "OFFLINE";

export interface UserPresence {
  online: boolean;
  loggedIn: boolean;
  client: PresenceClient | null;
  model: string | null;
  h5Sessions: number;
  lastSeenAt: string | null;
}

export interface PresenceSummary {
  online: number;
  ios: number;
  android: number;
  h5: number;
  appUnknown: number;
  asOf: string;
}

/** 顶部「当前在线」区块的界面状态；wire-c1 接真实接口时按请求结果传入 C1PresenceBar。 */
export type PresenceSummaryState =
  | { status: "unsupported" }
  | { status: "loading"; summary?: PresenceSummary }
  | { status: "ready"; summary: PresenceSummary }
  | { status: "failed" };

/** 占位：顶部「当前在线」默认主态（与 PRD 示例同形）。 */
export const PLACEHOLDER_PRESENCE_SUMMARY_STATE: PresenceSummaryState = {
  status: "ready",
  summary: {
    online: 128,
    ios: 40,
    android: 60,
    h5: 26,
    appUnknown: 2,
    asOf: "2026-12-09T14:05:00+08:00",
  },
};

function isoMinutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function isoHoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

/**
 * 占位：按行序号返回覆盖 PRD 全部展示分支的示例 presence（仅真人行使用；机器人行在调用方直接走 Bot 标签）。
 * wire-c1 接真实接口后改读 row.presence。
 */
export function placeholderRowPresence(index: number): UserPresence | null {
  switch (index % 12) {
    case 0:
      return { online: true, loggedIn: true, client: "IOS", model: "iPhone 16 Pro", h5Sessions: 0, lastSeenAt: isoMinutesAgo(0) };
    case 1:
      return { online: true, loggedIn: true, client: "ANDROID", model: "Samsung SM-A5760", h5Sessions: 0, lastSeenAt: isoMinutesAgo(1) };
    case 2:
      return { online: true, loggedIn: true, client: "H5", model: null, h5Sessions: 2, lastSeenAt: isoMinutesAgo(0) };
    case 3:
      return { online: true, loggedIn: true, client: "APP_UNKNOWN", model: null, h5Sessions: 0, lastSeenAt: isoMinutesAgo(1) };
    case 4:
      return { online: true, loggedIn: true, client: "APP_UNKNOWN", model: "Xiaomi 14", h5Sessions: 0, lastSeenAt: isoMinutesAgo(1) };
    case 5:
      return { online: false, loggedIn: true, client: "ANDROID", model: "Samsung SM-A5760", h5Sessions: 0, lastSeenAt: isoHoursAgo(3) };
    case 6:
      return { online: false, loggedIn: true, client: "H5", model: null, h5Sessions: 2, lastSeenAt: isoMinutesAgo(18) };
    case 7:
      return { online: false, loggedIn: false, client: "ANDROID", model: "Samsung SM-A5760", h5Sessions: 0, lastSeenAt: isoDaysAgo(3) };
    case 8:
      return { online: false, loggedIn: false, client: "IOS", model: "iPhone 15 Pro", h5Sessions: 0, lastSeenAt: isoDaysAgo(45) };
    case 9:
      return null;
    case 10:
      return { online: false, loggedIn: false, client: null, model: null, h5Sessions: 0, lastSeenAt: isoDaysAgo(12) };
    default:
      return { online: true, loggedIn: true, client: "H5", model: null, h5Sessions: 1, lastSeenAt: isoMinutesAgo(0) };
  }
}
