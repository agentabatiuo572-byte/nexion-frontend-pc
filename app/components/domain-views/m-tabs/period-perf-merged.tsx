"use client";

/**
 * 「我的数据」合并后的期间业绩面板（纯展示版）。
 *
 * 将原 PeriodPerfPanel 与原工作台 primarySummary 合成一块（PRD 附录 A.1）：
 * - 共用一个标题（「期间业绩」）、一个月份选择；
 * - 保留原有 4 格统计带（业绩额 / 客户入金 / 客户提现 / 期间首充）与「入金和提现构成」折叠表；
 * - 补入原工作台面板独有的能力：USDT / UVT 切换、充值首充与付费购机首充金额及打开来源明细抽屉入口、
 *   三项钻取（当前本人绑定、统计期活跃、期间首充）、数据更新延迟提示与刷新；
 * - 同屏零重复（期间首充只在主统计带出现一次，直接作为第 3 项钻取入口）；
 * - 时段流水（月度业绩 + 首充金额来源）与当前存量（当前本人绑定、近 N 天活跃）物理分域，口径不变。
 */
import type { ReactNode } from "react";
import { AlertTriangle, ChevronRight, Coins, ListChecks, RefreshCw, Users, Wallet } from "lucide-react";
import {
  BlockState,
  Button,
  Cell,
  Fold,
  ListBand,
  ListTime,
  Panel,
  Segments,
  Select,
  Table,
  Td,
  Th,
  Tr,
  type ListBandItem,
  type SelectOption,
} from "@/app/components/rd";
import { businessZone } from "@/lib/admin/business-time";
import { nexGridBrandText } from "@/lib/admin/brand-copy";
import { amountDisplay } from "@/lib/format";
import { analyticsUpdateDelayed } from "./analytics-freshness";
import { perfCountText, perfNote, perfObservedText, perfText, type PerfValue, type PeriodPerf } from "./perf-view";
import "./period-perf-merged.css";

export type PeriodPerfCurrency = "USDT" | "UVT";
export type PeriodPerfFirstSourceKind = "FIRST_DEPOSITS" | "FIRST_PURCHASES";

export type PeriodPerfPanelStatus =
  | "loading"
  | "denied"
  | { title?: string; error: string; onRetry: () => void };

export interface PeriodPerfMoneyItem {
  /** 已核实金额（原始精度字符串），未核实或不可用时为 null（显示「—」）。 */
  confirmed: string | null;
  /** 已数到金额（悬停说明用）。 */
  observed?: string | null;
  /** 暂不可用时为 true。 */
  unavailable?: boolean;
}

export interface PeriodPerfCountItem {
  /** 已核实人数，未核实或不可用时为 null（显示「—」）。 */
  confirmed: number | null;
  /** 已数到人数（悬停说明用）。 */
  observed?: number | null;
  /** 暂不可用时为 true。 */
  unavailable?: boolean;
}

export interface PeriodPerfFirstSources {
  /** 充值首充金额（按当前所选币种）。 */
  deposits?: PeriodPerfMoneyItem;
  /** 付费购机首充金额（按当前所选币种）。 */
  purchases?: PeriodPerfMoneyItem;
}

export interface PeriodPerfCurrentOverview {
  /** 当前本人绑定客户数（存量，不随月份变化）。 */
  bound: PeriodPerfCountItem;
  /** 当前统计期活跃客户数（存量，不随月份变化）。 */
  active: PeriodPerfCountItem;
  /** 活跃统计窗口天数（如 30 ->「近 30 天活跃」；缺省或 null 时写「当前统计期活跃」）。 */
  activityWindowDays?: number | null;
  /** 客户统计截至时间（原始时间字符串），用于在当前存量区标注独立截至时间。 */
  asOf?: string;
}

