"use client";

/**
 * 今日概览首屏的开发预览：用设计稿样本（fixtures.ts）渲染首页四块，供和设计稿同宽截图对比。
 * 只在开发环境出现（page.tsx 在生产 notFound，外壳在 shell-switch.tsx 只对开发环境放行这条路径）。
 * 网址参数：?state=data|zero|outflow|noreport|midnight|report-unpublished|deposit-only|withdraw-only|edges &period=today|week|month|all &theme=light|dark。
 */
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeftRight, Download, RefreshCw, ShieldCheck, Target, Users, Wallet } from "lucide-react";
import { Button, Explain, Fold, PageHeader, RdPage } from "@/app/components/rd";
import { Sidebar } from "@/app/components/shell/sidebar";
import { TopBar } from "@/app/components/shell/topbar";
import { canReadHomeDailyReport } from "@/lib/admin/b0-access";
import { CONSOLE_NAV } from "@/lib/nav/console-nav";
import type { B0SummaryPeriod } from "@/lib/admin/b0-client";
import { HomeBento, HomeBusiness, HomeCurrent, HomeFund, HomePending, HomeYesterdayCard, type HomeBusinessData, type HomeYesterday } from "@/app/_console/command-center/home";
import { FUND_EXPLAIN, HomeHeaderMeta } from "@/app/_console/command-center/home-header";
import type { PendingRow } from "@/app/_console/command-center/pending";
import type { Block } from "@/app/_console/command-center/use-block";
import { HOME_METRIC_TARGETS } from "@/app/_console/command-center/home-links";
import type { PendingFailure } from "@/app/_console/command-center/pending";
import { HOME_FIXTURES } from "./fixtures";

type Flow = { amt: string; prev: string | null; count: number };
type Period = {
  meta: string; compWindow: string | null;
  dep: Flow; wd: Flow; net: { amt: string; prev: string | null };
  sale: { amt: string; prev: string | null; orders: number; aov: string | null; refunds: string };
  reg: { count: number; prev: number | null; fd: number; fp: number; cum: number };
  act: { count: number | null; prev: number | null; available: boolean };
};
type Trend = { date: string; weekday: string; net: string; status: string };
type State = {
  loaded: string;
  /** failed 的一项是读取失败行：name 和 reason，按首页同样的写法和重试。 */
  pending: { items: { title?: string; sub?: string; owner?: string; href?: string; failed?: boolean; name?: string; reason?: string }[]; fundSafety: string; emptyText: string };
  yesterday: { date: string; weekday: string; net: string; status: string; asOf: string; trend: Trend[]; activity: { name: string; from: string; to: string; day: number; days: number } | null } | null;
  business: Record<B0SummaryPeriod, Period>;
  current: { dev: { running: number; waiting: number; stopped: number; other: number; total: number }; withdrawProcessing: number; exchangeQueue: { depth: number; hours: number | null }; rewardPending: { people: number; items: number } };
};
type Variant = {
  base: string;
  state?: Partial<State>;
  access: { finance_d1_read: boolean; finance_d2_read: boolean; supportScopedReader: boolean; b6Menu: boolean };
  reportPageReachable?: boolean;
};
type Root = { shell: { operator: string; phase: string }; states: Record<string, State>; variants: Record<string, Variant> };
const FX = HOME_FIXTURES as unknown as Root;

const STATES = ["data", "zero", "outflow", "noreport", "midnight", "report-unpublished", "deposit-only", "withdraw-only", "edges"] as const;
const PERIOD_KEYS: readonly B0SummaryPeriod[] = ["today", "week", "month", "all"];

function dataset(name: string): State {
  if (name === "deposit-only" || name === "withdraw-only") return FX.states.data;
  if (FX.states[name]) return FX.states[name];
  const variant = FX.variants[name];
  return { ...FX.states[variant.base], ...variant.state } as State;
}
const mmdd = (date: string) => (/^\d{4}-/.test(date) ? date.slice(5) : date);
const ready = <T,>(data: T): Block<T> => ({ data, error: null, loading: false, reload: () => undefined });

