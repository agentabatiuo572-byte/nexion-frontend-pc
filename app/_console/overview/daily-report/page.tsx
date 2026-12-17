"use client";

import { useEffect, useRef, useState } from "react";
import { AdminIdentityInline, Button, Notice } from "@/app/components/rd";
import { fetchA2ReasonPolicy, visibleReasonLength } from "@/lib/admin/a2-client";
import { businessStamp } from "@/lib/admin/business-time";
import {
  DAILY_REPORT_PATH, DailyReportError, parseExportReceipt, parseRemark, sendDailyReportMutation,
} from "@/lib/admin/daily-report-client";
import type { DailyReportSnapshot, ExportReceipt } from "@/lib/admin/daily-report-types";
import { displayAdminError } from "@/lib/admin/error-messages";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { isRetryExpired, RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { canAccessResolvedPath, resolveVisibleDomains } from "@/lib/nav/console-nav";
import { requestPageRefresh } from "@/lib/nav/leave-navigation";
import { useAdminAuth, type AdminSession } from "@/lib/store/admin-auth";
import { toast } from "@/lib/store/ui";
import { LeaveDialog, useLeaveGuard, type EditorSwitch, type LeaveSaveContinuation } from "@/app/components/domain-views/i-tabs/i5-writes";
import { useReportEdits } from "./edit-remarks";
import { ExportModal } from "./export";
import {
  canExportReport, canReadReport, canReplay, canWriteRemarks, captureAttempt, clearFrozenAttempts,
  exportDenied, exportIntent, lockedByReportAttempt, remarkDateProblem, remarkIntent, reportAttempts,
  rereadReportSession, storeFailed, storeFailedReason, writeDenied, type Intent, type ReportAttempt,
} from "./operations";
import { incompleteReport, networkFailure, useReportReads } from "./read-report";
import { DeleteRemarkModal, PendingBar, RemarksDrawer, remarkSaveBlock, unsavedDraft } from "./remarks";
import { blockedFor, DailyReportView, exportBlockedReason, writeBlockedReason } from "./view";

const exportPendingText = "上次导出的结果尚未确认，请先在待确认条里处理";

type ExportDialog = {
  snapshot: DailyReportSnapshot;
  reason: string;
  rule: "loading" | "failed" | { min: number; max: number };
  reasonError?: string;
  rejected?: string;
  invalidSnapshot?: boolean;
};

type Delivery = {
  snapshot: DailyReportSnapshot;
  receipt: ExportReceipt;
  file?: Blob;
  state: "generating" | "generation-failed" | "download-failed" | "started";
};

function PendingCommandNotice({ record, session, zone, allowed, submitting, onRetry }: {
  record: ReportAttempt; session: AdminSession; zone: string | undefined; allowed: boolean; submitting: boolean; onRetry: () => void;
}) {
  const isExport = record.action === "export";
  const snapshot = isExport ? record.snapshot : undefined;
  const name = isExport ? undefined : record.draft?.name ?? record.remark?.name;
  const when = zone ? businessStamp(record.createdAt, zone).slice(5) : "—";
  const action = record.action === "delete" ? "删除" : record.action === "add" ? "添加" : "编辑";
  const description = isExport
    ? "登记结果尚未确认，可能已经登记。点「按原操作重试」会按确认时冻结的内容原样重发，不会登记两次；确认登记成功后才生成文件。"
    : record.action === "delete"
      ? "删除结果尚未确认，可能已经删除。点「按原操作重试」会原样重发，不会重复执行。"
      : "保存结果尚未确认，可能已经保存。点「按原操作重试」会原样重发，不会存两份。";
  const title = isExport ? `导出经营日报${snapshot ? `（${snapshot.from} 至 ${snapshot.to}）` : ""}尚未确认`
    : `${action}活动备注「${name}」尚未确认`;
  // 操作记录按角色收窄到各自的域（A2AccessPolicy），B6 的记录在 B 域：只有超管一定查得到，其他账号走超管协助的说法。
  const canReadAudit = (session.role === "super" || session.role === "superadmin") && canAccessResolvedPath(resolveVisibleDomains(session), "/platform/audit");
  const expiry = canReadAudit ? RETRY_EXPIRED_TEXT
    : "已超过 24 小时，不能再重试，请刷新核对或联系超级管理员到「操作记录与审批」查证。";
  const denied = isExport ? exportDenied : writeDenied;
  const auditInstruction = canReadAudit ? "请到「操作记录与审批」核对。" : "请刷新核对或联系超级管理员到「操作记录与审批」查证。";
  const rejected = record.replayRejection === "IDEMPOTENCY_KEY_PAYLOAD_MISMATCH"
    ? `这次重试的内容和原操作不一样，本次未执行。原操作的记录和锁都留着，${auditInstruction}`
    : record.replayRejection ? `${denied}，本次未执行。原操作的记录和锁都留着，${auditInstruction}` : undefined;
  const blocked = rejected ?? (!allowed ? denied : undefined);
  return <PendingBar
    title={title} text={blocked ?? description} opId={record.commandKey} retrying={submitting}
    retryBlocked={blocked} expired={isRetryExpired(record) ? expiry : undefined}
    meta={<><AdminIdentityInline identity={record.actor.nameIdentity} fallback={`${record.actor.name} ${record.actor.account}`} />{` · ${when} 提交${snapshot
      ? ` · ${snapshot.days.length} 天，截至 ${snapshot.asOfClock}，${snapshot.remarks.length ? "含活动备注" : "无活动备注"}` : ""} · 记在这个浏览器标签页，关掉${isExport ? "确认框" : "抽屉"}、刷新页面都还在`}</>}
    onRetry={onRetry}
  />;
}

function ReportPage({ session }: { session: AdminSession }) {
  const [writeDeniedHere, setWriteDeniedHere] = useState(false);
  const [exportDeniedHere, setExportDeniedHere] = useState(false);
  const [dialog, setDialog] = useState<ExportDialog | null>(null);
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState(() => reportAttempts.list());
  const [, renderExpires] = useState(0);
  const inFlight = useRef<string | null>(null);
  const alive = useRef(false);
  const adminId = session.adminId;
  const readAllowed = canReadReport(session);
  const writeAllowed = !writeDeniedHere && canWriteRemarks(session);
  const exportAllowed = !exportDeniedHere && canExportReport(session);
  const reads = useReportReads(onForbidden);
  const pendingExport = pending.some((entry) => entry.action === "export");
  const lockedIds = reads.snapshot?.remarks.filter(remark => lockedByReportAttempt(pending, remark, remark.id)).map(remark => remark.id);
  const writeBlocked = reads.refreshing ? "正在刷新，稍候即可保存" : writeBlockedReason(reads.body);
  const edits = useReportEdits({
    calendar: reads.calendar, today: reads.today, canWrite: writeAllowed, blocked: writeBlocked,
    pending, readCalendar: reads.readCalendar, reloadReport: reads.reload, onForbidden,
  });
  const [openBand, setOpenBand] = useState<number | null>(null);
  // 草稿的离开保护（OP-29～31）：取消、×、返回列表、切页面标签、关标签、侧栏和面包屑跳转、刷新都先问；「去改那段」时原草稿也算没保存。
  const formUnsaved = unsavedDraft(edits.state);
  const leaveDirty = formUnsaved || edits.returningToDraft;
  const leaveSwitch = useRef<EditorSwitch | null>(null);
  const leave = useLeaveGuard(leaveDirty, edits.close, leaveSwitch, undefined, Boolean(busy) && leaveDirty);
  // 抽屉开着时点页面上会顶掉草稿的控件（页头「查看活动备注」、带子上的编辑和删除）：有改动先问，没改直接去（同 H4 的 attempt）。
  const leaveTo = (next: () => void) => { if (leaveDirty) leaveSwitch.current?.attempt(next); else next(); };

  useEffect(() => {
    alive.current = true;
    setPending(reportAttempts.list());
    return () => {
      alive.current = false;
      const current = useAdminAuth.getState().session;
      if (current?.adminId === adminId && !canReadReport(current)) clearFrozenAttempts();
    };
  }, [adminId]);

  useEffect(() => {
    const soonest = Math.min(...pending.filter(record => !isRetryExpired(record)).map(record => record.expiresAt));
    if (!Number.isFinite(soonest)) return;
    const timer = window.setTimeout(() => renderExpires((revision) => revision + 1), Math.max(0, soonest - Date.now()));
    return () => window.clearTimeout(timer);
  }, [pending]);

  async function onForbidden(area: "read" | "write" | "export" | "calendar" | "policy", recheckOnly = false) {
    const fresh = await rereadReportSession(adminId).catch(() => undefined);
    if (!alive.current || fresh === null) return;
    if (area === "read" || (fresh && !canReadReport(fresh.session))) {
      clearFrozenAttempts();
      reads.clear();
      edits.closeAll();
      setOpenBand(null);
      setDialog(null);
      setDelivery(null);
      if (fresh) useAdminAuth.getState().signIn(fresh);
      if (!fresh || canReadReport(fresh.session)) announcePermissionDenied(DAILY_REPORT_PATH);
      return;
    }
    if ((!recheckOnly && area === "write") || (fresh && !canWriteRemarks(fresh.session) && writeAllowed)) {
      edits.closeAll();
      setWriteDeniedHere(true);
      toast.warn(writeDenied);
    }
    if ((!recheckOnly && area === "export") || (fresh && !canExportReport(fresh.session) && exportAllowed)) {
      setDialog(null);
      setDelivery(null);
      setExportDeniedHere(true);
      toast.warn(exportDenied);
    }
    if (fresh) useAdminAuth.getState().signIn(fresh);
  }

  function showExport() {
    if (!exportAllowed || pendingExport || !reads.snapshot || reads.refreshing || exportBlockedReason(reads.body)) return;
    const snapshot = reads.snapshot;
    setDialog({ snapshot, reason: "", rule: "loading" });
    void fetchA2ReasonPolicy().then((rule) => {
      setDialog(current => current?.snapshot === snapshot
        ? { ...current, rule: { min: Math.max(8, rule.minChars), max: Math.min(200, rule.maxChars) } } : current);
    }, (error: { httpStatus?: number; status?: number }) => {
      if (error?.httpStatus === 403 || error?.status === 403) void onForbidden("policy");
      setDialog(current => current?.snapshot === snapshot ? { ...current, rule: "failed" } : current);
    });
  }

  function onRejectedExport(attempt: ReportAttempt, error: DailyReportError) {
    if (attempt.action !== "export" || !attempt.snapshot) return;
    const snapshot = attempt.snapshot;
    const reason = (JSON.parse(attempt.request.body ?? "{}") as { reason?: string }).reason ?? "";
    const data = error.data as { minChars?: number; maxChars?: number } | null;
    const message = error.reasonCode;
    const invalidSnapshot = message === "DAILY_REPORT_EXPORT_SNAPSHOT_UNKNOWN";
    const policy = message === "DAILY_REPORT_EXPORT_REASON_INVALID"
      && typeof data?.minChars === "number" && typeof data?.maxChars === "number"
      ? { min: data.minChars, max: data.maxChars } : undefined;
    const rejected = invalidSnapshot ? "这份数据已过期，请关掉确认框、刷新日报后重新导出"
      : message === "DAILY_REPORT_EXPORT_INVALID" ? "这份数据的日期范围或截至时间有误，请关掉确认框、刷新日报后重新导出"
      : displayAdminError(error).replace(/[。]+$/, "");
    setDialog(current => ({
      snapshot, reason, invalidSnapshot,
      rule: policy ?? current?.rule ?? "failed",
      reasonError: policy ? `操作理由要 ${policy.min}–${policy.max} 字，请修改后再登记` : undefined,
      rejected: policy ? undefined : rejected,
    }));
  }

  async function deliver(current: Delivery, recheck: boolean, epoch: number) {
    const active = () => alive.current && useAdminAuth.getState().authEpoch === epoch
      && useAdminAuth.getState().session?.adminId === adminId
      && !useAdminAuth.getState().logoutPending && !useAdminAuth.getState().logoutUnknown
      && canExportReport(useAdminAuth.getState().session);
    if (recheck) {
      try {
        const fresh = await rereadReportSession(adminId);
        if (!fresh || !alive.current) return;
        if (!canExportReport(fresh.session)) {
          if (!canReadReport(fresh.session)) {
            clearFrozenAttempts();
            reads.clear();
            edits.closeAll();
            setOpenBand(null);
          }
          setDialog(null);
          setDelivery(null);
          setExportDeniedHere(true);
          useAdminAuth.getState().signIn(fresh);
          if (canReadReport(fresh.session)) toast.warn(exportDenied);
          return;
        }
        useAdminAuth.getState().signIn(fresh);
        epoch = useAdminAuth.getState().authEpoch;
      } catch {
        toast.error(networkFailure);
        return;
      }
    }
    if (!active()) return;
    setDelivery({ ...current, state: "generating" });
    let file = current.file;
    try {
      const workbook = await import("./workbook");
      file ??= await workbook.generateDailyReportWorkbook(current.snapshot, current.receipt);
      if (!active()) return;
      try {
        workbook.downloadDailyReportWorkbook(file, current.snapshot);
        setDelivery({ ...current, file, state: "started" });
      } catch {
        setDelivery({ ...current, file, state: "download-failed" });
      }
    } catch {
      if (active()) setDelivery({ ...current, state: "generation-failed" });
    }
  }

  async function run(attempt: ReportAttempt, replay: boolean) {
    const auth = useAdminAuth.getState();
    const area = attempt.action === "export" ? "export" : "write";
    const allowed = area === "export" ? exportAllowed : writeAllowed;
    if (!allowed || inFlight.current || auth.session?.adminId !== adminId || auth.logoutPending || auth.logoutUnknown
      || (replay && !canReplay(attempt))) return;
    const command = attempt.commandKey;
    const active = () => alive.current && useAdminAuth.getState().authEpoch === auth.authEpoch
      && !useAdminAuth.getState().logoutPending && !useAdminAuth.getState().logoutUnknown;
    const settle = () => {
      reportAttempts.forget(attempt.fingerprint, command);
      setPending(reportAttempts.list());
    };
    inFlight.current = command;
    setBusy(command);
    try {
      let raw: unknown;
      try {
        raw = await sendDailyReportMutation(attempt.request, command);
      } catch (error) {
        if (!active()) return;
        if (!(error instanceof DailyReportError)) {
          if (area === "export") setDialog(null);
          else if (!replay) edits.closeForUnknown();
          setPending(reportAttempts.list());
          return;
        }
        if (error.httpStatus === 403 || error.httpStatus === 401 || error.reasonCode === "IDEMPOTENCY_KEY_PAYLOAD_MISMATCH") {
          if (replay || error.reasonCode === "IDEMPOTENCY_KEY_PAYLOAD_MISMATCH") {
            reportAttempts.markReplayRejected(attempt.fingerprint, command, error.reasonCode);
            setPending(reportAttempts.list());
          } else settle();
          if (error.httpStatus === 403) await onForbidden(area, replay);
          else if (error.reasonCode === "IDEMPOTENCY_KEY_PAYLOAD_MISMATCH") {
            if (area === "export") setDialog(null);
            else if (!replay) edits.closeForUnknown();
          }
          return;
        }
        settle();
        if (attempt.action === "export") onRejectedExport(attempt, error);
        else await edits.rejected(attempt, error, replay);
        return;
      }
      if (!active()) return;
      if (attempt.action === "export") {
        let receipt: ExportReceipt;
        try {
          receipt = parseExportReceipt(raw);
        } catch {
          setDialog(null);
          setPending(reportAttempts.list());
          return;
        }
        settle();
        setDialog(null);
        if (attempt.snapshot) await deliver({ snapshot: attempt.snapshot, receipt, state: "generating" }, false, auth.authEpoch);
        else toast.info(`已登记导出（编号 ${receipt.exportNo}），但这次的数据在权限收回时已清除，文件没有生成。要文件请刷新日报后重新导出。`);
      } else {
        let remark;
        try {
          if (!reads.calendar || !reads.today) throw new Error(incompleteReport);
          remark = parseRemark(raw, reads.calendar.currentZoneId, reads.today);
          if (attempt.remark && (attempt.remark.id !== remark.id || (attempt.action === "edit"
              ? remark.version <= attempt.remark.version : remark.version !== attempt.remark.version))) throw new Error(incompleteReport);
        } catch {
          if (!replay) edits.closeForUnknown();
          setPending(reportAttempts.list());
          return;
        }
        settle();
        await edits.saved(attempt, remark, replay);
        return true;
      }
    } finally {
      inFlight.current = null;
      if (alive.current) setBusy(null);
    }
  }

  function submit(intent: Intent | undefined) {
    if (!intent || inFlight.current) return;
    if (intent.action === "export" ? !exportAllowed : !writeAllowed) return;
    if (useAdminAuth.getState().session?.adminId !== adminId || useAdminAuth.getState().logoutPending) return;
    const original = captureAttempt(intent, session);
    if (!original) {
      if (intent.action === "export") setDialog(dialog && { ...dialog, rejected: storeFailedReason });
      else edits.setError(storeFailed);
      return;
    }
    return run(original, false);
  }

  /** 离开确认框里的「保存并立即生效」：保存成功才离开；被拒留在草稿、结果未知转成待确认条，都不离开（copy ③）。
   * 「去改那段」时保存后回到原来的草稿，那份还没存，也不离开。 */
  function saveAndLeave(after: LeaveSaveContinuation) {
    const backToDraft = edits.returningToDraft;
    const saving = submit(edits.formIntent());
    if (!saving) { after.cancel?.(); return; }
    void saving.then((saved) => (saved && !backToDraft ? after() : after.cancel?.()));
  }

  function registerExport() {
    if (!dialog || dialog.invalidSnapshot || typeof dialog.rule === "string" || dialog.reasonError
      || reads.refreshing || exportBlockedReason(reads.body) || pendingExport) return;
    const reason = dialog.reason.trim();
    const count = visibleReasonLength(reason);
    if (count < dialog.rule.min || count > dialog.rule.max) return;
    void submit(exportIntent(dialog.snapshot, reason));
  }

  const showPending = pending.map(record => (
    <PendingCommandNotice key={record.commandKey} record={record} session={session} zone={reads.calendar?.currentZoneId}
      allowed={record.action === "export" ? exportAllowed : writeAllowed} submitting={busy === record.commandKey} onRetry={() => void run(record, true)} />
  ));
  const feedback = edits.feedback && (
    <Notice tone="warn" title={edits.feedback.title}
      action={edits.feedback.kind !== "rejected" && <Button size="sm" onClick={() => void edits.retryFeedback()}>{edits.feedback.kind === "deleted" ? "重试" : "刷新"}</Button>} />
  );
  const deliveryNotice = exportAllowed && delivery && delivery.state !== "generating" && (
    <Notice tone={delivery.state === "started" ? "ok" : "warn"}
      action={<Button size="sm" onClick={() => void deliver(delivery, true, useAdminAuth.getState().authEpoch)}>
        {delivery.state === "generation-failed" ? "重新生成" : "重新下载"}
      </Button>}>
      {delivery.state === "generation-failed"
        ? `已登记导出（编号 ${delivery.receipt.exportNo}），文件没有生成出来。点「重新生成」用同一份数据再生成，不会重新登记。`
        : delivery.state === "download-failed" ? `已登记导出（编号 ${delivery.receipt.exportNo}），文件没有下载成功。点「重新下载」拿同一个文件，不会重新登记。`
          : "已登记导出，文件开始下载"}
    </Notice>
  );
  const refreshNotice = reads.refreshError && (
    <Notice tone="warn" title={`以下是 ${reads.loadedClock} 的数据，刷新失败`}
      action={<Button size="sm" onClick={() => void reads.refresh()}>重试</Button>}>
      {reads.refreshError.replace(/[。]+$/, "")}。刷新成功前，导出和添加、编辑、删除活动备注先停用。
    </Notice>
  );

  const remarks = edits.state;
  const deletion = edits.deletion;
  const zone = reads.calendar?.currentZoneLabel ?? null;
  const submitting = Boolean(busy);
  const writeBlockForm = remarks?.view === "form" ? edits.formBlocked : blockedFor(writeBlocked, "添加、编辑或删除");
  const dateProblem = remarks?.view === "form" && edits.latestDate
    ? remarkDateProblem(remarks.draft, edits.listStart, edits.latestDate) : undefined;
  const formBlock = remarks?.view === "form" ? remarkSaveBlock(remarks, writeBlockForm, dateProblem) : undefined;
  const closeRemarks = () => {
    if (submitting) return;
    if (formUnsaved) leave.askClose();
    else edits.close();
  };
  const readOnly = !writeAllowed ? (session.role === "auditor"
    ? "你只能查看；审计账号不能添加、编辑或删除活动备注。" : writeDenied) : undefined;

  if (!readAllowed) return null;
  return (
    <DailyReportView
      zoneLabel={zone} loadedClock={reads.loadedClock} preset={reads.preset} chosen={reads.chosen}
      customDraft={reads.customDraft} body={reads.body} refreshing={reads.refreshing} canExport={exportAllowed}
      readOnly={readOnly}
      exportBlocked={pendingExport ? exportPendingText : reads.refreshing && reads.snapshot ? "正在刷新，稍候即可登记" : undefined}
      notices={<>{refreshNotice}{showPending}{!edits.feedback?.fromList || remarks?.view !== "list" ? feedback : null}{deliveryNotice}</>}
      band={{
        openRemarkId: openBand, onOpenRemark: setOpenBand,
        lockedRemarkIds: lockedIds, writeBlocked: blockedFor(writeBlocked, "编辑或删除"),
        onEditRemark: writeAllowed ? (remark) => { setOpenBand(null); leaveTo(() => edits.openEdit(remark, false)); } : undefined,
        onDeleteRemark: writeAllowed ? (remark) => { setOpenBand(null); leaveTo(() => edits.openDelete(remark, false)); } : undefined,
      }}
      overlays={<>
        {remarks && <RemarksDrawer
          state={remarks.view === "form" ? { ...remarks, submitting } : remarks}
          zoneLabel={zone} today={reads.today} statisticsStart={edits.listStart} latestDate={edits.latestDate}
          canWrite={writeAllowed} writeBlocked={writeBlockForm}
          dateProblem={dateProblem} overlapReading={edits.conflictReading} returningToDraft={edits.returningToDraft}
          lockedIds={edits.lockedListIds} notices={edits.feedback?.fromList ? feedback : null}
          keepOnControls={formUnsaved} onPointerDownOutside={leave.keepDraftForLeaveLink}
          onClose={closeRemarks} onBack={closeRemarks}
          onAdd={edits.openAdd} onEdit={(remark) => edits.openEdit(remark, true)} onDelete={(remark) => edits.openDelete(remark, true)}
          onDraft={edits.changeDraft} onSave={() => void submit(edits.formIntent())}
          onOpenOverlap={() => void edits.openOverlap()} onRetryList={() => void edits.loadList(true)}
        />}
        <LeaveDialog guard={leave} saveName="保存并立即生效"
          saveBlocked={formBlock?.draft ? "先改正表单里的错误" : formBlock?.reason} onSave={saveAndLeave} />
        {deletion && writeAllowed && <DeleteRemarkModal
          {...deletion} zoneLabel={zone} submitting={submitting}
          blocked={blockedFor(writeBlocked?.replace("保存", "删除"), "删除")} onCancel={edits.cancelDelete}
          onConfirm={() => {
            if (!writeBlocked && !lockedByReportAttempt(pending, deletion.remark, deletion.remark.id)) void submit(remarkIntent("delete", deletion.fromList, deletion.remark));
          }}
        />}
        {dialog && exportAllowed && <ExportModal
          frozen={{ from: dialog.snapshot.from, to: dialog.snapshot.to, days: dialog.snapshot.days.length,
            subtotals: dialog.snapshot.remarks.length, remarks: dialog.snapshot.remarks.length,
            asOfText: dialog.snapshot.days.some((day) => day.coverage !== "full") ? dialog.snapshot.asOfText : undefined }}
          zoneLabel={dialog.snapshot.zoneLabel} reason={dialog.reason}
          rules={typeof dialog.rule === "string" ? dialog.rule : "ready"}
          minChars={typeof dialog.rule === "string" ? 8 : dialog.rule.min}
          maxChars={typeof dialog.rule === "string" ? 200 : dialog.rule.max}
          submitting={submitting} rejected={dialog.rejected} reasonError={dialog.reasonError}
          submitBlocked={dialog.invalidSnapshot ? "请关闭确认框并刷新日报"
            : reads.refreshing ? "正在刷新，稍候即可登记"
              : reads.refreshError ? "刷新失败，数据可能不是最新的，暂时不能登记" : exportBlockedReason(reads.body)}
          onReason={(reason) => setDialog({ ...dialog, reason, reasonError: undefined })} onCancel={() => setDialog(null)}
          onSubmit={registerExport}
        />}
      </>}
      onPreset={reads.selectPreset} onCustomDraft={reads.setCustom} onApplyCustom={reads.applyCustom}
      onClear={reads.goMonth}
      onRefresh={() => requestPageRefresh(() => {
        if (leaveDirty) edits.discardDraft();
        void reads.refresh();
      })}
      onRetry={() => void reads.refresh()} onGoMonth={reads.goMonth}
      onOpenRemarks={() => leaveTo(() => void edits.openRemarks())} onExport={showExport}
    />
  );
}

export default function DailyReportPage() {
  const session = useAdminAuth((state) => state.session);
  if (!session || !canReadReport(session)) return null;
  return <ReportPage key={session.adminId} session={session} />;
}
