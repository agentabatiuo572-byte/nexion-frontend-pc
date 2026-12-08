"use client";

/**
 * 今日概览首屏四块（v3 设计稿 home-v3.html，用户 2026-12-08 选定）：经营数据（唯一焦点）、待处理、当前存量、昨日日报。
 * 这里只管样子：数据由首页（page.tsx）从现有读取里接进来，开发预览（/dev-preview/home）用设计稿样本接进来，两边同一套组件。
 * 金额按接口给的十进制原文：显示取两位，悬停和读屏给全值（TX-19/20）；非零小额写「小于 0.01」。
 * 时段流水（经营数据）和当前存量物理分开（DESIGN-CORE 红线 2）；存量写「当前」和加载时刻，不写实时（ST-48）。
 */
import "./home.css";
import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight, CircleCheck, Headset, ListChecks, Server, ShieldAlert, ShieldCheck, Stamp, Wallet, type LucideIcon } from "lucide-react";
import { BlockState, Conclusion, Explain, InlineRetry, Segments } from "@/app/components/rd";
import type { B0SummaryPeriod } from "@/lib/admin/b0-client";
import { absoluteUnitsText, decimalValues, moneyDisplayParts } from "@/lib/admin/b0-decimal";
import { businessClock, businessStamp } from "@/lib/admin/business-time";
import type { HomeYesterday } from "@/lib/admin/daily-report-client";
import { amountDisplay, fmtNum } from "@/lib/format";
import { HOME_METRIC_TARGETS } from "./home-links";
import { PERIODS } from "./period";
import type { PendingFailure, PendingRow } from "./pending";
import type { StatusSentence } from "./status";
import type { Block } from "./use-block";

export type { HomeYesterday } from "@/lib/admin/daily-report-client";

export function HomeStatusBanner({ sentence, action, reserveFailure }: {
  sentence: StatusSentence;
  action?: ReactNode;
  /** 红线已确认、储备读取失败：可覆盖天数本该写在这句话里，读不到就在第二行写原因和只重读储备的重试（ST-34/35/40）。 */
  reserveFailure?: { reason: string; onRetry: () => void };
}) {
  const failure = reserveFailure && (
    <span className="hm-brief-fail">可覆盖天数加载失败 · {restReason(reserveFailure.reason)}<InlineRetry aria-label="重试读取可覆盖天数" onRetry={reserveFailure.onRetry} /></span>
  );
  return (
    <section className="rd-panel cc-brief" aria-label="今天的状况">
      <Conclusion
        state={sentence.state}
        strong={sentence.strong}
        lead
        icon={sentence.state === "neutral" ? ListChecks : sentence.aboutFund ? ShieldAlert : undefined}
        hint={failure ? <>{sentence.hint && <span className="hm-brief-hint">{sentence.hint}</span>}{failure}</> : sentence.hint}
        explain={sentence.explain}
        action={action}
      >
        {sentence.text}
      </Conclusion>
    </section>
  );
}

/* ---------- 数字 ---------- */

type NumSize = "hero" | "sub" | "title" | "kpi";

/** 全值：千分位、不舍入，负号用 −。 */
const fullMoney = (raw: string, signed?: boolean) => {
  const text = amountDisplay(raw);
  return text.startsWith("-") ? `−${text.slice(1)}` : `${signed && text !== "0" ? "+" : ""}${text}`;
};

export function Money({ raw, unit = "USDT", size, signed, flat }: { raw: string; unit?: string; size?: NumSize; signed?: boolean; flat?: boolean }) {
  const parts = moneyDisplayParts(raw);
  const full = `${fullMoney(raw, signed)}${unit ? ` ${unit}` : ""}`;
  const sign = parts.sign === "-" ? "−" : signed ? parts.sign : "";
  let body: ReactNode;
  if (!parts.sign) body = "0";
  else if (parts.small) body = <span className="hm-lt">{parts.sign === "-" ? "大于 -0.01" : "小于 0.01"}</span>;
  else body = <>{sign}{parts.whole}<span className="hm-d">.{parts.fraction}</span></>;
  return (
    <span className="hm-num" data-size={size} data-sign={signed ? (parts.sign === "+" ? "pos" : parts.sign === "-" ? "neg" : undefined) : undefined}
      data-zero={!parts.sign ? "" : undefined} data-flat={flat ? "" : undefined} title={full} role="img" aria-label={full}>
      <span className="hm-i" aria-hidden>{body}</span>{unit && <span className="hm-u" aria-hidden>{unit}</span>}
    </span>
  );
}

function Count({ n, unit, size }: { n: number; unit?: string; size?: NumSize }) {
  return <span className="hm-num" data-size={size} data-zero={n === 0 ? "" : undefined}><span className="hm-i">{fmtNum(n)}</span>{unit && <span className="hm-u">{unit}</span>}</span>;
}

/** 涨跌：只和上一期同一时刻比；「全部」不比；上期为 0 不算百分比；两期都 0 写持平；上期算不出写明。中性色（红线 3）。 */
function Delta({ cur, prev, prevLabel, unit, unavailable }: { cur: number | string | null; prev: number | string | null; prevLabel: string | null; unit: string; unavailable?: string }) {
  if (!prevLabel) return null;
  if (cur === null || prev === null) {
    return <span className="hm-delta" data-flat="" title={unavailable ?? `${prevLabel}算不出，没有可比的数`}>无可比数据</span>;
  }
  const { previousUnits, difference } = decimalValues(cur, prev);
  const title = `${prevLabel} ${typeof prev === "string" ? fullMoney(prev) : fmtNum(prev)} ${unit}`;
  if (difference === BigInt(0)) return <span className="hm-delta" data-flat="" title={title}>持平</span>;
  if (previousUnits === BigInt(0)) return <span className="hm-delta" data-flat="" title={title}>{prevLabel}为 0</span>;
  const baseline = previousUnits < 0 ? -previousUnits : previousUnits;
  const distance = difference < 0 ? -difference : difference;
  const scaled = distance * BigInt(1000);
  if (scaled < baseline) return <span className="hm-delta" data-flat="" title={title}>{difference > 0 ? "增加" : "减少"}不足 0.1%</span>;
  const tenths = (scaled * BigInt(2) + baseline) / (BigInt(2) * baseline);
  return <span className="hm-delta" title={title}>{difference > 0 ? "+" : "−"}{absoluteUnitsText(tenths, 1)}%</span>;
}

