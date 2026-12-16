"use client";

import { useEffect, useRef, useState } from "react";
import { fetchBusinessCalendar, type BusinessCalendarView } from "@/lib/admin/business-calendar-client";
import { businessClock, businessDay } from "@/lib/admin/business-time";
import { DAILY_REPORT_PATH, DailyReportError, fetchReport, isReportDate, shiftDay } from "@/lib/admin/daily-report-client";
import type { DailyReportSnapshot, DateRange } from "@/lib/admin/daily-report-types";
import { daysBetween } from "./model";
import type { Preset, ReportBody } from "./view";

type Selection = { preset: Exclude<Preset, "custom"> } | { preset: "custom"; range: DateRange };
const month: Selection = { preset: "month" };

export const networkFailure = "网络连接失败，请检查网络后重试。";
export const incompleteReport = "收到的数据不完整，已停止显示。";
const unavailable = "暂时没有加载到数据，请稍后重试。";
const errors: Record<string, string> = {
  DAILY_REPORT_RANGE_INVALID: "日期范围有误，请重新选择日期。",
  DAILY_REPORT_RANGE_TOO_LONG: "一次最多看 366 天，请缩短日期范围。",
};

export function readFailure(error: unknown) {
  if (error instanceof DailyReportError) return errors[error.reasonCode] ?? (error.httpStatus === 0 ? networkFailure : unavailable);
  if (error instanceof Error && error.message === "DAILY_REPORT_RESPONSE_INVALID") return incompleteReport;
  if (error instanceof Error && error.message === "BUSINESS_CALENDAR_RESPONSE_INVALID") return incompleteReport;
  if (error instanceof Error && error.message.includes("网络连接失败")) return networkFailure;
  return unavailable;
}

export function dateRangeProblem({ from, to }: DateRange) {
  if (!isReportDate(from)) return "还没选开始日期";
  if (!isReportDate(to)) return "还没选结束日期";
  if (from > to) return "开始日期不能晚于结束日期";
  if (daysBetween(from, to) >= 366) return "最长 366 天，请缩短";
}

function readSelection(params: URLSearchParams): Selection {
  const preset = params.get("period");
  if (preset === "last-month" || preset === "30d") return { preset };
  if (preset === "custom" || (!preset && (params.has("from") || params.has("to")))) {
    const range = { from: params.get("from") ?? "", to: params.get("to") ?? "" };
    if (!dateRangeProblem(range)) return { preset: "custom", range };
  }
  return month;
}

function saveSelection(selection: Selection) {
  const url = new URL(window.location.href);
  url.searchParams.delete("period");
  url.searchParams.delete("from");
  url.searchParams.delete("to");
  if (selection.preset !== "month") url.searchParams.set("period", selection.preset);
  if (selection.preset === "custom") {
    url.searchParams.set("from", selection.range.from);
    url.searchParams.set("to", selection.range.to);
  }
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
}

function selectedRange(selection: Selection, today: string): DateRange {
  if (selection.preset === "custom") return selection.range;
  const first = `${today.slice(0, 7)}-01`;
  if (selection.preset === "last-month") {
    const to = shiftDay(first, -1);
    return { from: `${to.slice(0, 7)}-01`, to };
  }
  return { from: selection.preset === "30d" ? shiftDay(today, -29) : first, to: today };
}

