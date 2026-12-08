// 占位：wire-360 接真实接口后删除

export type SessionClient = "IOS" | "ANDROID" | "H5" | "APP_UNKNOWN";
export type RegistrationClient = SessionClient | "UNKNOWN";
export type OnlineSessionCountStatus = "READY" | "FAILED";
export type AcquisitionStatus = "READY" | "FAILED";
export type LoginDeviceStatus = "ONLINE" | "LOGGED_IN" | "SIGNED_OUT";

export interface H5DownloadClickTarget {
  firstDate: string;
  lastDate: string;
  days: number;
}

export interface UserH5DownloadClicks {
  since: string | null;
  notCounted: "SANDBOX" | null;
  ios: H5DownloadClickTarget | null;
  android: H5DownloadClickTarget | null;
  official: H5DownloadClickTarget | null;
}

export interface UserFirstAppLogin {
  client: SessionClient;
  model: string | null;
  at: string | null;
  newInstall: boolean | null;
}

export interface UserAcquisition {
  registration: {
    client: RegistrationClient;
    at: string | null;
  } | null;
  h5DownloadClicks: UserH5DownloadClicks | null;
  firstAppLogin: UserFirstAppLogin | null;
  earlierUnconfirmedSessions: boolean;
}

export interface UserLoginDeviceRecord {
  deviceKey: string;
  client: SessionClient | null;
  model: string | null;
  deviceName: string | null;
  mergedByName: boolean;
  firstLoginAt: string | null;
  lastActiveAt: string | null;
  loginCount: number;
  loginCountIncludesLegacy: boolean;
  lastIpMasked: string | null;
  status: LoginDeviceStatus;
}

export interface UserLoginDevicesPage {
  records: UserLoginDeviceRecord[];
  total: number;
  pageNum: number;
  pageSize: number;
}

export type LoginDevicesLoadState =
  | { status: "hidden" }
  | { status: "loading" }
  | { status: "error"; detail?: string }
  | { status: "ready"; page: UserLoginDevicesPage };

export interface SessionClientExtra {
  client?: SessionClient | null;
  model?: string | null;
  online?: boolean;
}

export interface LoginSecurityPlaceholderConfig {
  onlineSessionCountStatus?: OnlineSessionCountStatus;
  onlineSessionCount?: number | null;
  acquisitionStatus?: AcquisitionStatus;
  acquisition?: UserAcquisition | null;
  loginDevicesMode: "ready" | "empty" | "error" | "loading" | "hidden";
  loginDevicesError?: string;
  loginDevicesAll: readonly UserLoginDeviceRecord[];
  loginDevicesDefaultPage?: number;
  sessionExtras: readonly SessionClientExtra[];
}

