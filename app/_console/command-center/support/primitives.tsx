"use client";

import "./shared.css";
import { useSupportAvatar } from "@/app/components/domain-views/m-tabs/support-avatar";
import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, ChevronUp, Loader2, RefreshCw, type LucideIcon } from "lucide-react";
import { moneyDisplayParts } from "@/lib/admin/b0-decimal";
import { amountDisplay, fmtNum } from "@/lib/format";
import type { SupportActionSpec, SupportAgentIdentity, SupportLinkSpec, SupportListTimeValue } from "./types";

export type SupportNumSize = "hero" | "subhero" | "title" | "kpi" | "section" | "body";
export type SupportTileTone = "violet" | "teal" | "gold" | "magenta" | "progress" | "warn" | "danger" | "ok" | "neutral";

/** Icon tile used before panel headings and empty/error states. */
export function SupportIconTile({
  icon: Icon,
  tone = "neutral",
  size = "default",
}: {
  icon: LucideIcon;
  tone?: SupportTileTone;
  size?: "sm" | "md" | "default" | "lg";
}) {
  const iconSize = size === "sm" ? 11 : size === "md" ? 13 : size === "lg" ? 18 : 15;
  return (
    <span className="sh-itile" data-tone={tone} data-size={size === "default" ? undefined : size} aria-hidden>
      <Icon size={iconSize} strokeWidth={1.9} />
    </span>
  );
}

/**
 * Renders two-value list time (short text in cell + full business-timezone stamp on hover, ST-76 / TX-26).
 * Compatible with BusinessListTime ({ short, full, iso }) and legacy plain string; null renders "—" with reason tooltip.
 */
export function SupportListTimeText({
  value,
  unavailableReason,
}: {
  value: SupportListTimeValue | null | undefined;
  unavailableReason?: string;
}) {
  if (value === null || value === undefined) {
    return (
      <span className="sh-nil" data-has-reason={unavailableReason ? "" : undefined} title={unavailableReason}>
        —
      </span>
    );
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || trimmed === "—") {
      return (
        <span className="sh-nil" data-has-reason={unavailableReason ? "" : undefined} title={unavailableReason}>
          —
        </span>
      );
    }
    return <span className="sh-ltime">{trimmed}</span>;
  }
  const short = value.short.trim();
  if (!short || short === "—") {
    const reason = unavailableReason ?? (value.full && value.full !== "—" ? value.full : undefined);
    return (
      <span className="sh-nil" data-has-reason={reason ? "" : undefined} title={reason}>
        —
      </span>
    );
  }
  const full = value.full?.trim() || undefined;
  const title = full && full !== "—" ? full : undefined;
  if (value.iso || title) {
    return (
      <time className="sh-ltime" dateTime={value.iso} title={title}>
        {short}
      </time>
    );
  }
  return <span className="sh-ltime">{short}</span>;
}

/** Formats wait minutes into concise Chinese duration (PRD §3.3 / §4.2). */
export function formatWaitMinutes(minutes: number): string {
  const safe = Math.max(0, Math.floor(minutes));
  if (safe < 60) return `${safe} 分`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

function fullMoneyText(raw: string, signed?: boolean): string {
  const text = amountDisplay(raw);
  if (text.startsWith("-")) return `−${text.slice(1)}`;
  return `${signed && text !== "0" ? "+" : ""}${text}`;
}

/**
 * Money readout matching DESIGN-CORE Redline 3:
 * - Always carries full precision + currency unit in title & aria-label.
 * - Non-zero values below 0.01 render "小于 0.01" / "大于 -0.01".
 * - Null/undefined renders "—" with reason tooltip (never "0").
 */
export function SupportMoney({
  raw,
  unit = "USDT",
  bare = false,
  size = "body",
  signed = false,
  colorSign = false,
  unavailableReason,
}: {
  raw: string | null | undefined;
  unit?: string;
  /** Hide visible unit suffix when unit is already in column header; title/aria-label still include unit. */
  bare?: boolean;
  size?: SupportNumSize;
  signed?: boolean;
  /** Color positive/negative values without prepending a leading "+". */
  colorSign?: boolean;
  unavailableReason?: string;
}) {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return (
      <span className="sh-nil" data-has-reason={unavailableReason ? "" : undefined} title={unavailableReason}>
        —
      </span>
    );
  }
  const parts = moneyDisplayParts(raw);
  const full = `${fullMoneyText(raw, signed)}${unit ? ` ${unit}` : ""}`;
  const sign = parts.sign === "-" ? "−" : signed ? parts.sign : "";
  const isZero = !parts.sign;
  let body: ReactNode;
  if (isZero) {
    body = (
      <>
        0<span className="sh-num-d">.00</span>
      </>
    );
  } else if (parts.small) {
    body = <span className="sh-num-lt">{parts.sign === "-" ? "大于 -0.01" : "小于 0.01"}</span>;
  } else {
    body = (
      <>
        {sign}
        {parts.whole}
        <span className="sh-num-d">.{parts.fraction}</span>
      </>
    );
  }
  const signAttr =
    signed || colorSign
      ? parts.sign === "+"
        ? "pos"
        : parts.sign === "-"
          ? "neg"
          : undefined
      : parts.sign === "-"
        ? "neg"
        : undefined;
  return (
    <span
      className="sh-num"
      data-size={size}
      data-sign={signAttr}
      data-zero={isZero ? "" : undefined}
      title={full}
      aria-label={full}
    >
      <span className="sh-num-i" aria-hidden>
        {body}
      </span>
      {unit && !bare && (
        <span className="sh-num-u" aria-hidden>
          {unit}
        </span>
      )}
    </span>
  );
}

