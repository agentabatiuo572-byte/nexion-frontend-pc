"use client";

/**
 * 列表页分段统计带（照 archetype-list.html .band / .gtab）：
 * - 一张 16px 外卡内铺 2–4 格，去掉方形图标贴片（M-01），用 7px 状态圆点 + 28px 等宽大数 + 1 行说明；
 * - mode="tabs"：分组即统计即筛选入口（role="tablist"，方向键 / Home / End 可走，嵌套的 ? 提示独立可点，不嵌套 button）；
 * - mode="filter"：互斥状态筛选带（role="radiogroup" / role="radio" / aria-checked，支持全不选，方向键按 nextTabValue 移动并选中，再点或空格已选格清空）；
 * - mode="summary"：静态汇总格，可传 href 跨页跳转，或传 onSelect 做页内操作。
 * 颜色、字号、圆角、间距全部走 --rd-* 变量（见 list-band.css）。
 */
import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { nextTabValue } from "@/app/components/kit/tab-group-keyboard";
import { Explain } from "./explain";
import "./list-band.css";

export type BandTone = "warn" | "danger" | "progress" | "done" | "ok" | "all" | "neutral";
export type ListBandMode = "tabs" | "summary" | "filter";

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
  /** 常驻浅红底警示（如「生成失败 > 0」）：未选中时也保持浅红底，与当前选中区分开；值为 0 或「—」时自动静默。 */
  alert?: boolean;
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
  value,
  onChange,
  filterAnnouncement,
  items,
  className,
}: {
  label: string;
  ariaLabel?: string;
  mode?: ListBandMode;
  /** 可选受控当前选中键（主要用于 mode="filter"，null / undefined 表示全不选）。 */
  value?: string | null;
  /** mode="filter" 下点击未选格传入该格 key、再点已选格传入 null。若格本身传了 onSelect 则优先调用格的 onSelect。 */
  onChange?: (next: string | null) => void;
  /** mode="filter" 切换选择态时的读屏播报文本覆盖。 */
  filterAnnouncement?: (item: ListBandItem, selected: boolean) => string;
  items: readonly ListBandItem[];
  className?: string;
}) {
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const isTabs = mode === "tabs";
  const isFilter = mode === "filter";
  const selectedItem = isFilter
    ? (items.find((item) => Boolean(item.selected ?? (value !== undefined && value !== null && value === item.key))) ?? null)
    : null;
  const selectedKey = selectedItem?.key ?? null;
  const hasAnySelected = selectedKey !== null;
  const filterKeys = isFilter ? items.filter((item) => Boolean(item.onSelect || onChange)).map((item) => item.key) : [];
  const firstFilterIndex = isFilter ? items.findIndex((item) => Boolean(item.onSelect || onChange)) : -1;

  const selectedItemRef = useRef(selectedItem);
  selectedItemRef.current = selectedItem;
  const filterAnnouncementRef = useRef(filterAnnouncement);
  filterAnnouncementRef.current = filterAnnouncement;
  const prevSelectedRef = useRef<{ key: string | null; item: ListBandItem | null } | null>(null);

  useEffect(() => {
    if (!isFilter) {
      prevSelectedRef.current = null;
      setAnnouncement("");
      return;
    }
    const currentItem = selectedItemRef.current;
    const prev = prevSelectedRef.current;
    prevSelectedRef.current = { key: selectedKey, item: currentItem };
    if (!prev || prev.key === selectedKey) return;
    if (currentItem) {
      const labelText = typeof currentItem.label === "string" ? currentItem.label : currentItem.key;
      setAnnouncement(filterAnnouncementRef.current?.(currentItem, true) ?? `已按「${labelText}」筛选`);
    } else if (prev.item) {
      const prevLabelText = typeof prev.item.label === "string" ? prev.item.label : prev.item.key;
      setAnnouncement(filterAnnouncementRef.current?.(prev.item, false) ?? `已取消「${prevLabelText}」筛选`);
    } else {
      setAnnouncement("");
    }
  }, [isFilter, selectedKey]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (isTabs) {
      if (items.length < 2) return;
      let next = -1;
      if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % items.length;
      else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + items.length) % items.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = items.length - 1;
      if (next < 0) return;
      event.preventDefault();
      items[next]?.onSelect?.();
      buttonRefs.current[next]?.focus();
      return;
    }
    if (!isFilter || filterKeys.length < 2) return;
    const currentKey = items[index]?.key;
    if (currentKey === undefined) return;
    const nextKey = nextTabValue(filterKeys, currentKey, event.key);
    if (nextKey === null) return;
    event.preventDefault();
    const nextIndex = items.findIndex((item) => item.key === nextKey);
    if (nextIndex < 0) return;
    const nextItem = items[nextIndex];
    const nextAlreadySelected = Boolean(nextItem.selected ?? (value !== undefined && value !== null && value === nextItem.key));
    if (!nextAlreadySelected) {
      if (nextItem.onSelect) nextItem.onSelect();
      else onChange?.(nextItem.key);
    }
    buttonRefs.current[nextIndex]?.focus();
  };

  return (
    <section className={className ? `rd-panel d-band-panel ${className}` : "rd-panel d-band-panel"} aria-label={label}>
      <div
        className="d-band"
        data-cols={items.length}
        data-mode={mode}
        role={isTabs ? "tablist" : isFilter ? "radiogroup" : "group"}
        aria-label={ariaLabel ?? label}
      >
        {items.map((item, index) => {
          const isZero = item.zero ?? (typeof item.value === "number" ? item.value === 0 : typeof item.value === "string" && ZERO_TEXT.test(item.value.trim()));
          const isWords = !isZero && typeof item.value === "string" && !/\d/.test(item.value);
          const showUnit = item.unit !== undefined && item.unit !== null && !(typeof item.value === "string" && item.value.trim() === "—");
          const isSelected = isFilter
            ? Boolean(item.selected ?? (value !== undefined && value !== null && value === item.key))
            : Boolean(item.selected);
          const href = isTabs || isFilter ? undefined : item.href;
          const clickable = Boolean(item.onSelect || (isFilter && onChange));
          const interactive = Boolean(href || clickable);
          const openLabel = item.openLabel ?? (typeof item.label === "string" ? item.label : undefined);
          const isDash = typeof item.value === "string" && item.value.trim() === "—";
          // 值读不到（「—」）时不显示状态色
          const muted = (t?: BandTone) => isDash && (t === "ok" || t === "done" || t === "warn" || t === "danger") ? "neutral" : t;
          const dot = muted(item.dot);
          const tone = muted(item.tone ?? item.dot) ?? "neutral";
          const isAlert = Boolean(item.alert) && !isZero && !isDash;
          const handleFilterActivate = () => {
            const nextSelected = !isSelected;
            if (item.onSelect) item.onSelect();
            else onChange?.(nextSelected ? item.key : null);
          };
          const buttonTabIndex = isTabs
            ? (item.selected ? 0 : -1)
            : isFilter
              ? (isSelected || (!hasAnySelected && index === firstFilterIndex) ? 0 : -1)
              : 0;
          return (
            <div
              key={item.key}
              className="d-gtab"
              data-item-key={item.key}
              data-cp="stat"
              data-tone={tone}
              data-alert={isAlert ? "" : undefined}
              data-selected={isSelected ? "" : undefined}
              data-interactive={interactive ? "" : undefined}
            >
              {href ? <Link href={href} prefetch={false} aria-label={openLabel} className="d-gtab-hit" /> : clickable && (
                <button
                  ref={(node) => { buttonRefs.current[index] = node; }}
                  type="button"
                  id={item.id}
                  role={isTabs ? "tab" : isFilter ? "radio" : undefined}
                  aria-selected={isTabs ? Boolean(item.selected) : undefined}
                  aria-checked={isFilter ? isSelected : undefined}
                  aria-controls={isTabs ? item.ariaControls : undefined}
                  aria-label={openLabel}
                  tabIndex={buttonTabIndex}
                  className="d-gtab-hit"
                  onClick={isFilter ? handleFilterActivate : item.onSelect}
                  onKeyDown={(event) => handleKeyDown(event, index)}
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
      {isFilter && <span className="rd-sr-only" role="status" aria-live="polite">{announcement}</span>}
    </section>
  );
}
