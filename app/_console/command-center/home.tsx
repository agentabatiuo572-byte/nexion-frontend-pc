"use client";

/**
 * 今日概览首屏（v3.1 设计稿 home-v3.1.html，用户 2026-12-08 选定）：待处理 | 昨日日报一行，下面经营数据（时段流水）和当前存量两个域。
 * 这里只管样子：数据由首页（page.tsx）从现有读取里接进来，开发预览（/dev-preview/home）用设计稿样本接进来，两边同一套组件。
 * 金额按接口给的十进制原文：显示取两位，悬停和读屏给全值（TX-19/20）；非零小额写「小于 0.01」。
 * 时段流水（经营数据）和当前存量物理分开（DESIGN-CORE 红线 2）；存量写「当前」和加载时刻，不写实时（ST-48）。
 */
import "./home.css";
import Link from "next/link";
import { Fragment, useState, type CSSProperties, type ReactNode } from "react";
import { Check, ChevronRight, CircleHelp, Headset, ListChecks, Server, ShieldAlert, ShieldCheck, ShoppingBag, Stamp, Users, Wallet, type LucideIcon } from "lucide-react";
import { BlockState, Conclusion, Explain, InlineRetry, Segments } from "@/app/components/rd";
import type { B0SummaryPeriod } from "@/lib/admin/b0-client";
import { absoluteUnitsText, decimalValues, moneyDisplayParts } from "@/lib/admin/b0-decimal";
import { businessClock, businessStamp } from "@/lib/admin/business-time";
import type { HomeYesterday, HomeYesterdayIssue } from "@/lib/admin/daily-report-client";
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
  /** 红线已确认、储备读取失败：可覆盖天数本该写在这句话里，读不到就在第二行写原因和只重读储备的重试（ST-34/35/40）；主句已是资金读取失败时重试在动作区，这里只写原因。 */
  reserveFailure?: { reason: string; onRetry?: () => void; title?: string; retrying?: boolean };
}) {
  const explainOnHint = Boolean(sentence.fundFailed && sentence.aboutRisk && sentence.explain && sentence.hint);
  const hintLine = sentence.hint && (
    <span className="hm-brief-hint">
      {sentence.hint}
      {explainOnHint && <Explain label="这句话怎么算" content={sentence.explain!} />}
    </span>
  );
  const failure = reserveFailure && (
    <span className="hm-brief-fail">{reserveFailure.title ?? "可覆盖天数加载失败"}{reserveFailure.onRetry
      ? <> · {restReason(reserveFailure.reason)}<InlineRetry aria-label="重试读取可覆盖天数" onRetry={reserveFailure.onRetry} retrying={reserveFailure.retrying} /></>
      : restReason(reserveFailure.reason) && ` · ${restReason(reserveFailure.reason).replace(/\s·\s$/, "")}`}</span>
  );
  return (
    <section className="rd-panel cc-brief" aria-label="今天的状况">
      <Conclusion
        state={sentence.state}
        strong={sentence.strong}
        lead
        icon={sentence.state === "neutral" ? ListChecks : sentence.aboutFund ? ShieldAlert : undefined}
        hint={failure ? <>{hintLine}{failure}</> : explainOnHint ? hintLine : sentence.hint}
        explain={explainOnHint ? undefined : sentence.explain}
        action={action}
      >
        {sentence.text}
      </Conclusion>
    </section>
  );
}

/* ---------- 数字 ---------- */

/** 字号档（v3.1 稿）：34 焦点/主数，30 昨日净入金，28 两腿和人数，26 大数降档，22 存量，20 设备子格，18 账本条。 */
type NumSize = "n34" | "n30" | "n28" | "n26" | "n22" | "n20" | "n18";

/** 全值：千分位、不舍入，负号用 −。 */
const fullMoney = (raw: string, signed?: boolean) => {
  const text = amountDisplay(raw);
  return text.startsWith("-") ? `−${text.slice(1)}` : `${signed && text !== "0" ? "+" : ""}${text}`;
};
/** 整数部分加千分位后的长度：大数降一档字号，免得挤破格子。 */
const intLength = (raw: string) => fmtNum(Math.floor(Math.abs(Number(raw)))).length;

/** bare：单位已写在格子标题里，数字后不再写，悬停和读屏仍带币种（红线 3）。 */
export function Money({ raw, unit = "USDT", size, signed, flat, bare }: { raw: string; unit?: string; size?: NumSize; signed?: boolean; flat?: boolean; bare?: boolean }) {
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
      <span className="hm-i" aria-hidden>{body}</span>{unit && !bare && <span className="hm-u" aria-hidden>{unit}</span>}
    </span>
  );
}

function Count({ n, unit, size }: { n: number; unit?: string; size?: NumSize }) {
  return <span className="hm-num" data-size={size} data-zero={n === 0 ? "" : undefined}><span className="hm-i">{fmtNum(n)}</span>{unit && <span className="hm-u">{unit}</span>}</span>;
}

const Dash = ({ size, title }: { size: NumSize; title?: string }) => <span className="hm-num" data-size={size} data-zero="" title={title}><span className="hm-i">—</span></span>;

/** 涨跌：只和上一期同一时刻比；「全部」不比；上期为 0 不算百分比；两期都 0 写持平；上期算不出写明。中性色（红线 3）。 */
/** prevShown：旁边已常显上期原值（「昨同 0」）时，上期为 0 不再写「为 0」，同一个上期 0 只出现一处（DP-61、ST-72）。 */
function Delta({ cur, prev, prevLabel, unit, unavailable, prevShown }: { cur: number | string | null; prev: number | string | null; prevLabel: string | null; unit: string; unavailable?: string; prevShown?: boolean }) {
  if (!prevLabel) return null;
  if (cur === null || prev === null) {
    return <span className="hm-delta" data-flat="" title={unavailable ?? `${prevLabel}算不出，没有可比的数`}>无可比数据</span>;
  }
  const { previousUnits, difference } = decimalValues(cur, prev);
  const title = `${prevLabel} ${typeof prev === "string" ? fullMoney(prev) : fmtNum(prev)} ${unit}`;
  if (difference === BigInt(0)) return <span className="hm-delta" data-flat="" title={title}>持平</span>;
  if (previousUnits === BigInt(0)) return prevShown ? null : <span className="hm-delta" data-flat="" title={title}>{prevLabel}为 0</span>;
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

/** 卡内标题行（DESIGN-CORE 铁律 1：单卡标题放卡内）。给了去处时整行是链接，右端带箭头。 */
function CardHead({ icon: Icon, title, href, end, children }: { icon: LucideIcon; title: ReactNode; href?: string; end?: ReactNode; children?: ReactNode }) {
  const inner = (
    <>
      <span className="hm-c-t"><span className="hm-c-ic" aria-hidden><Icon size={14} strokeWidth={1.9} /></span>{title}{children}</span>
      {end}
      {href && <ChevronRight className="hm-chev" size={15} aria-hidden />}
    </>
  );
  return href ? <Link className="hm-c-hd" href={href} prefetch={false}>{inner}</Link> : <div className="hm-c-hd">{inner}</div>;
}

/** 整块可点的内舱：有去处是链接，没有就是普通块（X03）。 */
function Tile({ href, className, children, ...rest }: { href?: string; className: string; children: ReactNode; "data-tone"?: string }) {
  return href ? <Link className={className} href={href} prefetch={false} {...rest}>{children}</Link> : <div className={className} {...rest}>{children}</div>;
}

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
  registrations?: { count: number; previous: number | null; firstDeposit: number; firstPurchase: number; cumulative: number; byClient?: { ios: number; android: number; h5: number; appUnknown: number; unknown: number } };
  active?: { available: boolean; count: number | null; previous: number | null };
};

