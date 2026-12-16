"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AdminAuthEpochChangedError } from "@/lib/admin/auth-lifecycle";
import { fetchBusinessCalendar } from "@/lib/admin/business-calendar-client";
import { businessClock, businessDay, businessZone } from "@/lib/admin/business-time";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { fetchL7ClientDownloads } from "@/lib/admin/l-client";
import { isL7Granularity, l7Scope, shiftIsoDate, validateL7DateRange, type L7Granularity, type L7Query } from "@/lib/admin/l7-contract";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { L7_PAGE_SIZES } from "./l7-table";
import type { L7BodyState } from "./l7-types";

const L7_PATH = "/analytics/client-downloads";
type DateRange = Pick<L7Query, "from" | "to">;
type Selection = { query: L7Query; page: number; pageSize: number };

function defaultSelection(today: string): Selection {
  return { query: { granularity: "day", from: shiftIsoDate(today, -29), to: today }, page: 1, pageSize: L7_PAGE_SIZES[0] };
}

function restoreSelection(params: URLSearchParams, today: string): Selection {
  const defaults = defaultSelection(today);
  const granularity = params.get("granularity") ?? defaults.query.granularity;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const datesProvided = params.has("from") || params.has("to");
  if (!isL7Granularity(granularity) || datesProvided && validateL7DateRange(from, to, today)) return defaults;
  const rawPage = params.get("page") ?? "";
  const page = /^[1-9]\d*$/.test(rawPage) && Number.isSafeInteger(Number(rawPage)) ? Number(rawPage) : defaults.page;
  const pageSize = L7_PAGE_SIZES.find(size => String(size) === params.get("pageSize")) ?? defaults.pageSize;
  return { query: { granularity, from: datesProvided ? from : defaults.query.from, to: datesProvided ? to : defaults.query.to }, page, pageSize };
}

function replaceSelection({ query, page, pageSize }: Selection) {
  if (window.location.pathname !== L7_PATH) return;
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries({ ...query, page, pageSize })) url.searchParams.set(key, String(value));
  // Let Next synchronize its canonical URL; passing its existing history state bypasses that update.
  if (url.href !== window.location.href) window.history.replaceState(null, "", url);
}

function sameDates(a: DateRange, b: DateRange) {
  return a.from === b.from && a.to === b.to;
}

