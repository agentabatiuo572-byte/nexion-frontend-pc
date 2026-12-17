"use client";

/**
 * 今日概览首屏以下五块（常开卡片，视觉合同 home-folds.html）：
 * 资金明细、风险与开关、资金进出、用户与转化、关键指标。
 * 权限按账号裁剪，缺权不显示、不发请求；每卡右上角最多一个「查看…」（VS-06）；
 * 关键指标和今日提现有读权即随页面读取；漏斗只在点「读取各步人数」或卡内「重试」时读取（每读一次记审计）。
 */
import "./folds.css";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { ArrowLeftRight, ChevronRight, ShieldAlert, Target, Users, Wallet, XCircle, type LucideIcon } from "lucide-react";
import { AutoGloss } from "@/app/components/kit/gloss";
import { BlockState, Button, Explain, Fact, Facts, Modal, StatusTag, TrendLines } from "@/app/components/rd";
import type { B0BusinessSummary, B0Kpi, B0SummaryPeriod, fetchB0Redemption } from "@/lib/admin/b0-client";
import type { B0Blocks } from "@/lib/admin/b0-access";
import { absoluteUnitsText, decimalValues } from "@/lib/admin/b0-decimal";
import type { B2LiquidityHistory } from "@/lib/admin/b-restoration-client";
import type { BLedger, BLiquidity, BRiskRadar } from "@/lib/admin/b-client";
import { fetchB3Dashboard, type B3Dashboard } from "@/lib/admin/b3-client";
import type { fetchD1TopupOverview } from "@/lib/admin/d-client";
import { rollupKpiPassState } from "@/lib/admin/dashboard-number";
import { businessStamp, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { compareDecimal } from "@/lib/admin/f1-rank-benefit";
import { liabilityDisplayName } from "@/lib/admin/liability-labels";
import { B5_PATH } from "@/lib/admin/risk-feed";
import { operatorCopyText } from "@/lib/admin/operator-copy";
import { GIFT_CODE_GATE } from "@/lib/admin/j1-gates";
import { UNAVAILABLE_GATES, byGateDisplayOrder } from "@/lib/admin/j-client";
import { amountDisplay, fmtAmount, fmtAmountCompact, fmtConfigPct, fmtNum, fmtPct } from "@/lib/format";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { Money } from "./home";
import { PERIODS, moneyText } from "./period";
import type { FundLevel } from "./status";
import type { Block } from "./use-block";

export type B0Redemption = Awaited<ReturnType<typeof fetchB0Redemption>>;
export type B0Topup = Awaited<ReturnType<typeof fetchD1TopupOverview>>;

type Reach = (href: string, read?: string | readonly string[]) => boolean;
type MeterTone = "ok" | "warn" | "danger";

const usdt = (value: number) => `${fmtAmount(value)} USDT`;
const exactUsdt = (value: number | string) => `${amountDisplay(value)} USDT`;
/** JS 数值转十进制字符串，去掉浮点加减噪点，供 Money 渲染及悬停全值。 */
const numRaw = (value: number) => (Number.isFinite(value) ? String(Number(value.toFixed(6))) : "0");
const wanToUsdt = (wan: number) => Number((wan * 10_000).toFixed(6));
/** 充值渠道显示名：接口叫「银行卡支付」，页面统一叫「银行卡」（DT-14），接口名不动。 */
const channelName = (channel: string) => (channel === "银行卡支付" ? "银行卡" : channel);
const FUNNEL_FILTERS = { cohort: "ALL", phase: "ALL", ref: "ALL" };
/** T10：少于 5 人不算比例。 */
const SMALL_SAMPLE = 5;
const ZERO_DECIMAL = /^0(?:\.0*)?$/;

/** 目标写成 >95%，页面上写 > 95%。 */
function targetText(value: string) {
  return operatorCopyText(value).replace(/^([<>])\s*/, "$1 ");
}

function Count({ n, unit }: { n: number; unit?: string }) {
  return (
    <span className="hm-num" data-zero={n === 0 ? "" : undefined}>
      <span className="hm-i">{fmtNum(n)}</span>
      {unit && <span className="hm-u">{unit}</span>}
    </span>
  );
}

/** 横幅「查看风险与开关」同页锚点链接：写 #b0-risk，滚动到风险卡并将焦点交给标题 h2（CP-30、B0-01）。 */
export function HomeRiskLink({ foldsRef }: { foldsRef: RefObject<HTMLDivElement | null> }) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const risk = foldsRef.current?.querySelector<HTMLElement>('[data-fold="risk"]');
    if (!risk) return;
    event.preventDefault();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#b0-risk`);
    const behavior = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    risk.scrollIntoView({ block: "nearest", behavior });
    risk.querySelector<HTMLElement>("[data-section-focus]")?.focus({ preventScroll: true });
  };
  return (
    <a className="rd-btn" data-variant="secondary" data-size="md" href="#b0-risk" onClick={onClick}>
      <span className="rd-btn-face">查看风险与开关</span>
    </a>
  );
}

/** 卡片头：图标 + 标题（可选问号）+ 摘要 + 右上唯一入口（可达才显示）。 */
function CardHead({ icon: Icon, title, titleFocus, titleExtra, summary, linkText, href, read, reach }: {
  icon: LucideIcon;
  title: string;
  titleFocus?: boolean;
  titleExtra?: ReactNode;
  summary: ReactNode;
  linkText?: string;
  href?: string;
  read?: string | readonly string[];
  reach: Reach;
}) {
  return (
    <div className="fc-hd">
      <div className="fc-tl">
        <span className="fc-t">
          <span className="fc-ic" aria-hidden><Icon size={14} strokeWidth={1.9} /></span>
          <h2 tabIndex={titleFocus ? -1 : undefined} data-section-focus={titleFocus ? "" : undefined}>{title}</h2>
          {titleExtra}
        </span>
        {summary && <span className="fc-sum">{summary}</span>}
      </div>
      {linkText && href && reach(href, read) && (
        <Link className="fc-link" href={href} prefetch={false}>{linkText}</Link>
      )}
    </div>
  );
}

/**
 * 阈值尺（视觉合同 home-folds.html .mt）：
 * 几条线挨得近（< 尺长 22%）或紧贴左右边界时，线名自动切为尺下右对齐图例，轨道上保留 2px 刻度，保证 743.5% 等高值绝不重叠。
 */
function FoldMeter({ ariaLabel, rows, marks, max }: {
  ariaLabel: string;
  rows: readonly { key: string; label: string; value: number | null; text: string; tone: MeterTone }[];
  marks: readonly { key: string; text: string; value: number; tone: MeterTone }[];
  max: number;
}) {
  const safeMax = Math.max(max, 1);
  const pos = (v: number) => Math.min(100, Math.max(0, (v / safeMax) * 100));
  const crowded = marks.some((m, i) => {
    const p = pos(m.value);
    if (p < 12 || p > 88) return true;
    return i > 0 && Math.abs(p - pos(marks[i - 1].value)) < 22;
  });
  const marksSentence = marks.map((m) => m.text).join("，");
  return (
    <div className="fc-mt" aria-label={ariaLabel}>
      {rows.map((r) => (
        <div key={r.key} className="fc-mt-row">
          <div className="fc-mt-hd">
            <span>{r.label}</span>
            <b data-tone={r.tone === "ok" ? undefined : r.tone}>{r.text}</b>
          </div>
          <div className="fc-mt-track" role="img" aria-label={`${r.label} ${r.text}，${marksSentence}`}>
            {r.value !== null && r.value > 0 && (
              <i data-tone={r.tone} data-seg-value={r.value} data-soft-flat="" style={{ width: `${pos(r.value).toFixed(2)}%` }} />
            )}
            {marks.map((m) => (
              <s key={m.key} data-tone={m.tone} style={{ left: `${pos(m.value).toFixed(2)}%` }} />
            ))}
          </div>
        </div>
      ))}
      <div className="fc-mt-scale" data-legend={crowded ? "" : undefined} aria-hidden>
        {marks.map((m) => (
          <span key={m.key} data-tone={m.tone} style={crowded ? undefined : { left: `${pos(m.value).toFixed(2)}%` }}>
            {m.text}
          </span>
        ))}
      </div>
    </div>
  );
}