/** 读不到的一项：常显一句原因（和待处理余项同一规则）和重试，不当 0（ST-34/35）。 */
function Unread({ name, block }: { name: string; block: Block<unknown> }) {
  return block.error
    ? <span className="hm-unread">{name}加载失败 · {restReason(block.error)}<InlineRetry aria-label={`重试读取${name}`} onRetry={block.reload} /></span>
    : <>正在加载…</>;
}

/**
 * 指标名做文字链接（CP-30）：目标可达才可点，悬停下划线；读屏名是看得见的指标名加 home-links 的去处。目标不可达时是普通文字（X03）。
 * 只包名字，计数、问号和重试都在链接外面。
 */
function MetricLink({ name, href, target }: { name: string; href?: string; target: keyof typeof HOME_METRIC_TARGETS }) {
  return href ? <Link className="hm-mlink" href={href} prefetch={false} aria-label={`${name}，${HOME_METRIC_TARGETS[target].label}`}>{name}</Link> : <>{name}</>;
}

/* ---------- 经营数据（唯一焦点） ---------- */

export type HomeMoneyFlow = { amount: string | null; previous: string | null; previousUnavailable?: string; count: number | null };
/** 首屏要的经营数据。某一块是 undefined：账号有这一项的卡，但后端这一期没给，按没有查看权限写，不当 0。 */
export type HomeBusinessData = {
  /** 时段说明：起止和时区，由接口的 range、asOf 写成。 */
  meta: string;
  /** 这次比的是哪一段，写进问号；「全部」为 null。 */
  compareWindow: string | null;
  /** 上月较短、已越过可比长度时，问号写明实际停止时刻。 */
  comparisonEndsAtMonthEnd?: boolean;
  /** 今天是周一、本周和今日相同时为 true（首页按两期 range.from 相同判断）。 */
  weekSameAsToday?: boolean;
  deposits?: HomeMoneyFlow;
  withdrawals?: HomeMoneyFlow;
  net?: { amount: string | null; previous: string | null; previousUnavailable?: string };
  sales?: { available: boolean; amount: string | null; previous: string | null; reason?: string; previousUnavailable?: string; orders: number | null; average: string | null; refunds: string | null };
  registrations?: { count: number; previous: number | null; firstDeposit: number; firstPurchase: number; cumulative: number };
  active?: { available: boolean; count: number | null; previous: number | null };
};

/** 刻度：约 3 格，取 1/2/2.5/5 的整步长，刻度包住最大值（ST-70）。 */
function scaleOf(max: number) {
  if (max <= 0) return null;
  const raw = max / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * pow).find((s) => s >= raw)!;
  return { top: Math.ceil(max / step) * step, step };
}
const tickLabel = (value: number) => value === 0 ? "0" : value >= 1e4 ? `${Number.isInteger(value / 1e4) ? fmtNum(value / 1e4) : (value / 1e4).toFixed(1)} 万` : fmtNum(value);

function FlowRow({ label, extra, flow, color, pct, gap, prevLabel, href, target }: { label: string; extra: string; flow: HomeMoneyFlow; color: string; pct: number; gap: { from: number; to: number; tone: "pos" | "neg"; value: number } | null; prevLabel: string | null; href?: string; target: "deposits" | "withdrawals" }) {
  const value = Number(flow.amount ?? 0);
  return (
    <div className="hm-fl">
      <div className="hm-fl-top">
        <span className="hm-fl-k"><i className="hm-sq" style={{ background: `var(${color})` }} /><MetricLink name={label} href={href} target={target} /><span className="hm-fl-c">{extra}</span></span>
        <span className="hm-fl-v">
          {flow.amount === null ? <span className="hm-delta" data-flat="">算不出</span> : <Money raw={flow.amount} size="kpi" />}
          <Delta cur={flow.amount} prev={flow.previous} prevLabel={prevLabel} unit="USDT" unavailable={flow.previousUnavailable} />
        </span>
      </div>
      <div className="hm-track" data-track="">
        {value > 0 && <i className="hm-fill" data-seg-value={value} aria-label={`${label} ${fullMoney(flow.amount!)} USDT`} style={{ width: `${pct.toFixed(2)}%`, background: `var(${color})` }} />}
        {gap && <i className="hm-gap" data-tone={gap.tone} data-seg-value={gap.value} title="差额即净入金" style={{ left: `${gap.from.toFixed(2)}%`, width: `${(gap.to - gap.from).toFixed(2)}%` }} />}
      </div>
    </div>
  );
}

const DENIED = <>没有查看权限<Explain label="为什么没有" content="你的账号没有这一项的查看权限。需要看，请管理员在「运营账号与权限」里开通。" /></>;

