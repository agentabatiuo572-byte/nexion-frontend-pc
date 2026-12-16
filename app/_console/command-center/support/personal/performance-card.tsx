"use client";

import "./personal.css";
import { AlertTriangle, Gift, Loader2, UserPlus, Wallet } from "lucide-react";
import { moneyDisplayParts } from "@/lib/admin/b0-decimal";
import { fmtNum } from "@/lib/format";
import {
  SupportBlockMessage,
  SupportCount,
  SupportIconTile,
  SupportMoney,
  SupportNavLink,
} from "../primitives";
import type { PersonalPerformanceCardProps, PersonalPerformancePeriod } from "./types";

const PERIOD_OPTIONS: readonly { value: PersonalPerformancePeriod; label: string }[] = [
  { value: "today", label: "今天" },
  { value: "week", label: "本周" },
  { value: "thisMonth", label: "本月" },
  { value: "lastMonth", label: "上月" },
];

const PERIOD_LABEL: Record<PersonalPerformancePeriod, string> = {
  today: "今天",
  week: "本周",
  thisMonth: "本月",
  lastMonth: "上月",
};

function parsePositiveNumber(raw: string | null | undefined): number {
  if (!raw) return 0;
  const n = Number(raw.replaceAll(",", ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * 我的业绩（PRD §3.5）。
 * 四个时段（今天/本周/本月/上月）、业绩额与两腿（客户入金 / 客户提现，遵循 TX-04）、
 * 有入金/有提现客户数、首充人数（B313 前分项写「暂未开放」）、新增绑定；
 * 底部「查看业绩榜」与「在我的数据看按月明细」严格由 props 控制（OP-133）。
 */
export function PersonalPerformanceCard({
  status,
  title = "我的业绩",
  period,
  onPeriodChange,
  asOf,
  publishStatus = "fresh",
  publishDetail,
  rangeNote,
  netContributionUsdt,
  netUnavailableReason,
  depositUsdt,
  depositCustomerCount,
  depositCountReason,
  depositUnavailableReason,
  withdrawUsdt,
  withdrawCustomerCount,
  withdrawCountReason,
  withdrawUnavailableReason,
  firstPaymentCount,
  firstPaymentUnavailableReason,
  firstPaymentBreakdown,
  newBoundCount,
  newBoundUnavailableReason,
  leaderboardLink,
  myDataLink,
  onRetry,
  retrying,
  errorTitle = "我的业绩加载失败",
  errorDetail = "其余内容照常显示；重试只重新加载我的业绩",
  unrankedTitle = "本月没有业绩数据",
  unrankedDetail = "业绩和名次来自同一份业绩榜，不在榜上时这里也不写",
  emptyTitle = "暂无业绩数据",
  emptyDetail,
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: PersonalPerformanceCardProps) {
  const showAsOf = status !== "loading" && status !== "upgrading" && Boolean(asOf);
  const showDelay =
    status !== "loading" &&
    status !== "upgrading" &&
    (publishStatus === "stale" || publishStatus === "refreshFailed");
  const delayTip =
    publishDetail ??
    (publishStatus === "refreshFailed" ? "最新一版没有发布成功" : "最新一版发布延迟");

  const header = (
    <div className="sh-hd">
      <h2 className="sh-hd-title">
        <SupportIconTile icon={Wallet} tone="teal" />
        <span>{title}</span>
      </h2>
      <div className="sh-seg" role="radiogroup" aria-label="业绩统计时段">
        {PERIOD_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={period === opt.value}
            disabled={status === "loading" || !onPeriodChange}
            onClick={() => onPeriodChange?.(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <div className="sh-hd-end">
        {showDelay && (
          <span className="shp-warnchip" title={delayTip}>
            <AlertTriangle size={12} aria-hidden />
            <span>当前显示上次发布的榜单</span>
          </span>
        )}
        {showAsOf && <span className="sh-asof">截至 {asOf}</span>}
      </div>
    </div>
  );

  const hasFooterLinks = Boolean(
    (leaderboardLink && (leaderboardLink.href || leaderboardLink.onClick)) ||
      (myDataLink && (myDataLink.href || myDataLink.onClick)),
  );
  const footer = hasFooterLinks && (
    <div className="sh-foot">
      <div className="shp-perf-links">
        <SupportNavLink link={leaderboardLink} />
        <SupportNavLink link={myDataLink} />
      </div>
    </div>
  );

  if (status === "loading") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title} aria-busy="true">
        {header}
        <div className="sh-skl" style={{ height: 66 }} />
        <div className="sh-skl" style={{ height: 70 }} />
        <div className="sh-skl" style={{ height: 42 }} />
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        <SupportBlockMessage
          kind="error"
          icon={Wallet}
          title={errorTitle}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={150}
        />
        {footer}
      </section>
    );
  }

  if (status === "unavailable") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        <SupportBlockMessage
          kind="unavailable"
          icon={Wallet}
          tone="teal"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={150}
        />
        {footer}
      </section>
    );
  }

  if (status === "upgrading") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        <SupportBlockMessage
          kind="empty"
          icon={Loader2}
          tone="progress"
          title="数据正在升级"
          detail="业绩和名次来自同一份业绩榜，升级完成后一起恢复"
          minHeight={150}
        />
        {footer}
      </section>
    );
  }

  if (status === "unranked") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        <SupportBlockMessage
          kind="empty"
          icon={Wallet}
          tone="gold"
          title={unrankedTitle}
          detail={unrankedDetail}
          minHeight={150}
        />
        {footer}
      </section>
    );
  }

  if (status === "empty") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        <SupportBlockMessage
          kind="empty"
          icon={Wallet}
          tone="teal"
          title={emptyTitle}
          detail={emptyDetail}
          minHeight={150}
        />
        {footer}
      </section>
    );
  }

  const netParts = netContributionUsdt ? moneyDisplayParts(netContributionUsdt) : null;
  const netTone: "pos" | "neg" | "flat" =
    netParts?.sign === "+" ? "pos" : netParts?.sign === "-" ? "neg" : "flat";
  const netBadgeTone = netTone === "pos" ? "ok" : netTone === "neg" ? "danger" : "neutral";
  const netBadgeSymbol = netTone === "pos" ? "+" : netTone === "neg" ? "−" : "=";

  const depVal = parsePositiveNumber(depositUsdt);
  const wdVal = parsePositiveNumber(withdrawUsdt);
  const flowTotal = depositUsdt == null || withdrawUsdt == null ? 0 : depVal + wdVal;

  return (
    <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
      {header}

      <div className="shp-net" data-tone={netTone}>
        <span className="sh-itile" data-tone={netBadgeTone} aria-hidden>
          {netBadgeSymbol}
        </span>
        <div className="shp-net-k">
          <span>业绩额</span>
          <span className="shp-net-sub">
            {PERIOD_LABEL[period]} · 客户入金 − 客户提现
            {rangeNote ? ` · ${rangeNote}` : ""}
          </span>
        </div>
        <div className="shp-net-end">
          <SupportMoney
            raw={netContributionUsdt}
            unit="USDT"
            size="subhero"
            unavailableReason={netUnavailableReason}
          />
        </div>
      </div>

      <div className="shp-eq">
        <div className="shp-leg">
          <span className="shp-leg-k">
            <i className="sh-sw shp-dot-in" data-round="" aria-hidden />
            <span>客户入金</span>
          </span>
          <SupportMoney raw={depositUsdt} unit="USDT" size="kpi" unavailableReason={depositUnavailableReason} />
          <span className="shp-leg-s">
            有入金的客户{" "}
            <b title={depositCustomerCount == null ? depositCountReason : undefined}>{depositCustomerCount == null ? "—" : fmtNum(depositCustomerCount)}</b> 位
          </span>
        </div>

        <span className="shp-op" aria-hidden>
          −
        </span>

        <div className="shp-leg">
          <span className="shp-leg-k">
            <i className="sh-sw shp-dot-out" data-round="" aria-hidden />
            <span>客户提现</span>
          </span>
          <SupportMoney raw={withdrawUsdt} unit="USDT" size="kpi" unavailableReason={withdrawUnavailableReason} />
          <span className="shp-leg-s">
            有提现的客户{" "}
            <b title={withdrawCustomerCount == null ? withdrawCountReason : undefined}>{withdrawCustomerCount == null ? "—" : fmtNum(withdrawCustomerCount)}</b> 位
          </span>
        </div>
      </div>

      {flowTotal > 0 && (
        <div className="shp-flow" role="img" aria-label="客户入金与客户提现对比">
          {depVal > 0 && (
            <i
              data-kind="in"
              data-seg-value={depVal}
              style={{ width: `${(depVal / flowTotal) * 100}%` }}
              aria-hidden
            />
          )}
          {wdVal > 0 && (
            <i
              data-kind="out"
              data-seg-value={wdVal}
              style={{ width: `${(wdVal / flowTotal) * 100}%` }}
              aria-hidden
            />
          )}
        </div>
      )}

      <div className="shp-strip">
        <div className="shp-strip-cell">
          <div className="shp-strip-main">
            <span className="shp-strip-k">
              <SupportIconTile icon={Gift} tone="magenta" size="sm" />
              <span>首充人数</span>
            </span>
            <SupportCount
              value={firstPaymentCount}
              unit="人"
              size="section"
              unavailableReason={firstPaymentUnavailableReason}
            />
          </div>
          {firstPaymentBreakdown?.status === "ready" && (
            <span className="shp-strip-sub">
              充值{" "}
              {firstPaymentBreakdown.depositCount === null
                ? "—"
                : fmtNum(firstPaymentBreakdown.depositCount)}{" "}
              · 购机{" "}
              {firstPaymentBreakdown.purchaseCount === null
                ? "—"
                : fmtNum(firstPaymentBreakdown.purchaseCount)}
            </span>
          )}
          {firstPaymentBreakdown?.status === "unavailable" && (
            <span className="shp-strip-sub">
              <span>{firstPaymentBreakdown.label ?? "充值 / 购机分项"}</span>
              <span className="sh-soon">暂未开放</span>
            </span>
          )}
        </div>

        <div className="shp-strip-cell">
          <div className="shp-strip-main">
            <span className="shp-strip-k">
              <SupportIconTile icon={UserPlus} tone="violet" size="sm" />
              <span>新增绑定</span>
            </span>
            <SupportCount
              value={newBoundCount}
              unit="位"
              size="section"
              unavailableReason={newBoundUnavailableReason}
            />
          </div>
        </div>
      </div>

      {footer}
    </section>
  );
}
