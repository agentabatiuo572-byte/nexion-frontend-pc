"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ReleaseModal } from "@/app/components/rd";
import { businessClock, businessListTime } from "@/lib/admin/business-time";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import {
  fetchNoticeOverview, noticeCommandRequest, noticeDraft, noticeFormValidation,
  noticeFailure, noticeReasonError, noticeRecovery, noticeStartDraft, pendingNoticeCommands, queryNoticeCommand,
  replayNoticeCommand, saveNoticeTemplate, validateNoticeChange,
  type NoticeCommand, type NoticeFieldErrors,
} from "@/lib/admin/i9-important-notice-client";
import type {
  NoticeDraft, NoticeEventKey, NoticeFieldPath, NoticeLanguage, NoticeOverview, NoticeTemplate, NoticeTextField,
} from "@/lib/admin/i9-important-notice-contract";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { RETRY_REJECTED_TEXT } from "@/lib/admin/retry-rejected";
import { useReach } from "@/lib/nav/use-reach";
import { useAdminAuth } from "@/lib/store/admin-auth";
import type { ToastKind } from "@/lib/store/ui";
import { useLeaveGuard, type EditorSwitch, type LeaveSaveContinuation } from "./i5-writes";
import {
  buildSaveDiffRows, I9_EVENT_META, I9View, type I9ConfirmState, type I9ConflictState,
  type I9EditorState, type I9OpenBlockedState, type I9PendingRecord, type I9SavedStaleState,
} from "./i9-view";

const PATH = "/content/important-notices";
const ROSTER = "/service/scripts?tab=roster";
const verbs = { save: "保存", enable: "启用", disable: "停用" };
const operation = (kind: I9PendingRecord["action"], key: NoticeEventKey) => `${verbs[kind]}「${I9_EVENT_META[key].fullName}」`;
const find = (data: NoticeOverview | null, key: NoticeEventKey) => data?.templates.find(t => t.eventKey === key);

type Editing = Pick<I9EditorState, "eventKey" | "baseline" | "draft" | "validDaysInput" | "banner" | "unavailablePageRoute"> & {
  touched?: Partial<Record<NoticeFieldPath, boolean>>;
  submitted?: boolean;
  rejected?: NoticeFieldErrors;
  reason?: string;
  conflict?: I9ConflictState;
};

function edit(baseline: NoticeTemplate, draft = noticeDraft(baseline)): Editing {
  return { eventKey: baseline.eventKey, baseline, draft };
}

function updateDraft(form: Editing, draft: NoticeDraft, validDaysInput = form.validDaysInput): Editing {
  const rejected = { ...form.rejected };
  for (const path of Object.keys(rejected) as NoticeFieldPath[]) {
    const [group, lang, field] = path.split(".") as [string, NoticeLanguage, NoticeTextField];
    const changed = group === "content"
      ? draft.content[lang][field] !== form.draft.content[lang][field]
      : path === "validDays" ? validDaysInput !== form.validDaysInput
        : draft.targetType !== form.draft.targetType || draft.imTool !== form.draft.imTool
          || draft.imLink !== form.draft.imLink || draft.pageRoute !== form.draft.pageRoute;
    if (changed) delete rejected[path];
  }
  return { ...form, draft, validDaysInput, rejected, banner: rejected.pageRoute ? form.banner : undefined };
}