export function HomeBusiness({ period, onPeriodChange, switchable, data, loading, error, onRetry, show, reserveFlowsBelow, hrefs = {} }: {
  period: B0SummaryPeriod;
  onPeriodChange: (period: B0SummaryPeriod) => void;
  switchable: boolean;
  data: HomeBusinessData | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  /** 账号能看哪几项（合同第 1 条）。只有入金或只有提现时只画那一条，不画净入金和差额段。 */
  show: { deposits: boolean; withdrawals: boolean; sales: boolean; newUsers: boolean; activeUsers: boolean };
  /** 有 overview_b2_read：问号里指路「资金进出」里的储备账净流入。 */
  reserveFlowsBelow: boolean;
  /** 指标名的去处（home-links）；目标不可达的不传，名字是普通文字。 */
  hrefs?: Partial<Record<"deposits" | "withdrawals" | "net" | "sales" | "registrations" | "active", string>>;
}) {
  const { word, previous } = PERIODS.find((item) => item.value === period)!;
  const prevLabel = !data?.compareWindow ? null : data.comparisonEndsAtMonthEnd ? "上月" : previous;
  const both = show.deposits && show.withdrawals;
  const dep = data?.deposits;
  const wd = data?.withdrawals;
  const net = both ? data?.net : undefined;
  const depV = Number(dep?.amount ?? 0);
  const wdV = Number(wd?.amount ?? 0);
  const netV = Number(net?.amount ?? 0);
  const tone = !net || net.amount === null ? "zero" : netV > 0 ? "pos" : netV < 0 ? "neg" : "zero";
  const comparisonMeta = prevLabel ? ` · 涨跌比${prevLabel}` : period === "all" ? " · 累计，不对比" : "";
  const meta = data ? `${data.meta}${comparisonMeta}${period === "week" && data.weekSameAsToday ? " · 今天周一，本周即今日" : ""}` : null;
  const explain = (
    <>
      <p>今日、本周、本月从这一期第一天 0 点算到现在，{data?.comparisonEndsAtMonthEnd ? "和上月比" : "和上一期同样长的一段比"}{data?.compareWindow ? `，这次比的是 ${data.compareWindow}` : ""}{data?.comparisonEndsAtMonthEnd ? "；上月没有这么多天，比到上月月末为止" : ""}。只写涨跌，不分好坏。上一期为 0 时写「为 0」，不算百分比；上一期算不出时写「无可比数据」，不当 0。</p>
      <p>「全部」从统计起点算到最近一次按天汇总，不对比。测试账号都不算。</p>
      {both && <p>净入金是入金总额减提现总额，不算储备流入，也不等于银行现金净变化{reserveFlowsBelow ? "。储备账的净流入在下面「资金进出」里" : ""}。</p>}
    </>
  );

  let heroSub: ReactNode = null;
  let heroSubTitle: string | undefined;
  /** 两句并排时允许在逗号处换行，每句自己不断开。 */
  let heroSubWrap = false;
  if (net && dep && wd) {
    const noFlows = dep.amount !== null && wd.amount !== null && amountDisplay(dep.amount) === "0" && amountDisplay(wd.amount) === "0";
    if (!prevLabel) heroSub = noFlows ? `${word}没有入金和提现` : "入金总额减提现总额";
    else if (net.previous === null || net.amount === null) {
      heroSub = `${prevLabel}算不出，无可比数据`;
      heroSubTitle = net.previousUnavailable;
    } else {
      const { difference, previousUnits, scale } = decimalValues(net.amount, net.previous);
      if (difference === BigInt(0)) {
        // 入金和提现都为 0：「持平」和「没有入金和提现」一起常显，不只放在悬停里。
        heroSub = noFlows ? <><span>{word}没有入金和提现</span>，<span>和{prevLabel}持平</span></> : `和${prevLabel}持平`;
        heroSubWrap = noFlows;
      } else if (previousUnits === BigInt(0)) {
        heroSub = `${prevLabel}为 0`;
      } else {
        heroSub = <>比{prevLabel}{difference > 0 ? "多 " : "少 "}<b><Money raw={absoluteUnitsText(difference, scale)} flat /></b></>;
      }
    }
  }

  const flowRows: ReactNode[] = [];
  let axis: ReactNode = null;
  if (data && (show.deposits || show.withdrawals)) {
    const scale = scaleOf(Math.max(show.deposits ? depV : 0, show.withdrawals ? wdV : 0));
    const pct = (v: number) => (scale ? v / scale.top * 100 : 0);
    const gapIn = net && netV < 0 && scale ? { from: pct(depV), to: pct(wdV), tone: "neg" as const, value: -netV } : null;
    const gapOut = net && netV > 0 && scale ? { from: pct(wdV), to: pct(depV), tone: "pos" as const, value: netV } : null;
    if (show.deposits) flowRows.push(dep
      ? <FlowRow key="dep" label="入金总额" extra={dep.count === null ? "" : `${fmtNum(dep.count)} 笔`} flow={dep} color="--rd-chart-2" pct={pct(depV)} gap={gapIn} prevLabel={prevLabel} href={hrefs.deposits} target="deposits" />
      : <div key="dep" className="hm-fl-top"><span className="hm-fl-k"><MetricLink name="入金总额" href={hrefs.deposits} target="deposits" /></span><span className="hm-fl-c">{DENIED}</span></div>);
    if (show.withdrawals) flowRows.push(wd
      ? <FlowRow key="wd" label="提现总额" extra={wd.count === null ? "" : `已完成 ${fmtNum(wd.count)} 笔`} flow={wd} color="--rd-chart-4" pct={pct(wdV)} gap={gapOut} prevLabel={prevLabel} href={hrefs.withdrawals} target="withdrawals" />
      : <div key="wd" className="hm-fl-top"><span className="hm-fl-k"><MetricLink name="提现总额" href={hrefs.withdrawals} target="withdrawals" /></span><span className="hm-fl-c">{DENIED}</span></div>);
    if (scale) {
      const ticks: number[] = [];
      for (let x = 0; x <= scale.top + 1e-9; x += scale.step) ticks.push(x);
      axis = <div className="hm-axis" aria-hidden>{ticks.map((x) => <span key={x} style={{ left: `${(x / scale.top * 100).toFixed(2)}%` }}>{tickLabel(x)}</span>)}</div>;
    }
  }

  const sale = data?.sales;
  const reg = data?.registrations;
  const act = data?.active;
  const cells: ReactNode[] = [];
  if (show.sales && data) cells.push(
    <div key="sale" className="hm-cell">
      <div className="hm-ck"><MetricLink name="销售额" href={hrefs.sales} target="sales" /></div>
      {!sale ? <p className="hm-cnote">{DENIED}</p> : (
        <>
          <div className="hm-cv">
            {sale.available && sale.amount !== null ? <Money raw={sale.amount} size="title" /> : <span className="hm-num" data-size="title" data-zero=""><span className="hm-i">—</span></span>}
            {sale.available ? <Delta cur={sale.amount} prev={sale.previous} prevLabel={prevLabel} unit="USDT" unavailable={sale.previousUnavailable} /> : <span className="hm-delta" data-flat="" title={sale.reason}>暂时算不出</span>}
          </div>
          {sale.available && sale.orders === 0 && sale.refunds !== null && amountDisplay(sale.refunds) === "0"
            ? <p className="hm-cnote">{word}还没有成交</p>
            : sale.orders !== null && (
              <dl className="hm-kv">
                <div><dt>订单</dt><dd>{sale.orders === null ? "—" : `${fmtNum(sale.orders)} 单`}</dd></div>
                <div><dt>客单价</dt><dd data-na={sale.average === null ? "" : undefined}>{sale.average === null ? "没有有效订单" : <Money raw={sale.average} flat />}</dd></div>
                <div><dt>已扣退款</dt><dd>{sale.refunds === null ? "—" : <Money raw={sale.refunds} flat />}</dd></div>
              </dl>
            )}
        </>
      )}
    </div>,
  );
  if (show.newUsers && data) cells.push(
    <div key="reg" className="hm-cell">
      <div className="hm-ck"><MetricLink name={period === "all" ? "累计注册" : "新注册"} href={hrefs.registrations} target="registrations" /></div>
      {!reg ? <p className="hm-cnote">{DENIED}</p> : (
        <>
          <div className="hm-cv"><Count n={reg.count} unit="人" size="title" /><Delta cur={reg.count} prev={reg.previous} prevLabel={prevLabel} unit="人" /></div>
          <dl className="hm-kv">
            <div><dt>首次充值</dt><dd>{fmtNum(reg.firstDeposit)} 人</dd></div>
            <div><dt>首次购机</dt><dd>{fmtNum(reg.firstPurchase)} 人</dd></div>
            {period !== "all" && <div><dt>累计注册 · 当前</dt><dd>{fmtNum(reg.cumulative)} 人</dd></div>}
          </dl>
        </>
      )}
    </div>,
  );
  if (show.activeUsers && data) cells.push(
    <div key="act" className="hm-cell">
      <div className="hm-ck"><MetricLink name="活跃用户" href={hrefs.active} target="active" /></div>
      {!act ? <p className="hm-cnote">{DENIED}</p> : (
        <>
          <div className="hm-cv">
            {act.available && act.count !== null ? <><Count n={act.count} unit="人" size="title" /><Delta cur={act.count} prev={act.previous} prevLabel={prevLabel} unit="人" /></> : <span className="hm-num" data-size="title" data-zero=""><span className="hm-i">—</span></span>}
          </div>
          <p className="hm-cnote">{act.available ? "这一期登录过 App 或 H5 的人" : "全部时段不统计"}</p>
          {act.available && prevLabel && act.previous !== null && <dl className="hm-kv"><div><dt>{prevLabel}</dt><dd>{fmtNum(act.previous)} 人</dd></div></dl>}
        </>
      )}
    </div>,
  );

  return (
    <section className="hm-pn hm-biz" data-focal="" data-tone={tone} aria-label="经营数据">
      <div className="hm-ph">
        <h2>经营数据</h2>
        <Explain label="经营数据怎么算" content={explain} />
        {switchable && <span className="hm-ph-end"><Segments label="经营数据时段" value={period} items={PERIODS} onChange={onPeriodChange} /></span>}
      </div>
      {meta && <p className="hm-pmeta" title={meta}>{meta}</p>}
      {!data ? (
        <div className="hm-state">
          {error ? <BlockState retryKey="home-business" compact state="error" title="经营数据加载失败" detail={error} onRetry={onRetry} retrying={loading} retryLabel="重试" />
            : loading ? <BlockState compact state="loading" title="正在加载…" /> : null}
        </div>
      ) : (
        <>
          {(show.deposits || show.withdrawals) && (
            <div className="hm-biz-main" data-single={net ? undefined : ""}>
              {net && (
                <div className="hm-hero">
                  <div className="hm-hero-k"><i className="hm-hatch" data-tone={tone} aria-hidden /><MetricLink name="净入金" href={hrefs.net} target="net" /><span className="hm-eq">= 入金总额 − 提现总额</span></div>
                  {net.amount === null ? <span className="hm-num" data-size="hero" data-zero=""><span className="hm-i">—</span></span> : <Money raw={net.amount} size="hero" signed />}
                  {heroSub && <p className="hm-hero-sub" title={heroSubTitle} data-wrap={heroSubWrap ? "" : undefined}>{heroSub}</p>}
                </div>
              )}
              <div className="hm-flows">{flowRows}{axis}</div>
            </div>
          )}
          {cells.length > 0 && <div className="hm-strip" style={{ ["--hm-cells" as string]: cells.length }}>{cells}</div>}
        </>
      )}
    </section>
  );
}