/** Formatted integer count with unit; null renders "—" with reason tooltip (never 0). */
export function SupportCount({
  value,
  unit,
  size = "kpi",
  unavailableReason,
}: {
  value: number | null | undefined;
  unit?: string;
  size?: SupportNumSize;
  unavailableReason?: string;
}) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return (
      <span className="sh-num" data-size={size} data-zero="" title={unavailableReason}>
        <span className="sh-num-i">—</span>
      </span>
    );
  }
  return (
    <span className="sh-num" data-size={size} data-zero={value === 0 ? "" : undefined}>
      <span className="sh-num-i">{fmtNum(value)}</span>
      {unit && <span className="sh-num-u">{unit}</span>}
    </span>
  );
}

/** Initial or image avatar circle using canonical role-bg palettes. */
export function SupportAvatarBadge({
  name,
  toneIndex = 0,
  size = 26,
  avatarUrl: path,
  avatarVersion,
}: {
  name: string;
  toneIndex?: number;
  size?: 26 | 30 | 40 | 48 | 56;
  avatarUrl?: string | null;
  avatarVersion?: number;
}) {
  const { url: avatarUrl } = useSupportAvatar(path, size, avatarVersion);
  const initial = (name.trim().charAt(0) || "?").toUpperCase();
  const tone = ((toneIndex % 5) + 5) % 5;
  return (
    <span className="sh-av" data-size={size} data-tone={tone} aria-hidden>
      {avatarUrl ? <img src={avatarUrl} alt="" width={size} height={size} /> : initial}
    </span>
  );
}

/**
 * A1 support staff alias display:
 * - Two-line mode (default): "姓名 · 花名" on line 1, weak login account on line 2.
 * - Single-line mode: "姓名 · 花名 · account".
 * - Gracefully degrades when alias or account is absent without fabricating email or hiding account.
 */
export function SupportAgentName({
  agent,
  singleLine = false,
  unavailableReason,
}: {
  agent: SupportAgentIdentity | null | undefined;
  singleLine?: boolean;
  unavailableReason?: string;
}) {
  if (!agent || !agent.name) {
    return (
      <span
        className="sh-nil"
        data-has-reason={unavailableReason ? "" : undefined}
        title={unavailableReason}
      >
        —
      </span>
    );
  }
  const alias = agent.alias?.trim() || null;
  const account = agent.account?.trim() || null;
  const full = [agent.name, alias, account].filter(Boolean).join(" · ");
  const displayPair = (
    <>
      <span className="sh-an-display">{agent.name}</span>
      {alias && (
        <>
          <span className="sh-an-sep" aria-hidden>
            ·
          </span>
          <span className="sh-an-alias">{alias}</span>
        </>
      )}
    </>
  );
  if (singleLine) {
    return (
      <span className="sh-an" data-single="" title={full}>
        {displayPair}
        {account && (
          <>
            <span className="sh-an-sep" aria-hidden>
              ·
            </span>
            <span className="sh-an-acct">{account}</span>
          </>
        )}
      </span>
    );
  }
  return (
    <span className="sh-an" title={full}>
      <span className="sh-an-top">{displayPair}</span>
      {account && <span className="sh-an-acct">{account}</span>}
    </span>
  );
}

/**
 * Renders a button or link strictly when href or onClick is provided (OP-133).
 * Never renders a dead control when action is omitted.
 */