export function useReportReads(onForbidden: (area: "read" | "calendar") => Promise<void>) {
  const [selection, setSelection] = useState<Selection>(month);
  const active = useRef(new AbortController());
  const applied = useRef<Selection>(month);
  const initial = useRef(false);
  const [body, setBody] = useState<ReportBody>({ kind: "loading" });
  const [calendar, setCalendar] = useState<BusinessCalendarView | null>(null);
  const calendarRef = useRef<BusinessCalendarView | null>(null);
  const [today, setToday] = useState<string | null>(null);
  const [statisticsStart, setStatisticsStart] = useState("");
  const [chosen, setChosen] = useState<DateRange>();
  const [custom, setCustom] = useState<DateRange | null>(null);
  const [loadedClock, setLoadedClock] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string>();
  const snapshotRef = useRef<DailyReportSnapshot | null>(null);
  const [snapshot, setSnapshot] = useState<DailyReportSnapshot | null>(null);
  const forbiddenRef = useRef(onForbidden);
  forbiddenRef.current = onForbidden;

  function publishSnapshot(next: DailyReportSnapshot | null) {
    snapshotRef.current = next;
    setSnapshot(next);
  }

  async function readCalendar(signal: AbortSignal) {
    const config = await fetchBusinessCalendar({ signal });
    signal.throwIfAborted();
    if (!calendarRef.current) {
      calendarRef.current = config;
      setCalendar(config);
      setToday(businessDay(0, config.currentZoneId));
    }
    return config;
  }

  async function load(next: Selection, mode: "initial" | "switch" | "refresh", rereadCalendar = false) {
    active.current.abort();
    const request = new AbortController();
    active.current = request;
    setRefreshing(mode === "refresh");
    setRefreshError(undefined);
    if (mode !== "refresh") {
      publishSnapshot(null);
      setLoadedClock(null);
      setBody({ kind: "loading", switching: mode === "switch" });
    } else {
      // 从读取失败重读（含备注抽屉补读到日历后）：等回包期间写加载中，不再留着旧的失败说明（ST-31）。
      setBody(current => current.kind === "calendar-error" || current.kind === "error" ? { kind: "loading", switching: false } : current);
    }
    let config = calendarRef.current;
    if (!config || rereadCalendar) {
      try {
        config = await readCalendar(request.signal);
        if (request.signal.aborted) return false;
      } catch (error) {
        if (!request.signal.aborted) {
          if ((error as { httpStatus?: number })?.httpStatus === 403) await forbiddenRef.current("calendar");
          if (!request.signal.aborted) {
            const previous = snapshotRef.current;
            const reason = readFailure(error);
            if (mode === "refresh" && previous) {
              setBody({ kind: "ready", report: previous, refreshFailed: true });
              setRefreshError(reason);
            } else {
              setBody({ kind: "calendar-error", reason });
            }
            setRefreshing(false);
          }
        }
        return false;
      }
    }
    try {
      const businessToday = businessDay(0, config.currentZoneId);
      const range = selectedRange(next, businessToday);
      if (mode !== "refresh" || !snapshotRef.current) {
        setToday(businessToday);
        setChosen(range);
      }
      const result = await fetchReport(range, config, request.signal);
      if (request.signal.aborted) return false;
      calendarRef.current = config;
      setCalendar(config);
      setChosen(range);
      setStatisticsStart(result.statisticsStart);
      setToday(result.today);
      setLoadedClock(businessClock(Date.now(), config.currentZoneId));
      publishSnapshot(result.report);
      setBody(result.report ? { kind: "ready", report: result.report }
        : { kind: "empty", chosen: range, statisticsStart: result.statisticsStart, future: range.from > result.today });
      return true;
    } catch (error) {
      if (request.signal.aborted) return false;
      if (error instanceof DailyReportError && error.httpStatus === 403) await forbiddenRef.current("read");
      if (request.signal.aborted) return false;
      const previous = snapshotRef.current;
      if (mode === "refresh" && previous) {
        setBody({ kind: "ready", report: previous, refreshFailed: true });
        setRefreshError(readFailure(error));
      } else if (error instanceof DailyReportError && error.reasonCode === "DAILY_REPORT_NOT_READY") {
        setBody({ kind: "not-ready" });
      } else {
        const goMonth = error instanceof DailyReportError && Object.hasOwn(errors, error.reasonCode);
        setBody({ kind: "error", reason: readFailure(error), goMonth });
      }
      return false;
    } finally {
      if (!request.signal.aborted) setRefreshing(false);
    }
  }

  function apply(next: Selection) {
    applied.current = next;
    setSelection(next);
    setCustom(null);
    saveSelection(next);
    void load(next, "switch");
  }

  useEffect(() => {
    const restore = () => {
      if (window.location.pathname !== DAILY_REPORT_PATH) return;
      const next = readSelection(new URLSearchParams(window.location.search));
      if (initial.current && JSON.stringify(applied.current) === JSON.stringify(next)) return;
      const mode = initial.current ? "switch" : "initial";
      initial.current = true;
      applied.current = next;
      setSelection(next);
      setCustom(null);
      saveSelection(next);
      void load(next, mode);
    };
    restore();
    window.addEventListener("popstate", restore);
    window.addEventListener("nexion-address-changed", restore);
    return () => {
      initial.current = false;
      active.current.abort();
      window.removeEventListener("popstate", restore);
      window.removeEventListener("nexion-address-changed", restore);
    };
  }, []);

  const customBlocked = custom
    ? dateRangeProblem(custom) ?? (!today || !statisticsStart ? "统计起点还没加载出来，暂时不能应用"
      : custom.from < statisticsStart || custom.to > today ? `只能选 ${statisticsStart} 至今天的日期` : undefined)
    : undefined;
  return {
    body, snapshot, calendar, readCalendar, today, statisticsStart, chosen, loadedClock, refreshing, refreshError, preset: selection.preset,
    customDraft: custom && { ...custom, min: statisticsStart, max: today ?? "", blocked: customBlocked },
    setCustom({ from, to }: DateRange) { setCustom({ from, to }); },
    selectPreset(preset: Preset) {
      if (preset === "custom") {
        setCustom((draft) => draft ?? (applied.current.preset === "custom" ? applied.current.range : { from: "", to: "" }));
      } else if (applied.current.preset !== preset) {
        apply({ preset });
      } else {
        setCustom(null);
      }
    },
    applyCustom() { if (custom && !customBlocked) apply({ preset: "custom", range: custom }); },
    goMonth() { apply(month); },
    reload() { return load(applied.current, "refresh"); },
    refresh() { return load(applied.current, "refresh", true); },
    clear() { active.current.abort(); publishSnapshot(null); setLoadedClock(null); setBody({ kind: "loading" }); },
  };
}
