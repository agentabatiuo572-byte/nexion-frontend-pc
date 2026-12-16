"use client";

import { useEffect, useRef, useState } from "react";
import { DailyReportError, fetchReportRemarks, isReportDate, parseRemark } from "@/lib/admin/daily-report-client";
import type { BusinessCalendarView } from "@/lib/admin/business-calendar-client";
import type { Operator, Remark } from "@/lib/admin/daily-report-types";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { toast } from "@/lib/store/ui";
import { differentFields, draftFrom, emptyDraft, lockedByReportAttempt, nextYear, remarkDateProblem, remarkIntent, type ReportAttempt } from "./operations";
import { incompleteReport, readFailure } from "./read-report";
import { visibleLength, type RemarkDraft, type RemarksDrawerState } from "./remarks";

type FormState = Extract<RemarksDrawerState, { view: "form" }> & {
  remark?: Remark;
  overlap?: NonNullable<Extract<RemarksDrawerState, { view: "form" }>["overlap"]> & { id: number };
};
type ListState = Extract<RemarksDrawerState, { view: "list" }>;
type DeleteState = { remark: Remark; fromList: boolean; conflictBy?: Operator; error?: string };
type Feedback = { kind: "deleted" | "readback" | "rejected"; title: string; fromList: boolean; recheckOverlapId?: number };
const fieldError = "活动备注没填对，请检查名称、起止日期和说明";
const deleted = "这段备注已被删除";

