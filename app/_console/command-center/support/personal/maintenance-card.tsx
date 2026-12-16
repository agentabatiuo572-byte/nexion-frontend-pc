"use client";

import "./personal.css";
import { useState } from "react";
import { Loader2, Moon, RotateCw, Users, Wrench } from "lucide-react";
import { fmtNum } from "@/lib/format";
import {
  SupportBlockMessage,
  SupportCount,
  SupportIconTile,
  type SupportTileTone,
} from "../primitives";
import type {
  PersonalMaintenanceCardProps,
  PersonalMaintenanceMetric,
} from "./types";

const METRIC_TILES: readonly {
  metric: PersonalMaintenanceMetric;
  label: string;
  tone: SupportTileTone;
  icon: typeof Wrench;
  key: "executionCount" | "successfulCycleCount" | "successfulCustomerCount" | "stoppedCustomerCount";
}[] = [
  { metric: "EXECUTION", label: "已执行维护", tone: "magenta", icon: Wrench, key: "executionCount" },
  { metric: "SUCCESSFUL_CYCLE", label: "成功周期", tone: "ok", icon: RotateCw, key: "successfulCycleCount" },
  { metric: "SUCCESSFUL_CUSTOMER", label: "成功客户", tone: "violet", icon: Users, key: "successfulCustomerCount" },
  { metric: "STOPPED", label: "暂停主动维护", tone: "neutral", icon: Moon, key: "stoppedCustomerCount" },
];

/**
 * 常开卡片 · 维护进展（PRD §3.8 / 附录 A.1）。
 * 支持「概况（4 指标格）」与「逐日（执行次数 / 成功周期双柱）」切换；
 * 点击指标格或逐日柱通过 onOpenDetail 打开对应明细抽屉（无回调时只显示，不渲染假按钮）。
 */
