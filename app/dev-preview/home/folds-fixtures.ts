/**
 * 今日概览开发预览（/dev-preview/home）首屏以下五块的样本数据。
 * 所有字段对齐真实后端类型与口径（probe-folds.md 第 2 节），和 fixtures.ts 首屏数字互相一致；
 * 只用于 /dev-preview/home，不进入真实首页。
 */
import type { B0BusinessSummary, B0Kpi, B0SummaryPeriod } from "@/lib/admin/b0-client";
import type { B2LiquidityHistory } from "@/lib/admin/b-restoration-client";
import type { BLedger, BLiquidity, BRiskRadar } from "@/lib/admin/b-client";
import type { B3Dashboard } from "@/lib/admin/b3-client";
import { shiftDay } from "@/lib/admin/daily-report-client";
import type { B0Redemption, B0Topup } from "@/app/_console/command-center/folds";
import { HOME_FIXTURES } from "./fixtures";

export type FoldsFixture = {
  ledger: BLedger;
  liquidity: BLiquidity;
  riskRadar: BRiskRadar;
  history: B2LiquidityHistory;
  summaries: Record<B0SummaryPeriod, B0BusinessSummary>;
  topup: B0Topup;
  redemption: B0Redemption;
  funnel: B3Dashboard;
  kpis: B0Kpi[];
};

const BUSINESS_DAY = "2026-12-07";
const STATISTICS_START = "2026-07-01";
const ROLLUP_END = `${BUSINESS_DAY}T00:00:00+08:00`;
const legacyWan = (amount: number) => Math.sign(amount) * Math.round(Math.abs(amount) / 100) / 100;

function runwayFixture(amounts: readonly number[]) {
  const runwayTotalUsdt = amounts.reduce((sum, amount) => sum + amount, 0);
  return {
    runway: amounts.map((amount, index) => {
      const day = new Date(`${BUSINESS_DAY}T00:00:00Z`);
      day.setUTCDate(day.getUTCDate() + index);
      return { day: day.toISOString().slice(0, 10), valueWan: legacyWan(amount), valueUsdt: amount };
    }),
    runwayTotalWan: legacyWan(runwayTotalUsdt),
    runwayTotalUsdt: String(runwayTotalUsdt),
  };
}

function flowWindowFixture(label: string, inflowUsdt: number, outflowUsdt: number, netUsdt: number) {
  return { label, inflowUsdt, outflowUsdt, netUsdt, inflowWan: legacyWan(inflowUsdt), outflowWan: legacyWan(outflowUsdt), netWan: legacyWan(netUsdt) };
}

const EMPTY_PREV = { reserveUsd: 0, netFlow24hUsd: 0, queueBacklogCount: null, avgRiskScore: null };

function account(key: string, label: string, amount: number, total: number) {
  return { key, label, amount, source: "ledger", pc: total > 0 ? Math.round((amount / total) * 1000) / 10 : 0, cat: "liability" };
}

function makeTopup(rows: Array<[string, number, number, number?, number?]>): B0Topup {
  const reconciliation = rows.map(([channel, ledgerAmount, ledgerCount, providerAmount = ledgerAmount, providerCount = ledgerCount]) => ({
    channel,
    providerCount,
    providerAmount,
    ledgerCount,
    ledgerAmount,
    diffAmount: providerAmount - ledgerAmount,
    diffAmountDecimal: String(providerAmount - ledgerAmount),
    diff: providerCount === ledgerCount ? "" : `单边挂账 $${providerAmount - ledgerAmount}`,
    reconciled: false,
  }));
  const ledgerTotal = Number(rows.reduce((sum, r) => sum + r[1], 0).toFixed(2));
  const ledgerCount = rows.reduce((sum, r) => sum + r[2], 0);
  return {
    channels: [],
    primaryPsp: "",
    backupPsp: "",
    cardParams: [],
    reconciliation,
    ledgerTotal,
    ledgerCount,
    diffCount: reconciliation.filter((row) => row.diff !== "").length,
    diffAmount: reconciliation.reduce((sum, row) => sum + row.diffAmount, 0),
    feeBufferUsd: 0,
    feeBufferComplete: true,
    treasuryReserveComplete: true,
    historicalBackfillComplete: true,
    feeEvidenceAnomalyCount: 0,
    treasuryReserveAnomalyCount: 0,
    historicalBackfillAnomalyCount: 0,
    bankManualReviewCount: 0,
    bins: [],
    binLockedCount: 0,
    chargebacks: [],
    sources: ["D1"],
  };
}