export function useReportEdits(options: {
  calendar: BusinessCalendarView | null; today: string | null; canWrite: boolean; blocked?: string;
  pending: readonly ReportAttempt[];
  readCalendar: (signal: AbortSignal) => Promise<BusinessCalendarView>;
  reloadReport: () => Promise<boolean>; onForbidden: (area: "read" | "write" | "calendar") => Promise<void>;
}) {
  const [listOpen, setListOpen] = useState(false);
  const [list, setList] = useState<ListState>({ view: "list", status: "loading", remarks: [] });
  const [listStart, setListStart] = useState("");
  const [form, setForm] = useState<FormState | null>(null);
  const [parentDraft, setParentDraft] = useState<FormState | null>(null);
  const [deletion, setDeletion] = useState<DeleteState | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [conflictReading, setConflictReading] = useState(false);
  const reading = useRef<AbortController | null>(null);
  const { calendar, today, canWrite, blocked, pending } = options;
  const locked = (remark: Pick<Remark, "startDate" | "endDate" | "id">) => lockedByReportAttempt(pending, remark, remark.id);
  const latestDate = today ? nextYear(today) : undefined;

  useEffect(() => () => reading.current?.abort(), []);

  function closeForm() {
    setForm(null);
    setParentDraft(null);
  }

  function closeAll() {
    reading.current?.abort();
    closeForm();
    setListOpen(false);
    setList({ view: "list", status: "loading", remarks: [] });
    setListStart("");
    setDeletion(null);
    setFeedback(null);
  }

  async function loadList(retry = false) {
    reading.current?.abort();
    const request = new AbortController();
    reading.current = request;
    setList({ view: "list", status: "loading", remarks: [] });
    const fail = (error: string) => setList({ view: "list", status: "error", remarks: [], error });
    const calendarFailure = () => fail(displayAdminReadError("BUSINESS_CALENDAR_UNAVAILABLE"));
    let config = calendar;
    try {
      if (!config && retry) {
        config = await options.readCalendar(request.signal);
        // 日报主区也因缺日历停在错误态，补读到日历后一起重读，不再说日历没加载出来。
        void options.reloadReport();
      }
      if (request.signal.aborted) return null;
      if (!config) {
        calendarFailure();
        return null;
      }
      const result = await fetchReportRemarks(config, request.signal);
      if (request.signal.aborted) return null;
      setListStart(result.statisticsStart);
      setList({ view: "list", status: "ready", remarks: result.remarks });
      return result;
    } catch (error) {
      if (!request.signal.aborted) {
        if ((error as { httpStatus?: number })?.httpStatus === 403) await options.onForbidden(config ? "read" : "calendar");
        if (!request.signal.aborted) {
          if (config) fail(readFailure(error));
          else calendarFailure();
        }
      }
      return null;
    }
  }

  async function openRemarks() {
    closeForm();
    setListOpen(true);
    await loadList();
  }

  function openAdd() {
    if (!canWrite || blocked || list.status !== "ready") return;
    setFeedback(null);
    setForm({ view: "form", mode: "add", fromList: true, draft: emptyDraft });
  }

  function openEdit(remark: Remark, fromList: boolean, hasFreshList = fromList) {
    if (!canWrite || blocked || locked(remark)) return;
    if (!hasFreshList) void loadList();
    setFeedback(null);
    const original = draftFrom(remark);
    setForm({ view: "form", mode: "edit", remark, fromList, draft: original, original });
  }

  function openDelete(remark: Remark, fromList: boolean) {
    if (!canWrite || blocked || locked(remark)) return;
    setFeedback(null);
    setDeletion({ remark, fromList });
  }

  function changeDraft(draft: RemarkDraft) {
    if (!form) return;
    const datesChanged = draft.startDate !== form.draft.startDate || draft.endDate !== form.draft.endDate;
    const fieldErrors = {
      name: draft.name === form.draft.name ? form.fieldErrors?.name : undefined,
      dates: datesChanged ? undefined : form.fieldErrors?.dates,
      description: draft.description === form.draft.description ? form.fieldErrors?.description : undefined,
    };
    setForm({ ...form, draft, fieldErrors, error: undefined, overlap: datesChanged ? undefined : form.overlap });
  }

  async function openOverlap() {
    const id = form?.overlap?.id;
    if (!form || !id || !canWrite || blocked || (form.overlap && locked(form.overlap)) || conflictReading) return;
    setConflictReading(true);
    try {
      const result = await loadList();
      if (!result) {
        setForm((current) => current && ({ ...current, error: "那段备注加载失败，请重试" }));
        return;
      }
      const remark = result.remarks.find((entry) => entry.id === id);
      if (!remark) {
        setForm((current) => current && withListOverlap({ ...current, error: deleted }, result.remarks));
        return;
      }
      setParentDraft(form);
      openEdit(remark, form.fromList, true);
    } finally {
      setConflictReading(false);
    }
  }

  const formBlocked = blocked ?? (!listStart ? "活动备注加载失败，请先重试" : undefined)
    ?? (form && lockedByReportAttempt(pending, form.draft, form.remark?.id)
      ? "这段备注上次操作的结果尚未确认，请先在待确认条里处理。" : undefined);
  function formIntent() {
    if (!canWrite || !form || formBlocked || form.overlap || Object.values(form.fieldErrors ?? {}).some(Boolean)
      || !latestDate || remarkDateProblem(form.draft, listStart, latestDate)
      || !isReportDate(form.draft.startDate) || !isReportDate(form.draft.endDate)
      || visibleLength(form.draft.name) < 1 || visibleLength(form.draft.name) > 20 || visibleLength(form.draft.description) > 200
     ) return;
    const draft = { ...form.draft, name: form.draft.name.trim(), description: form.draft.description.trim() };
    if (form.original && !differentFields(draft, form.original).length) return;
    return remarkIntent(form.mode, form.fromList, form.remark, form.draft);
  }

  async function refreshAfterWrite(fromList: boolean) {
    const [report, remarks] = await Promise.all([
      options.reloadReport(),
      fromList ? loadList() : Promise.resolve(true),
    ]);
    return { ok: !!report && !!remarks, remarks: typeof remarks === "object" ? remarks?.remarks : undefined };
  }

  function withListOverlap(current: FormState, remarks: readonly Remark[]): FormState {
    const { draft } = current;
    const overlap = remarks.find(entry => entry.id !== current.remark?.id
      && entry.startDate <= draft.endDate && entry.endDate >= draft.startDate);
    return { ...current, overlap: overlap ? { ...overlap, canOpen: true } : undefined };
  }

  function restoreParent(remarks?: readonly Remark[], error?: string) {
    if (!parentDraft) return false;
    const restored = error ? { ...parentDraft, error } : parentDraft;
    setForm(remarks ? withListOverlap(restored, remarks) : restored);
    setParentDraft(null);
    return true;
  }

  function recheckOverlap(id: number | undefined, remarks?: readonly Remark[]) {
    if (id === undefined || !remarks) return;
    setForm(current => current?.overlap?.id === id ? withListOverlap(current, remarks) : current);
  }

  async function saved(attempt: ReportAttempt, savedRemark: Remark, replay: boolean) {
    if (attempt.action === "export") return;
    const fromList = attempt.fromList;
    const removed = attempt.action === "delete";
    const returnsToParent = !replay && !!parentDraft;
    const overlapId = (returnsToParent || (replay && form?.overlap?.id === savedRemark.id)) ? savedRemark.id : undefined;
    if (!replay) {
      if (!returnsToParent) setForm(null);
      setDeletion(null);
    }
    const result = await refreshAfterWrite(fromList || overlapId !== undefined);
    if (returnsToParent) restoreParent(result.remarks);
    else recheckOverlap(overlapId, result.remarks);
    if (!result.ok) {
      setFeedback({ kind: "readback", fromList, recheckOverlapId: overlapId,
        title: removed ? "已删除，最新内容暂时加载不到，请刷新核对。" : "已保存，最新内容暂时加载不到，请刷新核对。" });
    } else {
      const name = `「${savedRemark.name}」`;
      toast.success(removed ? `已删除活动备注${name}` : attempt.action === "edit" ? `已保存${name}的修改`
        : today && savedRemark.startDate > today ? `已添加活动备注${name}，还没到开始日期，可以在「查看活动备注」里找到` : `已添加活动备注${name}`);
    }
  }

  async function rejected(attempt: ReportAttempt, error: DailyReportError, replay: boolean) {
    if (attempt.action === "export") return;
    const { action, draft, remark, fromList } = attempt;
    const reason = error.reasonCode;
    if (reason === "DAILY_REPORT_REMARK_NOT_FOUND") {
      const returnsToParent = !replay && !!parentDraft;
      const overlapId = returnsToParent || (replay && form?.overlap?.id === remark?.id) ? remark?.id : undefined;
      if (!replay) {
        if (fromList) setListOpen(true);
        if (!returnsToParent) closeForm();
        setDeletion(null);
      }
      const result = await refreshAfterWrite(fromList || overlapId !== undefined);
      if (returnsToParent) restoreParent(result.remarks, deleted);
      else recheckOverlap(overlapId, result.remarks);
      if (!returnsToParent || !result.ok) setFeedback({ kind: "deleted", fromList, title: deleted, recheckOverlapId: overlapId });
      return;
    }
    // A waiting command's editor was closed when its result became unknown.
    // Another open editor belongs to a separate draft.
    if (replay && (form || deletion)) {
      setFeedback({ kind: "rejected", fromList, title: displayAdminError(error) });
      return;
    }
    const data = error.data as { latest?: unknown; conflict?: { id: number; name: string; startDate: string; endDate: string }; field?: string } | null;
    let latest: Remark | undefined;
    let problem: string | undefined;
    if (reason === "DAILY_REPORT_REMARK_VERSION_CONFLICT" && calendar && today) {
      try {
        latest = parseRemark(data?.latest, calendar.currentZoneId, today);
        if (latest.id !== remark?.id) latest = undefined;
      } catch {
        problem = incompleteReport;
      }
    }

    if (action === "delete" && remark) {
      if (fromList) setListOpen(true);
      setDeletion(latest ? { remark: latest, fromList, conflictBy: latest.updatedBy }
        : { remark, fromList, error: problem ?? displayAdminError(error) });
      return;
    }
    if (!draft) return;
    if (fromList) setListOpen(true);
    const original = remark ? draftFrom(remark) : undefined;
    let next: FormState = { view: "form", mode: action === "edit" ? "edit" : "add", fromList, draft, remark, original };
    if (latest && original) {
      const latestDraft = draftFrom(latest);
      const labels = { name: "名称", dates: "起止日期", description: "说明" };
      const changed = differentFields(draft, original).filter((field) => differentFields(draft, latestDraft).includes(field));
      next = { ...next, remark: latest, original: latestDraft, draft: latestDraft,
        conflict: { by: latest.updatedBy, atText: latest.updatedAtText.full,
          what: differentFields(latestDraft, original).map(field => labels[field]).join("、") || "内容",
          mine: draft, changed },
      };
    } else if (reason === "DAILY_REPORT_REMARK_OVERLAP" && Number.isSafeInteger(data?.conflict?.id)
        && typeof data?.conflict?.name === "string" && isReportDate(data.conflict.startDate) && isReportDate(data.conflict.endDate)) {
      const conflict = data.conflict;
      next.overlap = { ...conflict, canOpen: canWrite && !locked(conflict) };
    } else if (reason === "DAILY_REPORT_REMARK_INVALID") {
      const field = data?.field;
      const count = visibleLength(draft.name);
      const description = visibleLength(draft.description);
      if (field === "name") next.fieldErrors = { name: count ? `名称最多 20 字，现在 ${count} 字` : "请填写名称" };
      else if (field === "description") next.fieldErrors = { description: `说明最多 200 字，现在 ${description} 字` };
      else if (field === "startDate" || field === "endDate") next.fieldErrors = { dates: latestDate
        ? remarkDateProblem(draft, listStart, latestDate) ?? fieldError : fieldError };
      else next.error = fieldError;
    } else next.error = problem ?? displayAdminError(error);
    setForm(next);
    if (!listStart) void loadList();
  }

  return {
    state: form?.overlap
      ? { ...form, overlap: { ...form.overlap, canOpen: canWrite && !locked(form.overlap) } }
      : form ?? (listOpen ? list : null),
    deletion, feedback, listStart, latestDate, conflictReading, formBlocked,
    returningToDraft: !!parentDraft, formIntent,
    lockedListIds: list.remarks.filter(locked).map(remark => remark.id),
    openRemarks, openAdd, openEdit, openDelete, changeDraft, openOverlap, closeAll, loadList,
    close() { if (form) { if (!restoreParent(list.status === "ready" ? list.remarks : undefined)) closeForm(); } else setListOpen(false); },
    discardDraft: closeForm,
    cancelDelete() { setDeletion(null); },
    closeForUnknown() {
      if (!restoreParent()) {
        closeForm();
        setListOpen(false);
      }
      setDeletion(null);
    },
    setError(error: string) {
      if (deletion) setDeletion({ ...deletion, error });
      else if (form) setForm({ ...form, error });
    },
    async retryFeedback() {
      if (!feedback) return;
      const outcome = await refreshAfterWrite(feedback.fromList || feedback.recheckOverlapId !== undefined);
      recheckOverlap(feedback.recheckOverlapId, outcome.remarks);
      if (outcome.ok) setFeedback(null);
    },
    saved, rejected,
  };
}
