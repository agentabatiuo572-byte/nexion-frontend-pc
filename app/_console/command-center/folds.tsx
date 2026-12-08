"use client";

/**
 * 第二层：5 行带结论的折叠摘要，点一下原地展开。标题写结论，不重复首屏数字（DP-04、DP-61）。
 * 每块最多一个「查看…」入口，放在标题行右侧，正文色不加箭头（VS-06）；结论句已给的入口这里不再给一个。读取失败一行写完，不占整块。
 * 资金和风险用首屏已读的数据；资金进出的充值数据复用待处理读取，提现明细、用户与转化、关键指标展开时才读，
 * 转化每读一次写一条审计，所以第一次展开后才挂载，收起也不卸载。
 */
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeftRight, ShieldAlert, Target, Users, Wallet, XCircle } from "lucide-react";
import { AutoGloss } from "@/app/components/kit/gloss";
import { BarList, Bars, BlockState, Button, Explain, Fact, Facts, Figure, Fold, Modal, StatusTag, ThresholdMeter, TrendLines } from "@/app/components/rd";
import { fetchB0Kpis, fetchB0Redemption, type B0BusinessSummary, type B0Kpi, type B0SummaryPeriod } from "@/lib/admin/b0-client";
import type { B0Blocks } from "@/lib/admin/b0-access";
import type { B2LiquidityHistory } from "@/lib/admin/b-restoration-client";
import type { BLedger, BLiquidity, BRiskRadar } from "@/lib/admin/b-client";
import { useB3Funnel } from "@/lib/admin/b3-client";
import type { fetchD1TopupOverview } from "@/lib/admin/d-client";
import { rollupKpiPassState } from "@/lib/admin/dashboard-number";
import { formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { liabilityDisplayName } from "@/lib/admin/liability-labels";
import { operatorCopyText } from "@/lib/admin/operator-copy";
import { UNAVAILABLE_GATES, byGateDisplayOrder } from "@/lib/admin/j-client";
import { fmtAmount, fmtConfigPct, fmtNum, fmtPct } from "@/lib/format";
import { PERIODS, moneyText } from "./period";
import type { FundLevel } from "./status";
import { useBlock, type Block } from "./use-block";

const usdt = (value: number) => `${fmtAmount(value)} USDT`;
/** 列表里往来的钱（入金、提现、在途）按类别上青色，0 淡一档；单位用弱文字色（06 VS-17）。 */
const flowUsdt = (value: number | string | null | undefined) => value == null ? "—"
  : <><span className={Number(value) === 0 ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow"}>{typeof value === "number" ? fmtAmount(value) : moneyText(value)}</span> <span className="rd-weak">USDT</span></>;
/** 充值渠道显示名：接口叫「银行卡支付」，页面和入金卡问号统一叫「银行卡」（DT-14），接口名不动。 */
const channelName = (channel: string) => (channel === "银行卡支付" ? "银行卡" : channel);
const FUNNEL_FILTERS = { cohort: "ALL", phase: "ALL", ref: "ALL" };
/** T10：少于 5 人不算比例。 */
const SMALL_SAMPLE = 5;

export type FoldProps = { open: boolean; onOpenChange: (open: boolean) => void };
type Reach = (href: string, read?: string | readonly string[]) => boolean;

/** 第一次展开后一直算打开过，展开才读的数据收起也不重读。 */
function useOpenedOnce(open: boolean) {
  const [opened, setOpened] = useState(open);
  useEffect(() => { if (open) setOpened(true); }, [open]);
  return opened;
}

/** 目标页可达才显示（X03）。 */
function FoldLink({ href, read, reach, children }: { href: string; read?: string | readonly string[]; reach: Reach; children: ReactNode }) {
  return reach(href, read) ? <Link href={href} prefetch={false}>{children}</Link> : null;
}

/** 目标写成 >95%，页面上写 > 95%。 */
function targetText(value: string) {
  return operatorCopyText(value).replace(/^([<>])\s*/, "$1 ");
}

function Amount({ label, value, tone, note, href, reach }: { label: string; value: number; tone?: "role-1" | "role-2"; note?: string; href: string; reach: Reach }) {
  const body = (
    <>
      <span className="cc-amount-label"><AutoGloss>{label}</AutoGloss></span>
      <span className="cc-amount-value" data-tone={tone}>{usdt(value)}{note && <span className="cc-amount-note">{note}</span>}</span>
    </>
  );
  return reach(href) ? <Link className="cc-amount" href={href} prefetch={false}>{body}</Link> : <div className="cc-amount">{body}</div>;
}

function fundFoldSummary(ledger: BLedger | null, liquidity: BLiquidity | null, error: string | null, level: FundLevel) {
  if (error) return "读取失败";
  if (!ledger || !liquidity) return "正在加载…";
  const net = ledger.reserveUsd - ledger.liabilitiesUsd;
  const word = net > 0 ? "储备多于应付款" : net === 0 ? "储备刚好够付应付款" : "储备不够付应付款";
  // 摘要上色时文字也要说出状态（VS-21）。
  const prefix = level === "danger" ? "资金告警，" : level === "warn" ? "资金需要注意，" : "";
  return `${prefix}${word}，未来 7 天${liquidity.runwayTotalWan > 0 ? "有到期" : "没有到期"}`;
}

export function FundFold({ ledger, liquidity, error, retrying, onRetry, alert, level, clock, reach, linkInBrief, open, onOpenChange }: FoldProps & {
  ledger: BLedger | null;
  liquidity: BLiquidity | null;
  error: string | null;
  retrying: boolean;
  /** 结论句已经给了重试时不传。 */
  onRetry?: () => void;
  alert: boolean;
  level: FundLevel;
  clock: string | null;
  reach: Reach;
  /** 结论句已经给了去资金总览的入口。 */
  linkInBrief?: boolean;
}) {
  const net = ledger ? ledger.reserveUsd - ledger.liabilitiesUsd : 0;
  const accounts = (ledger?.accounts ?? []).filter((item) => item.amount > 0).sort((a, b) => b.amount - a.amount);
  const others = accounts.slice(3).reduce((sum, item) => sum + item.amount, 0);
  const dueRows = (liquidity?.runway ?? []).map((item) => ({ label: item.day.slice(5), values: [item.valueWan * 10_000] }));
  const dueDays = dueRows.filter((row) => row.values[0] > 0);
  // 覆盖率条的颜色只看覆盖率和两条线，和首屏的「跌破红线」「警戒」同一个比较（严格小于）。
  const coverTone = !ledger ? "ok" : ledger.coverageRatio < ledger.redlinePct ? "danger" : ledger.coverageRatio < ledger.healthyPct ? "warn" : "ok";
  return (
    <Fold title="资金明细" summary={fundFoldSummary(ledger, liquidity, error, level)} icon={Wallet} tone="role-1" alert={alert} alertTone={level === "danger" ? "danger" : "warn"} open={open} onOpenChange={onOpenChange}
      actions={linkInBrief ? undefined : <FoldLink reach={reach} href="/overview/dual-ledger">查看资金与应付款总览</FoldLink>}>
      {error ? <BlockState compact state="error" title="资金数据加载失败" detail={error} onRetry={onRetry} retrying={retrying} />
        : !ledger || !liquidity ? <BlockState compact state="loading" title="正在加载…" />
          : (
            <div className="cc-fold-stack">
              <div className="cc-amounts">
                <Amount label="可用储备" value={ledger.reserveUsd} tone="role-1" href="/overview/dual-ledger" reach={reach} />
                <Amount label="应付款" value={ledger.liabilitiesUsd} tone="role-2" href="/overview/dual-ledger" reach={reach} />
                <Amount label="差额（储备 − 应付款）" value={net} note={net > 0 ? "有富余" : net === 0 ? "刚好够" : "不够付"} href="/overview/dual-ledger" reach={reach} />
              </div>
              <ThresholdMeter
                label="覆盖率和红线、健康线"
                rows={[{ key: "coverage", label: "覆盖率（储备 ÷ 应付款）", value: ledger.coverageRatio, text: fmtPct(ledger.coverageRatio), tone: coverTone }]}
                marks={[
                  { key: "redline", text: `红线 ${fmtConfigPct(ledger.redlinePct)}`, value: ledger.redlinePct, tone: "danger" },
                  { key: "healthy", text: `健康线 ${fmtConfigPct(ledger.healthyPct)}`, value: ledger.healthyPct, tone: "ok" },
                ]}
              />
              <div className="cc-cols">
              <section className="cc-bars" aria-label="应付款">
                <h3 className="cc-sub">应付款最多的几类<FoldLink reach={reach} href="/finance/pool?tab=due&maturity=7d" read={["overview_b2_read", "finance_d3_read"]}>查看全部 9 类</FoldLink></h3>
                {accounts.length === 0 ? <p className="cc-line">目前没有应付款</p> : accounts.length === 1 ? <p className="cc-line">全部是{liabilityDisplayName(accounts[0].key, operatorCopyText(accounts[0].label))}，{usdt(accounts[0].amount)}</p> : (
                  <BarList label="应付款最多的几类" slot={2} rows={[
                    ...accounts.slice(0, 3).map((item) => ({ key: item.key, label: liabilityDisplayName(item.key, operatorCopyText(item.label)), value: item.amount, text: usdt(item.amount) })),
                    ...(others > 0 ? [{ key: "others", label: `其他 ${accounts.length - 3} 类`, value: others, text: usdt(others) }] : []),
                  ]} />
                )}
              </section>
              <section aria-label="未来 7 天到期">
                <h3 className="cc-sub">
                  <Explain label="到期怎么算" content={`每天到期要付的金额，按运营总览的可支撑天数设置计算，是预测，不是历史。${clock ? `数据时间 ${clock}。` : ""}`}>未来 7 天到期</Explain>
                </h3>
                {dueDays.length > 1
                  ? <Bars label="未来 7 天哪天付款压力大" series={[{ name: "到期", slot: 3 }]} rows={dueRows} format={usdt} height={96} />
                  : <p className="cc-line">{dueDays.length ? `只有 ${dueDays[0].label} 到期，${usdt(dueDays[0].values[0])}` : "未来 7 天没有到期"}</p>}
              </section>
              </div>
            </div>
          )}
    </Fold>
  );
}

const GATE_NAMES: Record<string, string> = { withdraw: "提现", exchange: "兑换", staking: "质押", genesis: "创世节点", trial: "免费试用" };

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

function riskFoldSummary(ledger: BLedger | null, risk: BRiskRadar | null, error: string | null) {
  if (error) return "读取失败";
  if (!ledger || !risk) return "正在加载…";
  const gates = availableGates(risk);
  const closed = gates.filter((gate) => !gate.on);
  const parts = [
    closed.length === 0 ? `${gates.length} 个业务都开着` : `${closed.length} 个业务没有开启`,
    risk.flaggedAccounts === 0 ? "没有异常账户" : `异常账户 ${fmtNum(risk.flaggedAccounts)} 个`,
  ];
  const { worst } = pressureLevel(ledger, risk);
  if (worst !== "ok") parts.push(worst === "danger" ? "提现压力达到红线" : "提现压力达到黄线");
  return parts.join("，");
}

export function RiskFold({ ledger, risk, error, retrying, onRetry, alert, reach, linkInBrief, open, onOpenChange }: FoldProps & {
  ledger: BLedger | null;
  risk: BRiskRadar | null;
  error: string | null;
  retrying: boolean;
  /** 结论句已经给了重试时不传。 */
  onRetry?: () => void;
  alert: boolean;
  reach: Reach;
  /** 结论句已经给了去开关页的入口。 */
  linkInBrief?: boolean;
}) {
  const closed = (risk ? availableGates(risk) : []).filter((gate) => !gate.on);
  const switchLink = !linkInBrief && reach("/emergency/kill-switch") && <Link className="rd-link" href="/emergency/kill-switch" prefetch={false}>查看或恢复业务开关</Link>;
  const pressure = pressureLevel(ledger, risk);
  // 同一件事同一个颜色：业务没开用橙，和状态句一样。红只给压力到红线。
  const alertTone = pressure.worst === "danger" ? "danger" : "warn";
  return (
    <Fold title="风险与开关" summary={riskFoldSummary(ledger, risk, error)} icon={ShieldAlert} tone="role-4" alert={alert} alertTone={alertTone} open={open} onOpenChange={onOpenChange}
      actions={<FoldLink reach={reach} href="/overview/risk-radar">查看风险提醒</FoldLink>}>
      <div className="cc-fold-stack">
      {error ? <BlockState compact state="error" title="风险数据加载失败" detail={error} onRetry={onRetry} retrying={retrying} />
        : !ledger || !risk ? <BlockState compact state="loading" title="正在加载…" />
          : (
            <>
              {(closed.length > 0 || switchLink) && (
              <section className="cc-gates-row" aria-label="业务开关">
                {closed.length > 0 && (
                  <ul className="cc-gates">
                    {closed.map((gate) => (
                      <li key={gate.dom}>
                        <span>{GATE_NAMES[gate.dom] ?? gate.nm}</span>
                        {/* 和「紧急停用开关」页同一个词：当前没有有效配置也写已关停，原因放问号。 */}
                        <StatusTag tone="warn" icon={XCircle} explain={gate.unset
                          ? "这个开关当前没有有效配置，系统按关闭处理，用户现在用不了这项业务。要开放，到「紧急停用开关」页提交恢复审批。"
                          : "有人关了这项业务，用户现在用不了。为什么关、怎么恢复，到「紧急停用开关」页看。"}>已关停</StatusTag>
                      </li>
                    ))}
                  </ul>
                )}
                {switchLink}
              </section>
              )}
              {/* 尺在左、其余数字在右（VS-49）；两条都没有值时不画尺，一句话写完（DP-62）。储备为 0 时近 24 小时比率为 0 就是没有申请（后端零分母规则）。 */}
              <Figure width={560} stack="wide" graphic={risk.bankRunRatio === 0 && (ledger.pressureRatio === 0 || ledger.pressureRatio === null && ledger.queueBacklogUsd === 0)
                ? <p className="cc-line">{ledger.pressureRatio === null
                  ? "储备为 0，近 24 小时没有提现申请，也没有待提现"
                  : `近 24 小时提现申请占储备 ${fmtPct(risk.bankRunRatio)}，待提现总额占储备 ${fmtPct(0)}`}；黄线 {fmtConfigPct(risk.bankRunYellowPct)}、红线 {fmtConfigPct(risk.bankRunRedlinePct)}</p>
                : <ThresholdMeter
                    label="提现压力和黄线、红线"
                    rows={[
                      { key: "flow", label: "近 24 小时提现申请占储备", value: risk.bankRunRatio, text: fmtPct(risk.bankRunRatio), tone: pressure.flow },
                      { key: "backlog", label: "待提现总额占储备", value: (ledger.pressureRatio ?? 0) * 100, text: ledger.pressureRatio === null ? "储备为 0" : fmtPct(ledger.pressureRatio * 100), tone: pressure.backlog },
                    ]}
                    marks={[
                      { key: "yellow", text: `黄线 ${fmtConfigPct(risk.bankRunYellowPct)}`, value: risk.bankRunYellowPct, tone: "warn" },
                      { key: "red", text: `红线 ${fmtConfigPct(risk.bankRunRedlinePct)}`, value: risk.bankRunRedlinePct, tone: "danger" },
                    ]}
                  />}>
              <ul className="cc-list">
                <li>
                  <span>
                    <Explain label="异常账户怎么算" content="风控按当前评分规则标记的账户数。等待重新评分的账户不算在内，它们在待处理里。">异常账户</Explain>
                  </span>
                  <span className="cc-num" data-tone={risk.flaggedAccounts > 0 ? "warn" : "done"}>{fmtNum(risk.flaggedAccounts)} 个</span>
                </li>
                <li>
                  <span>
                    <Explain label="进行中的提现怎么算" content="所有还没结束的提现单：等审核、打款中，也包括被拒或打款失败、钱还没退回的单，测试账号也算。所以比待处理里的待审核提现多。">进行中的提现（含待退回）</Explain>
                  </span>
                  <span className="cc-num"><span className="rd-weak">{fmtNum(ledger.queueBacklogCount)} 笔，</span>{flowUsdt(ledger.queueBacklogUsd)}</span>
                </li>
                <li>
                  <span>
                    <Explain label="风险评分均值怎么算" content={<>进行中的提现单的风险分平均，满分 100，70 分以上算高危。没有风险分的单按 0 算，所以可能比提现审核页低，单笔看提现审核页。 <FoldLink reach={reach} href="/risk/scoring">风险评分规则</FoldLink></>}>提现风险评分均值</Explain>
                  </span>
                  <span className="cc-num" data-tone={ledger.avgRiskScore === 0 ? "done" : undefined}>{ledger.avgRiskScore}</span>
                </li>
              </ul>
              </Figure>
            </>
          )}
        {(error || !ledger || !risk) && switchLink}
      </div>
    </Fold>
  );
}

/** 储备净流入不在首屏，标题行写今天的数，没权限看财务报表的账号靠它看资金（B0 5.3）。 */
function flowConclusion(history: B2LiquidityHistory) {
  const inflow = history.flowWindows.reduce((sum, item) => sum + item.inflowWan, 0);
  const outflow = history.flowWindows.reduce((sum, item) => sum + item.outflowWan, 0);
  if (inflow === 0 && outflow === 0) return "近 8 天储备账没有进出";
  const net = (history.flowWindows.at(-1)?.netWan ?? 0) * 10_000;
  const trend = inflow > outflow ? "近 8 天流入多于流出" : inflow < outflow ? "近 8 天流出多于流入" : "近 8 天流入流出持平";
  return `今日储备净流入 ${net > 0 ? "+" : ""}${usdt(net)}，${trend}`;
}

/** 经营数据卡的分项：B36 这一期的入金渠道、提现构成和此刻没完成的提现。读不到时卡上已经写了重试，这里不再写。 */
const DEPOSIT_CHANNELS = [
  ["bep20Usdt", "BEP20 链上"], ["erc20Usdt", "ERC20 链上"], ["trc20Usdt", "TRC20 链上"], ["bankUsdt", "银行卡支付、银行转账"],
  ["externalDirectUsdt", "外部直付购机"], ["legacyCardUsdt", "国际卡刷卡（已停用）"], ["otherUsdt", "其他"],
] as const;

function PeriodDetail({ period, summary }: { period: B0SummaryPeriod; summary: B0BusinessSummary }) {
  const label = PERIODS.find((item) => item.value === period)!.label;
  const deposits = summary.blocks.deposits?.breakdown;
  const withdrawals = summary.blocks.withdrawals;
  const channels = deposits ? DEPOSIT_CHANNELS.filter(([key]) => !/^0(?:\.0*)?$/.test(String(deposits[key]))) : [];
  return (
    <>
      {deposits && (
        <section aria-label={`${label}入金渠道`}>
          <h3 className="cc-sub">入金渠道 · {label}</h3>
          {channels.length === 0 ? <p className="cc-line" data-muted="">这一期没有入金</p> : (
            <ul className="cc-list">
              {channels.map(([key, name]) => <li key={key}><span>{name}</span><span className="cc-num">{flowUsdt(String(deposits[key]))}</span></li>)}
            </ul>
          )}
        </section>
      )}
      {withdrawals && (
        <section aria-label={`${label}提现构成`}>
          <h3 className="cc-sub">提现构成 · {label}</h3>
          <ul className="cc-list">
            {withdrawals.breakdown && <>
              <li><span>链上 USDT 本金</span><span className="cc-num">{flowUsdt(String(withdrawals.breakdown.usdt))}</span></li>
              <li><span>越南盾银行提现本金</span><span className="cc-num">{flowUsdt(String(withdrawals.breakdown.vndPrincipalUsdt))}</span></li>
              <li><span>手续费</span><span className="cc-num">{flowUsdt(String(withdrawals.breakdown.feesUsdt))}</span></li>
            </>}
            {withdrawals.inTransit && (
              <li>
                <span><Explain label="等着到账的提现怎么算" content={`此刻还在走、用户还没收到钱的提现：等审核、冷却中、打款中、冻结和打款异常的单，不含测试账号，不随时段变。被拒、打款失败等着退回的单不算，所以不会多于「风险与开关」里进行中的提现。数据时间 ${formatBusinessTimeCompact(withdrawals.inTransit.asOf)}。`}>等着到账的提现</Explain></span>
                <span className="cc-num"><span className="rd-weak">{fmtNum(withdrawals.inTransit.count)} 笔，</span>{flowUsdt(withdrawals.inTransit.amountUsdt)}</span>
              </li>
            )}
          </ul>
        </section>
      )}
    </>
  );
}

export function FlowFold({ blocks, period, summary, summaryError, summaryLoading, onRetrySummary, history, historyError, historyRetrying, onRetryHistory, topup, topupOnCard, netFlow24h, clock, refreshKey, reach, open, onOpenChange }: FoldProps & {
  blocks: B0Blocks;
  /** 经营数据选中的时段和它读到的数，读不到时为 null。 */
  period: B0SummaryPeriod;
  summary: B0BusinessSummary | null;
  /** 经营摘要还没读到或读失败：本期入金渠道和提现构成的位置写加载中或读取失败，不留空折叠。 */
  summaryError: string | null;
  summaryLoading: boolean;
  onRetrySummary: () => void;
  history: B2LiquidityHistory | null;
  historyError: string | null;
  historyRetrying: boolean;
  onRetryHistory: () => void;
  topup: Block<Awaited<ReturnType<typeof fetchD1TopupOverview>>>;
  /** 入金卡上已经写了今日充值合计（有 L3 而且读到了），这里只写各渠道。 */
  topupOnCard: boolean;
  netFlow24h: number | null;
  clock: string | null;
  refreshKey: number;
  reach: Reach;
}) {
  const opened = useOpenedOnce(open);
  const redemption = useBlock(fetchB0Redemption, opened && blocks.redemption, refreshKey);
  const title = !blocks.netFlow ? "入金和提现明细" : historyError ? "读取失败" : history ? flowConclusion(history) : "正在加载…";
  const todayFlow = history?.flowWindows.at(-1);
  const moved = history?.flowWindows.some((item) => item.inflowWan > 0 || item.outflowWan > 0);
  // 近 8 天全是 0 时结论在标题行写过，这里不再写，今日明细左右排。
  const quiet = blocks.netFlow && history !== null && !moved && !historyError;
  const today = (
    <>
      {summary ? <PeriodDetail period={period} summary={summary} />
        : (blocks.deposits || blocks.withdrawals) && (summaryError
          ? <BlockState retryKey="folds-345" compact state="error" title="入金和提现明细加载失败" detail={summaryError} onRetry={onRetrySummary} retrying={summaryLoading} />
          : <BlockState compact state="loading" title="正在加载…" />)}
      {blocks.topup && (
        <section aria-label="今日充值">
          <h3 className="cc-sub">今日充值</h3>
          {topup.error ? <BlockState retryKey="folds-350" compact state="error" title="今日充值加载失败" detail={topup.error} onRetry={topup.reload} retrying={topup.loading} />
            : !topup.data ? <BlockState compact state="loading" title="正在加载…" />
              : (
                <>
                  {/* 合计已在入金卡上时不再写，同一个数一页只出现一次（DP-61）；各渠道金额和笔数只在这里。 */}
                  {!topupOnCard && <p className="cc-line">{usdt(topup.data.ledgerTotal)}，{fmtNum(topup.data.ledgerCount)} 笔</p>}
                  {topup.data.reconciliation.length > 0
                    ? (
                      <ul className="cc-list">
                        {topup.data.reconciliation.map((row) => <li key={row.channel}><span>{channelName(row.channel)}</span><span className="cc-num">{flowUsdt(row.ledgerAmount)}<span className="rd-weak">，{fmtNum(row.ledgerCount)} 笔</span></span></li>)}
                      </ul>
                    )
                    : topupOnCard && <p className="cc-line" data-muted="">今天还没有充值到账</p>}
                </>
              )}
        </section>
      )}
      {blocks.redemption && (
        <section aria-label="今日提现">
          <h3 className="cc-sub">今日提现申请</h3>
          {redemption.error ? <BlockState retryKey="folds-370" compact state={redemption.denied ? "denied" : "error"}
            title={redemption.denied ? "没有查看权限" : "今日提现加载失败"} detail={redemption.denied ? "看今日提现要有「财务报表」的查看权限，请超级管理员在「运营账号与权限」里开通。" : redemption.error}
            onRetry={redemption.denied ? undefined : redemption.reload} retrying={redemption.loading} />
            : !redemption.data ? <BlockState compact state="loading" title="正在加载…" />
              : <p className="cc-line">提交 {fmtNum(redemption.data.submitted)} 笔，完成 {fmtNum(redemption.data.confirmed)} 笔，拒绝 {fmtNum(redemption.data.rejected)} 笔{redemption.data.averageLatencyHours == null ? "" : `，平均到账 ${redemption.data.averageLatencyHours} 小时`}</p>}
        </section>
      )}
    </>
  );
  return (
    <Fold title="资金进出" summary={title} icon={ArrowLeftRight} tone="role-2" open={open} onOpenChange={onOpenChange}
      explain={blocks.netFlow ? <>
        储备账每天已确认的进出：流入有充值、财务注资、储备返还／冲正，流出有提现、拒付退回；用余额买设备不算。链上提现放行就算流出，银行提现付款成功才算。
        {netFlow24h != null && ` 滚动近 24 小时净流入 ${fmtAmount(netFlow24h)} USDT，时段不同，数可能不一样。`}
      </> : undefined}
      actions={blocks.netFlow ? <FoldLink reach={reach} href="/finance/pool?tab=flow" read="overview_b2_read">查看资金流</FoldLink> : undefined}>
      <div className="cc-cols">
        {blocks.netFlow && !quiet && (
          <section aria-label="近 8 天资金进出">
            {historyError ? <BlockState retryKey="folds-387" compact state="error" title="资金进出加载失败" detail={historyError} onRetry={onRetryHistory} retrying={historyRetrying} />
              : !history ? <BlockState compact state="loading" title="正在加载…" />
                : <Bars label="近 8 天每天流入和流出" series={[{ name: "流入", slot: 2 }, { name: "流出", slot: 4 }]} rows={history.flowWindows.map((item) => ({ label: item.label, values: [item.inflowWan * 10_000, item.outflowWan * 10_000] }))} format={usdt} height={96} />}
            {todayFlow && <p className="cc-line">今日流入 {usdt(todayFlow.inflowWan * 10_000)}，流出 {usdt(todayFlow.outflowWan * 10_000)}</p>}
          </section>
        )}
        {quiet ? today : <div className="cc-fold-stack">{today}</div>}
      </div>
    </Fold>
  );
}

function FunnelBody({ onSummary }: { onSummary: (text: string) => void }) {
  const { data, loading, error, reload } = useB3Funnel(FUNNEL_FILTERS, "purchase");
  const stages = useMemo(() => data?.stages ?? [], [data]);
  const first = stages[0]?.distinctUsers ?? 0;
  const protectedSample = stages.some((stage) => stage.suppressed);
  const tooFew = !protectedSample && first < SMALL_SAMPLE;
  const allSmall = stages.every((stage) => stage.suppressed || stage.distinctUsers === null || stage.distinctUsers < SMALL_SAMPLE);
  const worst = stages.slice(1).reduce<{ from: string; to: string; cvr: number } | null>((found, stage, index) => {
    const previous = stages[index];
    if (stage.cvrFromPrev == null || previous.distinctUsers == null || stage.distinctUsers == null || previous.distinctUsers < SMALL_SAMPLE || stage.distinctUsers < SMALL_SAMPLE) return found;
    return !found || stage.cvrFromPrev < found.cvr ? { from: previous.stage, to: stage.stage, cvr: stage.cvrFromPrev } : found;
  }, null);
  const noRegistrations = data?.reason === "EMPTY_REGISTRATION_DENOMINATOR";
  const conclusion = error ? "读取失败"
    : !data ? "正在加载…"
      : !data.available ? (noRegistrations ? "暂无转化数据" : "当前条件下暂时无法计算")
        : tooFew ? "注册不足 5 人，样本过小"
          : allSmall ? "每一步人数都太少，样本过小"
            : protectedSample ? "部分阶段样本过小，暂不比较流失"
              : worst ? `流失最多的一步是${worst.from}到${worst.to}` : "每一步人数都太少，样本过小";
  useEffect(() => { onSummary(conclusion); }, [conclusion, onSummary]);
  if (error) return <BlockState compact state="error" title="用户转化加载失败" detail={error} onRetry={() => void reload()} retrying={loading} />;
  if (!data) return <BlockState compact state="loading" title="正在加载…" />;
  if (!data.available) {
    if (noRegistrations) return <BlockState compact state="empty" title="当前筛选下没有注册用户" detail={data.message || "有符合条件的注册用户后会显示转化数据。"} />;
    const title = data.reason === "ACTOR_COVERAGE_INCOMPLETE"
      ? "部分事件缺少用户或时间，已停止计算"
      : "当前条件下暂时无法计算";
    return <BlockState compact state="empty" title={title} detail={data.message || "用户行为数据不完整。"} />;
  }
  // 结论已经写在折叠标题行，这里不再写一遍（VS-105），只说什么时候会有图。
  if (tooFew || allSmall) return <p className="cc-line" data-muted="">满 5 人的步骤显示人数，不满 5 人的步骤先不显示。</p>;
  return (
    <div className="cc-fold-stack cc-bars">
      <BarList label="注册到提现各步人数" slot={3} max={first} rows={stages.map((stage) => {
        const shown = !stage.suppressed && stage.distinctUsers !== null && stage.distinctUsers >= SMALL_SAMPLE;
        return { key: stage.key, label: stage.stage, value: shown ? stage.distinctUsers : null, text: shown ? `${fmtNum(stage.distinctUsers!)} 人` : "样本过小" };
      })} />
      {!protectedSample && worst && <p className="cc-line">{worst.from}到{worst.to}只有 {worst.cvr}% 走到下一步</p>}
    </div>
  );
}

type Registrations = NonNullable<B0BusinessSummary["blocks"]["registrations"]>;

/** 经营数据选中时段每天（「全部」按月）的新注册。今日只有一天，不画。 */
function RegistrationTrend({ period, registrations }: { period: B0SummaryPeriod; registrations: Registrations }) {
  const label = PERIODS.find((item) => item.value === period)!.label;
  const byMonth = period === "all";
  const rows = byMonth
    ? Object.entries(registrations.trend.reduce<Record<string, number>>((months, point) => ({ ...months, [point.from.slice(0, 7)]: (months[point.from.slice(0, 7)] ?? 0) + point.count }), {}))
      .map(([month, count]) => ({ label: month, values: [count] }))
    : registrations.trend.map((point) => ({ label: point.from.slice(5), values: [point.count] }));
  return (
    <section aria-label={`${label}新注册走势`}>
      <h3 className="cc-sub">{byMonth ? "每月新注册 · 全部" : `每天新注册 · ${label}`}</h3>
      {rows.every((row) => row.values[0] === 0)
        ? <p className="cc-line" data-muted="">这一期没有新注册</p>
        : <Bars label={`${label}${byMonth ? "每月" : "每天"}新注册人数`} series={[{ name: "新注册", slot: 3 }]} rows={rows} format={(value) => `${fmtNum(value)} 人`} height={96} />}
    </section>
  );
}

export function FunnelFold({ funnel, period, registrations, refreshKey, reach, open, onOpenChange }: FoldProps & {
  /** 有转化读权才读漏斗；只有注册读权时这里只放新注册走势。 */
  funnel: boolean;
  period: B0SummaryPeriod;
  registrations: Registrations | null;
  refreshKey: number;
  reach: Reach;
}) {
  const opened = useOpenedOnce(open);
  const [summary, setSummary] = useState<string | null>(null);
  const trend = registrations && period !== "today" ? <RegistrationTrend period={period} registrations={registrations} /> : null;
  const title = funnel ? summary ?? (opened ? "正在加载…" : "点开看注册到提现各步人数")
    : registrations ? (period === "today" ? "选本周、本月或全部看新注册走势" : `${PERIODS.find((item) => item.value === period)!.label}每${period === "all" ? "月" : "天"}新注册的走势`)
      : "正在加载…";
  return (
    <Fold title="用户与转化" summary={title} icon={Users} tone="role-3" open={open} onOpenChange={onOpenChange}
      actions={<FoldLink reach={reach} href="/overview/funnel">查看明细</FoldLink>}>
      {trend && funnel ? <div className="cc-fold-stack">{trend}{opened && <FunnelBody key={refreshKey} onSummary={setSummary} />}</div>
        : trend ?? (funnel && opened && <FunnelBody key={refreshKey} onSummary={setSummary} />)}
    </Fold>
  );
}

function KpiDetail({ kpi, reach, onClose }: { kpi: B0Kpi; reach: Reach; onClose: () => void }) {
  const pass = kpi.smallSample ? null : kpi.pass;
  const drawn = kpi.series.some((value) => value !== null);
  return (
    <Modal title={operatorCopyText(kpi.label)} icon={Target} onClose={onClose} footer={<Button onClick={onClose}>关闭</Button>}
      sub={pass === null ? <StatusTag tone="done">{kpi.smallSample ? "样本过小" : "暂无法计算"}</StatusTag>
        : pass ? <StatusTag tone="ok">达标</StatusTag> : <StatusTag tone="warn">未达标</StatusTag>}>
      <div className="cc-fold-stack">
        {/* 样本过小只在标题下写一处；大字只给真的数字（VS-102）。 */}
        <Facts>
          {!kpi.smallSample && <Fact k="当前值" lead>{kpi.value}</Fact>}
          <Fact k="目标">{targetText(kpi.target)}</Fact>
          <Fact k="数据来源">用户行为事件</Fact>
        </Facts>
        <p className="rd-note">怎么算：{operatorCopyText(kpi.hint).replace(/去重用户数?/g, "人数") || "—"}</p>
        {drawn ? <TrendLines label={`${kpi.label}的走势`} ticks={kpi.trendLabels} format={String} height={96} series={[{ key: "kpi", label: kpi.label, slot: 2, values: kpi.series }]} />
          : !kpi.smallSample && <p className="cc-line" data-muted="">{kpi.trendSuppressed ? "样本过小，暂时不画趋势" : "趋势数据不足，暂时不画"}</p>}
        {drawn && kpi.trendSuppressed && !kpi.smallSample && <p className="cc-line" data-muted="">部分时段样本过小，曲线在这些时段断开。</p>}
        {reach("/analytics/kpi") && <p className="cc-line"><Link className="rd-link" href="/analytics/kpi" prefetch={false}>查看关键指标</Link></p>}
      </div>
    </Modal>
  );
}

export function KpiFold({ refreshKey, reach, open, onOpenChange }: FoldProps & { refreshKey: number; reach: Reach }) {
  const opened = useOpenedOnce(open);
  const kpis = useBlock(fetchB0Kpis, opened, refreshKey);
  const [selected, setSelected] = useState<B0Kpi | null>(null);
  useEffect(() => { if (kpis.denied) setSelected(null); }, [kpis.denied]);
  const rows = kpis.data ?? [];
  const effective = rows.map((kpi) => ({ ...kpi, pass: kpi.smallSample ? null : kpi.pass, suppressed: kpi.smallSample }));
  const rollup = rollupKpiPassState(effective);
  const failedKpis = effective.filter((kpi) => kpi.pass === false);
  const unknownKpis = effective.filter((kpi) => !kpi.smallSample && kpi.pass === null);
  const smallKpis = effective.filter((kpi) => kpi.smallSample);
  const passedKpis = effective.filter((kpi) => kpi.pass === true);
  const summary = kpis.denied ? "没有查看权限" : kpis.error ? "读取失败"
    : !opened ? "点开看哪些目标没达到"
      : !kpis.data ? "正在加载…"
        : rows.length === 0 ? "关键指标暂无数据"
          : rollup.failed === 0 && rollup.unknown === 0 && rollup.suppressed === 0 ? (rollup.total === 8 ? "八项都达标" : `${rollup.total} 项都达标`)
            : [rollup.failed > 0 ? `未达标 ${rollup.failed} 项` : "", rollup.unknown > 0 ? `暂无法计算 ${rollup.unknown} 项` : "", rollup.suppressed > 0 ? `样本过小 ${rollup.suppressed} 项` : ""].filter(Boolean).join("，");
  // 只剩一组时标题行的摘要已经说了这组是什么，不再写一遍（VS-105）。
  const groups = ([["暂无法计算", unknownKpis], ["样本过小", smallKpis], ["已达标", passedKpis]] as const).filter(([, items]) => items.length > 0);
  const onlyGroup = failedKpis.length === 0 && groups.length === 1;
  const names = (title: string, items: readonly B0Kpi[]) => (
    <div key={title} className="cc-names">
      {!onlyGroup && <span>{title}</span>}
      <ul aria-label={title}>{items.map((kpi) => <li key={kpi.n}><button type="button" className="cc-link-button" onClick={() => setSelected(kpi)}>{operatorCopyText(kpi.label)}</button></li>)}</ul>
    </div>
  );
  return (
    <Fold title="关键指标" summary={summary} icon={Target} tone="role-3" open={open} onOpenChange={onOpenChange}
      actions={<FoldLink reach={reach} href="/analytics/kpi">查看关键指标</FoldLink>}>
      {opened && (kpis.error ? <BlockState compact state={kpis.denied ? "denied" : "error"}
        title={kpis.denied ? "看关键指标要有「关键指标」的查看权限" : "关键指标加载失败"} detail={kpis.denied ? "请超级管理员在「运营账号与权限」里开通。" : kpis.error}
        onRetry={kpis.denied ? undefined : kpis.reload} retrying={kpis.loading} />
        : !kpis.data ? <BlockState compact state="loading" title="正在加载…" />
          : rows.length === 0 ? <BlockState state="empty" title="关键指标暂无数据" />
            : (
              <div className="cc-fold-stack">
                {failedKpis.length > 0 && (
                  <ul className="cc-kpis" aria-label="没有达到目标的指标">
                    {failedKpis.map((kpi) => (
                      <li key={kpi.n}>
                        <button type="button" className="cc-kpi" onClick={() => setSelected(kpi)}>
                          <span className="cc-kpi-name">{operatorCopyText(kpi.label)}</span>
                          <span className="cc-num">{kpi.value}</span>
                          <span className="cc-kpi-target">目标 {targetText(kpi.target)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {groups.map(([title, items]) => names(title, items))}
              </div>
            ))}
      {selected && !kpis.denied && <KpiDetail kpi={selected} reach={reach} onClose={() => setSelected(null)} />}
    </Fold>
  );
}

/** 展开选择按账号记住（DP-50）。有异常的默认展开，这次手动收起后才收着（DP-04）。 */
export function useFoldChoices(adminId: number | undefined) {
  const key = `nexion-admin-b0-folds-v1:${adminId ?? "anonymous"}`;
  const [remembered, setRemembered] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(window.localStorage.getItem(key) ?? "{}") as Record<string, boolean>;
    } catch {
      return {};
    }
  });
  const [thisVisit, setThisVisit] = useState<Record<string, boolean>>({});
  return {
    isOpen: (fold: string, alert = false) => thisVisit[fold] ?? (alert || remembered[fold] === true),
    setOpen: (fold: string, open: boolean) => {
      const next = { ...remembered, [fold]: open };
      setThisVisit((current) => ({ ...current, [fold]: open }));
      setRemembered(next);
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // 存不下时只影响下次打开的默认状态。
      }
    },
  };
}