const PLACEHOLDER_LOGIN_DEVICES: readonly UserLoginDeviceRecord[] = [
  {
    deviceKey: "inst-ios-16pro-01",
    client: "IOS",
    model: "iPhone 16 Pro",
    deviceName: "iPhone 16 Pro · iOS 18.2",
    mergedByName: false,
    firstLoginAt: "2026-11-18T14:25:00+08:00",
    lastActiveAt: "2026-12-09T05:58:12+08:00",
    loginCount: 14,
    loginCountIncludesLegacy: false,
    lastIpMasked: "113.161.42.*",
    status: "ONLINE",
  },
  {
    deviceKey: "inst-h5-chrome-mac-02",
    client: "H5",
    model: null,
    deviceName: "Chrome · macOS",
    mergedByName: false,
    firstLoginAt: "2026-12-02T09:10:00+08:00",
    lastActiveAt: "2026-12-09T05:57:40+08:00",
    loginCount: 5,
    loginCountIncludesLegacy: false,
    lastIpMasked: "2001:db8:85a3:0:*",
    status: "ONLINE",
  },
  {
    deviceKey: "inst-android-a5760-03",
    client: "ANDROID",
    model: "Samsung SM-A5760",
    deviceName: "Samsung SM-A5760 · Android 15",
    mergedByName: false,
    firstLoginAt: "2026-07-12T11:30:00+08:00",
    lastActiveAt: "2026-12-08T21:14:05+08:00",
    loginCount: 28,
    loginCountIncludesLegacy: true,
    lastIpMasked: "14.232.118.*",
    status: "LOGGED_IN",
  },
  {
    deviceKey: "legacy-name-safari-ios-04",
    client: "H5",
    model: null,
    deviceName: "Safari · iOS",
    mergedByName: true,
    firstLoginAt: "2026-06-05T18:04:00+08:00",
    lastActiveAt: "2026-11-29T16:40:00+08:00",
    loginCount: 9,
    loginCountIncludesLegacy: true,
    lastIpMasked: "171.244.89.*",
    status: "SIGNED_OUT",
  },
  {
    deviceKey: "inst-app-unknown-05",
    client: "APP_UNKNOWN",
    model: null,
    deviceName: "UVEL Phone App",
    mergedByName: false,
    firstLoginAt: "2026-10-10T08:12:00+08:00",
    lastActiveAt: "2026-11-20T12:05:00+08:00",
    loginCount: 3,
    loginCountIncludesLegacy: false,
    lastIpMasked: null,
    status: "SIGNED_OUT",
  },
  {
    deviceKey: "inst-ios-15-06",
    client: "IOS",
    model: "iPhone 15",
    deviceName: "iPhone 15 · iOS 17.6",
    mergedByName: false,
    firstLoginAt: "2026-09-14T20:41:00+08:00",
    lastActiveAt: "2026-11-12T10:22:00+08:00",
    loginCount: 6,
    loginCountIncludesLegacy: false,
    lastIpMasked: "42.115.63.*",
    status: "SIGNED_OUT",
  },
  {
    deviceKey: "inst-h5-edge-win-07",
    client: "H5",
    model: null,
    deviceName: "Edge · Windows",
    mergedByName: false,
    firstLoginAt: "2026-09-01T15:00:00+08:00",
    lastActiveAt: "2026-10-28T09:18:00+08:00",
    loginCount: 4,
    loginCountIncludesLegacy: false,
    lastIpMasked: "27.72.104.*",
    status: "SIGNED_OUT",
  },
  {
    deviceKey: "inst-android-pixel-08",
    client: "ANDROID",
    model: "Google Pixel 9",
    deviceName: "Google Pixel 9 · Android 15",
    mergedByName: false,
    firstLoginAt: "2026-08-19T13:20:00+08:00",
    lastActiveAt: "2026-10-15T19:45:00+08:00",
    loginCount: 7,
    loginCountIncludesLegacy: false,
    lastIpMasked: "118.70.12.*",
    status: "SIGNED_OUT",
  },
  {
    deviceKey: "legacy-name-chrome-win-09",
    client: null,
    model: null,
    deviceName: "Chrome · Windows",
    mergedByName: true,
    firstLoginAt: "2026-05-03T10:15:00+08:00",
    lastActiveAt: "2026-09-30T14:11:00+08:00",
    loginCount: 11,
    loginCountIncludesLegacy: true,
    lastIpMasked: "103.199.18.*",
    status: "SIGNED_OUT",
  },
  {
    deviceKey: "inst-android-xiaomi-10",
    client: "ANDROID",
    model: "Xiaomi 2407FRK8EC",
    deviceName: "Xiaomi 2407FRK8EC · Android 14",
    mergedByName: false,
    firstLoginAt: "2026-08-01T07:50:00+08:00",
    lastActiveAt: "2026-09-10T22:08:00+08:00",
    loginCount: 2,
    loginCountIncludesLegacy: false,
    lastIpMasked: "58.187.91.*",
    status: "SIGNED_OUT",
  },
  {
    deviceKey: "inst-h5-firefox-mac-11",
    client: "H5",
    model: null,
    deviceName: "Firefox · macOS",
    mergedByName: false,
    firstLoginAt: "2026-04-21T16:30:00+08:00",
    lastActiveAt: "2026-08-25T11:42:00+08:00",
    loginCount: 3,
    loginCountIncludesLegacy: false,
    lastIpMasked: "116.96.45.*",
    status: "SIGNED_OUT",
  },
  {
    deviceKey: "inst-ios-14pro-12",
    client: "IOS",
    model: "iPhone 14 Pro",
    deviceName: "iPhone 14 Pro · iOS 17.4",
    mergedByName: false,
    firstLoginAt: "2026-03-11T09:05:00+08:00",
    lastActiveAt: "2026-07-02T17:33:00+08:00",
    loginCount: 8,
    loginCountIncludesLegacy: true,
    lastIpMasked: "123.24.71.*",
    status: "SIGNED_OUT",
  },
];

