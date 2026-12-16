"use client";

import { Fragment } from "react";
import type { SupportCardsSectionProps, SupportExtraOpsSlotProps } from "./types";

/**
 * 常开卡片区容器（PRD §3.8 本人 2/3 卡、§4.6 兼任主管 1 卡）。
 * 自动过滤空槽位并按实际卡片数量自适应 1 / 2 / 3 列；卡片内容由 ui-personal / ui-sup 填入。
 */
export function SupportCardsSection({ cards, ariaLabel = "常开卡片", className }: SupportCardsSectionProps) {
  const visible = cards.filter((card) => card !== null && card !== undefined && card !== false);
  if (visible.length === 0) return null;
  const cols = visible.length === 1 ? "1" : visible.length === 2 ? "2" : undefined;

  return (
    <section
      className={className ? `sh-cards-grid ${className}` : "sh-cards-grid"}
      data-cols={cols}
      aria-label={ariaLabel}
    >
      {visible.map((card, idx) => (
        <Fragment key={idx}>{card}</Fragment>
      ))}
    </section>
  );
}

/**
 * 账号另有的运营块槽位（PRD §2.2）：放在常开卡片区下方，由 impl-core 注入 A6 单独授予的运营读权块。
 * 无内容时不渲染占位，保持页面紧凑。
 */
export function SupportExtraOpsSlot({
  title,
  ariaLabel = "其他运营数据",
  children,
  className,
}: SupportExtraOpsSlotProps) {
  if (children === null || children === undefined || children === false) return null;
  return (
    <section className={className ? `sh-extra-ops ${className}` : "sh-extra-ops"} aria-label={ariaLabel}>
      {title && <div className="sh-tier-divider">{title}</div>}
      {children}
    </section>
  );
}
