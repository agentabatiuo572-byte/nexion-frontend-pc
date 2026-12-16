"use client";

/**
 * 今日概览的开发预览：用设计稿样本（fixtures.ts + folds-fixtures.ts）渲染首屏四块和下方五张常开卡片，供和设计稿同宽截图对比。
 * 只在开发环境出现（page.tsx 在生产 notFound，外壳在 shell-switch.tsx 只对开发环境放行这条路径）。
 * 网址参数：state 取样本名，period 分 today/week/month/all，theme 分 light/dark。
 */
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download, RefreshCw } from "lucide-react";
import Link from "next/link";
import { Button, PageHeader, RdPage } from "@/app/components/rd";
import { Sidebar } from "@/app/components/shell/sidebar";
import { TopBar } from "@/app/components/shell/topbar";
import { B0_BANK_REVIEW_PATH, B0_SUPPORT_TODO_PATH, b0Blocks, canReadHomeDailyReport, type B0Blocks } from "@/lib/admin/b0-access";
import { businessClock, businessStamp, parseBusinessTime } from "@/lib/admin/business-time";
import { requiredReadAuthority } from "@/lib/admin/cross-domain-authority";
import { DAILY_REPORT_PATH, type HomeYesterdayIssue } from "@/lib/admin/daily-report-client";
import { getB0PageGuide } from "@/lib/admin/page-guides";
import { B5_FROM_HOME, B5_PATH } from "@/lib/admin/risk-feed";
import { coverDaysText } from "@/lib/admin/treasury-cover-days";
import { canAccessResolvedPath, CONSOLE_NAV, menuCodeForPage, menuCodesFromAuthorities, resolveVisibleDomains } from "@/lib/nav/console-nav";
import { B0ReadError, type B0BusinessSummary, type B0Kpi, type B0SummaryPeriod } from "@/lib/admin/b0-client";
import { readB3Dashboard } from "@/lib/admin/b3-client";
import { HomeBento, HomeBusiness, HomeCurrent, HomeFund, HomePending, HomeStatusBanner, HomeYesterdayCard, type HomeBusinessData, type HomeYesterday } from "@/app/_console/command-center/home";
import { homeBusinessData } from "@/app/_console/command-center/home-business-data";
import { B0_EXPORT_READ_REQUIRED, HomeFundExplain, HomeHeaderMeta } from "@/app/_console/command-center/home-header";
import { homeMetricHref, homeSystemWithdrawalsHref } from "@/app/_console/command-center/home-links";
import { availableGates, FlowFold, FundFold, FunnelFold, HomeRiskLink, KpiFold, pressureLevel, RiskFold, runwayForecast, type B0Redemption } from "@/app/_console/command-center/folds";
import { adminSupportPendingRows, insertAdminSupportPendingRows, type PendingFailure, type PendingRow } from "@/app/_console/command-center/pending";
import { AdminSupportCard } from "@/app/_console/command-center/support/admin";
import type { SupportBindingsRange } from "@/app/_console/command-center/support";
import { usePeriodChoice } from "@/app/_console/command-center/period";
import { fundLevel, statusSentence } from "@/app/_console/command-center/status";
import { useBlock, type Block } from "@/app/_console/command-center/use-block";
import {
  ADMIN_SUPPORT_STATES,
  buildAdminSupportCardProps,
  buildAdminSupportPendingInput,
  isAdminSupportState,
  type AdminSupportPreviewRecovery,
} from "./admin-support-fixtures";
import { HOME_FIXTURES } from "./fixtures";
import { foldsDataset } from "./folds-fixtures";