function makeSummary(
  period: B0SummaryPeriod,
  asOf: string,
  from: string,
  deposits: Record<string, string | number>,
  withdrawals: { usdt: string; vndPrincipalUsdt: string; feesUsdt: string; count: number },
  inTransit: { count: number; amountUsdt: string; asOf: string },
  regCount: number,
  regCum: number,
  trend: Array<{ from: string; count: number }>,
): B0BusinessSummary {
  const depSum = (["bep20Usdt", "erc20Usdt", "trc20Usdt", "bankUsdt", "externalDirectUsdt", "legacyCardUsdt", "otherUsdt"] as const)
    .reduce((sum, k) => sum + Number(deposits[k] ?? 0), 0);
  const wdSum = Number(withdrawals.usdt) + Number(withdrawals.vndPrincipalUsdt);
  return {
    period,
    timezone: "Asia/Shanghai",
    statisticsStart: STATISTICS_START,
    asOf,
    generatedAt: asOf,
    rollupAsOf: asOf,
    range: { from, toExclusive: asOf },
    comparison: period === "all" ? null : { from, toExclusive: asOf },
    blocks: {
      deposits: {
        available: true,
        amountUsdt: String(Number(depSum.toFixed(6))),
        previousAmountUsdt: "0",
        breakdown: deposits,
      },
      withdrawals: {
        available: true,
        amountUsdt: String(Number(wdSum.toFixed(6))),
        previousAmountUsdt: "0",
        breakdown: withdrawals,
        inTransit,
      },
      registrations: {
        count: regCount,
        previousCount: period === "all" ? null : 0,
        cumulativeCount: regCum,
        firstDepositCount: 0,
        previousFirstDepositCount: null,
        firstPurchaseCount: 0,
        previousFirstPurchaseCount: null,
        trendGranularity: "day",
        trend,
      },
    },
  };
}

const FUNNEL_STAGES = [
  ["register", "注册", "auth.register_completed", "L1", "var(--brand)"],
  ["purchase", "首购", "checkout.completed", "L3→L4", "var(--success)"],
  ["repurchase", "锁定计划", "wallet.reinvest / 二次 checkout.completed", "L5", "var(--warning)"],
  ["withdraw", "提现", "withdraw.submitted", "L5", "var(--danger)"],
] as const;

function makeFunnel(counts: [number, number, number, number], generatedAt: string): B3Dashboard {
  const rate = (count: number, total: number) => Math.round((count * 1000) / total) / 10;
  const stages = FUNNEL_STAGES.map(([key, stage, event, lifecycleLabel, color], index): B3Dashboard["stages"][number] => {
    const count = counts[index];
    const previous = counts[Math.max(0, index - 1)];
    const row = { key, stage, event, lifecycleLabel, color, source: `nx_event_outbox:${event}`, kpiTarget: key === "purchase" ? "5%–10%（浏览商城→首购）" : null, momDelta: null };
    if (count < 5 || previous < 5) return { ...row, suppressed: true, distinctUsers: null, previousUsers: null, cvrFromPrev: null };
    return { ...row, distinctUsers: count, previousUsers: previous, cvrFromPrev: index === 0 ? null : rate(count, previous) };
  });
  const [registered, purchased] = counts;
  return {
    available: true,
    generatedAt,
    filters: { cohort: "ALL", phase: "ALL", ref: "ALL" },
    filterOptions: { cohorts: ["2026-W49"], phases: [], refs: ["direct"] },
    stages,
    auxMetrics: {
      suppressed: true, suppressedMetrics: ["storeViewRate", "purchaseFromStoreRate", "day0AccessRate"],
      storeViewRate: null, storeViewNumerator: null, storeViewDenominator: null,
      purchaseFromStoreRate: null, purchaseFromStoreNumerator: null, purchaseFromStoreDenominator: null,
      day0AccessRate: null, day0Numerator: null, day0Denominator: null, day0Target: 95, day0WindowSeconds: 90,
      day7Retention: null, day7Numerator: 0, day7Denominator: 0, day7Target: 60, day7Mature: false,
    },
    trend: [purchased < 5
      ? { cohort: "2026-W49", suppressed: true, distinctUsers: null, cvrFromPrev: null }
      : { cohort: "2026-W49", distinctUsers: purchased, cvrFromPrev: rate(purchased, registered) }],
    dailyFirstPurchaseTargetPct: 18,
    dailyFirstPurchase: ["11-30", "12-01", "12-02", "12-03", "12-04", "12-05", "12-06", "12-07"].map((day) => ({
      date: `2026-${day}`, suppressed: true, registeredUsers: null, firstPurchaseUsers: null, conversionPct: null,
    })),
    purchaseChannels: purchased < 5
      ? [{ channel: "direct", suppressed: true, firstPurchaseUsers: null, sharePct: null }]
      : [{ channel: "direct", firstPurchaseUsers: purchased, sharePct: 100 }],
    savedViews: [],
    crossDomainLinks: [],
    sources: ["nx_event_outbox", "nx_event_schema_registry"],
    sourceStatement: "只统计已登记并通过校验的事件；同一用户必须按 注册→首购→锁定计划→提现 的顺序推进",
  };
}

