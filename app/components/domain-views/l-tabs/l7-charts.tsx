"use client";

/**
 * L7「客户端与下载统计」卡片内分布条与趋势图（折线图 + 注册叠柱图）。
 * 颜色全部走全站 --rd-chart-* / --rd-* token；注册构成条和叠柱按 DP-64 / ST-73 只分 4 类（iOS、Android、H5、其他）。
 * 全是 0、尚未开始或只有 1 个有效点时不画图，用一句结论代替（DP-62 / ST-64）。
 */
import { useId, useMemo, useRef, useState, type CSSProperties } from "react";
import type { L7WebsiteCoverageState } from "@/lib/admin/l7-contract";
import { fmtNum } from "@/lib/format";
import {
  formatAxisTick,
  formatRowPeriod,
  isCurrentPeriod,
  niceAxisMax,
  shortMd,
  type L7Granularity,
  type L7Row,
} from "./l7-types";

export interface L7SeriesDef {
  key: string;
  label: string;
  /** --rd-chart-* CSS 变量值，例如 var(--rd-chart-3)。 */
  color: string;
  unit?: string;
}

export interface L7DistSegment {
  key: string;
  label: string;
  value: number;
  color: string;
}

function slotFromColor(color: string): "3" | "other" | undefined {
  if (color.includes("--rd-chart-3")) return "3";
  if (color.includes("--rd-chart-other)") || color.includes("--rd-soft-other)")) return "other";
  return undefined;
}

/** 构成分布条：非零段最小宽 4px；总和为 0 时不画；仅一类为正时不画单色条，改写一句结论（DP-62 / ST-64）。 */
export function L7DistBar({
  segments,
  label,
  singleCategoryText,
}: {
  segments: readonly L7DistSegment[];
  label: string;
  singleCategoryText?: (segment: L7DistSegment) => string;
}) {
  const active = segments.filter((seg) => seg.value > 0);
  if (active.length === 0) return null;
  if (active.length === 1) {
    const only = active[0];
    const leadSpace = /^[A-Za-z0-9]/.test(label) ? " " : "";
    const valSpace = /^[A-Za-z0-9]/.test(only.label) ? " " : "";
    const text = singleCategoryText ? singleCategoryText(only) : `本期${leadSpace}${label}全部是${valSpace}${only.label}`;
    return <p className="l7-dist-single">{text}</p>;
  }
  return (
    <div
      className="l7-dist"
      role="img"
      aria-label={`${label}分布：${active.map((seg) => `${seg.label} ${fmtNum(seg.value)}`).join("，")}`}
    >
      {active.map((seg) => (
        <i
          key={seg.key}
          data-slot={slotFromColor(seg.color)}
          style={{ flex: `${seg.value} 1 0`, "--slot": seg.color } as CSSProperties}
          title={`${seg.label} ${fmtNum(seg.value)}`}
        />
      ))}
    </div>
  );
}

function buildXAxisIndices(count: number): number[] {
  if (count <= 0) return [];
  if (count <= 5) return Array.from({ length: count }, (_, i) => i);
  const picks = [0];
  const step = (count - 1) / 4;
  for (let k = 1; k <= 3; k++) {
    picks.push(Math.floor(k * step));
  }
  picks.push(count - 1);
  return [...new Set(picks)];
}

/** 根据日期范围是否跨年决定短标签是否带年份。 */
function spansMultipleYears(rows: readonly Pick<L7Row, "from" | "to">[]): boolean {
  if (rows.length === 0) return false;
  return rows[0].from.slice(0, 4) !== rows[rows.length - 1].to.slice(0, 4);
}

