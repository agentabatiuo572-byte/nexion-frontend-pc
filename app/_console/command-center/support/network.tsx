"use client";

import Link from "next/link";
import { Loader2, Network, RefreshCw, Server } from "lucide-react";
import { Explain } from "@/app/components/rd";
import { fmtNum } from "@/lib/format";
import { SupportBindingsChart } from "./bindings-chart";
import {
  SupportBlockMessage,
  SupportCount,
  SupportIconTile,
  SupportInlineNote,
  SupportNavLink,
} from "./primitives";
import type {
  SupportBindingSourceKey,
  SupportBlockStatus,
  SupportCustomerNetworkProps,
  SupportNetworkSourceItem,
  SupportNetworkStatItem,
} from "./types";

const SOURCE_STYLE: Record<SupportBindingSourceKey, { segClass: string; colorAttr: string; solid?: boolean }> = {
  INHERITED: { segClass: "sh-c-inh", colorAttr: "inh" },
  ADVISOR_CODE: { segClass: "sh-c-inv", colorAttr: "inv" },
  ASSIGNED: { segClass: "sh-c-oth", colorAttr: "oth", solid: true },
  MIGRATED: { segClass: "sh-c-mig", colorAttr: "mig" },
};

function renderSourceItem(item: SupportNetworkSourceItem) {
  const style = SOURCE_STYLE[item.key];
  const content = (
    <>
      <i className="sh-sw" data-color={style.colorAttr} aria-hidden />
      <span>{item.label}</span>
      <b>{fmtNum(item.count)}</b>
    </>
  );
  if (item.href) {
    return (
      <Link key={item.key} href={item.href} prefetch={false} className="sh-src-item" data-interactive="" onClick={item.onClick}>
        {content}
      </Link>
    );
  }
  if (item.onClick) {
    return (
      <button key={item.key} type="button" className="sh-src-item" data-interactive="" onClick={item.onClick}>
        {content}
      </button>
    );
  }
  return (
    <span key={item.key} className="sh-src-item">
      {content}
    </span>
  );
}

function renderStatCell(
  stat: SupportNetworkStatItem,
  overviewStatus: SupportBlockStatus,
  overviewErrorMsg?: string,
) {
  const resolvedStatus: SupportBlockStatus =
    stat.status ??
    (overviewStatus === "loading" && stat.count === null
      ? "loading"
      : overviewStatus === "error" && stat.count === null
        ? "error"
        : "ready");

  const labelEl = (
    <span className="sh-stat-k">
      <i className="sh-sw" data-round="" data-color={stat.dotTone} aria-hidden />
      <span>{stat.label}</span>
    </span>
  );

  if (resolvedStatus === "loading") {
    return (
      <div key={stat.key} className="sh-stat-cell" aria-busy="true">
        {labelEl}
        <div className="sh-skl" style={{ height: 24, width: 56 }} />
      </div>
    );
  }

  if (resolvedStatus === "error") {
    const reason =
      stat.errorDetail ??
      (stat.status === "error"
        ? (stat.unavailableReason ?? `${stat.label}加载失败`)
        : (overviewErrorMsg ?? "客户概况加载失败"));
    return (
      <div key={stat.key} className="sh-stat-cell" data-state="error" role="alert">
        {labelEl}
        <div className="sh-stat-err-row">
          <SupportCount value={null} size="kpi" unavailableReason={reason} />
          {stat.onRetry && (
            <button
              type="button"
              className="sh-btn sh-stat-retry"
              data-size="sm"
              disabled={stat.retrying}
              aria-busy={stat.retrying || undefined}
              onClick={stat.onRetry}
            >
              {stat.retrying ? <Loader2 size={11} className="rd-spin" aria-hidden /> : <RefreshCw size={11} aria-hidden />}
              <span>{stat.retrying ? "重试中…" : "重试"}</span>
            </button>
          )}
        </div>
        <span className="sh-stat-reason" title={reason}>
          {reason}
        </span>
      </div>
    );
  }

  if (resolvedStatus === "unavailable") {
    return (
      <div key={stat.key} className="sh-stat-cell">
        {labelEl}
        <span className="sh-soon" title={stat.unavailableReason ?? "暂未开放"}>
          暂未开放
        </span>
      </div>
    );
  }

  const inner = (
    <>
      {labelEl}
      <SupportCount
        value={stat.count}
        unit={stat.unit ?? "位"}
        size="kpi"
        unavailableReason={stat.unavailableReason}
      />
      {stat.asOf && <span className="sh-stat-asof">{stat.asOf}</span>}
    </>
  );
  if (stat.href) {
    return (
      <Link key={stat.key} href={stat.href} prefetch={false} className="sh-stat-cell" data-interactive="" onClick={stat.onClick}>
        {inner}
      </Link>
    );
  }
  if (stat.onClick) {
    return (
      <button key={stat.key} type="button" className="sh-stat-cell" data-interactive="" onClick={stat.onClick}>
        {inner}
      </button>
    );
  }
  return (
    <div key={stat.key} className="sh-stat-cell">
      {inner}
    </div>
  );
}

