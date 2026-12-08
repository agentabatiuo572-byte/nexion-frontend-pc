/**
 * 占位：wire-l7 接真实接口后删除
 *
 * 数值与 proto/l7.html（用户 2026-12-08 首看通过原型）一致，结构严格对齐 BE-B263 §5。
 */
import {
  daysBetween,
  isIsoDate,
  shiftIsoDate,
  type L7Bucket,
  type L7ClientDownloadsData,
  type L7Granularity,
  type L7Row,
} from "./l7-types";

export const L7_PLACEHOLDER_TODAY = "2026-12-08";
export const L7_PLACEHOLDER_DEFAULT_FROM = "2026-11-09";
export const L7_PLACEHOLDER_DEFAULT_TO = "2026-12-08";
export const L7_PLACEHOLDER_TIMEZONE = "Asia/Shanghai";

type RawDay = {
  date: string;
  h5: [number, number, number] | null;
  web: [number, number, number] | null;
  fo: [number, number] | null;
  reg: [number, number, number, number, number, number];
};

// 按时间正序（2026-11-09 至 2026-12-08），与 proto/l7.html 逐日逐列一致
const RAW_DAYS: readonly RawDay[] = [
  { date: "2026-11-09", h5: null, web: null, fo: null, reg: [0, 0, 59, 64, 0, 123] },
  { date: "2026-11-10", h5: null, web: null, fo: null, reg: [0, 0, 70, 73, 0, 143] },
  { date: "2026-11-11", h5: null, web: null, fo: null, reg: [0, 0, 49, 64, 0, 113] },
  { date: "2026-11-12", h5: null, web: null, fo: null, reg: [0, 0, 70, 70, 0, 140] },
  { date: "2026-11-13", h5: null, web: null, fo: null, reg: [0, 0, 67, 86, 0, 153] },
  { date: "2026-11-14", h5: null, web: null, fo: null, reg: [0, 0, 74, 79, 0, 153] },
  { date: "2026-11-15", h5: null, web: null, fo: null, reg: [0, 0, 60, 76, 0, 136] },
  { date: "2026-11-16", h5: null, web: null, fo: null, reg: [0, 0, 46, 49, 0, 95] },
  { date: "2026-11-17", h5: null, web: null, fo: null, reg: [0, 0, 38, 49, 0, 87] },
  { date: "2026-11-18", h5: null, web: null, fo: null, reg: [0, 0, 76, 82, 0, 158] },
  { date: "2026-11-19", h5: null, web: null, fo: null, reg: [0, 0, 54, 70, 0, 124] },
  { date: "2026-11-20", h5: [24, 77, 24], web: null, fo: null, reg: [29, 60, 40, 4, 0, 133] },
  { date: "2026-11-21", h5: [23, 59, 19], web: null, fo: null, reg: [20, 38, 33, 0, 0, 91] },
  { date: "2026-11-22", h5: [31, 70, 12], web: null, fo: null, reg: [23, 48, 37, 0, 0, 108] },
  { date: "2026-11-23", h5: [45, 57, 27], web: null, fo: null, reg: [19, 35, 27, 3, 0, 84] },
  { date: "2026-11-24", h5: [35, 59, 21], web: null, fo: null, reg: [23, 47, 38, 3, 0, 111] },
  { date: "2026-11-25", h5: [29, 107, 26], web: [39, 119, 31], fo: [24, 67], reg: [31, 62, 50, 0, 0, 143] },
  { date: "2026-11-26", h5: [23, 52, 17], web: [67, 139, 32], fo: [15, 73], reg: [31, 62, 50, 3, 0, 146] },
  { date: "2026-11-27", h5: [35, 93, 13], web: [59, 129, 25], fo: [23, 57], reg: [28, 52, 48, 1, 0, 129] },
  { date: "2026-11-28", h5: [44, 56, 30], web: [70, 106, 31], fo: [21, 85], reg: [29, 66, 57, 4, 0, 156] },
  { date: "2026-11-29", h5: [45, 95, 14], web: [54, 110, 25], fo: [22, 90], reg: [21, 47, 39, 2, 0, 109] },
  { date: "2026-11-30", h5: [36, 84, 11], web: [42, 70, 48], fo: [35, 84], reg: [26, 57, 57, 1, 0, 141] },
  { date: "2026-12-01", h5: [41, 109, 30], web: [69, 73, 26], fo: [24, 51], reg: [17, 39, 38, 0, 0, 94] },
  { date: "2026-12-02", h5: [40, 79, 21], web: [54, 95, 24], fo: [17, 71], reg: [18, 39, 35, 3, 0, 95] },
  { date: "2026-12-03", h5: [29, 51, 21], web: [69, 128, 25], fo: [25, 40], reg: [19, 42, 29, 3, 0, 93] },
  { date: "2026-12-04", h5: [32, 82, 14], web: [34, 130, 25], fo: [25, 69], reg: [25, 52, 45, 3, 0, 125] },
  { date: "2026-12-05", h5: [45, 110, 30], web: [45, 118, 50], fo: [29, 59], reg: [27, 64, 54, 2, 0, 147] },
  { date: "2026-12-06", h5: [45, 65, 21], web: [45, 132, 37], fo: [18, 90], reg: [31, 65, 52, 1, 0, 149] },
  { date: "2026-12-07", h5: [38, 90, 25], web: [41, 100, 46], fo: [22, 67], reg: [20, 40, 32, 2, 0, 94] },
  { date: "2026-12-08", h5: [38, 48, 9], web: [60, 116, 37], fo: [22, 49], reg: [21, 44, 39, 0, 0, 104] },
];