/** 通用图舱 X 轴。 */
function ChartXAxis({
  rows,
  granularity,
  today,
}: {
  rows: readonly Pick<L7Row, "from" | "to">[];
  granularity: L7Granularity;
  today: string;
}) {
  const showYear = spansMultipleYears(rows);
  const indices = buildXAxisIndices(rows.length);
  const count = rows.length;
  // 首末刻度贴图舱两边，不按点居中，免得和相邻刻度相撞或伸出图舱。
  // 横轴窄时按 data-tier 隐藏刻度（样式里按横轴宽度和刻度长短：短日期、年月、带年份的日期）：c 四分位、b 正中、s 首个；末个总显示
  const midPos = indices.length === 5 ? 2 : indices.length === 3 ? 1 : -1;
  const axisClass = granularity === "month" ? "l7-xl l7-xl-ym" : showYear ? "l7-xl l7-xl-ymd" : "l7-xl";
  // 末个带「今天 / 本周 / 本月」时更长，首个要更早让位；样式按 data-cur 分开算
  const endIsCurrent = indices.length > 0 && isCurrentPeriod(rows[indices[indices.length - 1]], today);
  return (
    <div className={axisClass} data-cur={endIsCurrent || undefined} aria-hidden>
      {indices.map((idx, pos) => {
        const row = rows[idx];
        const left = ((idx + 0.5) / count) * 100;
        const isLast = pos === indices.length - 1;
        const isPartialLast = isLast && isCurrentPeriod(row, today);
        const tickText = formatAxisTick(row, granularity, showYear);
        const suffix = isPartialLast ? (granularity === "day" ? " 今天" : granularity === "week" ? " 本周" : " 本月") : "";
        return (
          <span
            key={row.from}
            className={isLast ? "l7-xl-end" : pos === 0 ? "l7-xl-start" : undefined}
            data-tier={isLast ? "e" : pos === 0 ? "s" : pos === midPos ? "b" : "c"}
            style={
              isLast
                ? { left: "auto", right: 0, transform: "none" }
                : pos === 0
                  ? { left: 0, transform: "none" }
                  : { left: `${left}%` }
            }
          >
            {tickText}
            {suffix}
          </span>
        );
      })}
    </div>
  );
}

/** 纵轴最长的数（maxY）排在图舱右内边距里：12px 等宽数字约 7.8px、逗号约 3.3px，左右各留 8px，至少 32px。 */
function yAxisRoom(maxY: number): number {
  let width = 0;
  for (const ch of fmtNum(maxY)) width += ch === "," ? 3.3 : 7.8;
  return Math.max(32, Math.ceil(width) + 16);
}

/** 悬停读数浮层定位：自动贴边防溢出。 */
function clampTooltipLeft(ratio: number, plotWidth: number, tipWidth: number): number {
  const raw = ratio * plotWidth - tipWidth / 2;
  return Math.max(-8, Math.min(Math.max(-8, plotWidth - tipWidth + 8), raw));
}