export const LOGIN_SECURITY_PLACEHOLDER: LoginSecurityPlaceholderConfig = {
  onlineSessionCountStatus: "READY",
  onlineSessionCount: 2,
  acquisitionStatus: "READY",
  acquisition: {
    registration: {
      client: "H5",
      at: "2026-11-18T14:22:10+08:00",
    },
    h5DownloadClicks: {
      since: "2026-12-08",
      notCounted: null,
      ios: { firstDate: "2026-12-08", lastDate: "2026-12-09", days: 2 },
      android: { firstDate: "2026-12-08", lastDate: "2026-12-08", days: 1 },
      official: null,
    },
    firstAppLogin: {
      client: "IOS",
      model: "iPhone 16 Pro",
      at: "2026-12-08T09:15:30+08:00",
      newInstall: true,
    },
    earlierUnconfirmedSessions: false,
  },
  loginDevicesMode: "ready",
  loginDevicesAll: PLACEHOLDER_LOGIN_DEVICES,
  loginDevicesDefaultPage: 1,
  sessionExtras: [
    { client: "IOS", model: "iPhone 16 Pro", online: true },
    { client: "H5", model: null, online: true },
    { client: "ANDROID", model: "Samsung SM-A5760", online: false },
    { client: "APP_UNKNOWN", model: null, online: false },
    { client: null, model: null, online: false },
  ],
};

/** 占位切片：模拟后端分页；wire-360 接真实 GET /login-devices 后删除。 */
export function buildPlaceholderLoginDevicesState(
  config: LoginSecurityPlaceholderConfig,
  pageNum: number,
  pageSize: number,
): LoginDevicesLoadState {
  if (config.loginDevicesMode === "hidden") return { status: "hidden" };
  if (config.loginDevicesMode === "loading") return { status: "loading" };
  if (config.loginDevicesMode === "error") {
    return { status: "error", detail: config.loginDevicesError ?? "服务暂时不可用，请稍后重试。" };
  }
  if (config.loginDevicesMode === "empty") {
    return { status: "ready", page: { records: [], total: 0, pageNum: 1, pageSize } };
  }
  const total = config.loginDevicesAll.length;
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  const safePage = Math.min(totalPages, Math.max(1, pageNum));
  const start = (safePage - 1) * pageSize;
  return {
    status: "ready",
    page: {
      records: config.loginDevicesAll.slice(start, start + pageSize),
      total,
      pageNum: safePage,
      pageSize,
    },
  };
}

/** 占位补字段：用占位样本覆盖会话行的 client / model / online，便于界面核验；wire-360 接真实字段后删除。 */
export function applyPlaceholderSessionExtras<T extends Record<string, unknown>>(
  rows: readonly T[],
  extras: readonly SessionClientExtra[],
): T[] {
  return rows.map((row, index) => {
    const sample = extras[index % Math.max(1, extras.length)];
    if (!sample) return row;
    const isActive = typeof row.status === "string" && row.status.trim().toUpperCase() === "ACTIVE";
    return {
      ...row,
      client: sample.client ?? null,
      model: sample.model ?? null,
      online: isActive ? Boolean(sample.online) : false,
    };
  });
}
