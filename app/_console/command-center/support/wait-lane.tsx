"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Clock3, Loader2, RefreshCw } from "lucide-react";
import { fmtNum } from "@/lib/format";
import { formatWaitMinutes } from "./primitives";
import type { SupportWaitLaneProps, SupportWaitMark } from "./types";

const LABEL_MIN_GAP_PX = 8;

interface WaitLaneLabelLayout {
  split: boolean;
  marks: number[];
}

function WaitLaneLabels({ max, marks }: { max: number; marks: readonly SupportWaitMark[] }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLSpanElement>(null);
  const endRef = useRef<HTMLSpanElement>(null);
  const markRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const [layout, setLayout] = useState<WaitLaneLabelLayout>({ split: false, marks: [] });

  const markSig = marks.map((m) => `${m.minutes}:${m.label}`).join("|");

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;

    const compute = () => {
      const trackW = box.clientWidth;
      if (trackW <= 0) return;

      const startW = startRef.current?.offsetWidth ?? 0;
      const endW = endRef.current?.offsetWidth ?? 0;

      const items = marks.map((mark, idx) => {
        const w = markRefs.current[idx]?.offsetWidth ?? 0;
        const x = Math.min(1, mark.minutes / max) * trackW;
        const left = Math.max(0, Math.min(trackW - w, x - w / 2));
        return { left, w };
      });

      for (let i = 1; i < items.length; i += 1) {
        const prev = items[i - 1];
        const curr = items[i];
        const overlap = prev.left + prev.w + LABEL_MIN_GAP_PX - curr.left;
        if (overlap > 0) {
          const shiftLeft = Math.min(prev.left, overlap / 2);
          prev.left -= shiftLeft;
          curr.left = Math.min(trackW - curr.w, curr.left + (overlap - shiftLeft));
          if (prev.left + prev.w + LABEL_MIN_GAP_PX > curr.left) {
            prev.left = Math.max(0, curr.left - LABEL_MIN_GAP_PX - prev.w);
          }
        }
      }

      const collidesEnds = items.some(
        (item) =>
          item.left < startW + LABEL_MIN_GAP_PX ||
          item.left + item.w > trackW - endW - LABEL_MIN_GAP_PX,
      );

      const nextMarks = items.map((item) => Math.round(item.left * 10) / 10);
      setLayout((prev) =>
        prev.split === collidesEnds &&
        prev.marks.length === nextMarks.length &&
        prev.marks.every((v, i) => v === nextMarks[i])
          ? prev
          : { split: collidesEnds, marks: nextMarks },
      );
    };

    compute();
    const observer = new ResizeObserver(compute);
    observer.observe(box);
    return () => observer.disconnect();
  }, [max, markSig]);

  return (
    <div ref={boxRef} className="sh-lane-lb" data-split={layout.split ? "" : undefined} aria-hidden>
      <span ref={startRef} className="sh-lane-end" style={{ left: "0%", transform: "none" }}>
        0
      </span>
      {marks.map((mark, idx) => {
        const pct = Math.min(100, (mark.minutes / max) * 100);
        const pos = layout.marks[idx];
        return (
          <span
            key={`${mark.minutes}-${mark.label}`}
            ref={(el) => {
              markRefs.current[idx] = el;
            }}
            className="sh-lane-mkl"
            style={pos !== undefined ? { left: `${pos}px`, transform: "none" } : { left: `${pct}%` }}
          >
            {mark.label}
          </span>
        );
      })}
      <span ref={endRef} className="sh-lane-end" style={{ left: "100%", transform: "translateX(-100%)" }}>
        {max} 分
      </span>
    </div>
  );
}

/**
 * ST-70 / PRD §3.3：刻度至少 30 分，且动态包住最高阈值线并留出余量，
 * 避免 M3 严重超时线配置为 60 / 120 分钟时画到轴外。
 */
export function computeWaitAxisMax(marks: readonly SupportWaitMark[]): number {
  const highest = marks.reduce((acc, m) => Math.max(acc, m.minutes), 0);
  if (highest <= 20) return 30;
  if (highest <= 45) return 60;
  if (highest <= 75) return 90;
  if (highest <= 105) return 120;
  return Math.ceil((highest * 1.25) / 30) * 30;
}