/* ---------- 经营数据（时段流水） ---------- */

const DENIED = <>没有查看权限<Explain label="为什么没有" content="你的账号没有这一项的查看权限。需要看，请管理员在「运营账号与权限」里开通。" /></>;

/** 腿和人数格底行的上期原值：「昨同 151,204.36」。「全部」不比较，写历史累计；上期算不出时不写（涨跌胶囊已写无可比数据）。 */
const prevShort = (prevLabel: string | null, previous: string | number | null, unit?: string) => {
  if (!prevLabel) return "历史累计";
  if (previous === null) return null;
  const short = prevLabel === "昨日同时段" ? "昨同" : prevLabel.replace("同时段", "同");
  return `${short} ${typeof previous === "string" ? fullMoney(previous) : fmtNum(previous)}${unit ? ` ${unit}` : ""}`;
};

function Leg({ label, color, flow, extra, prevLabel, href }: { label: string; color: "in" | "out"; flow: HomeMoneyFlow; extra: string; prevLabel: string | null; href?: string }) {
  return (
    <Tile className="hm-leg" href={href}>
      <span className="hm-leg-hd">
        <span className="hm-leg-k"><i className="hm-sw" data-c={color} aria-hidden />{label}</span>
        <Delta cur={flow.amount} prev={flow.previous} prevLabel={prevLabel} unit="USDT" unavailable={flow.previousUnavailable} prevShown />
      </span>
      {flow.amount === null ? <span className="hm-leg-na">算不出</span> : <Money raw={flow.amount} size={intLength(flow.amount) >= 10 ? "n22" : "n28"} />}
      <span className="hm-leg-ft"><span>{prevShort(prevLabel, flow.previous)}</span>{extra && <b>{extra}</b>}</span>
    </Tile>
  );
}

function DeniedLeg({ label, color }: { label: string; color: "in" | "out" }) {
  return (
    <div className="hm-leg">
      <span className="hm-leg-hd"><span className="hm-leg-k"><i className="hm-sw" data-c={color} aria-hidden />{label}</span></span>
      <span className="hm-leg-na">{DENIED}</span>
    </div>
  );
}

