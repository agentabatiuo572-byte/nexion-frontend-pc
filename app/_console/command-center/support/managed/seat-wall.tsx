"use client";

import "../shared.css";
import "./managed.css";
import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight, Loader2, Users } from "lucide-react";
import { fmtNum } from "@/lib/format";
import {
  SupportAgentName,
  SupportBlockMessage,
  SupportIconTile,
  SupportInlineNote,
  SupportNavLink,
  formatWaitMinutes,
} from "../primitives";
import { formatManagedTime } from "./header-controls";
import type { ManagedSeatWallProps, ManagedSeatWallRow } from "./types";

function renderMaybeCount(value: number | null | undefined, failReason: string) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return (
      <b className="sh-nil" title={failReason}>
        —
      </b>
    );
  }
  return <b>{fmtNum(value)}</b>;
}

/**
 * 4. 组员接待轻名单（PRD §4.3）。
 * - 轻名单：不画头像和色卡，多列从上往下排。
 * - 行左花名格式（账号缺省时只写名字）；行右两行（待回复/最久等待 + 首次待联系/待维护）。
 * - 仅「最久 X 分」按 M3 超时策略上色；无 M3 读权时省略待回复行、读取时间和超时图例，不报失败。
 * - 会话读取时间按 PRD §6 写「读取于 HH:MM」；首次待联系与待维护写各自「截至 HH:MM」。
 */
