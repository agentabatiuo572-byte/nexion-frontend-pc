"use client";

import "../shared.css";
import "./managed.css";
import Link from "next/link";
import type { KeyboardEvent, MouseEvent } from "react";
import { AlertTriangle, Gift, Loader2, RefreshCw, Trophy } from "lucide-react";
import { Explain } from "@/app/components/rd";
import { decimalValues, moneyDisplayParts } from "@/lib/admin/b0-decimal";
import { fmtNum } from "@/lib/format";
import {
  SupportAgentName,
  SupportAvatarBadge,
  SupportBlockMessage,
  SupportCount,
  SupportIconTile,
  SupportMoney,
  SupportNavLink,
} from "../primitives";
import { formatManagedTime } from "./header-controls";
import type {
  ManagedGroupPerformanceProps,
  ManagedPerfGroupRow,
  ManagedPerfMemberRow,
  ManagedPerfPeriod,
} from "./types";

const PERIOD_OPTIONS: readonly { key: ManagedPerfPeriod; label: string }[] = [
  { key: "today", label: "今天" },
  { key: "week", label: "本周" },
  { key: "month", label: "本月" },
  { key: "lastMonth", label: "上月" },
];

const PERIOD_LABEL: Record<ManagedPerfPeriod, string> = {
  today: "今天",
  week: "本周",
  month: "本月",
  lastMonth: "上月",
};

interface BarScale {
  span: number;
  zeroPct: number;
}

function computeBarScale(raws: readonly (string | null | undefined)[]): BarScale {
  let posMax = 0;
  let negMax = 0;
  for (const raw of raws) {
    if (!raw) continue;
    const v = Number(raw);
    if (!Number.isFinite(v)) continue;
    if (v > posMax) posMax = v;
    if (v < 0 && -v > negMax) negMax = -v;
  }
  const span = posMax + negMax || 1;
  return { span, zeroPct: (negMax / span) * 100 };
}

function compareNetDesc(a: string | null | undefined, b: string | null | undefined): number {
  const hasA = Boolean(a && a.trim() !== "");
  const hasB = Boolean(b && b.trim() !== "");
  if (!hasA && !hasB) return 0;
  if (!hasA) return 1;
  if (!hasB) return -1;
  try {
    const diff = decimalValues(b!, a!).difference;
    return diff > BigInt(0) ? 1 : diff < BigInt(0) ? -1 : 0;
  } catch {
    return (Number(b) || 0) - (Number(a) || 0);
  }
}

/**
 * 双向淡实色排序条（VS-46）：
 * 4px 高、无轨道、零轴竖线，正值往右翠绿、负值往左绯红，非零宽度 >=4px，加 data-soft-flat。
 */
function NetPerfBar({ raw, scale }: { raw: string | null | undefined; scale: BarScale }) {
  const num = raw ? Number(raw) : NaN;
  const parts = raw && raw.trim() !== "" ? moneyDisplayParts(raw) : null;
  const isPos = parts?.sign === "+";
  const isNeg = parts?.sign === "-";
  const pct = Number.isFinite(num) ? (Math.abs(num) / scale.span) * 100 : 0;
  const clampedPos = Math.min(Math.max(0, 100 - scale.zeroPct), pct);
  const clampedNeg = Math.min(Math.max(0, scale.zeroPct), pct);

  return (
    <span className="sh-sup-gtr" aria-hidden>
      <i className="sh-sup-gtr-axis" style={{ left: `${scale.zeroPct.toFixed(2)}%` }} />
      {isPos && (
        <i
          className="sh-sup-gtr-bar"
          data-sign="pos"
          data-soft-flat=""
          style={{
            left: `${scale.zeroPct.toFixed(2)}%`,
            width: `max(4px, ${clampedPos.toFixed(2)}%)`,
          }}
        />
      )}
      {isNeg && (
        <i
          className="sh-sup-gtr-bar"
          data-sign="neg"
          data-soft-flat=""
          style={{
            right: `${(100 - scale.zeroPct).toFixed(2)}%`,
            width: `max(4px, ${clampedNeg.toFixed(2)}%)`,
          }}
        />
      )}
    </span>
  );
}