export function PersonalMaintenanceCard({
  status,
  title = "维护进展",
  mode,
  defaultMode = "summary",
  onModeChange,
  periodText,
  summary,
  daily,
  onOpenDetail,
  detailDrawer,
  onRetry,
  retrying,
  errorTitle = "维护进展加载失败",
  errorDetail = "其余内容照常显示；重试只重新加载维护进展",
  emptyTitle = "暂无维护进展数据",
  emptyDetail,
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: PersonalMaintenanceCardProps) {
  const [innerMode, setInnerMode] = useState<"summary" | "daily">(defaultMode);
  const activeMode = mode ?? innerMode;

  const setMode = (next: "summary" | "daily") => {
    if (mode === undefined) setInnerMode(next);
    onModeChange?.(next);
  };

  const header = (
    <div className="sh-hd">
      <h2 className="sh-hd-title">
        <SupportIconTile icon={Wrench} tone="magenta" />
        <span>{title}</span>
      </h2>
      <div className="sh-hd-end">
        <div className="sh-seg" role="radiogroup" aria-label="维护进展视图">
          <button
            type="button"
            role="radio"
            aria-checked={activeMode === "summary"}
            disabled={status === "loading" || status === "unavailable"}
            onClick={() => setMode("summary")}
          >
            概况
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={activeMode === "daily"}
            disabled={status === "loading" || status === "unavailable"}
            onClick={() => setMode("daily")}
          >
            逐日
          </button>
        </div>
      </div>
    </div>
  );

  if (status === "loading") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title} aria-busy="true">
        {header}
        <div className="sh-skl" style={{ height: 140 }} />
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        <SupportBlockMessage
          kind="error"
          icon={Wrench}
          title={errorTitle}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={140}
        />
      </section>
    );
  }

  if (status === "unavailable") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        <SupportBlockMessage
          kind="unavailable"
          icon={Wrench}
          tone="magenta"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={140}
        />
      </section>
    );
  }

  if (status === "empty") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        <SupportBlockMessage
          kind="empty"
          icon={Wrench}
          tone="magenta"
          title={emptyTitle}
          detail={emptyDetail}
          minHeight={140}
        />
      </section>
    );
  }

  const dailyList = daily ?? [];
  const hasDailyActivity = dailyList.some((p) => p.executionCount > 0 || p.successfulCycleCount > 0);
  const maxDaily = Math.max(
    1,
    ...dailyList.map((p) => Math.max(p.executionCount, p.successfulCycleCount)),
  );
  const barHeight = (v: number) => (v > 0 ? Math.max((v / maxDaily) * 74, 4) : 0);

  return (
    <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
      {header}
      {periodText && <span className="shp-mt-period">{periodText}</span>}

      {activeMode === "summary" ? (
        <div className="shp-mt-grid" aria-label="维护概况">
          {METRIC_TILES.map((item) => {
            const val = summary ? summary[item.key] : null;
            const inner = (
              <>
                <SupportIconTile icon={item.icon} tone={item.tone} size="md" />
                <div className="shp-mt-meta">
                  <span className="shp-mt-k">{item.label}</span>
                  <SupportCount value={val} size="kpi" />
                </div>
              </>
            );
            if (onOpenDetail) {
              return (
                <button
                  key={item.metric}
                  type="button"
                  className="shp-mt-tile"
                  onClick={() => onOpenDetail({ metric: item.metric })}
                >
                  {inner}
                </button>
              );
            }
            return (
              <div key={item.metric} className="shp-mt-tile">
                {inner}
              </div>
            );
          })}
        </div>
      ) : dailyList.length === 0 ? (
        <SupportBlockMessage
          kind="empty"
          icon={Wrench}
          tone="magenta"
          title="趋势数据尚未同步"
          minHeight={120}
        />
      ) : !hasDailyActivity ? (
        <div className="shp-mt-daily">
          <span className="shp-mt-period">这段时间没有执行，也没有成功周期</span>
          <div className="shp-mt-zero-list" aria-label="逐日维护明细入口">
            {dailyList.map((point) => (
              <div key={point.day} className="shp-mt-zero-row">
                <span>{point.label}</span>
                <div className="sh-ops">
                  {onOpenDetail ? (
                    <>
                      <button
                        type="button"
                        className="sh-btn"
                        data-size="sm"
                        data-variant="ghost"
                        onClick={() => onOpenDetail({ metric: "EXECUTION", day: point.day })}
                      >
                        执行 0 次
                      </button>
                      <button
                        type="button"
                        className="sh-btn"
                        data-size="sm"
                        data-variant="ghost"
                        onClick={() => onOpenDetail({ metric: "SUCCESSFUL_CYCLE", day: point.day })}
                      >
                        成功 0 个周期
                      </button>
                    </>
                  ) : (
                    <span className="sh-muted">执行 0 次 · 成功 0 个周期</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="shp-mt-daily">
          <div className="shp-mt-legend">
            <span>
              <i className="sh-sw" data-color="mig" aria-hidden />
              <span>执行次数</span>
            </span>
            <span>
              <i className="sh-sw" data-color="ok" aria-hidden />
              <span>成功周期</span>
            </span>
          </div>
          <div className="shp-mt-bars-scroll">
            <div
              className="shp-mt-bars"
              style={{ gridTemplateColumns: `repeat(${dailyList.length}, minmax(34px, 1fr))` }}
            >
              {dailyList.map((point) => (
                <div key={point.day} className="shp-mt-day">
                  <div className="shp-mt-pair">
                    <button
                      type="button"
                      className="shp-mt-bar-btn"
                      data-series="exec"
                      disabled={!onOpenDetail}
                      aria-label={`${point.day} 执行 ${fmtNum(point.executionCount)} 次${onOpenDetail ? "，查看明细" : ""}`}
                      title={`${point.day} 执行 ${fmtNum(point.executionCount)} 次`}
                      onClick={() => onOpenDetail?.({ metric: "EXECUTION", day: point.day })}
                    >
                      {point.executionCount > 0 ? (
                        <i style={{ height: barHeight(point.executionCount) }} aria-hidden />
                      ) : (
                        <i data-zero-tick="" aria-hidden />
                      )}
                    </button>
                    <button
                      type="button"
                      className="shp-mt-bar-btn"
                      data-series="cycle"
                      disabled={!onOpenDetail}
                      aria-label={`${point.day} 成功 ${fmtNum(point.successfulCycleCount)} 个周期${onOpenDetail ? "，查看明细" : ""}`}
                      title={`${point.day} 成功 ${fmtNum(point.successfulCycleCount)} 个周期`}
                      onClick={() => onOpenDetail?.({ metric: "SUCCESSFUL_CYCLE", day: point.day })}
                    >
                      {point.successfulCycleCount > 0 ? (
                        <i style={{ height: barHeight(point.successfulCycleCount) }} aria-hidden />
                      ) : (
                        <i data-zero-tick="" aria-hidden />
                      )}
                    </button>
                  </div>
                  <span className="shp-mt-day-label">{point.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {status === "ready" && !summary && activeMode === "summary" && (
        <div className="sh-load-row">
          <Loader2 size={13} className="rd-spin" aria-hidden />
          <span>尚未同步</span>
        </div>
      )}

      {detailDrawer}
    </section>
  );
}