export function SupportActionButton({
  action,
  defaultSize = "sm",
  defaultChevron = "none",
  icon,
}: {
  action?: SupportActionSpec | null;
  defaultSize?: "sm" | "md";
  defaultChevron?: "right" | "up" | "down" | "none";
  icon?: ReactNode;
}) {
  if (!action) return null;
  const hasTrigger = Boolean(action.href || action.onClick);
  if (!hasTrigger && !action.disabledReason) return null;
  const size = action.size ?? defaultSize;
  const variant = action.variant ?? "secondary";
  const chevronKind = action.chevron ?? defaultChevron;
  const chevronEl =
    chevronKind === "right" ? (
      <ChevronRight size={13} aria-hidden />
    ) : chevronKind === "up" ? (
      <ChevronUp size={13} aria-hidden />
    ) : chevronKind === "down" ? (
      <ChevronDown size={13} aria-hidden />
    ) : null;

  if (action.href && !action.disabledReason && !action.loading) {
    return (
      <Link
        href={action.href}
        prefetch={false}
        className="sh-btn"
        data-size={size}
        data-variant={variant}
        aria-expanded={action.expanded}
        onClick={action.onClick}
      >
        {icon}
        <span>{action.label}</span>
        {chevronEl}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className="sh-btn"
      data-size={size}
      data-variant={variant}
      disabled={Boolean(action.disabledReason || action.loading)}
      title={action.disabledReason}
      aria-expanded={action.expanded}
      aria-busy={action.loading || undefined}
      onClick={action.disabledReason || action.loading ? undefined : action.onClick}
    >
      {action.loading ? <Loader2 size={12} className="rd-spin" aria-hidden /> : icon}
      <span>{action.label}</span>
      {chevronEl}
    </button>
  );
}

/** Footer or header text link with trailing chevron; omitted if neither href nor onClick is provided (OP-133). */
export function SupportNavLink({ link }: { link?: SupportLinkSpec | null }) {
  if (!link || (!link.href && !link.onClick)) return null;
  if (link.href) {
    return (
      <Link href={link.href} prefetch={false} className="sh-lnk" onClick={link.onClick}>
        <span>{link.label}</span>
        <ChevronRight size={13} aria-hidden />
      </Link>
    );
  }
  return (
    <button type="button" className="sh-lnk" onClick={link.onClick}>
      <span>{link.label}</span>
      <ChevronRight size={13} aria-hidden />
    </button>
  );
}

/** Shared empty / error / unavailable block interior. */
export function SupportBlockMessage({
  kind,
  icon,
  tone = "neutral",
  title,
  detail,
  onRetry,
  retrying,
  minHeight,
}: {
  kind: "empty" | "error" | "unavailable";
  icon: LucideIcon;
  tone?: SupportTileTone;
  title: string;
  detail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  minHeight?: number;
}) {
  const isError = kind === "error";
  return (
    <div
      className="sh-state"
      style={minHeight ? { minHeight } : undefined}
      role={isError ? "alert" : "status"}
      data-module-health-state={isError ? "error" : undefined}
    >
      <SupportIconTile icon={isError ? AlertTriangle : icon} tone={isError ? "danger" : tone} size="lg" />
      <b className="sh-state-title">{title}</b>
      {detail && <span>{detail}</span>}
      {isError && onRetry && (
        <button
          type="button"
          className="sh-btn"
          data-size="sm"
          disabled={retrying}
          aria-busy={retrying || undefined}
          onClick={onRetry}
        >
          {retrying ? <Loader2 size={12} className="rd-spin" aria-hidden /> : <RefreshCw size={12} aria-hidden />}
          <span>{retrying ? "重试中…" : "重试"}</span>
        </button>
      )}
    </div>
  );
}

/** Inline amber or danger alert note inside a card (e.g. partial funds failure). */
export function SupportInlineNote({
  tone = "warn",
  message,
  onRetry,
  retrying,
}: {
  tone?: "warn" | "danger";
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <div className="sh-note" data-tone={tone} role={tone === "danger" ? "alert" : "status"}>
      <AlertTriangle size={13} aria-hidden />
      <span>{message}</span>
      {onRetry && (
        <span className="sh-note-end">
          <button
            type="button"
            className="sh-btn"
            data-size="sm"
            disabled={retrying}
            aria-busy={retrying || undefined}
            onClick={onRetry}
          >
            {retrying ? <Loader2 size={12} className="rd-spin" aria-hidden /> : <RefreshCw size={12} aria-hidden />}
            <span>{retrying ? "重试中…" : "重试"}</span>
          </button>
        </span>
      )}
    </div>
  );
}