function classifyWaitDot(
  wait: number,
  sortedMarks: readonly SupportWaitMark[],
  zoneTones: readonly ("neutral" | "warn" | "danger")[],
  plain: boolean,
): "normal" | "warn" | "danger" | "plain" {
  if (plain || sortedMarks.length === 0) return "plain";
  let zoneIndex = 0;
  for (let i = 0; i < sortedMarks.length; i += 1) {
    if (wait >= sortedMarks[i].minutes) zoneIndex = i + 1;
  }
  const tone = zoneTones[Math.min(zoneIndex, zoneTones.length - 1)] ?? "neutral";
  if (tone === "danger") return "danger";
  if (tone === "warn") return "warn";
  return "normal";
}

/**
 * 待回复等多久 · 等待点阵轴（PRD §3.3 待处理 & §4.2 主管「现在」共用）。
 * 每位待回复客户一个实心圆点，按分钟叠放；超出轴上限的客户单独归入右侧人数格。
 */
export function SupportWaitLane({
  status = "ready",
  waits,
  marks = [],
  zoneTones,
  maxMinutes,
  binMinutes,
  dotSize = 11,
  mini = false,
  plain = false,
  label,
  subLabel,
  ariaLabel = "待回复客户等了多久",
  errorTitle = "等待轴加载失败",
  errorDetail,
  onRetry,
  retrying,
  emptyText = "当前没有待回复的客户",
  unavailableText = "暂未开放",
  className,
}: SupportWaitLaneProps) {
  const hasLabel = Boolean(label || subLabel);

  if (status === "loading") {
    return (
      <div className={className ? `sh-axis ${className}` : "sh-axis"} data-nolabel={hasLabel ? undefined : ""}>
        {hasLabel && (
          <span className="sh-axis-lab">
            {label}
            {subLabel && <small>{subLabel}</small>}
          </span>
        )}
        <div className="sh-skl" style={{ height: mini ? 24 : 38 }} aria-busy="true" aria-label="正在加载等待轴…" />
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className={className ? `sh-note ${className}` : "sh-note"} data-tone="danger" role="alert">
        <AlertTriangle size={13} aria-hidden />
        <span>{errorDetail ? `${errorTitle}：${errorDetail}` : errorTitle}</span>
        {onRetry && (
          <span className="sh-note-end">
            <button type="button" className="sh-btn" data-size="sm" disabled={retrying} onClick={onRetry}>
              {retrying ? <Loader2 size={12} className="rd-spin" aria-hidden /> : <RefreshCw size={12} aria-hidden />}
              <span>{retrying ? "重试中…" : "重试"}</span>
            </button>
          </span>
        )}
      </div>
    );
  }

  if (status === "unavailable") {
    return (
      <div className={className ? `sh-axis ${className}` : "sh-axis"} data-nolabel={hasLabel ? undefined : ""}>
        {hasLabel && (
          <span className="sh-axis-lab">
            {label}
            {subLabel && <small>{subLabel}</small>}
          </span>
        )}
        <span className="sh-soon">{unavailableText}</span>
      </div>
    );
  }

  if (status === "empty" || waits.length === 0) {
    if (!hasLabel && !emptyText) return null;
    return (
      <div className={className ? `sh-axis ${className}` : "sh-axis"} data-nolabel={hasLabel ? undefined : ""}>
        {hasLabel && (
          <span className="sh-axis-lab">
            {label}
            {subLabel && <small>{subLabel}</small>}
          </span>
        )}
        <span className="sh-asof">
          <Clock3 size={12} style={{ verticalAlign: "-2px", marginRight: 4 }} aria-hidden />
          {emptyText}
        </span>
      </div>
    );
  }

  const sortedMarks = plain ? [] : [...marks].filter((m) => m.minutes > 0).sort((a, b) => a.minutes - b.minutes);
  const max = maxMinutes ?? computeWaitAxisMax(sortedMarks);
  const bin = binMinutes ?? (max <= 30 ? 1 : max <= 60 ? 2 : Math.ceil(max / 30));
  const numBins = Math.max(1, Math.ceil(max / bin));
  const defaultZones: ("neutral" | "warn" | "danger")[] =
    sortedMarks.length >= 2
      ? ["neutral", "warn", "danger"]
      : sortedMarks.length === 1
        ? ["neutral", sortedMarks[0].tone === "warn" ? "warn" : "danger"]
        : ["neutral"];
  const resolvedZones = zoneTones && zoneTones.length > 0 ? zoneTones : defaultZones;

  const inRange = waits.filter((w) => w <= max).sort((a, b) => a - b);
  const overflowCount = waits.filter((w) => w > max).length;

  const gap = 2;
  const binStacks = new Map<number, number>();
  let maxStack = 1;
  const dots = inRange.map((w, idx) => {
    const b = Math.min(Math.max(0, Math.floor(w / bin)), numBins - 1);
    const level = binStacks.get(b) ?? 0;
    binStacks.set(b, level + 1);
    if (level + 1 > maxStack) maxStack = level + 1;
    const dotTone = classifyWaitDot(w, sortedMarks, resolvedZones, plain);
    return {
      key: `${b}-${level}-${idx}`,
      leftPct: ((b + 0.5) / numBins) * 100,
      bottomPx: 4 - dotSize / 2 + level * (dotSize + gap),
      dotTone,
      title: `等了 ${formatWaitMinutes(w)}`,
    };
  });

  const trackHeight = maxStack * (dotSize + gap) + (mini ? 2 : 6);

  const bands: { leftPct: number; widthPct: number; zone: "neutral" | "warn" | "danger" }[] = [];
  if (!plain && sortedMarks.length > 0) {
    let prevPct = 0;
    const stops = [...sortedMarks.map((m) => Math.min(m.minutes, max)), max];
    stops.forEach((minuteStop, idx) => {
      const nextPct = (minuteStop / max) * 100;
      if (nextPct > prevPct) {
        bands.push({
          leftPct: prevPct,
          widthPct: nextPct - prevPct,
          zone: resolvedZones[Math.min(idx, resolvedZones.length - 1)] ?? "neutral",
        });
      }
      prevPct = nextPct;
    });
  } else {
    bands.push({ leftPct: 0, widthPct: 100, zone: "neutral" });
  }

  return (
    <div
      className={className ? `sh-axis ${className}` : "sh-axis"}
      data-nolabel={hasLabel ? undefined : ""}
      aria-label={ariaLabel}
    >
      {hasLabel && (
        <span className="sh-axis-lab">
          {label}
          {subLabel && <small>{subLabel}</small>}
        </span>
      )}
      <div className="sh-lane" data-mini={mini ? "" : undefined} data-has-ov={overflowCount > 0 ? "" : undefined}>
        <div className="sh-lane-tr" style={{ height: trackHeight }}>
          {bands.map((band, idx) => (
            <i
              key={idx}
              className="sh-lane-band"
              data-zone={band.zone}
              style={{ left: `${band.leftPct}%`, width: `${band.widthPct}%` }}
              aria-hidden
            />
          ))}
          {sortedMarks.map((mark) => (
            <i
              key={`${mark.minutes}-${mark.label}`}
              className="sh-lane-mk"
              style={{ left: `${Math.min(100, (mark.minutes / max) * 100)}%` }}
              aria-hidden
            />
          ))}
          {dots.map((dot) => (
            <i
              key={dot.key}
              className="sh-lane-dot"
              data-dot={dot.dotTone}
              title={dot.title}
              style={{
                left: `${dot.leftPct}%`,
                bottom: dot.bottomPx,
                width: dotSize,
                height: dotSize,
                marginLeft: -dotSize / 2,
              }}
              aria-hidden
            />
          ))}
        </div>
        {overflowCount > 0 && (
          <div
            className="sh-lane-ov"
            data-plain={plain || sortedMarks.length === 0 ? "" : undefined}
            style={{ height: trackHeight }}
          >
            <span>{max} 分以上</span>
            <b>{fmtNum(overflowCount)}</b>
            <span>位</span>
          </div>
        )}
        {!mini && <WaitLaneLabels max={max} marks={sortedMarks} />}
      </div>
    </div>
  );
}