export interface MergedPeriodPerfPanelProps {
  /** 月度期间业绩数据或不可用原因（同原 PeriodPerfPanel）。 */
  perf: PeriodPerf | { unavailable: string };
  /** 当前选中的自然月（如 "2026-12"）。 */
  month: string;
  /** 可选自然月目录。 */
  monthOptions: readonly SelectOption[];
  /** 切换自然月回调。 */
  onMonthChange: (month: string) => void;
  /** 禁用月份下拉（如目录尚未加载完）。 */
  monthDisabled?: boolean;
  /** 当前选中的币种（控制首充金额来源和来源明细抽屉币种；业绩额与收支构成固定按 USDT）。 */
  currency: PeriodPerfCurrency;
  /** 切换币种回调。 */
  onCurrencyChange: (currency: PeriodPerfCurrency) => void;
  /** 禁用币种切换。 */
  currencyDisabled?: boolean;
  /** 期间业绩统计截至时间（原始时间字符串）。 */
  asOf?: string;
  /** 是否显示更新延迟提示；不传时按 asOf 是否超过 2 分钟自动判断。 */
  delayed?: boolean;
  /** 延迟提示里的「刷新」按钮回调。 */
  onRefresh?: () => void;
  /** 面板整体加载 / 无权限 / 读取失败状态。 */
  status?: PeriodPerfPanelStatus;
  /** 「业绩明细」按钮加载或失败状态。 */
  detail?: { loading: boolean; error?: string };
  /** 打开「业绩额明细」抽屉。 */
  onDetail?: () => void;
  /** 期间首充金额来源（充值首充 / 付费购机首充，按当前 currency）。 */
  firstSources?: PeriodPerfFirstSources;
  /** 打开充值首充或付费购机首充来源明细抽屉。 */
  onOpenFirstSource?: (source: PeriodPerfFirstSourceKind) => void;
  /** 当前客户存量（当前本人绑定、近 N 天活跃），与月度时段物理分域展示。 */
  current?: PeriodPerfCurrentOverview;
  /** 钻取 1：查看当前本人绑定客户。 */
  onDrillBound?: () => void;
  /** 钻取 2：查看当前统计期活跃客户。 */
  onDrillActive?: () => void;
  /** 钻取 3：查看期间首充客户（直接挂在主带「期间首充」格上，同屏不重复数字）。 */
  onDrillFirstCharge?: () => void;
  /** 可选覆盖「入金和提现构成」折叠区默认展开状态。 */
  defaultBreakdownOpen?: boolean;
  className?: string;
}

const AMOUNT_EXPLAIN =
  "所选月份里你名下客户的入金减提现，可以是负数。客户入金含链上与越南银行卡充值到账及合格购机直接付款；客户提现按提现成功时钱包实际扣款（含手续费）算。每一笔算给发生时绑定的客服和所在的组；更正记在确认月。";

function statValue(value: PerfValue): string {
  return perfText(value);
}

function statUnit(value: PerfValue, unit: string): string | undefined {
  return value.state === "complete" ? unit : undefined;
}

function isNegativeComplete(value: PerfValue): boolean {
  return value.state === "complete" && Number(value.value) < 0;
}

function isZeroComplete(value: PerfValue): boolean {
  return value.state === "complete" && Number(value.value) === 0;
}

function fullPerfTitle(value: PerfValue, unit: string): string | undefined {
  if (value.state === "complete") return `${value.value} ${unit}`;
  return perfNote(value);
}

function breakSummary(perf: PeriodPerf): string {
  const parts = [perf.totals.inflow, perf.totals.withdrawal];
  if (parts.every((value) => value.state === "complete")) return "入金和提现都已核完";
  const gap = parts.find((value) => value.state === "unavailable");
  return gap && gap.state === "unavailable" ? gap.reason : "有数据没核完";
}

function flowText(text: string): ReactNode {
  if (text === "—") return text;
  const zero = /^-?0(?:\.0+)?$/.test(text);
  return (
    <span className="m1-perf-flow-num" data-zero={zero ? "true" : undefined}>
      {text}
    </span>
  );
}