const PEAK_TOTAL_LIAB = 670014.15;
const PEAK_IN_TRANSIT = { count: 6, amountUsdt: "11230", asOf: "2026-12-07T13:05:00+08:00" };
const PEAK_REG_MONTH: Array<{ from: string; count: number }> = [
  { from: "2026-12-01", count: 398 },
  { from: "2026-12-02", count: 377 },
  { from: "2026-12-03", count: 421 },
  { from: "2026-12-04", count: 405 },
  { from: "2026-12-05", count: 418 },
  { from: "2026-12-06", count: 385 },
  { from: "2026-12-07", count: 412 },
];
const PEAK_ROLLED_REGISTRATIONS = new Map([
  ["2026-09-15", 8120],
  ["2026-10-15", 12904],
  ["2026-11-15", 24373],
  ...PEAK_REG_MONTH.filter((point) => point.from < BUSINESS_DAY).map(({ from, count }): [string, number] => [from, count]),
]);
const PEAK_REG_ALL: Array<{ from: string; count: number }> = [];
for (let day = STATISTICS_START; day <= BUSINESS_DAY; day = shiftDay(day, 1)) {
  PEAK_REG_ALL.push({ from: day, count: PEAK_ROLLED_REGISTRATIONS.get(day) ?? 0 });
}
const PEAK_REG_ROLLUP = PEAK_REG_ALL.reduce((total, point) => total + point.count, 0);
const PEAK_TODAY_DEPS = {
  bep20Usdt: "38420.5", erc20Usdt: "4960", trc20Usdt: "61208.15",
  bankUsdt: "36128.249", externalDirectUsdt: "3100", legacyCardUsdt: "0", otherUsdt: "0", count: 834,
};
const PEAK_TODAY_WDS = { usdt: "53721.15", vndPrincipalUsdt: "23940.12", feesUsdt: "1540.75", count: 295 };
const PEAK_TODAY_RESERVE_FLOW = flowWindowFixture("12-07", 146930.4, 79102.15, 67828.25);