export function HomeBusiness({ period, onPeriodChange, switchable, data, loading, error, onRetry, show, reserveFlowsBelow, hrefs = {} }: {
  period: B0SummaryPeriod;
  onPeriodChange: (period: B0SummaryPeriod) => void;
  switchable: boolean;
  data: HomeBusinessData | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  /** 账号能看哪几项（合同第 1 条）。只有入金或只有提现时只画那一条，不画净入金和比例条。 */
  show: { deposits: boolean; withdrawals: boolean; sales: boolean; newUsers: boolean; activeUsers: boolean };
  /** 有 overview_b2_read：问号里指路「资金进出」里的储备账今日净变动。 */
  reserveFlowsBelow: boolean;
  /** 指标的去处（home-links）；目标不可达的不传，那一块不可点。 */
  hrefs?: Partial<Record<"deposits" | "withdrawals" | "net" | "sales" | "registrations" | "active", string>>;
}) {
  const { word, previous } = PERIODS.find((item) => item.value === period)!;
  const prevLabel = !data?.compareWindow ? null : data.comparisonEndsAtMonthEnd ? "上月" : previous;
  const all = period === "all";
  const both = show.deposits && show.withdrawals;
  const dep = data?.deposits;
  const wd = data?.withdrawals;
  const net = both ? data?.net : undefined;
  const depV = Number(dep?.amount ?? 0);
  const wdV = Number(wd?.amount ?? 0);
  const netV = Number(net?.amount ?? 0);
  const tone = !net || net.amount === null ? "zero" : netV > 0 ? "pos" : netV < 0 ? "neg" : "zero";
  const comparisonMeta = prevLabel ? ` · 涨跌比${prevLabel}` : all ? " · 累计，不对比" : "";
  const meta = data ? `${data.meta}${comparisonMeta}${period === "week" && data.weekSameAsToday ? " · 今天周一，本周即今日" : ""}` : null;
  const explain = (
    <>
      <p>今日、本周、本月从这一期第一天 0 点算到现在，{data?.comparisonEndsAtMonthEnd ? "和上月比" : "和上一期同样长的一段比"}{data?.compareWindow ? `，这次比的是 ${data.compareWindow}` : ""}{data?.comparisonEndsAtMonthEnd ? "；上月没有这么多天，比到上月月末为止" : ""}。只写涨跌，不分好坏。上一期为 0 时写「为 0」，不算百分比；上一期算不出时写「无可比数据」，不当 0。</p>
      <p>「全部」从统计起点算到最近一次按天汇总，不对比。测试账号都不算。</p>
      {both && <p>净入金是入金总额减提现总额，不算储备流入，也不等于银行现金净变化{reserveFlowsBelow ? "。储备账今日净变动在下面「资金进出」里" : ""}。</p>}
    </>
  );

  let heroSub: ReactNode = null;
  let heroSubTitle: string | undefined;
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
      } else if (previousUnits === BigInt(0)) {
        heroSub = `${prevLabel}为 0`;
      } else {
        heroSub = <>比{prevLabel}{difference > 0 ? "多 " : "少 "}<b><Money raw={absoluteUnitsText(difference, scale)} flat /></b></>;
      }
    }
  }

  const legs: ReactNode[] = [];
  if (data && show.deposits) legs.push(dep
    ? <Leg key="dep" label="入金总额" color="in" flow={dep} extra={dep.count === null ? "" : `笔数 ${fmtNum(dep.count)} 笔`} prevLabel={prevLabel} href={hrefs.deposits} />
    : <DeniedLeg key="dep" label="入金总额" color="in" />);
  if (data && show.withdrawals) legs.push(wd
    ? <Leg key="wd" label="提现总额" color="out" flow={wd} extra={wd.count === null ? "" : `已完成 ${fmtNum(wd.count)} 笔`} prevLabel={prevLabel} href={hrefs.withdrawals} />
    : <DeniedLeg key="wd" label="提现总额" color="out" />);
  // 入金和提现同一根槽按金额分段（ST-70）；两边都是 0 时只留一条虚线和一句不带数字的话，不画假段。槽旁不再写两数，免得同屏重复（DP-61）。
  const railTotal = depV + wdV;
  const rail = net && dep && wd ? (railTotal > 0 ? (
    <div className="hm-rail" role="img" aria-label={`入金 ${dep.amount === null ? "算不出" : fullMoney(dep.amount)} USDT，提现 ${wd.amount === null ? "算不出" : fullMoney(wd.amount)} USDT`}>
      {depV > 0 && <i data-c="in" data-seg-value={depV} style={{ flex: `${depV} 1 0` }} />}
      {wdV > 0 && <i data-c="out" data-seg-value={wdV} style={{ flex: `${wdV} 1 0` }} />}
    </div>
  ) : <div className="hm-rail-wrap"><div className="hm-rail" data-idle="" aria-hidden /><span className="hm-rail-cap">{word}暂无进出流水</span></div>) : null;

  const sale = data?.sales;
  const reg = data?.registrations;
  const act = data?.active;
  const cards: ReactNode[] = [];
  if (show.sales && data) cards.push(
    <article key="sale" className="hm-pn hm-card hm-sale" aria-label="销售额">
      <CardHead icon={ShoppingBag} title="销售额" href={sale ? hrefs.sales : undefined} />
      {!sale ? <p className="hm-cnote">{DENIED}</p> : (
        <>
          <div className="hm-c-hero">
            {sale.available && sale.amount !== null ? <Money raw={sale.amount} size="n34" /> : <Dash size="n34" />}
            {sale.available ? <Delta cur={sale.amount} prev={sale.previous} prevLabel={prevLabel} unit="USDT" unavailable={sale.previousUnavailable} /> : <span className="hm-delta" data-flat="" title={sale.reason}>暂时算不出</span>}
          </div>
          {/* 没有成交时照样写 0 单、客单价 —、已扣退款 0（都是真实字段），不掏空卡片（v3.1 稿零态） */}
          {sale.orders !== null && (
            <div className="hm-ledger">
              <div className="hm-lc"><span className="hm-lk">订单数</span><Count n={sale.orders} unit="单" size="n18" /></div>
              <div className="hm-lc"><span className="hm-lk">客单价 <em>USDT</em></span>{sale.average === null ? <Dash size="n18" title="没有有效订单" /> : <Money raw={sale.average} size="n18" bare />}</div>
              <div className="hm-lc"><span className="hm-lk">已扣退款 <em>USDT</em></span>{sale.refunds === null ? <Dash size="n18" /> : <Money raw={sale.refunds} size="n18" bare />}</div>
            </div>
          )}
        </>
      )}
    </article>,
  );
  if ((show.newUsers || show.activeUsers) && data) {
    const kpis: ReactNode[] = [];
    if (show.activeUsers) kpis.push(
      <Tile key="act" className="hm-kpi" href={act ? hrefs.active : undefined}>
        <span className="hm-kpi-hd">活跃用户{act && hrefs.active && <ChevronRight className="hm-chev" size={14} aria-hidden />}</span>
        {!act ? <span className="hm-cnote">{DENIED}</span> : act.available && act.count !== null ? (
          <>
            <Count n={act.count} unit="人" size="n28" />
            <span className="hm-kpi-ft"><span>{prevShort(prevLabel, act.previous, "人")}</span><Delta cur={act.count} prev={act.previous} prevLabel={prevLabel} unit="人" prevShown /></span>
          </>
        ) : <><Dash size="n28" /><span className="hm-kpi-ft"><span>全部时段不统计</span></span></>}
      </Tile>,
    );
    if (show.newUsers) kpis.push(
      <Tile key="reg" className="hm-kpi" href={reg ? hrefs.registrations : undefined}>
        <span className="hm-kpi-hd">{all ? "累计注册" : "新注册"}{reg && hrefs.registrations && <ChevronRight className="hm-chev" size={14} aria-hidden />}</span>
        {!reg ? <span className="hm-cnote">{DENIED}</span> : (
          <>
            <Count n={reg.count} unit="人" size="n28" />
            {reg.byClient && reg.count > 0 && (
              <span className="hm-kpi-split">
                {([["ios", "iOS"], ["android", "Android"], ["h5", "H5"], ["appUnknown", "App（系统未知）"], ["unknown", "来源未知"]] as const)
                  .filter(([key]) => reg.byClient![key] > 0)
                  .map(([key, label]) => <span key={key}>{label}{label.endsWith("）") ? "" : " "}<b>{fmtNum(reg.byClient![key])}</b></span>)}
              </span>
            )}
            <span className="hm-kpi-ft"><span>{prevShort(prevLabel, reg.previous, "人")}</span><Delta cur={reg.count} prev={reg.previous} prevLabel={prevLabel} unit="人" prevShown /></span>
          </>
        )}
      </Tile>,
    );
    cards.push(
      <article key="users" className="hm-pn hm-card hm-users" aria-label="用户活跃与拉新">
        <CardHead icon={Users} title="用户活跃与拉新" end={reg && !all ? <span className="hm-chip">累计注册 · 当前 <b>{fmtNum(reg.cumulative)}</b> 人</span> : undefined} />
        <div className="hm-kpis" data-n={kpis.length}>{kpis}</div>
        {reg && (
          <div className="hm-conv">
            <div><span className="hm-lk">首次充值</span><Count n={reg.firstDeposit} unit="人" size="n18" /></div>
            <div><span className="hm-lk">首次购机</span><Count n={reg.firstPurchase} unit="人" size="n18" /></div>
          </div>
        )}
      </article>,
    );
  }

  return (
    <section className="hm-dom hm-biz" aria-label="经营数据">
      <div className="hm-dom-hd">
        <h2>经营数据</h2>
        <Explain label="经营数据怎么算" content={explain} />
        {switchable && <Segments label="经营数据时段" value={period} items={PERIODS} onChange={onPeriodChange} />}
        {meta && <span className="hm-dom-end"><span className="hm-win" title={meta}><i aria-hidden /><span>{meta}</span></span></span>}
      </div>
      {!data ? (
        <div className="hm-pn hm-state">
          {error ? <BlockState retryKey="home-business" compact state="error" title="经营数据加载失败" detail={error} onRetry={onRetry} retrying={loading} retryLabel="重试" />
            : loading ? <BlockState compact state="loading" title="正在加载…" /> : null}
        </div>
      ) : (
        <>
          {legs.length > 0 && (
            <article className="hm-pn hm-cap" data-single={net ? undefined : ""} aria-label={net ? "入金总额减提现总额等于净入金" : undefined}>
              <div className="hm-cap-legs">
                <div className="hm-eq-row" data-n={legs.length}>
                  {legs[0]}
                  {legs.length > 1 && <span className="hm-eq-op" aria-hidden>−</span>}
                  {legs[1]}
                </div>
                {rail}
              </div>
              {net && (
                <Tile className="hm-net" href={hrefs.net} data-tone={tone}>
                  <span className="hm-net-hd"><span className="hm-net-k"><span className="hm-eqb" aria-hidden>=</span>净入金</span>{hrefs.net && <ChevronRight className="hm-chev" size={15} aria-hidden />}</span>
                  {net.amount === null ? <Dash size="n26" /> : <Money raw={net.amount} size={netV === 0 || intLength(net.amount) >= 9 ? "n26" : "n34"} signed />}
                  {heroSub && <span className="hm-net-ft" title={heroSubTitle}>{heroSub}</span>}
                </Tile>
              )}
            </article>
          )}
          {cards.length > 0 && <div className="hm-split" data-n={cards.length}>{cards}</div>}
        </>
      )}
    </section>
  );
}

