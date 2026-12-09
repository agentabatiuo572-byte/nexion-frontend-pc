"use client";

/**
 * 列表页分段统计带（照 archetype-list.html .band / .gtab）：
 * - 一张 16px 外卡内铺 2–4 格，去掉方形图标贴片（M-01），用 7px 状态圆点 + 28px 等宽大数 + 1 行说明；
 * - mode="tabs"：分组即统计即筛选入口（role="tablist"，方向键 / Home / End 可走，嵌套的 ? 提示独立可点，不嵌套 button）；
 * - mode="summary"：静态汇总格，可传 href 跨页跳转，或传 onSelect 做页内操作。
 * 颜色、字号、圆角、间距全部走 --rd-* 变量（见 list-band.css）。
 */
import Link from "next/link";
import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { Explain } from "./explain";
import "./list-band.css";

export type BandTone = "warn" | "danger" | "progress" | "done" | "ok" | "all" | "neutral";

export interface ListBandItem {
  key: string;
  label: ReactNode;
  dot?: BandTone;
  tone?: BandTone;
  value: ReactNode;
  unit?: ReactNode;
  valueTitle?: string;
  valueAriaLabel?: string;
  zero?: boolean;
  sub?: ReactNode;
  /** 常驻格内的状态播报文本（始终挂载 role="status"，只换文字，不挂 aria-busy）。 */
  liveStatus?: string;
  explain?: { label: string; content: ReactNode };
  selected?: boolean;
  href?: string;
  onSelect?: () => void;
  openLabel?: string;
  id?: string;
  ariaControls?: string;
}

const ZERO_TEXT = /^[-–—]$|^[+-]?0(?:\.0+)?\s*%?$/;

export function ListBand({
  label,
  ariaLabel,
  mode = "summary",
  items,
  className,
}: {
  label: string;
  ariaLabel?: string;
  mode?: "tabs" | "summary";
  items: readonly ListBandItem[];
  className?: string;
}) {
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const isTabs = mode === "tabs";

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!isTabs || items.length < 2) return;
    let next = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % items.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + items.length) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    if (next < 0) return;
    event.preventDefault();
    items[next]?.onSelect?.();
    buttonRefs.current[next]?.focus();
  };

  return (
    <section className={className ? `rd-panel d-band-panel ${className}` : "rd-panel d-band-panel"} aria-label={label}>
      <div
        className="d-band"
        data-cols={items.length}
        data-mode={mode}
        role={isTabs ? "tablist" : "group"}
        aria-label={ariaLabel ?? label}
      >
        {items.map((item, index) => {
          const isZero = item.zero ?? (typeof item.value === "number" ? item.value === 0 : typeof item.value === "string" && ZERO_TEXT.test(item.value.trim()));
          const isWords = !isZero && typeof item.value === "string" && !/\d/.test(item.value);
          const showUnit = item.unit !== undefined && item.unit !== null && !(typeof item.value === "string" && item.value.trim() === "—");
          const href = isTabs ? undefined : item.href;
          const interactive = Boolean(href || item.onSelect);
          const openLabel = item.openLabel ?? (typeof item.label === "string" ? item.label : undefined);
          const isDash = typeof item.value === "string" && item.value.trim() === "—";
          // 值读不到（「—」）时不显示状态色
          const muted = (t?: BandTone) => isDash && (t === "ok" || t === "done" || t === "warn" || t === "danger") ? "neutral" : t;
          const dot = muted(item.dot);
          const tone = muted(item.tone ?? item.dot) ?? "neutral";
          return (
            <div
              key={item.key}
              className="d-gtab"
              data-item-key={item.key}
              data-cp="stat"
              data-tone={tone}
              data-selected={item.selected ? "" : undefined}
              data-interactive={interactive ? "" : undefined}
            >
              {href ? <Link href={href} prefetch={false} aria-label={openLabel} className="d-gtab-hit" /> : item.onSelect && (
                <button
                  ref={(node) => { buttonRefs.current[index] = node; }}
                  type="button"
                  id={item.id}
                  role={isTabs ? "tab" : undefined}
                  aria-selected={isTabs ? Boolean(item.selected) : undefined}
                  aria-controls={isTabs ? item.ariaControls : undefined}
                  aria-label={openLabel}
                  tabIndex={isTabs ? (item.selected ? 0 : -1) : 0}
                  className="d-gtab-hit"
                  onClick={item.onSelect}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                />
              )}
              <div className="d-gtab-hd">
                {dot && <i className="d-gdot" data-tone={dot} aria-hidden="true" />}
                <span className="d-gtab-name">{item.label}</span>
                {item.explain && (
                  <span className="d-gtab-tip">
                    <Explain label={item.explain.label} content={item.explain.content} side="bottom" align="end" />
                  </span>
                )}
              </div>
              <div
                className="d-gtab-v"
                data-zero={isZero ? "" : undefined}
                data-words={isWords ? "" : undefined}
                data-tone={!isZero && (tone === "danger" || tone === "warn") && !isTabs ? tone : undefined}
                title={item.valueTitle}
                aria-label={item.valueAriaLabel}
              >
                <b>{item.value}</b>
                {showUnit && <>{" "}<span>{item.unit}</span></>}
              </div>
              {item.sub && <div className="d-gtab-s" title={typeof item.sub === "string" ? item.sub : undefined}>{item.sub}</div>}
              {item.liveStatus !== undefined && <span className="rd-sr-only" role="status">{item.liveStatus}</span>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