function rawToRow(d: RawDay): L7Row {
  return {
    from: d.date,
    to: d.date,
    h5Clicks: d.h5 ? { ios: d.h5[0], android: d.h5[1], official: d.h5[2] } : null,
    websiteClicks: d.web ? { ios: d.web[0], android: d.web[1], webApp: d.web[2] } : null,
    firstOpens: d.fo ? { ios: d.fo[0], android: d.fo[1] } : null,
    registrations: {
      ios: d.reg[0],
      android: d.reg[1],
      h5: d.reg[2],
      appUnknown: d.reg[3],
      unknown: d.reg[4],
      total: d.reg[5],
    },
  };
}

function sumBuckets(rows: readonly L7Bucket[]): L7Bucket {
  let h5: L7Bucket["h5Clicks"] = null;
  let web: L7Bucket["websiteClicks"] = null;
  let fo: L7Bucket["firstOpens"] = null;
  const reg = { ios: 0, android: 0, h5: 0, appUnknown: 0, unknown: 0, total: 0 };

  for (const row of rows) {
    if (row.h5Clicks) {
      h5 ??= { ios: 0, android: 0, official: 0 };
      h5.ios += row.h5Clicks.ios;
      h5.android += row.h5Clicks.android;
      h5.official += row.h5Clicks.official;
    }
    if (row.websiteClicks) {
      web ??= { ios: 0, android: 0, webApp: 0 };
      web.ios += row.websiteClicks.ios;
      web.android += row.websiteClicks.android;
      web.webApp += row.websiteClicks.webApp;
    }
    if (row.firstOpens) {
      fo ??= { ios: 0, android: 0 };
      fo.ios += row.firstOpens.ios;
      fo.android += row.firstOpens.android;
    }
    reg.ios += row.registrations.ios;
    reg.android += row.registrations.android;
    reg.h5 += row.registrations.h5;
    reg.appUnknown += row.registrations.appUnknown;
    reg.unknown += row.registrations.unknown;
    reg.total += row.registrations.total;
  }

  return { h5Clicks: h5, websiteClicks: web, firstOpens: fo, registrations: reg };
}

function mondayOf(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const offset = dow === 0 ? -6 : 1 - dow;
  return shiftIsoDate(date, offset);
}

function groupRows(dayRows: readonly L7Row[], granularity: L7Granularity): L7Row[] {
  if (granularity === "day") return [...dayRows];
  const groups = new Map<string, L7Row[]>();
  for (const row of dayRows) {
    const key = granularity === "week" ? mondayOf(row.from) : row.from.slice(0, 7);
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.values()].map((items) => ({
    from: items[0].from,
    to: items[items.length - 1].to,
    ...sumBuckets(items),
  }));
}

const RAW_BY_DATE = new Map(RAW_DAYS.map((item) => [item.date, item]));

export const L7_PLACEHOLDER_SINCE = {
  h5Clicks: "2026-11-20",
  websiteClicks: "2026-11-25",
  firstOpens: "2026-11-25",
} as const;

/**
 * 按粒度和日期区间生成占位响应（仅 UI 预览，wire-l7 接入真实 GET 接口后删除）。
 * 落在 2026-11-09 至 2026-12-08 的日期取原型真数；更早日期按开始统计前（前三组 null、注册为 0）占位。
 */
export function buildL7PlaceholderData(
  granularity: L7Granularity = "day",
  from: string = L7_PLACEHOLDER_DEFAULT_FROM,
  to: string = L7_PLACEHOLDER_DEFAULT_TO,
): L7ClientDownloadsData {
  const safeFrom = isIsoDate(from) ? from : L7_PLACEHOLDER_DEFAULT_FROM;
  const safeTo = isIsoDate(to) && to >= safeFrom ? to : safeFrom;
  const totalDays = Math.min(366, daysBetween(safeFrom, safeTo) + 1);
  const dailyRows: L7Row[] = [];

  for (let i = 0; i < totalDays; i++) {
    const date = shiftIsoDate(safeFrom, i);
    const preset = RAW_BY_DATE.get(date);
    if (preset) {
      dailyRows.push(rawToRow(preset));
    } else {
      dailyRows.push({
        from: date,
        to: date,
        h5Clicks: date >= L7_PLACEHOLDER_SINCE.h5Clicks ? { ios: 0, android: 0, official: 0 } : null,
        websiteClicks: date >= L7_PLACEHOLDER_SINCE.websiteClicks ? { ios: 0, android: 0, webApp: 0 } : null,
        firstOpens: date >= L7_PLACEHOLDER_SINCE.firstOpens ? { ios: 0, android: 0 } : null,
        registrations: { ios: 0, android: 0, h5: 0, appUnknown: 0, unknown: 0, total: 0 },
      });
    }
  }

  const rows = groupRows(dailyRows, granularity);
  return {
    granularity,
    from: safeFrom,
    to: shiftIsoDate(safeFrom, totalDays - 1),
    timezone: L7_PLACEHOLDER_TIMEZONE,
    asOf: "2026-12-08T21:40:00+08:00",
    since: { ...L7_PLACEHOLDER_SINCE },
    website: {
      status: "OK",
      coveredUntil: "2026-12-08T21:30:00+08:00",
    },
    totals: sumBuckets(rows),
    rows,
  };
}
