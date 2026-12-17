"use client";

import { useSyncExternalStore } from "react";
import { UserPlus } from "lucide-react";
import { Explain } from "@/app/components/rd";
import { businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";
import { fmtNum } from "@/lib/format";
import { SupportBlockMessage, SupportCount } from "./primitives";
import type { SupportBindingsChartProps, SupportBindingsRange } from "./types";

const RANGE_OPTIONS: readonly { value: SupportBindingsRange; label: string }[] = [
  { value: "7d", label: "近 7 天" },
  { value: "30d", label: "近 30 天" },
];

const SKELETON_HEIGHTS_7D = [62, 58, 30, 70, 70, 48, 24] as const;

/**
 * 期间新增绑定堆叠柱图（PRD §3.6 / §4.5，支持近 7 天 / 近 30 天切换）。
 * 柱只看不点（含已转出客户，进名单会对不上）；彩段按 VS-46 淡渐变，其他（分配、历史迁移）灰段实色。
 */
export function SupportBindingsChart({
  status,
  title = "新增绑定",
  subtitle = "期间 · 客户第一次绑到你那天算一次",
  range,
  onRangeChange,
  days,
  rangeFrom,
  rangeTo,
  timeZoneLabel,
  publishedAt,
  explainNote,
  hideExplain = false,
  compactLegend = false,
  emptyText,
  errorTitle = "新增绑定加载失败",
  errorDetail = "其余内容照常显示；重试只重新加载新增绑定",
  onRetry,
  retrying,
  unavailableTitle = "暂未开放",
  unavailableDetail = "按天统计新增绑定及来源，开放后显示",
  className,
}: SupportBindingsChartProps) {
  const zone = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const resolvedZoneLabel = timeZoneLabel ?? zone.label;
  const rangeLabel = range === "30d" ? "近 30 天" : "近 7 天";

  const header = (
    <div className="sh-zlab">
      <b className="sh-zlab-title">{title}</b>
      <span>{status === "unavailable" ? "期间" : subtitle}</span>
      <div className="sh-zlab-end">
        {status === "unavailable" ? (
          <span className="sh-soon">暂未开放</span>
        ) : (
          <div className="sh-seg" role="radiogroup" aria-label="新增绑定统计区间">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={range === opt.value}
                disabled={status === "loading" || !onRangeChange}
                onClick={() => onRangeChange?.(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  if (status === "loading") {
    const sklCount = range === "30d" ? Math.max(days.length || 30, 14) : SKELETON_HEIGHTS_7D.length;
    const sklDense = sklCount > 10;
    const sklBars = Array.from(
      { length: sklCount },
      (_, idx) => SKELETON_HEIGHTS_7D[idx % SKELETON_HEIGHTS_7D.length],
    );
    return (
      <div className={className ? `sh-zone2 ${className}` : "sh-zone2"} aria-busy="true">
        {header}
        <div
          className="sh-skl-bars"
          data-dense={sklDense ? "" : undefined}
          style={{ gridTemplateColumns: `repeat(${sklCount}, minmax(0, 1fr))` }}
          aria-hidden
        >
          {sklBars.map((h, idx) => (
            <div key={idx} className="sh-skl-bar" style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>
    );
  }

  if (status === "unavailable") {
    return (
      <div className={className ? `sh-zone2 ${className}` : "sh-zone2"}>
        {header}
        <SupportBlockMessage
          kind="unavailable"
          icon={UserPlus}
          tone="violet"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={148}
        />
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className={className ? `sh-zone2 ${className}` : "sh-zone2"}>
        {header}
        <SupportBlockMessage
          kind="error"
          icon={UserPlus}
          title={errorTitle}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={148}
        />
      </div>
    );
  }

  const totalAdvisor = days.reduce((s, d) => s + d.advisorCode, 0);
  const totalInherited = days.reduce((s, d) => s + d.inherited, 0);
  const totalOther = days.reduce((s, d) => s + d.other, 0);
  const totalSum = totalAdvisor + totalInherited + totalOther;
  const firstLabel = rangeFrom ?? days[0]?.dateLabel ?? "";
  const lastLabel = rangeTo ?? days[days.length - 1]?.dateLabel ?? "";
  const dateRangeText = firstLabel && lastLabel ? `${firstLabel} 至 ${lastLabel}` : "";

  if (status === "empty" || days.length === 0 || totalSum === 0) {
    const zeroCopy =
      emptyText ??
      (dateRangeText ? `${rangeLabel}没有新增绑定（${dateRangeText}，${resolvedZoneLabel}）` : `${rangeLabel}没有新增绑定`);
    return (
      <div className={className ? `sh-zone2 ${className}` : "sh-zone2"}>
        {header}
        <div className="sh-z0line" role="status">
          <UserPlus size={15} aria-hidden />
          <span>{zeroCopy}</span>
        </div>
      </div>
    );
  }

  const maxDay = Math.max(1, ...days.map((d) => d.advisorCode + d.inherited + d.other));
  const dense = days.length > 10;
  const colTemplate = `repeat(${days.length}, minmax(0, 1fr))`;
  const hasExplicitToday = days.some((d) => d.isToday);
  const segHeight = (v: number) => (v > 0 ? Math.max((v / maxDay) * 112, 5) : 0);

  const explainParts: string[] = [];
  if (publishedAt) explainParts.push(`依据业绩榜 ${publishedAt} 发布的新增绑定`);
  if (explainNote) explainParts.push(explainNote);
  explainParts.push("柱里含已经转出的客户，进名单会对不上，所以只看不点");
  const explainContent = explainParts.join("；");

  const showDenseTick = (index: number, isLast: boolean) => {
    if (!dense) return true;
    if (index === 0 || isLast) return true;
    return index % 5 === 0 && days.length - 1 - index >= 3;
  };

  const legendItems = [
    { key: "inv", color: "inv", label: "客服邀请码", value: totalAdvisor },
    { key: "inh", color: "inh", label: "邀请继承", value: totalInherited },
    {
      key: "oth",
      color: "oth",
      label: compactLegend ? "其他" : "其他（分配、历史迁移）",
      title: compactLegend ? "其他（分配、历史迁移）" : undefined,
      value: totalOther,
    },
  ];
  const orderedLegend = [
    ...legendItems.filter((item) => item.value > 0),
    ...legendItems.filter((item) => item.value === 0),
  ];

  return (
    <div className={className ? `sh-zone2 ${className}` : "sh-zone2"}>
      {header}
      <div className="sh-z2-grid">
        <div className="sh-z2-summary">
          <span className="sh-z2-k">{rangeLabel}新增</span>
          <SupportCount value={totalSum} unit="位" size="subhero" />
          <div className="sh-z2-legend">
            {orderedLegend.map((item) => {
              const isZero = item.value === 0;
              return (
                <span key={item.key} data-zero={isZero ? "" : undefined} title={item.title}>
                  <i
                    className="sh-sw"
                    data-color={isZero ? undefined : item.color}
                    data-zero={isZero ? "" : undefined}
                    aria-hidden
                  />
                  {item.label}
                  <b>{fmtNum(item.value)}</b>
                </span>
              );
            })}
          </div>
        </div>
        <div className="sh-z2-chart">
          <div
            className="sh-bars"
            data-dense={dense ? "" : undefined}
            style={{ gridTemplateColumns: colTemplate }}
            role="img"
            aria-label={`${rangeLabel}每天新增绑定，共 ${fmtNum(totalSum)} 位`}
          >
            {days.map((day, idx) => {
              const dayTotal = day.advisorCode + day.inherited + day.other;
              const isFocus = hasExplicitToday ? Boolean(day.isToday) : idx === days.length - 1;
              const dayTitle = `${day.fullDate ?? day.dateLabel}：新增 ${fmtNum(dayTotal)} 位（客服邀请码 ${fmtNum(day.advisorCode)} · 邀请继承 ${fmtNum(day.inherited)} · 其他 ${fmtNum(day.other)}）`;
              return (
                <div
                  key={`${day.dateLabel}-${idx}`}
                  className="sh-bcol"
                  data-muted={isFocus ? undefined : ""}
                  title={dayTitle}
                >
                  {!dense && (
                    <span className="sh-bcol-val" data-zero={dayTotal === 0 ? "" : undefined}>
                      {fmtNum(dayTotal)}
                    </span>
                  )}
                  <div className="sh-stk">
                    {day.advisorCode > 0 && (
                      <i className="sh-c-inv" data-grad="" style={{ height: segHeight(day.advisorCode) }} aria-hidden />
                    )}
                    {day.inherited > 0 && (
                      <i className="sh-c-inh" data-grad="" style={{ height: segHeight(day.inherited) }} aria-hidden />
                    )}
                    {day.other > 0 && (
                      <i className="sh-c-oth" data-solid="" style={{ height: segHeight(day.other) }} aria-hidden />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="sh-bxl" data-dense={dense ? "" : undefined} style={{ gridTemplateColumns: colTemplate }}>
            {days.map((day, idx) => {
              const isLast = idx === days.length - 1;
              const isToday = day.isToday ?? isLast;
              const visible = showDenseTick(idx, isLast);
              return (
                <span key={`${day.dateLabel}-${idx}`} className={isToday ? "sh-bxl-today" : undefined}>
                  {visible ? (isToday ? "今天" : day.dateLabel) : ""}
                </span>
              );
            })}
          </div>
        </div>
      </div>
      <span className="sh-bcap">
        <span>
          {dateRangeText ? `${dateRangeText}（${resolvedZoneLabel}，含今天）· ` : ""}柱只看不点
        </span>
        {!hideExplain && <Explain label="新增绑定口径说明" content={explainContent} />}
      </span>
    </div>
  );
}