export function I9ImportantNotices({ toast }: { toast: (text: string, kind?: ToastKind) => void }) {
  const router = useRouter();
  const session = useAdminAuth(state => state.session);
  const epoch = useAdminAuth(state => state.authEpoch);
  const actorId = session?.adminId ?? 0;
  const reach = useReach();
  const readable = reach(PATH, "content_i9_read");
  const canWrite = readable && !!session?.authorities.includes("content_i9_write");
  const canViewServiceRoster = reach(ROSTER, "service_m1_read") && (session?.role === "super"
    || session?.role === "superadmin" || !!session?.supportReadModes?.includes("MANAGED"));
  const mounted = useRef(false);
  const current = () => mounted.current && useAdminAuth.getState().authEpoch === epoch;
  const [overview, setOverview] = useState<NoticeOverview | null>(null);
  // 离开确认可以在保存读回后才执行原来的切换动作，此时要用读回的版本，而非点击时的闭包。
  const latest = useRef<NoticeOverview | null>(null);
  const overviewRead = useRef(0);
  const pageRead = useRef<AbortController | null>(null);
  const overviewSettled = useRef(0);
  const [reading, setReading] = useState(true);
  const [loadedAt, setLoadedAt] = useState<string>();
  const [error, setError] = useState<string>();
  const [savedStale, setSavedStale] = useState<I9SavedStaleState>();
  const [pageLabels, setPageLabels] = useState<Record<string, string>>({});
  const [form, setForm] = useState<Editing>();
  // 一次重查可能有多套明确被拒。只恢复一个抽屉，其余输入留给对应模板的编辑入口。
  const rejectedDrafts = useRef(new Map<NoticeEventKey, Editing>());
  const [confirm, setConfirm] = useState<I9ConfirmState>();
  const [openBlocked, setOpenBlocked] = useState<I9OpenBlockedState>();
  const [conflict, setConflict] = useState<I9ConflictState>();
  const [staleKeys, setStaleKeys] = useState<NoticeEventKey[]>([]);
  const [release, setRelease] = useState<{ record: NoticeCommand; snapshot: string; label: string }>();
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [recovering, setRecovering] = useState<NoticeCommand[]>([]);
  const [journal, refreshJournal] = useState(0);
  const revision = useSyncExternalStore(noticeRecovery.subscribe, noticeRecovery.getRevision, noticeRecovery.getRevision);
  const originals = useMemo(() => pendingNoticeCommands(actorId), [actorId, journal, revision]);
  // 查到成功后客户端会先结清记录再读回列表；在读回结束前保留这一套的锁。
  const commands = [...originals, ...recovering.filter(r => !originals.some(o => o.commandKey === r.commandKey))];
  const writable = canWrite && !reading && !error && !savedStale && !!overview;
  const pendingRecords = commands.map((record): I9PendingRecord => {
    const state = noticeRecovery.state(record);
    const { base, commandKey: id } = record;
    const action = record.action === "edit" ? "save" : record.action;
    const summary = action === "save" ? buildSaveDiffRows(base, noticeCommandRequest(record), overview?.pages ?? [], pageLabels)
      .filter(row => row.before !== row.after).map(row => row.label).join("、") : undefined;
    const checking = state.busy || recovering.some(r => r.commandKey === id);
    const mismatch = record.queryOnly === "mismatch";
    return {
      id, eventKey: base.eventKey, action, summary, submittedAtText: businessListTime(record.createdAt).short,
      status: checking ? "checking" : state.expired ? "expired" : mismatch ? "mismatch"
        : state.conclusion === "not-found" ? "not_found" : "unknown",
      statusLabel: checking ? undefined : state.replayRejection ? RETRY_REJECTED_TEXT : state.expired ? RETRY_EXPIRED_TEXT
        : mismatch ? displayAdminError("I9_COMMAND_MISMATCH") : messages[id],
      canRetry: writable && !state.replayBlock && !checking,
      canRelease: !checking && !!state.replayRejection,
      retrying: state.busy === "replay",
    };
  });
  const pending = pendingRecords.find(item => item.eventKey === form?.eventKey);
  const validation = form && overview && canWrite && !pending ? noticeFormValidation(form, overview) : undefined;
  const switcher = useRef<EditorSwitch | null>(null);
  const continuation = useRef<LeaveSaveContinuation | undefined>(undefined);
  const guard = useLeaveGuard(!!validation?.edited, closeEditor, switcher);
  const saveBlocked = form?.conflict || !writable || form && staleKeys.includes(form.eventKey)
    ? "先刷新，加载到最新内容再操作" : validation?.saveBlockedReason;
  guard.registerSave(form && validation?.edited ? { blocked: saveBlocked, run: requestSave } : undefined);

  function closeEditor() {
    if (form) rejectedDrafts.current.delete(form.eventKey);
    setForm(undefined);
    refreshJournal(n => n + 1);
  }

  function cancelConfirm() {
    setConfirm(undefined);
    continuation.current?.cancel?.();
    continuation.current = undefined;
  }

  function deny(read: boolean) {
    overviewRead.current++;
    pageRead.current?.abort();
    latest.current = null;
    setOverview(null);
    rejectedDrafts.current.clear();
    setForm(undefined);
    cancelConfirm();
    setConflict(undefined);
    setOpenBlocked(undefined);
    setRelease(undefined);
    announcePermissionDenied(read ? PATH : undefined);
    if (!read) void reload(false);
  }

  function accept(data: NoticeOverview) {
    latest.current = data;
    setOverview(data);
    setPageLabels(old => ({ ...old, ...Object.fromEntries(data.pages.map(p => [p.value, p.label])) }));
    setLoadedAt(businessClock(Date.now()));
    setError(undefined);
    setSavedStale(undefined);
    setStaleKeys([]);
  }

  // 所有整页 GET 在发出时排同一个序。命令按套结清，只有最后一次读能换掉列表和禁写状态。
  async function readOverview(saved?: NoticeCommand, pageOnly = false) {
    const id = ++overviewRead.current;
    pageRead.current?.abort();
    pageRead.current = pageOnly ? new AbortController() : null;
    // 被更晚的读取顶掉：那次已经回来就用它的结果，还没回来就告诉调用方先等。
    const overtaken = () => overviewSettled.current > id ? latest.current : "superseded" as const;
    try {
      const data = await fetchNoticeOverview(actorId, saved, pageRead.current?.signal);
      if (!current()) return;
      if (id !== overviewRead.current) return overtaken();
      overviewSettled.current = id;
      accept(data);
      return data;
    } catch (cause) {
      if (!current()) return;
      if (id !== overviewRead.current) return overtaken();
      overviewSettled.current = id;
      if (noticeFailure(cause).kind === "access") return deny(true);
      latest.current = null;
      if (saved) {
        setSavedStale({ eventKey: saved.base.eventKey, originalOnly: saved.queryOnly === "mismatch" });
      } else {
        const refreshError = displayAdminReadError(cause);
        setError(refreshError);
        setLoadedAt(time => time ?? businessClock(Date.now()));
        setConflict(old => old?.step === "notice" && old.refreshing ? { ...old, refreshError } : old);
      }
      return null;
    } finally {
      if (current() && id === overviewRead.current) setReading(false);
    }
  }

  async function reload(checkOriginals = true) {
    setReading(true);
    refreshJournal(n => n + 1);
    const data = await readOverview(undefined, checkOriginals);
    // 重新进页、手动刷新都不复用上次查无的结论，不自动重发。
    if (data && data !== "superseded" && checkOriginals) for (const command of pendingNoticeCommands(actorId)) void recover(command, false);
  }

  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    queueMicrotask(() => { if (!disposed && readable) void reload(); });
    return () => { disposed = true; mounted.current = false; pageRead.current?.abort(); };
    // 身份和权限变化由 i-view 的 scopeKey 重新挂载。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readable]);

  const deadline = Math.min(...originals.map(r => r.expiresAt).filter(time => time > Date.now()));
  useEffect(() => {
    if (!Number.isFinite(deadline)) return;
    const timer = window.setTimeout(() => refreshJournal(n => n + 1), deadline - Date.now());
    return () => window.clearTimeout(timer);
  }, [deadline]);

  async function saved(record: NoticeCommand) {
    // 这次读回被更晚的读取顶掉时，命令照样结清；更晚那次回来之前，这一套先锁住。
    const read = await readOverview(record);
    if (!current() || read === undefined) return;
    const data = read === "superseded" ? null : read;
    const key = record.base.eventKey;
    if (read === "superseded") setStaleKeys(old => [...old, key]);
    if (record.queryOnly === "mismatch") {
      // 查回的是另一份内容，不能清掉本次未保存的编辑（包括已关掉抽屉的情况）。
      if (canWrite && record.action === "edit") {
        const draft = edit(record.base, noticeDraft(noticeCommandRequest(record)));
        rejectedDrafts.current.set(key, draft);
        setForm(old => old ?? draft);
      }
      toast("原操作已保存。", "success");
    } else {
      rejectedDrafts.current.delete(key);
      setForm(old => old?.eventKey === key ? undefined : old);
      toast(`已${operation(record.action === "edit" ? "save" : record.action, key)}`, "success");
    }
    return data;
  }

  function open(key: NoticeEventKey) {
    const base = find(latest.current ?? (!canWrite ? overview : null), key);
    if (!base) return;
    const command = pendingNoticeCommands(actorId).find(item => item.base.eventKey === key);
    setForm(command && canWrite ? edit(command.base, noticeDraft(noticeCommandRequest(command)))
      : rejectedDrafts.current.get(key) ?? edit(base, canWrite ? noticeStartDraft(base) : undefined));
  }

  function toggle(key: NoticeEventKey, enabled: boolean) {
    const data = latest.current;
    const template = find(data, key);
    if (!data || !template || !canWrite || template.enabled === enabled
      || pendingNoticeCommands(actorId).some(r => r.base.eventKey === key)) return;
    const kind = enabled ? "enable" : "disable";
    const errors = validateNoticeChange(template, { action: kind }, data);
    if (enabled && Object.keys(errors).length) {
      setOpenBlocked({ eventKey: key, summary: Object.values(errors)[0]! });
      return;
    }
    setConfirm({ kind, eventKey: key, template, validateReason: noticeReasonError });
  }

  function requestSave(afterSave?: LeaveSaveContinuation) {
    if (!form || !validation || pending) return;
    setForm({ ...form, submitted: true });
    if (saveBlocked || !latest.current || pendingNoticeCommands(actorId).some(r => r.base.eventKey === form.eventKey)) {
      afterSave?.cancel?.();
      return;
    }
    continuation.current = afterSave;
    setConfirm({ kind: "save", eventKey: form.eventKey, template: form.baseline, nextDraft: noticeDraft(form.draft),
      initialReason: form.reason, validateReason: noticeReasonError });
  }

  function showConflict(target: Editing | undefined, eventKey: NoticeEventKey) {
    const notice = { step: "notice", eventKey } as const;
    setStaleKeys(old => [...old, eventKey]);
    if (target) setForm({ ...target, conflict: notice, reason: undefined, banner: undefined });
    setConflict(notice);
  }

  async function refreshConflict(step = conflict) {
    if (step?.step !== "notice" || step.refreshing) return;
    const { eventKey } = step;
    setConflict({ ...step, refreshing: true, refreshError: null });
    const data = await readOverview();
    if (!current()) return;
    if (!data || data === "superseded") {
      setConflict(old => old?.step === "notice" && old.eventKey === eventKey ? { ...old, refreshing: false } : old);
      return;
    }
    if (!form || form.eventKey !== eventKey) { setConflict(undefined); return; } // 启停只刷新列表，必须重新选择开关。
    const review: I9ConflictState = { step: "review", eventKey, baseline: form.baseline, mine: form.draft, latest: find(data, eventKey)! };
    setForm({ ...form, conflict: review });
    setConflict(review);
  }

  function excludeRejectedPage(failure: ReturnType<typeof noticeFailure>, route: string | null) {
    if (!route || !("pageNotAllowed" in failure && failure.pageNotAllowed)) return;
    // 保留旧名称给已选值报错，目录、启用和保存共用剔除后的列表。
    if (latest.current) {
      latest.current = { ...latest.current, pages: latest.current.pages.filter(page => page.value !== route) };
      setOverview(latest.current);
    }
    return route;
  }

  async function submit(reason: string) {
    if (!confirm || !current()) return;
    const { kind, template, eventKey } = confirm;
    try {
      const record = await saveNoticeTemplate(actorId, writable ? latest.current : null, template,
        kind === "save" ? { action: "edit", draft: confirm.nextDraft! } : { action: kind }, reason);
      if (!current()) return;
      const data = await saved(record);
      if (!current()) return;
      setConfirm(undefined);
      const next = continuation.current;
      continuation.current = undefined;
      if (data) next?.();
      else next?.cancel?.();
    } catch (cause) {
      if (!current()) return;
      const failure = noticeFailure(cause);
      if (failure.kind === "access") return deny(false);
      if (failure.reasonError) {
        setConfirm({ ...confirm, rejectedReason: reason, reasonError: failure.reasonError });
        return;
      }
      if (failure.kind === "rejected") throw cause; // 共用确认框保留输入并显示明确拒绝（含本地未发）。
      cancelConfirm();
      if (failure.kind === "conflict") return showConflict(form, eventKey);
      if (failure.kind === "refresh") {
        latest.current = null;
        setError(displayAdminError(cause));
        if (form) setForm({ ...form, banner: { tone: "danger", title: "没有保存", detail: failure.message } });
        return;
      }
      if (failure.kind === "validation") {
        const unavailablePageRoute = excludeRejectedPage(failure, (confirm.nextDraft ?? template).pageRoute);
        const hiddenReward = template.category === "FUNDS" && Object.keys(failure.fields).some(path => path.endsWith(".reward"));
        const banner = hiddenReward || failure.fields.pageRoute || !Object.keys(failure.fields).length
          ? { tone: "danger" as const, title: "没有保存", detail: failure.message } : undefined;
        setForm({ ...(form ?? edit(template)), submitted: true, rejected: failure.fields, banner,
          unavailablePageRoute, reason: kind === "save" ? reason : undefined });
      }
      // 未知、内容不一致、需查结论：原操作仍在当前账号的记录中，由列表和抽屉共用。
    } finally {
      if (current()) refreshJournal(n => n + 1);
    }
  }

  async function recover(record: NoticeCommand, replay: boolean) {
    const { commandKey, base } = record;
    const key = base.eventKey;
    const state = noticeRecovery.state(record);
    if (state.busy || replay && (!writable || state.replayBlock)) return;
    const message = (text: string) => setMessages(old => ({ ...old, [commandKey]: text }));
    setRecovering(old => [...old, record]);
    try {
      const response = replay ? { state: "SUCCEEDED" as const, record: await replayNoticeCommand(record) }
        : await queryNoticeCommand(record);
      if (!current() || !response) return;
      if (response.state === "SUCCEEDED") {
        await saved(response.record);
      } else if ("error" in response) {
        const failure = noticeFailure(response.error);
        if (failure.kind === "access") return deny(false);
        const restored = canWrite && record.action === "edit" ? edit(base, noticeDraft(noticeCommandRequest(record))) : undefined;
        const target = restored ?? edit(find(latest.current, key) ?? base);
        // 简版回执没有 data.field，不能引导操作者找一个并未标出的字段。
        const detail = failure.kind === "validation" ? displayAdminError("I9_COMMAND_REJECTED") : failure.message;
        const rejected: Editing = { ...target, reason: restored ? noticeCommandRequest(record).reason : undefined,
          banner: { tone: "danger", title: "没有保存", detail } };
        if (failure.kind === "conflict") {
          if (!restored) return showConflict(undefined, key);
          rejected.conflict = { step: "notice", eventKey: key };
          rejected.reason = undefined;
          setStaleKeys(old => [...old, key]);
        }
        rejectedDrafts.current.set(key, rejected);
        setForm(old => old && old.eventKey !== key ? old : rejected);
      } else message(response.message);
    } catch (cause) {
      if (!current()) return;
      const failure = noticeFailure(cause);
      if (failure.kind === "access") return deny(false);
      if (replay) excludeRejectedPage(failure, noticeCommandRequest(record).pageRoute);
      message(replay ? failure.message : displayAdminReadError(cause));
    } finally {
      if (current()) setRecovering(old => old.filter(item => item.commandKey !== commandKey));
    }
  }

  function query(item: I9PendingRecord, replay = false) {
    const command = commands.find(record => record.commandKey === item.id);
    if (!command || item.status === "checking") return;
    if (form && form.eventKey !== item.eventKey) switcher.current?.attempt(() => void recover(command, replay));
    else void recover(command, replay);
  }

  function askRelease(item: I9PendingRecord) {
    const record = commands.find(r => r.commandKey === item.id);
    if (!record) return;
    const snapshot = noticeRecovery.releaseSnapshot(record)();
    if (snapshot) setRelease({ record, snapshot, label: operation(item.action, item.eventKey) });
  }

  function confirmRelease() {
    if (!release) return;
    const { record, snapshot } = release;
    setRelease(undefined);
    if (noticeRecovery.releaseSnapshot(record)() !== snapshot || !noticeRecovery.releaseRejectedReplay(record)) {
      toast("这条记录刚有变化，没有解除，请看最新状态。", "warn");
      return;
    }
    setForm(old => old?.eventKey === record.base.eventKey ? undefined : old);
    toast("已解除这条记录。", "success");
  }

  const pageRoute = form?.draft.pageRoute ?? form?.unavailablePageRoute;
  const editor: I9EditorState | undefined = form && {
    ...form, ...validation, saveBlockedReason: saveBlocked,
    unavailablePageLabel: pageRoute ? pageLabels[pageRoute] : undefined,
  };
  if (editor && pending && canWrite) {
    const mismatch = pending.status === "mismatch";
    editor.locked = true;
    editor.banner = {
      tone: mismatch || pending.canRelease ? "danger" : "warn",
      title: mismatch ? "没有保存" : pending.canRetry ? "暂未查到原操作" : "保存结果还没确认",
      detail: pending.statusLabel ?? "提交后没有收到明确结果，不知道是否已保存。内容已锁定，先查询原操作；暂未查到原操作时，才能按原操作重试。关掉抽屉后也可以在列表上方继续查询。",
    };
    editor.lockedAction = {
      note: pending.canRetry ? "重试用的是原来的内容，不能修改" : "结果确认前不能修改这一套",
      primaryLoading: pending.status === "checking",
      primaryLabel: pending.canRelease ? "核实后解除" : pending.canRetry ? "按原操作重试" : "查询原操作",
      onPrimary: () => pending.canRelease ? askRelease(pending) : query(pending, pending.canRetry),
    };
  } else if (editor && (form?.conflict || staleKeys.includes(editor.eventKey))) {
    const step = form?.conflict ?? { step: "notice", eventKey: editor.eventKey } as const;
    editor.locked = true;
    editor.lockedAction = { note: "刚被别人改过", primaryLabel: step.step === "notice" ? "刷新" : "核对差别",
      onPrimary: () => step.step === "notice" ? void refreshConflict(step) : setConflict(step) };
  }

  return <I9View
    overview={overview} loading={reading && !overview} refreshing={reading && !!overview}
    error={error} loadedAtText={loadedAt} staleReason={overview && error ? "refresh-failed" : undefined}
    savedStale={savedStale} staleKeys={staleKeys} unavailablePageLabels={pageLabels} denied={!readable} canWrite={canWrite}
    canViewServiceRoster={canViewServiceRoster} serviceRosterHref={ROSTER} onOpenServiceRoster={() => router.push(ROSTER)}
    onRefresh={() => switcher.current?.attempt(() => void reload(), "refresh")} onRetry={() => void reload()}
    onOpenTemplate={key => switcher.current?.attempt(() => open(key))}
    onToggleTemplate={(key, enabled) => switcher.current?.attempt(() => toggle(key, enabled))}
    editor={editor} onCloseEditor={guard.askClose} onNavigateTemplate={key => switcher.current?.attempt(() => open(key))}
    onFieldBlur={path => setForm(old => old && { ...old, touched: { ...old.touched, [path]: true } })}
    onDraftChange={(draft, meta) => setForm(old => old && updateDraft(old, draft, meta?.validDaysInput))}
    onRequestSave={() => requestSave()} confirm={confirm} onConfirmCancel={cancelConfirm} onConfirmSubmit={submit}
    openBlocked={openBlocked} onCloseOpenBlocked={() => setOpenBlocked(undefined)}
    onEditFromBlocked={key => { setOpenBlocked(undefined); open(key); setForm(old => old && { ...old, submitted: true }); }}
    leaveGuard={guard.asking ? {
      intent: guard.intent === "refresh" ? "refresh" : "leave", saveBlocked: saveBlocked ?? guard.otherSaveBlocked,
      onStay: guard.stay, onDiscard: guard.discard, onSaveAndContinue: () => requestSave(guard.startSave(true)),
    } : undefined}
    conflict={conflict} onConflictStay={() => setConflict(undefined)} onConflictRefresh={() => void refreshConflict()}
    onConflictDefer={() => setConflict(undefined)}
    onConflictDiscard={() => { if (conflict?.step === "review") setForm(edit(conflict.latest)); setConflict(undefined); }}
    onConflictApplyMerged={(draft, baseline) => {
      setForm(edit(baseline, draft));
      setConflict(undefined);
    }}
    pendingRecords={pendingRecords} onQueryPending={item => query(item)} onRetryPending={item => query(item, true)}
    onReleasePending={askRelease} extraOverlays={release && <ReleaseModal label={release.label}
      onCancel={() => setRelease(undefined)} onConfirm={confirmRelease} />}
  />;
}