function formatMoneyItem(item: PeriodPerfMoneyItem | undefined, unit: string): {
  text: string;
  zero: boolean;
  title: string;
  hasValue: boolean;
} {
  if (!item || item.confirmed === null || !/^-?\d+(?:\.\d+)?$/.test(item.confirmed)) {
    const title = item?.unavailable
      ? "资料暂不可用"
      : item?.observed != null
        ? `已数到 ${item.observed} ${unit}，完整数还在统计`
        : "资料未同步";
    return { text: "—", zero: true, title, hasValue: false };
  }
  const display = amountDisplay(item.confirmed);
  const zero = /^0(?:\.0+)?$/.test(display);
  const title =
    item.observed != null && item.observed !== item.confirmed
      ? `已核实 ${item.confirmed} ${unit}，已数到 ${item.observed} ${unit}`
      : `已核实 ${item.confirmed} ${unit}`;
  return { text: display, zero, title, hasValue: true };
}

function formatCountItem(item: PeriodPerfCountItem | undefined): {
  text: string;
  zero: boolean;
  title: string;
  hasValue: boolean;
} {
  if (!item || item.confirmed === null) {
    const title = item?.unavailable
      ? "资料暂不可用"
      : item?.observed != null
        ? `已数到 ${item.observed.toLocaleString("en-US")} 位，完整数还在统计`
        : "资料未同步";
    return { text: "—", zero: true, title, hasValue: false };
  }
  const text = item.confirmed.toLocaleString("en-US");
  const title =
    item.observed != null && item.observed !== item.confirmed
      ? `已核实 ${text} 位，已数到 ${item.observed.toLocaleString("en-US")} 位`
      : `已核实 ${text} 位`;
  return { text, zero: item.confirmed === 0, title, hasValue: true };
}

