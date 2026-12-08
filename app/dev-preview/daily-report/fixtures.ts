/**
 * 经营日报开发预览的样本：数取自用户批准的原型 daily-report.html（本月 12-01 至 12-07，今天截至 13:05，双十二预热跨入区间）。
 * 只给 /dev-preview/daily-report 用；真实页的数一律来自接口。合计、小计、净入金和单均按 PRD 7.1 的恒等式在这里用整数精确算出。
 */
import type { Metrics, Remark, Report, ReportDay } from "@/app/_console/overview/daily-report/model";

type Raw = { date: string; wallet: [string, number]; direct: [string, number]; wd: [string, number]; pc: [number, number, number]; pu: [string, string]; fd: number };

const RAW: Raw[] = [
  { date: "2026-12-07", wallet: ["103412.399", 702], direct: ["40404.5", 132], wd: ["77661.27", 295], pc: [128, 61, 9], pu: ["39870.5", "18214.35"], fd: 155 },
  { date: "2026-12-06", wallet: ["222102.2078", 1314], direct: ["67570.5", 233], wd: ["188287.576177", 706], pc: [226, 104, 14], pu: ["66940.5", "31208.4"], fd: 287 },
  { date: "2026-12-05", wallet: ["156330.62", 1102], direct: ["58212", 197], wd: ["141341.0839", 611], pc: [190, 86, 31], pu: ["57630", "26402.75"], fd: 241 },
  { date: "2026-12-04", wallet: ["131205.874", 938], direct: ["32816.1", 112], wd: ["186000", 655], pc: [109, 71, 6], pu: ["32316.1", "21377.6"], fd: 168 },
  { date: "2026-12-03", wallet: ["268904.39", 1586], direct: ["81500", 276], wd: ["134602", 498], pc: [270, 131, 12], pu: ["80250", "39861.2"], fd: 312 },
  { date: "2026-12-02", wallet: ["118446.35", 861], direct: ["26980", 91], wd: ["181895", 640], pc: [88, 57, 4], pu: ["26580", "17104.45"], fd: 133 },
  { date: "2026-12-01", wallet: ["61791.9061", 512], direct: ["16500", 55], wd: ["0", 0], pc: [54, 40, 0], pu: ["15980", "11982"], fd: 96 },
];
/** 零点刚过：12-06 汇总停在 23:58（copy ⑬ K 的数），12-07 还没进入汇总。 */
const MIDNIGHT_1206: Raw = { date: "2026-12-06", wallet: ["221790.2078", 1312], direct: ["67570.5", 233], wd: ["188287.576177", 685], pc: [226, 103, 14], pu: ["66940.5", "31080.9"], fd: 305 };