function handleRowClickForward(event: MouseEvent<HTMLTableRowElement>, href?: string, onClick?: () => void) {
  if (!href && !onClick) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest("a, button")) return;
  const anchor = event.currentTarget.querySelector<HTMLElement>(".sh-sup-row-link");
  if (anchor) {
    anchor.click();
    return;
  }
  onClick?.();
}

/**
 * 5. 组业绩面板（PRD §4.4）。
 * - 四段自上而下：组合计 -> 各组合计（全部负责组且 >=2 组）-> 组员名次（前 8）-> 底部「查看全部」。
 * - 整榜名次未定（provisional）时不写组合计和各组合计，组员名次全写「—」（悬停「名次未定」）。
 * - 某页加载失败时不写组合计；某组没读全时该行写「这个组这次不写：业绩榜有一页加载失败」。
 * - 不写人均、占比、完成率等派生数（DESIGN-CORE 红线 1）。
 */
export function ManagedGroupPerformance({
  status,
  period,
  onPeriodChange,
  asOf,
  publishDelayNotice,
  provisional = false,
  total,
  totalHidden = false,
  totalHiddenTitle = "组合计这次不写",
  totalHiddenReason = "业绩榜有一页加载失败，按榜相加会少算；各组和组员照常",
  onRetryTotal,
  retryingTotal,
  showGroupBreakdown = false,
  groups,
  members,
  totalMemberCount,
  viewAll,
  errorTitle = "组业绩加载失败",
  errorDetail = "其余内容照常显示；重试只重新加载组业绩",
  onRetry,
  retrying,
  emptyTitle = "这个时段还没有组业绩数据",
  emptyDetail = "负责组在这个时段还没有业绩榜记录，切换时段或稍后刷新查看",
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: ManagedGroupPerformanceProps) {
  const periodLabel = PERIOD_LABEL[period];
  const asOfText = formatManagedTime(asOf, "asof");

  const handlePeriodKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onPeriodChange) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const curIdx = PERIOD_OPTIONS.findIndex((p) => p.key === period);
    if (curIdx < 0) return;
    const nextIdx =
      event.key === "ArrowRight"
        ? (curIdx + 1) % PERIOD_OPTIONS.length
        : (curIdx - 1 + PERIOD_OPTIONS.length) % PERIOD_OPTIONS.length;
    onPeriodChange(PERIOD_OPTIONS[nextIdx].key);
  };

  const heading = (
    <div className="sh-hd">
      <h2 className="sh-hd-title">
        <SupportIconTile icon={Trophy} tone="gold" />
        <span>组业绩</span>
      </h2>
      <div className="sh-seg" role="radiogroup" aria-label="统计时段" onKeyDown={handlePeriodKeyDown}>
        {PERIOD_OPTIONS.map((opt) => (
          <button
            key={opt.key}
            type="button"
            role="radio"
            aria-checked={period === opt.key}
            disabled={!onPeriodChange}
            onClick={() => {
              if (period !== opt.key) onPeriodChange?.(opt.key);
            }}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <span className="sh-hd-sub">负责组的业绩榜</span>
      {status !== "loading" && status !== "upgrading" && (publishDelayNotice || asOfText) && (
        <div className="sh-hd-end">
          {publishDelayNotice && (
            <span className="sh-sup-warnchip" title={publishDelayNotice}>
              <AlertTriangle size={12} aria-hidden />
              <span>当前显示上次发布的榜单</span>
            </span>
          )}
          {asOfText && <span className="sh-asof">{asOfText}</span>}
        </div>
      )}
    </div>
  );

  if (status === "loading") {
    return (
      <section
        className={className ? `sh-panel sh-sup-gperf ${className}` : "sh-panel sh-sup-gperf"}
        aria-label="组业绩"
        aria-busy="true"
      >
        {heading}
        <div className="sh-skl" style={{ height: 92 }} />
        <div className="sh-skl" style={{ height: 110 }} />
        <div className="sh-skl" style={{ height: 320 }} />
        <div className="sh-load-row">
          <Loader2 size={14} className="rd-spin" aria-hidden />
          <span>正在加载…</span>
        </div>
      </section>
    );
  }

  if (status === "upgrading") {
    return (
      <section className={className ? `sh-panel sh-sup-gperf ${className}` : "sh-panel sh-sup-gperf"} aria-label="组业绩">
        {heading}
        <SupportBlockMessage
          kind="empty"
          icon={Loader2}
          tone="progress"
          title="数据正在升级"
          detail="升级完成后这里恢复显示，稍后点「刷新」"
          minHeight={180}
        />
        {viewAll && (
          <div className="sh-foot">
            <div className="sh-foot-end">
              <SupportNavLink link={viewAll} />
            </div>
          </div>
        )}
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className={className ? `sh-panel sh-sup-gperf ${className}` : "sh-panel sh-sup-gperf"} aria-label="组业绩">
        {heading}
        <SupportBlockMessage
          kind="error"
          icon={Trophy}
          title={errorTitle}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={200}
        />
      </section>
    );
  }

  if (status === "unavailable") {
    return (
      <section className={className ? `sh-panel sh-sup-gperf ${className}` : "sh-panel sh-sup-gperf"} aria-label="组业绩">
        {heading}
        <SupportBlockMessage
          kind="unavailable"
          icon={Trophy}
          tone="gold"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={180}
        />
      </section>
    );
  }

  if (status === "empty" || (!total && !provisional && !totalHidden && members.length === 0)) {
    return (
      <section className={className ? `sh-panel sh-sup-gperf ${className}` : "sh-panel sh-sup-gperf"} aria-label="组业绩">
        {heading}
        <SupportBlockMessage
          kind="empty"
          icon={Trophy}
          tone="gold"
          title={emptyTitle}
          detail={emptyDetail}
          minHeight={180}
        />
        {viewAll && (
          <div className="sh-foot">
            <div className="sh-foot-end">
              <SupportNavLink link={viewAll} />
            </div>
          </div>
        )}
      </section>
    );
  }

  // ── 1. 组合计 ──
  let heroEl;
  if (provisional) {
    heroEl = (
      <div className="sh-sup-tot-off" role="status">
        <SupportIconTile icon={AlertTriangle} tone="warn" size="default" />
        <div>
          <b className="sh-sup-tot-off-title">这一版名次未定</b>
          <span className="sh-sup-tot-off-sub">名次确定后再写组合计和各组合计；组员仍按业绩额排</span>
        </div>
      </div>
    );
  } else if (totalHidden || !total) {
    heroEl = (
      <div className="sh-sup-tot-off" role="status">
        <SupportIconTile icon={AlertTriangle} tone="warn" size="default" />
        <div>
          <b className="sh-sup-tot-off-title">{totalHiddenTitle}</b>
          <span className="sh-sup-tot-off-sub">{totalHiddenReason}</span>
        </div>
        {onRetryTotal && (
          <button
            type="button"
            className="sh-btn"
            data-size="sm"
            disabled={retryingTotal}
            aria-busy={retryingTotal || undefined}
            onClick={onRetryTotal}
          >
            {retryingTotal ? (
              <Loader2 size={12} className="rd-spin" aria-hidden />
            ) : (
              <RefreshCw size={12} aria-hidden />
            )}
            <span>{retryingTotal ? "重试中…" : "重试"}</span>
          </button>
        )}
      </div>
    );
  } else {
    const netSign = total.netUsdt && total.netUsdt.trim() !== "" ? moneyDisplayParts(total.netUsdt).sign : "";
    const heroSignAttr = netSign === "-" ? "neg" : netSign === "+" ? "pos" : "flat";
    heroEl = (
      <div className="sh-sup-ghero" data-sign={heroSignAttr}>
        <div className="sh-sup-ghero-cell">
          <span className="sh-sup-ghero-k">
            <span>组合计 · 业绩额</span>
            <Explain label="组合计口径说明" content="按榜上客服相加，不参榜的不算" />
          </span>
          <SupportMoney raw={total.netUsdt} size="hero" colorSign unavailableReason={total.netUnavailableReason} />
          <span className="sh-sup-ghero-sub">{periodLabel} · 业绩额 = 客户入金 − 客户提现</span>
        </div>
        <div className="sh-sup-ghero-cell">
          <span className="sh-sup-ghero-k">
            <i className="sh-sup-dot-in" aria-hidden />
            <span>客户入金</span>
          </span>
          <SupportMoney raw={total.depositUsdt} size="kpi" unavailableReason={total.depositUnavailableReason} />
        </div>
        <div className="sh-sup-ghero-cell">
          <span className="sh-sup-ghero-k">
            <i className="sh-sup-dot-out" aria-hidden />
            <span>客户提现</span>
          </span>
          <SupportMoney raw={total.withdrawUsdt} size="kpi" unavailableReason={total.withdrawUnavailableReason} />
        </div>
        <div className="sh-sup-ghero-cell">
          <span className="sh-sup-ghero-k">
            <SupportIconTile icon={Gift} tone="magenta" size="sm" />
            <span>首充人数</span>
          </span>
          <SupportCount
            value={total.firstChargeCount}
            unit="人"
            size="kpi"
            unavailableReason={total.firstChargeUnavailableReason}
          />
        </div>
      </div>
    );
  }

  // ── 2. 各组合计（仅非暂定、全部负责组且 >=2 组时出现） ──
  const sortedGroups: readonly ManagedPerfGroupRow[] =
    !provisional && showGroupBreakdown && groups && groups.length >= 2
      ? [...groups].sort((a, b) => {
          const incA = Boolean(a.incomplete || a.netUsdt === null);
          const incB = Boolean(b.incomplete || b.netUsdt === null);
          if (incA !== incB) return incA ? 1 : -1;
          return compareNetDesc(a.netUsdt, b.netUsdt);
        })
      : [];
  const groupScale = computeBarScale(
    sortedGroups.filter((g) => !g.incomplete && g.netUsdt !== null).map((g) => g.netUsdt),
  );

  // ── 3. 组员名次（按业绩额从高到低露前 8 位） ──
  const sortedMembers: readonly ManagedPerfMemberRow[] = [...members].sort((a, b) =>
    compareNetDesc(a.netUsdt, b.netUsdt),
  );
  const topMembers = sortedMembers.slice(0, 8);
  const fullMemberCount = Math.max(totalMemberCount ?? sortedMembers.length, sortedMembers.length);
  const extraCount = Math.max(0, fullMemberCount - topMembers.length);
  const memberScale = computeBarScale(topMembers.map((m) => m.netUsdt));
  const showRankChange = period === "month";
  const anyMemberClickable = topMembers.some((m) => Boolean(m.href || m.onClick));

  return (
    <section
      className={className ? `sh-panel sh-sup-gperf ${className}` : "sh-panel sh-sup-gperf"}
      aria-label="组业绩"
    >
      {heading}
      {heroEl}

      {sortedGroups.length >= 2 && (
        <div className="sh-sup-gsec">
          <div className="sh-zlab">
            <b className="sh-zlab-title">各组合计</b>
            <span>每组按自己的业绩榜相加，读全了才写</span>
          </div>
          <div className="sh-table-wrap">
            <table className="sh-ftab sh-sup-gtab">
              <colgroup>
                <col />
                <col style={{ width: 300 }} />
                <col style={{ width: 150 }} />
                <col style={{ width: 150 }} />
                <col style={{ width: 150 }} />
                <col style={{ width: 110 }} />
              </colgroup>
              <thead>
                <tr>
                  <th>组</th>
                  <th aria-label="业绩额对比条" />
                  <th data-align="right">业绩额（USDT）</th>
                  <th data-align="right">客户入金（USDT）</th>
                  <th data-align="right">客户提现（USDT）</th>
                  <th data-align="right">首充人数</th>
                </tr>
              </thead>
              <tbody>
                {sortedGroups.map((group) => {
                  const isIncomplete = Boolean(group.incomplete);
                  if (isIncomplete) {
                    const msg = group.incompleteMessage ?? "这个组这次不写：业绩榜有一页加载失败";
                    return (
                      <tr key={group.groupId}>
                        <td>
                          <b className="sh-sup-gname">{group.groupName}</b>
                        </td>
                        <td colSpan={5}>
                          <div className="sh-sup-inc-cell">
                            <span className="sh-nil" title={group.incompleteReason ?? msg}>
                              {msg}
                            </span>
                            {group.onRetry && (
                              <button
                                type="button"
                                className="sh-btn"
                                data-size="sm"
                                disabled={group.retrying}
                                onClick={group.onRetry}
                              >
                                <RefreshCw size={11} aria-hidden />
                                <span>{group.retrying ? "重试中…" : "重试"}</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  }
                  const isInteractive = Boolean(group.href || group.onClick);
                  const nameEl = group.href ? (
                    <Link href={group.href} prefetch={false} className="sh-sup-row-link" onClick={group.onClick}>
                      <b className="sh-sup-gname">{group.groupName}</b>
                    </Link>
                  ) : group.onClick ? (
                    <button type="button" className="sh-sup-row-link" onClick={group.onClick}>
                      <b className="sh-sup-gname">{group.groupName}</b>
                    </button>
                  ) : (
                    <b className="sh-sup-gname">{group.groupName}</b>
                  );
                  const delayTagLabel = group.delay
                    ? /失败|没有发布成功/.test(group.delay)
                      ? "更新失败"
                      : "发布延迟"
                    : null;
                  return (
                    <tr
                      key={group.groupId}
                      data-interactive={isInteractive ? "" : undefined}
                      onClick={(event) => handleRowClickForward(event, group.href, group.onClick)}
                    >
                      <td title={group.asOf ? [group.groupName, `截至 ${group.asOf}`, group.delay].filter(Boolean).join(" · ") : undefined}>
                        <span className="sh-sup-gname-wrap">
                          {nameEl}
                          {delayTagLabel && (
                            <span className="sh-tag" data-tone="warn" title={group.delay}>
                              {delayTagLabel}
                            </span>
                          )}
                        </span>
                      </td>
                      <td>
                        <NetPerfBar raw={group.netUsdt} scale={groupScale} />
                      </td>
                      <td data-align="right">
                        <SupportMoney raw={group.netUsdt} bare unavailableReason="部分组员的业绩额还未确认" />
                      </td>
                      <td data-align="right">
                        <SupportMoney raw={group.depositUsdt} bare unavailableReason="部分组员的客户入金还未确认" />
                      </td>
                      <td data-align="right">
                        <SupportMoney raw={group.withdrawUsdt} bare unavailableReason="部分组员的客户提现还未确认" />
                      </td>
                      <td data-align="right">
                        {group.firstChargeCount === null ? (
                          <span className="sh-nil" title="部分组员的首充人数还未确认">—</span>
                        ) : (
                          `${fmtNum(group.firstChargeCount)} 人`
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {topMembers.length > 0 && (
        <div className="sh-sup-gsec">
          <div className="sh-zlab">
            <b className="sh-zlab-title">组员名次</b>
            <span>
              {periodLabel} · 按业绩额从高到低{anyMemberClickable ? " · 点一行进业绩榜" : ""}
            </span>
          </div>
          <div className="sh-table-wrap">
            <table className="sh-ftab sh-sup-gtab sh-grid-tab">
              <thead>
                <tr
                  style={{
                    gridTemplateColumns: [
                      "68px",
                      ...(showRankChange ? ["86px"] : []),
                      "minmax(160px, 1fr)",
                      "minmax(64px, 190px)",
                      "132px",
                      "136px",
                      "136px",
                      "84px",
                      "84px",
                    ].join(" "),
                  }}
                >
                  <th data-align="center">名次</th>
                  {showRankChange && <th>较昨天</th>}
                  <th>组员</th>
                  <th aria-label="业绩额对比条" />
                  <th data-align="right">业绩额（USDT）</th>
                  <th data-align="right">客户入金（USDT）</th>
                  <th data-align="right">客户提现（USDT）</th>
                  <th data-align="right">首充人数</th>
                  <th data-align="right">新增绑定</th>
                </tr>
              </thead>
              <tbody>
                {topMembers.map((member, idx) => {
                  const isInteractive = Boolean(member.href || member.onClick);
                  const isTopRank =
                    !provisional && !member.rankPending && member.rank !== null && member.rank <= 3;

                  const rankText = provisional
                    ? "—"
                    : member.rankPending
                      ? "待核"
                      : member.rank === null
                        ? "—"
                        : member.tied
                          ? `并列第 ${member.rank}`
                          : String(member.rank);
                  const rankTitle = provisional
                    ? "名次未定"
                    : member.rankPending
                      ? "成绩待核"
                      : undefined;

                  let changeEl;
                  if (provisional) {
                    changeEl = (
                      <span className="sh-sup-rc" title="名次未定">
                        —
                      </span>
                    );
                  } else if (member.rankChange === null || member.rankChange === undefined) {
                    changeEl = (
                      <span className="sh-sup-rc" title={member.rankChangeReason ?? "无昨天基线或口径不可比"}>
                        —
                      </span>
                    );
                  } else if (member.rankChange === "new") {
                    changeEl = <span className="sh-sup-rc">新入榜</span>;
                  } else if (member.rankChange > 0) {
                    changeEl = (
                      <span className="sh-sup-rc" data-dir="up">
                        上升 {fmtNum(member.rankChange)} 名
                      </span>
                    );
                  } else if (member.rankChange < 0) {
                    changeEl = (
                      <span className="sh-sup-rc" data-dir="down">
                        下降 {fmtNum(Math.abs(member.rankChange))} 名
                      </span>
                    );
                  } else {
                    changeEl = <span className="sh-sup-rc">持平</span>;
                  }

                  const memberIdentity = (
                    <>
                      <SupportAvatarBadge
                        name={member.agent.name}
                        toneIndex={member.avatarTone ?? idx}
                        size={26}
                        avatarUrl={member.avatarUrl}
                      />
                      <SupportAgentName agent={member.agent} />
                    </>
                  );

                  const memberCell = member.href ? (
                    <Link href={member.href} prefetch={false} className="sh-sup-row-link" onClick={member.onClick}>
                      {memberIdentity}
                    </Link>
                  ) : member.onClick ? (
                    <button type="button" className="sh-sup-row-link" onClick={member.onClick}>
                      {memberIdentity}
                    </button>
                  ) : (
                    <div className="sh-sup-gm">{memberIdentity}</div>
                  );

                  return (
                    <tr
                      key={member.id}
                      style={{
                        gridTemplateColumns: [
                          "68px",
                          ...(showRankChange ? ["86px"] : []),
                          "minmax(160px, 1fr)",
                          "minmax(64px, 190px)",
                          "132px",
                          "136px",
                          "136px",
                          "84px",
                          "84px",
                        ].join(" "),
                      }}
                      data-interactive={isInteractive ? "" : undefined}
                      onClick={(event) => handleRowClickForward(event, member.href, member.onClick)}
                    >
                      <td
                        data-align="center"
                        className="sh-sup-rk"
                        data-top={isTopRank ? "" : undefined}
                        title={rankTitle}
                      >
                        {rankText}
                      </td>
                      {showRankChange && <td>{changeEl}</td>}
                      <td>{memberCell}</td>
                      <td>
                        <NetPerfBar raw={member.netUsdt} scale={memberScale} />
                      </td>
                      <td data-align="right">
                        <SupportMoney raw={member.netUsdt} bare unavailableReason="业绩额还未确认" />
                      </td>
                      <td data-align="right">
                        <SupportMoney raw={member.depositUsdt} bare unavailableReason="客户入金还未确认" />
                      </td>
                      <td data-align="right">
                        <SupportMoney raw={member.withdrawUsdt} bare unavailableReason="客户提现还未确认" />
                      </td>
                      <td data-align="right">
                        {member.firstChargeCount === null ? (
                          <span className="sh-nil" title="首充人数还未确认">—</span>
                        ) : (
                          `${fmtNum(member.firstChargeCount)} 人`
                        )}
                      </td>
                      <td data-align="right">
                        {member.newBindingsCount === null ? (
                          <span className="sh-nil" title="新增绑定还未确认">—</span>
                        ) : (
                          `${fmtNum(member.newBindingsCount)} 位`
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {(extraCount > 0 || viewAll) && (
        <div className="sh-foot">
          <span className="sh-foot-hint">{extraCount > 0 ? `另 ${fmtNum(extraCount)} 位在业绩榜` : ""}</span>
          <div className="sh-foot-end">
            <SupportNavLink link={viewAll} />
          </div>
        </div>
      )}
    </section>
  );
}
