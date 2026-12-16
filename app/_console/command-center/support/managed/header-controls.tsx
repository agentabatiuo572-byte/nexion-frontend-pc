"use client";

import "../shared.css";
import "./managed.css";
import Link from "next/link";
import { useRef, useState, type KeyboardEvent } from "react";
import * as Popover from "@radix-ui/react-popover";
import { AlertTriangle, Check, ChevronDown, ChevronRight, Headset, Loader2, RefreshCw, Users } from "lucide-react";
import { fmtNum } from "@/lib/format";
import { formatWaitMinutes } from "../primitives";
import type {
  ManagedHeaderControlsProps,
  ManagedNoGroupEmptyProps,
  ManagedSelfReminderProps,
  ManagedViewKey,
} from "./types";

/**
 * 统一格式化时间戳前缀（PRD §6）：
 * - 会话、待分配池、接待名册使用「读取于 HH:MM」
 * - 客户统计、待跟进、业绩榜使用「截至 HH:MM」
 * 若调用方已带「读取于」或「截至」前缀则原样保留，避免重复拼接。
 */
export function formatManagedTime(value: string | null | undefined, kind: "read" | "asof"): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("读取于") || trimmed.startsWith("截至")) return trimmed;
  return `${kind === "read" ? "读取于" : "截至"} ${trimmed}`;
}

/**
 * 1. 页头视角与负责组切换控件（PRD §2.1 / §4.1）。
 * 视角切换仅在兼任主管传 viewSwitch 时出现；组切换仅在传 groupScope 且有负责组时出现。
 */
export function ManagedHeaderControls({ viewSwitch, groupScope, className }: ManagedHeaderControlsProps) {
  const [scopeOpen, setScopeOpen] = useState(false);
  const scopeTriggerRef = useRef<HTMLButtonElement>(null);

  const hasViewSwitch = Boolean(viewSwitch);
  const hasGroupScope = Boolean(
    groupScope && (groupScope.status === "loading" || groupScope.status === "error" || groupScope.groups.length > 0),
  );

  if (!hasViewSwitch && !hasGroupScope) return null;

  const handleViewKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!viewSwitch?.onChange || viewSwitch.disabled) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next: ManagedViewKey = viewSwitch.active === "managed" ? "self" : "managed";
    viewSwitch.onChange(next);
  };

  const handleListboxKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const opts = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]:not(:disabled)')];
    if (opts.length === 0) return;
    const idx = opts.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? opts.length - 1
          : event.key === "ArrowDown"
            ? (idx + 1) % opts.length
            : (idx - 1 + opts.length) % opts.length;
    opts[next].focus();
  };

  let scopeEl = null;
  if (groupScope) {
    if (groupScope.status === "loading") {
      scopeEl = (
        <button type="button" className="sh-sup-scope" disabled aria-busy="true">
          <Loader2 size={14} className="rd-spin" aria-hidden />
          <span className="sh-sup-scope-k">负责组</span>
          <span>正在加载…</span>
        </button>
      );
    } else if (groupScope.status === "error") {
      scopeEl = (
        <span className="sh-sup-scope" role="alert" title={groupScope.errorDetail ?? "负责组目录加载失败"}>
          <AlertTriangle size={14} aria-hidden />
          <span className="sh-sup-scope-k">负责组加载失败</span>
          {groupScope.onRetry && (
            <button
              type="button"
              className="sh-btn"
              data-size="sm"
              disabled={groupScope.retrying}
              onClick={groupScope.onRetry}
            >
              <RefreshCw size={11} aria-hidden />
              <span>{groupScope.retrying ? "重试中…" : "重试"}</span>
            </button>
          )}
        </span>
      );
    } else if (groupScope.groups.length > 0) {
      const selectedGroup =
        groupScope.selectedGroupId !== null
          ? groupScope.groups.find((g) => g.id === groupScope.selectedGroupId) ?? null
          : null;
      const allowAll = groupScope.allowAll ?? (groupScope.groups.length > 1 || selectedGroup === null);
      const activeLabel = selectedGroup ? selectedGroup.name : groupScope.selectedGroupId !== null ? "—" : (groupScope.allLabel ?? "全部负责组");
      const activeSub =
        selectedGroup === null
          ? (groupScope.allSubLabel ??
            (groupScope.groups.length > 0 ? groupScope.groups.map((g) => g.name).join("、") : undefined))
          : undefined;
      const canSwitch = Boolean(groupScope.onSelectGroup && (groupScope.groups.length > 1 || !selectedGroup || allowAll));

      const selectAndClose = (nextId: string | null) => {
        setScopeOpen(false);
        scopeTriggerRef.current?.focus();
        groupScope.onSelectGroup?.(nextId);
      };

      scopeEl = canSwitch ? (
        <Popover.Root open={scopeOpen} onOpenChange={setScopeOpen}>
          <Popover.Trigger asChild>
            <button
              ref={scopeTriggerRef}
              type="button"
              className="sh-sup-scope"
              aria-haspopup="listbox"
              aria-expanded={scopeOpen}
              aria-label={`负责组：${activeLabel}`}
            >
              <Users size={14} aria-hidden />
              <span className="sh-sup-scope-k">负责组</span>
              <b className="sh-sup-scope-val">{activeLabel}</b>
              {activeSub && (
                <span className="sh-sup-scope-sub" title={activeSub}>
                  {activeSub}
                </span>
              )}
              <ChevronDown size={13} aria-hidden />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              className="rd-pop sh-sup-scope-menu"
              role="listbox"
              aria-label="选择负责组"
              align="start"
              sideOffset={6}
              collisionPadding={12}
              onKeyDown={handleListboxKeyDown}
            >
              {allowAll && (
                <button
                  type="button"
                  role="option"
                  className="sh-sup-scope-opt"
                  aria-selected={groupScope.selectedGroupId === null}
                  onClick={() => selectAndClose(null)}
                >
                  <span className="sh-sup-scope-opt-main">
                    <span>{groupScope.allLabel ?? "全部负责组"}</span>
                    {groupScope.groups.length > 0 && (
                      <span className="sh-sup-scope-opt-sub">
                        {groupScope.allSubLabel ?? groupScope.groups.map((g) => g.name).join("、")}
                      </span>
                    )}
                  </span>
                  {groupScope.selectedGroupId === null && <Check size={14} aria-hidden />}
                </button>
              )}
              {groupScope.groups.map((group) => {
                const isSelected = groupScope.selectedGroupId === group.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    role="option"
                    className="sh-sup-scope-opt"
                    aria-selected={isSelected}
                    onClick={() => selectAndClose(group.id)}
                  >
                    <span className="sh-sup-scope-opt-main">
                      <span>{group.name}</span>
                    </span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      {group.memberCount !== null && group.memberCount !== undefined && (
                        <span className="sh-sup-scope-opt-cnt">{fmtNum(group.memberCount)} 位</span>
                      )}
                      {isSelected && <Check size={14} aria-hidden />}
                    </span>
                  </button>
                );
              })}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      ) : (
        <span className="sh-sup-scope" aria-label={`负责组：${activeLabel}`}>
          <Users size={14} aria-hidden />
          <span className="sh-sup-scope-k">负责组</span>
          <b className="sh-sup-scope-val">{activeLabel}</b>
        </span>
      );
    }
  }

  return (
    <div className={className ? `sh-sup-hdr ${className}` : "sh-sup-hdr"}>
      {viewSwitch && (
        <div className="sh-seg" role="radiogroup" aria-label="视角" onKeyDown={handleViewKeyDown}>
          <button
            type="button"
            role="radio"
            aria-checked={viewSwitch.active === "managed"}
            disabled={viewSwitch.disabled}
            onClick={() => {
              if (viewSwitch.active !== "managed") viewSwitch.onChange?.("managed");
            }}
          >
            负责组
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={viewSwitch.active === "self"}
            disabled={viewSwitch.disabled}
            onClick={() => {
              if (viewSwitch.active !== "self") viewSwitch.onChange?.("self");
            }}
          >
            我本人
          </button>
        </div>
      )}
      {scopeEl}
    </div>
  );
}