/* ---------- 待处理 ---------- */

const OWNER_ICON: Partial<Record<PendingRow["owner"], LucideIcon>> = { 财务: Wallet, 风控: ShieldCheck, 客服: Headset, 设备: Server, 其他: Stamp };
const LIMIT = 5;

/**
 * 待处理：琥珀便签，每张一件事和一个入口，只跳转（PG-41）。最多 5 张，其余收进一张「其余 N 项」，不折叠（DP-03）。
 * 没有待办时收成一行确认条；读不到的来源写失败和重试，不计件数（合同第 3 条）。
 */
/** 余项一行里的失败原因：只留第一句，去掉「请重试」「请稍后再查」这类话（旁边就是重试按钮）；什么都不剩就不写原因。 */
function restReason(reason?: string) {
  const first = reason?.split(/[。；;！!？?]/)[0].replace(/[，,][^，,]*(?:重试|再试|稍后)[^，,]*/g, "").trim();
  return first && !/重试|再试|稍后/.test(first) ? `${first}\u00A0· ` : "";  // 分隔号和前句连在一起，不落到行首
}

export function HomePending({ rows, failures, loading, countUnknown, fund, calmText = "一切正常，没有要你处理的事", besideBrief = false }: {
  rows: readonly (PendingRow | PendingFailure)[];
  failures: number;
  loading: boolean;
  /** 可读待办来源都失败时没有件数，空态也未确认。 */
  countUnknown: boolean;
  /** 头部右侧的资金安全一句；没有资金读权或资金告警（由结论横幅说）时不传。 */
  fund?: ReactNode;
  /** null：账号看不到任何待办来源，只放资金安全一句，不说「没有要你处理的事」。 */
  calmText?: string | null;
  /** 右侧同排有昨日日报卡：1–3 件时标题下放大件数、一行卡片贴底（照 home-folds.html）。 */
  besideBrief?: boolean;
}) {
  const isFailure = (row: PendingRow | PendingFailure): row is PendingFailure => "onRetry" in row;
  if (!rows.length && !loading && !countUnknown) {
    return (
      <section className="hm-pn hm-pend" data-calm="" aria-label="待处理">
        {calmText !== null && <><span className="hm-ok" aria-hidden><Check size={16} strokeWidth={2.2} /></span><b>{calmText}</b><span className="hm-cm">· 待处理</span></>}
        {fund}
      </section>
    );
  }
  const shown = rows.slice(0, LIMIT);
  const rest = rows.slice(LIMIT);
  const restCount = rest.filter((row) => !isFailure(row)).length;
  const count = rows.length - failures;
  const cellCount = shown.length + (rest.length > 0 ? 1 : 0);
  const oneRow = cellCount >= 1 && cellCount <= 3;
  // 还在读时件数不全：不写件数、不放大，只按已到的格子排；一格都没到时卡体写加载中（ST-30/40）。
  // 有来源读失败时总件数依赖缺失来源，写「—」（ST-40）。
  const few = oneRow && besideBrief && !countUnknown && !loading && failures === 0 && count > 0;
  return (
    <section className="hm-pn hm-pend" data-few={few ? "" : undefined} aria-label="待处理" aria-busy={loading || undefined}>
      <div className="hm-pend-hd">
        <span className="hm-c-t"><i className="hm-adot" aria-hidden /><h2>待处理</h2>
          {countUnknown ? <span className="hm-cnt" data-unknown="">— 件</span>
            : loading ? cellCount > 0 && <span className="hm-pend-loading" role="status">正在加载…</span>
              : !few && (failures > 0 ? <span className="hm-cnt" data-unknown="">— 件</span> : <span className="hm-cnt">{fmtNum(count)} 件</span>)}
        </span>
        {failures > 0 && !countUnknown && <span className="hm-pend-warn">部分来源加载失败，数量可能不全</span>}
        {fund}
      </div>
      {few && (
        <div className="hm-pend-hero">
          <Count n={count} unit="件" size="n34" />
        </div>
      )}
      {cellCount > 0 && (
        <div className="hm-todos" data-one-row={oneRow ? "" : undefined} data-n={cellCount <= 5 ? cellCount : undefined}>
          {shown.map((row) => {
            if (isFailure(row)) {
              const FailOwnerIcon = row.owner ? OWNER_ICON[row.owner] : undefined;
              return (
                <div
                  key={row.key}
                  className="hm-todo"
                  data-failed={row.unknown ? undefined : ""}
                  data-unknown={row.unknown ? "" : undefined}
                  role={row.unknown ? "status" : "alert"}
                >
                  {row.owner && (
                    <span className="hm-todo-top">
                      <span className="hm-own">{FailOwnerIcon && <FailOwnerIcon size={11} strokeWidth={2} aria-hidden />}{row.owner}</span>
                    </span>
                  )}
                  <span className="hm-todo-t"><span>{row.title ?? `${row.name}加载失败`}</span></span>
                  <span className="hm-todo-s">{restReason(row.reason)}<InlineRetry aria-label={`重试读取${row.name}`} onRetry={row.onRetry} retrying={row.retrying} /></span>
                </div>
              );
            }
            const OwnerIcon = OWNER_ICON[row.owner];
            const inner = (
              <>
                <span className="hm-todo-top">
                  <span className="hm-own">{OwnerIcon && <OwnerIcon size={11} strokeWidth={2} aria-hidden />}{row.owner}</span>
                  {row.href && <ChevronRight className="hm-chev" size={14} aria-hidden />}
                </span>
                <span className="hm-todo-t">{row.icon && <row.icon size={14} strokeWidth={1.9} aria-hidden />}<span>{row.title}</span></span>
                {row.sub && <span className="hm-todo-s">{row.sub}</span>}
              </>
            );
            return row.href
              ? <Link key={row.key} className="hm-todo" data-tone={row.tone} href={row.href} prefetch={false}>{inner}</Link>
              : <div key={row.key} className="hm-todo" data-tone={row.tone}>{inner}</div>;
          })}
          {rest.length > 0 && (
            <div className="hm-rest">
              {restCount > 0 && <span>其余 {restCount} 项待处理</span>}
              {rest.map((row) => isFailure(row)
                ? <span key={row.key} className="hm-rest-i" role={row.unknown ? "status" : "alert"}><b>{row.title ?? `${row.name}加载失败`}</b><span className="hm-rest-s">{restReason(row.reason)}<InlineRetry aria-label={`重试读取${row.name}`} onRetry={row.onRetry} retrying={row.retrying} /></span></span>
                : <span key={row.key} className="hm-rest-i">
                  {row.href ? <Link href={row.href} prefetch={false}><span>{row.title}</span><ChevronRight size={13} aria-hidden /></Link> : <b>{row.title}</b>}
                  {row.sub && <span className="hm-rest-s">{row.sub}</span>}
                </span>)}
            </div>
          )}
        </div>
      )}
      {loading && cellCount === 0 && <p className="hm-todo-note" role="status">正在加载待处理…</p>}
      {countUnknown && !rows.length && <p className="hm-todo-note">待办没读到，暂无法判断有没有要你处理的事</p>}
    </section>
  );
}