type FoldsFixtureSummaries = Record<B0SummaryPeriod, B0BusinessSummary>;
type Flow = { amt: string; prev: string | null; count: number };
type Period = {
  meta: string; compWindow: string | null;
  dep: Flow; wd: Flow; net: { amt: string; prev: string | null };
  sale?: { amt: string; prev: string | null; orders: number; aov: string | null; refunds: string };
  reg?: { count: number; prev: number | null; fd: number; fp: number; cum: number };
  act?: { count: number | null; prev: number | null; available: boolean };
};
type Trend = { date: string; weekday: string; net: string; status: string };
type PendingItem = { title?: string; sub?: string; owner?: PendingRow["owner"]; href: string; failed?: boolean; name?: string; reason?: string };
type State = {
  loaded: string;
  /** failed 的一项是读取失败行：name 和 reason，按首页同样的写法和重试。 */
  pending: { items: PendingItem[]; fundSafety: string; emptyText: string };
  yesterday: { date: string; weekday: string; net: string; status: string; asOf: string; trend: Trend[]; activity: { name: string; from: string; to: string; day: number; days: number } | null } | null;
  yesterdayIssue?: HomeYesterdayIssue;
  business: Record<B0SummaryPeriod, Period>;
  current: { dev: { running: number; waiting: number; stopped: number; other: number; total: number }; withdrawProcessing: number; exchangeQueue: { depth: number; hours: number | null }; rewardPending: { people: number; items: number } };
};
type Variant = {
  base: string;
  state?: Partial<State>;
  authorities?: string[];
  b6Menu?: boolean;
  reserveError?: string;
  reserveAsOf?: string;
  separateStockReads?: boolean;
  deviceError?: string;
  promotionError?: string;
  initialFunnelRead?: boolean;
  fundError?: string;
  pendingLoading?: boolean;
};
type Root = { shell: { operator: string; phase: string }; states: Record<string, State>; variants: Record<string, Variant> };
const FX = HOME_FIXTURES as unknown as Root;

const PREVIEW_AUTHORITIES = [
  "finance_d1_read", "finance_d2_read", "finance_d3_read",
  "overview_b1_read", "overview_b2_read", "overview_b3_read", "overview_b5_read", "overview_b0_export",
  "emergency_j1_read", "risk_k4_read",
  "device_e4_read", "device_e5_read", "user_c1_read", "bi_l1_read", "bi_l2_read", "bi_l3_read",
  "finprod_g2_read", "growth_h8_read", "growth_promotion_read", "growth_h6_gift_read", "platform_a2_read", "service_m1_read",
];

const EXTRA_VARIANTS: Record<string, Variant> = {
  blocks3: {
    base: "data",
    authorities: PREVIEW_AUTHORITIES.filter((code) => code !== "overview_b1_read"),
  },
  blocks1: {
    base: "data",
    authorities: ["user_c1_read", "overview_b3_read"],
    b6Menu: false,
  },
  funnel: {
    base: "data",
    initialFunnelRead: true,
  },
  alert: {
    base: "data",
  },
  "fold-errors": {
    base: "data",
    fundError: "服务暂时不可用，请稍后重试。",
  },
  "reserve-outflow": { base: "data" },
  "kpi-denied": { base: "data" },
  "redemption-denied": { base: "data" },
  "kpi-error": { base: "data", reserveAsOf: "2026-12-07T13:04:00+08:00" },
  "funnel-empty": { base: "zero" },
  "kpi-unavailable": { base: "zero" },
  "guide-support": { base: "data", authorities: ["service_m1_read", "finance_d1_read"], b6Menu: false },
  "guide-j1": {
    base: "data",
    authorities: ["emergency_j1_read"],
    b6Menu: false,
    state: { pending: { ...FX.states.data.pending, items: [] } },
  },
  "reg-utc-day": {
    base: "data",
    authorities: ["user_c1_read", "emergency_j1_read"],
    b6Menu: false,
    state: { loaded: "01:00 加载（北京时间）" },
  },
  k4off: { base: "zero" },
  reserve0: { base: "data" },
  "reg-day1": { base: "zero", authorities: ["user_c1_read"], b6Menu: false },
  "biz-error": { base: "data", authorities: ["user_c1_read"], b6Menu: false },
  "pending-loading": {
    base: "data",
    pendingLoading: true,
    state: { pending: { ...FX.states.data.pending, items: FX.states.data.pending.items.slice(0, 4) } },
  },
  ...Object.fromEntries(
    ADMIN_SUPPORT_STATES.map((name) => [
      name,
      {
        base: "data",
        ...(name === "admin-loading" ? { pendingLoading: true } : {}),
      } satisfies Variant,
    ]),
  ),
};

const ALL_VARIANTS: Record<string, Variant> = { ...FX.variants, ...EXTRA_VARIANTS };
const STATES = [...Object.keys(FX.states), ...Object.keys(ALL_VARIANTS)];

function dataset(name: string): State {
  if (FX.states[name]) return FX.states[name];
  const variant = ALL_VARIANTS[name];
  return { ...FX.states[variant.base], ...variant.state } as State;
}

function fixtureUrl(source: string, state: string, base?: string) {
  return `/dev-preview/home/reads/${source}?${new URLSearchParams({ state, base: base ?? "" })}`;
}

function fixtureLoader<T>(url: string) {
  let attempt = 0;
  let pending: Promise<T> | undefined;
  return () => pending ??= fetch(`${url}&attempt=${++attempt}`, { cache: "no-store" })
    .then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new B0ReadError(result.message, response.status, result.code, result.message);
      return result.data;
    })
    .finally(() => { pending = undefined; });
}

