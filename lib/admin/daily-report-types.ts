import type { AdminIdentity } from "./admin-identity";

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

export type Operator = { name: string; account: string; alias?: string | null; nameIdentity?: AdminIdentity | null };
export type Coverage = "full" | "partial" | "none";
export type ReportDay = { date: string; coverage: Coverage; metrics: Metrics | null };

/** 活动备注。updatedAtText 是按业务时区写好的时刻：full「2026-12-04 21:06」，short「12-04 21:06」（不是今年时带年份）。 */
export type Remark = {
  id: number; version: number;
  startDate: string; endDate: string;
  name: string; description: string | null;
  createdBy?: Operator;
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

export type DateRange = { from: string; to: string };
export type DailyReportSnapshot = Report & { asOf: string; asOfText: string; timezone: string; zoneLabel: string };
export type ExportReceipt = { exportNo: string; recordedAt: string; operator: Operator };