export const PEAK_FOLDS: FoldsFixture = {
  ledger: {
    reserveUsd: 1248906.37,
    liabilitiesUsd: PEAK_TOTAL_LIAB,
    valuationReliable: true,
    redlineBreached: false,
    coverageRatio: 186.4,
    redlinePct: 120,
    healthyPct: 150,
    thresholdVersion: 1,
    runRiskPct: 21.4,
    pressureRatio: 18640.20 / 1248906.37,
    backlogSeverity: "p2",
    netFlow24hUsd: 64210.37,
    queueBacklogCount: 9,
    queueBacklogUsd: 18640.20,
    avgRiskScore: 31,
    coverageSeries: [179.2, 182.1, 184.5, 186.4],
    coverageSeriesIntervalHours: 6,
    accounts: [
      account("withdrawable_balance", "可提现余额", 312480.66, PEAK_TOTAL_LIAB),
      account("nex_v2_future", "UVT 锁仓到期应付", 148210.40, PEAK_TOTAL_LIAB),
      account("usdt_staking_principal", "USDT 质押锁定金额", 96305.12, PEAK_TOTAL_LIAB),
      account("staking_interest", "应付质押奖励", 31204.55, PEAK_TOTAL_LIAB),
      account("genesis_daily_emission", "创世节点应付收益", 28640.00, PEAK_TOTAL_LIAB),
      account("commission_cooling", "冷却期内未发放的奖励", 22118.37, PEAK_TOTAL_LIAB),
      account("withdrawal_queue", "待处理提现", 18640.20, PEAK_TOTAL_LIAB),
      account("lock_other", "其他锁定金额及奖励", 9860.25, PEAK_TOTAL_LIAB),
      account("unverified_deposit", "未确认的入金", 2554.60, PEAK_TOTAL_LIAB),
    ],
    prev: EMPTY_PREV,
  },
  liquidity: {
    coverage: {},
    liabilities: [],
    ...runwayFixture([1240, 3, 860.50, 2310, 0, 540, 0]),
    flow: [],
  },
  riskRadar: {
    gates: [
      { dom: "withdraw", nm: "提现", on: true, state: "on" },
      { dom: "trial", nm: "免费试用", on: true, state: "on" },
      { dom: "exchange", nm: "兑换", on: true, state: "on" },
      { dom: "genesis", nm: "创世节点", on: false, state: "off", unset: false },
      { dom: "staking", nm: "质押", on: false, state: "off", unset: false },
    ],
    trippedGateCount: 1,
    feed: [],
    pressureSeries: [],
    pressureTightPct: 20,
    currentPressurePct: 1.5,
    rules: [],
    k4ScoringAvailable: true,
    flaggedAccounts: 3,
    severity: [],
    volume: [],
    bankRunRatio: 21.4,
    bankRunSeverity: "p1",
    bankRunYellowPct: 20,
    bankRunRedlinePct: 40,
  },
  history: {
    generatedAt: "2026-12-07T13:05:00+08:00",
    flowWindows: [
      flowWindowFixture("11-30", 188420, 92310, 96110),
      flowWindowFixture("12-01", 162050, 101870, 60180),
      flowWindowFixture("12-02", 98640, 131200, -32560),
      flowWindowFixture("12-03", 241300, 88150, 153150),
      flowWindowFixture("12-04", 120480, 139900, -19420),
      flowWindowFixture("12-05", 176210, 104600, 71610),
      flowWindowFixture("12-06", 205330, 112480, 92850),
      PEAK_TODAY_RESERVE_FLOW,
    ],
    monthlyNewDeposits: [],
    sources: ["B2"],
  },
  summaries: {
    today: makeSummary("today", "2026-12-07T13:05:00+08:00", "2026-12-07T00:00:00+08:00",
      PEAK_TODAY_DEPS, PEAK_TODAY_WDS, PEAK_IN_TRANSIT, 412, 48213, [{ from: "2026-12-07", count: 412 }]),
    week: makeSummary("week", "2026-12-07T13:05:00+08:00", "2026-12-07T00:00:00+08:00",
      PEAK_TODAY_DEPS, PEAK_TODAY_WDS, PEAK_IN_TRANSIT, 412, 48213, [{ from: "2026-12-07", count: 412 }]),
    month: makeSummary("month", "2026-12-07T13:05:00+08:00", "2026-12-01T00:00:00+08:00",
      { bep20Usdt: "418210.4", erc20Usdt: "58400", trc20Usdt: "682410.1769", bankUsdt: "412844.8", externalDirectUsdt: "35800", legacyCardUsdt: "0", otherUsdt: "0", count: 9013 },
      { usdt: "782410.260077", vndPrincipalUsdt: "348865.2", feesUsdt: "21840.5", count: 4065 },
      PEAK_IN_TRANSIT, 2816, 48213, PEAK_REG_MONTH),
    all: makeSummary("all", ROLLUP_END, `${STATISTICS_START}T00:00:00+08:00`,
      { bep20Usdt: "4812050.2", erc20Usdt: "692100", trc20Usdt: "7918410.52", bankUsdt: "4612950", externalDirectUsdt: "391000", legacyCardUsdt: "0", otherUsdt: "0", count: 102480 },
      { usdt: "7120410.25", vndPrincipalUsdt: "3063810.2", feesUsdt: "194820.1", count: 38912 },
      PEAK_IN_TRANSIT, PEAK_REG_ROLLUP, PEAK_REG_ROLLUP, PEAK_REG_ALL),
  },
  topup: makeTopup([
    ["USDT-TRC20", 61208.15, 352],
    ["USDT-BEP20", 38420.50, 231],
    ["银行卡支付", 36128.25, 222],
    ["USDT-ERC20", 4960.00, 29],
  ]),
  redemption: { submitted: 312, confirmed: 290, rejected: 9, averageLatencyHours: 1.8 },
  funnel: makeFunnel([48213, 21870, 9412, 6035], "2026-12-07T13:05:00+08:00"),
  kpis: [
    { n: 1, label: "Day0 接入", value: "97.4%", target: ">95%", pass: true, smallSample: false, series: [96.1, 96.8, 97.2, 97.4], trendLabels: ["W1", "W2", "W3", "W4"], trendSuppressed: false, hint: "90 秒内首笔收益人数 ÷ 注册完成人数" },
    { n: 2, label: "Day7 留存", value: "48.2%", target: ">60%", pass: false, smallSample: false, series: [54.0, 52.1, 49.8, 48.2], trendLabels: ["W1", "W2", "W3", "W4"], trendSuppressed: false, hint: "第 7 天活跃人数 ÷ 已成熟注册 cohort" },
    { n: 3, label: "注册→进 store", value: "74.6%", target: ">30%", pass: true, smallSample: false, series: [71.2, 72.5, 73.8, 74.6], trendLabels: ["W1", "W2", "W3", "W4"], trendSuppressed: false, hint: "看过商城的去重用户 ÷ 注册完成人数" },
    { n: 4, label: "购买转化", value: "3.6%", target: "5-10%", pass: false, smallSample: false, series: [4.8, 4.3, 3.9, 3.6], trendLabels: ["W1", "W2", "W3", "W4"], trendSuppressed: false, hint: "支付完成去重用户 ÷ 看过商城去重用户" },
    { n: 5, label: "L4→L5 推广", value: "样本过小", target: ">40%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "发出邀请的设备持有者 ÷ 设备持有者" },
    { n: 7, label: "团队奖励触发率", value: "样本过小", target: ">80%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "直接邀请的好友中产生首笔奖励的人数 ÷ 直接邀请的好友人数" },
    { n: 8, label: "Genesis 售罄速度", value: "—", target: "<14d", pass: null, smallSample: false, series: [], trendLabels: [], trendSuppressed: false, hint: "累计售出达到 1,000 的自然日数" },
  ],
};

const LOW_TOTAL_LIAB = 6679.18;
const LOW_IN_TRANSIT = { count: 0, amountUsdt: "0", asOf: "2026-12-07T19:38:00+08:00" };
const LOW_ZERO_DEPS = { bep20Usdt: "0", erc20Usdt: "0", trc20Usdt: "0", bankUsdt: "0", externalDirectUsdt: "0", legacyCardUsdt: "0", otherUsdt: "0", count: 0 };
const LOW_ZERO_WDS = { usdt: "0", vndPrincipalUsdt: "0", feesUsdt: "0", count: 0 };
const LOW_REG_MONTH: Array<{ from: string; count: number }> = [
  { from: "2026-12-01", count: 1 },
  { from: "2026-12-02", count: 0 },
  { from: "2026-12-03", count: 2 },
  { from: "2026-12-04", count: 0 },
  { from: "2026-12-05", count: 3 },
  { from: "2026-12-06", count: 2 },
  { from: "2026-12-07", count: 0 },
];
const LOW_REG_ALL: Array<{ from: string; count: number }> = [
  { from: "2026-10-15", count: 41 },
  { from: "2026-11-15", count: 65 },
  ...LOW_REG_MONTH.filter((point) => point.from < BUSINESS_DAY),
];

export const LOW_FOLDS: FoldsFixture = {
  ledger: {
    reserveUsd: 49660.70,
    liabilitiesUsd: LOW_TOTAL_LIAB,
    valuationReliable: true,
    redlineBreached: false,
    coverageRatio: 743.5,
    redlinePct: 120,
    healthyPct: 150,
    thresholdVersion: 1,
    runRiskPct: 0,
    pressureRatio: 0,
    backlogSeverity: "p2",
    netFlow24hUsd: 0,
    queueBacklogCount: 0,
    queueBacklogUsd: 0,
    avgRiskScore: 0,
    coverageSeries: [743.5],
    coverageSeriesIntervalHours: 6,
    accounts: [
      account("withdrawable_balance", "可提现余额", 4210.55, LOW_TOTAL_LIAB),
      account("nex_v2_future", "UVT 锁仓到期应付", 0, LOW_TOTAL_LIAB),
      account("usdt_staking_principal", "USDT 质押锁定金额", 0, LOW_TOTAL_LIAB),
      account("staking_interest", "应付质押奖励", 508.63, LOW_TOTAL_LIAB),
      account("genesis_daily_emission", "创世节点应付收益", 0, LOW_TOTAL_LIAB),
      account("commission_cooling", "冷却期内未发放的奖励", 1320.00, LOW_TOTAL_LIAB),
      account("withdrawal_queue", "待处理提现", 0, LOW_TOTAL_LIAB),
      account("lock_other", "其他锁定金额及奖励", 0, LOW_TOTAL_LIAB),
      account("unverified_deposit", "未确认的入金", 640.00, LOW_TOTAL_LIAB),
    ],
    prev: EMPTY_PREV,
  },
  liquidity: {
    coverage: {},
    liabilities: [],
    ...runwayFixture([0, 0, 0, 0, 0, 0, 0]),
    flow: [],
  },
  riskRadar: {
    gates: [
      { dom: "withdraw", nm: "提现", on: true, state: "on" },
      { dom: "trial", nm: "免费试用", on: false, state: "missing", unset: true },
      { dom: "exchange", nm: "兑换", on: true, state: "on" },
      { dom: "genesis", nm: "创世节点", on: true, state: "on" },
      { dom: "staking", nm: "质押", on: false, state: "off", unset: false },
    ],
    trippedGateCount: 1,
    feed: [],
    pressureSeries: [],
    pressureTightPct: 20,
    currentPressurePct: 0,
    rules: [],
    k4ScoringAvailable: true,
    flaggedAccounts: 0,
    severity: [],
    volume: [],
    bankRunRatio: 0,
    bankRunSeverity: "p2",
    bankRunYellowPct: 20,
    bankRunRedlinePct: 40,
  },
  history: {
    generatedAt: "2026-12-07T19:38:00+08:00",
    flowWindows: [
      flowWindowFixture("11-30", 0, 0, 0),
      flowWindowFixture("12-01", 0, 0, 0),
      flowWindowFixture("12-02", 0, 0, 0),
      flowWindowFixture("12-03", 0, 0, 0),
      flowWindowFixture("12-04", 0, 0, 0),
      flowWindowFixture("12-05", 0, 0, 0),
      flowWindowFixture("12-06", 0, 0, 0),
      flowWindowFixture("12-07", 0, 0, 0),
    ],
    monthlyNewDeposits: [],
    sources: ["B2"],
  },
  summaries: {
    today: makeSummary("today", "2026-12-07T19:38:00+08:00", "2026-12-07T00:00:00+08:00",
      LOW_ZERO_DEPS, LOW_ZERO_WDS, LOW_IN_TRANSIT, 0, 114, [{ from: "2026-12-07", count: 0 }]),
    week: makeSummary("week", "2026-12-07T19:38:00+08:00", "2026-12-07T00:00:00+08:00",
      LOW_ZERO_DEPS, LOW_ZERO_WDS, LOW_IN_TRANSIT, 0, 114, [{ from: "2026-12-07", count: 0 }]),
    month: makeSummary("month", "2026-12-07T19:38:00+08:00", "2026-12-01T00:00:00+08:00",
      { bep20Usdt: "1200", erc20Usdt: "0", trc20Usdt: "2100", bankUsdt: "900", externalDirectUsdt: "0", legacyCardUsdt: "0", otherUsdt: "0", count: 5 },
      { usdt: "800", vndPrincipalUsdt: "300", feesUsdt: "22", count: 2 },
      LOW_IN_TRANSIT, 8, 114, LOW_REG_MONTH),
    all: makeSummary("all", ROLLUP_END, "2026-10-15T00:00:00+08:00",
      { bep20Usdt: "9840", erc20Usdt: "1200", trc20Usdt: "12400", bankUsdt: "5200", externalDirectUsdt: "0", legacyCardUsdt: "0", otherUsdt: "0", count: 31 },
      { usdt: "6120", vndPrincipalUsdt: "2800", feesUsdt: "178", count: 12 },
      LOW_IN_TRANSIT, 114, 114, LOW_REG_ALL),
  },
  topup: makeTopup([["USDT-ERC20", 0, 0, 120, 1]]),
  redemption: { submitted: 0, confirmed: 0, rejected: 0, averageLatencyHours: null },
  funnel: makeFunnel([4, 1, 0, 0], "2026-12-07T19:38:00+08:00"),
  kpis: [
    { n: 1, label: "Day0 接入", value: "样本过小", target: ">95%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "90 秒内首笔收益人数 ÷ 注册完成人数" },
    { n: 2, label: "Day7 留存", value: "样本过小", target: ">60%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "第 7 天活跃人数 ÷ 已成熟注册 cohort" },
    { n: 3, label: "注册→进 store", value: "样本过小", target: ">30%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "看过商城的去重用户 ÷ 注册完成人数" },
    { n: 4, label: "购买转化", value: "样本过小", target: "5-10%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "支付完成去重用户 ÷ 看过商城去重用户" },
    { n: 5, label: "L4→L5 推广", value: "样本过小", target: ">40%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "发出邀请的设备持有者 ÷ 设备持有者" },
    { n: 7, label: "团队奖励触发率", value: "样本过小", target: ">80%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "直接邀请的好友中产生首笔奖励的人数 ÷ 直接邀请的好友人数" },
    { n: 8, label: "Genesis 售罄速度", value: "—", target: "<14d", pass: null, smallSample: false, series: [], trendLabels: [], trendSuppressed: false, hint: "累计售出达到 1,000 的自然日数" },
  ],
};

function sampleCoverage(ledger: BLedger, reserveUsd: number) {
  const exactRatio = reserveUsd * 100 / ledger.liabilitiesUsd;
  const coverageRatio = Number(exactRatio.toFixed(1));
  const pressureRatio = ledger.queueBacklogUsd / reserveUsd;
  return {
    reserveUsd, coverageRatio, pressureRatio,
    redlineBreached: exactRatio < ledger.redlinePct,
    coverageSeries: [...ledger.coverageSeries.slice(0, -1), coverageRatio],
  };
}

const ALERT_QUEUE_USD = 162000;
const ALERT_RESERVE_USD = 1090000;
const alertAmounts = PEAK_FOLDS.ledger.accounts.map((entry) =>
  entry.key === "withdrawal_queue" ? { ...entry, amount: ALERT_QUEUE_USD } : entry);
const alertLiabilities = Number(alertAmounts.reduce((sum, entry) => sum + entry.amount, 0).toFixed(2));
const alertLedger = {
  ...PEAK_FOLDS.ledger,
  liabilitiesUsd: alertLiabilities,
  accounts: alertAmounts.map((entry) => ({ ...entry, pc: account(entry.key, entry.label, entry.amount, alertLiabilities).pc })),
  queueBacklogCount: 18,
  queueBacklogUsd: ALERT_QUEUE_USD,
  avgRiskScore: 58,
};

/** 覆盖率在红线和健康线之间，近 24 小时提现压力到红线。 */
export const ALERT_FOLDS: FoldsFixture = {
  ...PEAK_FOLDS,
  ledger: { ...alertLedger, ...sampleCoverage(alertLedger, ALERT_RESERVE_USD) },
  riskRadar: {
    ...PEAK_FOLDS.riskRadar,
    bankRunRatio: 48.5,
    bankRunSeverity: "p0",
    flaggedAccounts: 11,
  },
};

type LegacyPeriod = {
  asOf?: string;
  range?: B0BusinessSummary["range"];
  comparison?: B0BusinessSummary["comparison"];
  dep: { amt: string; prev: string | null; count: number };
  wd: { amt: string; prev: string | null; count: number };
  net: { amt: string; prev: string | null };
  reg?: { count: number; prev: number | null; cum: number; fd: number; fp: number };
};

function legacySummaries(business: Record<B0SummaryPeriod, LegacyPeriod>, liveAsOf: string, statisticsStart = STATISTICS_START) {
  const summaries = PEAK_FOLDS.summaries;
  return Object.fromEntries((Object.keys(summaries) as B0SummaryPeriod[]).map((period) => {
    const base = summaries[period];
    const { dep, wd, net, reg, range, comparison, asOf: legacyAsOf } = business[period];
    const asOf = legacyAsOf ?? (period === "all" ? ROLLUP_END : liveAsOf);
    const midnight = liveAsOf < summaries.today.asOf;
    const registration = base.blocks.registrations!;
    const trend = registration.trend.map((point) =>
      midnight && point.from === BUSINESS_DAY ? { ...point, count: 0 } : point);
    const from = range?.from ?? (period === "all" ? `${statisticsStart}T00:00:00+08:00` : base.range.from);
    const summary = makeSummary(period, asOf, from,
      { ...LOW_ZERO_DEPS, bankUsdt: dep.amt, count: dep.count },
      { ...LOW_ZERO_WDS, usdt: wd.amt, count: wd.count },
      { ...PEAK_IN_TRANSIT, asOf: liveAsOf },
      period === "all" ? PEAK_REG_ROLLUP : reg?.count ?? registration.count,
      period === "all" ? PEAK_REG_ROLLUP : reg?.cum ?? registration.cumulativeCount, trend);
    summary.statisticsStart = statisticsStart;
    if (comparison !== undefined) summary.comparison = comparison;
    summary.blocks.deposits!.previousAmountUsdt = dep.prev;
    summary.blocks.withdrawals!.previousAmountUsdt = wd.prev;
    summary.blocks.netDeposits = { available: true, amountUsdt: net.amt, previousAmountUsdt: net.prev };
    if (reg) Object.assign(summary.blocks.registrations!, {
      previousCount: reg.prev, firstDepositCount: reg.fd, firstPurchaseCount: reg.fp,
    });
    return [period, summary];
  })) as FoldsFixture["summaries"];
}

const MIDNIGHT_FOLDS: FoldsFixture = {
  ...PEAK_FOLDS,
  summaries: legacySummaries(HOME_FIXTURES.variants.midnight.state.business, "2026-12-07T00:03:00+08:00"),
  history: {
    ...PEAK_FOLDS.history,
    generatedAt: "2026-12-07T00:03:00+08:00",
    flowWindows: [...PEAK_FOLDS.history.flowWindows.slice(0, -1), flowWindowFixture("12-07", 0, 0, 0)],
  },
  topup: makeTopup([]),
  redemption: LOW_FOLDS.redemption,
};

const OUTFLOW_FOLDS: FoldsFixture = {
  ...PEAK_FOLDS,
  summaries: legacySummaries(HOME_FIXTURES.states.outflow.business, PEAK_FOLDS.summaries.today.asOf),
};

// The rolling window includes all of today's activity and yesterday after 13:05.
// Of yesterday's 205,330 inflow and 112,480 outflow, 20,000 and 100,000 fall after 13:05 in this sample.
const RESERVE_OUTFLOW = PEAK_TODAY_RESERVE_FLOW.netUsdt + 20_000 - 100_000;
const RESERVE_OUTFLOW_FOLDS: FoldsFixture = {
  ...PEAK_FOLDS,
  ledger: {
    ...PEAK_FOLDS.ledger,
    netFlow24hUsd: RESERVE_OUTFLOW,
    prev: { ...PEAK_FOLDS.ledger.prev, reserveUsd: PEAK_FOLDS.ledger.reserveUsd - RESERVE_OUTFLOW },
  },
};

const REDLINE_FOLDS: FoldsFixture = {
  ...PEAK_FOLDS,
  ledger: { ...PEAK_FOLDS.ledger, ...sampleCoverage(PEAK_FOLDS.ledger, 760000) },
  summaries: legacySummaries(HOME_FIXTURES.states.data.business, PEAK_FOLDS.summaries.today.asOf),
};

const SHORT_HISTORY = HOME_FIXTURES.variants["report-short-history"].state;
const SHORT_HISTORY_FOLDS: FoldsFixture = {
  ...PEAK_FOLDS,
  summaries: legacySummaries(SHORT_HISTORY.business, PEAK_FOLDS.summaries.today.asOf, SHORT_HISTORY.yesterday.statisticsStart),
  topup: makeTopup([["银行卡支付", Number(SHORT_HISTORY.business.today.dep.amt), SHORT_HISTORY.business.today.dep.count]]),
};
for (const summary of Object.values(SHORT_HISTORY_FOLDS.summaries)) {
  delete summary.blocks.registrations;
}

const K4_OFF: FoldsFixture = {
  ...LOW_FOLDS,
  riskRadar: { ...LOW_FOLDS.riskRadar, k4ScoringAvailable: false },
};

const RESERVE_ZERO: FoldsFixture = {
  ...PEAK_FOLDS,
  ledger: { ...PEAK_FOLDS.ledger, reserveUsd: 0, coverageRatio: 0, redlineBreached: true, pressureRatio: null, backlogSeverity: "p0" },
  riskRadar: { ...PEAK_FOLDS.riskRadar, bankRunRatio: 100, bankRunSeverity: "p0" },
};

const FIRST_DAY = "2026-12-01T19:38:00+08:00";
const FIRST_DAY_REG = { ...LOW_FOLDS.summaries.month.blocks.registrations!, count: 1, cumulativeCount: 107, trend: [{ from: "2026-12-01", count: 1 }] };
const REG_DAY1: FoldsFixture = {
  ...LOW_FOLDS,
  summaries: {
    today: makeSummary("today", FIRST_DAY, "2026-12-01T00:00:00+08:00", LOW_ZERO_DEPS, LOW_ZERO_WDS, LOW_IN_TRANSIT, 1, 107, FIRST_DAY_REG.trend),
    week: makeSummary("week", FIRST_DAY, "2026-11-30T00:00:00+08:00", LOW_ZERO_DEPS, LOW_ZERO_WDS, LOW_IN_TRANSIT, 1, 107, [{ from: "2026-11-30", count: 0 }, ...FIRST_DAY_REG.trend]),
    month: makeSummary("month", FIRST_DAY, "2026-12-01T00:00:00+08:00", LOW_ZERO_DEPS, LOW_ZERO_WDS, LOW_IN_TRANSIT, 1, 107, FIRST_DAY_REG.trend),
    all: makeSummary("all", "2026-12-01T00:00:00+08:00", "2026-07-01T00:00:00+08:00", LOW_ZERO_DEPS, LOW_ZERO_WDS, LOW_IN_TRANSIT, 106, 106, LOW_REG_ALL.slice(0, 2)),
  },
};

const UTC_REG_LIVE_AS_OF = "2026-12-06T17:00:00Z"; // 北京时间 12 月 7 日 01:00
const UTC_REG_ROLLUP_AS_OF = "2026-11-30T16:00:00Z"; // 北京时间 12 月 1 日 00:00
const UTC_REG_COMPARISON_START = { today: "2026-12-06", week: "2026-11-30", month: "2026-11-01" };
const UTC_REG_ROLLED_TREND = PEAK_REG_ALL.filter(({ from }) => from <= "2026-12-01")
  .map((point) => point.from === "2026-12-01" ? { ...point, count: 0 } : point);
const UTC_REG_ROLLED_COUNT = UTC_REG_ROLLED_TREND.reduce((sum, point) => sum + point.count, 0);
const REG_UTC_DAY: FoldsFixture = {
  ...PEAK_FOLDS,
  summaries: Object.fromEntries((Object.keys(PEAK_FOLDS.summaries) as B0SummaryPeriod[]).map((period) => {
    const summary = PEAK_FOLDS.summaries[period];
    const registrations = summary.blocks.registrations!;
    const asOf = period === "all" ? UTC_REG_ROLLUP_AS_OF : UTC_REG_LIVE_AS_OF;
    const previousFrom = period === "all" ? null : `${UTC_REG_COMPARISON_START[period]}T00:00:00+08:00`;
    const elapsed = Date.parse(asOf) - Date.parse(summary.range.from);
    return [period, {
      ...summary,
      asOf,
      generatedAt: UTC_REG_LIVE_AS_OF,
      rollupAsOf: UTC_REG_ROLLUP_AS_OF,
      range: { from: summary.range.from, toExclusive: asOf },
      comparison: previousFrom ? {
        from: previousFrom,
        toExclusive: new Date(Date.parse(previousFrom) + elapsed).toISOString(),
      } : null,
      blocks: { registrations: period === "all" ? {
        ...registrations, count: UTC_REG_ROLLED_COUNT, cumulativeCount: UTC_REG_ROLLED_COUNT, trend: UTC_REG_ROLLED_TREND,
      } : registrations },
    }];
  })) as FoldsFixture["summaries"],
};

const FUNNEL_EMPTY: FoldsFixture = {
  ...LOW_FOLDS,
  funnel: {
    ...LOW_FOLDS.funnel,
    available: false,
    reason: "EMPTY_REGISTRATION_DENOMINATOR",
    message: "当前筛选范围没有可确认的注册用户，转化率不可计算；请检查 A4 注册事件或调整筛选条件。",
    filterOptions: { cohorts: [], phases: [], refs: [] },
    stages: [],
    auxMetrics: {
      storeViewRate: null, storeViewNumerator: 0, storeViewDenominator: 0,
      purchaseFromStoreRate: null, purchaseFromStoreNumerator: 0, purchaseFromStoreDenominator: 0,
      day0AccessRate: null, day0Numerator: 0, day0Denominator: 0, day0Target: 95, day0WindowSeconds: 90,
      day7Retention: null, day7Numerator: 0, day7Denominator: 0, day7Target: 60, day7Mature: false,
    },
    trend: [],
    dailyFirstPurchase: LOW_FOLDS.funnel.dailyFirstPurchase.map(({ date }) => ({
      date, registeredUsers: 0, firstPurchaseUsers: 0, conversionPct: null,
    })),
    purchaseChannels: [],
    sourceStatement: "A4 权威事件事实不足，当前已停止计算",
  },
};

export function foldsDataset(state: string, base?: string): FoldsFixture {
  switch (state) {
    case "alert": return ALERT_FOLDS;
    case "funnel-empty": return FUNNEL_EMPTY;
    case "k4off": return K4_OFF;
    case "reserve0": return RESERVE_ZERO;
    case "reg-day1": return REG_DAY1;
    case "reg-utc-day": return REG_UTC_DAY;
    case "midnight":
    case "midnight-outflow": return MIDNIGHT_FOLDS;
    case "outflow": return OUTFLOW_FOLDS;
    case "reserve-outflow": return RESERVE_OUTFLOW_FOLDS;
    case "report-short-history": return SHORT_HISTORY_FOLDS;
    case "reserve-error-redline": return REDLINE_FOLDS;
    default: return state === "zero" || base === "zero" ? LOW_FOLDS : PEAK_FOLDS;
  }
}