const mmdd = (date: string) => (/^\d{4}-/.test(date) ? date.slice(5) : date);
function fixtureRead<T>(data: T, readAt: number, error: string | null, reload: () => void): Block<T> {
  return { data: error ? null : data, error, loading: false, readAt: error ? null : readAt, reload };
}

function businessData(state: State, period: B0SummaryPeriod, blocks: B0Blocks, summaries: FoldsFixtureSummaries, stateName: string): HomeBusinessData {
  const sample = summaries[period];
  if (stateName === "reg-utc-day") return homeBusinessData(sample, summaries.today, false);
  const b = state.business[period];
  const today = state.business.today;
  const { sale, act } = b;
  const { deposits, withdrawals, netDeposits, registrations } = sample.blocks;
  const firstDay = stateName === "reg-day1";
  const sharedMoney = ["midnight", "midnight-outflow", "outflow", "reserve-error-redline", "report-short-history"].includes(stateName);
  const reg = registrations && (firstDay || period === "all" || sharedMoney) ? {
    count: registrations.count, prev: registrations.previousCount, cum: registrations.cumulativeCount,
    fd: firstDay || sharedMoney ? registrations.firstDepositCount : b.reg?.fd ?? registrations.firstDepositCount,
    fp: firstDay || sharedMoney ? registrations.firstPurchaseCount : b.reg?.fp ?? registrations.firstPurchaseCount,
  } : b.reg;
  return {
    meta: firstDay ? `${mmdd(sample.range.from.slice(0, 10))} 00:00–${mmdd(sample.asOf.slice(0, 10))} ${sample.asOf.slice(11, 16)}` : b.meta,
    compareWindow: firstDay ? null : b.compWindow,
    weekSameAsToday: period === "week" && b.dep.amt === today.dep.amt && b.dep.count === today.dep.count,
    deposits: blocks.deposits ? {
      amount: sharedMoney ? deposits?.amountUsdt ?? null : b.dep.amt,
      previous: sharedMoney ? deposits?.previousAmountUsdt ?? null : b.dep.prev,
      count: sharedMoney ? Number(deposits?.breakdown?.count ?? 0) : b.dep.count,
    } : undefined,
    withdrawals: blocks.withdrawals ? {
      amount: sharedMoney ? withdrawals?.amountUsdt ?? null : b.wd.amt,
      previous: sharedMoney ? withdrawals?.previousAmountUsdt ?? null : b.wd.prev,
      count: sharedMoney ? Number(withdrawals?.breakdown?.count ?? 0) : b.wd.count,
    } : undefined,
    net: blocks.netDeposits ? {
      amount: sharedMoney ? netDeposits?.amountUsdt ?? null : b.net.amt,
      previous: sharedMoney ? netDeposits?.previousAmountUsdt ?? null : b.net.prev,
    } : undefined,
    sales: blocks.sales && sale ? {
      available: true, amount: sale.amt, previous: sale.prev,
      orders: blocks.salesDetail ? sale.orders : null, average: blocks.salesDetail ? sale.aov : null, refunds: blocks.salesDetail ? sale.refunds : null,
    } : undefined,
    registrations: blocks.newUsers && reg ? { count: reg.count, previous: reg.prev, firstDeposit: reg.fd, firstPurchase: reg.fp, cumulative: reg.cum } : undefined,
    active: blocks.activeUsers && act ? { available: act.available, count: act.count, previous: act.prev } : undefined,
  };
}

function yesterdayData(y: NonNullable<State["yesterday"]>): HomeYesterday {
  return {
    date: mmdd(y.date), year: /^\d{4}-/.test(y.date) ? y.date.slice(0, 4) : y.asOf.slice(0, 4), weekday: y.weekday, net: y.net, status: y.status === "partial" ? "partial" : "full", asOf: y.asOf,
    // 样本的走势是连续的日子、最后一天是昨天：和首页一样按日子放进 7 格，并给实际起止。
    trend: y.trend.map((t, index) => ({ date: mmdd(t.date), weekday: t.weekday, net: t.net, status: t.status === "partial" ? "partial" : "full", dayIndex: 7 - y.trend.length + index })),
    trendRange: y.trend.length ? { from: mmdd(y.trend[0].date), to: mmdd(y.trend[y.trend.length - 1].date) } : undefined,
    // 和首页一样：起或止不在今年时两头写完整日期（TX-26），今年取样本加载时间的年份。
    activity: y.activity && ([y.activity.from, y.activity.to].some((d) => /^\d{4}-/.test(d) && d.slice(0, 4) !== y.asOf.slice(0, 4))
      ? y.activity : { ...y.activity, from: mmdd(y.activity.from), to: mmdd(y.activity.to) }),
  };
}

