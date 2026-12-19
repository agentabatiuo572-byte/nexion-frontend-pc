"use client";

import { Activity, ChevronRight, CircleDollarSign, Server, ShieldAlert, Users } from "lucide-react";
import { Button, Explain } from "@/app/components/rd";
import { formatCountText } from "./format";
import type { M1HeadlineState, M1MeasuredCount } from "./types";

export function M1HeadlineExplain({ panelTitle, updateNote }: { panelTitle: string; updateNote?: string }) {
  return (
    <Explain
      label={`${panelTitle}的说明`}
      side="bottom"
      align="start"
      content={
        <div>
          <h3 className="m1d-help-title">这几个数怎么算</h3>
          <dl className="rd-pop-rows">
            <dt>当前客户</dt>
            <dd>现在有专属客服的客户。</dd>
            <dt>30 天活跃</dt>
            <dd>当前客户里，近 30 天有活动的。</dd>
            <dt>已首充</dt>
            <dd>当前客户里，注册以来充过值或购过机的。</dd>
            <dt>客户设备</dt>
            <dd>当前客户名下的实体设备、手机和云份额。</dd>
            <dt>本月新增</dt>
            <dd>这个月第一次归到这位客服名下的客户。从别的客服转来的也算，转走又转回的不重复算。</dd>
          </dl>
          <p className="m1d-help-foot">
            30 天活跃和已首充旁边的短条，表示占当前客户的多少。点数字打开名单。
          </p>
          {updateNote && <p className="m1d-help-foot">{updateNote}</p>}
        </div>
      }
    />
  );
}

interface TileConfig {
  kind: "bound" | "active" | "first" | "devices";
  tone: "violet" | "ok" | "gold" | "teal";
  label: string;
  unit: string;
  tip: string;
  metric: M1MeasuredCount;
  showBar: boolean;
  onOpen?: () => void;
}

function renderTileIcon(kind: TileConfig["kind"]) {
  if (kind === "bound") return <Users size={14} strokeWidth={2} aria-hidden />;
  if (kind === "active") return <Activity size={14} strokeWidth={2} aria-hidden />;
  if (kind === "first") return <CircleDollarSign size={14} strokeWidth={2} aria-hidden />;
  return <Server size={14} strokeWidth={2} aria-hidden />;
}

export function M1HeadlineStrip({ headline }: { headline: M1HeadlineState }) {
  if (headline.error) {
    return (
      <div className="m1d-strip-error" role="alert" aria-label="所选范围汇总" data-module-health-state="error">
        <ShieldAlert className="m1d-strip-error-icon" size={16} strokeWidth={1.9} aria-hidden />
        <div className="m1d-strip-error-body">
          <span className="m1d-strip-error-title">范围汇总暂不可用</span>
          <span className="m1d-strip-error-detail">{headline.error}</span>
        </div>
        {headline.onRetry && (
          <Button size="sm" loading={headline.retrying} loadingText="重试中…" onClick={headline.onRetry}>
            重试
          </Button>
        )}
      </div>
    );
  }

  const boundExact =
    headline.boundCustomers.status === "EXACT" &&
    typeof headline.boundCustomers.value === "number" &&
    headline.boundCustomers.value > 0
      ? headline.boundCustomers.value
      : null;

  const tiles: readonly TileConfig[] = [
    {
      kind: "bound",
      tone: "violet",
      label: "当前客户",
      unit: "位",
      tip: "现在有专属客服的客户",
      metric: headline.boundCustomers,
      showBar: false,
      onOpen: headline.onOpenBoundCustomers,
    },
    {
      kind: "active",
      tone: "ok",
      label: "30 天活跃",
      unit: "位",
      tip: "当前客户里，近 30 天有活动的",
      metric: headline.activeCustomers,
      showBar: true,
      onOpen: headline.onOpenActiveCustomers,
    },
    {
      kind: "first",
      tone: "gold",
      label: "已首充",
      unit: "位",
      tip: "当前客户里，注册以来充过值或购过机的",
      metric: headline.firstConfirmedCustomers,
      showBar: true,
      onOpen: headline.onOpenFirstConfirmedCustomers,
    },
    {
      kind: "devices",
      tone: "teal",
      label: "客户设备",
      unit: "台",
      tip: "当前客户名下的实体设备、手机和云份额",
      metric: headline.deviceCount,
      showBar: false,
      onOpen: headline.onOpenDevices,
    },
  ];

  return (
    <div className="m1d-kpis" role="region" aria-label="所选范围汇总">
      {tiles.map((tile) => {
        if (headline.loading) {
          return (
            <button
              key={tile.kind}
              type="button"
              className="m1d-kpi"
              data-kind={tile.kind}
              title={tile.tip}
              aria-label={`${tile.label} 正在加载`}
              disabled
            >
              <span className="m1d-kpi-tile" data-tone={tile.tone}>
                {renderTileIcon(tile.kind)}
              </span>
              <span className="m1d-kpi-label">{tile.label}</span>
              <span className="m1d-kpi-mid" />
              <span className="m1d-kpi-sk" aria-hidden />
              <span className="m1d-kpi-go" aria-hidden>
                <ChevronRight size={14} strokeWidth={1.9} />
              </span>
            </button>
          );
        }

        const formatted = formatCountText(tile.metric);
        const rawNum =
          tile.metric.status === "EXACT" && typeof tile.metric.value === "number"
            ? tile.metric.value
            : null;
        const pct =
          tile.showBar && boundExact !== null && rawNum !== null && rawNum >= 0 && rawNum <= boundExact
            ? Math.max(0, Math.min(100, (rawNum / boundExact) * 100))
            : null;
        const clickable = Boolean(tile.onOpen) && tile.metric.status !== "DENIED";
        const cardTitle = formatted.reason ?? tile.tip;
        const ariaLabel = formatted.isExact
          ? `${tile.label} ${formatted.text} ${tile.unit}${clickable ? "，打开名单" : ""}`
          : formatted.isPartial
            ? `${tile.label} 已数到 ${formatted.text} ${tile.unit}，${formatted.reason ?? "完整数还在统计"}${clickable ? "，打开名单" : ""}`
            : `${tile.label} ${formatted.text}${formatted.reason ? `，${formatted.reason}` : ""}`;

        return (
          <button
            key={tile.kind}
            type="button"
            className="m1d-kpi"
            data-kind={tile.kind}
            title={cardTitle}
            aria-label={ariaLabel}
            aria-disabled={!clickable || undefined}
            onClick={clickable ? tile.onOpen : undefined}
          >
            <span className="m1d-kpi-tile" data-tone={tile.tone}>
              {renderTileIcon(tile.kind)}
            </span>
            <span className="m1d-kpi-label">{tile.label}</span>
            <span className="m1d-kpi-mid">
              {pct !== null && (
                <span className="m1d-kpi-track" aria-hidden>
                  <span className="m1d-kpi-fill" style={{ width: `${pct.toFixed(1)}%` }} />
                </span>
              )}
              {formatted.isPartial && <span className="m1d-kpi-sub">已数到</span>}
            </span>
            <span
              className="m1d-kpi-val"
              data-part={formatted.isPartial ? "" : undefined}
              data-zero={formatted.isZero ? "" : undefined}
            >
              {formatted.text}
              {(formatted.isExact || formatted.isPartial) && (
                <small className="m1d-kpi-unit">{tile.unit}</small>
              )}
            </span>
            {clickable && (
              <span className="m1d-kpi-go" aria-hidden>
                <ChevronRight size={14} strokeWidth={1.9} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
