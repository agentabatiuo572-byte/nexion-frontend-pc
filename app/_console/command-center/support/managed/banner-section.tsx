"use client";

import "../shared.css";
import "./managed.css";
import { ChevronUp, Hourglass, Loader2, MessageSquare } from "lucide-react";
import { SupportConclusionBanner } from "../banner";
import {
  SupportActionButton,
  SupportAgentName,
  SupportAvatarBadge,
  SupportBlockMessage,
  formatWaitMinutes,
} from "../primitives";
import type { SupportBannerSegment } from "../types";
import { formatManagedTime } from "./header-controls";
import type { ManagedBannerSectionProps, ManagedSevereWaitListProps } from "./types";

/**
 * 严重超时客户展开名单（PRD §4.1）：展开在结论横幅下方，列出名字、专属客服（花名格式一行）、
 * 等待时长与「打开会话」按钮；会话索引时间按 PRD §6 写「读取于 HH:MM」。
 */
export function ManagedSevereWaitList({
  status,
  readAt,
  rows,
  onClose,
  errorTitle = "严重超时名单加载失败",
  errorDetail = "其余内容照常显示；重试只重新加载名单",
  onRetry,
  retrying,
  emptyText = "当前没有严重超时的客户",
  className,
}: ManagedSevereWaitListProps) {
  const timeText = formatManagedTime(readAt, "read");

  return (
    <section
      className={className ? `sh-panel ${className}` : "sh-panel"}
      aria-label="严重超时的客户"
    >
      <div className="sh-sup-sevlist">
        <div className="sh-zlab">
          <b className="sh-zlab-title">严重超时的客户</b>
          <span>{timeText ? `按等了多久排 · 当前 · ${timeText}` : "按等了多久排 · 当前"}</span>
          {onClose && (
            <div className="sh-zlab-end">
              <button type="button" className="sh-btn" data-size="sm" data-variant="ghost" onClick={onClose}>
                <ChevronUp size={13} aria-hidden />
                <span>收起</span>
              </button>
            </div>
          )}
        </div>

        {status === "loading" && (
          <>
            <div className="sh-skl" style={{ height: 42 }} />
            <div className="sh-skl" style={{ height: 42 }} />
            <div className="sh-load-row">
              <Loader2 size={14} className="rd-spin" aria-hidden />
              <span>正在加载…</span>
            </div>
          </>
        )}

        {status === "error" && (
          <SupportBlockMessage
            kind="error"
            icon={Hourglass}
            title={errorTitle}
            detail={errorDetail}
            onRetry={onRetry}
            retrying={retrying}
            minHeight={110}
          />
        )}

        {status === "unavailable" && (
          <SupportBlockMessage
            kind="unavailable"
            icon={Hourglass}
            tone="danger"
            title="暂未开放"
            minHeight={100}
          />
        )}

        {status === "empty" && (
          <SupportBlockMessage
            kind="empty"
            icon={Hourglass}
            tone="ok"
            title={emptyText}
            minHeight={100}
          />
        )}

        {status === "ready" && rows.length === 0 && (
          <SupportBlockMessage
            kind="empty"
            icon={Hourglass}
            tone="ok"
            title={emptyText}
            minHeight={100}
          />
        )}

        {status === "ready" &&
          rows.map((row, idx) => (
            <div key={`${row.customer.customerId}-${idx}`} className="sh-sup-sev-row" data-first={idx === 0 ? "" : undefined}>
              <SupportAvatarBadge
                name={row.customer.name}
                toneIndex={row.customer.avatarTone ?? idx}
                size={26}
                avatarUrl={row.customer.avatarUrl}
              />
              <div className="sh-sup-sev-who">
                {row.onOpenQuickView ? (
                  <button type="button" className="sh-cust-name" onClick={row.onOpenQuickView}>
                    {row.customer.name}
                  </button>
                ) : (
                  <span className="sh-cust-name">{row.customer.name}</span>
                )}
                {row.customer.code !== row.customer.name && <span className="sh-code" title={row.customer.code}>{row.customer.code}</span>}
              </div>
              <div className="sh-sup-sev-ag">
                <span className="sh-sup-sev-ag-k">专属客服</span>
                <SupportAgentName agent={row.advisor} singleLine unavailableReason="专属客服姓名未同步" />
              </div>
              <span className="sh-sup-wait" data-tone="danger">
                <Hourglass size={12} aria-hidden />
                <span>{formatWaitMinutes(row.waitMinutes)}</span>
              </span>
              <SupportActionButton
                action={row.sessionAction}
                defaultSize="sm"
                icon={<MessageSquare size={12} aria-hidden />}
              />
            </div>
          ))}
      </div>
    </section>
  );
}

/**
 * 2. 主管结论横幅与严重超时展开名单（PRD §4.1）。
 * 底层直接复用 ui-shared 的 SupportConclusionBanner；文案中不写人数（DP-61，人数见下方「现在」），
 * 阈值比较文案用「已达」与 >= 一致（ST-67）；动作全由 props 控制（OP-133）。
 */
export function ManagedBannerSection({
  loading = false,
  sessionFailure,
  unassignedAlert,
  groupSevereAlert,
  selfSevereAlert,
  sub = "负责组会话按客户去重 · 人数见下方「现在」",
  subTitle = "按负责组的全部会话算，一位客户只算一次；人数看下面的「现在」",
  severeList,
  className,
}: ManagedBannerSectionProps) {
  if (loading) return null;

  if (sessionFailure) {
    return (
      <div className={className ? `sh-sup-banner-wrap ${className}` : "sh-sup-banner-wrap"}>
        <SupportConclusionBanner
          tone="warn"
          headline={sessionFailure.headline ?? "会话加载失败，现在不能确定有没有客户在等"}
          action={sessionFailure.action}
        />
      </div>
    );
  }

  const segments: SupportBannerSegment[] = [];

  if (unassignedAlert) {
    segments.push({
      id: "unassigned",
      text: `无人接待已达 ${unassignedAlert.thresholdMinutes} 分钟提醒`,
      action: unassignedAlert.action
        ? { variant: "danger", ...unassignedAlert.action }
        : undefined,
    });
  }

  if (groupSevereAlert) {
    segments.push({
      id: "group-severe",
      text: `组内有客户等回复已达 ${groupSevereAlert.thresholdMinutes} 分钟`,
      action: groupSevereAlert.action
        ? {
            variant: "secondary",
            expanded: groupSevereAlert.expanded,
            ...groupSevereAlert.action,
          }
        : undefined,
    });
  }

  if (selfSevereAlert) {
    segments.push({
      id: "self-severe",
      text: "你本人也有客户严重超时",
      action: selfSevereAlert.action
        ? { variant: "secondary", ...selfSevereAlert.action }
        : undefined,
    });
  }

  const showSevereList = Boolean(severeList && severeList.open);

  if (segments.length === 0 && !showSevereList) return null;

  return (
    <div className={className ? `sh-sup-banner-wrap ${className}` : "sh-sup-banner-wrap"}>
      {segments.length > 0 && (
        <SupportConclusionBanner
          tone="danger"
          segments={segments}
          sub={sub}
          subTitle={subTitle}
        />
      )}
      {showSevereList && severeList && (
        <ManagedSevereWaitList
          status={severeList.status}
          readAt={severeList.readAt}
          rows={severeList.rows}
          onClose={severeList.onClose}
          errorTitle={severeList.errorTitle}
          errorDetail={severeList.errorDetail}
          onRetry={severeList.onRetry}
          retrying={severeList.retrying}
          emptyText={severeList.emptyText}
          className={severeList.className}
        />
      )}
    </div>
  );
}