export function MergedPeriodPerfPanel({
  perf,
  month,
  monthOptions,
  onMonthChange,
  monthDisabled = false,
  currency,
  onCurrencyChange,
  currencyDisabled = false,
  asOf,
  delayed,
  onRefresh,
  status,
  detail,
  onDetail,
  firstSources,
  onOpenFirstSource,
  current,
  onDrillBound,
  onDrillActive,
  onDrillFirstCharge,
  defaultBreakdownOpen,
  className,
}: MergedPeriodPerfPanelProps) {
  const ready = "totals" in perf;
  const zoneLabel = businessZone().label;
  const currencyUnit = nexGridBrandText(currency);
  const isDelayed =
    delayed ??
    Boolean(
      (asOf && analyticsUpdateDelayed(asOf)) ||
        (current?.asOf && analyticsUpdateDelayed(current.asOf)),
    );

  const controlsDisabled = status === "loading" || status === "denied";

  const amountVal = ready ? perf.totals.amount : null;
  const amountNeg = amountVal ? isNegativeComplete(amountVal) : false;
  const amountZero = amountVal ? isZeroComplete(amountVal) : false;

  const bandItems: ListBandItem[] = ready
    ? [
        {
          key: "amount",
          label: "业绩额 = 客户入金 − 客户提现",
          dot: amountNeg ? "danger" : amountZero || amountVal?.state !== "complete" ? "all" : "ok",
          tone: amountNeg ? "danger" : "all",
          value: statValue(perf.totals.amount),
          unit: statUnit(perf.totals.amount, "USDT"),
          valueTitle: fullPerfTitle(perf.totals.amount, "USDT"),
          valueAriaLabel: `业绩额 ${fullPerfTitle(perf.totals.amount, "USDT") ?? "暂无"}`,
          sub:
            perfObservedText(perf.totals.amount, " USDT") ??
            (perf.totals.amount.state === "unavailable"
              ? perf.totals.amount.reason
              : onDetail
                ? "点此查看业绩额明细"
                : undefined),
          explain: { label: "业绩额的说明", content: AMOUNT_EXPLAIN },
          onSelect: onDetail,
          openLabel: "查看业绩额明细",
        },
        {
          key: "inflow",
          label: "客户入金",
          dot: "ok",
          value: statValue(perf.totals.inflow),
          unit: statUnit(perf.totals.inflow, "USDT"),
          valueTitle: fullPerfTitle(perf.totals.inflow, "USDT"),
          valueAriaLabel: `客户入金 ${fullPerfTitle(perf.totals.inflow, "USDT") ?? "暂无"}`,
          sub:
            perf.totals.inflow.state === "partial" && perf.totals.inflow.observed !== null
              ? `已核 ${perfText({ state: "complete", value: perf.totals.inflow.observed })} USDT`
              : undefined,
        },
        {
          key: "withdrawal",
          label: "客户提现",
          dot: "danger",
          tone: "neutral",
          value: statValue(perf.totals.withdrawal),
          unit: statUnit(perf.totals.withdrawal, "USDT"),
          valueTitle: fullPerfTitle(perf.totals.withdrawal, "USDT"),
          valueAriaLabel: `客户提现 ${fullPerfTitle(perf.totals.withdrawal, "USDT") ?? "暂无"}`,
          sub:
            perf.totals.withdrawal.state === "partial" && perf.totals.withdrawal.observed !== null
              ? `已核 ${perfText({ state: "complete", value: perf.totals.withdrawal.observed })} USDT`
              : undefined,
        },
        {
          key: "first",
          label: "期间首充",
          dot: "neutral",
          value: perfCountText(perf.first),
          unit: perf.first.state === "complete" ? "人" : undefined,
          sub:
            perf.first.state === "complete"
              ? perf.firstSplit
                ? `充值 ${perf.firstSplit.deposits} · 购机 ${perf.firstSplit.purchases}`
                : onDrillFirstCharge
                  ? "含付费购机 · 查看客户"
                  : "含付费购机"
              : perf.first.state === "partial"
                ? perf.first.missing
                : perf.first.reason,
          explain: {
            label: "期间首充的说明",
            content: (
              <>
                <p>成功充值或合格付费购机，含直付；每位客户只算第一次。</p>
                <dl className="m1-perf-pop-rows">
                  <div>
                    <dt>算</dt>
                    <dd>链上、越南银行卡充值到账；用余额或直接付款买设备，含试用转正</dd>
                  </div>
                  <div>
                    <dt>不算</dt>
                    <dd>赠送的设备、免费或零价设备、还在核对的付款</dd>
                  </div>
                </dl>
              </>
            ),
          },
          onSelect: onDrillFirstCharge,
          openLabel: "查看期间首充客户",
        },
      ]
    : [];

  const depositInfo = formatMoneyItem(firstSources?.deposits, currencyUnit);
  const purchaseInfo = formatMoneyItem(firstSources?.purchases, currencyUnit);
  const boundInfo = formatCountItem(current?.bound);
  const activeInfo = formatCountItem(current?.active);
  const activeLabel = current?.activityWindowDays
    ? `近 ${current.activityWindowDays} 天活跃`
    : "当前统计期活跃";

  const showSources = Boolean(firstSources);
  const showCurrent = Boolean(current);

  return (
    <Panel
      title="期间业绩"
      icon={Wallet}
      tone="role-2"
      className={className ? `m1-perf-panel m1-perf-merged ${className}` : "m1-perf-panel m1-perf-merged"}
      explain="按所选月份里发生的入金和提现算。业绩额与收支构成固定按 USDT 统计，越南盾只在导出文件里作参考；首充金额来源可切换 USDT / UVT 查看并打开来源明细。下方当前客户与活跃数按当前存量统计，不随月份变化。"
      sub={
        status === "loading" ? undefined : (
          <>
            {[month, currency === "UVT" ? "业绩 USDT · 首充来源 UVT" : "USDT"]
              .filter(Boolean)
              .join(" · ")}
            {!status && asOf && (
              <>
                {" · 截至 "}
                <ListTime value={asOf} />（{zoneLabel}）
              </>
            )}
          </>
        )
      }
      actions={
        <div className="m1-perf-merged-actions">
          <span className="m1-perf-month-ctrl">
            <span aria-hidden="true">月份</span>
            <Select
              aria-label="业绩月份"
              value={monthOptions.length > 0 ? month : ""}
              disabled={controlsDisabled || monthDisabled || monthOptions.length === 0}
              onChange={onMonthChange}
              options={monthOptions}
              placeholder="加载后可选"
            />
          </span>
          <Segments
            label="业绩币种"
            value={currency}
            onChange={(value) => {
              if (value === "USDT" || value === "UVT") onCurrencyChange(value);
            }}
            items={[
              { value: "USDT", label: "USDT", disabled: controlsDisabled || currencyDisabled },
              { value: "UVT", label: "UVT", disabled: controlsDisabled || currencyDisabled },
            ]}
          />
          {!status && ready && onDetail && (
            <Button
              icon={<ListChecks size={14} aria-hidden />}
              loading={detail?.loading}
              loadingText="正在加载…"
              onClick={onDetail}
            >
              业绩明细
            </Button>
          )}
        </div>
      }
    >
      {status === "loading" ? (
        <BlockState state="loading" title="正在加载…" />
      ) : status === "denied" ? (
        <BlockState
          state="denied"
          title="无权限访问"
          detail="这个账号没有业绩统计的读取权限，需要时联系超级管理员。"
        />
      ) : status ? (
        <BlockState
          state="error"
          title={status.title ?? "期间业绩加载失败"}
          detail={status.error}
          onRetry={status.onRetry}
        />
      ) : !ready ? (
        <BlockState state="empty" title={perf.unavailable} detail="名下客户和其他统计照常看。" />
      ) : (
        <>
          {isDelayed && (
            <div className="m1-perf-delay" role="status">
              <div className="m1-perf-delay-main">
                <AlertTriangle size={15} strokeWidth={2} aria-hidden="true" />
                <span>统计更新延迟，当前显示的数据已超过 2 分钟</span>
                {asOf && (
                  <span className="m1-perf-delay-sub">
                    · 期间业绩截至 <ListTime value={asOf} />（{zoneLabel}）
                  </span>
                )}
              </div>
              {onRefresh && (
                <Button size="sm" icon={<RefreshCw size={13} aria-hidden />} onClick={onRefresh}>
                  刷新
                </Button>
              )}
            </div>
          )}

          {detail?.error && (
            <BlockState
              state="error"
              compact
              title="业绩额明细加载失败"
              detail={detail.error}
              onRetry={onDetail}
            />
          )}

          {/* 月度期间主带：业绩额 / 客户入金 / 客户提现 / 期间首充（钻取 3） */}
          <ListBand className="m1-inset-band" label="期间业绩" mode="summary" items={bandItems} />

          {/* 期间首充金额来源（月度时段域） + 当前客户（当前存量域） */}
          {(showSources || showCurrent) && (
            <div
              className="m1-perf-subgrid"
              data-single={showSources !== showCurrent ? "true" : undefined}
            >
              {showSources && (
                <section className="m1-perf-chamber" aria-label="期间首充金额来源">
                  <div className="m1-perf-chamber-hd">
                    <span className="m1-perf-chamber-title">
                      <span className="m1-perf-chip" data-tone="flow" aria-hidden="true">
                        <Coins size={13} strokeWidth={2} />
                      </span>
                      <span>期间首充金额来源</span>
                      <span className="m1-perf-pill" data-tone="flow">
                        {currencyUnit}
                      </span>
                    </span>
                    <span className="m1-perf-chamber-meta">
                      {month ? `${month} · 按发生时归属` : "按所选自然月"}
                    </span>
                  </div>
                  {currency === "UVT" && (
                    <p className="m1-perf-chamber-note">
                      上方业绩额与收支构成固定按 USDT 统计；此处首充金额来源已切为 UVT。
                    </p>
                  )}
                  <div className="m1-perf-ledger">
                    {onOpenFirstSource ? (
                      <button
                        type="button"
                        className="m1-perf-cell"
                        data-clickable="true"
                        title={depositInfo.title}
                        aria-label={`充值首充 ${depositInfo.title}；查看来源明细`}
                        onClick={() => onOpenFirstSource("FIRST_DEPOSITS")}
                      >
                        <span className="m1-perf-cell-k">
                          <i className="m1-perf-dot" data-tone="flow" aria-hidden="true" />
                          充值首充
                        </span>
                        <span
                          className="m1-perf-cell-val"
                          data-tone="flow"
                          data-zero={depositInfo.zero ? "true" : undefined}
                        >
                          <span>{depositInfo.text}</span>
                          {depositInfo.hasValue && (
                            <span className="m1-perf-cell-unit">{currencyUnit}</span>
                          )}
                        </span>
                        <span className="m1-perf-cell-go">
                          <span>查看来源明细</span>
                          <ChevronRight size={13} aria-hidden="true" />
                        </span>
                      </button>
                    ) : (
                      <div className="m1-perf-cell" title={depositInfo.title}>
                        <span className="m1-perf-cell-k">
                          <i className="m1-perf-dot" data-tone="flow" aria-hidden="true" />
                          充值首充
                        </span>
                        <span
                          className="m1-perf-cell-val"
                          data-tone="flow"
                          data-zero={depositInfo.zero ? "true" : undefined}
                        >
                          <span>{depositInfo.text}</span>
                          {depositInfo.hasValue && (
                            <span className="m1-perf-cell-unit">{currencyUnit}</span>
                          )}
                        </span>
                      </div>
                    )}

                    {onOpenFirstSource ? (
                      <button
                        type="button"
                        className="m1-perf-cell"
                        data-clickable="true"
                        title={purchaseInfo.title}
                        aria-label={`付费购机首充 ${purchaseInfo.title}；查看来源明细`}
                        onClick={() => onOpenFirstSource("FIRST_PURCHASES")}
                      >
                        <span className="m1-perf-cell-k">
                          <i className="m1-perf-dot" data-tone="purchase" aria-hidden="true" />
                          付费购机首充
                        </span>
                        <span
                          className="m1-perf-cell-val"
                          data-tone="flow"
                          data-zero={purchaseInfo.zero ? "true" : undefined}
                        >
                          <span>{purchaseInfo.text}</span>
                          {purchaseInfo.hasValue && (
                            <span className="m1-perf-cell-unit">{currencyUnit}</span>
                          )}
                        </span>
                        <span className="m1-perf-cell-go">
                          <span>查看来源明细</span>
                          <ChevronRight size={13} aria-hidden="true" />
                        </span>
                      </button>
                    ) : (
                      <div className="m1-perf-cell" title={purchaseInfo.title}>
                        <span className="m1-perf-cell-k">
                          <i className="m1-perf-dot" data-tone="purchase" aria-hidden="true" />
                          付费购机首充
                        </span>
                        <span
                          className="m1-perf-cell-val"
                          data-tone="flow"
                          data-zero={purchaseInfo.zero ? "true" : undefined}
                        >
                          <span>{purchaseInfo.text}</span>
                          {purchaseInfo.hasValue && (
                            <span className="m1-perf-cell-unit">{currencyUnit}</span>
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {showCurrent && (
                <section className="m1-perf-chamber" aria-label="当前客户存量">
                  <div className="m1-perf-chamber-hd">
                    <span className="m1-perf-chamber-title">
                      <span className="m1-perf-chip" data-tone="people" aria-hidden="true">
                        <Users size={13} strokeWidth={2} />
                      </span>
                      <span>当前客户</span>
                      <span className="m1-perf-pill" data-tone="stock">
                        当前存量
                      </span>
                    </span>
                    <span className="m1-perf-chamber-meta">
                      {current?.asOf ? (
                        <>
                          截至 <ListTime value={current.asOf} /> · 不随月份变
                        </>
                      ) : (
                        "不随月份变化"
                      )}
                    </span>
                  </div>
                  <div className="m1-perf-ledger">
                    {onDrillBound ? (
                      <button
                        type="button"
                        className="m1-perf-cell"
                        data-clickable="true"
                        title={boundInfo.title}
                        aria-label={`当前本人绑定 ${boundInfo.title}；查看客户列表`}
                        onClick={onDrillBound}
                      >
                        <span className="m1-perf-cell-k">
                          <i className="m1-perf-dot" data-tone="people" aria-hidden="true" />
                          当前本人绑定
                        </span>
                        <span
                          className="m1-perf-cell-val"
                          data-zero={boundInfo.zero ? "true" : undefined}
                        >
                          <span>{boundInfo.text}</span>
                          {boundInfo.hasValue && <span className="m1-perf-cell-unit">位</span>}
                        </span>
                        <span className="m1-perf-cell-go">
                          <span>查看绑定客户</span>
                          <ChevronRight size={13} aria-hidden="true" />
                        </span>
                      </button>
                    ) : (
                      <div className="m1-perf-cell" title={boundInfo.title}>
                        <span className="m1-perf-cell-k">
                          <i className="m1-perf-dot" data-tone="people" aria-hidden="true" />
                          当前本人绑定
                        </span>
                        <span
                          className="m1-perf-cell-val"
                          data-zero={boundInfo.zero ? "true" : undefined}
                        >
                          <span>{boundInfo.text}</span>
                          {boundInfo.hasValue && <span className="m1-perf-cell-unit">位</span>}
                        </span>
                      </div>
                    )}

                    {onDrillActive ? (
                      <button
                        type="button"
                        className="m1-perf-cell"
                        data-clickable="true"
                        title={activeInfo.title}
                        aria-label={`${activeLabel} ${activeInfo.title}；查看活跃客户`}
                        onClick={onDrillActive}
                      >
                        <span className="m1-perf-cell-k">
                          <i className="m1-perf-dot" data-tone="active" aria-hidden="true" />
                          {activeLabel}
                        </span>
                        <span
                          className="m1-perf-cell-val"
                          data-zero={activeInfo.zero ? "true" : undefined}
                        >
                          <span>{activeInfo.text}</span>
                          {activeInfo.hasValue && <span className="m1-perf-cell-unit">位</span>}
                        </span>
                        <span className="m1-perf-cell-go">
                          <span>查看活跃客户</span>
                          <ChevronRight size={13} aria-hidden="true" />
                        </span>
                      </button>
                    ) : (
                      <div className="m1-perf-cell" title={activeInfo.title}>
                        <span className="m1-perf-cell-k">
                          <i className="m1-perf-dot" data-tone="active" aria-hidden="true" />
                          {activeLabel}
                        </span>
                        <span
                          className="m1-perf-cell-val"
                          data-zero={activeInfo.zero ? "true" : undefined}
                        >
                          <span>{activeInfo.text}</span>
                          {activeInfo.hasValue && <span className="m1-perf-cell-unit">位</span>}
                        </span>
                      </div>
                    )}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* 原有入金和提现构成（默认展开，保持与原 PeriodPerfPanel 一致） */}
          <Fold
            title="入金和提现构成"
            summary={breakSummary(perf)}
            defaultOpen={
              defaultBreakdownOpen ??
              ![perf.totals.inflow, perf.totals.withdrawal].every(
                (value) => value.state === "unavailable",
              )
            }
          >
            <div className="m1-perf-break">
              <Panel plain headingLevel={3} title="入金构成" sub="4 个渠道 · 净额含本期更正">
                <Table label="入金构成" className="m1-perf-table">
                  <thead>
                    <Tr>
                      <Th>渠道</Th>
                      <Th align="right">金额（USDT）</Th>
                    </Tr>
                  </thead>
                  <tbody>
                    {perf.inflow.map((row) => (
                      <Tr key={row.label}>
                        <Td>
                          <span className={row.sub ? "m1-perf-sub-row" : undefined}>
                            {row.label}
                          </span>
                        </Td>
                        <Td align="right">
                          <Cell
                            num
                            main={flowText(perfText(row.value))}
                            sub={row.value.state === "partial" ? row.value.missing : undefined}
                            title={perfNote(row.value)}
                          />
                        </Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </Panel>
              <Panel plain headingLevel={3} title="提现构成" sub="按提现网络 · 业绩按钱包扣款算">
                <Table label="提现构成" className="m1-perf-table">
                  <thead>
                    <Tr>
                      <Th>网络</Th>
                      <Th align="right">钱包扣款（USDT）</Th>
                      <Th align="right">手续费（USDT）</Th>
                      <Th align="right">客户到手（USDT）</Th>
                    </Tr>
                  </thead>
                  <tbody>
                    {perf.withdrawals.map((row) => (
                      <Tr key={row.label}>
                        <Td>{row.label}</Td>
                        {[row.walletDebited, row.fee, row.received].map((value, index) => (
                          <Td key={index} align="right">
                            <Cell num main={flowText(perfText(value))} title={perfNote(value)} />
                          </Td>
                        ))}
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </Panel>
            </div>
          </Fold>
        </>
      )}
    </Panel>
  );
}
