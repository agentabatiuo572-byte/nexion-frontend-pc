/**
 * 经营日报（B6）页面的数据形状和显示写法。
 * 数字字段和 PRD 7.1 的回包同名（金额是十进制字符串、原精度）；时刻类字段由接入层按业务时区换成显示文字再传进来，
 * 这里不做时区换算、不发请求、不判权限（Codex 接入时在 page.tsx 里组装 DailyReportViewProps）。
 */
import { formatDisplayAmount } from "@/app/components/rd/patterns";

export type Metrics = {
  walletTopupUsdt: string; walletTopupCount: number;
  directPurchaseUsdt: string; directPurchaseCount: number;
  depositUsdt: string; depositCount: number;
  withdrawalUsdt: string; withdrawalCount: number;
  netDepositUsdt: string;
  avgDepositUsdt: string | null; avgWithdrawalUsdt: string | null;
  purchaseCount: number; purchaseDirectCount: number; purchaseBalanceCount: number; purchaseFullDeductCount: number;
  purchaseUsdt: string; purchaseDirectUsdt: string; purchaseBalanceUsdt: string;
  firstDepositCount: number;
};

export type Operator = { name: string; account: string };
export type Coverage = "full" | "partial" | "none";
export type ReportDay = { date: string; coverage: Coverage; metrics: Metrics | null };

/** 活动备注。updatedAtText 是按业务时区写好的时刻：full「2026-12-04 21:06」，short「12-04 21:06」（不是今年时带年份）。 */
export type Remark = {
  id: number; version: number;
  startDate: string; endDate: string;
  name: string; description: string | null;
  updatedBy: Operator; updatedAtText: { full: string; short: string };
  totalDays: number;
  /** 只有日报回包里的备注有：区间内的天数和小计。 */
  daysInRange?: number;
  subtotal?: Metrics;
};

/** 日报回包（PRD 7.1），asOf 换成显示用的钟点；asOfDay 是截至时刻落在今天还是昨天（零点刚过）。 */
export type Report = {
  from: string; to: string;
  statisticsStart: string; today: string;
  asOfClock: string; asOfDay: "today" | "yesterday";
  days: readonly ReportDay[];
  total: Metrics;
  remarks: readonly Remark[];
};

const DAY = 86_400_000;
const stamp = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const daysBetween = (from: string, to: string) => Math.round((stamp(to) - stamp(from)) / DAY);
const weekdayFormat = new Intl.DateTimeFormat("zh-CN", { weekday: "short", timeZone: "UTC" });
export const weekday = (day: string) => weekdayFormat.format(stamp(day));
/** 今年的日子写 MM-DD，不是今年写完整日期（TX-26）；「今年」取业务时区的今天。 */
export const shortDate = (day: string, today: string) => (day.slice(0, 4) === today.slice(0, 4) ? day.slice(5) : day);

export type AmountText = { int: string; dec: string; full: string; zero: boolean; sign: "pos" | "neg" | null };

/** 金额：千分位两位小数，悬停和读屏给原值；0 写 0.00 并弱化；非零舍入成 0 写「小于 0.01」「大于 -0.01」（TX-20）。 */
export function amountText(raw: string, signed = false): AmountText {
  const f = formatDisplayAmount(raw, "USDT", signed);
  const neg = raw.trim().startsWith("-");
  if (f.kind === "zero") return { int: "0", dec: ".00", full: f.fullTitle, zero: true, sign: null };
  return { int: f.intPart, dec: f.decPart, full: f.fullTitle, zero: false, sign: signed ? (neg ? "neg" : "pos") : null };
}

/** 单均：后端已截断到 2 位；笔数为 0 时是 null 写「—」；截断后为 0 而金额大于 0 写「小于 0.01」（PRD 4）。 */
export function averageText(raw: string | null, total: string): { text: string; dec: string; title?: string; zero: boolean } {
  if (raw === null) return { text: "—", dec: "", title: "笔数为 0，没有单均", zero: true };
  const [int = "0", dec = ""] = raw.split(".");
  const cents = (dec + "00").slice(0, 2);
  if (/^0+$/.test(int) && cents === "00") {
    return amountText(total).zero ? { text: "0", dec: ".00", zero: true } : { text: "小于 0.01", dec: "", zero: false };
  }
  return { text: BigInt(int).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ","), dec: `.${cents}`, zero: false };
}

export const countText = (value: number) => value.toLocaleString("en-US");

/** 一组日行里净入金的同一把尺：零线位置和正负两边的最大值。 */
export function netScale(days: readonly ReportDay[]) {
  let max = 0;
  let min = 0;
  for (const day of days) {
    if (!day.metrics) continue;
    const value = Number(day.metrics.netDepositUsdt);
    if (value > max) max = value;
    if (value < min) min = value;
  }
  const span = max - min;
  return span > 0 ? { zero: (-min / span) * 100, span } : null;
}