/** 待处理头部右侧的资金安全胶囊。读不到写原因和重试；告警时不用它，由结论横幅说。 */
export function HomeFund({ text, explain, failed, unknown }: { text: ReactNode; explain?: ReactNode; failed?: boolean; unknown?: boolean }) {
  return (
    <span className="hm-fund" data-tone={failed ? "warn" : unknown ? "neutral" : undefined} role={failed ? "alert" : undefined}>
      {failed ? <ShieldAlert size={14} strokeWidth={1.9} aria-hidden /> : unknown ? <CircleHelp size={14} strokeWidth={1.9} aria-hidden /> : <ShieldCheck size={14} strokeWidth={1.9} aria-hidden />}
      <span>{text}</span>
      {explain && <Explain label="资金安全怎么看" content={explain} align="end" />}
    </span>
  );
}

/* ---------- 昨日日报（整卡入口，DP-66 例外） ---------- */

/** 7 格 × 每格宽占绘图区的比例；绘图区右侧留给 0 刻度。 */
const PLOT_W = 94;
const SLOT = PLOT_W / 7;

/**
 * 近 7 天净入金：SVG 双向零轴柱图，正负同一刻度，柱高按原值比例（DP-63）。只画有数且不为 0 的日子（ST-64），日期标签只写有数据的日子。
 * 横向位置用百分比，随宽度伸缩、换主题不用重画；柱宽和高亮列在 CSS 里按格宽封顶（柱 ≤14px，高亮 = 柱宽 + 18、至少 38px）。
 * 悬停某一格，读数栏写那天的全值。
 */
