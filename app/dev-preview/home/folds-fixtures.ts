/**
 * 今日概览开发预览（/dev-preview/home）首屏以下五块的样本数据。
 * 所有字段对齐真实后端类型与口径（probe-folds.md 第 2 节），和 fixtures.ts 首屏数字互相一致；
 * 只用于 /dev-preview/home，不进入真实首页。
 */
import type { B0BusinessSummary, B0Kpi, B0SummaryPeriod } from "@/lib/admin/b0-client";
import type { B2LiquidityHistory } from "@/lib/admin/b-restoration-client";
import type { BLedger, BLiquidity, BRiskRadar } from "@/lib/admin/b-client";
import type { B3Dashboard } from "@/lib/admin/b3-client";
import type { B0Redemption, B0Topup } from "@/app/_console/command-center/folds";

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

const EMPTY_PREV = { reserveUsd: 0, netFlow24hUsd: 0, queueBacklogCount: null, avgRiskScore: null };

function account(key: string, label: string, amount: number, total: number) {
  return { key, label, amount, source: "ledger", pc: total > 0 ? Math.round((amount / total) * 1000) / 10 : 0, cat: "liability" };
}

function makeTopup(rows: Array<[string, number, number]>): B0Topup {
  const reconciliation = rows.map(([channel, ledgerAmount, ledgerCount]) => ({
    channel,
    providerCount: ledgerCount,
    providerAmount: ledgerAmount,
    ledgerCount,
    ledgerAmount,
    diffAmount: 0,
    diffAmountDecimal: "0",
    diff: "",
    reconciled: true,
  }));
  const ledgerTotal = Number(rows.reduce((sum, r) => sum + r[1], 0).toFixed(2));
  const ledgerCount = rows.reduce((sum, r) => sum + r[2], 0);
  return {
    cardParams: [],
    reconciliation,
    ledgerTotal,
    ledgerCount,
    diffCount: 0,
    diffAmount: 0,
    feeBufferUsd: 0,
    feeBufferComplete: true,
    treasuryReserveComplete: true,
    historicalBackfillComplete: true,
    feeEvidenceAnomalyCount: 0,
    treasuryReserveAnomalyCount: 0,
    historicalBackfillAnomalyCount: 0,
    bankManualReviewCount: 0,
    bins: [],
    alerts: [],
    rules: [],
    sources: ["D1"],
    generatedAt: "2026-12-07T13:05:00+08:00",
  } as unknown as B0Topup;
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
    statisticsStart: "2026-07-01",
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

function makeFunnel(stages: B3Dashboard["stages"]): B3Dashboard {
  return {
    available: true,
    generatedAt: "2026-12-07T13:05:00+08:00",
    filters: { cohort: "ALL", phase: "ALL", ref: "ALL" },
    filterOptions: { cohorts: ["ALL"], phases: ["ALL"], refs: ["ALL"] },
    stages,
    auxMetrics: {
      storeViewRate: null, storeViewNumerator: null, storeViewDenominator: null,
      purchaseFromStoreRate: null, purchaseFromStoreNumerator: null, purchaseFromStoreDenominator: null,
      day0AccessRate: null, day0Numerator: null, day0Denominator: null, day0Target: 95, day0WindowSeconds: 86400,
      day7Retention: null, day7Numerator: null, day7Denominator: null, day7Target: 60, day7Mature: true,
    },
    trend: [],
    dailyFirstPurchaseTargetPct: 30,
    dailyFirstPurchase: [],
    purchaseChannels: [],
    savedViews: [],
    crossDomainLinks: [],
    sources: ["B3"],
    sourceStatement: "用户行为事件",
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
const PEAK_REG_ALL: Array<{ from: string; count: number }> = [
  { from: "2026-09-15", count: 8120 },
  { from: "2026-10-15", count: 12904 },
  { from: "2026-11-15", count: 24373 },
  ...PEAK_REG_MONTH,
];
const PEAK_TODAY_DEPS = {
  bep20Usdt: "38420.5", erc20Usdt: "4960", trc20Usdt: "61208.15",
  bankUsdt: "36128.249", externalDirectUsdt: "3100", legacyCardUsdt: "0", otherUsdt: "0", count: 834,
};
const PEAK_TODAY_WDS = { usdt: "53721.15", vndPrincipalUsdt: "23940.12", feesUsdt: "1540.75", count: 295 };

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
    runway: [
      { day: "2026-12-08", valueWan: 0.124 },
      { day: "2026-12-09", valueWan: 0 },
      { day: "2026-12-10", valueWan: 0.08605 },
      { day: "2026-12-11", valueWan: 0.231 },
      { day: "2026-12-12", valueWan: 0 },
      { day: "2026-12-13", valueWan: 0.054 },
      { day: "2026-12-14", valueWan: 0 },
    ],
    runwayTotalWan: 0.49505,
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
      { label: "11-30", inflowWan: 18.842, outflowWan: 9.231, netWan: 9.611 },
      { label: "12-01", inflowWan: 16.205, outflowWan: 10.187, netWan: 6.018 },
      { label: "12-02", inflowWan: 9.864, outflowWan: 13.120, netWan: -3.256 },
      { label: "12-03", inflowWan: 24.130, outflowWan: 8.815, netWan: 15.315 },
      { label: "12-04", inflowWan: 12.048, outflowWan: 13.990, netWan: -1.942 },
      { label: "12-05", inflowWan: 17.621, outflowWan: 10.460, netWan: 7.161 },
      { label: "12-06", inflowWan: 20.533, outflowWan: 11.248, netWan: 9.285 },
      { label: "12-07", inflowWan: 14.69304, outflowWan: 7.910215, netWan: 6.782825 },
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
    all: makeSummary("all", "2026-12-07T00:00:00+08:00", "2026-07-01T00:00:00+08:00",
      { bep20Usdt: "4812050.2", erc20Usdt: "692100", trc20Usdt: "7918410.52", bankUsdt: "4612950", externalDirectUsdt: "391000", legacyCardUsdt: "0", otherUsdt: "0", count: 102480 },
      { usdt: "7120410.25", vndPrincipalUsdt: "3063810.2", feesUsdt: "194820.1", count: 38912 },
      PEAK_IN_TRANSIT, 48213, 48213, PEAK_REG_ALL),
  },
  topup: makeTopup([
    ["USDT-TRC20", 61208.15, 352],
    ["USDT-BEP20", 38420.50, 231],
    ["银行卡支付", 36128.25, 222],
    ["USDT-ERC20", 4960.00, 29],
  ]),
  redemption: { submitted: 312, confirmed: 290, rejected: 9, averageLatencyHours: 1.8 },
  funnel: makeFunnel([
    { key: "register", stage: "注册", event: "user.registered", distinctUsers: 48213, previousUsers: 45100, cvrFromPrev: null, momDelta: null, lifecycleLabel: "", kpiTarget: null, color: "", source: "B3" },
    { key: "purchase", stage: "首购", event: "order.first_paid", distinctUsers: 21870, previousUsers: 20400, cvrFromPrev: 45.4, momDelta: null, lifecycleLabel: "", kpiTarget: null, color: "", source: "B3" },
    { key: "repurchase", stage: "锁定计划", event: "lock.created", distinctUsers: 9412, previousUsers: 8900, cvrFromPrev: 43.0, momDelta: null, lifecycleLabel: "", kpiTarget: null, color: "", source: "B3" },
    { key: "withdraw", stage: "提现", event: "withdraw.confirmed", distinctUsers: 6035, previousUsers: 5710, cvrFromPrev: 64.1, momDelta: null, lifecycleLabel: "", kpiTarget: null, color: "", source: "B3" },
  ]),
  kpis: [
    { n: 1, label: "Day0 接入", value: "97.4%", target: ">95%", pass: true, smallSample: false, series: [96.1, 96.8, 97.2, 97.4], trendLabels: ["W1", "W2", "W3", "W4"], trendSuppressed: false, hint: "新购设备在 24 小时内收到首笔收益的比例。" },
    { n: 2, label: "Day7 留存", value: "48.2%", target: ">60%", pass: false, smallSample: false, series: [54.0, 52.1, 49.8, 48.2], trendLabels: ["W1", "W2", "W3", "W4"], trendSuppressed: false, hint: "注册满 7 天的用户中第 7 天仍活跃的比例。" },
    { n: 3, label: "注册→进 store", value: "74.6%", target: ">70%", pass: true, smallSample: false, series: [71.2, 72.5, 73.8, 74.6], trendLabels: ["W1", "W2", "W3", "W4"], trendSuppressed: false, hint: "新注册用户浏览过商城的比例。" },
    { n: 4, label: "购买转化", value: "3.6%", target: "5-10%", pass: false, smallSample: false, series: [4.8, 4.3, 3.9, 3.6], trendLabels: ["W1", "W2", "W3", "W4"], trendSuppressed: false, hint: "浏览商城后完成首笔购机的比例。" },
    { n: 5, label: "L4→L5 推广", value: "样本过小", target: ">20%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "设备持有者成功邀请好友的比例。" },
    { n: 7, label: "团队奖励触发率", value: "样本过小", target: ">15%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "直接邀请绑定后触发团队奖励的比例。" },
    { n: 8, label: "Genesis 售罄速度", value: "—", target: "<14 天", pass: null, smallSample: false, series: [], trendLabels: [], trendSuppressed: false, hint: "创世节点尚未售罄，暂无法计算。" },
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
  ...LOW_REG_MONTH,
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
    runway: [
      { day: "2026-12-08", valueWan: 0 },
      { day: "2026-12-09", valueWan: 0 },
      { day: "2026-12-10", valueWan: 0 },
      { day: "2026-12-11", valueWan: 0 },
      { day: "2026-12-12", valueWan: 0 },
      { day: "2026-12-13", valueWan: 0 },
      { day: "2026-12-14", valueWan: 0 },
    ],
    runwayTotalWan: 0,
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
      { label: "11-30", inflowWan: 0, outflowWan: 0, netWan: 0 },
      { label: "12-01", inflowWan: 0, outflowWan: 0, netWan: 0 },
      { label: "12-02", inflowWan: 0, outflowWan: 0, netWan: 0 },
      { label: "12-03", inflowWan: 0, outflowWan: 0, netWan: 0 },
      { label: "12-04", inflowWan: 0, outflowWan: 0, netWan: 0 },
      { label: "12-05", inflowWan: 0, outflowWan: 0, netWan: 0 },
      { label: "12-06", inflowWan: 0, outflowWan: 0, netWan: 0 },
      { label: "12-07", inflowWan: 0, outflowWan: 0, netWan: 0 },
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
    all: makeSummary("all", "2026-12-07T00:00:00+08:00", "2026-10-15T00:00:00+08:00",
      { bep20Usdt: "9840", erc20Usdt: "1200", trc20Usdt: "12400", bankUsdt: "5200", externalDirectUsdt: "0", legacyCardUsdt: "0", otherUsdt: "0", count: 31 },
      { usdt: "6120", vndPrincipalUsdt: "2800", feesUsdt: "178", count: 12 },
      LOW_IN_TRANSIT, 114, 114, LOW_REG_ALL),
  },
  topup: makeTopup([]),
  redemption: { submitted: 0, confirmed: 0, rejected: 0, averageLatencyHours: null },
  funnel: makeFunnel([
    { key: "register", stage: "注册", event: "user.registered", suppressed: true, distinctUsers: null, previousUsers: null, cvrFromPrev: null, momDelta: null, lifecycleLabel: "", kpiTarget: null, color: "", source: "B3" },
    { key: "purchase", stage: "首购", event: "order.first_paid", suppressed: true, distinctUsers: null, previousUsers: null, cvrFromPrev: null, momDelta: null, lifecycleLabel: "", kpiTarget: null, color: "", source: "B3" },
    { key: "repurchase", stage: "锁定计划", event: "lock.created", suppressed: true, distinctUsers: null, previousUsers: null, cvrFromPrev: null, momDelta: null, lifecycleLabel: "", kpiTarget: null, color: "", source: "B3" },
    { key: "withdraw", stage: "提现", event: "withdraw.confirmed", suppressed: true, distinctUsers: null, previousUsers: null, cvrFromPrev: null, momDelta: null, lifecycleLabel: "", kpiTarget: null, color: "", source: "B3" },
  ]),
  kpis: [
    { n: 1, label: "Day0 接入", value: "样本过小", target: ">95%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "新购设备在 24 小时内收到首笔收益的比例。" },
    { n: 2, label: "Day7 留存", value: "样本过小", target: ">60%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "注册满 7 天的用户中第 7 天仍活跃的比例。" },
    { n: 3, label: "注册→进 store", value: "样本过小", target: ">70%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "新注册用户浏览过商城的比例。" },
    { n: 4, label: "购买转化", value: "样本过小", target: "5-10%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "浏览商城后完成首笔购机的比例。" },
    { n: 5, label: "L4→L5 推广", value: "样本过小", target: ">20%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "设备持有者成功邀请好友的比例。" },
    { n: 7, label: "团队奖励触发率", value: "样本过小", target: ">15%", pass: null, smallSample: true, series: [], trendLabels: [], trendSuppressed: true, hint: "直接邀请绑定后触发团队奖励的比例。" },
    { n: 8, label: "Genesis 售罄速度", value: "—", target: "<14 天", pass: null, smallSample: false, series: [], trendLabels: [], trendSuppressed: false, hint: "创世节点尚未售罄，暂无法计算。" },
  ],
};

/** 告警态：覆盖率低于健康线（134.0% < 150%）、提现压力过红线（48.5% > 40%）、2 项指标未达标。 */
export const ALERT_FOLDS: FoldsFixture = {
  ...PEAK_FOLDS,
  ledger: {
    ...PEAK_FOLDS.ledger,
    reserveUsd: 897818.96,
    coverageRatio: 134.0,
    redlineBreached: false,
    queueBacklogCount: 18,
    queueBacklogUsd: 162000.00,
    pressureRatio: 162000.00 / 897818.96,
    backlogSeverity: "p2",
    avgRiskScore: 58,
  },
  riskRadar: {
    ...PEAK_FOLDS.riskRadar,
    bankRunRatio: 48.5,
    bankRunSeverity: "p0",
    flaggedAccounts: 11,
  },
};