export function L7LineChart({
  rows,
  series,
  values,
  nullReasons,
  granularity,
  today,
  sinceDate,
  partialClock,
  groupName,
  ariaLabel,
  syncGap,
}: {
  rows: readonly L7Row[];
  series: readonly L7SeriesDef[];
  /** 与 rows 等长；每项为各 series 的值数组，开始统计前或尚未同步为 null。 */
  values: readonly (readonly number[] | null)[];
  /** 与 rows 等长；values[i] 为 null 时的覆盖分类，用于区分开始统计前与尚未同步。 */
  nullReasons?: readonly (L7WebsiteCoverageState | undefined)[];
  granularity: L7Granularity;
  today: string;
  sinceDate: string | null;
  /** 当天/当前时段的「截至」时刻（页头 asOf 或官网 coveredUntil）。 */
  partialClock: string | null;
  groupName: string;
  ariaLabel: string;
  /** 官网数据没同步到所选范围的截止（含部分覆盖的桶）。 */
  syncGap?: boolean;
}) {
  const patternId = useId();
  const plotRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [tipLeft, setTipLeft] = useState<number>(0);

  const count = rows.length;
  const showYear = spansMultipleYears(rows);

  const stats = useMemo(() => {
    const validIndices: number[] = [];
    let maxVal = 0;
    for (let i = 0; i < values.length; i++) {
      const point = values[i];
      if (!point) continue;
      validIndices.push(i);
      for (const v of point) {
        if (v > maxVal) maxVal = v;
      }
    }
    return { validIndices, maxVal };
  }, [values]);

  // DP-62 / ST-64：无有效点、全 0、或仅有 1 个有效点时不画图，收成一行安静的说明
  if (stats.validIndices.length === 0) {
    const hasNotYetSynced = nullReasons?.some((r) => r === "not-yet-synced");
    return (
      <div className="l7-gc-ch l7-gc-ch-collapsed">
        <p className="l7-ch-empty">
          {hasNotYetSynced
            ? "所选时段官网数据尚未同步，暂无趋势数据。"
            : sinceDate
              ? `从 ${sinceDate} 开始统计，所选日期范围内暂无统计数据。`
              : `${groupName}尚未开始统计，暂无趋势数据。`}
        </p>
      </div>
    );
  }
  if (stats.maxVal === 0) {
    const leadSpace = /^[A-Za-z0-9]/.test(groupName) ? " " : "";
    // 0 只说已统计到的时段；选段里还有开始统计前或官网尚未同步的时段时，分开写明
    // 部分覆盖的桶也算：所选范围起点早于起算日，或官网没同步到所选范围的截止
    const unsynced = (nullReasons?.some((r) => r === "not-yet-synced") ?? false) || !!syncGap;
    const preStart = values.some((v, i) => v === null && nullReasons?.[i] !== "not-yet-synced")
      || (!!sinceDate && rows.length > 0 && rows[0].from < sinceDate);
    const scope = unsynced ? (preStart ? "所选范围内已统计的时段" : "所选范围内已同步的时段") : preStart ? "所选范围内已统计的时段" : "所选时段内";
    const rest = unsynced
      ? preStart ? "，其余时段还没开始统计或尚未同步" : "，其余时段尚未同步"
      : preStart ? (sinceDate ? `，${sinceDate} 之前还没开始统计` : "，其余时段还没开始统计") : "";
    return (
      <div className="l7-gc-ch l7-gc-ch-collapsed">
        <p className="l7-ch-empty">{`${scope}没有${leadSpace}${groupName}记录（全部为 0）${rest}。`}</p>
      </div>
    );
  }
  if (stats.validIndices.length === 1) {
    const onlyIdx = stats.validIndices[0];
    const onlyLabel = formatRowPeriod(rows[onlyIdx], granularity, showYear);
    return (
      <div className="l7-gc-ch l7-gc-ch-collapsed">
        <p className="l7-ch-empty">所选范围内仅有 1 个有效时段（{onlyLabel}），不足以绘制趋势图。</p>
      </div>
    );
  }

  const maxY = niceAxisMax(stats.maxVal);
  const midY = Math.round(maxY / 2);
  let leadingBeforeStart = 0;
  for (let i = 0; i < count; i++) {
    if (values[i] !== null) break;
    if (nullReasons && nullReasons[i] && nullReasons[i] !== "before-start") break;
    leadingBeforeStart = i + 1;
  }
  const naWidthPct = leadingBeforeStart > 0 ? (leadingBeforeStart / count) * 100 : 0;

  // 为每条线构造连续段（中间若出现 null 自动断线）
  const polylines = series.map((s, sIdx) => {
    const segments: string[] = [];
    let current: string[] = [];
    for (let i = 0; i < count; i++) {
      const point = values[i];
      if (!point) {
        if (current.length > 0) {
          segments.push(current.join(" "));
          current = [];
        }
        continue;
      }
      const x = ((i + 0.5) / count) * 1000;
      const y = (1 - point[sIdx] / maxY) * 100;
      current.push(`${x.toFixed(1)},${y.toFixed(2)}`);
    }
    if (current.length > 0) segments.push(current.join(" "));
    return { key: s.key, color: s.color, segments };
  });

  const lastIdx = count - 1;
  const lastIsPartial = isCurrentPeriod(rows[lastIdx], today);
  const lastValues = values[lastIdx];

  const handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const el = plotRef.current;
    if (!el || count === 0) return;
    const rect = el.getBoundingClientRect();
    const rawIdx = Math.floor(((event.clientX - rect.left) / rect.width) * count);
    const idx = Math.max(0, Math.min(count - 1, rawIdx));
    setHoverIdx(idx);
    const ratio = (idx + 0.5) / count;
    const tipWidth = tipRef.current?.offsetWidth ?? 168;
    setTipLeft(clampTooltipLeft(ratio, rect.width, tipWidth));
  };

  const hoveredRow = hoverIdx !== null ? rows[hoverIdx] : null;
  const hoveredVal = hoverIdx !== null ? values[hoverIdx] : null;
  const hoveredNullReason = hoverIdx !== null ? nullReasons?.[hoverIdx] : undefined;
  const hoveredPartial = hoveredRow !== null && hoveredVal !== null && isCurrentPeriod(hoveredRow, today) && partialClock;

  return (
    <div className="l7-gc-ch" style={{ paddingRight: yAxisRoom(maxY) }}>
      <div className="l7-ch" role="img" aria-label={ariaLabel}>
        <div
          ref={plotRef}
          className="l7-plot"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {naWidthPct > 0 && (
            <>
              <svg className="l7-zone" style={{ width: `${naWidthPct}%` }} aria-hidden>
                <defs>
                  <pattern id={patternId} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width="1" height="7" className="l7-hatch-l" />
                  </pattern>
                </defs>
                <rect width="100%" height="100%" fill={`url(#${patternId})`} />
              </svg>
              <span className="l7-zone-l">未统计</span>
              {sinceDate && (
                <span className={naWidthPct > 50 ? "l7-since l7-since-r" : "l7-since"} style={{ left: `${naWidthPct}%` }}>
                  <b>{shortMd(sinceDate, false)} 起</b>
                </span>
              )}
            </>
          )}

          <svg className="l7-svg" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden>
            <line x1="0" x2="1000" y1="0" y2="0" className="l7-gl" />
            <line x1="0" x2="1000" y1="50" y2="50" className="l7-gl" />
            <line x1="0" x2="1000" y1="100" y2="100" className="l7-bl" />
            {polylines.map((line) =>
              line.segments.map((pts, segIdx) => (
                <polyline
                  key={`${line.key}-${segIdx}`}
                  points={pts}
                  fill="none"
                  stroke={line.color}
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              )),
            )}
          </svg>

          {lastIsPartial && lastValues && (
            series.map((s, sIdx) => (
              <i
                key={s.key}
                className="l7-dot"
                style={{
                  left: `${((lastIdx + 0.5) / count) * 100}%`,
                  bottom: `${(lastValues[sIdx] / maxY) * 100}%`,
                  boxShadow: `inset 0 0 0 2px ${s.color}`,
                }}
                aria-hidden
              />
            ))
          )}

          <span className="l7-yl" style={{ bottom: "100%" }}>{fmtNum(maxY)}</span>
          <span className="l7-yl" style={{ bottom: "50%" }}>{fmtNum(midY)}</span>

          {hoverIdx !== null && (
            <div
              className="l7-hl"
              style={{ left: `${((hoverIdx + 0.5) / count) * 100}%`, width: `${100 / count}%` }}
              aria-hidden
            />
          )}

          <div
            ref={tipRef}
            className="l7-tt"
            style={{ display: hoverIdx !== null ? "block" : "none", left: `${tipLeft}px` }}
            role="presentation"
          >
            {hoveredRow && (
              <>
                <div className="l7-tt-h">
                  {formatRowPeriod(hoveredRow, granularity, showYear)}
                  {hoveredPartial ? ` · 截至 ${partialClock}` : ""}
                </div>
                {!hoveredVal ? (
                  <div className="l7-tt-na">
                    {hoveredNullReason === "not-yet-synced"
                      ? "尚未同步"
                      : hoveredNullReason === "unavailable"
                        ? "读取失败"
                        : "开始统计前，没有数"}
                  </div>
                ) : (
                  series.map((s, sIdx) => (
                    <div key={s.key} className="l7-tt-r">
                      <i className="l7-sw" style={{ background: s.color }} />
                      <span>{s.label}</span>
                      <b>{fmtNum(hoveredVal[sIdx])}</b>
                    </div>
                  ))
                )}
              </>
            )}
          </div>
        </div>
        <ChartXAxis rows={rows} granularity={granularity} today={today} />
      </div>
    </div>
  );
}