/* ---------- 待处理 ---------- */

const OWNER_ICON: Partial<Record<PendingRow["owner"], LucideIcon>> = { 财务: Wallet, 风控: ShieldCheck, 客服: Headset, 设备: Server, 其他: Stamp };
const LIMIT = 5;

/**
 * 待处理：每行一件事和一个入口，只跳转（PG-41）。最多 5 行，其余写一行「其余 N 项」，不折叠（DP-03）。
 * 没有待办时收成一行确认条；读不到的来源写失败和重试，不计件数（合同第 3 条）。
 */
/** 余项一行里的失败原因：只留第一句，去掉「请重试」「请稍后再查」这类话（旁边就是重试按钮）；什么都不剩就不写原因。 */
function restReason(reason?: string) {
  const first = reason?.split(/[。；;！!？?]/)[0].replace(/[，,][^，,]*(?:重试|再试|稍后)[^，,]*/g, "").trim();
  return first && !/重试|再试|稍后/.test(first) ? `${first} · ` : "";
}

export function HomePending({ rows, failures, loading, countUnknown, fund, calmText = "一切正常，没有要你处理的事" }: {
  rows: readonly (PendingRow | PendingFailure)[];
  failures: number;
  loading: boolean;
  /** 可读待办来源都失败时没有件数，空态也未确认。 */
  countUnknown: boolean;
  /** 头部右侧的资金安全一句；没有资金读权或资金告警（由结论横幅说）时不传。 */
  fund?: ReactNode;
  /** null：账号看不到任何待办来源，只放资金安全一句，不说「没有要你处理的事」。 */
  calmText?: string | null;
}) {
  const isFailure = (row: PendingRow | PendingFailure): row is PendingFailure => "onRetry" in row;
  if (!rows.length && !loading && !countUnknown) {
    return (
      <section className="hm-pn hm-pend" data-calm="" aria-label="待处理">
        {calmText !== null && <><span className="hm-ok"><CircleCheck size={18} strokeWidth={1.9} aria-hidden /></span><b>{calmText}</b><span className="hm-cm">· 待处理</span></>}
        {fund}
      </section>
    );
  }
  const shown = rows.slice(0, LIMIT);
  const rest = rows.slice(LIMIT);
  const restCount = rest.filter((row) => !isFailure(row)).length;
  const count = rows.length - failures;
  return (
    <section className="hm-pn hm-pend" aria-label="待处理" aria-busy={loading || undefined}>
      <div className="hm-pend-head">
        <h2>待处理</h2>
        {countUnknown ? <span className="hm-pend-n" data-unknown="">件数未知</span> : !loading || count > 0 ? <span className="hm-pend-n">{fmtNum(count)} 件</span> : null}
        {failures > 0 && !countUnknown && <span className="hm-pend-warn">部分来源加载失败，数量可能不全</span>}
        {fund}
      </div>
      <div className="hm-todos">
        {shown.map((row) => {
          if (isFailure(row)) return (
            <div key={row.key} className="hm-todo" data-failed="" role="alert">
              <span className="hm-todo-main">
                <span className="hm-todo-t">{row.name}加载失败</span>
                <span className="hm-todo-s">{restReason(row.reason)}<InlineRetry aria-label={`重试读取${row.name}`} onRetry={row.onRetry} /></span>
              </span>
            </div>
          );
          const OwnerIcon = OWNER_ICON[row.owner];
          const inner = (
            <>
              <span className="hm-todo-main">
                <span className="hm-todo-t" title={row.title}>{row.icon && <row.icon size={14} strokeWidth={1.9} aria-hidden />}{row.title}</span>
                {row.sub && <span className="hm-todo-s">{row.sub}</span>}
              </span>
              <span className="hm-own">{OwnerIcon && <OwnerIcon size={13} strokeWidth={1.9} aria-hidden />}{row.owner}</span>
              {row.href && <ChevronRight className="hm-chev" size={16} aria-hidden />}
            </>
          );
          return row.href
            ? <Link key={row.key} className="hm-todo" data-tone={row.tone} href={row.href} prefetch={false}>{inner}</Link>
            : <div key={row.key} className="hm-todo" data-tone={row.tone}>{inner}</div>;
        })}
        {loading && <div className="hm-state" role="status">正在加载…</div>}
        {countUnknown && !rows.length && <p className="hm-state">待办没读到，暂无法判断有没有要你处理的事</p>}
      </div>
      {rest.length > 0 && (
        <p className="hm-rest">
          {restCount > 0 && `其余 ${restCount} 项：`}
          {rest.map((row, index) => (
            <span key={row.key}>
              {index > 0 && "、"}
              {isFailure(row) ? <span>{row.name}加载失败 · {restReason(row.reason)}<InlineRetry aria-label={`重试读取${row.name}`} onRetry={row.onRetry} /></span> : row.href ? <Link href={row.href} prefetch={false}>{row.title}</Link> : row.title}
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

/** 待处理头部右侧的资金安全一句。读不到写原因和重试；告警时不用它，由结论横幅说。 */
export function HomeFund({ text, explain, failed }: { text: ReactNode; explain?: ReactNode; failed?: boolean }) {
  return (
    <span className="hm-fund" data-tone={failed ? "warn" : undefined} role={failed ? "alert" : undefined}>
      {failed ? <ShieldAlert size={15} strokeWidth={1.9} aria-hidden /> : <ShieldCheck size={15} strokeWidth={1.9} aria-hidden />}
      <span>{text}</span>
      {explain && <Explain label="资金安全怎么看" content={explain} align="end" />}
    </span>
  );
}

/* ---------- 昨日日报（整卡入口，DP-66 例外） ---------- */

function YesterdayTrend({ trend, trendRange }: Pick<HomeYesterday, "trend" | "trendRange">) {
  const values = trend.map((point) => Number(point.net));
  const outflowDays = values.filter((v) => v < 0).length;
  // 少于 2 天或全是 0：不画图，一句话代替（DP-62、ST-64）。
  const drawn = trend.length >= 2 && !values.every((v) => v === 0);
  // 标题写单位，实际起止在标题下常显一行，三种情况都写（ST-66、ST-71），不只放在悬停里。
  const range = !trendRange ? null
    : `${trendRange.from === trendRange.to ? trendRange.from : `${trendRange.from} 到 ${trendRange.to}`}${trend.length < 7 ? ` 共 ${trend.length} 天有数据` : ""}`;
  const head = (
    <>
      <div className="hm-yc-k">
        <span>{trend.length < 7 ? "每日净入金" : "近 7 天净入金"} · USDT</span>
        {drawn && (
          <span className="hm-yc-lg">
            <span><i className="hm-sq" style={{ background: "var(--rd-ok)" }} />净流入</span>
            <span><i className="hm-sq" style={{ background: "var(--rd-danger)" }} />净流出 {outflowDays} 天</span>
          </span>
        )}
      </div>
      {range && <p className="hm-yc-range">{range}</p>}
    </>
  );
  if (!drawn) {
    return <div className="hm-yc">{head}<p className="hm-yc-none">{trend.length < 2 ? "数据不足，暂时无法显示" : "每天净入金都是 0"}</p></div>;
  }
  const pmax = Math.max(0, ...values);
  const nmax = Math.max(0, ...values.map((v) => -v));
  const total = pmax + nmax;
  const zero = total ? pmax / total * 100 : 50;
  const offset = 7 - trend.length;
  return (
    <div className="hm-yc">
      {head}
      <div className="hm-yc-plot" role="img" aria-label={`${trend.length < 7 ? "" : "近 7 天"}每天净入金：${trend.map((p) => `${p.weekday} ${fullMoney(p.net, true)} USDT`).join("，")}`}>
        <span className="hm-yc-hl" />
        <span className="hm-yc-zero" style={{ top: `${zero.toFixed(2)}%` }} />
        {trend.map((point, index) => {
          const v = values[index];
          // 净入金为 0 的日子不画（ST-64），只留下面的日期标签。
          if (v === 0) return null;
          const tip = `${point.date} ${point.weekday} 净入金 ${fullMoney(point.net, true)} USDT${point.status === "partial" ? "（还没汇总完）" : ""}`;
          const i = { ["--i" as string]: point.dayIndex ?? index + offset };
          const height = `${(Math.abs(v) / total * 100).toFixed(2)}%`;
          return <i key={point.date} className="hm-yc-b" data-tone={v > 0 ? "pos" : "neg"} data-partial={point.status === "partial" ? "" : undefined} data-seg-value={Math.abs(v)} title={tip}
            style={{ ...i, height, ...(v > 0 ? { bottom: `${(100 - zero).toFixed(2)}%` } : { top: `${zero.toFixed(2)}%` }) }} />;
        })}
      </div>
      <div className="hm-yc-x" aria-hidden>{trend.map((point) => <span key={point.date} title={point.date} style={point.dayIndex === undefined ? undefined : { gridColumnStart: point.dayIndex + 1 }}>{point.weekday}</span>)}</div>
    </div>
  );
}

export function HomeYesterdayCard({ report, href, error, loading, onRetry }: {
  report: HomeYesterday | null;
  /** 经营日报本月；目标不可达时不传，卡不可点（X03）。 */
  href?: string;
  error?: string | null;
  loading?: boolean;
  onRetry?: () => void;
}) {
  const head = (
    <div className="hm-ph">
      <h2>昨日日报</h2>
      {report && <span className="hm-ph-sub">{report.date} {report.weekday}{report.status === "full" ? " · 全天" : ""}</span>}
      {report && href && <span className="hm-go">经营日报<ChevronRight size={16} aria-hidden /></span>}
    </div>
  );
  if (!report) {
    return (
      <section className="hm-pn hm-yest" aria-label="昨日日报">
        {head}
        <div className="hm-state">
          {error ? <BlockState retryKey="home-yesterday" compact state="error" title="昨日日报加载失败" detail={error} onRetry={onRetry} />
            : loading ? <BlockState compact state="loading" title="正在加载…" /> : null}
        </div>
      </section>
    );
  }
  const partial = report.status === "partial";
  const activity = report.activity;
  const body = (
    <>
      {head}
      <div className="hm-y-body">
        <div className="hm-y-hero">
          <div className="hm-y-k">{report.status === "full" ? "昨天全天净入金" : "昨天净入金"}</div>
          {report.net === null ? <p className="hm-y-sub">还没有数据</p> : <>
            <Money raw={report.net} size="sub" signed />
            <p className="hm-y-sub">{partial ? `截至 ${report.asOfClock ?? report.asOf.slice(11, 16)}，还没汇总完` : `按${report.zoneLabel ?? "北京时间"} 00:00 到 24:00`}</p>
          </>}
        </div>
        <YesterdayTrend trend={report.trend} trendRange={report.trendRange} />
        {activity ? (
          <div className="hm-act">
            <span className="hm-act-name" title={activity.name}>{activity.name}</span>
            <span className="hm-act-dt">{activity.from} 到 {activity.to}</span>
            <span className="hm-act-p">
              {activity.days > 30 ? (
                // 超过 30 天分格会撑破轨道（最长 366 天），改成连续进度条，宽度和分格一样。
                <span className="hm-cells" data-bar="" aria-hidden>
                  {activity.day > 0 && <i data-seg-value={activity.day} style={{ width: `${(Math.min(activity.day, activity.days) / activity.days * 100).toFixed(2)}%` }} />}
                </span>
              ) : (
                <span className="hm-cells" aria-hidden style={{ gridTemplateColumns: `repeat(${activity.days}, 1fr)` }}>
                  {Array.from({ length: activity.days }, (_, i) => <i key={i} data-on={i < activity.day ? "" : undefined} />)}
                </span>
              )}
              <span className="hm-act-d">第 {activity.day}/{activity.days} 天</span>
            </span>
          </div>
        ) : <div className="hm-act" data-none="">昨天没有进行中的活动</div>}
      </div>
    </>
  );
  return href
    ? <Link className="hm-pn hm-yest" href={href} prefetch={false} aria-label="昨日日报，打开经营日报本月">{body}</Link>
    : <section className="hm-pn hm-yest" aria-label="昨日日报">{body}</section>;
}

/* ---------- 当前存量（不随时段） ---------- */

export type HomeDevices = { total: number; running: number; waitingActivation: number; stopped: number };

function StockRow({ href, title, value, sub, subLink }: { href?: string; title: string; value: ReactNode; sub: ReactNode; subLink?: boolean }) {
  // 副行里另有链接（奖励行的活动分项）时整行不能再包一层链接：标题做链接并铺满整行，副行的链接浮在上面，两个链接不嵌套。
  if (href && subLink) return (
    <div className="hm-stk" data-stretch="">
      <span className="hm-stk-main"><Link className="hm-stk-t hm-stk-a" href={href} prefetch={false}>{title}</Link><span className="hm-stk-s">{sub}</span></span>
      {value}
      <ChevronRight className="hm-chev" size={16} aria-hidden />
    </div>
  );
  const inner = (
    <>
      <span className="hm-stk-main"><span className="hm-stk-t">{title}</span><span className="hm-stk-s">{sub}</span></span>
      {value}
      {href && <ChevronRight className="hm-chev" size={16} aria-hidden />}
    </>
  );
  return href ? <Link className="hm-stk" href={href} prefetch={false}>{inner}</Link> : <div className="hm-stk">{inner}</div>;
}

export function HomeCurrent({ devices, withdrawProcessing, reviewPending, exchange, referral, promotion, hrefs }: {
  /** 每个获准读取的来源带自己的 readAt，没有读权限的项传 null。 */
  devices: Block<HomeDevices> | null;
  withdrawProcessing: Block<number> | null;
  /** 提现审核页不可达时，待审核笔数写在提现这一行（合同：目标不可达时留在提现处）；可达时在待处理里，这里传 null。 */
  reviewPending?: Block<number> | null;
  exchange: Block<{ depth: number; estimateHours: number | null }> | null;
  referral: Block<number> | null;
  promotion: Block<number> | null;
  /** promotion：新人和活动奖励都能看时，奖励行里活动分项的去处。 */
  hrefs: { devices?: string; withdraw?: string; exchange?: string; reward?: string; promotion?: string };
}) {
  // 读到的来源在同一分钟读回才在标题写一个时刻；否则每项写自己的读取时刻（ST-43）。读不到的来源没有数，不参与。
  const readClocks = [devices, withdrawProcessing, reviewPending, exchange, referral, promotion]
    .flatMap((block) => (block?.readAt != null ? [businessClock(block.readAt)] : []));
  const clock = readClocks.length > 0 && readClocks.every((time) => time === readClocks[0]) ? readClocks[0] : null;
  // 标题只写时分（v3 稿）；悬停看到分钟的完整时间（TX-26）。
  const clockAt = clock ? [devices, withdrawProcessing, reviewPending, exchange, referral, promotion].find((block) => block?.readAt != null)?.readAt ?? null : null;
  const readTimes = (...blocks: (Block<unknown> | null | undefined)[]) => clock ? []
    : [...new Set(blocks.flatMap((block) => (block?.readAt != null ? [businessClock(block.readAt)] : [])))];
  const timeTail = (...blocks: (Block<unknown> | null | undefined)[]) => {
    const times = readTimes(...blocks);
    return times.length > 0 && <span className="hm-at"> · {times.join("、")} 读取</span>;
  };
  const dash = <span className="hm-num" data-size="kpi" data-zero=""><span className="hm-i">—</span></span>;
  const reward = referral ?? promotion;
  const rewardDetail = referral ? promotion : null;
  const activityText = rewardDetail?.data ? `另有活动奖励 ${fmtNum(rewardDetail.data)} 项` : "没有活动奖励待结算";
  const activityLinked = Boolean(rewardDetail && rewardDetail.data !== null && hrefs.promotion);
  const activity = !rewardDetail ? null : rewardDetail.data === null
    ? <Unread name="活动奖励" block={rewardDetail} />
    : activityLinked ? <Link className="hm-mlink" href={hrefs.promotion!} prefetch={false} aria-label={`${activityText}，${HOME_METRIC_TARGETS.promotion.label}`}>{activityText}</Link> : activityText;
  const dv = devices?.data;
  const other = dv ? dv.total - dv.running - dv.waitingActivation - dv.stopped : 0;
  const segs = dv ? [
    { label: "运行中", value: dv.running, color: "--rd-chart-2", all: "全部运行中" },
    { label: "等待启动", value: dv.waitingActivation, color: "--rd-chart-1", all: "全部等待启动" },
    { label: "已停用", value: dv.stopped, color: "--rd-chart-other", all: "全部已停用" },
    { label: "其他", value: other, color: "--rd-chart-other-2", all: "全部是其他状态" },
  ] : [];
  // 只有一类时不画组成条，一句话写这一类和台数；这时总数就是这一类的数，不再写「共 N 台」（DP-61、DP-62、ST-64）。
  const present = segs.filter((s) => s.value > 0);
  const only = present.length === 1 ? present[0] : null;
  const devTime = readTimes(devices)[0];
  const devTotal = dv && dv.total > 0 && !only ? <>共 <b>{fmtNum(dv.total)}</b> 台</> : null;
  return (
    <section className="hm-pn hm-cur" aria-label="当前存量">
      <div className="hm-ph"><h2>当前存量</h2><span className="hm-ph-sub">{clock && clockAt != null ? <><time dateTime={new Date(clockAt).toISOString()} title={businessStamp(clockAt)}>{clock}</time> 时的数量 · </> : ""}不随时段变</span></div>
      <div className="hm-cur-body" data-nodev={devices ? undefined : ""}>
        {devices && (
          <div className="hm-dev">
            <div className="hm-dev-k">
              <MetricLink name="设备" href={hrefs.devices} target="devices" /><Explain label="设备怎么算" content="此刻的用户设备，不含手机，不随时段变。其他 = 总数减去运行中、等待启动、已停用。等待启动包含待激活、等待初始化和旧任务未结清的设备。" />
              {(devTime || devTotal) && <span className="hm-dev-tot">{devTime && `${devTime} 读取`}{devTime && devTotal && " · "}{devTotal}</span>}
            </div>
            {!dv ? <p className="hm-cnote" role={devices.error ? "alert" : "status"}><Unread name="设备数据" block={devices} /></p>
              : dv.total === 0 ? <p className="hm-cnote">现在没有设备</p>
              : only ? (
                <div className="hm-dev-hero"><i className="hm-sq" style={{ background: `var(${only.color})` }} /><Count n={only.value} size="sub" /><span className="hm-u2">台{only.all}</span></div>
              ) : (
              <>
                <div className="hm-dev-hero"><i className="hm-sq" style={{ background: "var(--rd-chart-2)" }} /><Count n={dv.running} size="sub" /><span className="hm-u2">台运行中</span></div>
                {dv.total > 0 && (
                  <div className="hm-segbar" role="img" aria-label={`设备状态分布：${segs.map((s) => `${s.label} ${fmtNum(s.value)} 台`).join("，")}`}>
                    {segs.filter((s) => s.value > 0).map((s) => <i key={s.label} data-seg-value={s.value} title={`${s.label} ${fmtNum(s.value)} 台`} style={{ flex: `${s.value} 1 0`, background: `var(${s.color})` }} />)}
                  </div>
                )}
                <div className="hm-lg">
                  {segs.slice(1).map((s) => <span key={s.label}><i className="hm-sq" style={{ background: `var(${s.color})` }} />{s.label} <b data-zero={s.value === 0 ? "" : undefined}>{fmtNum(s.value)}</b></span>)}
                </div>
              </>
            )}
          </div>
        )}
        {(withdrawProcessing || exchange || reward) && (
          <div className="hm-stks">
            {withdrawProcessing && (
              <StockRow href={withdrawProcessing.error || reviewPending?.error ? undefined : hrefs.withdraw} title="提现 · 系统处理中"
                value={withdrawProcessing.data === null ? dash : <Count n={withdrawProcessing.data} unit="笔" size="kpi" />}
                sub={<>
                  {withdrawProcessing.data === null ? <Unread name="系统处理中提现" block={withdrawProcessing} /> : withdrawProcessing.data ? "系统在打款，不用人工处理" : "现在没有在打款的提现"}
                  {reviewPending && <> · {reviewPending.data === null ? <Unread name="待审核提现" block={reviewPending} /> : `待审核 ${fmtNum(reviewPending.data)} 笔`}</>}
                  {timeTail(withdrawProcessing, reviewPending)}
                </>} />
            )}
            {exchange && (
              <StockRow href={exchange.error ? undefined : hrefs.exchange} title="兑换排队"
                value={exchange.data === null ? dash : <Count n={exchange.data.depth} unit="笔" size="kpi" />}
                sub={<>
                  {exchange.data === null ? <Unread name="兑换排队" block={exchange} />
                    : exchange.data.depth === 0 ? "现在没有排队"
                      : exchange.data.estimateHours === null ? "预计处理时长未设置" : `预计处理时长 ${fmtNum(exchange.data.estimateHours)} 小时（设置值）`}
                  {timeTail(exchange)}
                </>} />
            )}
            {reward && (
              <StockRow href={reward.data === null ? undefined : hrefs.reward} title={referral ? "奖励待结算" : "活动奖励待结算"} subLink={activityLinked || Boolean(rewardDetail?.error)}
                value={reward.data === null ? dash : <Count n={reward.data} unit={referral ? "人" : "项"} size="kpi" />}
                sub={<>
                  {reward.data === null ? <Unread name={referral ? "待结算新人" : "活动奖励"} block={reward} />
                    : referral ? "新人奖励按人" : "活动奖励按项"}
                  {activity && <> · {activity}</>}
                  {timeTail(reward, rewardDetail)}
                </>} />
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/* ---------- 版式 ---------- */

/**
 * <2000 两列：经营数据 | 待处理，昨日日报 | 当前存量；≥2000 三列。没有待处理时确认条上移通栏；没有日报时整块收起。
 * 缺经营数据或当前存量的账号按顺序自然流，版面不留洞。
 */
export function HomeBento({ business, pending, pendingMode, yesterday, current }: {
  business?: ReactNode;
  pending?: ReactNode;
  pendingMode: "busy" | "calm" | "none";
  yesterday?: ReactNode;
  current?: ReactNode;
}) {
  const flow = !business || !current;
  return (
    <div className="hm-bento" data-pend={pendingMode} data-yest={yesterday ? 1 : 0} data-flow={flow ? "" : undefined}>
      {pendingMode === "calm" && pending}
      {business}
      {pendingMode === "busy" && pending}
      {yesterday}
      {current}
    </div>
  );
}