export function ManagedSeatWall({
  status,
  rows,
  showReplyMetrics = true,
  replyReadAt,
  replyLoadFailed = false,
  timeoutPolicy,
  noMaintenanceCycle = false,
  firstContactAsOf,
  dueMaintenanceAsOf,
  notice,
  viewAll,
  errorTitle = "组员接待加载失败",
  errorDetail = "其余内容照常显示；重试只重新加载组员接待",
  onRetry,
  retrying,
  emptyTitle = "所选组里还没有有效组员",
  emptyDetail = "组内添加有效专属客服后，这里按最久等待列出每位组员的接待情况",
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: ManagedSeatWallProps) {
  const anyRowInteractive = rows.some((r) => Boolean(r.href || r.onClick));
  const subtitle = showReplyMetrics
    ? anyRowInteractive
      ? "按最久等待排 · 点一行进这位组员的待跟进"
      : "按最久等待排"
    : anyRowInteractive
      ? "点一行进这位组员的待跟进"
      : "所选组的有效组员";

  const readLabel = showReplyMetrics ? formatManagedTime(replyReadAt, "read") : null;

  const heading = (
    <div className="sh-hd">
      <h2 className="sh-hd-title">
        <SupportIconTile icon={Users} tone="violet" />
        <span>组员接待</span>
      </h2>
      <span className="sh-hd-sub">{subtitle}</span>
      {status !== "loading" && readLabel && (
        <div className="sh-hd-end">
          <span className="sh-asof">待回复 当前 · {readLabel}</span>
        </div>
      )}
    </div>
  );

  if (status === "loading") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="组员接待" aria-busy="true">
        {heading}
        <div className="sh-skl" style={{ height: 144 }} />
        <div className="sh-load-row">
          <Loader2 size={14} className="rd-spin" aria-hidden />
          <span>正在加载…</span>
        </div>
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="组员接待">
        {heading}
        <SupportBlockMessage
          kind="error"
          icon={Users}
          title={errorTitle}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={150}
        />
      </section>
    );
  }

  if (status === "unavailable") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="组员接待">
        {heading}
        <SupportBlockMessage
          kind="unavailable"
          icon={Users}
          tone="violet"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={140}
        />
      </section>
    );
  }

  if (status === "empty" || rows.length === 0) {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="组员接待">
        {heading}
        <SupportBlockMessage
          kind="empty"
          icon={Users}
          tone="violet"
          title={emptyTitle}
          detail={emptyDetail}
          minHeight={140}
        />
      </section>
    );
  }

  const orderedRows: readonly ManagedSeatWallRow[] =
    showReplyMetrics && !replyLoadFailed
      ? [...rows].sort((a, b) => {
          const wa = a.replyCount && a.replyCount > 0 && a.maxWaitMinutes !== null && a.maxWaitMinutes !== undefined ? a.maxWaitMinutes : -1;
          const wb = b.replyCount && b.replyCount > 0 && b.maxWaitMinutes !== null && b.maxWaitMinutes !== undefined ? b.maxWaitMinutes : -1;
          return wb - wa;
        })
      : rows;

  const rowCountPerCol = Math.max(1, Math.ceil(orderedRows.length / 3));

  const renderRow = (row: ManagedSeatWallRow, idx: number) => {
    const isFirstInCol = idx % rowCountPerCol === 0;
    const isInteractive = Boolean(row.href || row.onClick);

    let line1: ReactNode = null;
    if (showReplyMetrics) {
      if (replyLoadFailed) {
        line1 = (
          <span className="sh-sup-wrow-l1">
            待回复 <b className="sh-nil" title="会话加载失败">—</b>
            <i className="sh-sup-sep" aria-hidden>
              ·
            </i>
            <span className="sh-sup-wait">最久 —</span>
          </span>
        );
      } else if (row.replyCount === null || row.replyCount === undefined) {
        const why = row.replyUnavailableReason ?? "加载失败";
        line1 = (
          <span className="sh-sup-wrow-l1">
            待回复 <b className="sh-nil" title={why}>—</b>
            <i className="sh-sup-sep" aria-hidden>
              ·
            </i>
            <span className="sh-sup-wait" title={why}>
              最久 —
            </span>
          </span>
        );
      } else if (row.replyCount === 0) {
        line1 = (
          <span className="sh-sup-wrow-l1">
            <span className="sh-nil">没有待回复</span>
          </span>
        );
      } else {
        const mx = row.maxWaitMinutes;
        const waitTone =
          timeoutPolicy && mx !== null && mx !== undefined
            ? mx >= timeoutPolicy.severeMinutes
              ? "danger"
              : mx >= timeoutPolicy.remindMinutes
                ? "warn"
                : undefined
            : undefined;
        line1 = (
          <span className="sh-sup-wrow-l1">
            待回复 <b>{fmtNum(row.replyCount)}</b> 位
            <i className="sh-sup-sep" aria-hidden>
              ·
            </i>
            <span className="sh-sup-wait" data-tone={waitTone}>
              最久 {mx !== null && mx !== undefined ? formatWaitMinutes(mx) : "—"}
            </span>
          </span>
        );
      }
    }

    const dueEl = noMaintenanceCycle ? (
      <b className="sh-nil" title="没设维护周期">
        —
      </b>
    ) : (
      renderMaybeCount(row.dueMaintenanceCount, row.dueMaintenanceUnavailableReason ?? "加载失败")
    );

    const inner = (
      <>
        <SupportAgentName agent={row.agent} />
        <div className="sh-sup-wrow-s">
          {line1}
          <span className="sh-sup-wrow-l2">
            首次待联系 {renderMaybeCount(row.firstContactCount, row.firstContactUnavailableReason ?? "加载失败")}
            <i className="sh-sup-sep" aria-hidden>
              ·
            </i>
            待维护 {dueEl}
          </span>
        </div>
        {isInteractive && <ChevronRight size={14} className="sh-sup-led-chev" aria-hidden />}
      </>
    );

    const rowProps = {
      className: "sh-sup-wrow",
      "data-first": isFirstInCol ? "" : undefined,
      "data-interactive": isInteractive ? "" : undefined,
      "data-no-chev": isInteractive ? undefined : "",
    };

    if (row.href) {
      return (
        <Link key={row.id} href={row.href} prefetch={false} {...rowProps} onClick={row.onClick}>
          {inner}
        </Link>
      );
    }
    if (row.onClick) {
      return (
        <button key={row.id} type="button" {...rowProps} onClick={row.onClick}>
          {inner}
        </button>
      );
    }
    return (
      <div key={row.id} {...rowProps}>
        {inner}
      </div>
    );
  };

  const firstTime = formatManagedTime(firstContactAsOf, "asof");
  const dueTime = formatManagedTime(dueMaintenanceAsOf, "asof");
  const timeParts: string[] = [];
  if (firstTime) timeParts.push(`首次待联系 ${firstTime}`);
  if (dueTime) timeParts.push(`待维护 ${dueTime}`);

  return (
    <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="组员接待">
      {heading}
      <div className="sh-sup-wlist" style={{ gridTemplateRows: `repeat(${rowCountPerCol}, auto)` }}>
        {orderedRows.map(renderRow)}
      </div>
      {notice && (
        <SupportInlineNote
          tone={notice.tone ?? "warn"}
          message={notice.message}
          onRetry={notice.onRetry}
          retrying={notice.retrying}
        />
      )}
      {(showReplyMetrics && timeoutPolicy) || timeParts.length > 0 || viewAll ? (
        <div className="sh-foot">
          <div className="sh-sup-wleg">
            {showReplyMetrics && timeoutPolicy && (
              <span className="sh-sup-wleg-group">
                <span>
                  最久等待：
                  <b className="sh-sup-wait" data-tone="warn">
                    到提醒 {fmtNum(timeoutPolicy.remindMinutes)} 分
                  </b>
                </span>
                <b className="sh-sup-wait" data-tone="danger">
                  严重超时 {fmtNum(timeoutPolicy.severeMinutes)} 分
                </b>
              </span>
            )}
            {timeParts.length > 0 && <span className="sh-sup-wleg-times">{timeParts.join(" · ")}</span>}
          </div>
          <div className="sh-foot-end">
            <SupportNavLink link={viewAll} />
          </div>
        </div>
      ) : null}
    </section>
  );
}