/** 无负责组空态卡（PRD §4：不查全员）。 */
export function ManagedNoGroupEmpty({
  title = "你还没有负责的组",
  detail = "由超级管理员为你分配负责组后，这里显示负责组的业绩、组员和接待情况",
  note = "首页不会改看全员的数据",
  className,
}: ManagedNoGroupEmptyProps) {
  return (
    <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title} role="status">
      <div className="sh-sup-nogroup">
        <span className="sh-sup-nogroup-icon" aria-hidden>
          <Users size={24} strokeWidth={1.9} />
        </span>
        <b className="sh-sup-nogroup-title">{title}</b>
        <span>{detail}</span>
        {note && <span className="sh-sup-nogroup-note">{note}</span>}
      </div>
    </section>
  );
}

/**
 * 兼任提醒条（PRD §4.2）：停在负责组视角且本人有待回复客户时，放在「现在」块底部。
 * 入口严格按 href/onClick 决定是否可点（OP-133）。
 */
export function ManagedSelfReminderBar({
  waitingCount,
  maxWaitMinutes,
  waitSeverity = "warn",
  actionLabel = "切到我本人",
  href,
  onClick,
  className,
}: ManagedSelfReminderProps) {
  if (waitingCount <= 0) return null;
  const isInteractive = Boolean(href || onClick);
  const inner = (
    <>
      <span className="sh-sup-selfline-icon" aria-hidden>
        <Headset size={13} strokeWidth={1.9} />
      </span>
      <span>
        你本人有 <b>{fmtNum(waitingCount)}</b> 位客户在等回复，最久{" "}
        <b className="sh-sup-selfline-wait" data-tone={waitSeverity === "normal" ? undefined : waitSeverity}>
          {formatWaitMinutes(maxWaitMinutes)}
        </b>
      </span>
      {isInteractive && (
        <span className="sh-sup-selfline-end">
          <span>{actionLabel}</span>
          <ChevronRight size={13} aria-hidden />
        </span>
      )}
    </>
  );

  const cls = className ? `sh-sup-selfline ${className}` : "sh-sup-selfline";

  if (href) {
    return (
      <Link href={href} prefetch={false} className={cls} data-interactive="" onClick={onClick}>
        {inner}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" className={cls} data-interactive="" onClick={onClick}>
        {inner}
      </button>
    );
  }
  return <div className={cls}>{inner}</div>;
}
