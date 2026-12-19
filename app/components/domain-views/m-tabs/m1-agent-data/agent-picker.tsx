"use client";

import { Fragment, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, Search } from "lucide-react";
import { InlineRetry, Input } from "@/app/components/rd";
import { agentText, avatarInitial, groupColorSlot } from "./format";
import type { M1AgentPickerOption, M1AgentPickerProps } from "./types";

function highlightMatch(text: string, query: string): ReactNode {
  const q = query.trim();
  if (!q) return text;
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  const idx = lower.indexOf(needle);
  if (idx < 0) return text;
  const parts: ReactNode[] = [];
  let cursor = 0;
  let pos = idx;
  let k = 0;
  while (pos >= 0) {
    if (pos > cursor) parts.push(<Fragment key={k++}>{text.slice(cursor, pos)}</Fragment>);
    parts.push(
      <mark key={k++} className="m1d-picker-mark">
        {text.slice(pos, pos + q.length)}
      </mark>,
    );
    cursor = pos + q.length;
    pos = lower.indexOf(needle, cursor);
  }
  if (cursor < text.length) parts.push(<Fragment key={k++}>{text.slice(cursor)}</Fragment>);
  return parts;
}

function localFilter(options: readonly M1AgentPickerOption[], query: string): readonly M1AgentPickerOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter((item) => {
    const fields = [item.name, item.nickname ?? "", item.username, item.groupName ?? ""];
    return fields.some((field) => field.toLowerCase().includes(q));
  });
}

/**
 * 专属客服搜索选择器（Radix Popover + Input + 头像回显 + 远程/本地搜索 + 键盘与中文输入法兼容）。
 * 不用 rd SearchSelect 的原因：行内 SearchSelect 弹层宽度锁定触发器宽度（约 132px），
 * 且无法在触发按钮中展示已选客服的负责组色头像。
 */
