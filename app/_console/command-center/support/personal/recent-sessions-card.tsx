"use client";

import "./personal.css";
import Link from "next/link";
import { MessageSquare } from "lucide-react";
import { fmtNum } from "@/lib/format";
import {
  SupportAvatarBadge,
  SupportBlockMessage,
  SupportIconTile,
  SupportInlineNote,
  SupportListTimeText,
  SupportNavLink,
} from "../primitives";
import type { PersonalRecentSessionsCardProps } from "./types";

/**
 * 常开卡片 · 最近会话（PRD §3.8）。
 * 会话类数据无后端数据时间，按 PRD §6 写「读取于 HH:MM」，不写「截至」；
 * 点行直接进对应会话（不开客户速览），无 href/onClick 时只显示（OP-133）。
 */
export function PersonalRecentSessionsCard({
  status,
  title = "最近会话",
  readAt,
  viewAllLink,
  items,
  staleMessage,
  emptyText = "暂无最近会话，可从「我的客户」发起会话",
  onRetry,
  retrying,
  errorTitle = "最近会话加载失败",
  errorDetail = "最近会话暂无法同步，请稍后重试",
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: PersonalRecentSessionsCardProps) {
  const showReadAt = status === "ready" || status === "empty";

  const header = (
    <div className="sh-hd">
      <h2 className="sh-hd-title">
        <SupportIconTile icon={MessageSquare} tone="progress" />
        <span>{title}</span>
      </h2>
      <div className="sh-hd-end">
        {showReadAt && readAt && <span className="sh-asof">读取于 {readAt}</span>}
        <SupportNavLink link={viewAllLink} />
      </div>
    </div>
  );

  if (status === "loading") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title} aria-busy="true">
        {header}
        <div className="sh-skl" style={{ height: 200 }} />
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        <SupportBlockMessage
          kind="error"
          icon={MessageSquare}
          title={errorTitle}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={180}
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
          icon={MessageSquare}
          tone="progress"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={180}
        />
      </section>
    );
  }

  const staleNote = staleMessage ? (
    <SupportInlineNote
      tone="warn"
      message={staleMessage}
      onRetry={onRetry}
      retrying={retrying}
    />
  ) : null;

  const visible = items.slice(0, 5);
  if (status === "empty" || visible.length === 0) {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        {staleNote}
        <SupportBlockMessage
          kind="empty"
          icon={MessageSquare}
          tone="progress"
          title={emptyText}
          minHeight={180}
        />
      </section>
    );
  }

  return (
    <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
      {header}
      {staleNote}
      <div className="shp-rc">
        {visible.map((item) => {
          const preview =
            item.lastMessageKind === "IMAGE"
              ? "[图片]"
              : item.previewStatus === "loading"
                ? ""
                : item.previewStatus === "error"
                  ? "消息预览加载失败"
                  : item.lastMessagePreview?.trim() || "暂无消息预览";
          const inner = (
            <>
              <SupportAvatarBadge
                name={item.customerName}
                toneIndex={item.avatarTone ?? 0}
                size={30}
                avatarUrl={item.avatarUrl}
              />
              <div className="shp-rc-main">
                <span className="shp-rc-name">
                  <span>{item.customerName}</span>
                  {item.isRobot && (
                    <span className="sh-tag" data-tone="neutral">
                      机器人
                    </span>
                  )}
                </span>
                <span className="shp-rc-msg" data-user-content="" title={preview || undefined}>
                  {preview}
                </span>
              </div>
              <div className="shp-rc-right">
                <SupportListTimeText value={item.lastTime} />
                {Boolean(item.unreadCount && item.unreadCount > 0) && (
                  <span className="shp-unread">{fmtNum(item.unreadCount!)} 条未读</span>
                )}
              </div>
            </>
          );

          if (item.href) {
            return (
              <Link
                key={item.conversationNo}
                href={item.href}
                prefetch={false}
                className="shp-rc-row"
                onClick={item.onClick}
              >
                {inner}
              </Link>
            );
          }
          if (item.onClick) {
            return (
              <button
                key={item.conversationNo}
                type="button"
                className="shp-rc-row"
                onClick={item.onClick}
              >
                {inner}
              </button>
            );
          }
          return (
            <div key={item.conversationNo} className="shp-rc-row">
              {inner}
            </div>
          );
        })}
      </div>
    </section>
  );
}
