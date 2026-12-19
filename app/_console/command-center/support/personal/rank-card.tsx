"use client";

import "./personal.css";
import { useSyncExternalStore } from "react";
import { AlertTriangle, Loader2, Trophy } from "lucide-react";
import { businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";
import { PERFORMANCE_UPDATE_NOTE } from "@/lib/admin/support-freshness";
import { fmtNum } from "@/lib/format";
import {
  SupportBlockMessage,
  SupportIconTile,
  SupportMoney,
  SupportNavLink,
} from "../primitives";
import type { PersonalRankCardProps, PersonalRankMovement } from "./types";

const MAX_LADDER_SLOTS = 40;

function formatMovement(movement: PersonalRankMovement): string {
  if (movement.direction === "up") {
    return movement.places ? `较昨天上升 ${fmtNum(movement.places)} 名` : "较昨天上升";
  }
  if (movement.direction === "down") {
    return movement.places ? `较昨天下降 ${fmtNum(movement.places)} 名` : "较昨天下降";
  }
  if (movement.direction === "new") return "新入榜";
  return "较昨天持平";
}

function mapSlot(rank: number, total: number, slotCount: number): number {
  if (total <= slotCount) return rank;
  const ratio = (rank - 1) / Math.max(1, total - 1);
  return Math.min(slotCount, Math.max(1, Math.round(ratio * (slotCount - 1)) + 1));
}

/**
 * 本月名次（PRD §3.4）。
 * 按任务书要求：把发布时刻说明并入块头「截至 HH:MM」悬停提示，不再单独放问号图标（保证全屏问号 ≤ 4）；
 * 整榜暂定时名次写「—」，不画位置条；名次条「我」格带 data-soft-flat（VS-46）。
 */
export function PersonalRankCard({
  status,
  title = "本月名次",
  boardTag = "业绩额 · 全员",
  asOf,
  publishedAt,
  timeZoneLabel,
  publishStatus = "fresh",
  publishDetail,
  provisional = false,
  provisionalDetail = "这一版有数据没核完，暂不排名次；已核完的业绩照常显示",
  rank,
  isTied = false,
  totalCandidates,
  movement,
  gapToHigherUsdt,
  gapStatus = "ready",
  gapReason,
  firstNote = "本月业绩额最高，保持住",
  firstPaymentBoardRank,
  customersBoardRank,
  leaderboardLink,
  onRetry,
  retrying,
  errorTitle = "本月名次加载失败",
  errorDetail = "其余内容照常显示；重试只重新加载本月名次",
  unrankedTitle = "本月还没有名次",
  unrankedDetail = "参榜要有客服资格，兼任客服的主管也算",
  emptyTitle = "暂无名次数据",
  emptyDetail,
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: PersonalRankCardProps) {
  const zone = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const resolvedZoneLabel = timeZoneLabel ?? zone.label;
  const showAsOf = status !== "loading" && status !== "upgrading" && Boolean(asOf);
  const publishHover = `${PERFORMANCE_UPDATE_NOTE}名次以最近发布的业绩榜为准。`
    + (publishedAt ? `这一版 ${publishedAt} 发布（${resolvedZoneLabel}）` : "");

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
        <SupportIconTile icon={Trophy} tone="gold" />
        <span>{title}</span>
      </h2>
      {boardTag && <span className="sh-soon">{boardTag}</span>}
      <div className="sh-hd-end">
        {showDelay && (
          <span className="shp-warnchip" title={delayTip}>
            <AlertTriangle size={12} aria-hidden />
            <span>当前显示上次发布的榜单</span>
          </span>
        )}
        {showAsOf && (
          <span className="sh-asof shp-asof-tip" title={publishHover} tabIndex={0}>
            截至 {asOf}
          </span>
        )}
      </div>
    </div>
  );

  const showSubBoards = status === "ready";
  const footer = (showSubBoards || leaderboardLink) && (
    <div className="sh-foot">
      {showSubBoards && (
        <div className="shp-boards">
          <span className="shp-bchip">
            首充人数榜{" "}
            <b title={provisional && !firstPaymentBoardRank ? "名次未定" : undefined}>
              {firstPaymentBoardRank ?? "—"}
            </b>
          </span>
          <span className="shp-bchip">
            当前绑定客户榜{" "}
            <b title={provisional && !customersBoardRank ? "名次未定" : undefined}>
              {customersBoardRank ?? "—"}
            </b>
          </span>
        </div>
      )}
      <div className="sh-foot-end">
        <SupportNavLink link={leaderboardLink} />
      </div>
    </div>
  );

  if (status === "loading") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title} aria-busy="true">
        {header}
        <div className="sh-skl" style={{ height: 72 }} />
        <div className="sh-skl" style={{ height: 40 }} />
        <div className="sh-load-row">
          <Loader2 size={14} className="rd-spin" aria-hidden />
          <span>正在加载…</span>
        </div>
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        <SupportBlockMessage
          kind="error"
          icon={Trophy}
          title={errorTitle}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={132}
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
          icon={Trophy}
          tone="gold"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={132}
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
          detail="升级完成后这里恢复显示，稍后点「刷新」"
          minHeight={132}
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
          icon={Trophy}
          tone="gold"
          title={unrankedTitle}
          detail={unrankedDetail}
          minHeight={132}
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
          icon={Trophy}
          tone="gold"
          title={emptyTitle}
          detail={emptyDetail}
          minHeight={132}
        />
        {footer}
      </section>
    );
  }

  const isProvisionalOrUnconfirmed = provisional || rank === null;
  const isFirst = !isProvisionalOrUnconfirmed && rank === 1;

  // Build position ladder only when rank & candidate total are confirmed.
  const canShowLadder =
    !isProvisionalOrUnconfirmed &&
    rank !== null &&
    totalCandidates !== null &&
    totalCandidates !== undefined &&
    totalCandidates > 0 &&
    rank >= 1 &&
    rank <= totalCandidates;

  const slotCount = canShowLadder ? Math.min(totalCandidates!, MAX_LADDER_SLOTS) : 0;
  const meSlot = canShowLadder ? mapSlot(rank!, totalCandidates!, slotCount) : null;
  let yesterdayRank: number | null = null;
  if (canShowLadder && movement && movement.places && movement.places > 0) {
    const candidate =
      movement.direction === "up"
        ? rank! + movement.places
        : movement.direction === "down"
          ? rank! - movement.places
          : null;
    if (candidate !== null && candidate >= 1 && candidate <= totalCandidates!) {
      yesterdayRank = candidate;
    }
  }
  const yesterdaySlot =
    canShowLadder && yesterdayRank !== null
      ? mapSlot(yesterdayRank, totalCandidates!, slotCount)
      : null;

  return (
    <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
      {header}

      <div className="shp-rank-top">
        <div className="shp-rk">
          {isProvisionalOrUnconfirmed ? (
            <>
              <div className="shp-rk-n">
                <span className="shp-rk-big" data-nil="" title="名次未定">
                  —
                </span>
                {totalCandidates !== null && totalCandidates !== undefined ? (
                  <span className="shp-rk-of">/ 共 {fmtNum(totalCandidates)} 人</span>
                ) : (
                  <span className="shp-rk-of">参榜名单待核</span>
                )}
              </div>
              <span className="sh-tag" data-tone="warn" style={{ alignSelf: "flex-start" }}>
                名次未定
              </span>
            </>
          ) : (
            <>
              <div className="shp-rk-n">
                <span className="shp-rk-pre">{isTied ? "并列第" : "第"}</span>
                <span className="shp-rk-big">{fmtNum(rank!)}</span>
                {totalCandidates !== null && totalCandidates !== undefined && (
                  <span className="shp-rk-of">/ 共 {fmtNum(totalCandidates)} 人</span>
                )}
              </div>
              {movement && (
                <span className="shp-rk-move" data-dir={movement.direction}>
                  {formatMovement(movement)}
                </span>
              )}
            </>
          )}
        </div>

        <div className="shp-gap" data-neutral={isProvisionalOrUnconfirmed ? "" : undefined}>
          {isProvisionalOrUnconfirmed ? (
            <>
              <span className="shp-gap-k">这一版名次未定</span>
              <span className="shp-gap-note">{provisionalDetail}</span>
            </>
          ) : isFirst ? (
            <>
              <span className="shp-gap-k">{isTied ? "你并列第 1 名" : "你是第 1 名"}</span>
              <span className="shp-gap-note">{firstNote}</span>
            </>
          ) : gapStatus === "pending" ? (
            <>
              <span className="shp-gap-k">距上一档</span>
              <span className="sh-nil-val" title={gapReason ?? "成绩还在汇总"}>
                待核
              </span>
              <span className="shp-gap-note">和上一档比</span>
            </>
          ) : (
            <>
              <span className="shp-gap-k">距上一档</span>
              <SupportMoney
                raw={gapToHigherUsdt}
                unit="USDT"
                size="title"
                unavailableReason={gapReason ?? "暂无法计算距上一档"}
              />
              <span className="shp-gap-note">和上一档比</span>
            </>
          )}
        </div>
      </div>

      {canShowLadder && meSlot !== null && (
        <div className="shp-ladder-wrap">
          <div className="shp-ladder" role="img" aria-label={`名次位置：共 ${fmtNum(totalCandidates!)} 人中排第 ${fmtNum(rank!)}`}>
            {Array.from({ length: slotCount }, (_, idx) => {
              const pos = idx + 1;
              const isMe = pos === meSlot;
              const isWas = !isMe && yesterdaySlot !== null && pos === yesterdaySlot;
              const isAhead = !isMe && !isWas && pos < meSlot;
              const kind = isMe ? "me" : isWas ? "was" : isAhead ? "ahead" : undefined;
              return (
                <i
                  key={pos}
                  className="shp-lad"
                  data-kind={kind}
                  data-soft-flat={isMe ? "" : undefined}
                  title={isMe ? "我的名次" : isWas ? "昨天名次" : undefined}
                  aria-hidden
                />
              );
            })}
          </div>
          <div className="shp-lad-ax">
            <span>第 1</span>
            <span className="shp-lad-lg">
              <i className="shp-lad-k" data-kind="me" aria-hidden />
              <span>我</span>
              {yesterdaySlot !== null && yesterdaySlot !== meSlot && (
                <>
                  <i className="shp-lad-k" data-kind="was" aria-hidden />
                  <span>昨天</span>
                </>
              )}
            </span>
            <span>第 {fmtNum(totalCandidates!)}</span>
          </div>
        </div>
      )}

      {footer}
    </section>
  );
}