export function M1AgentPicker({
  value,
  selectedOption,
  options,
  optionsFor,
  onChange,
  disabled = false,
  defaultOpen = false,
  defaultQuery = "",
}: M1AgentPickerProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [query, setQuery] = useState(defaultQuery);
  const [delayFetch, setDelayFetch] = useState(false);
  const [composing, setComposing] = useState(false);
  const [remoteOptions, setRemoteOptions] = useState<readonly M1AgentPickerOption[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const navViaKeyboardRef = useRef(false);
  const baseId = useId();
  const listboxId = `${baseId}-list`;
  const optionId = (idx: number) => `${baseId}-opt-${idx}`;

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  useEffect(() => {
    setOpen(defaultOpen);
    if (defaultOpen) setDelayFetch(false);
  }, [defaultOpen]);

  useEffect(() => {
    setDelayFetch(false);
    setQuery(defaultQuery);
  }, [defaultQuery]);

  useEffect(() => {
    if (!open || !optionsFor || composing) return;
    const ctrl = new AbortController();
    setLoading(true);
    setRemoteOptions(null);
    setError(null);
    const run = () => {
      optionsFor(query.trim(), ctrl.signal)
        .then((res) => {
          if (!ctrl.signal.aborted) {
            setRemoteOptions(res);
            setLoading(false);
          }
        })
        .catch((err) => {
          if (!ctrl.signal.aborted) {
            setError(err instanceof Error && err.message ? err.message : "客服名单加载失败");
            setLoading(false);
          }
        });
    };
    const timer = delayFetch ? window.setTimeout(run, 300) : null;
    if (!delayFetch) run();
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, query, delayFetch, composing, optionsFor, retrySeq]);

  const filtered = useMemo(() => {
    if (optionsFor) return remoteOptions ?? [];
    return localFilter(options, query);
  }, [optionsFor, remoteOptions, options, query]);

  const selected = useMemo(() => {
    if (!value) return null;
    if (selectedOption && selectedOption.id === value) return selectedOption;
    return options.find((item) => item.id === value) ?? (remoteOptions ?? []).find((item) => item.id === value) ?? null;
  }, [value, selectedOption, options, remoteOptions]);

  const hasQuery = query.trim().length > 0;
  // 索引 0 = 全部专属客服，索引 1..N = filtered[i - 1]
  const totalCount = 1 + filtered.length;
  const canMoveHighlight = !loading && !error && (!hasQuery || filtered.length > 0);

  useEffect(() => {
    navViaKeyboardRef.current = false;
    if (!open || loading || error) {
      setActiveIndex(-1);
      return;
    }
    if (hasQuery) {
      setActiveIndex(filtered.length > 0 ? 1 : -1);
    } else {
      setActiveIndex(0);
    }
  }, [hasQuery, query, filtered.length, open, loading, error]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    if (!navViaKeyboardRef.current) return;
    const target = listRef.current?.querySelector<HTMLElement>(`#${CSS.escape(optionId(activeIndex))}`);
    target?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, filtered.length]);

  const pick = (option: M1AgentPickerOption | null) => {
    onChange(option ? option.id : "", option);
    setOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (composing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!canMoveHighlight) return;
      navViaKeyboardRef.current = true;
      setActiveIndex((idx) => (idx < 0 ? (hasQuery ? 1 : 0) : (idx + 1) % totalCount));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!canMoveHighlight) return;
      navViaKeyboardRef.current = true;
      setActiveIndex((idx) => (idx < 0 ? totalCount - 1 : (idx - 1 + totalCount) % totalCount));
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (loading || error) return;
      if (hasQuery && filtered.length === 0) return;
      if (activeIndex === 0) pick(null);
      else if (activeIndex > 0 && filtered[activeIndex - 1]) pick(filtered[activeIndex - 1]);
    }
  };

  const activeDescendantId =
    open &&
    !loading &&
    !error &&
    activeIndex >= 0 &&
    (activeIndex === 0 || Boolean(filtered[activeIndex - 1]))
      ? optionId(activeIndex)
      : undefined;

  const selectedSlot = selected ? groupColorSlot(selected.groupId) : null;
  const selectedDisabled = selected?.accountStatus === "DISABLED";

  return (
    <Popover.Root
      open={open && !disabled}
      onOpenChange={(next) => {
        if (disabled) return;
        setDelayFetch(false);
        setOpen(next);
        if (next && optionsFor) {
          setLoading(true);
          setRemoteOptions(null);
          setError(null);
        }
        if (!next) setQuery(defaultQuery);
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          className="m1d-picker-trigger"
          disabled={disabled}
          aria-expanded={open && !disabled}
          aria-label={`专属客服：${selected ? agentText(selected) : "全部"}`}
          title={selected ? agentText(selected, true) : undefined}
        >
          <span className="m1d-picker-trigger-val">
            {selected && (
              <span
                className="m1d-av"
                data-size="sm"
                data-group-slot={!selectedDisabled && selectedSlot ? String(selectedSlot) : undefined}
                data-state={selectedDisabled ? "off" : undefined}
                aria-hidden
              >
                {avatarInitial(selected.name)}
              </span>
            )}
            <span className="m1d-el">{selected ? agentText(selected) : "全部专属客服"}</span>
          </span>
          <ChevronDown size={14} className="m1d-picker-caret" aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="m1d-picker-pop"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          role="dialog"
          aria-label="选专属客服"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus({ preventScroll: true });
          }}
        >
          <div className="m1d-picker-search">
            <Search size={14} className="m1d-search-ico" aria-hidden />
            <Input
              ref={inputRef}
              type="search"
              role="combobox"
              aria-expanded={open && !disabled}
              aria-autocomplete="list"
              aria-controls={listboxId}
              aria-activedescendant={activeDescendantId}
              value={query}
              maxLength={200}
              aria-label="按名字或登录名搜索专属客服"
              placeholder="按名字或登录名找"
              onChange={(event) => {
                const next = event.target.value;
                setDelayFetch(true);
                setQuery(next);
                if (optionsFor && !composing) {
                  setLoading(true);
                  setRemoteOptions(null);
                  setError(null);
                }
              }}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={(event) => {
                const next = event.currentTarget.value;
                setComposing(false);
                setDelayFetch(true);
                setQuery(next);
                if (optionsFor) {
                  setLoading(true);
                  setRemoteOptions(null);
                  setError(null);
                }
              }}
              onKeyDown={handleKeyDown}
            />
          </div>

          <div ref={listRef} id={listboxId} className="m1d-picker-list" role="listbox" aria-label="专属客服">
            <button
              id={optionId(0)}
              type="button"
              role="option"
              aria-selected={value === ""}
              data-active={activeIndex === 0 ? "" : undefined}
              className="m1d-picker-opt"
              onMouseEnter={() => {
                navViaKeyboardRef.current = false;
                setActiveIndex(0);
              }}
              onClick={() => pick(null)}
            >
              <span>全部专属客服</span>
              {value === "" && <Check size={14} className="m1d-picker-opt-check" aria-hidden />}
            </button>

            {loading && (
              <div className="m1d-picker-empty" role="status">
                正在查找客服…
              </div>
            )}

            {!loading && error && (
              <div className="m1d-picker-empty" role="alert">
                <span>{error}</span>
                <InlineRetry
                  onRetry={() => {
                    setDelayFetch(false);
                    setRetrySeq((n) => n + 1);
                  }}
                />
              </div>
            )}

            {!loading && !error && filtered.length === 0 && (
              <div className="m1d-picker-empty" role="status">
                没有匹配的专属客服
              </div>
            )}

            {!loading &&
              !error &&
              filtered.map((item, idx) => {
                const optionIdx = idx + 1;
                const slot = groupColorSlot(item.groupId);
                const isOff = item.accountStatus === "DISABLED";
                const isSelected = value === item.id;
                const login = item.username.trim() !== item.name.trim() ? item.username : null;
                return (
                  <button
                    key={item.id}
                    id={optionId(optionIdx)}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    aria-label={`${agentText(item)} · ${item.groupName || "待分组"}`}
                    title={agentText(item, true)}
                    data-active={activeIndex === optionIdx ? "" : undefined}
                    className="m1d-picker-opt"
                    onMouseEnter={() => {
                      navViaKeyboardRef.current = false;
                      setActiveIndex(optionIdx);
                    }}
                    onClick={() => pick(item)}
                  >
                    <span
                      className="m1d-av"
                      data-size="sm"
                      data-group-slot={!isOff && slot ? String(slot) : undefined}
                      data-state={isOff ? "off" : undefined}
                      aria-hidden
                    >
                      {avatarInitial(item.name)}
                    </span>
                    <span className="m1d-two">
                      <span className="m1d-ln1">
                        <strong className="m1d-strong m1d-el">{highlightMatch(item.name, query)}</strong>
                        {item.nickname && <span className="m1d-alias">· {highlightMatch(item.nickname, query)}</span>}
                      </span>
                      <span className="m1d-sub">
                        {login && <span className="m1d-account-full">{highlightMatch(login, query)} ·</span>}
                        <span className="m1d-el">{highlightMatch(item.groupName || "待分组", query)}</span>
                      </span>
                    </span>
                    {isSelected && <Check size={14} className="m1d-picker-opt-check" aria-hidden />}
                  </button>
                );
              })}
          </div>

          <p className="m1d-picker-foot">
            {query.trim()
              ? `按名字或登录名找，共 ${filtered.length} 位符合。`
              : "按名字或登录名找。"}
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