/** 横向条列表（视觉合同 home-folds.html .bl）。 */
function FoldBarList({ ariaLabel, tone, two, max: explicitMax, rows }: {
  ariaLabel: string;
  tone: "money" | "in" | "out" | "users";
  two?: boolean;
  max?: number;
  rows: readonly { key: string; label: ReactNode; value: number | null; text: ReactNode }[];
}) {
  const max = explicitMax ?? Math.max(0, ...rows.map((r) => r.value ?? 0));
  return (
    <ul className="fc-bl" data-tone={tone} data-two={two ? "" : undefined} aria-label={ariaLabel}>
      {rows.map((r) => {
        const v = r.value ?? 0;
        const w = max > 0 && v > 0 ? Math.min(100, Math.max((v / max) * 100, 1.5)) : 0;
        return (
          <li key={r.key}>
            <span className="fc-bn">{r.label}</span>
            <span className="fc-bv">{r.text}</span>
            <span className="fc-bt" aria-hidden>
              {v > 0 && <i data-seg-value={v} data-soft-flat="" style={{ width: `${w.toFixed(2)}%` }} />}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** 迷你竖柱图（未来 7 天到期 / 每天或每月新注册）。非零柱顶印读数；超过 12 根只印峰值；隐藏数值表供读屏读取（CP-49）。 */
function MiniBars({ ariaLabel, tone, floor = 0, hiLast, hiText, colHeader = "日期", seriesName, points, formatLabel, formatTip, formatCell }: {
  ariaLabel: string;
  tone: "money" | "users";
  floor?: number;
  hiLast?: boolean;
  hiText?: string;
  colHeader?: string;
  seriesName: string;
  points: readonly { key: string; label: string; fullLabel?: string; value: number }[];
  formatLabel: (value: number) => string;
  formatTip: (point: { key: string; label: string; value: number }) => string;
  formatCell: (value: number) => string;
}) {
  const max = Math.max(0, ...points.map((p) => p.value));
  const scale = Math.max(max, floor, 1);
  let peakAt = -1;
  points.forEach((p, i) => { if (peakAt < 0 || p.value > points[peakAt].value) peakAt = i; });
  const showAll = points.length <= 12;
  const hasHi = Boolean(hiLast && points.length > 0 && points[points.length - 1].value > 0);
  return (
    <>
      <div className="fc-mc" data-tone={tone} data-has-hi={hasHi ? "" : undefined} aria-hidden>
        {points.map((p, i) => {
          const hi = Boolean(hiLast && i === points.length - 1);
          const muted = tone === "users" && hasHi && !hi;
          const showVal = p.value > 0 && (showAll || i === peakAt);
          const showAxis = showAll || i === 0 || hi || i === peakAt;
          return (
            <div key={p.key} data-hi={hi ? "" : undefined} title={formatTip(p)}>
              {showVal && <b className="fc-mv">{formatLabel(p.value)}</b>}
              {p.value > 0
                ? <i data-seg-value={muted ? undefined : p.value} style={{ height: `${Math.max(4, (p.value / scale) * 62).toFixed(1)}%` }} />
                : <i className="fc-mc-zero" />}
              <span>{showAxis ? (hi && hiText ? hiText : p.label) : ""}</span>
            </div>
          );
        })}
      </div>
      <div className="rd-sr-only">
        <table>
          <caption>{ariaLabel}</caption>
          <thead><tr><th>{colHeader}</th><th>{seriesName}</th></tr></thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.key}>
                <td>{p.fullLabel ?? p.label}</td>
                <td>{formatCell(p.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ══════════ 1. 资金明细 ══════════ */

export function runwayForecast(runway: BLiquidity["runway"]) {
  const exactAmounts = runway.map((item) => item.valueUsdt);
  const amounts = exactAmounts.length === 7 && exactAmounts.every((amount) => amount !== undefined)
    ? exactAmounts
    : runway.map((item) => wanToUsdt(item.valueWan));
  const points = runway.map((item, index) => ({ key: item.day, label: item.day.slice(5), value: amounts[index] }));
  const total = amounts.reduce((sum, amount) => {
    const { currentUnits, previousUnits, scale } = decimalValues(sum, amount);
    const units = currentUnits + previousUnits;
    return (units < 0 ? "-" : "") + absoluteUnitsText(units, scale);
  }, "0");
  return { points, total };
}

export function runwayDueTotal(liquidity: BLiquidity, dailyTotal?: string) {
  return liquidity.dueUsdt7d ?? liquidity.runwayTotalUsdt
    ?? (liquidity.runway.length === 7 ? dailyTotal ?? runwayForecast(liquidity.runway).total : undefined);
}

export function FundFold({ ledger, liquidity, error, retrying, onRetry, alert, level, clock, reach, linkInBrief }: {
  ledger: BLedger | null;
  liquidity: BLiquidity | null;
  error: string | null;
  retrying: boolean;
  onRetry?: () => void;
  alert: boolean;
  level: FundLevel;
  clock: string | null;
  reach: Reach;
  /** 结论横幅已经给了去资金总览的入口。 */
  linkInBrief?: boolean;
}) {
  const net = ledger ? Number((ledger.reserveUsd - ledger.liabilitiesUsd).toFixed(6)) : 0;
  const allAccounts = ledger?.accounts ?? [];
  const totalCategories = allAccounts.length || 9;
  const accounts = allAccounts.filter((item) => item.amount > 0).sort((a, b) => b.amount - a.amount);
  const others = Number(accounts.slice(3).reduce((sum, item) => sum + item.amount, 0).toFixed(6));
  const { points: dueRows, total: dailyTotal } = runwayForecast(liquidity?.runway ?? []);
  const dueSum = liquidity ? runwayDueTotal(liquidity, dailyTotal) : undefined;
  const dueDays = dueRows.filter((row) => row.value > 0);
  const coverTone: MeterTone = !ledger ? "ok"
    : (ledger.redlineBreached || ledger.coverageRatio < ledger.redlinePct) ? "danger"
      : ledger.coverageRatio < ledger.healthyPct ? "warn" : "ok";

  const dueExplainContent = `每天预计要付的金额，按「资金储备与应付款」的预测设置，把纳入的项目（提现、利息、创世节点收益等）逐日加总，是预测，不是历史。${clock ? `数据时间 ${clock}。` : ""}`;
  const summary: ReactNode = error ? null
    : !ledger || !liquidity ? "正在加载…"
      : (() => {
        const word = net > 0 ? "储备多于应付款" : net === 0 ? "储备与应付款持平" : "储备不够付应付款";
        let dueNode: ReactNode;
        if (dueSum !== undefined && compareDecimal(dueSum, "0") === 0) {
          dueNode = <>，<Explain label="到期怎么算" content={dueExplainContent}>未来 7 天没有到期</Explain></>;
        } else if (dueDays.length > 0) {
          dueNode = `，未来 7 天有 ${dueDays.length} 天到期`;
        } else if (dueSum !== undefined) {
          dueNode = <>，<Explain label="到期怎么算" content={`${dueExplainContent}非零的逐日金额小于 0.01 USDT。`}>未来 7 天有到期，共 {exactUsdt(dueSum)}</Explain></>;
        }
        const sentence = <span>{word}{dueNode}</span>;
        if (level === "danger") return <><span className="fc-pill" data-tone="danger">资金告警</span>{sentence}</>;
        if (level === "warn") return <><span className="fc-pill" data-tone="warn">资金需要注意</span>{sentence}</>;
        return sentence;
      })();

  const cardAlert = !error && ledger && liquidity && alert ? (level === "danger" ? "danger" : "warn") : undefined;
  const canPoolDue = reach("/finance/pool?tab=due&maturity=7d", ["overview_b2_read", "finance_d3_read"]);

  return (
    <article className="hm-pn fc" data-k="fund" data-fold="fund" data-alert={cardAlert} aria-label="资金明细">
      <CardHead
        icon={Wallet}
        title="资金明细"
        summary={summary}
        linkText={linkInBrief ? undefined : "查看资金与应付款总览"}
        href="/overview/dual-ledger"
        reach={reach}
      />
      {error ? (
        <BlockState retryKey="fold-fund" compact state="error" title="资金数据加载失败" detail={error} onRetry={onRetry} retrying={retrying} />
      ) : !ledger || !liquidity ? (
        <BlockState compact state="loading" title="正在加载…" />
      ) : (
        <>
          <div className="fd-top">
            <div className="fz-ledger">
              <div className="fc-lc">
                <span className="fc-lk"><AutoGloss>可用储备</AutoGloss></span>
                <Money raw={numRaw(ledger.reserveUsd)} size="n20" />
              </div>
              <div className="fc-lc">
                <span className="fc-lk"><AutoGloss>应付款</AutoGloss></span>
                <Money raw={numRaw(ledger.liabilitiesUsd)} size="n20" />
              </div>
              <div className="fc-lc">
                <span className="fc-lk">
                  <AutoGloss>差额（储备 − 应付款）</AutoGloss>
                  <span className="fc-tag" data-tone={net > 0 ? "ok" : net < 0 ? "danger" : undefined}>
                    {net > 0 ? "有富余" : net === 0 ? "持平" : "不够付"}
                  </span>
                </span>
                <Money raw={numRaw(net)} size="n20" />
              </div>
            </div>
            <FoldMeter
              ariaLabel="覆盖率和红线、健康线"
              rows={[{
                key: "coverage",
                label: "覆盖率（储备 ÷ 应付款）",
                value: ledger.coverageRatio,
                text: fmtPct(ledger.coverageRatio),
                tone: coverTone,
              }]}
              marks={[
                { key: "redline", text: `红线 ${fmtConfigPct(ledger.redlinePct)}`, value: ledger.redlinePct, tone: "danger" },
                { key: "healthy", text: `健康线 ${fmtConfigPct(ledger.healthyPct)}`, value: ledger.healthyPct, tone: "ok" },
              ]}
              max={Math.max(ledger.coverageRatio, ledger.healthyPct, ledger.redlinePct, 1) * 1.25}
            />
          </div>

          <div className="fd-cols" data-solo={dueDays.length === 0 ? "" : undefined}>
            <section aria-label="应付款最多的几类">
              <h3 className="fc-sub">
                <span>应付款最多的几类</span>
                {canPoolDue
                  ? <Link className="fc-sub-a" href="/finance/pool?tab=due&maturity=7d" prefetch={false}>全部 {totalCategories} 类<ChevronRight size={12} aria-hidden /></Link>
                  : <em>共 {totalCategories} 类</em>}
              </h3>
              {accounts.length === 0 ? (
                <div className="fc-calm"><i className="fc-z-dot" aria-hidden />目前没有应付款</div>
              ) : accounts.length === 1 ? (
                <div className="fc-calm">
                  <i className="fc-z-dot" aria-hidden />
                  全部是{liabilityDisplayName(accounts[0].key, operatorCopyText(accounts[0].label))}，{usdt(accounts[0].amount)}
                </div>
              ) : (
                <FoldBarList
                  ariaLabel="应付款最多的几类"
                  tone="money"
                  two={dueDays.length === 0}
                  rows={[
                    ...accounts.slice(0, 3).map((item) => ({
                      key: item.key,
                      label: liabilityDisplayName(item.key, operatorCopyText(item.label)),
                      value: item.amount,
                      text: <Money raw={numRaw(item.amount)} />,
                    })),
                    ...(others > 0 ? [{
                      key: "others",
                      label: `其他 ${accounts.length - 3} 类`,
                      value: others,
                      text: <Money raw={numRaw(others)} />,
                    }] : []),
                  ]}
                />
              )}
            </section>

            {dueDays.length > 0 && (
              <section aria-label="未来 7 天到期">
                <h3 className="fc-sub">
                  <Explain label="到期怎么算" content={dueExplainContent}>
                    未来 7 天到期
                  </Explain>
                  <em>共 {exactUsdt(dueSum ?? dailyTotal)} · 预测</em>
                </h3>
                {dueDays.length > 1 ? (
                  <MiniBars
                    ariaLabel="未来 7 天每天到期金额"
                    tone="money"
                    seriesName="到期"
                    points={dueRows}
                    formatLabel={(value) => fmtAmountCompact(value)}
                    formatTip={(point) => `${point.label} 到期 ${exactUsdt(point.value)}`}
                    formatCell={exactUsdt}
                  />
                ) : (
                  <div className="fc-calm" data-grow="">
                    <i className="fc-z-dot" aria-hidden />
                    只有 {dueDays[0].label} 到期，{exactUsdt(dueDays[0].value)}
                  </div>
                )}
              </section>
            )}
          </div>
        </>
      )}
    </article>
  );
}

/* ══════════ 2. 风险与开关 ══════════ */

const GATE_NAMES: Record<string, string> = { withdraw: "提现", exchange: "兑换", staking: "质押", genesis: "创世节点", trial: "免费试用", [GIFT_CODE_GATE.key]: GIFT_CODE_GATE.name };

/** 暂不可用的业务和 J1 用同一份清单：不列、不计数、不提醒。 */
export function availableGates(risk: BRiskRadar) {
  return risk.gates.filter((gate) => !UNAVAILABLE_GATES[gate.dom]).sort((a, b) => byGateDisplayOrder(a.dom, b.dom));
}

export function pressureLevel(ledger: BLedger | null, risk: BRiskRadar | null) {
  if (!ledger || !risk) return { flow: "ok", backlog: "ok", worst: "ok" } as const;
  const flow = risk.bankRunSeverity === "p0" ? "danger" : risk.bankRunSeverity === "p1" ? "warn" : "ok";
  const backlog = ledger.backlogSeverity === "p0" ? "danger" : ledger.backlogSeverity === "p1" ? "warn" : "ok";
  return { flow, backlog, worst: flow === "danger" || backlog === "danger" ? "danger" : flow === "warn" || backlog === "warn" ? "warn" : "ok" } as const;
}

export function RiskFold({ ledger, risk, error, retrying, onRetry, alert, reach, linkInBrief, closedFallbackKeys }: {
  ledger: BLedger | null;
  risk: BRiskRadar | null;
  error: string | null;
  retrying: boolean;
  onRetry?: () => void;
  alert: boolean;
  reach: Reach;
  /** 结论横幅已经给了去开关页的入口。 */
  linkInBrief?: boolean;
  closedFallbackKeys?: readonly string[];
}) {
  const gates = risk ? availableGates(risk) : [];
  const closed = risk ? gates.filter((gate) => !gate.on)
    : (closedFallbackKeys ?? []).map((dom) => ({ dom, nm: GATE_NAMES[dom] ?? dom, unset: undefined }));
  const canSwitch = !linkInBrief && reach("/emergency/kill-switch");
  const pressure = pressureLevel(ledger, risk);
  const bankRunPct = ledger?.reserveUsd === 0 ? null : risk?.bankRunRatio ?? null;
  const alertTone = pressure.worst === "danger" ? "danger" : "warn";
  const cardAlert = closed.length > 0 || (!error && ledger && risk && (alert || pressure.worst !== "ok")) ? alertTone : undefined;

  const summary: ReactNode = error ? null
    : !ledger || !risk ? closed.length ? null : "正在加载…"
      : (
        <>
          {pressure.worst !== "ok" && (
            <span className="fc-pill" data-tone={pressure.worst}>
              提现压力达到{pressure.worst === "danger" ? "红线" : "黄线"}
            </span>
          )}
          {closed.length > 0 && (
            <span className="fc-pill" data-tone="warn">{closed.length} 个业务已关停</span>
          )}
          {!risk.k4ScoringAvailable ? <span>异常账户暂未统计</span>
            : risk.flaggedAccounts === 0 ? <span>没有异常账户</span> : null}
          {closed.length === 0 && (
            <span className="fc-gate-all">
              {gates.length} 个业务都开着
              {canSwitch && (
                <Link className="fc-weak-a" href="/emergency/kill-switch" prefetch={false}>
                  业务开关<ChevronRight size={12} aria-hidden />
                </Link>
              )}
            </span>
          )}
        </>
      );

  const quiet = Boolean(ledger && risk && risk.bankRunRatio === 0 && (ledger.pressureRatio === 0 || (ledger.pressureRatio === null && ledger.queueBacklogUsd === 0)));

  const list = ledger && risk ? (
    <ul className="fc-rl">
      <li>
        <span>
          <Explain label="异常账户怎么算" content="风控按当前评分规则标记的账户数。等待重新评分的账户不算在内，它们在待处理里。">
            异常账户
          </Explain>
        </span>
        <span className="fc-rv" data-tone={risk.k4ScoringAvailable && risk.flaggedAccounts > 0 ? "warn" : undefined}>
          {risk.k4ScoringAvailable ? <Count n={risk.flaggedAccounts} unit="个" /> : "暂未统计"}
        </span>
      </li>
      <li>
        <span>
          <Explain label="进行中的提现怎么算" content="所有还没结束的提现单：等审核、打款中，也包括被拒或打款失败、钱还没退回的单，测试账号也算。所以比待处理里的待审核提现多。">
            进行中的提现（含待退回）
          </Explain>
        </span>
        <span className="fc-rv">
          <span className="fc-cnt-w">{fmtNum(ledger.queueBacklogCount)} 笔</span>
          <Money raw={numRaw(ledger.queueBacklogUsd)} />
        </span>
      </li>
      <li>
        <span>
          <Explain
            label="风险评分均值怎么算"
            content={(
              <>
                进行中的提现单的风险分平均，满分 100，70 分以上算高危。没有风险分的单按 0 算，所以可能比提现审核页低，单笔看提现审核页。
                {reach("/risk/scoring") && <> <Link className="rd-link" href="/risk/scoring" prefetch={false}>风险评分规则</Link></>}
              </>
            )}
          >
            提现风险评分均值
          </Explain>
        </span>
        <span className="fc-rv">
          {ledger.queueBacklogCount === 0 ? (
            <>
              <span className="fc-cnt-w">没有进行中的提现</span>
              <span className="hm-num" data-zero=""><span className="hm-i">—</span></span>
            </>
          ) : (
            <Count n={ledger.avgRiskScore} />
          )}
        </span>
      </li>
    </ul>
  ) : null;

  return (
    <article id="b0-risk" className="hm-pn fc" data-k="risk" data-fold="risk" data-alert={cardAlert} aria-label="风险与开关">
      <CardHead
        icon={ShieldAlert}
        title="风险与开关"
        titleFocus
        summary={summary}
        linkText="查看风险提醒"
        href={`${B5_PATH}?from=home`}
        reach={reach}
      />
      {error ? (
        <div className="fc-stack">
          <BlockState retryKey="fold-risk" compact state="error" title="风险数据加载失败" detail={error} onRetry={onRetry} retrying={retrying} />
          {canSwitch && !closed.length && <Link className="fc-weak-a" href="/emergency/kill-switch" prefetch={false}>查看或恢复业务开关<ChevronRight size={12} aria-hidden /></Link>}
        </div>
      ) : (!ledger || !risk) && !closed.length ? (
        <div className="fc-stack">
          <BlockState compact state="loading" title="正在加载…" />
          {canSwitch && <Link className="fc-weak-a" href="/emergency/kill-switch" prefetch={false}>查看或恢复业务开关<ChevronRight size={12} aria-hidden /></Link>}
        </div>
      ) : null}
      {closed.map((gate) => (
        <div key={gate.dom} className="fc-gate">
          <span className="fc-gate-l">
            <b>{GATE_NAMES[gate.dom] ?? gate.nm}</b>
            <StatusTag
              tone="warn"
              icon={XCircle}
              explain={!risk
                ? "这项业务没有开启。到「紧急停用开关」页查看原因。"
                : gate.unset
                  ? "这个开关当前没有有效配置，系统按关闭处理，用户现在用不了这项业务。要开放，到「紧急停用开关」页提交恢复审批。"
                  : "有人关了这项业务，用户现在用不了。为什么关、怎么恢复，到「紧急停用开关」页看。"}
            >
              {risk ? "已关停" : "未开启"}
            </StatusTag>
            <span className="fc-gd">
              {!risk ? "用户现在用不了" : gate.unset ? "未配置，按关闭处理，用户现在用不了" : "有人关了这项业务，用户现在用不了"}
            </span>
          </span>
          {canSwitch && (
            <Link className="fc-gate-a" href="/emergency/kill-switch" prefetch={false}>到紧急停用开关恢复</Link>
          )}
        </div>
      ))}
      {!error && ledger && risk && (
        <>
          {quiet ? (
            <>
              <div className="fc-calm">
                <i className="fc-ok-dot" aria-hidden />
                <span>
                  {ledger.pressureRatio === null
                    ? "储备为 0，近 24 小时没有提现申请，也没有待提现"
                    : `近 24 小时申请、待提现总额都占储备 ${fmtPct(0)}`}
                  ；黄线 {fmtConfigPct(risk.bankRunYellowPct)}、红线 {fmtConfigPct(risk.bankRunRedlinePct)}
                </span>
              </div>
              <div className="rk-body" data-solo="">{list}</div>
            </>
          ) : (
            <div className="rk-body">
              <div>
                <FoldMeter
                  ariaLabel="提现压力和黄线、红线"
                  rows={[
                    {
                      key: "flow",
                      label: "近 24 小时提现申请占储备",
                      value: bankRunPct,
                      text: bankRunPct === null ? "储备为 0" : fmtPct(bankRunPct),
                      tone: pressure.flow,
                    },
                    {
                      key: "backlog",
                      label: "待提现总额占储备",
                      value: ledger.pressureRatio === null ? null : ledger.pressureRatio * 100,
                      text: ledger.pressureRatio === null ? "储备为 0" : fmtPct(ledger.pressureRatio * 100),
                      tone: pressure.backlog,
                    },
                  ]}
                  marks={[
                    { key: "yellow", text: `黄线 ${fmtConfigPct(risk.bankRunYellowPct)}`, value: risk.bankRunYellowPct, tone: "warn" },
                    { key: "red", text: `红线 ${fmtConfigPct(risk.bankRunRedlinePct)}`, value: risk.bankRunRedlinePct, tone: "danger" },
                  ]}
                  max={Math.max(risk.bankRunRedlinePct * 1.2, (bankRunPct ?? 0) * 1.25, (ledger.pressureRatio ?? 0) * 100 * 1.25, 1)}
                />
              </div>
              {list}
            </div>
          )}
        </>
      )}
    </article>
  );
}

/* ══════════ 3. 资金进出 ══════════ */

const DEPOSIT_CHANNELS = [
  ["bep20Usdt", "BEP20 链上"],
  ["erc20Usdt", "ERC20 链上"],
  ["trc20Usdt", "TRC20 链上"],
  ["bankUsdt", "银行卡支付、银行转账"],
  ["externalDirectUsdt", "外部直付购机"],
  ["legacyCardUsdt", "国际卡刷卡（已停用）"],
  ["otherUsdt", "其他"],
] as const;

function flowSummary(rows: ReadonlyArray<{ inflow: number; outflow: number }>, moved: boolean) {
  if (!moved) return "近 8 天储备账没有进出";
  const daily = rows.map(({ inflow, outflow }) => decimalValues(inflow, outflow));
  const scale = Math.max(...daily.map((value) => value.scale));
  const net = daily.reduce((total, { difference, scale: dailyScale }) =>
    total + difference * BigInt(10) ** BigInt(scale - dailyScale), BigInt(0));
  return net > 0 ? "近 8 天流入多于流出" : net < 0 ? "近 8 天流出多于流入" : "近 8 天流入流出持平";
}

export function FlowFold({ blocks, period, summary, summaryError, summaryLoading, onRetrySummary, inTransitSnapshot, history, historyError, historyRetrying, onRetryHistory, topup, redemption, netFlow24h, reach }: {
  blocks: B0Blocks;
  period: B0SummaryPeriod;
  summary: B0BusinessSummary | null;
  summaryError: string | null;
  summaryLoading: boolean;
  onRetrySummary: () => void;
  /** 固定一份当前在途快照，切时段不变。 */
  inTransitSnapshot?: NonNullable<B0BusinessSummary["blocks"]["withdrawals"]>["inTransit"] | null;
  history: B2LiquidityHistory | null;
  historyError: string | null;
  historyRetrying: boolean;
  onRetryHistory: () => void;
  topup: Block<B0Topup>;
  /** 今日提现申请（L3），有读权即随页面读取。 */
  redemption: Block<B0Redemption>;
  netFlow24h: number | null;
  reach: Reach;
}) {
  const periodInfo = PERIODS.find((item) => item.value === period)!;
  const hasNonErrorContent = (blocks.netFlow && !historyError)
    || ((blocks.deposits || blocks.withdrawals) && !summaryError)
    || (blocks.topup && !topup.error)
    || (blocks.redemption && !redemption.error);
  const flowWindows = history?.flowWindows ?? [];
  const exactFlowRows = flowWindows.map(({ label, inflowUsdt, outflowUsdt, netUsdt }) =>
    inflowUsdt === undefined || outflowUsdt === undefined || netUsdt === undefined ? null
      : { label, inflow: inflowUsdt, outflow: outflowUsdt, net: netUsdt });
  const flowRows = exactFlowRows.every((row) => row !== null) ? exactFlowRows
    : flowWindows.map((item) => ({
      label: item.label,
      inflow: wanToUsdt(item.inflowWan),
      outflow: wanToUsdt(item.outflowWan),
      net: wanToUsdt(item.netWan),
    }));
  const todayFlow = flowRows.at(-1);
  const flowMoved = flowRows.some((item) => item.inflow > 0 || item.outflow > 0);
  const flowHasHi = Boolean(todayFlow && (todayFlow.inflow > 0 || todayFlow.outflow > 0));
  const flowMax = Math.max(0, ...flowRows.flatMap((item) => [item.inflow, item.outflow]));
  // 摘要只说看得到的部分：只有入金或提现读权时说那一半，只有提现申请（L3）时说申请。
  const summaryName = blocks.deposits && blocks.withdrawals ? "入金和提现明细" : blocks.deposits ? "入金明细" : blocks.withdrawals ? "提现明细" : "今日提现申请";
  const headerSummary: ReactNode = !hasNonErrorContent ? null
    : !blocks.netFlow || historyError ? summaryName
        : history ? flowSummary(flowRows, flowMoved) : "正在加载…";

  const depositsBreakdown = summary?.blocks.deposits?.breakdown;
  const depositChannels = depositsBreakdown
    ? DEPOSIT_CHANNELS
      .filter(([key]) => !ZERO_DECIMAL.test(String(depositsBreakdown[key])))
      .map(([key, label]) => ({ key, label, raw: String(depositsBreakdown[key]), value: Number(depositsBreakdown[key]) }))
      .sort((a, b) => b.value - a.value)
    : [];

  const withdrawalsBlock = summary?.blocks.withdrawals;
  const wdBreakdown = withdrawalsBlock?.breakdown;
  const wdRows = wdBreakdown ? [
    { key: "usdt", label: "链上 USDT 本金", raw: String(wdBreakdown.usdt), value: Number(wdBreakdown.usdt) },
    { key: "vnd", label: "越南盾银行提现本金", raw: String(wdBreakdown.vndPrincipalUsdt), value: Number(wdBreakdown.vndPrincipalUsdt) },
    { key: "fees", label: "手续费", raw: String(wdBreakdown.feesUsdt), value: Number(wdBreakdown.feesUsdt) },
  ] : [];
  const wdMoved = wdRows.some((row) => !ZERO_DECIMAL.test(row.raw));
  const inTransit = inTransitSnapshot ?? withdrawalsBlock?.inTransit ?? null;

  const transitExplain = inTransit ? (
    <Explain
      label="等着到账的提现怎么算"
      content={`此刻还在走、用户还没收到钱的提现：等审核、冷却中、打款中、冻结和打款异常的单，不含测试账号，不随时段变。被拒、打款失败等着退回的单不算。数据时间 ${formatBusinessTimeCompact(inTransit.asOf)}。`}
    >
      等着到账的提现
    </Explain>
  ) : null;

  // 所有已授权来源均成功返回且全为 0 时，才进入安静事实条（任何读取失败/加载中/无权限都不进安静态）。
  const flowReadyZero = !blocks.netFlow || (history !== null && !historyError && !flowMoved);
  const summaryReadyZero = !(blocks.deposits || blocks.withdrawals)
    || (summary !== null && !summaryError
      && (!blocks.deposits || !depositsBreakdown || depositChannels.length === 0)
      && (!blocks.withdrawals || !wdBreakdown || !wdMoved));
  const creditedChannels = topup.data?.reconciliation.filter((row) => row.ledgerAmount > 0 || row.ledgerCount > 0) ?? [];
  const topupReadyZero = !blocks.topup || (topup.data !== null && !topup.error && creditedChannels.length === 0);
  const redemptionReadyZero = !blocks.redemption
    || (redemption.data !== null && !redemption.denied && !redemption.error && redemption.data.submitted === 0 && redemption.data.confirmed === 0 && redemption.data.rejected === 0);
  const allQuiet = flowReadyZero && summaryReadyZero && topupReadyZero && redemptionReadyZero;

  const reserveExplain = blocks.netFlow ? (
    <Explain
      label="资金进出的说明"
      content={(
        <>
          储备账每天已确认的进出：流入有充值、财务注资、储备返还／冲正，流出有提现、拒付退回；用余额买设备不算。链上提现放行就算流出，银行提现付款成功才算。
          {netFlow24h != null && ` 滚动近 24 小时${netFlow24h > 0 ? `净流入 ${fmtAmount(netFlow24h)} USDT` : netFlow24h < 0 ? `净流出 ${fmtAmount(-netFlow24h)} USDT` : "流入流出持平"}，时段不同，数可能不一样。`}
        </>
      )}
    />
  ) : undefined;

  const quietLeftCells: ReactNode[] = [];
  if (blocks.deposits && depositsBreakdown) {
    quietLeftCells.push(
      <div key="dep">
        <span>入金渠道 · {periodInfo.label}</span>
        <b>{periodInfo.word}没有入金</b>
      </div>,
    );
  }
  if (blocks.withdrawals && wdBreakdown) {
    quietLeftCells.push(
      <div key="wd">
        <span>提现构成 · {periodInfo.label}</span>
        <b>{periodInfo.word}没有提现</b>
      </div>,
    );
  }
  if (blocks.topup && topup.data) {
    quietLeftCells.push(
      <div key="topup">
        <span>今日充值到账</span>
        <b>今日没有充值到账</b>
      </div>,
    );
  }
  if (blocks.redemption && redemption.data) {
    quietLeftCells.push(
      <div key="redemption">
        <span>今日提现申请</span>
        <b>
          提交 0 · 完成 0 · 拒绝 0
          {redemption.data.averageLatencyHours != null ? ` · 平均 ${redemption.data.averageLatencyHours} 小时` : ""}
        </b>
      </div>,
    );
  }

  const showChartCol = blocks.netFlow && (Boolean(historyError) || !history || flowMoved);

  // 右侧上排细节栏：只在对应来源有权时出现，按实际列数分配，不留空列。
  const detailSections: ReactNode[] = [];
  if (blocks.deposits || blocks.withdrawals) {
    if (!summary) {
      detailSections.push(
        <section key="summary-state" aria-label={summaryName}>
          <h3 className="fc-sub">{summaryName} · {periodInfo.label}</h3>
          {summaryError
            ? <BlockState retryKey="folds-345" compact state="error" title={`${summaryName}加载失败`} detail={summaryError} onRetry={onRetrySummary} retrying={summaryLoading} />
            : <BlockState compact state="loading" title="正在加载…" />}
        </section>,
      );
    } else {
      if (blocks.deposits && depositsBreakdown) {
        detailSections.push(
          <section key="dep" aria-label={`${periodInfo.label}入金渠道`}>
            <h3 className="fc-sub">入金渠道 · {periodInfo.label}</h3>
            {depositChannels.length === 0 ? (
              <div className="fc-calm"><i className="fc-z-dot" aria-hidden />{periodInfo.word}没有入金</div>
            ) : (
              <FoldBarList
                ariaLabel={`${periodInfo.label}入金渠道`}
                tone="in"
                rows={depositChannels.map((ch) => ({
                  key: ch.key,
                  label: ch.label,
                  value: ch.value,
                  text: <Money raw={ch.raw} />,
                }))}
              />
            )}
          </section>,
        );
      }
      if (blocks.withdrawals && withdrawalsBlock) {
        detailSections.push(
          <section key="wd" aria-label={`${periodInfo.label}提现构成`}>
            {wdBreakdown && (
              <>
                <h3 className="fc-sub">提现构成 · {periodInfo.label}</h3>
                {wdMoved ? (
                  <FoldBarList
                    ariaLabel={`${periodInfo.label}提现构成`}
                    tone="out"
                    rows={wdRows.map((row) => ({
                      key: row.key,
                      label: row.label,
                      value: row.value,
                      text: <Money raw={row.raw} />,
                    }))}
                  />
                ) : (
                  <div className="fc-calm"><i className="fc-z-dot" aria-hidden />{periodInfo.word}没有提现</div>
                )}
              </>
            )}
            {inTransit && (
              <div className={wdBreakdown ? "fc-intransit-box" : undefined}>
                <div className="fc-intransit">
                  <div className="fc-intransit-hd">
                    <span>{transitExplain}</span>
                    <em>当前 · 不随时段变</em>
                  </div>
                  <div className="fc-intransit-val">
                    <span className="fc-intransit-note">不含待退回</span>
                    <span className="fc-rv">
                      <span className="fc-cnt-w">{fmtNum(inTransit.count)} 笔</span>
                      <Money raw={inTransit.amountUsdt} />
                    </span>
                  </div>
                </div>
              </div>
            )}
          </section>,
        );
      }
    }
  }

  if (blocks.topup) {
    detailSections.push(
      <section key="topup" aria-label="今日充值到账">
        <h3 className="fc-sub">今日充值到账</h3>
        {topup.error ? (
          <BlockState retryKey="folds-350" compact state="error" title="今日充值加载失败" detail={topup.error} onRetry={topup.reload} retrying={topup.loading} />
        ) : !topup.data ? (
          <BlockState compact state="loading" title="正在加载…" />
        ) : (
          creditedChannels.length > 0 ? (
            <ul className="fc-rl" data-tp="">
              {creditedChannels.map((row) => (
                <li key={row.channel}>
                  <span className="fc-tn">
                    <b>{channelName(row.channel)}</b>
                    <em>{fmtNum(row.ledgerCount)} 笔</em>
                  </span>
                  <span className="fc-rv">
                    <Money raw={numRaw(row.ledgerAmount)} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="fc-calm"><i className="fc-z-dot" aria-hidden />今日没有充值到账</div>
          )
        )}
      </section>,
    );
  }

  return (
    <article className="hm-pn fc" data-k="flow" data-fold="flow" aria-label="资金进出">
      <CardHead
        icon={ArrowLeftRight}
        title="资金进出"
        titleExtra={reserveExplain}
        summary={headerSummary}
        linkText={blocks.netFlow ? "查看资金流" : undefined}
        href="/finance/pool?tab=flow"
        read="overview_b2_read"
        reach={reach}
      />
      {allQuiet ? (
        quietLeftCells.length === 0 && !inTransit ? (
          <div className="fc-calm"><i className="fc-z-dot" aria-hidden />近 8 天储备账没有进出</div>
        ) : (
          <div className="fx-q" data-single={quietLeftCells.length === 0 || !inTransit ? "" : undefined}>
            {quietLeftCells.length > 0 && <div className="fx-strip">{quietLeftCells}</div>}
            {blocks.withdrawals && inTransit && (
              <div className="fx-strip">
                <div>
                  <span>{transitExplain}<i>当前 · 不随时段变</i></span>
                  <b data-weak={inTransit.count === 0 && ZERO_DECIMAL.test(inTransit.amountUsdt) ? "" : undefined}>
                    {fmtNum(inTransit.count)} 笔 · {moneyText(inTransit.amountUsdt)} USDT
                    <em className="fx-strip-note">不含待退回</em>
                  </b>
                </div>
              </div>
            )}
          </div>
        )
      ) : (
        <div className="fw" data-full={showChartCol ? undefined : ""}>
          {showChartCol && (
            <section className="fl" aria-label="近 8 天储备账进出">
              <h3 className="fc-sub">
                <span>近 8 天储备账每天进出 · USDT</span>
                {history && !historyError && (
                  <span className="fl-legend">
                    <span><i className="hm-sw" data-c="in" aria-hidden />流入</span>
                    <span><i className="hm-sw" data-c="out" aria-hidden />流出</span>
                  </span>
                )}
              </h3>
              {historyError ? (
                <BlockState retryKey="folds-387" compact state="error" title="资金进出加载失败" detail={historyError} onRetry={onRetryHistory} retrying={historyRetrying} />
              ) : !history ? (
                <BlockState compact state="loading" title="正在加载…" />
              ) : (
                <>
                  <div className="fl-chart" data-has-hi={flowHasHi ? "" : undefined} aria-hidden>
                    {flowRows.map((item, index) => {
                      const hi = index === flowRows.length - 1;
                      const muted = flowHasHi && !hi;
                      return (
                        <div
                          key={item.label}
                          className="fl-col"
                          data-hi={hi ? "" : undefined}
                          title={`${item.label}${hi ? "（今日）" : ""} 流入 ${exactUsdt(item.inflow)} · 流出 ${exactUsdt(item.outflow)}`}
                        >
                          <div className="fl-up">
                            {item.inflow > 0 && flowMax > 0 && (
                              <i data-seg-value={muted ? undefined : item.inflow} style={{ height: `${((item.inflow / flowMax) * 100).toFixed(1)}%` }} />
                            )}
                          </div>
                          <div className="fl-ax" />
                          <div className="fl-dn">
                            {item.outflow > 0 && flowMax > 0 && (
                              <i data-seg-value={muted ? undefined : item.outflow} style={{ height: `${((item.outflow / flowMax) * 100).toFixed(1)}%` }} />
                            )}
                          </div>
                          <span className="fl-lb">{hi ? "今日" : item.label}</span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="rd-sr-only">
                    <table>
                      <caption>近 8 天每天流入和流出</caption>
                      <thead><tr><th>日期</th><th>流入</th><th>流出</th></tr></thead>
                      <tbody>
                        {flowRows.map((item) => (
                          <tr key={item.label}>
                            <td>{item.label}</td>
                            <td>{exactUsdt(item.inflow)}</td>
                            <td>{exactUsdt(item.outflow)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {todayFlow && (
                    <div className="fl-today fc-num-s">
                      <span>今日流入 <Money raw={String(todayFlow.inflow)} /></span>
                      <span>流出 <Money raw={String(todayFlow.outflow)} /></span>
                      <span>
                        <Explain
                          label="储备账今日净变动怎么算"
                          content="今日储备账流入减流出，不是经营数据里的净入金：储备账还算财务注资、储备返还和拒付退回。"
                        >
                          储备账今日净变动
                        </Explain>{" "}
                        <Money raw={String(todayFlow.net)} signed />
                      </span>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {(detailSections.length > 0 || blocks.redemption) && (
            <div className="fw-r">
              {detailSections.length > 0 && (
                <div className="fw-d" data-cols={Math.min(3, detailSections.length)}>
                  {detailSections}
                </div>
              )}
              {blocks.redemption && (
                <section aria-label="今日提现申请">
                  <h3 className="fc-sub">今日提现申请</h3>
                  {redemption.denied || redemption.error ? (
                    <BlockState
                      retryKey="folds-370"
                      compact
                      state={redemption.denied ? "denied" : "error"}
                      title={redemption.denied ? "没有查看权限" : "今日提现加载失败"}
                      detail={redemption.denied ? "看今日提现要有「财务报表」的查看权限，请超级管理员在「运营账号与权限」里开通。" : redemption.error}
                      onRetry={redemption.denied ? undefined : redemption.reload}
                      retrying={redemption.loading}
                    />
                  ) : !redemption.data ? (
                    <BlockState compact state="loading" title="正在加载…" />
                  ) : (
                    <div className="fx-strip">
                      <div><span>提交</span><b><Count n={redemption.data.submitted} unit="笔" /></b></div>
                      <div><span>完成</span><b><Count n={redemption.data.confirmed} unit="笔" /></b></div>
                      <div><span>拒绝</span><b><Count n={redemption.data.rejected} unit="笔" /></b></div>
                      {redemption.data.averageLatencyHours != null && (
                        <div>
                          <span>平均到账</span>
                          <b>
                            <span className="hm-num">
                              <span className="hm-i">{redemption.data.averageLatencyHours}</span>
                              <span className="hm-u">小时</span>
                            </span>
                          </b>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

/* ══════════ 4. 用户与转化 ══════════ */

type Registrations = NonNullable<B0BusinessSummary["blocks"]["registrations"]>;

function FunnelResultView({ data, loading, error, denied, onRetry, onSummary, onWideResult, reach }: {
  data: B3Dashboard | null;
  loading: boolean;
  error: string | null;
  denied: boolean;
  onRetry: () => void;
  onSummary: (text: string | null) => void;
  onWideResult: (wide: boolean) => void;
  reach: Reach;
}) {
  const stages = useMemo(() => data?.stages ?? [], [data]);
  const first = stages[0]?.distinctUsers ?? 0;
  const protectedSample = stages.some((stage) => stage.suppressed);
  const tooFew = !protectedSample && first < SMALL_SAMPLE;
  const allSmall = stages.length > 0 && stages.every((stage) => stage.suppressed || stage.distinctUsers === null || stage.distinctUsers < SMALL_SAMPLE);
  const worst = stages.slice(1).reduce<{ from: string; to: string; cvr: number } | null>((found, stage, index) => {
    const previous = stages[index];
    if (stage.cvrFromPrev == null || previous.distinctUsers == null || stage.distinctUsers == null || previous.distinctUsers < SMALL_SAMPLE || stage.distinctUsers < SMALL_SAMPLE) return found;
    return !found || stage.cvrFromPrev < found.cvr ? { from: previous.stage, to: stage.stage, cvr: stage.cvrFromPrev } : found;
  }, null);
  const noRegistrations = data?.reason === "EMPTY_REGISTRATION_DENOMINATOR";
  const conclusion: string | null = denied ? "没有查看权限"
    : error ? null
      : !data ? "正在加载…"
        : !data.available ? (noRegistrations ? "暂无转化数据" : "暂时无法计算")
          : tooFew || allSmall ? null
            : protectedSample ? "部分阶段样本过小，暂不比较流失"
              : worst ? `流失最多的一步是${worst.from}到${worst.to}` : null;

  const hasBarResult = Boolean(!denied && !error && data && data.available && stages.length > 0);
  useEffect(() => { onSummary(conclusion); }, [conclusion, onSummary]);
  useEffect(() => { onWideResult(hasBarResult); }, [hasBarResult, onWideResult]);

  if (denied || error) {
    return (
      <div className="fu-read">
        <BlockState
          retryKey="fold-funnel"
          compact
          state={denied ? "denied" : "error"}
          title={denied ? "没有查看权限" : "用户转化加载失败"}
          detail={error ?? undefined}
          onRetry={denied ? undefined : onRetry}
          retrying={loading}
        />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="fu-read">
        <BlockState compact state="loading" title="正在加载…" />
      </div>
    );
  }
  if (!data.available) {
    const canEvents = reach("/platform/events");
    const title = noRegistrations
      ? "还没有可计入的注册事件"
      : data.reason === "ACTOR_COVERAGE_INCOMPLETE"
        ? "部分事件缺少用户或时间，已停止计算"
        : "当前暂时无法计算";
    const detail: ReactNode = noRegistrations ? (
      <>
        有可计入的注册事件后会显示各步人数。
        {canEvents && <> 可到<Link className="rd-link" href="/platform/events" prefetch={false}>用户行为事件</Link>检查注册事件。</>}
      </>
    ) : data.reason === "ACTOR_COVERAGE_INCOMPLETE" ? (
      <>
        事件数据补齐前算不出。
        {canEvents && <> 可到<Link className="rd-link" href="/platform/events" prefetch={false}>用户行为事件</Link>查看。</>}
      </>
    ) : (
      data.message || "用户行为数据不完整。"
    );
    return (
      <div className="fu-read">
        <BlockState compact state="empty" title={title} detail={detail} />
      </div>
    );
  }
  if (tooFew || allSmall) {
    return stages.length > 0 ? (
      <div className="fu-res">
        <h3 className="fc-sub">注册到提现各步人数 · 样本过小</h3>
        <ul className="fu-stages" aria-label="注册到提现各步人数">
          {stages.map((stage) => (
            <li key={stage.key}>
              <span>{stage.stage}</span>
              <span className="fc-muted">样本过小</span>
            </li>
          ))}
        </ul>
        <p className="fc-muted">不满 5 人的步骤不显示人数。</p>
      </div>
    ) : (
      <div className="fu-read">
        <div>
          <b>注册到提现各步人数 · 样本过小</b>
          <p>每一步都不满 5 人，先不显示人数。</p>
        </div>
      </div>
    );
  }
  return (
    <div className="fu-res">
      <h3 className="fc-sub">注册到提现各步人数</h3>
      <FoldBarList
        ariaLabel="注册到提现各步人数"
        tone="users"
        max={first}
        rows={stages.map((stage) => {
          const shown = !stage.suppressed && stage.distinctUsers !== null && stage.distinctUsers >= SMALL_SAMPLE;
          return {
            key: stage.key,
            label: stage.stage,
            value: shown ? stage.distinctUsers : null,
            text: shown ? <Count n={stage.distinctUsers!} unit="人" /> : <span className="fc-muted">样本过小</span>,
          };
        })}
      />
      {!protectedSample && worst && (
        <p className="fu-worst">
          {worst.from}到{worst.to}只有 <b>{fmtPct(worst.cvr)}</b> 走到下一步
        </p>
      )}
    </div>
  );
}

const loadHomeFunnel = (signal: AbortSignal) => fetchB3Dashboard(FUNNEL_FILTERS, "purchase", signal);

type FunnelRead = {
  refreshKey: number;
  data: B3Dashboard | null;
  loading: boolean;
  error: string | null;
  denied: boolean;
  deniedAtEpoch?: number;
};

function useFunnelRead(enabled: boolean, refreshKey: number, load: typeof loadHomeFunnel) {
  const authEpoch = useAdminAuth((state) => state.authEpoch);
  const hasFunnelGrant = useAdminAuth((state) => state.session?.authorities.includes("overview_b3_read") === true);
  const [read, setRead] = useState<FunnelRead>();
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    // 手动读取会记查看记录。切页不取消、不自动补发；换轮次才丢弃旧结果。
    if (!enabled) setRead(undefined);
    if (!enabled || read?.refreshKey !== refreshKey) {
      request.current?.abort();
      request.current = null;
    }
  }, [enabled, refreshKey, read?.refreshKey]);

  // 同一授权代次的会话回包和页头刷新都不能解除拒读。
  const current = enabled && read && (read.denied
    ? read.deniedAtEpoch === authEpoch || !hasFunnelGrant
    : read.refreshKey === refreshKey)
    ? read
    : undefined;
  const reload = async () => {
    if (!enabled || current?.denied || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const pending = { refreshKey, data: null, loading: true, error: null, denied: false };
    setRead(pending);
    try {
      const data = await load(controller.signal);
      if (!controller.signal.aborted) setRead({ ...pending, data, loading: false });
    } catch (cause) {
      if (controller.signal.aborted) return;
      const denied = isPermissionDenied(cause);
      setRead({
        ...pending,
        denied,
        deniedAtEpoch: denied ? useAdminAuth.getState().authEpoch : undefined,
        error: denied ? null : displayAdminReadError(cause),
        loading: false,
      });
      if (denied) announcePermissionDenied({ silent: true });
    } finally {
      if (request.current === controller) request.current = null;
    }
  };
  return { current, reload };
}

function RegistrationTrend({ period, registrations, asOfDate, error, loading, onRetry }: {
  period: B0SummaryPeriod;
  registrations: Registrations | null;
  asOfDate?: string | null;
  error: string | null;
  loading: boolean;
  onRetry?: () => void;
}) {
  const byMonth = period === "all";
  const periodInfo = PERIODS.find((item) => item.value === period)!;
  const title = byMonth ? "每月新注册 · 全部" : period === "today" ? "每天新注册 · 本月" : `每天新注册 · ${periodInfo.label}`;
  const word = period === "today" ? "本月" : periodInfo.word;

  const points = useMemo(() => {
    if (!registrations) return [];
    if (byMonth) {
      const grouped = new Map<string, number>();
      for (const point of registrations.trend) {
        const ym = point.from.slice(0, 7);
        grouped.set(ym, (grouped.get(ym) ?? 0) + point.count);
      }
      const entries = [...grouped.entries()];
      const years = new Set(entries.map(([ym]) => ym.slice(0, 4)));
      return entries.map(([ym, count]) => ({
        key: ym,
        label: years.size > 1 ? ym : `${ym.slice(5)} 月`,
        fullLabel: ym,
        value: count,
      }));
    }
    return registrations.trend.map((point) => ({
      key: point.from,
      label: point.from.slice(5),
      fullLabel: point.from.slice(5),
      value: point.count,
    }));
  }, [byMonth, registrations]);

  const peak = Math.max(0, ...points.map((p) => p.value));
  const lastKey = points.at(-1)?.key;
  const hiLast = Boolean(asOfDate && lastKey && (byMonth ? lastKey === asOfDate.slice(0, 7) : lastKey === asOfDate));
  const rightNote = points.length > 12
    ? `峰值 ${fmtNum(peak)} 人`
    : period === "today" ? "按本月逐日" : "";

  return (
    <section aria-label={title}>
      <h3 className="fc-sub">
        <span>{title}</span>
        {rightNote && <em>{rightNote}</em>}
      </h3>
      {error ? (
        <BlockState retryKey="fold-reg" compact state="error" title="新注册走势加载失败" detail={error} onRetry={onRetry} retrying={loading} />
      ) : !registrations ? (
        <BlockState compact state="loading" title="正在加载…" />
      ) : points.length === 0 ? (
        <div className="fc-calm" data-grow="">
          <i className="fc-z-dot" aria-hidden />
          这段时间暂无数据。
        </div>
      ) : peak === 0 ? (
        <div className="fc-calm" data-grow="">
          <i className="fc-z-dot" aria-hidden />
          这一期没有新注册
        </div>
      ) : points.length < 2 ? (
        <div className="fc-calm" data-grow="">
          <i className="fc-z-dot" aria-hidden />
          {byMonth ? "数据不足 2 个月，暂不画走势" : `${word}刚开始，还画不出走势`}
        </div>
      ) : (
        <MiniBars
          ariaLabel={title.replace(" · ", "，")}
          tone="users"
          floor={10}
          hiLast={hiLast}
          hiText={byMonth ? "本月" : "今日"}
          colHeader={byMonth ? "月份" : "日期"}
          seriesName="新注册"
          points={points}
          formatLabel={(value) => fmtNum(value)}
          formatTip={(point) => `${point.label} 新注册 ${fmtNum(point.value)} 人`}
          formatCell={(value) => `${fmtNum(value)} 人`}
        />
      )}
    </section>
  );
}

export function FunnelFold({ funnel, newUsers = true, period, registrationSummary, businessError = null, businessLoading = false, onRetryBusiness, reach, refreshKey, initialFunnel, loadFunnel = loadHomeFunnel }: {
  /** 有转化读权才显示「读取各步人数」按钮并允许读漏斗。 */
  funnel: boolean;
  /** 有注册读权才显示新注册走势。 */
  newUsers?: boolean;
  period: B0SummaryPeriod;
  /** 选「今日」时传本月汇总，走势和末点用同一窗口。 */
  registrationSummary: Pick<B0BusinessSummary, "blocks" | "asOf" | "timezone"> | null;
  businessError?: string | null;
  businessLoading?: boolean;
  onRetryBusiness?: () => void;
  reach: Reach;
  refreshKey: number;
  initialFunnel?: B3Dashboard;
  loadFunnel?: typeof loadHomeFunnel;
}) {
  const { current, reload } = useFunnelRead(funnel, refreshKey, loadFunnel);
  const initialResult = refreshKey === 0 ? initialFunnel : undefined;
  const requested = Boolean(current || initialResult);
  const [funnelSummary, setFunnelSummary] = useState<string | null>(null);
  const [wideResult, setWideResult] = useState(false);
  useEffect(() => {
    if (requested) return;
    setFunnelSummary(null);
    setWideResult(false);
  }, [requested]);

  const periodInfo = PERIODS.find((item) => item.value === period)!;
  const trendReg = registrationSummary?.blocks.registrations ?? null;
  const trendDate = trendReg && registrationSummary
    ? businessStamp(Date.parse(registrationSummary.asOf), registrationSummary.timezone).slice(0, 10)
    : null;
  const trendWord = period === "today" ? "本月" : periodInfo.word;

  const summary: ReactNode = funnel
    ? (requested && funnelSummary && !(newUsers && (current?.denied || current?.loading)))
      ? funnelSummary
      : newUsers
        ? businessError ? null : `${trendWord}新注册走势`
        : null
    : businessError ? null
      : !trendReg ? "正在加载…"
        : `${trendWord}新注册走势`;

  const solo = !newUsers || !funnel;
  const unreadLayout = !requested || !wideResult;

  return (
    <article className="hm-pn fc" data-k="funnel" data-fold="funnel" aria-label="用户与转化">
      <CardHead
        icon={Users}
        title="用户与转化"
        summary={summary}
        linkText="查看明细"
        href={current?.denied ? undefined : "/overview/funnel"}
        reach={reach}
      />
      <div className="fu" data-unread={unreadLayout ? "" : undefined} data-solo={solo ? "" : undefined}>
        {newUsers && (
          <RegistrationTrend
            period={period}
            registrations={trendReg}
            asOfDate={trendDate}
            error={businessError}
            loading={businessLoading}
            onRetry={onRetryBusiness}
          />
        )}
        {funnel && (
          !requested ? (
            <div className="fu-read">
              <div>
                <b>注册到提现各步人数</b>
                <p>每一步的人数和流失最多的一步。每读一次会记一条查看记录。</p>
              </div>
              <Button icon={<Users size={14} aria-hidden />} onClick={() => void reload()}>读取各步人数</Button>
            </div>
          ) : (
            <FunnelResultView
              data={current ? current.data : initialResult ?? null}
              loading={Boolean(current?.loading)}
              error={current?.error ?? null}
              denied={Boolean(current?.denied)}
              onRetry={() => void reload()}
              onSummary={setFunnelSummary}
              onWideResult={setWideResult}
              reach={reach}
            />
          )
        )}
      </div>
    </article>
  );
}

/* ══════════ 5. 关键指标 ══════════ */

function KpiDetail({ kpi, reach, onClose }: { kpi: B0Kpi; reach: Reach; onClose: () => void }) {
  const pass = kpi.smallSample ? null : kpi.pass;
  const drawn = kpi.series.filter((value) => value !== null).length >= 2;
  const name = operatorCopyText(kpi.label);
  return (
    <Modal
      title={name}
      icon={Target}
      onClose={onClose}
      footer={<Button onClick={onClose}>关闭</Button>}
      sub={pass === null
        ? <StatusTag tone="done">{kpi.smallSample ? "样本过小" : "暂无法计算"}</StatusTag>
        : pass ? <StatusTag tone="ok">达标</StatusTag> : <StatusTag tone="warn">未达标</StatusTag>}
    >
      <div className="fc-modal-stack">
        {/* 样本过小只在标题下写一处；大字只给真的数字（VS-102）。 */}
        <Facts>
          {!kpi.smallSample && <Fact k="当前值" lead>{kpi.value}</Fact>}
          <Fact k="目标">{targetText(kpi.target)}</Fact>
          <Fact k="数据来源">用户行为事件</Fact>
        </Facts>
        <p className="rd-note">怎么算：{operatorCopyText(kpi.hint).replace(/去重用户数?/g, "人数") || "—"}</p>
        {drawn ? (
          <TrendLines
            label={`${name}的走势`}
            ticks={kpi.trendLabels}
            format={String}
            height={96}
            series={[{ key: "kpi", label: name, slot: 2, values: kpi.series }]}
          />
        ) : !kpi.smallSample && (
          <p className="fc-modal-line" data-muted="">{kpi.trendSuppressed ? "样本过小，暂时不画趋势" : "趋势数据不足，暂时不画"}</p>
        )}
        {drawn && kpi.trendSuppressed && !kpi.smallSample && (
          <p className="fc-modal-line" data-muted="">部分时段样本过小，曲线在这些时段断开。</p>
        )}
        {reach("/analytics/kpi") && (
          <p className="fc-modal-line">
            <Link className="rd-link" href="/analytics/kpi" prefetch={false}>查看关键指标</Link>
          </p>
        )}
      </div>
    </Modal>
  );
}

export function KpiFold({ kpis, reach }: { kpis: Block<B0Kpi[]>; reach: Reach }) {
  const [selectedN, setSelectedN] = useState<number | null>(null);

  const rows = kpis.data ?? [];
  const effective = rows.map((kpi) => ({ ...kpi, pass: kpi.smallSample ? null : kpi.pass, suppressed: kpi.smallSample }));
  const rollup = rollupKpiPassState(effective);
  const failedKpis = effective.filter((kpi) => kpi.pass === false);
  const unknownKpis = effective.filter((kpi) => !kpi.smallSample && kpi.pass === null);
  const smallKpis = effective.filter((kpi) => kpi.smallSample);
  const passedKpis = effective.filter((kpi) => kpi.pass === true);
  const selected = selectedN !== null && !kpis.denied && !kpis.error ? rows.find((kpi) => kpi.n === selectedN) ?? null : null;

  useEffect(() => { if (!selected) setSelectedN(null); }, [selected]);

  const summary: ReactNode = kpis.denied ? "没有查看权限"
    : kpis.error ? null
      : !kpis.data ? "正在加载…"
        : rows.length === 0 ? "关键指标暂无数据"
          : rollup.failed === 0 && rollup.unknown === 0 && rollup.suppressed === 0
            ? `${rollup.total} 项都达标`
            : rollup.failed > 0
              ? <span className="fc-pill" data-tone="warn">未达标 {rollup.failed} 项</span>
              : null;

  const groups = ([
    ["暂无法计算", unknownKpis, ""],
    ["样本过小", smallKpis, ""],
    ["已达标", passedKpis, "ok"],
  ] as const).filter(([, items]) => items.length > 0);
  const onlyGroup = failedKpis.length === 0 && groups.length === 1 && passedKpis.length === rows.length;
  const fitHeight = Boolean(kpis.denied || kpis.error || !kpis.data || rows.length === 0);

  return (
    <article
      className="hm-pn fc"
      data-k="kpi"
      data-fold="kpi"
      data-fit={fitHeight ? "" : undefined}
      data-alert={!kpis.denied && !kpis.error && kpis.data && failedKpis.length > 0 ? "warn" : undefined}
      aria-label="关键指标"
    >
      <CardHead
        icon={Target}
        title="关键指标"
        summary={summary}
        linkText={kpis.denied ? undefined : "查看关键指标"}
        href="/analytics/kpi"
        reach={reach}
      />
      {kpis.denied || kpis.error ? (
        <BlockState
          retryKey="fold-kpi"
          compact
          state={kpis.denied ? "denied" : "error"}
          title={kpis.denied ? "看关键指标要有「关键指标」的查看权限" : "关键指标加载失败"}
          detail={kpis.denied ? "请超级管理员在「运营账号与权限」里开通。" : kpis.error}
          onRetry={kpis.denied ? undefined : kpis.reload}
          retrying={kpis.loading}
        />
      ) : !kpis.data ? (
        <BlockState compact state="loading" title="正在加载…" />
      ) : rows.length === 0 ? (
        <BlockState compact state="empty" title="关键指标暂无数据" />
      ) : (
        <div className="kp-body" data-has-miss={failedKpis.length > 0 ? "" : undefined}>
          {failedKpis.length > 0 && (
            <div className="kp-miss" aria-label="没有达到目标的指标">
              {failedKpis.map((kpi) => (
                <button key={kpi.n} type="button" className="kp-m" onClick={() => setSelectedN(kpi.n)}>
                  <span className="kn">{operatorCopyText(kpi.label)}</span>
                  <ChevronRight className="kc" size={14} aria-hidden />
                  <span className="kv">
                    <span className="hm-num"><span className="hm-i">{kpi.value}</span></span>
                    <span className="kt">目标 {targetText(kpi.target)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {groups.length > 0 && (
            <div className="kp-g" data-stack={failedKpis.length === 0 ? "" : undefined}>
              {groups.map(([title, items, tone]) => (
                <div key={title} className="kp-row" data-only={onlyGroup ? "" : undefined}>
                  {!onlyGroup && (
                    <span><i data-tone={tone || undefined} aria-hidden />{title}</span>
                  )}
                  <ul aria-label={title}>
                    {items.map((kpi) => (
                      <li key={kpi.n}>
                        <button type="button" className="kp-b" onClick={() => setSelectedN(kpi.n)}>
                          {operatorCopyText(kpi.label)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {selected && <KpiDetail kpi={selected} reach={reach} onClose={() => setSelectedN(null)} />}
    </article>
  );
}