export function useL7Reads() {
  const [timezone, setTimezone] = useState(() => businessZone().zoneId);
  const currentZone = useRef(timezone);
  const [calendarAttempt, setCalendarAttempt] = useState(0);
  const [initialSelection] = useState(() => defaultSelection(businessDay(0, timezone)));
  const [selection, setSelection] = useState<Selection | null>(null);
  const [draft, setDraft] = useState<DateRange>(initialSelection.query);
  const [dateError, setDateError] = useState<string | null>(null);
  const [body, setBody] = useState<L7BodyState>({ kind: "loading" });
  const [refreshing, setRefreshing] = useState(false);
  const selected = useRef<Selection | null>(null);
  const snapshot = useRef<Extract<L7BodyState, { kind: "ready" }> | null>(null);
  const active = useRef<AbortController | null>(null);

  const applySelection = useCallback((next: Selection) => {
    selected.current = next;
    setSelection(next);
    replaceSelection(next);
  }, []);

  const load = useCallback(async (query: L7Query, mode: "switch" | "refresh") => {
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    setRefreshing(mode === "refresh");
    if (mode === "switch") {
      snapshot.current = null;
      setBody({ kind: "loading" });
    }
    try {
      const result = await fetchL7ClientDownloads(query, request.signal);
      if (request.signal.aborted || !selected.current) return;
      const { from, to, granularity, timezone, rows } = result.data;
      currentZone.current = timezone;
      setTimezone(timezone);
      const next = { granularity, from, to };
      setDraft(value => sameDates(value, query) ? next : value);
      const page = Math.min(selected.current.page, Math.max(1, Math.ceil(rows.length / selected.current.pageSize)));
      applySelection({ ...selected.current, query: next, page });
      const ready = { kind: "ready" as const, ...result };
      snapshot.current = ready;
      setBody(ready);
    } catch (error) {
      if (request.signal.aborted || error instanceof AdminAuthEpochChangedError) return;
      if ((error as { status?: number })?.status === 403) {
        snapshot.current = null;
        setBody({ kind: "loading" });
        announcePermissionDenied(L7_PATH);
        return;
      }
      const reason = displayAdminReadError(error);
      const previous = snapshot.current;
      setBody(previous ? {
        ...previous, refreshFailed: { atClock: businessClock(Date.parse(previous.data.asOf), previous.data.timezone), reason },
      } : { kind: "error", reason });
    } finally {
      if (active.current === request) {
        active.current = null;
        setRefreshing(false);
      }
    }
  }, [applySelection]);

  useEffect(() => {
    const init = new AbortController();
    function restore() {
      if (window.location.pathname !== L7_PATH) return;
      const next = restoreSelection(new URLSearchParams(window.location.search), businessDay(0, currentZone.current));
      const previous = selected.current;
      applySelection(next);
      if (previous && l7Scope(previous.query) === l7Scope(next.query)) return;
      setDraft(next.query);
      setDateError(null);
      void load(next.query, "switch");
    }
    void fetchBusinessCalendar({ signal: init.signal }).then(calendar => {
      if (init.signal.aborted) return;
      currentZone.current = calendar.currentZoneId;
      setTimezone(currentZone.current);
      restore();
      window.addEventListener("popstate", restore);
      window.addEventListener("nexion-address-changed", restore);
    }, error => {
      if (!init.signal.aborted && !(error instanceof AdminAuthEpochChangedError)) {
        setBody({ kind: "error", reason: displayAdminReadError(error) });
      }
    });
    return () => {
      init.abort();
      const request = active.current;
      active.current = null;
      request?.abort();
      selected.current = null;
      window.removeEventListener("popstate", restore);
      window.removeEventListener("nexion-address-changed", restore);
    };
  }, [applySelection, load, calendarAttempt]);

  function refresh() {
    if (!selected.current && body.kind === "error") {
      setBody({ kind: "loading" });
      setCalendarAttempt(attempt => attempt + 1);
    } else if (!active.current && selected.current) void load(selected.current.query, "refresh");
  }

  function setQuery(query: L7Query, forceFirstPage = false) {
    const previous = selected.current;
    if (!previous) return;
    const changed = l7Scope(previous.query) !== l7Scope(query);
    applySelection({ query, page: changed || forceFirstPage ? 1 : previous.page, pageSize: previous.pageSize });
    void load(query, changed ? "switch" : "refresh");
  }

  function changeDraft(part: keyof DateRange, value: string) {
    setDraft(previous => ({ ...previous, [part]: value }));
    setDateError(null);
  }

  return {
    ...(selection ?? initialSelection),
    calendarBlocked: selection ? undefined : body.kind === "error" ? displayAdminReadError("BUSINESS_CALENDAR_UNAVAILABLE") : "正在加载…",
    body, refreshing, dateError, timezone, today: businessDay(0, timezone), draft,
    refresh,
    changeDraft,
    changeGranularity(granularity: L7Granularity) {
      const query = selected.current?.query;
      if (query && query.granularity !== granularity) setQuery({ ...query, granularity });
    },
    applyDate() {
      if (!selected.current || active.current) return;
      const reason = validateL7DateRange(draft.from, draft.to, businessDay(0, currentZone.current));
      setDateError(reason);
      if (!reason) setQuery({ ...selected.current.query, from: draft.from, to: draft.to });
    },
    clearFilters() {
      const defaults = defaultSelection(businessDay(0, currentZone.current));
      setDraft(defaults.query);
      setDateError(null);
      setQuery(defaults.query, true);
    },
    changePage(page: number) {
      const current = selected.current;
      if (!current || active.current || body.kind !== "ready" || body.refreshFailed) return;
      if (page >= 1 && page <= Math.ceil(body.data.rows.length / current.pageSize)) applySelection({ ...current, page });
    },
    changePageSize(pageSize: number) {
      const current = selected.current;
      if (!current || active.current || body.kind !== "ready" || body.refreshFailed) return;
      if (L7_PAGE_SIZES.some(size => size === pageSize) && pageSize !== current.pageSize) applySelection({ ...current, pageSize, page: 1 });
    },
  };
}
