"use client";

/** 资金储备与应付款四个页签的内容。这里只管显示，读取、权限和写操作都在 d3-treasury.tsx。 */
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { CircleHelp, CalendarClock, ReceiptText, ShieldCheck } from "lucide-react";
import { BlockState, Button, Check, CheckGroup, Cell, ColumnChart, Conclusion, DiffList, Donut, Explain, Fact, Facts, Field, Figure, Fold, InlineRetry, KeyValues, LevelList, ListBand, Notice, Panel, Segments, Select, StatusTag, Table, Td, Th, TierBand, Tr, TrendLine, Drawer, type ChartSlot, type ListBandItem, type StateTone, ListTime } from "@/app/components/rd";
import { businessOffsetMinutes, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import type { D3ForecastConfig, D3Main, D3MaturityForecast, D3NetExposure, D3WaterLevel } from "@/lib/admin/d-client";
import type { B2LiquidityHistory } from "@/lib/admin/b-restoration-client";
import { HELD_LIABILITY_CATEGORIES, LIABILITY_EXPLANATIONS, liabilityDisplayName } from "@/lib/admin/liability-labels";
import { operatorCopyText } from "@/lib/admin/operator-copy";
import { COVER_UNCOMPUTABLE_COPY, coverDaysText, formatReserveCoverDays } from "@/lib/admin/treasury-cover-days";
import { amountDigits, amountText } from "@/lib/admin/treasury-amount";
import { TREASURY_VALUATION_UNAVAILABLE } from "@/lib/admin/treasury-valuation";
import { amountDisplay } from "@/lib/format";

/** 90 天不再提供。已有的 90 天草稿还看得到，但不能连别的改动一起保存（PCN-38）。 */
export const FORECAST_90D_BLOCK = "90 天不再提供，改成 7 天或 30 天才能保存。";
const UVT_VALUATION_NOTE = "UVT 按最新有效价格折算；没有有效价格时，含 UVT 的金额和占比显示「暂时无法估值」，其余照常显示。";

export type ForecastValues = Pick<D3ForecastConfig, "reserveCategories" | "liabilityCategories" | "forecastWindow" | "genesisIncluded" | "includeFarLiabilities" | "stakingInterestMode" | "trialStressEnabled">;
export interface Loadable<T> { data: T | null; loading: boolean; error: string }
export interface CrossLink { href: string; label: string; reachable: boolean }
interface WaterFailure { reason: string; retrying: boolean; onRetry: () => void; readingsUnavailable: boolean }

export const categoryText = (key: string) => liabilityDisplayName(key, ({ usdt: "USDT 储备", otherLiquid: "其他可用资产" } as Record<string, string>)[key] ?? "其他科目");
export { amountText } from "@/lib/admin/treasury-amount";
/** share 是后端给的比例，保留其真实位数，不额外截成一位。 */
const shareText = (share: number | null) => share === null ? TREASURY_VALUATION_UNAVAILABLE : `${Number((share * 100).toFixed(6))}%`;
export const money = (value: number | null) => value === null ? TREASURY_VALUATION_UNAVAILABLE : `${amountText(value)} USDT`;
const compact = (value: number) => {
  const size = Math.abs(value);
  return size >= 1_000_000 ? `${Number((value / 1_000_000).toFixed(2))}M` : size >= 1_000 ? `${Number((value / 1_000).toFixed(1))}K` : String(Number(value.toFixed(2)));
};
const windowDays = (window: string) => window.replace("d", " 天");
const interestModeText = (mode: D3ForecastConfig["stakingInterestMode"]) => (mode === "LINEAR" ? "按日线性" : "到期确认");
const includedText = (on: boolean) => (on ? "计入" : "不计入");
/** 这页只看钱够不够。后端的「正常运营」容易读成业务都正常，这里换成只说资金；有的建议自带「建议」二字，不重复写。 */
const adviceText = (water: D3WaterLevel) => (water.tier === "NORMAL" ? "资金够付，这页无需处理" : water.suggestedAction.startsWith("建议") ? water.suggestedAction : `建议：${water.suggestedAction}`);
/** 全页时间一种写法：2026-11-05 14:30（北京时间），时区跟配置走（TX-25、TX-26）。 */
export const timeText = (value: string | undefined) => `${formatBusinessTimeCompact(value, "—")}（${businessZone().label}）`;

const WATER_LABEL: Record<D3WaterLevel["tier"], string> = { NORMAL: "正常", WATCH: "关注", WARNING: "预警", DANGER: "危险" };
const WATER_TONE = { NORMAL: "ok", WATCH: "warn", WARNING: "warn", DANGER: "danger" } as const;
/** 档位带最后一档的显示上限：够付一年以上天数就没有判断价值（coverDaysText 同一口径）。 */
const COVER_CAP_DAYS = 365;
/** 后端日均到期为 0 且有储备时返回的占位覆盖天数（OpsTreasuryService.calculateReserveCoverDays），不能当真实可覆盖天数画指针。 */
const COVER_PLACEHOLDER_DAYS = 999;
// 后端日均先按 6 位小数算天数、再按 2 位显示，显示为 0 的小额到期天数仍有效；只有日均为 0 且天数正好是占位值时才是占位。
const isCoverDaysComputable = (cumulativeDueUsdt: number, water: D3WaterLevel) =>
  water.coverDaysComputable ?? (
    cumulativeDueUsdt > 0
    && Number.isFinite(water.reserveCoverDays)
    && water.reserveCoverDays >= 0
    && !(water.dailyAverageDueUsdt === 0 && water.reserveCoverDays === COVER_PLACEHOLDER_DAYS)
  );

export function d3WaterTier({ reserve: { waterLevel: water }, maturity7 }: D3Main) {
  return water.coverDaysComputable === false
    || (maturity7.cumulativeUsdt > 0 && !isCoverDaysComputable(maturity7.cumulativeUsdt, water))
    ? undefined : water.tier;
}
/** 一类占到这个比例时，环几乎是单色，说明不了构成，写一句话（DP-62）。 */
const RING_DOMINANT_SHARE = 0.9;

/** 后端给的是 >=30d、15-30d、<7d 这种写法，这里换成运营能读的话。 */
function thresholdText(condition: string) {
  const atLeast = /^>=(\d+)d$/.exec(condition);
  if (atLeast) return `${atLeast[1]} 天及以上`;
  const below = /^<(\d+)d$/.exec(condition);
  if (below) return `不足 ${below[1]} 天`;
  const range = /^(\d+)-(\d+)d$/.exec(condition);
  return range ? `${range[1]}–${range[2]} 天` : condition;
}

/** 同一种写法换成档位带要的上下界；认不出的写法返回 null，页面退回等级表。 */
function thresholdBounds(condition: string): { from: number; to: number } | null {
  const atLeast = /^>=(\d+)d$/.exec(condition);
  if (atLeast) return { from: Number(atLeast[1]), to: COVER_CAP_DAYS };
  const below = /^<(\d+)d$/.exec(condition);
  if (below) return { from: 0, to: Number(below[1]) };
  const range = /^(\d+)-(\d+)d$/.exec(condition);
  return range ? { from: Number(range[1]), to: Number(range[2]) } : null;
}

/** 次日 UTC 00:00 是真实的切换时点，这里补上业务时区里是几点（T08 第 4 条）。 */
export function effectiveText() {
  const minutes = ((businessOffsetMinutes() % 1440) + 1440) % 1440;
  const clock = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  return `次日 UTC 00:00（${businessZone().label} ${clock}）起生效`;
}

/** 到期预测只算这三类。其余类只进差额，勾不勾都不进到期（后端 maturityForecast）。 */
const DUE_CATEGORIES = ["withdrawal_queue", "staking_interest", "genesis_daily_emission"];

/** 这一类现在算不算：科目要勾着，创世和远期还要各自的总开关开着（后端 configuredLiabilityIncluded）。 */
function liabilityOffReason(category: string, config: ForecastValues) {
  if (!config.liabilityCategories[category]) return "这类没有勾选";
  if (category === "genesis_daily_emission" && !config.genesisIncluded) return "「计入创世节点收益」关着";
  if (category === "nex_v2_future" && !config.includeFarLiabilities) return "「计入远期应付款」关着";
  return undefined;
}

/** 到期金额现在由哪几项组成，跟着当前生效的设置走。 */
function dueParts(config: ForecastValues, trial: boolean | undefined) {
  const parts = [
    !liabilityOffReason("withdrawal_queue", config) && "提现",
    !liabilityOffReason("staking_interest", config) && "质押奖励",
    !liabilityOffReason("genesis_daily_emission", config) && "创世节点收益",
    trial && "试用业务（压力测试）",
  ].filter(Boolean);
  return parts.length ? parts.join(" + ") : "现在的预测设置没有计入到期项";
}

const TREASURY_SOURCE_LABELS: Record<string, string> = {
  "nx_treasury_reserve_ledger": "储备资金账本",
  "nx_staking_position.amount_usdt": "质押锁定记录",
  "nx_user_wallet": "用户钱包余额",
  "nx_user_wallet.usdt_available": "用户钱包余额",
  "nx_staking_position": "质押锁定金额与奖励",
  "nx_staking_position.estimated_interest_usdt": "待付质押奖励",
  "nx_genesis_holding": "创世节点持仓",
  "nx_genesis_holding × nx_genesis_series.daily_dividend_rate_pct": "创世节点持仓",
  "nx_nex_lock_order": "UVT 锁仓订单",
  "nx_nex_lock_order active maturity": "UVT 锁仓订单",
  "nx_withdrawal_order": "提现订单",
  "nx_withdrawal_order active queue": "待处理提现订单",
  "nx_wallet_ledger": "钱包资金流水",
  "nx_wallet_ledger pending commission": "待解锁奖励流水",
  "nx_treasury_legacy_lock_liability": "存量锁定金额及奖励",
  "nx_treasury_legacy_lock_liability active principal + accrued interest": "存量锁定记录",
  "nx_vietqr_reconciliation": "VietQR 银行回单",
  "nx_vietqr_reconciliation open suspense rows": "VietQR 待核回单",
};

function treasurySourceLabel(source: string) {
  const value = source.trim();
  return TREASURY_SOURCE_LABELS[value] ?? (value.startsWith("nx_") ? "系统账目" : value || "系统账目");
}

function RelatedLinks({ links }: { links: readonly CrossLink[] }) {
  return (
    <nav className="rd-links" aria-label="相关页面">
      <span>相关页面</span>
      {links.map((link) => link.reachable
        ? <Link key={link.href} className="rd-link" href={link.href}>{link.label}</Link>
        : <span key={link.href} aria-disabled="true">{link.label} · 无权限</span>)}
    </nav>
  );
}

/** 一句话结论。预警和危险时页面把它放在页签外面，切到哪个页签都看得到；其他情况放在资金概况里。 */
export function FundConclusion({ main, emergencyLink, withdrawalsLink }: { main: D3Main; emergencyLink: CrossLink; withdrawalsLink: CrossLink }) {
  const water = main.reserve.waterLevel;
  const noDue = main.maturity7.cumulativeUsdt === 0;
  const tier = d3WaterTier(main);
  // 不可算（B279 标记为 false，或旧回包有到期却算不出天数）时不下等级结论（TX-38）。
  if (!tier) {
    return <Conclusion state="unknown" icon={CircleHelp} lead>
      {noDue ? "未来 7 天没有到期" : `资金安全：暂时无法判断，${COVER_UNCOMPUTABLE_COPY}`}
    </Conclusion>;
  }
  const tone = WATER_TONE[tier];
  const days = coverDaysText(water.reserveCoverDays);
  const next = water.tier === "DANGER" ? emergencyLink : water.tier === "WARNING" ? withdrawalsLink : null;
  const coverComputable = isCoverDaysComputable(main.maturity7.cumulativeUsdt, water);
  // 这一屏最大的字是统计里的关键数字（VS-50 每屏一个），结论整句一个字号，异常时靠底色和整句放大。
  const cover = noDue ? "未来 7 天没有到期" : coverComputable ? `可覆盖 ${days}` : COVER_UNCOMPUTABLE_COPY;
  return (
    <Conclusion
      state={tone}
      icon={ShieldCheck}
      lead
      strong={water.tier === "DANGER"}
      hint={`${adviceText(water)}。`}
      action={next?.reachable ? <Link className="rd-btn" data-variant={water.tier === "DANGER" ? "danger-outline" : "secondary"} data-size="md" href={next.href}><span className="rd-btn-face">{next.label}</span></Link> : undefined}
    >
      资金安全：{WATER_LABEL[water.tier]}，{cover}
    </Conclusion>
  );
}

export function OverviewTab({ main, links, waterFailure }: { main: D3Main; links: readonly CrossLink[]; waterFailure?: WaterFailure }) {
  const { reserve, liabilities, maturity7 } = main;
  const water = reserve.waterLevel;
  const readingsUnavailable = waterFailure?.readingsUnavailable;
  const statDigits = amountDigits([readingsUnavailable ? null : reserve.reserveTotalUsdt, liabilities.totalUsdt, readingsUnavailable ? null : maturity7.cumulativeUsdt]);
  const sources = Array.from(new Set([...(readingsUnavailable ? [] : reserve.sources), ...liabilities.sources].map(treasurySourceLabel)));
  const reserveParts = [
    { key: "usdt", name: "USDT 储备", sub: "基础可动用储备", value: reserve.usdtReserveUsdt, slot: 1 as ChartSlot },
    { key: "other", name: "其他高流动资产", sub: "暂不计入储备", value: reserve.otherLiquidUsdt, slot: "other" as ChartSlot },
  ];
  const liveParts = reserveParts.filter((part) => part.value > 0);
  const share = (value: number) => (reserve.reserveTotalUsdt > 0 ? `${(value / reserve.reserveTotalUsdt * 100).toFixed(1)}%` : "—");
  // 储备组成收起（01 映射表）。两类都有钱才画环，中间写总额，图例写每类的数；只有一类时不画，结论写在摘要里（DP-62）。
  const locked = { key: "locked", label: "已扣除质押锁定金额", explain: "锁定中，不能动用", value: money(-reserve.lockedStakingPrincipalDeductedUsdt || 0), mono: true };
  const composition = (
    <Fold title="储备组成" summary={liveParts.length > 1 ? `${liveParts.length} 类` : liveParts.length ? `全部是 ${liveParts[0].name}` : "目前没有可用储备"}
      explain="USDT 储备是基础可动用储备，其他高流动资产暂不参与储备计算。可用储备已扣除质押锁定金额。">
      <div className="d3-kv">
        {liveParts.length > 1
          ? <div className="rd-stack">
              <Donut label="储备组成" center={amountText(reserve.reserveTotalUsdt)} centerLabel="USDT" segments={reserveParts.map((part) => ({ key: part.key, label: part.name, value: part.value, slot: part.slot, text: money(part.value), share: share(part.value) }))} />
              <KeyValues rows={[locked]} />
            </div>
          : <KeyValues rows={[...reserveParts.map((part) => ({ key: part.key, label: part.name, explain: part.sub, value: money(part.value), mono: true })), locked]} />}
      </div>
    </Fold>
  );
  // 档位带：四档等宽、边界写在下面。阈值写法认不出时退回等级表。不可算时不画指针。
  const bounds = water.thresholds.map((row) => ({ row, bound: thresholdBounds(row.condition) }));
  const currentTier = d3WaterTier(main) ?? "";
  // 关注和预警都是橙，不是当前档时关注退成灰，相邻两档才分得开。
  const bandTone = (tier: D3WaterLevel["tier"]): StateTone => (tier === "WATCH" && tier !== currentTier ? "done" : WATER_TONE[tier]);
  const tiers = bounds.every((item) => item.bound)
    ? bounds.map(({ row, bound }) => ({ key: row.tier, label: WATER_LABEL[row.tier], tone: bandTone(row.tier), from: bound!.from, to: bound!.to })).sort((a, b) => a.from - b.from)
    : null;
  const noDue = maturity7.cumulativeUsdt === 0;
  const coverComputable = isCoverDaysComputable(maturity7.cumulativeUsdt, water);
  const coverValue = coverComputable ? Math.min(water.reserveCoverDays, COVER_CAP_DAYS) : null;
  const coverText = noDue
    ? formatReserveCoverDays(0, water.reserveCoverDays)
    : coverComputable
      ? formatReserveCoverDays(maturity7.cumulativeUsdt, water.reserveCoverDays)
      : COVER_UNCOMPUTABLE_COPY;
  const levels = waterFailure ? (
    <BlockState state="error" title="资金安全等级加载失败" detail={waterFailure.reason} retrying={waterFailure.retrying} onRetry={waterFailure.onRetry} />
  ) : (
    <Panel title="资金安全等级" explain="按未来 7 天到期的应付款判断，不随页签里选的窗口变。「关注」只是提醒，和今日概览的资金告警各按各的标准。">
      <div className="d3-levels">
        <Figure width={560} stack="wide" graphic={tiers
          ? <TierBand label="资金安全等级" tiers={tiers} current={currentTier} value={coverValue} valueText={coverText} boundText={(value) => (value === COVER_CAP_DAYS ? "1 年" : value === 0 ? "0" : `${value} 天`)} />
          : <LevelList label="资金安全等级" rows={water.thresholds.map((row) => ({ key: row.tier, label: WATER_LABEL[row.tier], note: thresholdText(row.condition), tone: WATER_TONE[row.tier], current: row.tier === currentTier }))} />}>
          <Facts>
            <Fact k="通知方式">{currentTier ? water.notification : "—"}</Fact>
            <Fact k="平均每天到期">{water.coverDaysComputable === true && water.dailyAverageDueUsdt === 0
              ? "小于 0.01 USDT" : money(water.dailyAverageDueUsdt)}</Fact>
          </Facts>
        </Figure>
      </div>
    </Panel>
  );
  const dueTone = waterFailure ? "neutral" : currentTier === "DANGER" ? "danger" : currentTier === "WARNING" ? "warn" : "neutral";
  return (
    <>
      <ListBand label="资金概况" mode="summary" items={[
        {
          key: "reserve",
          label: "可用储备",
          dot: "neutral",
          value: readingsUnavailable ? "—" : amountText(reserve.reserveTotalUsdt, statDigits),
          unit: readingsUnavailable ? undefined : "USDT",
          sub: readingsUnavailable ? undefined : `累计注入 ${amountText(reserve.injectedCumulativeUsdt)}`,
          explain: { label: "可用储备的口径", content: `USDT 储备已扣除质押锁定的钱，其他高流动资产暂不计入。累计注入是登记过的凭证合计，不是现在的余额。${readingsUnavailable ? "" : `精确值 ${reserve.reserveTotalUsdt} USDT。`}` },
        },
        {
          key: "liabilities",
          label: "应付款",
          dot: "neutral",
          value: amountText(liabilities.totalUsdt, statDigits),
          unit: liabilities.totalUsdt === null ? undefined : "USDT",
          explain: { label: "应付款的口径", content: `共 9 类，待核实的银行充值算在第 9 类。明细在「应付款与到期」。${UVT_VALUATION_NOTE}${liabilities.totalUsdt === null ? "" : `精确值 ${liabilities.totalUsdt} USDT。`}` },
        },
        {
          key: "maturity7",
          label: "7 天到期应付款",
          dot: dueTone,
          tone: dueTone,
          value: readingsUnavailable ? "—" : amountText(maturity7.cumulativeUsdt, statDigits),
          unit: readingsUnavailable ? undefined : "USDT",
          explain: { label: "7 天到期应付款的口径", content: `${dueParts(main.config, readingsUnavailable ? undefined : maturity7.trialStressIncluded)}。固定看未来 7 天。${readingsUnavailable ? "" : `精确值 ${maturity7.cumulativeUsdt} USDT。`}` },
        },
      ]} />
      {/* 面板位置固定，危险态只换颜色和内容，眼睛靠位置找东西（06 审查 6）。 */}
      {levels}
      {!readingsUnavailable && composition}
      <Fold title="数据来源" summary={`${sources.length} 项，都来自系统账目`}>
        <p className="rd-note">{sources.join("、")}</p>
      </Fold>
      <RelatedLinks links={links} />
    </>
  );
}

function MaturityPanel({ maturity, loading, error, onRetry }: { maturity: D3MaturityForecast | null; loading: boolean; error: string; onRetry: () => void }) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  if (!maturity) {
    return (
      <Panel title="哪天要付的钱最多" data-testid="b2-maturity-chart">
        {loading ? <BlockState state="loading" title="正在加载到期预测…" /> : <BlockState state="error" title="到期预测加载失败，不显示旧数据" detail={error} onRetry={onRetry} />}
      </Panel>
    );
  }
  const days = maturity.daily.length;
  const selectedDay = maturity.daily.find((row) => row.date === selectedDate);
  const digits = amountDigits(maturity.daily.flatMap((row, index) => [row.withdrawDueUsdt, row.interestDueUsdt, row.genesisDividendUsdt, row.trialShadowStressUsdt, row.totalDueUsdt, maturity.cumulative[index].amountUsdt]));
  const noDue = maturity.cumulativeUsdt === 0;
  const trial = maturity.trialStressIncluded;
  const dueDays = maturity.daily.filter((row) => row.totalDueUsdt > 0);
  const peak = dueDays.reduce<D3MaturityForecast["daily"][number] | null>((best, row) => (!best || row.totalDueUsdt > best.totalDueUsdt ? row : best), null);
  // 到期的钱是往来的钱：青色，0 淡一档（VS-17）。
  const dim = (value: number) => <span className={value === 0 ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow"}>{amountText(value, digits)}</span>;
  const partList = (row: D3MaturityForecast["daily"][number]): [string, number][] => [["提现", row.withdrawDueUsdt], ["质押奖励", row.interestDueUsdt], ["创世节点", row.genesisDividendUsdt], ...(trial ? [["试用业务", row.trialShadowStressUsdt] as [string, number]] : [])];
  const partText = (list: [string, number][]) => list.map(([name, value]) => `${name} ${amountText(value)}`).join(" · ");
  const parts = (row: D3MaturityForecast["daily"][number]) => partText(partList(row));
  return (
    <Panel title="哪天要付的钱最多" sub={`未来 ${days} 天 · USDT${dueDays.length > 1 && peak ? ` · 峰值 ${peak.date.slice(5)} ${amountText(peak.totalDueUsdt)}` : ""}`} data-testid="b2-maturity-chart"
      explain={maturity.farLiabilityExcluded ? "UVT 锁仓要 24 个月后才到期，不在这张图里，也不算眼下必须付的钱。" : operatorCopyText(maturity.farLiabilityNote)}>
      <div className="rd-stack d3-maturity">
        {trial && <Notice tone="warn">含试用业务压力测试，不是实际应付款。</Notice>}
        {noDue ? <BlockState state="empty" title={`未来 ${days} 天没有到期`} />
          : dueDays.length === 1 && peak ? <BlockState state="empty" title={`只有 ${peak.date.slice(5)} 到期，${money(peak.totalDueUsdt)}`} detail={partText(partList(peak).filter(([, value]) => value > 0))} /> : (
          <div className="rd-split" data-even="" role="group" aria-label="每日预计兑付额柱状图与累计到期负债曲线">
            <div className="rd-stack">
              <p className="rd-note">每天到期</p>
              <ColumnChart label={`未来 ${days} 天每天到期`} format={money} axisFormat={compact} series={[{ label: "到期", slot: 3 }]}
                data={maturity.daily.map((row) => ({ key: row.date, tick: row.date.slice(5), values: [row.totalDueUsdt], detail: <span>{parts(row)}</span> }))} />
            </div>
            <div className="rd-stack">
              <p className="rd-note">累计到期</p>
              <TrendLine label={`未来 ${days} 天累计到期`} format={money} axisFormat={compact} slot={3}
                data={maturity.cumulative.map((row) => ({ key: row.date, tick: row.date.slice(5), value: row.amountUsdt }))} />
            </div>
          </div>
        )}
        <Fold title="每日明细" summary={noDue ? `${days} 天，全部为 0` : `${days} 天，每天的构成和累计`} inset>
          <Table label="每日到期明细" className="d3-daily">
            <thead><tr>
              <Th>日期</Th><Th className="d3-daily-part" align="right">提现</Th><Th className="d3-daily-part" align="right">质押奖励</Th><Th className="d3-daily-part" align="right">创世节点收益</Th>
              {trial && <Th className="d3-daily-part" align="right">试用业务压力测试</Th>}
              <Th align="right">当日合计</Th><Th align="right">累计</Th>
              <Th className="d3-daily-open" align="right">构成</Th>
            </tr></thead>
            <tbody>
              {maturity.daily.map((row, index) => (
                <Tr key={row.date}>
                  <Td><Cell num main={row.date} /></Td>
                  <Td className="d3-daily-part" align="right"><Cell num full title={String(row.withdrawDueUsdt)} main={dim(row.withdrawDueUsdt)} /></Td>
                  <Td className="d3-daily-part" align="right"><Cell num full title={String(row.interestDueUsdt)} main={dim(row.interestDueUsdt)} /></Td>
                  <Td className="d3-daily-part" align="right"><Cell num full title={String(row.genesisDividendUsdt)} main={dim(row.genesisDividendUsdt)} /></Td>
                  {/* 试用压力是估算，不是实际要付的钱：正文色，0 弱色（common §3、VS-17）。 */}
                  {trial && <Td className="d3-daily-part" align="right"><Cell num full title={String(row.trialShadowStressUsdt)} main={row.trialShadowStressUsdt === 0 ? <span className="d3-zero">{amountText(0, digits)}</span> : amountText(row.trialShadowStressUsdt, digits)} /></Td>}
                  <Td align="right"><Cell num full title={String(row.totalDueUsdt)} main={dim(row.totalDueUsdt)} /></Td>
                  <Td align="right"><Cell num full title={String(maturity.cumulative[index].amountUsdt)} main={dim(maturity.cumulative[index].amountUsdt)} /></Td>
                  <Td className="d3-daily-open" align="right"><Button variant="ghost" size="sm" onClick={() => setSelectedDate(row.date)}>查看构成</Button></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Fold>
        <Drawer open={Boolean(selectedDay)} title={`${selectedDate ?? ""} 到期构成`} icon={CalendarClock} tone="role-3" onClose={() => setSelectedDate(null)}>
          {selectedDay && <Facts>
            <Fact k="当日合计" lead tone="role-3" unit="USDT">{amountText(selectedDay.totalDueUsdt, digits)}</Fact>
            {partList(selectedDay).map(([name, value]) => <Fact key={name} k={name} unit="USDT">{amountText(value, digits)}</Fact>)}
            <Fact k="累计" unit="USDT">{amountText(maturity.cumulative[maturity.daily.indexOf(selectedDay)].amountUsdt, digits)}</Fact>
          </Facts>}
          {selectedDay && trial && <Notice tone="warn">含试用业务压力测试，不是实际应付款。</Notice>}
        </Drawer>
      </div>
    </Panel>
  );
}

/**
 * 应付款构成：环在左、九类表在右，表格第一列的色点就是图例，金额和占比只在表里写一遍（DP-61）。
 * 这个页签里紫已经是「到期」，环只画前两类加其他（金、青、灰），一屏一色一义（06 审查 7）。两类以下不画环，写一句话（DP-62）。
 */
function liabilityRing(rows: D3Main["liabilities"]["breakdown"], total: number | null) {
  if (total === null) return { ring: null, slots: new Map<string, ChartSlot>(), note: <BlockState state="empty" title={TREASURY_VALUATION_UNAVAILABLE} /> };
  const ranked = rows.flatMap((row) => row.amountUsdt !== null && row.amountUsdt > 0 ? [{ ...row, amountUsdt: row.amountUsdt }] : []).sort((a, b) => b.amountUsdt - a.amountUsdt);
  const slots = new Map<string, ChartSlot>(ranked.map((row, index) => [row.category, index < 2 ? ((index + 1) as ChartSlot) : "other"]));
  if (ranked.length < 2) {
    const note = ranked.length ? <p className="rd-note">全部是 {categoryText(ranked[0].category)}。</p> : <BlockState state="empty" title="目前没有应付款。" />;
    return { ring: null, slots: new Map<string, ChartSlot>(), note };
  }
  if (total > 0 && ranked[0].amountUsdt / total >= RING_DOMINANT_SHARE) {
    return { ring: null, slots: new Map<string, ChartSlot>(), note: <p className="rd-note">几乎全是{categoryText(ranked[0].category)}，占 {(ranked[0].amountUsdt / total * 100).toFixed(1)}%。</p> };
  }
  const rest = ranked.slice(2);
  const restSum = rest.reduce((sum, row) => sum + row.amountUsdt, 0);
  const parts = [
    ...ranked.slice(0, 2).map((row, index) => ({ key: row.category, label: categoryText(row.category), value: row.amountUsdt, slot: (index + 1) as ChartSlot })),
    ...(restSum > 0 ? [{ key: "rest", label: `其他 ${rest.length} 类`, value: restSum, slot: "other" as ChartSlot }] : []),
  ];
  const ring = <Donut legend={false} label="应付款构成" center={amountText(total)} centerLabel="USDT" segments={parts.map((part) => ({ ...part, text: money(part.value), share: `${(part.value / total * 100).toFixed(1)}%` }))} />;
  return { ring, slots, note: null };
}

export function DueTab({ main, mainState, waterFailure, windowValue, onWindow, maturity, exposure, onExposureRetry, onMaturityRetry, canReadExposure, canExport, exportBlocked, onExport, selected, onSelect }: {
  main: D3Main | null;
  mainState: ReactNode;
  waterFailure?: WaterFailure;
  windowValue: "7d" | "30d";
  onWindow: (value: "7d" | "30d") => void;
  maturity: Loadable<D3MaturityForecast>;
  exposure: Loadable<D3NetExposure>;
  onExposureRetry: () => void;
  onMaturityRetry: () => void;
  canReadExposure: boolean;
  canExport: boolean;
  exportBlocked?: string;
  onExport: () => void;
  selected: string | null;
  onSelect: (category: string | null) => void;
}) {
  const breakdown = main?.liabilities.breakdown ?? [];
  // 为 0 的类折成一行，点开再看；抽屉的上一条下一条仍按九类走。
  const [showZero, setShowZero] = useState(false);
  const zeroRows = breakdown.filter((row) => row.amountUsdt === 0);
  const listed = showZero ? breakdown : breakdown.filter((row) => row.amountUsdt === null || row.amountUsdt > 0);
  const current = breakdown.find((row) => row.category === selected) ?? null;
  const currentIndex = current ? breakdown.indexOf(current) : -1;
  const water = main?.reserve.waterLevel;
  const coverComputable = main && water && isCoverDaysComputable(main.maturity7.cumulativeUsdt, water);
  const shown = maturity.data;
  const coverage = main && !waterFailure?.readingsUnavailable && main.liabilities.totalUsdt !== null && main.liabilities.totalUsdt > 0 ? (main.reserve.reserveTotalUsdt / main.liabilities.totalUsdt) * 100 : null;
  const latest = exposure.data?.series.at(-1);
  const offReason = current && main ? liabilityOffReason(current.category, main.config) : undefined;
  const composition = liabilityRing(breakdown, main ? main.liabilities.totalUsdt : 0);
  // 差额是这个页签的答案（够不够付），放第一个，最大。读不到时写原因，不写 0。
  const net = latest?.netExposureUsdt ?? null;
  const valuationUnavailable = exposure.data?.valuationReliable === false;
  const gapStatus = net === null || valuationUnavailable ? "neutral"
    : net > 0 ? "ok" : net === 0 ? "warn" : "danger";
  const gapTone = exposure.loading ? "neutral" : gapStatus;
  const statDigits = amountDigits([net, shown?.cumulativeUsdt ?? null]);
  const liabilityDigits = amountDigits(breakdown.map((row) => row.amountUsdt));
  const gapItem: ListBandItem | null = canReadExposure ? {
    key: "gap",
    label: "储备和应付款的差额",
    dot: gapTone,
    tone: gapTone,
    value: valuationUnavailable ? TREASURY_VALUATION_UNAVAILABLE : net !== null ? amountText(net, statDigits) : exposure.loading ? "…" : "—",
    unit: !valuationUnavailable && net !== null ? "USDT" : undefined,
    sub: valuationUnavailable ? undefined
      : net !== null ? <StatusTag tone={gapStatus}>{net > 0 ? "有富余" : net === 0 ? "刚好够" : "不够付"}</StatusTag>
        : exposure.loading ? undefined : <>读取失败 · <InlineRetry onRetry={onExposureRetry} /></>,
    explain: { label: "储备和应付款的差额的口径", content: "储备 − 应付款，只算预测设置里计入的项。过去每天的应付款没有记录，所以不画走势。计入的 UVT 应付款没有有效价格时，差额暂时无法估值。" },
  } : null;
  const liabilityTable = (
    <Table label="九类应付款" className="d-num-gap d3-liabilities">
      <thead><tr><Th>类型</Th><Th align="right">金额（USDT）</Th><Th align="right">占比</Th><Th>数据来源</Th></tr></thead>
      <tbody>
        {listed.map((row) => {
          const slot = composition.slots.get(row.category);
          return (
            <Tr key={row.category} selected={row.category === selected} onOpen={() => onSelect(row.category)}>
              <Td><Cell main={<>{slot && <span className="rd-chart-swatch" data-slot={slot} aria-hidden />}{categoryText(row.category)}<Explain label={`${categoryText(row.category)}是什么`} content={LIABILITY_EXPLANATIONS[row.category]} /></>} /></Td>
              <Td align="right"><Cell num full title={row.amountUsdt === null ? undefined : String(row.amountUsdt)} main={row.amountUsdt === null ? amountText(row.amountUsdt, liabilityDigits) : <span className={`${HELD_LIABILITY_CATEGORIES.has(row.category) ? "rd-cat-hold" : "rd-cat-flow"}${row.amountUsdt === 0 ? " rd-cat-zero" : ""}`}>{amountText(row.amountUsdt, liabilityDigits)}</span>} /></Td>
              <Td align="right"><Cell num full title={row.share === null ? undefined : String(row.share)} main={shareText(row.share)} /></Td>
              <Td><Cell main={treasurySourceLabel(row.source)} /></Td>
            </Tr>
          );
        })}
        {zeroRows.length > 0 && !showZero && (
          <Tr>
            <Td colSpan={4}><Button variant="ghost" size="sm" className="rd-record-more" onClick={() => setShowZero(true)}>另有 {zeroRows.length} 类现在是 0，展开看</Button></Td>
          </Tr>
        )}
      </tbody>
    </Table>
  );
  return (
    <>
      {mainState}
      {!main && gapItem && <ListBand label="差额" mode="summary" items={[gapItem]} />}
      {main && water && (
        <>
          <div className="rd-toolbar d3-window">
            <Segments label="到期预测窗口" value={windowValue} onChange={onWindow} items={[{ value: "7d", label: "7 天" }, { value: "30d", label: "30 天" }]} />
            <Explain label="到期预测窗口的说明" content="窗口只影响这一页签的到期数字。资金安全等级固定按未来 7 天算。" />
          </div>
          <ListBand label="到期和覆盖" mode="summary" items={[
            ...(gapItem ? [gapItem] : []),
            {
              key: "window-due",
              label: `未来 ${windowDays(windowValue)}累计到期`,
              dot: "neutral",
              value: shown ? amountText(shown.cumulativeUsdt, statDigits) : "—",
              unit: shown ? "USDT" : undefined,
              explain: { label: `未来 ${windowDays(windowValue)}累计到期的口径`, content: `${dueParts(main.config, shown?.trialStressIncluded)}。提现按冷却到期日排，窗口之外的不算在这里，所以可能比待处理提现少。${shown ? `精确值 ${shown.cumulativeUsdt} USDT。` : ""}` },
            },
            waterFailure ? {
              key: "cover-days",
              label: "能付多久",
              dot: "neutral",
              value: "—",
              sub: <>{waterFailure.reason} · <InlineRetry onRetry={waterFailure.onRetry} retrying={waterFailure.retrying} /></>,
              explain: { label: "能付多久的口径", content: "按未来 7 天每天平均到期额算，储备够付多少天。" },
            } : {
              key: "cover-days",
              label: "能付多久",
              dot: coverComputable ? WATER_TONE[water.tier] : "neutral",
              tone: coverComputable ? WATER_TONE[water.tier] : "neutral",
              value: main.maturity7.cumulativeUsdt === 0
                ? formatReserveCoverDays(0, water.reserveCoverDays)
                : coverComputable
                  ? formatReserveCoverDays(main.maturity7.cumulativeUsdt, water.reserveCoverDays)
                  : COVER_UNCOMPUTABLE_COPY,
              explain: {
                label: "能付多久的口径",
                content: main.maturity7.cumulativeUsdt === 0
                  ? "未来 7 天没有到期，算不出能付多少天。"
                  : coverComputable
                    ? `按未来 7 天每天平均到期额算，储备够付多少天。精确值 ${Number(water.reserveCoverDays).toLocaleString("en-US")} 天。`
                    : "这次没有算出能付多久，刷新后再看",
              },
            },
            {
              key: "coverage",
              label: "兑付覆盖率",
              dot: "neutral",
              value: waterFailure?.readingsUnavailable ? "—"
                : main.liabilities.totalUsdt === null ? TREASURY_VALUATION_UNAVAILABLE : coverage === null ? "无应付款" : `${coverage.toFixed(1)}%`,
              explain: { label: "兑付覆盖率的口径", content: `可用储备 ÷ 应付款总额，看全部应付款够不够付；和「能付多久」分开算。UVT 没有有效价格时显示「暂时无法估值」。${coverage === null ? "" : `精确值 ${coverage}%。`}` },
            },
          ]} />
          <MaturityPanel maturity={shown} loading={maturity.loading} error={maturity.error} onRetry={onMaturityRetry} />
          <Panel
            flush
            title="应付款 · 9 类"
            sub={main.liabilities.totalUsdt === null ? "UVT 应付款缺少有效价格" : `${breakdown.filter((row) => row.amountUsdt !== null && row.amountUsdt > 0).length} 类有金额`}
            explain={`九类里统计了 ${main.liabilities.hardLiabilityCategoryCount} 类。试用业务只做压力测试：开启后算进到期预测和资金安全等级，不算进应付款和差额。UVT 没有有效价格时，含 UVT 的金额和占比显示「暂时无法估值」。`}
            actions={canExport ? <Button size="sm" disabledReason={exportBlocked} onClick={onExport}>导出应付款 CSV</Button> : undefined}
          >
            <div className="rd-panel-inset" data-testid="b2-liability-distribution">
              {composition.ring
                ? <Figure graphic={composition.ring} width={200}>{liabilityTable}</Figure>
                : <div className="rd-stack">{composition.note}{liabilityTable}</div>}
            </div>
          </Panel>
        </>
      )}
      <Drawer
        open={Boolean(current)}
        onClose={() => onSelect(null)}
        title={current ? categoryText(current.category) : ""}
        icon={ReceiptText}
        tone="role-2"
        nav={{ onPrev: () => onSelect(breakdown[currentIndex - 1].category), onNext: () => onSelect(breakdown[currentIndex + 1].category), hasPrev: currentIndex > 0, hasNext: currentIndex >= 0 && currentIndex < breakdown.length - 1 }}
      >
        {current && main && (
          <>
            <p className="rd-note">{LIABILITY_EXPLANATIONS[current.category]}</p>
            {/* 金额是这个抽屉的主数字，其余按名称和值排（DT-01）。 */}
            <Facts>
              <Fact k="金额" lead tone="role-2" unit={current.amountUsdt === null ? undefined : "USDT"}>{amountText(current.amountUsdt)}</Fact>
              <Fact k="占比">{shareText(current.share)}</Fact>
              <Fact k="差额">{offReason ? `不计入，${offReason}` : "计入"}</Fact>
              <Fact k="到期预测">{!DUE_CATEGORIES.includes(current.category) ? <>不计入<Explain label="到期预测算哪些" content="到期预测只算提现、质押奖励和创世节点收益" /></> : offReason ? `不计入，${offReason}` : "计入"}</Fact>
              <Fact k="数据来源">{treasurySourceLabel(current.source)}</Fact>
            </Facts>
            <Fold inset title="技术详情" summary="系统原标签、类型编号、来源和数值">
              <Facts>
                <Fact k="原标签">{current.label}</Fact>
                <Fact k="类型编号"><span data-mono>{current.category}</span></Fact>
                <Fact k="原来源"><span className="d3-raw" data-mono>{current.source}</span></Fact>
                <Fact k="原金额" unit={current.amountUsdt === null ? undefined : "USDT"}>{current.amountUsdt === null ? TREASURY_VALUATION_UNAVAILABLE : String(current.amountUsdt)}</Fact>
                <Fact k="原占比">{current.share === null ? TREASURY_VALUATION_UNAVAILABLE : String(current.share)}</Fact>
              </Facts>
            </Fold>
            {current.category === "nex_v2_future" && <p className="rd-note">{UVT_VALUATION_NOTE}</p>}
          </>
        )}
      </Drawer>
    </>
  );
}

export function FlowTab({ history }: { history: { data: B2LiquidityHistory | null; loading: boolean; error: string | null; reload: () => void } }) {
  const [detailOpen, setDetailOpen] = useState<"flow" | "months" | null>(null);
  const wan = (value: number) => `${amountDisplay(value, 2, "fixed")} 万 USDT`;
  const flows = history.data?.flowWindows ?? [];
  const months = history.data?.monthlyNewDeposits ?? [];
  const pending = !history.data && !history.error;
  // 流入、流出、新增入金是往来的钱：青色，0 淡一档（VS-17）；净流入带正负号，用正文色（VS-11）。
  const fixed = (value: number) => <span className={value === 0 ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow"}>{amountDisplay(value, 2, "fixed")}</span>;
  const signed = (value: number) => `${value > 0 ? "+" : ""}${amountDisplay(value, 2, "fixed")}`;
  // 图下面给同一份数的表，数值不只靠图和悬停（VS-47）。
  const flowsEmpty = Boolean(history.data) && flows.every((row) => row.inflowWan === 0 && row.outflowWan === 0);
  const monthsEmpty = Boolean(history.data) && months.every((row) => row.amountWan === 0);
  const activeFlows = flows.filter((row) => row.inflowWan !== 0 || row.outflowWan !== 0);
  const activeMonths = months.filter((row) => row.amountWan !== 0);
  const detail = history.data && (
    <Panel title="明细" sub="万 USDT">
      <div className="rd-stack">
        <Fold inset title="资金流入和流出明细" summary={`近 ${flows.length} 天`} open={detailOpen === "flow"} onOpenChange={(open) => setDetailOpen(open ? "flow" : null)}>
        <Table label="近 8 天资金流入和流出明细">
          <thead><tr><Th>日期</Th><Th align="right">流入</Th><Th align="right">流出</Th><Th align="right">净流入</Th></tr></thead>
          <tbody>
            {flows.map((row) => (
              <Tr key={row.label}>
                <Td><Cell num main={row.label} /></Td>
                <Td align="right"><Cell num main={fixed(row.inflowWan)} /></Td>
                <Td align="right"><Cell num main={fixed(row.outflowWan)} /></Td>
                <Td align="right"><Cell num main={row.netWan === 0 ? <span className="d3-zero">{amountDisplay(0, 2, "fixed")}</span> : signed(row.netWan)} /></Td>
              </Tr>
            ))}
          </tbody>
        </Table>
        </Fold>
        <Fold inset title="新增入金明细" summary={`近 ${months.length} 个月`} open={detailOpen === "months"} onOpenChange={(open) => setDetailOpen(open ? "months" : null)}>
        <Table label="近 8 个月新增入金明细" className="d3-months">
          <thead><tr><Th>月份</Th><Th align="right">新增入金</Th></tr></thead>
          <tbody>
            {months.map((row) => (
              <Tr key={row.label}>
                <Td><Cell num main={row.label} /></Td>
                <Td align="right"><Cell num main={fixed(row.amountWan)} /></Td>
              </Tr>
            ))}
          </tbody>
        </Table>
        </Fold>
      </div>
    </Panel>
  );
  return (
    <>
    {history.data && <p className="rd-note">历史统计时间：<ListTime value={history.data.generatedAt} />（{businessZone().label}） · 日期按业务日，金额单位万 USDT</p>}
    {history.error && !history.data && <BlockState state="error" title="资金流历史暂不可用" detail={history.error} onRetry={history.reload} />}
    <div className="rd-split" data-even="">
      <Panel title="这几天钱是进多还是出多" sub={flowsEmpty ? `近 ${flows.length} 天` : `近 ${flows.length || 8} 天 · 万 USDT`} explain="按储备账已确认的流入、流出统计。流入包括充值、财务注资和储备返还／冲正；流出包括提现扣储备和拒付退回。非银行提现在放行时扣储备，银行提现在付款成功时结算，不代表全部已实际打款。用余额买设备不算。" data-testid="b2-fund-flow-history">
        {pending ? <BlockState state="loading" title="正在加载资金流…" />
          : !history.data ? <p className="rd-note">资金流图暂不可用</p>
          : flowsEmpty ? <BlockState state="empty" title={`近 ${flows.length} 天没有资金进出`} />
          : activeFlows.length === 1 ? <BlockState state="empty" title={`只有 ${activeFlows[0].label} 有资金进出`} detail={`流入 ${wan(activeFlows[0].inflowWan)}，流出 ${wan(activeFlows[0].outflowWan)}`} />
          : <ColumnChart label={`近 ${flows.length} 天资金流入和流出`} format={wan} axisFormat={(value) => String(Number(value.toFixed(1)))}
              series={[{ label: "流入", slot: 2 }, { label: "流出", slot: 4 }]}
              data={flows.map((row) => ({ key: row.label, tick: row.label, values: [row.inflowWan, row.outflowWan] }))} />}
      </Panel>
      <Panel title="每个月新增入金有多少" sub={monthsEmpty ? `近 ${months.length} 个月` : `近 ${months.length || 8} 个月 · 万 USDT`} explain="只算用户成功充值，财务注入的储备不算。" data-testid="b2-monthly-inflow-history">
        {pending ? <BlockState state="loading" title="正在加载新增入金…" />
          : !history.data ? <p className="rd-note">新增入金图暂不可用</p>
          : monthsEmpty ? <BlockState state="empty" title={`近 ${months.length} 个月没有新增入金`} detail="这里只算用户成功充值，财务注入的储备不算。" />
          : activeMonths.length === 1 ? <BlockState state="empty" title={`只有 ${activeMonths[0].label} 有新增入金`} detail={wan(activeMonths[0].amountWan)} />
          : <ColumnChart label={`近 ${months.length} 个月新增入金`} format={wan} axisFormat={(value) => String(Number(value.toFixed(1)))}
              series={[{ label: "新增入金", slot: 2 }]}
              data={months.map((row) => ({ key: row.label, tick: row.label, values: [row.amountWan] }))} />}
      </Panel>
    </div>
    {detail}
    </>
  );
}

function enabledCount(record: Record<string, boolean>) {
  return `${Object.values(record).filter(Boolean).length}/${Object.keys(record).length}`;
}

export function SettingsTab({ main, draft, mainState, canConfig, dirty, lockedNote, busyReason, saving, note, impact, onChange, onDiscard, onSave }: {
  main: D3Main | null;
  draft: ForecastValues | null;
  mainState: ReactNode;
  canConfig: boolean;
  dirty: boolean;
  /** 结果未知核对完之前只读，设置和理由都不能再改（OP-93）。 */
  lockedNote?: string;
  busyReason?: string;
  /** 正在读保存前的影响。 */
  saving: boolean;
  /** 影响读取失败或被别人改了，写在按钮旁，再点保存重试。 */
  note: { tone: "warn" | "danger"; text: string } | null;
  /** 改后无法估值时不开确认框，影响放在按钮旁，可以直接改草稿。 */
  impact: ReactNode;
  onChange: (next: ForecastValues) => void;
  onDiscard: () => void;
  onSave: () => void;
}) {
  if (!main || !draft) return <>{mainState}</>;
  const { config } = main;
  const pending = config.pendingConfig;
  const windowOptions = [
    { value: "7d", label: "7 天" },
    { value: "30d", label: "30 天" },
    ...(draft.forecastWindow === "90d" ? [{ value: "90d", label: "90 天（旧配置，请选择 7 或 30 天）", disabled: true }] : []),
  ];
  const pendingRows = pending ? forecastDiffRows(config, pending) : [];
  const changedCount = pendingRows.filter((row) => row.before !== row.after).length;
  return (
    <>
      {pending && (
        <Notice tone="progress" title="有一版设置待生效">
          窗口 {windowDays(pending.forecastWindow)}，储备 {Number(pending.reserveCategories.usdt)} 开启，应付款 {enabledCount(pending.liabilityCategories)} 开启，创世节点收益{includedText(pending.genesisIncluded)}，生效时间 {timeText(config.pendingEffectiveAt)}。
        </Notice>
      )}
      {pending && (
        <Fold inset title="待生效版本和现在的差别" summary={`${changedCount} 项不同`} defaultOpen={!canConfig || Boolean(lockedNote)}>
          <DiffList rows={pendingRows} />
        </Fold>
      )}
      {!canConfig && <Notice tone="done">你只能查看；调整预测设置需财务主管。</Notice>}
      {canConfig && lockedNote && <Notice tone="warn">{lockedNote}</Notice>}
      <p className="rd-note">储备 {Number(draft.reserveCategories.usdt)} 开启 · 应付款 {enabledCount(draft.liabilityCategories)} 开启<Explain label="预测设置什么时候生效" content={`${effectiveText()}，不影响历史。`} /></p>
      {canConfig && !lockedNote ? (
        <>
          <Panel title="预测窗口和算法">
            <div className="rd-form-grid d3-form">
              <Field label="默认预测天数" explain="打开这页时先看几天的到期。差额不随这项变，资金安全等级固定按 7 天算。" error={draft.forecastWindow === "90d" ? FORECAST_90D_BLOCK : undefined}>
                <Select aria-label="默认预测天数" value={draft.forecastWindow} options={windowOptions} onChange={(value) => onChange({ ...draft, forecastWindow: value as ForecastValues["forecastWindow"] })} />
              </Field>
              <Field label="质押奖励预测" explain="按日线性：奖励按质押天数每天算一份，到期图比较平。到期确认：奖励全算在到期那天，那天会冒高。">
                <Select aria-label="质押奖励预测" value={draft.stakingInterestMode} options={[{ value: "LINEAR", label: "按日线性" }, { value: "AT_MATURITY", label: "到期确认" }]} onChange={(value) => onChange({ ...draft, stakingInterestMode: value as ForecastValues["stakingInterestMode"] })} />
              </Field>
            </div>
          </Panel>
          <Panel title="计入哪些金额" explain="用户看不到这些设置。它们影响这页的到期、差额和资金安全等级，也影响今日概览的可覆盖天数。">
            <div className="rd-stack d3-checks">
              <CheckGroup legend="计入哪些储备" summary={`${Number(draft.reserveCategories.usdt)} 开启`} explain="不计入 USDT 储备时，资金安全等级和差额按储备 0 算。其他高流动资产暂不参与储备计算。">
                {Object.entries(draft.reserveCategories).map(([key, enabled]) => <Check key={key} label={key === "otherLiquid" ? `${categoryText(key)}（暂不参与计算）` : categoryText(key)} disabled={key === "otherLiquid"} checked={enabled} onChange={(event) => onChange({ ...draft, reserveCategories: { ...draft.reserveCategories, [key]: event.target.checked } })} />)}
              </CheckGroup>
              <CheckGroup legend="计入哪些应付款" summary={`${enabledCount(draft.liabilityCategories)} 开启`} explain="差额只算勾选的类。到期预测只看提现、质押奖励和创世节点收益这三类。页面上的九类金额不变。">
                {Object.entries(draft.liabilityCategories).map(([key, enabled]) => <Check key={key} label={categoryText(key)} checked={enabled} onChange={(event) => onChange({ ...draft, liabilityCategories: { ...draft.liabilityCategories, [key]: event.target.checked } })} />)}
              </CheckGroup>
              <CheckGroup legend="其他计入项">
                <Check label="计入创世节点收益" explain="到期和差额都算创世节点收益。上面「计入哪些应付款」也要勾着这一类。" checked={draft.genesisIncluded} onChange={(event) => onChange({ ...draft, genesisIncluded: event.target.checked })} />
                <Check label="计入远期应付款" explain="差额里算 UVT 锁仓到期应付，不进到期预测。上面「计入哪些应付款」也要勾着这一类。" checked={draft.includeFarLiabilities} onChange={(event) => onChange({ ...draft, includeFarLiabilities: event.target.checked })} />
                <Check label="试用业务压力测试" explain="到期预测和资金安全等级每天多算一笔试用业务压力值，差额不算。" checked={draft.trialStressEnabled} onChange={(event) => onChange({ ...draft, trialStressEnabled: event.target.checked })} />
              </CheckGroup>
            </div>
          </Panel>
          {impact}
          {note && <Notice tone={note.tone}>{note.text}</Notice>}
          <div className="rd-toolbar d3-savebar" data-end="">
            {dirty && <span className="rd-toolbar-note">有未保存的修改</span>}
            <Explain label="保存预测设置的说明" content="有未保存的修改时，切页签和切窗口不会丢。改错了可以把选项改回去再保存，生效前再保存会覆盖待生效版本。" />
            {dirty && <Button variant="ghost" onClick={onDiscard}>放弃修改</Button>}
            <Button variant="primary" loading={saving} loadingText="正在加载配置影响预览…" disabledReason={busyReason} onClick={onSave}>保存预测设置</Button>
          </div>
        </>
      ) : (
        <Panel title="当前预测设置">
          <KeyValues rows={[
            { key: "window", label: "默认预测天数", value: windowDays(config.forecastWindow) },
            { key: "mode", label: "质押奖励预测", value: interestModeText(config.stakingInterestMode) },
            { key: "genesis", label: "创世节点收益", value: includedText(config.genesisIncluded) },
            { key: "far", label: "远期应付款", value: includedText(config.includeFarLiabilities) },
            { key: "trial", label: "试用业务压力测试", value: config.trialStressEnabled ? "开启（影响预测和等级）" : "关闭" },
            { key: "reserve", label: "计入的储备", value: Object.entries(config.reserveCategories).filter(([key, on]) => key === "usdt" && on).map(([key]) => categoryText(key)).join("、") || "无" },
            { key: "liability", label: "计入的应付款", value: Object.entries(config.liabilityCategories).filter(([, on]) => on).map(([key]) => categoryText(key)).join("、") || "无" },
            { key: "rule", label: "生效方式", value: config.effectiveRule === "NEXT_UTC_DAY_00:00" ? effectiveText() : operatorCopyText(config.effectiveRule) },
          ]} />
        </Panel>
      )}
    </>
  );
}

export function forecastDiffRows(before: ForecastValues, after: ForecastValues) {
  return [
    { key: "window", label: "默认预测天数", before: windowDays(before.forecastWindow), after: windowDays(after.forecastWindow) },
    { key: "mode", label: "质押奖励预测", before: interestModeText(before.stakingInterestMode), after: interestModeText(after.stakingInterestMode) },
    { key: "genesis", label: "创世节点收益", before: includedText(before.genesisIncluded), after: includedText(after.genesisIncluded) },
    { key: "far", label: "远期应付款", before: includedText(before.includeFarLiabilities), after: includedText(after.includeFarLiabilities) },
    { key: "trial", label: "试用业务压力测试", before: before.trialStressEnabled ? "开启" : "关闭", after: after.trialStressEnabled ? "开启" : "关闭" },
    ...Object.keys(after.reserveCategories).map((key) => ({ key: `reserve-${key}`, label: categoryText(key), before: key === "otherLiquid" ? "暂不参与计算" : includedText(before.reserveCategories[key]), after: key === "otherLiquid" ? "暂不参与计算" : includedText(after.reserveCategories[key]) })),
    ...Object.keys(after.liabilityCategories).map((key) => ({ key: `liability-${key}`, label: `应付款 · ${categoryText(key)}`, before: includedText(before.liabilityCategories[key]), after: includedText(after.liabilityCategories[key]) })),
  ];
}