function YesterdayChart({ trend, trendRange, asOfClock }: Pick<HomeYesterday, "trend" | "trendRange" | "asOfClock">) {
  const [hover, setHover] = useState<number | null>(null);
  const values = trend.map((point) => Number(point.net));
  const outflowDays = values.filter((v) => v < 0).length;
  // 少于 2 天或全是 0：不画图，一句话代替（DP-62、ST-64）。
  const drawn = trend.length >= 2 && !values.every((v) => v === 0);
  const offset = 7 - trend.length;
  const slots = trend.map((point, index) => point.dayIndex ?? index + offset);
  const range = !trendRange ? null
    : `${trendRange.from === trendRange.to ? trendRange.from : `${trendRange.from} 到 ${trendRange.to}`}${trend.length < 7 ? ` · 共 ${trend.length} 天有数据` : ""}`;
  const active = hover ?? trend.length - 1;
  const point = hover === null ? null : trend[hover];
  const pv = point ? Number(point.net) : 0;
  const head = (
    <span className="hm-ch-top">
      <span className="hm-ch-t"><span>{trend.length < 7 ? "每日净入金" : "近 7 天净入金"} <em>USDT</em></span>{drawn && <span className="hm-pill" data-tone={outflowDays ? "neg" : undefined}>{outflowDays ? `${outflowDays} 天为负` : "无净流出日"}</span>}</span>
      {drawn && <span className="hm-ch-lg"><span><i className="hm-sw" data-c="pos" aria-hidden />净流入</span><span><i className="hm-sw" data-c="neg" aria-hidden />净流出</span></span>}
    </span>
  );
  if (!drawn) {
    return <div className="hm-chart">{head}{range && <span className="hm-ro" data-compact=""><span className="hm-ro-l">{range}</span></span>}<p className="hm-ch-empty">{trend.length < 2 ? "数据不足，暂时无法显示" : "每天净入金都是 0"}</p></div>;
  }
  const pmax = Math.max(0, ...values);
  const nmax = Math.max(0, ...values.map((v) => -v));
  const total = pmax + nmax;
  const zero = pmax / total * 100;
  // 绘图区高 66px：按比例不到 2px 的非零柱照原值画，另在零轴上加一个同色圆点，看得出那天有数，柱子不增高、不越出自己那一侧。
  const PLOT_H = 66;
  // 当前格那天是 0（没画柱）或还没汇总完（斜纹）时，其余柱都用全色，不留一组全是浅色的柱（对比度 ≥3:1）。
  const allOn = values[active] === 0 || trend[active].status === "partial";
  const bw = SLOT * 0.34;
  const center = (slot: number) => slot * SLOT + SLOT / 2;
  const cx = (slot: number) => ({ "--hm-cx": `${center(slot).toFixed(2)}%` }) as CSSProperties;
  return (
    <div className="hm-chart">
      {head}
      <span className="hm-ro">
        {point ? (
          <>
            <span className="hm-ro-l">{point.date} {point.weekday}<span className="hm-ro-pill">{point.status === "partial" ? `截至 ${asOfClock ?? ""}`.trim() : hover === trend.length - 1 ? "昨天" : pv > 0 ? "净流入" : pv < 0 ? "净流出" : "净额为 0"}</span></span>
            <span className="hm-ro-r" data-tone={pv > 0 ? "pos" : pv < 0 ? "neg" : undefined}>{fullMoney(point.net, true)} USDT</span>
          </>
        ) : (
          <>
            <span className="hm-ro-l">{range}<span className="hm-ro-pill">每天净入金</span></span>
            <span className="hm-ro-r hm-ro-hint">悬停柱子看当天</span>
          </>
        )}
      </span>
      <svg className="hm-ch-svg" width="100%" height="96" role="img"
        aria-label={`${trend.length < 7 ? "" : "近 7 天"}每天净入金：${trend.map((p) => `${p.date} ${p.weekday} ${fullMoney(p.net, true)} USDT`).join("，")}`}
        onMouseMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const slot = Math.floor((event.clientX - box.left) / (box.width * PLOT_W / 100 / 7));
          const index = slots.indexOf(slot);
          setHover(index >= 0 ? index : null);
        }}
        onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="hm-ch-pos-on" x1="0" x2="0" y1="1" y2="0">
            <stop offset="0" className="hm-sg-pos-from" />
            <stop offset="1" className="hm-sg-pos-to" />
          </linearGradient>
          <linearGradient id="hm-ch-pos-off" x1="0" x2="0" y1="1" y2="0">
            <stop offset="0" className="hm-sg-pos-from" />
            <stop offset="1" className="hm-sg-pos-mute" />
          </linearGradient>
          <linearGradient id="hm-ch-neg" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" className="hm-sg-neg-from" />
            <stop offset="1" className="hm-sg-neg-to" />
          </linearGradient>
          {(["pos", "neg"] as const).map((tone) => (
            <pattern key={tone} id={`hm-ch-hatch-${tone}`} className="hm-ch-hatch" data-tone={tone} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect className="hm-ch-hatch-bg" width="6" height="6" /><rect className="hm-ch-hatch-fg" width="2.4" height="6" />
            </pattern>
          ))}
        </defs>
        <rect className="hm-ch-col" style={cx(slots[active])} x={`${(slots[active] * SLOT + SLOT * 0.08).toFixed(2)}%`} y="0" width={`${(SLOT * 0.84).toFixed(2)}%`} height="95" rx="9" />
        <svg x="0" y="6" width="100%" height="66" overflow="visible">
          <line className="hm-ch-zero" x1="0" x2={`${PLOT_W + 1}%`} y1={`${zero.toFixed(2)}%`} y2={`${zero.toFixed(2)}%`} />
          <text className="hm-ch-tick" x="100%" y={`${zero.toFixed(2)}%`} dy="3.5" textAnchor="end">0</text>
          {trend.map((p, index) => {
            const v = values[index];
            if (v === 0) return null;
            const h = Math.abs(v) / total * 100;
            const y = v > 0 ? zero - h : zero;
            const tone = v > 0 ? "pos" : "neg";
            const title = <title>{`${p.date} ${p.weekday} 净入金 ${fullMoney(p.net, true)} USDT${p.status === "partial" ? "（还没汇总完）" : ""}`}</title>;
            return (
              <Fragment key={p.date}>
                <rect className="hm-ch-bar" data-tone={tone} data-on={index === active || allOn ? "" : undefined} data-partial={p.status === "partial" ? "" : undefined}
                  data-seg-value={Math.abs(v)} style={cx(slots[index])} x={`${(center(slots[index]) - bw / 2).toFixed(2)}%`} width={`${bw.toFixed(2)}%`}
                  y={`${y.toFixed(3)}%`} height={`${h.toFixed(3)}%`} rx="4">{title}</rect>
                {h / 100 * PLOT_H < 2 && <circle className="hm-ch-dot" data-tone={tone} cx={`${center(slots[index]).toFixed(2)}%`} cy={`${zero.toFixed(3)}%`} r="3">{title}</circle>}
              </Fragment>
            );
          })}
        </svg>
        {/* 格宽不足（图舱 ≤312px，1554 主布局）时只写两位日，月份藏起，读数栏已写起止；宽时写完整月-日（v3.1 稿） */}
        {trend.map((p, index) => {
          const [mm, dd] = p.date.split("-");
          return (
            <text key={p.date} className="hm-ch-x" data-on={index === active ? "" : undefined} x={`${center(slots[index]).toFixed(2)}%`} y="91" textAnchor="middle">
              {dd ? <><tspan className="hm-ch-mm">{mm}-</tspan>{dd}</> : p.date}
            </text>
          );
        })}
      </svg>
    </div>
  );
}