function businessData(state: State, period: B0SummaryPeriod): HomeBusinessData {
  const b = state.business[period];
  const today = state.business.today;
  return {
    meta: b.meta,
    compareWindow: b.compWindow,
    weekSameAsToday: period === "week" && b.dep.amt === today.dep.amt && b.dep.count === today.dep.count,
    deposits: { amount: b.dep.amt, previous: b.dep.prev, count: b.dep.count },
    withdrawals: { amount: b.wd.amt, previous: b.wd.prev, count: b.wd.count },
    net: { amount: b.net.amt, previous: b.net.prev },
    sales: { available: true, amount: b.sale.amt, previous: b.sale.prev, orders: b.sale.orders, average: b.sale.aov, refunds: b.sale.refunds },
    registrations: { count: b.reg.count, previous: b.reg.prev, firstDeposit: b.reg.fd, firstPurchase: b.reg.fp, cumulative: b.reg.cum },
    active: { available: b.act.available, count: b.act.count, previous: b.act.prev },
  };
}

function yesterdayData(y: NonNullable<State["yesterday"]>): HomeYesterday {
  return {
    date: mmdd(y.date), weekday: y.weekday, net: y.net, status: y.status === "partial" ? "partial" : "full", asOf: y.asOf,
    // 样本的走势是连续的日子、最后一天是昨天：和首页一样按日子放进 7 格，并给实际起止。
    trend: y.trend.map((t, index) => ({ date: mmdd(t.date), weekday: t.weekday, net: t.net, status: t.status === "partial" ? "partial" : "full", dayIndex: 7 - y.trend.length + index })),
    trendRange: y.trend.length ? { from: mmdd(y.trend[0].date), to: mmdd(y.trend[y.trend.length - 1].date) } : undefined,
    // 和首页一样：起或止不在今年时两头写完整日期（TX-26），今年取样本加载时间的年份。
    activity: y.activity && ([y.activity.from, y.activity.to].some((d) => /^\d{4}-/.test(d) && d.slice(0, 4) !== y.asOf.slice(0, 4))
      ? y.activity : { ...y.activity, from: mmdd(y.activity.from), to: mmdd(y.activity.to) }),
  };
}

const PREVIEW_DOMAINS = CONSOLE_NAV;

