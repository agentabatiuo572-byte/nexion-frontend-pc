"use client";

/**
 * C1 列表顶部「当前在线」全站存量条（docs/PRD/L7-B0-C1-客户端与下载统计-20261208.md）。
 * 与随筛选变化的列表物理分域（DESIGN-CORE 一.2）：标「当前」，不写「实时」，不计算派生比率。
 * 全部状态由 props 控制：unsupported（后端未交付，不渲染）、loading、ready（含 0 人）、failed（「当前在线读取失败」+「重试」）。
 */
import { RefreshCw } from "lucide-react";
import { BlockState, Button, Explain } from "@/app/components/rd";
import { businessReadClock, businessZone, formatBusinessTimeFull } from "@/lib/admin/business-time";
import type { UserPresenceSummary } from "@/lib/admin/user-presence-contract";

export type PresenceSummaryState =
  | { status: "unsupported" }
  | { status: "loading"; summary?: UserPresenceSummary }
  | { status: "ready"; summary: UserPresenceSummary }
  | { status: "failed"; detail: string };

const countText = (value: number) => value.toLocaleString("en-US");

export function C1PresenceBar({
  state,
  onRefresh,
  onRetry,
  refreshing = false,
  retrying = false,
}: {
  state: PresenceSummaryState;
  onRefresh: () => void;
  onRetry: () => void;
  refreshing?: boolean;
  retrying?: boolean;
}) {
  if (state.status === "unsupported") return null;

  if (state.status === "failed") {
    return (
      <div className="c1-presence-error" data-proof="c1-presence-failed">
        <BlockState
          state="error"
          title="当前在线读取失败"
          detail={state.detail}
          onRetry={onRetry}
          retrying={retrying}
          retryKey="c1-presence-summary"
        />
      </div>
    );
  }

  const summary = state.summary;
  if (!summary) {
    return (
      <section className="rd-panel c1-presence-bar" aria-label="当前在线" aria-busy="true">
        <div className="c1-presence-main">
          <span className="c1-presence-dot" data-muted="" aria-hidden />
          <span className="c1-presence-title">当前在线</span>
          <span className="c1-presence-loading" role="status">正在加载…</span>
        </div>
      </section>
    );
  }

  const isZero = summary.online === 0;
  const busy = refreshing || state.status === "loading";
  const breakdown: { key: string; label: string; value: number; tight?: boolean }[] = isZero
    ? []
    : [
        { key: "ios", label: "iOS", value: summary.ios },
        { key: "android", label: "Android", value: summary.android },
        { key: "h5", label: "H5", value: summary.h5 },
        ...(summary.appUnknown > 0 ? [{ key: "appUnknown", label: "App（系统未知）", value: summary.appUnknown, tight: true }] : []),
      ];
  const updatedClock = businessReadClock(summary.asOf);
  const fullAsOf = formatBusinessTimeFull(summary.asOf, "");

  return (
    <section className="rd-panel c1-presence-bar" aria-label="当前在线" aria-busy={busy || undefined} data-proof="c1-presence-bar">
      <div className="c1-presence-main">
        <span className="c1-presence-dot" data-zero={isZero ? "" : undefined} aria-hidden />
        <span className="c1-presence-lead">
          <span className="c1-presence-title">当前在线</span>
          <strong className="c1-presence-total" data-zero={isZero ? "" : undefined}>{countText(summary.online)}</strong>
          <span className="c1-presence-unit">人</span>
        </span>
        {breakdown.length > 0 && (
          <span className="c1-presence-split" aria-label="按端在线人数">
            {breakdown.map((item) => (
              <span key={item.key} className="c1-presence-item" data-tight={item.tight ? "" : undefined}>
                <span className="c1-presence-sep" aria-hidden>·</span>
                <span className="c1-presence-k">{item.label}</span>
                <span className="c1-presence-v">{countText(item.value)}</span>
              </span>
            ))}
          </span>
        )}
        <Explain
          label="当前在线的统计口径"
          content="全站当前在线人数，不随下方筛选变化。按人计，同一用户开多个 H5 只算 1 人；不含机器人和沙盒用户。"
          side="bottom"
          align="start"
        />
      </div>
      <div className="c1-presence-meta">
        <span
          className="c1-presence-updated"
          title={fullAsOf ? `统计时刻 ${fullAsOf}（${businessZone().label}），不自动刷新` : "按后端返回的统计时刻显示，不自动刷新"}
        >
          更新于 {updatedClock}
        </span>
        <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={busy} onClick={onRefresh}>
          刷新
        </Button>
      </div>
    </section>
  );
}