/**
 * 客户网络（PRD §3.6 本人 / §4.5 主管共用）。
 * 物理分上下两区：「当前（存量）」在上、「新增绑定（期间）」在下，各写各的截至时间（DESIGN-CORE 红线 2）。
 */
export function SupportCustomerNetwork({
  title,
  status,
  overviewStatus,
  overviewErrorDetail,
  onRetryOverview,
  retryingOverview,
  currentAsOf,
  customersLink,
  boundTotal,
  boundUnavailableReason,
  boundHref,
  onBoundClick,
  sourcesStatus,
  sources,
  sourcesExplain,
  sourcesEmptyText = "还没有绑定客户，分享你的邀请码开始",
  sourcesErrorDetail,
  onRetrySources,
  retryingSources,
  sourcesUnavailableText = "暂未开放",
  stats,
  activityVerifying,
  devices,
  bindings,
  errorTitle,
  errorDetail = "其余内容照常显示；重试只重新加载客户网络",
  onRetry,
  retrying,
  emptyTitle = "暂无客户网络数据",
  emptyDetail,
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: SupportCustomerNetworkProps) {
  const heading = (
    <div className="sh-hd">
      <h2 className="sh-hd-title">
        <SupportIconTile icon={Network} tone="violet" />
        <span>{title}</span>
      </h2>
    </div>
  );

  const hasAnyIndependentData =
    devices.status === "ready" ||
    devices.status === "loading" ||
    sourcesStatus === "ready" ||
    sourcesStatus === "loading" ||
    bindings.status === "ready" ||
    bindings.status === "loading" ||
    stats.some((s) => s.status === "ready" || s.status === "loading" || (s.status === undefined && s.count !== null));

  const effectiveOverviewStatus: SupportBlockStatus = overviewStatus ?? status;
  const overviewErrorMsg = overviewErrorDetail ?? errorDetail ?? "客户概况加载失败，其余内容照常显示";
  const handleOverviewRetry = onRetryOverview ?? onRetry;
  const overviewRetrying = retryingOverview ?? retrying;

  if (status === "loading" && overviewStatus === undefined) {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title} aria-busy="true">
        {heading}
        <div className="sh-skl" style={{ height: 96 }} />
        <div className="sh-skl" style={{ height: 58 }} />
        <div className="sh-skl" style={{ height: 180 }} />
        <div className="sh-load-row">
          <Loader2 size={14} className="rd-spin" aria-hidden />
          <span>正在加载…</span>
        </div>
      </section>
    );
  }

  if (status === "error" && overviewStatus === undefined && !hasAnyIndependentData) {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {heading}
        <SupportBlockMessage
          kind="error"
          icon={Network}
          title={errorTitle ?? `${title}加载失败`}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={280}
        />
      </section>
    );
  }

  if (status === "unavailable" && overviewStatus === undefined && !hasAnyIndependentData) {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {heading}
        <SupportBlockMessage
          kind="unavailable"
          icon={Network}
          tone="violet"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={240}
        />
      </section>
    );
  }

  if (status === "empty" && overviewStatus === undefined && !hasAnyIndependentData) {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {heading}
        <SupportBlockMessage kind="empty" icon={Network} tone="violet" title={emptyTitle} detail={emptyDetail} minHeight={200} />
      </section>
    );
  }

  /* 绑定总数和来源同读，独立于活跃、沉睡概况。 */
  let boundEl;
  if (sourcesStatus === "loading") {
    boundEl = (
      <div className="sh-bound-num" aria-busy="true">
        <span className="sh-bound-k">绑定客户</span>
        <div className="sh-skl" style={{ height: 34, width: 72 }} />
      </div>
    );
  } else if (sourcesStatus === "error") {
    boundEl = (
      <div className="sh-bound-num">
        <span className="sh-bound-k">绑定客户</span>
        <SupportCount value={null} unit="位" size="hero" unavailableReason={boundUnavailableReason ?? sourcesErrorDetail} />
      </div>
    );
  } else {
    const boundInner = (
      <>
        <span className="sh-bound-k">绑定客户</span>
        <SupportCount value={boundTotal} unit="位" size="hero" unavailableReason={boundUnavailableReason} />
      </>
    );
    boundEl = boundHref ? (
      <Link href={boundHref} prefetch={false} className="sh-bound-num" data-interactive="" onClick={onBoundClick}>
        {boundInner}
      </Link>
    ) : onBoundClick ? (
      <button type="button" className="sh-bound-num" data-interactive="" onClick={onBoundClick}>
        {boundInner}
      </button>
    ) : (
      <div className="sh-bound-num">{boundInner}</div>
    );
  }

  /* ── 来源构成（PRD §3.6：0 的类不写；非零段 >= 4px） ── */
  const nonZeroSources = sources.filter((item) => item.count > 0);
  const sourceTotal = nonZeroSources.reduce((acc, item) => acc + item.count, 0);

  let sourceBody;
  if (sourcesStatus === "loading") {
    sourceBody = <div className="sh-skl" style={{ height: 32 }} />;
  } else if (sourcesStatus === "unavailable") {
    sourceBody = (
      <div className="sh-src">
        <div className="sh-src-list">
          <span className="sh-bound-k">来源</span>
          <span className="sh-soon">{sourcesUnavailableText}</span>
        </div>
      </div>
    );
  } else if (sourcesStatus === "error") {
    sourceBody = (
      <div className="sh-src">
        <div className="sh-src-list" role="alert">
          <span className="sh-nil">
            {sourcesErrorDetail ? `来源加载失败 · ${sourcesErrorDetail.replace(/[。.]+$/, "")}` : "来源加载失败"}
          </span>
          {onRetrySources && (
            <button type="button" className="sh-btn" data-size="sm" disabled={retryingSources} aria-busy={retryingSources || undefined} onClick={onRetrySources}>
              <RefreshCw size={11} aria-hidden />
              <span>{retryingSources ? "重试中…" : "重试"}</span>
            </button>
          )}
        </div>
      </div>
    );
  } else if (sourcesStatus === "empty" || boundTotal === 0 || sourceTotal === 0) {
    sourceBody = (
      <div className="sh-src">
        <div className="sh-src-list">
          <span>{sourcesEmptyText}</span>
        </div>
      </div>
    );
  } else {
    sourceBody = (
      <div className="sh-src">
        <div className="sh-segbar" role="img" aria-label="绑定来源构成">
          {nonZeroSources.map((item) => {
            const st = SOURCE_STYLE[item.key];
            return (
              <i
                key={item.key}
                className={st.segClass}
                data-grad={st.solid ? undefined : ""}
                data-solid={st.solid ? "" : undefined}
                data-seg-value={item.count}
                style={{ width: `${(item.count / sourceTotal) * 100}%` }}
                title={`${item.label} ${fmtNum(item.count)} 位`}
                aria-hidden
              />
            );
          })}
        </div>
        <div className="sh-src-list">
          {nonZeroSources.map(renderSourceItem)}
          {sourcesExplain && <Explain label="绑定来源说明" content={sourcesExplain} />}
        </div>
      </div>
    );
  }

  /* ── 名下设备 ── */
  let deviceEl;
  if (devices.status === "loading") {
    deviceEl = <div className="sh-skl" style={{ height: 74 }} />;
  } else if (devices.status === "unavailable") {
    deviceEl = (
      <div className="sh-dev">
        <div className="sh-dev-left">
          <span className="sh-dev-k">
            <SupportIconTile icon={Server} tone="teal" size="sm" />
            <span>名下设备</span>
          </span>
          <span className="sh-soon">暂未开放</span>
        </div>
        <div className="sh-dev-right">
          <span className="sh-dev-extra">{devices.unavailableText ?? "设备统计开放后显示"}</span>
        </div>
      </div>
    );
  } else if (devices.status === "error") {
    deviceEl = (
      <div className="sh-dev" role="alert">
        <div className="sh-dev-left">
          <span className="sh-dev-k">
            <SupportIconTile icon={Server} tone="danger" size="sm" />
            <span>名下设备</span>
          </span>
          <SupportCount value={null} size="title" unavailableReason={devices.errorDetail ?? "名下设备加载失败"} />
        </div>
        <div className="sh-dev-right">
          <span className="sh-dev-extra">
            {devices.errorDetail
              ? `${devices.errorTitle ?? "名下设备加载失败"} · ${devices.errorDetail.replace(/[。.]+$/, "")}`
              : (devices.errorTitle ?? "名下设备加载失败")}
          </span>
          {devices.onRetry && (
            <div>
              <button type="button" className="sh-btn" data-size="sm" disabled={devices.retrying} onClick={devices.onRetry}>
                <RefreshCw size={11} aria-hidden />
                <span>{devices.retrying ? "重试中…" : "重试"}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  } else {
    const online = devices.online ?? 0;
    const offline = devices.offline ?? 0;
    const unknown = devices.connectionUnknown ?? 0;
    const segSum = online + offline + unknown;
    const hasUnsure = Boolean(devices.unknownHoldingCount && devices.unknownHoldingCount > 0);
    const devInner = (
      <>
        <div className="sh-dev-left">
          <span className="sh-dev-k">
            <SupportIconTile icon={Server} tone="teal" size="sm" />
            <span>名下设备</span>
          </span>
          <span className="sh-dev-num">
            {hasUnsure && devices.total !== null && <span className="sh-dev-atleast">至少</span>}
            <SupportCount value={devices.total} unit="台" size="kpi" />
          </span>
        </div>
        <div className="sh-dev-right">
          {segSum > 0 && (
            <div className="sh-segbar" role="img" aria-label="名下设备在网状态分布">
              {online > 0 && (
                <i className="sh-dv-on" data-grad="" data-seg-value={online} style={{ width: `${(online / segSum) * 100}%` }} aria-hidden />
              )}
              {offline > 0 && (
                <i className="sh-dv-off" data-solid="" data-seg-value={offline} style={{ width: `${(offline / segSum) * 100}%` }} aria-hidden />
              )}
              {unknown > 0 && (
                <i className="sh-dv-unk" data-grad="" data-seg-value={unknown} style={{ width: `${(unknown / segSum) * 100}%` }} aria-hidden />
              )}
            </div>
          )}
          <div className="sh-dev-legend">
            <span>
              <i className="sh-sw" data-round="" data-color="ok" aria-hidden />
              在网 <b>{devices.online === null ? "—" : fmtNum(devices.online)}</b>
            </span>
            <span>
              <i className="sh-sw" data-round="" data-color="other" aria-hidden />
              离线 <b>{devices.offline === null ? "—" : fmtNum(devices.offline)}</b>
            </span>
            <span>
              <i className="sh-sw" data-round="" data-color="warn" aria-hidden />
              连接不明 <b>{devices.connectionUnknown === null ? "—" : fmtNum(devices.connectionUnknown)}</b>
            </span>
            {Boolean(devices.notApplicable && devices.notApplicable > 0) && (
              <span title="云份额等没有连接状态的设备，不计入在网分布">
                <i className="sh-sw" data-round="" data-color="na" aria-hidden />
                不适用 <b>{fmtNum(devices.notApplicable!)}</b>
              </span>
            )}
          </div>
          {hasUnsure && <span className="sh-dev-extra">另有 {fmtNum(devices.unknownHoldingCount!)} 台持有情况不明</span>}
          {devices.asOf && <span className="sh-dev-extra">{devices.asOf}</span>}
        </div>
      </>
    );

    deviceEl = devices.href ? (
      <Link href={devices.href} prefetch={false} className="sh-dev" data-interactive="" onClick={devices.onClick}>
        {devInner}
      </Link>
    ) : devices.onClick ? (
      <button type="button" className="sh-dev" data-interactive="" onClick={devices.onClick}>
        {devInner}
      </button>
    ) : (
      <div className="sh-dev">{devInner}</div>
    );
  }

  return (
    <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
      {heading}
      <div className="sh-net-zone">
        <div className="sh-zlab">
          <b className="sh-zlab-title">当前</b>
          <span>{currentAsOf ? `存量 · ${currentAsOf}` : "存量"}</span>
          <div className="sh-zlab-end">
            <SupportNavLink link={customersLink} />
          </div>
        </div>
        {effectiveOverviewStatus === "error" && (
          <SupportInlineNote
            tone="danger"
            message={overviewErrorMsg}
            onRetry={handleOverviewRetry}
            retrying={overviewRetrying}
          />
        )}
        <div className="sh-cur-grid" data-compact-stats={stats.length <= 2 ? "" : undefined}>
          <div className="sh-bound">
            {boundEl}
            {sourceBody}
          </div>
          <div className="sh-stats-wrap">
            <div className="sh-stats" data-cols={stats.length <= 1 ? "1" : stats.length === 2 ? "2" : undefined}>
              {stats.map((stat) => renderStatCell(stat, effectiveOverviewStatus, overviewErrorMsg))}
            </div>
            {activityVerifying && activityVerifying.verifyingCount > 0 && (
              <span className="sh-vfy">
                已核实活跃 {fmtNum(activityVerifying.verifiedActive)} 位，另有 {fmtNum(activityVerifying.verifyingCount)} 位活动数据还在核实
              </span>
            )}
          </div>
          {deviceEl}
        </div>
      </div>
      <SupportBindingsChart {...bindings} />
    </section>
  );
}