export function HomePreview() {
  const query = useSearchParams();
  const stateName = (STATES as readonly string[]).includes(query.get("state") ?? "") ? query.get("state")! : "data";
  const [period, setPeriod] = useState<B0SummaryPeriod>(() => (PERIOD_KEYS as readonly string[]).includes(query.get("period") ?? "") ? query.get("period") as B0SummaryPeriod : "today");
  const theme = query.get("theme") === "dark" ? "dark" : "light";
  useEffect(() => { document.documentElement.setAttribute("data-theme", theme); }, [theme]);

  const state = useMemo(() => dataset(stateName), [stateName]);
  const variant = FX.variants[stateName];
  const access = variant?.access;
  const canReadDailyReport = !access || canReadHomeDailyReport(
    access.finance_d1_read && access.finance_d2_read && !access.supportScopedReader,
    access.b6Menu ? ["B6"] : [],
  );
  const reportHref = variant?.reportPageReachable === false ? undefined : "/overview/daily-report?month=2026-12";
  const show = {
    deposits: stateName !== "withdraw-only",
    withdrawals: stateName !== "deposit-only",
    sales: true, newUsers: true, activeUsers: true,
  };
  const clock = state.loaded.split(" ")[0];
  const rows: (PendingRow | PendingFailure)[] = state.pending.items.map((item, index) => item.failed
    ? { key: String(index), name: item.name!, reason: item.reason, onRetry: () => undefined }
    : { key: String(index), title: item.title!, sub: item.sub, owner: item.owner as PendingRow["owner"], href: item.href });
  const failures = state.pending.items.filter((item) => item.failed).length;
  const fund = <HomeFund text={state.pending.fundSafety} explain={FUND_EXPLAIN} />;
  const c = state.current;

  return (
    <div className="grid h-screen w-screen overflow-clip" style={{ gridTemplateColumns: "var(--admin-sidebar-w) 1fr", gridTemplateRows: "var(--admin-topbar-h) minmax(0, 1fr)", background: "var(--rd-bg)" }}>
      <div style={{ gridColumn: 1, gridRow: "1 / span 2", minWidth: 0 }}>
        <Sidebar role="superadmin" domains={PREVIEW_DOMAINS} collapsed={false} expanded={["B"]} servicePending={15} />
      </div>
      <div style={{ gridColumn: 2, gridRow: 1, minWidth: 0 }}>
        <TopBar role="superadmin" operator={FX.shell.operator} domains={PREVIEW_DOMAINS} authorities={[]} servicePending={15} />
      </div>
      <main style={{ gridColumn: 2, gridRow: 2, minWidth: 0, overflowY: "auto", padding: "var(--admin-gutter)" }}>
        <div className="content-shell">
          <RdPage className="cc hm-page">
            <PageHeader
              pageId="B0"
              title="今日概览"
              actions={<Button icon={<Download size={15} aria-hidden />}>导出资金数据</Button>}
              meta={<HomeHeaderMeta phase={FX.shell.phase} phaseHref="/overview/rhythm" clock={clock} zone="北京时间" refresh={<Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />}>刷新</Button>} />}
            />
            <HomeBento
              pendingMode={rows.length ? "busy" : "calm"}
              business={<HomeBusiness period={period} onPeriodChange={setPeriod} switchable data={businessData(state, period)} loading={false} error={null} onRetry={() => undefined} show={show} reserveFlowsBelow
                hrefs={{ deposits: HOME_METRIC_TARGETS.deposits.path, withdrawals: HOME_METRIC_TARGETS.withdrawals.path, net: HOME_METRIC_TARGETS.net.path, sales: HOME_METRIC_TARGETS.sales.path, registrations: HOME_METRIC_TARGETS.registrations.path, active: HOME_METRIC_TARGETS.active.path }} />}
              pending={<HomePending rows={rows} failures={failures} loading={false} fund={fund} calmText={state.pending.emptyText} />}
              yesterday={canReadDailyReport && state.yesterday ? <HomeYesterdayCard report={yesterdayData(state.yesterday)} href={reportHref} /> : undefined}
              current={<HomeCurrent
                clock={clock}
                devices={ready({ total: c.dev.total, running: c.dev.running, waitingActivation: c.dev.waiting, stopped: c.dev.stopped })}
                withdrawProcessing={ready(c.withdrawProcessing)}
                exchange={ready({ depth: c.exchangeQueue.depth, estimateHours: c.exchangeQueue.hours })}
                referral={ready(c.rewardPending.people)}
                promotion={ready(c.rewardPending.items)}
                hrefs={{ devices: "/devices/ops", withdraw: "/finance/withdrawals", exchange: "/finance-products/exchange", reward: "/growth/referral-rewards", promotion: HOME_METRIC_TARGETS.promotion.path }}
              />}
            />
            <div className="cc-folds">
              <Fold icon={Wallet} title="资金明细" summary="储备多于应付款，未来 7 天有到期"><span /></Fold>
              <Fold icon={ShieldCheck} title="风险与开关" summary="5 个业务都开着，没有异常账户"><span /></Fold>
              <Fold icon={ArrowLeftRight} title="资金进出" summary="近 8 天流入多于流出"><span /></Fold>
              <Fold icon={Users} title="用户与转化" summary="点开看注册到提现各步人数"><span /></Fold>
              <Fold icon={Target} title="关键指标" summary="点开看哪些目标没达到"><span /></Fold>
            </div>
          </RdPage>
        </div>
      </main>
    </div>
  );
}