const SCALE = 6;
const units = (v: string) => {
  const neg = v.startsWith("-");
  const [i, d = ""] = v.replace("-", "").split(".");
  const u = BigInt(i) * BigInt(10) ** BigInt(SCALE) + BigInt((d + "000000").slice(0, SCALE));
  return neg ? -u : u;
};
const text = (u: bigint) => {
  const neg = u < BigInt(0);
  const abs = neg ? -u : u;
  const base = BigInt(10) ** BigInt(SCALE);
  const dec = (abs % base).toString().padStart(SCALE, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${abs / base}${dec ? `.${dec}` : ""}`;
};
const average = (total: bigint, count: number) => {
  if (!count) return null;
  const cents = total * BigInt(100) / (BigInt(10) ** BigInt(SCALE) * BigInt(count));
  return `${cents / BigInt(100)}.${(cents % BigInt(100)).toString().padStart(2, "0")}`;
};

type Sum = { wallet: bigint; walletN: number; direct: bigint; directN: number; wd: bigint; wdN: number; pc: [number, number, number]; pd: bigint; pb: bigint; fd: number };
const ZERO: Sum = { wallet: BigInt(0), walletN: 0, direct: BigInt(0), directN: 0, wd: BigInt(0), wdN: 0, pc: [0, 0, 0], pd: BigInt(0), pb: BigInt(0), fd: 0 };
const toSum = (r: Raw): Sum => ({ wallet: units(r.wallet[0]), walletN: r.wallet[1], direct: units(r.direct[0]), directN: r.direct[1], wd: units(r.wd[0]), wdN: r.wd[1], pc: r.pc, pd: units(r.pu[0]), pb: units(r.pu[1]), fd: r.fd });
const add = (a: Sum, b: Sum): Sum => ({
  wallet: a.wallet + b.wallet, walletN: a.walletN + b.walletN, direct: a.direct + b.direct, directN: a.directN + b.directN,
  wd: a.wd + b.wd, wdN: a.wdN + b.wdN, pc: [a.pc[0] + b.pc[0], a.pc[1] + b.pc[1], a.pc[2] + b.pc[2]], pd: a.pd + b.pd, pb: a.pb + b.pb, fd: a.fd + b.fd,
});
function metrics(s: Sum): Metrics {
  const dep = s.wallet + s.direct;
  const depN = s.walletN + s.directN;
  return {
    walletTopupUsdt: text(s.wallet), walletTopupCount: s.walletN, directPurchaseUsdt: text(s.direct), directPurchaseCount: s.directN,
    depositUsdt: text(dep), depositCount: depN, withdrawalUsdt: text(s.wd), withdrawalCount: s.wdN, netDepositUsdt: text(dep - s.wd),
    avgDepositUsdt: average(dep, depN), avgWithdrawalUsdt: average(s.wd, s.wdN),
    purchaseCount: s.pc[0] + s.pc[1] + s.pc[2], purchaseDirectCount: s.pc[0], purchaseBalanceCount: s.pc[1], purchaseFullDeductCount: s.pc[2],
    purchaseUsdt: text(s.pd + s.pb), purchaseDirectUsdt: text(s.pd), purchaseBalanceUsdt: text(s.pb), firstDepositCount: s.fd,
  };
}
const total = (rows: readonly Raw[]) => metrics(rows.map(toSum).reduce(add, ZERO));

export const REMARK_DOUBLE12: Remark = {
  id: 12, version: 3, startDate: "2026-12-05", endDate: "2026-12-14", name: "双十二预热·首充加赠",
  description: "12-05 起新用户首充满 100 USDT 加赠体验设备一台；12-10 起老用户充值返 2%。",
  updatedBy: { name: "林晓", account: "linxiao" }, updatedAtText: { full: "2026-12-04 21:06", short: "12-04 21:06" }, totalDays: 10,
};
export const REMARKS_ALL: Remark[] = [
  { id: 15, version: 1, startDate: "2026-12-28", endDate: "2027-01-03", name: "元旦跨年充值节", description: "12-28 起充值满 500 USDT 送跨年抽奖券；01-01 当天首充加赠一台体验设备。",
    updatedBy: { name: "陈思", account: "chensi" }, updatedAtText: { full: "2026-12-06 18:20", short: "12-06 18:20" }, totalDays: 7 },
  REMARK_DOUBLE12,
  { id: 9, version: 2, startDate: "2026-11-24", endDate: "2026-11-30", name: "黑五充值返利周", description: "充值返利 3%，单笔最高返 300 USDT。",
    updatedBy: { name: "陈思", account: "chensi" }, updatedAtText: { full: "2026-11-23 16:40", short: "11-23 16:40" }, totalDays: 7 },
  { id: 7, version: 1, startDate: "2026-11-09", endDate: "2026-11-15", name: "双十一买一送一，新用户首充再加赠一台设备", description: null,
    updatedBy: { name: "王蕾", account: "wanglei" }, updatedAtText: { full: "2026-11-08 10:12", short: "11-08 10:12" }, totalDays: 7 },
];
/** 别人刚改过的最新内容（copy ⑧ ⑲ e）。 */
export const REMARK_DOUBLE12_LATEST: Remark = {
  ...REMARK_DOUBLE12, version: 4,
  description: "12-05 起新用户首充满 100 USDT 加赠体验设备一台；12-10 起老用户充值返 2%。12-12 当天加开整点抽奖。",
  updatedBy: { name: "陈思", account: "chensi" }, updatedAtText: { full: "2026-12-07 13:09", short: "12-07 13:09" },
};

function report(rows: readonly Raw[], opts: { asOfClock: string; asOfDay: "today" | "yesterday"; waiting?: string }): Report {
  const days: ReportDay[] = rows.map((r) => ({ date: r.date, coverage: r.date === rows[0].date && !opts.waiting && opts.asOfDay === "today" ? "partial" : "full", metrics: metrics(toSum(r)) }));
  if (opts.waiting) {
    days.unshift({ date: opts.waiting, coverage: "none", metrics: null });
    days[1] = { ...days[1], coverage: "partial" };
  }
  const inRemark = rows.filter((r) => r.date >= REMARK_DOUBLE12.startDate);
  return {
    from: "2026-12-01", to: "2026-12-07", statisticsStart: "2026-07-01", today: "2026-12-07",
    asOfClock: opts.asOfClock, asOfDay: opts.asOfDay, days, total: total(rows),
    remarks: [{ ...REMARK_DOUBLE12, daysInRange: 3, subtotal: total(inRemark) }],
  };
}

export const REPORT_TODAY = report(RAW, { asOfClock: "13:05", asOfDay: "today" });

/** 一张表两段活动（预览 two-remarks）：多一段 12-01 至 12-03 的样本活动，名称 20 字，看每行小计写明是哪一段。 */
const REMARK_FIRST_WEEK: Remark = {
  id: 21, version: 1, startDate: "2026-12-01", endDate: "2026-12-03", name: "十二月首周拉新·新用户首充再加赠一台设备", description: null,
  updatedBy: { name: "王蕾", account: "wanglei" }, updatedAtText: { full: "2026-11-28 10:12", short: "11-28 10:12" }, totalDays: 3,
};
export const REPORT_TWO_REMARKS: Report = {
  ...REPORT_TODAY,
  remarks: [...REPORT_TODAY.remarks, { ...REMARK_FIRST_WEEK, daysInRange: 3, subtotal: total(RAW.filter((r) => r.date <= REMARK_FIRST_WEEK.endDate)) }],
};
/** 单日闭合带（预览 band-single）：12-01 只有一天的活动，带子只有一行；再加一段两天的 12-02 至 12-03，看紧凑日期。 */
const REMARK_ONE_DAY: Remark = {
  id: 31, version: 1, startDate: "2026-12-01", endDate: "2026-12-01", name: "月初签到日", description: "12-01 当天签到送 1 USDT 体验金。",
  updatedBy: { name: "王蕾", account: "wanglei" }, updatedAtText: { full: "2026-11-30 18:02", short: "11-30 18:02" }, totalDays: 1,
};
const REMARK_TWO_DAYS: Remark = {
  id: 32, version: 1, startDate: "2026-12-02", endDate: "2026-12-03", name: "周中充值返利", description: null,
  updatedBy: { name: "陈思", account: "chensi" }, updatedAtText: { full: "2026-12-01 09:40", short: "12-01 09:40" }, totalDays: 2,
};
export const REPORT_BAND_SINGLE: Report = {
  ...REPORT_TODAY,
  remarks: [
    ...REPORT_TODAY.remarks,
    { ...REMARK_TWO_DAYS, daysInRange: 2, subtotal: total(RAW.filter((r) => r.date >= "2026-12-02" && r.date <= "2026-12-03")) },
    { ...REMARK_ONE_DAY, daysInRange: 1, subtotal: total(RAW.filter((r) => r.date === "2026-12-01")) },
  ],
};

/** 下端延续带（预览 band-open-bottom）：11-28 开始的活动跨进区间，带子下端开口写起始日（copy 19 f 下端）。 */
const REMARK_FROM_NOV: Remark = {
  id: 33, version: 1, startDate: "2026-11-28", endDate: "2026-12-02", name: "黑五返场·老用户充值返利", description: "老用户充值满 300 USDT 返 2%。",
  updatedBy: { name: "陈思", account: "chensi" }, updatedAtText: { full: "2026-11-27 17:30", short: "11-27 17:30" }, totalDays: 5,
};
export const REPORT_OPEN_BOTTOM: Report = {
  ...REPORT_TODAY,
  remarks: [...REPORT_TODAY.remarks, { ...REMARK_FROM_NOV, daysInRange: 2, subtotal: total(RAW.filter((r) => r.date <= "2026-12-02")) }],
};
export const REPORT_MIDNIGHT = report([MIDNIGHT_1206, ...RAW.slice(2)], { asOfClock: "23:58", asOfDay: "yesterday", waiting: "2026-12-07" });