export function HomePreview() {
  const query = useSearchParams();
  const requestedState = query.get("state") ?? "";
  const stateName = STATES.includes(requestedState) ? requestedState : "data";
  const todosParam = query.get("todos");
  const todosCount = todosParam !== null && /^[0-5]$/.test(todosParam) ? Number(todosParam) : null;
  const theme = query.get("theme") === "dark" ? "dark" : "light";
  useEffect(() => { document.documentElement.setAttribute("data-theme", theme); }, [theme]);
  return <PreviewSample key={`${stateName}:${todosCount ?? ""}`} stateName={stateName} todosCount={todosCount} />;
}

function PreviewSample({ stateName, todosCount }: { stateName: string; todosCount: number | null }) {
  const { period, setPeriod } = usePeriodChoice();
  const state = dataset(stateName);
  const variant = ALL_VARIANTS[stateName];
  const foldsData = foldsDataset(stateName, variant?.base);
  const authorities = variant?.authorities ?? PREVIEW_AUTHORITIES;
  const menuCodes = variant?.authorities ? menuCodesFromAuthorities(authorities) : CONSOLE_NAV.flatMap((domain) => domain.l2.map((item) => menuCodeForPage(item.id)));
  if (variant?.b6Menu !== false) menuCodes.push("B6");
  const role = "superadmin";
  const domains = variant?.authorities ? resolveVisibleDomains({ role, authorities, menuCodes }) : CONSOLE_NAV;
  const reach = (href: string, read = requiredReadAuthority(href)) => {
    const codes = typeof read === "string" ? [read] : read;
    return canAccessResolvedPath(domains, href.split(/[?#]/, 1)[0]) && (!codes || codes.some((code) => authorities.includes(code)));
  };
  const blocks = b0Blocks(authorities, role, reach(B0_SUPPORT_TODO_PATH), ["ALL"]);
  const polling = { supportPolling: blocks.support, j1Polling: blocks.j1 && reach("/emergency/kill-switch") };
  const canReadDailyReport = canReadHomeDailyReport(blocks.netDeposits, menuCodes);
  const showYesterday = canReadDailyReport && Boolean(state.yesterday || state.yesterdayIssue);
  const reportHref = canReadDailyReport && reach(DAILY_REPORT_PATH) ? DAILY_REPORT_PATH : undefined;
  const withdrawHref = blocks.withdrawals ? homeMetricHref("withdrawals", reach) : undefined;
  const reservePage = "/overview/dual-ledger";
  const canExport = role === "superadmin" && authorities.includes("overview_b0_export");
  const canShowBankReview = blocks.bankManualReview && Boolean(homeMetricHref("deposits", reach));
  const show = {
    deposits: blocks.deposits, withdrawals: blocks.withdrawals, sales: blocks.sales,
    newUsers: blocks.newUsers, activeUsers: blocks.activeUsers,
  };

  const todaySample = foldsData.summaries.today;
  const sampleDay = businessStamp(Date.parse(todaySample.asOf), todaySample.timezone).slice(0, 10);
  const previewTime = Date.parse(`${sampleDay}T${state.loaded.split(" ")[0]}:00+08:00`);
  const [readAt, setReadAt] = useState<number | null>(null);
  const [fundReadAt, setFundReadAt] = useState(previewTime);
  const [reserveReadAt, setReserveReadAt] = useState(() => variant?.reserveAsOf ? parseBusinessTime(variant.reserveAsOf) : previewTime);
  const [refreshKey, setRefreshKey] = useState(0);
  const showBusiness = blocks.moneyFlows || blocks.sales || blocks.newUsers || blocks.activeUsers;
  const [loaders] = useState(() => ({
    business: fixtureLoader<FoldsFixtureSummaries>(fixtureUrl("business", stateName, variant?.base)),
    kpi: fixtureLoader<B0Kpi[]>(fixtureUrl("kpi", stateName, variant?.base)),
    redemption: fixtureLoader<B0Redemption>(fixtureUrl("redemption", stateName, variant?.base)),
    funnel: (signal: AbortSignal) => fetch(fixtureUrl("funnel", stateName, variant?.base), { signal, cache: "no-store" }).then(readB3Dashboard),
  }));
  const business = useBlock(loaders.business, showBusiness, refreshKey);
  const kpiBlock = useBlock(loaders.kpi, blocks.kpi, refreshKey, true);
  const redemptionBlock = useBlock(loaders.redemption, blocks.redemption, refreshKey, true);
  const pageLoading = business.loading || kpiBlock.loading || redemptionBlock.loading;
  const anyRead = blocks.fund || blocks.netFlow || blocks.topup || business.data !== null || kpiBlock.data !== null || redemptionBlock.data !== null;
  useEffect(() => {
    if (!pageLoading) setReadAt((previous) => anyRead ? (previous === null ? previewTime : previous + 60_000) : null);
  }, [pageLoading, anyRead, previewTime]);
  const [recovered, setRecovered] = useState({ bank: false, devices: false, reserve: false, promotion: false, fund: false });
  const [adminRecovered, setAdminRecovered] = useState<AdminSupportPreviewRecovery>({ unassigned: false, severe: false, groups: false });
  const [adminBindingsRange, setAdminBindingsRange] = useState<SupportBindingsRange>(() => (stateName === "admin-30d" ? "30d" : "7d"));
  const recoverAdmin = (key: keyof AdminSupportPreviewRecovery) => {
    setAdminRecovered((current) => ({ ...current, [key]: true }));
  };
  const recover = (source: keyof typeof recovered) => {
    if (source === "fund" && blocks.fund) setFundReadAt((time) => time + 60_000);
    if (source === "reserve" && blocks.fund && blocks.coverDays) setReserveReadAt((time) => time + 60_000);
    setRecovered((current) => ({ ...current, [source]: true }));
  };
  const refresh = () => {
    setRefreshKey((key) => key + 1);
    if (blocks.fund) setFundReadAt((time) => time + 60_000);
    if (blocks.fund && blocks.coverDays) setReserveReadAt((time) => time + 60_000);
    if (!showBusiness && !blocks.kpi && !blocks.redemption) setReadAt((time) => time === null ? null : time + 60_000);
    setRecovered({ bank: true, devices: true, reserve: true, promotion: true, fund: true });
    setAdminRecovered({ unassigned: true, severe: true, groups: true });
  };
  const clock = readAt === null ? null : businessClock(readAt);
  const deviceError = !recovered.devices ? variant?.deviceError : undefined;
  const fundError = blocks.fund && !recovered.fund ? (variant?.fundError ?? null) : null;

  const pendingItems = todosCount === null
    ? state.pending.items
    : todosCount === 0
      ? []
      : FX.states.data.pending.items.slice(0, todosCount);
  const rows: (PendingRow | PendingFailure)[] = [];
  for (const [index, item] of pendingItems.entries()) {
    const path = item.href.split(/[?#]/, 1)[0];
    const key = String(index);
    if (path === "/finance/withdrawals" && !withdrawHref
      || path === "/platform/audit" && !(blocks.approvals && reach(path))
      || path === B0_SUPPORT_TODO_PATH && !blocks.support
      || path === "/devices/ops" && (!blocks.devices || deviceError)
      || path === B0_BANK_REVIEW_PATH && !canShowBankReview) continue;
    if (item.failed) {
      if (recovered.bank) rows.push({ key, title: `${item.name} 1 笔`, owner: "财务", href: item.href });
      else rows.push({ key, name: item.name!, reason: item.reason, onRetry: () => recover("bank") });
    } else {
      rows.push({ key, title: item.title!, sub: item.sub, owner: item.owner!, href: reach(item.href) ? item.href : undefined });
    }
  }
  if (blocks.devices && deviceError) rows.push({ key: "device", name: "设备数据", reason: deviceError, onRetry: () => recover("devices") });
  const adminSupportActive = isAdminSupportState(stateName);
  const finalRows = adminSupportActive
    ? insertAdminSupportPendingRows(
        rows,
        adminSupportPendingRows(buildAdminSupportPendingInput(stateName, adminRecovered, recoverAdmin)),
      )
    : rows;
  const adminSupportCardProps = adminSupportActive
    ? buildAdminSupportCardProps(stateName, adminBindingsRange, setAdminBindingsRange, adminRecovered, recoverAdmin)
    : null;
  const hasPendingSource = blocks.fund || blocks.devices || Boolean(withdrawHref) || blocks.approvals
    || polling.supportPolling || polling.j1Polling || canShowBankReview;
  const pendingLoading = Boolean(variant?.pendingLoading);
  const failures = finalRows.filter((row) => "onRetry" in row).length;
  const countUnknown = Boolean(deviceError);
  const reserveFailure = variant?.reserveError && !recovered.reserve ? { reason: variant.reserveError, onRetry: () => recover("reserve") } : undefined;

  const fundReady = blocks.fund && !fundError;
  const coverage = fundReady ? {
    ratio: foldsData.ledger.coverageRatio,
    redline: foldsData.ledger.redlinePct,
    healthy: foldsData.ledger.healthyPct,
    breached: foldsData.ledger.redlineBreached,
  } : null;
  const level = fundLevel(coverage, null);
  const pressure = pressureLevel(fundReady ? foldsData.ledger : null, fundReady ? foldsData.riskRadar : null);
  const riskAlert = (fundReady && availableGates(foldsData.riskRadar).some((gate) => !gate.on)) || pressure.worst !== "ok";
  const fundAlert = level !== "ok";
  const showFundLine = blocks.fund && !variant?.reserveError && !fundError && level === "ok";
  const fundClock = fundReady ? businessClock(fundReadAt) : null;
  const dueUsdt = Number(runwayForecast(foldsData.liquidity.runway).total);
  const dailyAverageDueUsdt = Number((dueUsdt / 7).toFixed(6));
  const reserveReady = blocks.fund && blocks.coverDays && !reserveFailure;
  const water = reserveReady ? {
    dailyAverageDueUsdt,
    reserveCoverDays: dailyAverageDueUsdt > 0 ? Number((foldsData.ledger.reserveUsd / dailyAverageDueUsdt).toFixed(2)) : 999,
  } : null;
  const noDue = reserveReady && dueUsdt === 0;
  // 和产品一致：确认没有到期时不下水位等级，用中性胶囊（TX-38）。
  const fundText = noDue ? "未来 7 天没有到期" : state.pending.fundSafety;
  const fund = showFundLine ? <HomeFund text={fundText} unknown={noDue} explain={
    <HomeFundExplain water={water} fundClock={fundClock} reserveClock={reserveReady ? businessClock(reserveReadAt) : null} />
  } /> : undefined;
  const statusLoading = business.loading && business.data === null;
  const withdrawGate = fundReady ? foldsData.riskRadar.gates.find((gate) => gate.dom === "withdraw") : undefined;
  const restoredReserve = fundReady && variant?.reserveError && recovered.reserve;
  const sentence = statusSentence({
    belowRedline: Boolean(coverage?.breached),
    tier: null,
    days: restoredReserve ? (dueUsdt === 0 ? "未来 7 天没有到期"
      : `可覆盖 ${coverDaysText(foldsData.ledger.reserveUsd / (dueUsdt / foldsData.liquidity.runway.length))}`) : null,
    advice: fundReady && level !== "ok" ? "建议收紧提现和奖励等支出设置" : null,
    urgentRows: finalRows.filter((row) => !("onRetry" in row) && row.tone === "danger").length,
    fundFailed: Boolean(fundError || reserveFailure),
    pressure: pressure.worst,
    withdrawClosed: withdrawGate?.on === false,
    withdrawUnset: Boolean(withdrawGate?.unset),
    withdrawRows: 0,
    belowHealthy: Boolean(coverage && coverage.ratio < coverage.healthy),
    pendingRows: finalRows.length - failures,
    riskFeedUnavailable: reach(B5_PATH, "overview_b5_read") && !blocks.fund,
    fundSafe: fundReady && level === "ok" && !reserveFailure,
    failed: [
      ...(business.error ? ["经营数据"] : []),
      ...finalRows.flatMap((row) => "onRetry" in row ? [row.name] : []),
    ],
    loading: statusLoading,
  });
  const showBanner = sentence.state === "danger"
    || (!statusLoading && (sentence.state === "warn" || sentence.state === "unknown" || Boolean(sentence.aboutRiskFeed)));

  const foldsRef = useRef<HTMLDivElement>(null);
  const riskAction = sentence.aboutRisk ? <HomeRiskLink foldsRef={foldsRef} /> : undefined;
  const briefAction = sentence.fundFailed
    ? <><Button onClick={fundError ? () => recover("fund") : reserveFailure?.onRetry}>重试</Button>{riskAction}</>
    : sentence.aboutSwitch && reach("/emergency/kill-switch")
      ? <Link className="rd-btn" data-variant="secondary" data-size="md" href="/emergency/kill-switch" prefetch={false}><span className="rd-btn-face">查看或恢复业务开关 →</span></Link>
      : sentence.aboutFund && reach(reservePage)
        ? <Link className="rd-btn" data-variant="secondary" data-size="md" href={reservePage} prefetch={false}><span className="rd-btn-face">查看资金与应付款总览 →</span></Link>
        : sentence.aboutRisk
          ? riskAction
          : sentence.aboutRiskFeed
            ? <Link className="rd-btn" data-variant="secondary" data-size="md" href={B5_FROM_HOME} prefetch={false}><span className="rd-btn-face">查看风险提醒 →</span></Link>
            : undefined;

  const showCurrent = blocks.devices || blocks.withdrawals || blocks.exchangeQueue || blocks.referralRewards || blocks.promotionRewards;
  const stockReadAt = readAt ?? previewTime;
  const otherStockReadAt = variant?.separateStockReads ? stockReadAt - 60_000 : stockReadAt;
  const servicePending = blocks.support ? 15 : 0;
  const c = state.current;

  const topupBlock = fixtureRead(foldsData.topup, stockReadAt, null, refresh);
  const showFolds = blocks.fund || blocks.netFlow || blocks.topup || blocks.redemption || blocks.withdrawals || blocks.funnel || blocks.newUsers || blocks.kpi;

  return (
    <div className="grid min-h-screen w-full" style={{ gridTemplateColumns: "var(--admin-sidebar-w) minmax(0, 1fr)", gridTemplateRows: "var(--admin-topbar-h) minmax(0, 1fr)", background: "var(--rd-bg)" }}>
      <div style={{ gridColumn: 1, gridRow: "1 / span 2", minWidth: 0, background: "var(--rd-side-bg)", boxShadow: "inset -1px 0 0 var(--rd-line)" }}>
        <div style={{ position: "sticky", top: 0, height: "100vh" }}>
          <Sidebar role={role} domains={domains} collapsed={false} expanded={["B"]} servicePending={servicePending} />
        </div>
      </div>
      <div style={{ gridColumn: 2, gridRow: 1, minWidth: 0 }}>
        <TopBar role={role} operator={FX.shell.operator} domains={domains} authorities={variant?.authorities ?? []} servicePending={servicePending} />
      </div>
      <main style={{ gridColumn: 2, gridRow: 2, minWidth: 0, padding: "var(--admin-gutter)" }}>
        <div className="content-shell">
          <RdPage className="cc hm-page">
            <PageHeader
              pageId="B0"
              title="今日概览"
              guideContent={getB0PageGuide(blocks, {
                pending: hasPendingSource,
                openPending: Boolean(finalRows[0] && !("onRetry" in finalRows[0]) && finalRows[0].href),
                reserveCsv: reach(reservePage) && authorities.includes("finance_d3_export"),
                exportFunds: canExport,
                switchPage: reach("/emergency/kill-switch"),
                withdrawalPage: Boolean(withdrawHref),
                allStockLinks: Boolean(homeMetricHref("devices", reach) && withdrawHref
                  && homeMetricHref("exchange", reach) && homeMetricHref("referral", reach) && homeMetricHref("promotion", reach)),
                ...polling,
                kpi: blocks.kpi && !kpiBlock.denied,
                support: isAdminSupportState(stateName) ? {
                  m1Read: true,
                  m3Read: stateName !== "admin-no-m3",
                  m6: true,
                  adminCard: true,
                  adminPending: stateName !== "admin-no-m3",
                } : undefined,
              })}
              actions={canExport && (
                <>
                  {!fundReady && <span className="rd-toolbar-note">{B0_EXPORT_READ_REQUIRED}</span>}
                  <Button icon={<Download size={15} aria-hidden />} disabledReason={fundReady ? undefined : B0_EXPORT_READ_REQUIRED}>导出资金数据</Button>
                </>
              )}
              meta={<HomeHeaderMeta phase={blocks.fund && fundReady ? FX.shell.phase : undefined} phaseHref={reach("/overview/rhythm") ? "/overview/rhythm" : undefined} clock={clock} zone="北京时间" polling={polling} refresh={<Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={pageLoading} onClick={refresh}>刷新</Button>} />}
            />
            {showBanner && (
              <HomeStatusBanner
                sentence={sentence}
                reserveFailure={sentence.fundFailed ? undefined : reserveFailure}
                action={briefAction}
              />
            )}
            <HomeBento
              pendingMode={finalRows.length || pendingLoading ? "busy" : hasPendingSource ? "calm" : "none"}
              business={showBusiness ? <HomeBusiness period={period} onPeriodChange={setPeriod} switchable data={business.data ? businessData(state, period, blocks, business.data, stateName) : null} loading={business.loading} error={business.error} onRetry={business.reload} show={show} reserveFlowsBelow={blocks.netFlow}
                hrefs={{ deposits: homeMetricHref("deposits", reach), withdrawals: withdrawHref, net: homeMetricHref("net", reach), sales: homeMetricHref("sales", reach), registrations: homeMetricHref("registrations", reach), active: homeMetricHref("active", reach) }} /> : undefined}
              pending={hasPendingSource ? <HomePending rows={finalRows} failures={failures} loading={pendingLoading} countUnknown={countUnknown} fund={fund} calmText={state.pending.emptyText} besideBrief={showYesterday} /> : undefined}
              yesterday={showYesterday ? <HomeYesterdayCard report={state.yesterday ? yesterdayData(state.yesterday) : null} issue={state.yesterdayIssue} href={reportHref} /> : undefined}
              current={showCurrent ? <HomeCurrent
                devices={blocks.devices ? fixtureRead({ total: c.dev.total, running: c.dev.running, waitingActivation: c.dev.waiting, stopped: c.dev.stopped }, stockReadAt, deviceError ?? null, () => recover("devices")) : null}
                withdrawProcessing={blocks.withdrawals ? fixtureRead(c.withdrawProcessing, otherStockReadAt, null, refresh) : null}
                exchange={blocks.exchangeQueue ? fixtureRead({ depth: c.exchangeQueue.depth, estimateHours: c.exchangeQueue.hours }, otherStockReadAt, null, refresh) : null}
                referral={blocks.referralRewards ? fixtureRead(c.rewardPending.people, otherStockReadAt, null, refresh) : null}
                promotion={blocks.promotionRewards ? fixtureRead(c.rewardPending.items, otherStockReadAt, recovered.promotion ? null : variant?.promotionError ?? null, () => recover("promotion")) : null}
                hrefs={{ devices: homeMetricHref("devices", reach), withdraw: homeSystemWithdrawalsHref(withdrawHref), exchange: homeMetricHref("exchange", reach), reward: homeMetricHref(blocks.referralRewards ? "referral" : "promotion", reach), promotion: homeMetricHref("promotion", reach) }}
              /> : undefined}
            />
            {adminSupportCardProps && <AdminSupportCard {...adminSupportCardProps} />}
            {showFolds && (
              <div className="fz" ref={foldsRef}>
                {blocks.fund && (
                  <FundFold
                    ledger={fundReady ? foldsData.ledger : null}
                    liquidity={fundReady ? foldsData.liquidity : null}
                    error={fundError}
                    retrying={false}
                    onRetry={() => recover("fund")}
                    alert={fundAlert}
                    level={level}
                    clock={fundClock}
                    reach={reach}
                    linkInBrief={sentence.aboutFund}
                  />
                )}
                {blocks.fund && (
                  <RiskFold
                    ledger={fundReady ? foldsData.ledger : null}
                    risk={fundReady ? foldsData.riskRadar : null}
                    error={fundError}
                    retrying={false}
                    onRetry={() => recover("fund")}
                    alert={riskAlert}
                    reach={reach}
                    linkInBrief={sentence.aboutSwitch}
                  />
                )}
                {(blocks.netFlow || blocks.topup || blocks.redemption || blocks.withdrawals) && (
                  <FlowFold
                    blocks={blocks}
                    history={foldsData.history}
                    historyError={null}
                    historyRetrying={false}
                    onRetryHistory={refresh}
                    period={period}
                    summary={business.data?.[period] ?? null}
                    summaryError={business.error}
                    summaryLoading={business.loading}
                    onRetrySummary={business.reload}
                    inTransitSnapshot={business.data?.today.blocks.withdrawals?.inTransit ?? null}
                    topup={topupBlock}
                    redemption={redemptionBlock}
                    netFlow24h={fundReady ? foldsData.ledger.netFlow24hUsd : null}
                    reach={reach}
                  />
                )}
                {(blocks.funnel || blocks.newUsers) && (
                  <FunnelFold
                    funnel={blocks.funnel}
                    newUsers={blocks.newUsers}
                    period={period}
                    registrationSummary={business.data?.[period === "today" ? "month" : period] ?? null}
                    businessError={business.error}
                    businessLoading={business.loading}
                    onRetryBusiness={business.reload}
                    reach={reach}
                    refreshKey={refreshKey}
                    initialFunnel={variant?.initialFunnelRead ? foldsData.funnel : undefined}
                    loadFunnel={loaders.funnel}
                  />
                )}
                {blocks.kpi && <KpiFold kpis={kpiBlock} reach={reach} />}
              </div>
            )}
          </RdPage>
        </div>
      </main>
    </div>
  );
}
