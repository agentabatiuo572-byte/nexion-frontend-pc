"use client";

import "./personal.css";
import { useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, Copy, Loader2, Search } from "lucide-react";
import { Explain } from "@/app/components/rd";
import { fmtNum } from "@/lib/format";
import {
  SupportActionButton,
  SupportBlockMessage,
  SupportIconTile,
  SupportListTimeText,
} from "../primitives";
import type { PersonalRecoveryPanelProps } from "./types";

const DEFAULT_EXPLAIN =
  "这些操作发出后没收到明确结果，可能已经生效。查到结果前，同一项不能再提交。邀请码、头像在下方「我的名片」核对；维护调整、支付安全、群发到「我的客户」对应位置核对。";

/**
 * 页头下的结果未知面板（PRD §3.1 第 3 项）。
 * 只列当前账号自己的未决个人操作（维护调整、邀请码、头像含草稿、支付安全、群发）；
 * 每行支持展开平铺的「技术信息（操作编号 + 复制）」，不嵌套第三层卡片（VS-72）。
 */
export function PersonalRecoveryPanel({
  status = "ready",
  title,
  subtitle,
  explain = DEFAULT_EXPLAIN,
  timeZoneLabel,
  items,
  defaultVisibleCount,
  onRetry,
  retrying,
  errorTitle = "待核对操作加载失败",
  errorDetail = "其余内容照常显示；重试只重新加载待核对操作记录",
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: PersonalRecoveryPanelProps) {
  const [expandedTech, setExpandedTech] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  if (status === "empty" || (status === "ready" && items.length === 0)) {
    return null;
  }

  const allPendingCheck = items.length > 0 && items.every((item) => item.tagLabel === "待核对");
  const hasMixed =
    items.some((item) => item.tagLabel === "待核对") &&
    items.some((item) => item.tagLabel !== "待核对");
  const resolvedTitle = title ?? `${fmtNum(items.length)} 项操作结果未知`;
  const resolvedSubtitle =
    subtitle ??
    (allPendingCheck
      ? "请刷新核对最新结果"
      : hasMixed
        ? "先核对或查询原操作，再决定要不要重做"
        : "先查询原操作，再决定要不要重做");
  const resolvedAriaLabel = allPendingCheck ? "待核对操作" : "结果未知";

  const header = (
    <div className="sh-hd">
      <h2 className="sh-hd-title">
        <SupportIconTile icon={AlertTriangle} tone="warn" />
        <span>{resolvedTitle}</span>
      </h2>
      <Explain label={allPendingCheck ? "待核对操作怎么处理" : "结果未知怎么处理"} content={explain} />
      {resolvedSubtitle && <span className="sh-hd-sub">{resolvedSubtitle}</span>}
      <div className="sh-hd-end">
        {timeZoneLabel && <span className="sh-asof">时间为{timeZoneLabel}</span>}
      </div>
    </div>
  );

  if (status === "loading") {
    return (
      <section className={className ? `shp-recov ${className}` : "shp-recov"} aria-label="结果未知" aria-busy="true">
        {header}
        <div className="sh-skl" style={{ height: 52 }} />
        <div className="sh-load-row">
          <Loader2 size={14} className="rd-spin" aria-hidden />
          <span>正在加载…</span>
        </div>
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className={className ? `shp-recov ${className}` : "shp-recov"} aria-label="结果未知">
        {header}
        <SupportBlockMessage
          kind="error"
          icon={AlertTriangle}
          title={errorTitle}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={110}
        />
      </section>
    );
  }

  if (status === "unavailable") {
    return (
      <section className={className ? `shp-recov ${className}` : "shp-recov"} aria-label="结果未知">
        {header}
        <SupportBlockMessage
          kind="unavailable"
          icon={AlertTriangle}
          tone="warn"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={110}
        />
      </section>
    );
  }

  const hasCollapse = Boolean(defaultVisibleCount && items.length > defaultVisibleCount);
  const visibleItems =
    hasCollapse && !showAll ? items.slice(0, defaultVisibleCount) : items;

  const toggleTech = (id: string) => {
    setExpandedTech((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopy = async (id: string, key: string, onCopy?: (k: string) => void) => {
    try {
      if (onCopy) await onCopy(key);
      else await navigator.clipboard.writeText(key);
    } catch { setCopyFailed(id); setCopiedId(null); return; }
    setCopyFailed(null);
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === id ? null : cur));
    }, 1500);
  };

  return (
    <section className={className ? `shp-recov ${className}` : "shp-recov"} aria-label={resolvedAriaLabel}>
      {header}
      <div className="shp-recov-list">
        {visibleItems.map((item) => {
          const isTechOpen = Boolean(expandedTech[item.id]);
          return (
            <div key={item.id} className="shp-recov-row">
              <div className="shp-recov-main">
                <span className="sh-tag" data-tone={item.tagTone ?? "warn"}>
                  {item.tagLabel ?? "结果未知"}
                </span>

                <div className="shp-recov-info">
                  <span className="shp-recov-title">
                    <span>{item.title}</span>
                    <span className="shp-recov-time"><SupportListTimeText value={item.submittedAt} /> 发出</span>
                  </span>
                  <span className="shp-recov-detail">{item.detail}</span>
                  {item.checkMessage && (
                    <span className="shp-recov-check" role="status">
                      {item.checkMessage}
                    </span>
                  )}
                </div>

                <div className="shp-recov-acts">
                  {item.commandKey && (
                    <button
                      type="button"
                      className="sh-btn"
                      data-size="sm"
                      data-variant="ghost"
                      aria-expanded={isTechOpen}
                      onClick={() => toggleTech(item.id)}
                    >
                      <span>技术信息</span>
                      {isTechOpen ? <ChevronUp size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
                    </button>
                  )}
                  <SupportActionButton action={item.secondaryAction} defaultSize="sm" />
                  <SupportActionButton
                    action={item.action}
                    defaultSize="sm"
                    defaultChevron={item.actionKind === "query" ? "none" : "right"}
                    icon={item.actionKind === "query" ? <Search size={13} aria-hidden /> : undefined}
                  />
                </div>
              </div>

              {item.commandKey && isTechOpen && (
                <div className="shp-recov-tech">
                  <span className="shp-recov-tech-val">
                    <span>操作编号</span>
                    <code>{item.commandKey}</code>
                  </span>
                  <button
                    type="button"
                    className="sh-btn"
                    data-size="sm"
                    data-variant="ghost"
                    aria-label="复制操作编号"
                    onClick={() => handleCopy(item.id, item.commandKey!, item.onCopyCommandKey)}
                  >
                    <Copy size={12} aria-hidden />
                    <span>{copiedId === item.id ? "已复制" : "复制"}</span>
                  </button>
                  {copyFailed === item.id && (
                    <span className="shp-recov-tech-err" role="alert">
                      自动复制失败，请手动选择操作编号复制。
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {hasCollapse && (
        <div className="sh-foot">
          <div className="sh-foot-end">
            <button
              type="button"
              className="sh-btn"
              data-size="sm"
              data-variant="ghost"
              onClick={() => setShowAll((prev) => !prev)}
            >
              <span>{showAll ? `只看前 ${defaultVisibleCount} 条` : `展开全部 ${fmtNum(items.length)} 条`}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
