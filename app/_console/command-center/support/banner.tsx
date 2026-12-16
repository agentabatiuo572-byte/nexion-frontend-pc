"use client";

import { AlertTriangle, Hourglass, RefreshCw } from "lucide-react";
import { SupportActionButton } from "./primitives";
import type { SupportConclusionBannerProps } from "./types";

/**
 * 客服版今日概览共用结论横幅（PRD §3.2 本人 / §4.1 主管）。
 * 一行细横幅，仅在出问题时出现；文案、条件段和动作全由 props 传入，不内置角色或权限判断。
 */
export function SupportConclusionBanner({
  tone,
  headline,
  segments,
  sub,
  subTitle,
  action,
  className,
}: SupportConclusionBannerProps) {
  const hasSegments = Boolean(segments && segments.length > 0);
  if (!headline && !hasSegments) return null;

  const isWarn = tone === "warn";
  const LeadIcon = isWarn ? AlertTriangle : Hourglass;

  return (
    <div
      className={className ? `sh-banner ${className}` : "sh-banner"}
      data-tone={tone}
      data-multi={hasSegments ? "" : undefined}
      role="alert"
    >
      <LeadIcon size={15} strokeWidth={2} aria-hidden />
      {hasSegments ? (
        <div className="sh-banner-segs">
          {segments!.map((seg) => (
            <div key={seg.id} className="sh-bseg">
              <i className="sh-bseg-dot" aria-hidden />
              <b className="sh-banner-lead">{seg.text}</b>
              <SupportActionButton
                action={seg.action}
                defaultSize="sm"
                defaultChevron={
                  seg.action?.expanded === true
                    ? "up"
                    : seg.action?.expanded === false
                      ? "down"
                      : "right"
                }
              />
            </div>
          ))}
        </div>
      ) : (
        <b className="sh-banner-lead">{headline}</b>
      )}
      {sub && (
        <span className="sh-banner-sub" title={subTitle ?? sub}>
          {sub}
        </span>
      )}
      {!hasSegments && action && (
        <div className="sh-banner-end">
          <SupportActionButton
            action={action}
            defaultSize="sm"
            defaultChevron={isWarn ? "none" : "right"}
            icon={isWarn ? <RefreshCw size={12} aria-hidden /> : undefined}
          />
        </div>
      )}
    </div>
  );
}