/**
 * 注册趋势叠柱图：按 DP-64 / ST-73 只分 4 槽位（iOS、Android、H5、其他 = App 系统未知 + 来源未知）。
 */
export function L7StackedBarChart({
  rows,
  series,
  granularity,
  today,
  partialClock,
  ariaLabel,
}: {
  rows: readonly L7Row[];
  /** 固定 4 项：[iOS, Android, H5, 其他] */
  series: readonly [L7SeriesDef, L7SeriesDef, L7SeriesDef, L7SeriesDef];
  granularity: L7Granularity;
  today: string;
  partialClock: string | null;
  ariaLabel: string;
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [tipLeft, setTipLeft] = useState<number>(0);

  const count = rows.length;
  const showYear = spansMultipleYears(rows);

  const maxTotal = useMemo(() => {
    let max = 0;
    for (const row of rows) {
      if (row.registrations.total > max) max = row.registrations.total;
    }
    return max;
  }, [rows]);

  // DP-62 / ST-64：全 0 或只有 1 个时段时不画图，收成一行安静的说明
  if (count === 0 || maxTotal === 0) {
    return (
      <div className="l7-gc-ch l7-gc-ch-collapsed">
        <p className="l7-ch-empty">所选时段内没有注册记录（全部为 0）。</p>
      </div>
    );
  }
  if (count === 1) {
    const onlyLabel = formatRowPeriod(rows[0], granularity, showYear);
    return (
      <div className="l7-gc-ch l7-gc-ch-collapsed">
        <p className="l7-ch-empty">所选范围内仅有 1 个时段（{onlyLabel}），不足以绘制趋势图。</p>
      </div>
    );
  }

  const maxY = niceAxisMax(maxTotal);
  const midY = Math.round(maxY / 2);

  const handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const el = plotRef.current;
    if (!el || count === 0) return;
    const rect = el.getBoundingClientRect();
    const rawIdx = Math.floor(((event.clientX - rect.left) / rect.width) * count);
    const idx = Math.max(0, Math.min(count - 1, rawIdx));
    setHoverIdx(idx);
    const ratio = (idx + 0.5) / count;
    const tipWidth = tipRef.current?.offsetWidth ?? 168;
    setTipLeft(clampTooltipLeft(ratio, rect.width, tipWidth));
  };

  const hoveredRow = hoverIdx !== null ? rows[hoverIdx] : null;
  const hoveredPartial = hoveredRow !== null && isCurrentPeriod(hoveredRow, today) && partialClock;
  // 动态柱宽：最多 14px，最少 3px，留出合理柱间缝隙
  const barWidthStyle = `min(14px, max(3px, calc(100% / ${count} - ${count > 60 ? 2 : 6}px)))`;

  return (
    <div className="l7-gc-ch" style={{ paddingRight: yAxisRoom(maxY) }}>
      <div className="l7-ch" role="img" aria-label={ariaLabel}>
        <div
          ref={plotRef}
          className="l7-plot"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <svg className="l7-svg" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden>
            <line x1="0" x2="1000" y1="0" y2="0" className="l7-gl" />
            <line x1="0" x2="1000" y1="50" y2="50" className="l7-gl" />
            <line x1="0" x2="1000" y1="100" y2="100" className="l7-bl" />
          </svg>

          <div className="l7-bars" aria-hidden>
            {rows.map((row, idx) => {
              const r = row.registrations;
              const other = r.appUnknown + r.unknown;
              const parts = [r.ios, r.android, r.h5, other];
              const isPartial = isCurrentPeriod(row, today);
              const hasValue = parts.some((val) => val > 0);
              return (
                <span
                  key={row.from}
                  className={isPartial ? "l7-bar l7-bar-today" : "l7-bar"}
                  data-active={hoverIdx === idx ? "" : undefined}
                  data-has-value={hasValue ? "" : undefined}
                  style={{ left: `${((idx + 0.5) / count) * 100}%`, width: barWidthStyle }}
                >
                  {parts.map((val, pIdx) =>
                    val > 0 ? (
                      <i
                        key={series[pIdx].key}
                        data-slot={slotFromColor(series[pIdx].color)}
                        style={{ height: `${(val / maxY) * 100}%`, "--slot": series[pIdx].color } as CSSProperties}
                      />
                    ) : null,
                  )}
                </span>
              );
            })}
          </div>

          <span className="l7-yl" style={{ bottom: "100%" }}>{fmtNum(maxY)}</span>
          <span className="l7-yl" style={{ bottom: "50%" }}>{fmtNum(midY)}</span>

          {hoverIdx !== null && (
            <div
              className="l7-hl"
              style={{ left: `${((hoverIdx + 0.5) / count) * 100}%`, width: `${100 / count}%` }}
              aria-hidden
            />
          )}

          <div
            ref={tipRef}
            className="l7-tt"
            style={{ display: hoverIdx !== null ? "block" : "none", left: `${tipLeft}px` }}
            role="presentation"
          >
            {hoveredRow && (
              <>
                <div className="l7-tt-h">
                  {formatRowPeriod(hoveredRow, granularity, showYear)}
                  {hoveredPartial ? ` · 截至 ${partialClock}` : ""}
                </div>
                {[
                  hoveredRow.registrations.ios,
                  hoveredRow.registrations.android,
                  hoveredRow.registrations.h5,
                  hoveredRow.registrations.appUnknown + hoveredRow.registrations.unknown,
                ].map((val, pIdx) => (
                  <div key={series[pIdx].key} className="l7-tt-r">
                    <i className="l7-sw" style={{ background: slotFromColor(series[pIdx].color) === "other" ? "var(--rd-soft-other)" : series[pIdx].color }} />
                    <span>{series[pIdx].label}</span>
                    <b>{fmtNum(val)}</b>
                  </div>
                ))}
                <div className="l7-tt-r l7-tt-tot">
                  <span>合计</span>
                  <b>{fmtNum(hoveredRow.registrations.total)}</b>
                </div>
              </>
            )}
          </div>
        </div>
        <ChartXAxis rows={rows} granularity={granularity} today={today} />
      </div>
    </div>
  );
}