export function HomeYesterdayCard({ report, issue, href, error, loading, onRetry }: {
  report: HomeYesterday | null;
  issue?: HomeYesterdayIssue;
  /** 经营日报本月；目标不可达时不传，卡不可点、不写「打开经营日报」（X03）。 */
  href?: string;
  error?: string | null;
  loading?: boolean;
  onRetry?: () => void;
}) {
  if (!report) {
    return (
      <section className="hm-pn hm-brief" data-state="" aria-label="昨日日报">
        <div className="hm-c-hd"><span className="hm-c-t"><i className="hm-sp-dot" aria-hidden /><h2>昨日日报</h2></span></div>
        <div className="hm-brief-state">
          {issue?.kind === "not-ready" ? <BlockState retryKey="home-yesterday" compact state="empty"
            title="日报数据正在准备，稍后再看" detail="准备好后这里显示昨天的数，不显示 0。" onRetry={onRetry} retryLabel="刷新" retrying={loading} />
            : issue?.kind === "calendar-error" ? <BlockState retryKey="home-yesterday" compact state="error"
              title="业务日历加载失败" detail={`${issue.reason}日历加载前无法确定昨天是哪天，昨日日报暂未加载。`} onRetry={onRetry} retrying={loading} />
            : error ? <BlockState retryKey="home-yesterday" compact state="error" title="昨日日报加载失败" detail={error} onRetry={onRetry} />
            : loading ? <BlockState compact state="loading" title="正在加载…" /> : null}
        </div>
      </section>
    );
  }
  const partial = report.status === "partial";
  const v = report.net === null ? 0 : Number(report.net);
  const tone = partial || report.net === null ? undefined : v > 0 ? "pos" : v < 0 ? "neg" : undefined;
  // 净额为 0 时旁边已是「0 USDT」，不再写「净额为 0」（DP-61）。
  const pill = partial ? "还在汇总" : report.net === null ? null : v > 0 ? "净流入" : v < 0 ? "净流出" : null;
  const zone = report.zoneLabel ?? "北京时间";
  const [month, day] = report.date.split("-");
  const activity = report.activity;
  const body = (
    <>
      <div className="hm-spine">
        <span className="hm-sp-top"><span className="hm-sp-tag"><i className="hm-sp-dot" aria-hidden /><h2>昨日日报</h2></span><span className="hm-sp-tz">{zone}</span></span>
        <span className="hm-date">
          <span className="hm-date-day">{day}</span>
          <span className="hm-date-meta">
            <span className="hm-date-ym">{report.year} · {Number(month)} 月</span>
            <span className="hm-date-wd">{report.weekday}{partial ? "·汇总中" : report.status === "full" ? "·全天" : ""}</span>
          </span>
        </span>
        {activity ? (
          <span className="hm-camp">
            <span className="hm-camp-name"><i className="hm-camp-dot" aria-hidden /><span>{activity.name}</span></span>
            <span className="hm-camp-row">
              <span className="hm-camp-track" aria-hidden>{activity.day > 0 && <i data-seg-value={activity.day} data-soft-flat="" style={{ width: `${(Math.min(activity.day, activity.days) / activity.days * 100).toFixed(2)}%` }} />}</span>
              <span className="hm-camp-day">第 {activity.day}/{activity.days} 天</span>
            </span>
            <span className="hm-camp-day"><span>{activity.from}</span> 到 <span>{activity.to}</span></span>
          </span>
        ) : <span className="hm-camp" data-none=""><span className="hm-camp-name"><i className="hm-camp-dot" aria-hidden /><span>昨天没有进行中的活动</span></span></span>}
      </div>
      <div className="hm-b-hero">
        <span className="hm-b-top">
          <span className="hm-b-k">{report.status === "full" ? "昨天全天净入金" : "昨天净入金"}{pill && <span className="hm-pill" data-tone={tone}>{pill}</span>}</span>
          {report.net === null ? <span className="hm-b-sub">还没有数据</span> : <>
            <Money raw={report.net} size={v === 0 ? "n28" : "n30"} signed />
            <span className="hm-b-sub">{partial ? `截至${zone} ${report.asOfClock ?? report.asOf.slice(11, 16)} · 还没汇总完` : `按${zone} ${report.date} 00:00 到 24:00 统计`}</span>
          </>}
        </span>
        <span className="hm-b-foot">
          <span className="hm-b-eq">外部已入账 − 已完成提现</span>
          {href && <span className="hm-b-cta">打开经营日报<ChevronRight size={13} aria-hidden /></span>}
        </span>
      </div>
      <YesterdayChart trend={report.trend} trendRange={report.trendRange} asOfClock={report.asOfClock ?? report.asOf.slice(11, 16)} />
    </>
  );
  return href
    ? <Link className="hm-pn hm-brief" href={href} prefetch={false} aria-label="昨日日报，打开经营日报本月">{body}</Link>
    : <section className="hm-pn hm-brief" aria-label="昨日日报">{body}</section>;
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
  // 各来源读回时刻不同：每项写自己的时分，悬停看完整时间（ST-43、TX-26）；同一分钟的只写一次。
  const readTimes = (...blocks: (Block<unknown> | null | undefined)[]) => clock ? []
    : [...new Map(blocks.flatMap((block) => (block?.readAt != null ? [[businessClock(block.readAt), block.readAt] as const] : []))).entries()];
  const readTime = ([text, at]: readonly [string, number]) => <time dateTime={new Date(at).toISOString()} title={businessStamp(at)}>{text}</time>;
  const timeTail = (...blocks: (Block<unknown> | null | undefined)[]) => {
    const times = readTimes(...blocks);
    return times.length > 0 && <span className="hm-at"> · {times.map((time, index) => <Fragment key={time[0]}>{index > 0 && "、"}{readTime(time)}</Fragment>)} 读取</span>;
  };
  const dash = <Dash size="n22" />;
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
    { label: "运行中", value: dv.running, color: "run", all: "全部运行中" },
    { label: "等待启动", value: dv.waitingActivation, color: "wait", all: "全部等待启动" },
    { label: "已停用", value: dv.stopped, color: "stop", all: "全部已停用" },
    { label: "其他", value: other, color: "other", all: "全部是其他状态" },
  ] : [];
  // 只有一类时不画组成条，一句话写这一类和台数；这时总数就是这一类的数，不再写「共 N 台」（DP-61、DP-62、ST-64）。
  const present = segs.filter((s) => s.value > 0);
  const only = present.length === 1 ? present[0] : null;
  const devTime = readTimes(devices)[0];
  const devTotal = dv && dv.total > 0 && !only ? <>共 <b>{fmtNum(dv.total)}</b> 台</> : null;
  const heroInner = (main: ReactNode) => <>{main}{hrefs.devices && <ChevronRight className="hm-chev" size={18} aria-hidden />}</>;
  const DevHero = ({ children }: { children: ReactNode }) => hrefs.devices
    ? <Link className="hm-dev-hero" href={hrefs.devices} prefetch={false} aria-label={`${HOME_METRIC_TARGETS.devices.label}：${only ? `${fmtNum(only.value)} 台${only.all}` : dv ? `${fmtNum(dv.running)} 台运行中` : ""}`}>{heroInner(children)}</Link>
    : <div className="hm-dev-hero">{children}</div>;
  return (
    <section className="hm-dom hm-cur" aria-label="当前存量">
      <div className="hm-dom-hd"><h2>当前存量</h2><span className="hm-dom-sub">{clock && clockAt != null ? <><time dateTime={new Date(clockAt).toISOString()} title={businessStamp(clockAt)}>{clock}</time> 时的数量 · </> : ""}不随时段变</span></div>
      <div className="hm-cur-grid" data-n={(devices ? 1 : 0) + (withdrawProcessing || exchange || reward ? 1 : 0)}>
        {devices && (
          <article className="hm-pn hm-dev" aria-label="设备状态">
            <CardHead icon={Server} title={!dv || dv.total === 0 ? <MetricLink name="设备状态 · 当前" href={hrefs.devices} target="devices" /> : "设备状态 · 当前"}
              end={(devTime || devTotal) ? <span className="hm-chip">{devTime && <>{readTime(devTime)} 读取</>}{devTime && devTotal && " · "}{devTotal}</span> : undefined}>
              <Explain label="设备怎么算" content="此刻的用户设备，不含手机，不随时段变。其他 = 总数减去运行中、等待启动、已停用。等待启动包含待激活、等待初始化和旧任务未结清的设备。" />
            </CardHead>
            {/* 读取失败、加载中或没有设备时下面没有设备链接，标题就是去设备页的入口（CP-30，同一个去处）；有数时入口在大数字上，标题不再重复 */}
            {!dv ? <p className="hm-cnote" role={devices.error ? "alert" : "status"}><Unread name="设备数据" block={devices} /></p>
              : dv.total === 0 ? <p className="hm-cnote">现在没有设备</p>
              : only ? (
                <DevHero><span className="hm-num" data-size="n34"><span className="hm-i">{fmtNum(only.value)}</span><span className="hm-lab">台{only.all}</span></span></DevHero>
              ) : (
              <>
                <DevHero><span className="hm-num" data-size="n34"><span className="hm-i">{fmtNum(dv.running)}</span><span className="hm-lab">台运行中</span></span></DevHero>
                <div className="hm-segbar" role="img" aria-label={`设备状态分布：${segs.map((s) => `${s.label} ${fmtNum(s.value)} 台`).join("，")}`}>
                  {segs.filter((s) => s.value > 0).map((s) => <i key={s.label} data-c={s.color} data-seg-value={s.value} title={`${s.label} ${fmtNum(s.value)} 台`} style={{ flex: `${s.value} 1 0` }} />)}
                </div>
                <div className="hm-tiles">
                  {segs.slice(1).map((s) => (
                    <div key={s.label} className="hm-tile">
                      <span className="hm-tk"><i className="hm-dot" data-c={s.color} aria-hidden />{s.label}</span>
                      <Count n={s.value} unit="台" size="n20" />
                    </div>
                  ))}
                </div>
              </>
            )}
          </article>
        )}
        {(withdrawProcessing || exchange || reward) && (
          <article className="hm-pn hm-stock" aria-label="当前三项">
            <div className="hm-stks">
              {withdrawProcessing && (
                <StockRow href={withdrawProcessing.error || reviewPending?.error ? undefined : hrefs.withdraw} title="提现 · 系统处理中"
                  value={withdrawProcessing.data === null ? dash : <Count n={withdrawProcessing.data} unit="笔" size="n22" />}
                  sub={<>
                    {withdrawProcessing.data === null ? <Unread name="系统处理中提现" block={withdrawProcessing} /> : withdrawProcessing.data ? "系统在打款，不用人工处理" : "现在没有在打款的提现"}
                    {reviewPending && <> · {reviewPending.data === null ? <Unread name="待审核提现" block={reviewPending} /> : `待审核 ${fmtNum(reviewPending.data)} 笔`}</>}
                    {timeTail(withdrawProcessing, reviewPending)}
                  </>} />
              )}
              {exchange && (
                <StockRow href={exchange.error ? undefined : hrefs.exchange} title="兑换排队"
                  value={exchange.data === null ? dash : <Count n={exchange.data.depth} unit="笔" size="n22" />}
                  sub={<>
                    {exchange.data === null ? <Unread name="兑换排队" block={exchange} />
                      : exchange.data.depth === 0 ? "现在没有排队"
                        : exchange.data.estimateHours === null ? "预计处理时长未设置" : `预计处理时长 ${fmtNum(exchange.data.estimateHours)} 小时（设置值）`}
                    {timeTail(exchange)}
                  </>} />
              )}
              {reward && (
                <StockRow href={reward.data === null ? undefined : hrefs.reward} title={referral ? "奖励待结算" : "活动奖励待结算"} subLink={activityLinked || Boolean(rewardDetail?.error)}
                  value={reward.data === null ? dash : <Count n={reward.data} unit={referral ? "人" : "项"} size="n22" />}
                  sub={<>
                    {reward.data === null ? <Unread name={referral ? "待结算新人" : "活动奖励"} block={reward} />
                      : <span className="hm-clause">{referral ? "新人奖励按人" : "活动奖励按项"}</span>}
                    {activity && <> · <span className="hm-clause">{activity}</span></>}
                    {timeTail(reward, rewardDetail)}
                  </>} />
              )}
            </div>
          </article>
        )}
      </div>
    </section>
  );
}

/* ---------- 版式 ---------- */

/**
 * v3.1 版式：有待办时「待处理 | 昨日日报」一行在上，下面「经营数据 | 当前存量」（<1860 上下叠，≥1860 并排）。
 * 没有待办时确认条在最上，昨日日报落到两个域下面通栏；看不到待办来源时昨日日报在最上。没有日报时整块收起，不留空位。
 */
export function HomeBento({ business, pending, pendingMode, yesterday, current }: {
  business?: ReactNode;
  pending?: ReactNode;
  pendingMode: "busy" | "calm" | "none";
  yesterday?: ReactNode;
  current?: ReactNode;
}) {
  return (
    <div className="hm-home" data-pend={pendingMode}>
      {pendingMode === "busy" && <div className="hm-top" data-brief={yesterday ? "" : undefined}>{pending}{yesterday}</div>}
      {pendingMode === "calm" && pending}
      {pendingMode === "none" && yesterday}
      {(business || current) && <div className="hm-bento" data-single={business && current ? undefined : ""}>{business}{current}</div>}
      {pendingMode === "calm" && yesterday}
    </div>
  );
}
