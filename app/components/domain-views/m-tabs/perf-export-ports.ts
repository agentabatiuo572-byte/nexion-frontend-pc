"use client";

import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { parseAdminIdentity, type AdminIdentity } from "@/lib/admin/admin-identity";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { guardedFetch } from "@/lib/admin/error-messages";
import { fetchExportMaskingOptions } from "@/lib/admin/export-masking";
import { adminAuthActivityAllowed, adminAuthLifecycleEpoch, AdminAuthEpochChangedError } from "@/lib/admin/auth-lifecycle";
import { fileNameFromContentDisposition } from "@/lib/admin/download-filename";
import { businessStamp } from "@/lib/admin/business-time";
import { isSupportSessionExpired, parseSupportApiEnvelope, readSupportResponseText, SupportClientError, supportRequest } from "@/lib/admin/m-support-client";
import { MContentReadError } from "@/lib/admin/m-support-read-contract";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { createPendingMutationStore, isRetryExpired, RETRY_EXPIRED_TEXT, type PendingMutationExtra, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { performanceEnum as enumeration, performanceInstant as instant, performanceInteger as integer, performanceList as array, performanceMalformed as invalid, performanceObject as object, performanceText as text, performanceWindow, samePerformanceWindow } from "@/lib/admin/support-performance-contract";
import { PERFORMANCE_EXPORT_SUMMARY as SUMMARY, PERFORMANCE_EXPORT_DETAIL as DETAIL } from "@/lib/admin/support-performance-contract";
import { PERFORMANCE_DELAY_NOTE } from "@/lib/admin/support-freshness";
import { normalizeSessionRole } from "@/lib/admin/session-role";
import { roleLabel } from "@/lib/nav/console-nav";
import { EXPORT_TASK_MASKING_CONFLICT, EXPORT_TYPES, ExportOutcomeUnknownError, type ExportCheck, type ExportColumns, type ExportDialogData, type ExportDownload, type ExportDraft, type ExportConditionDifference, type ExportSelection, type ExportVisibleReceipt, type ExportOriginal, type ExportPreviewQuery, type ExportQuery, type ExportSubmitted, type ExportTask, type ExportType, type PerfExportPorts, type SubmitLookup } from "./perf-view";

const PATH = "/support-workbench/performance-exports";
const SUBMIT_SLOT = "submit";
const TYPES = { SUMMARY, CUSTOMER_DETAIL: DETAIL, TRANSACTION_DETAIL: DETAIL } as const;
const GRAIN = { SUMMARY: "一位客服在一个组一个月一行", CUSTOMER_DETAIL: "一位客户在一位客服名下一个月一行", TRANSACTION_DETAIL: "一笔入金、提现或参考交易一行" };
const namePending = (adminId: string) => `账号 ${adminId}（姓名待补）`;
const optionalName = (value: unknown) => typeof value === "string" ? value.trim() : "";

function requesterRoleLabel(value: unknown) {
  const raw = optionalName(value);
  if (!raw) return "";
  const alias = { 超管: "superadmin", 配置管理员: "config", 内容: "content", 增长: "growth", super: "superadmin" } as Record<string, string>;
  const code = normalizeSessionRole(alias[raw] ?? raw);
  const label = roleLabel(code);
  return label === code ? raw : label;
}
const COVERAGE_TEXT: Record<string, string> = { COMPLETE: "完整", PARTIAL: "部分数据还在核对", UNKNOWN: "暂时无法确认是否完整", FAILED: "核对没完成" };
const STALE_BLOCKED = `${PERFORMANCE_DELAY_NOTE}，暂时不能导出。关掉这个框，在页面上刷新到最新一版后再导出。`;
const SCOPES = ["SELF", "MANAGED_GROUPS", "ALL"] as const;
const STATES = ["PENDING_GENERATION", "PENDING_APPROVAL", "APPROVED", "REJECTED", "WITHDRAWN", "READY", "FAILED", "EXPIRED"] as const;
type Operator = { id: string; epoch: number; name: string; nameIdentity?: AdminIdentity | null; authorities: readonly string[] };
type Selection = ExportSelection;
type Scope = Selection["scope"];
type ScopeChoice = { scope: Scope; label: string; types: ExportType[] };
type MaskingCapability = { revision: number; selectable: boolean };
type MaskingOptions = { revision: () => number; read: (refresh?: boolean) => Promise<MaskingCapability> };
type SubmitBody = Selection & { previewVersion: string; reason: string };
type SavedSubmit = PendingMutationRecord & {
  action: "SUBMIT";
  body: SubmitBody;
  selection: ExportQuery;
  acceptedRequestId?: string;
  customerTaskId?: string;
  maskingConflict?: { requestId: string; taskId: string; masking: "NONE" };
};
const store = createPendingMutationStore<SavedSubmit>({
  storageKey: "nexion-support-performance-commands",
  retainExpiredRecords: true,
  isRetiredRecord: record => {
    const action = (record as { action?: string } | null)?.action;
    return action === "APPROVE" || action === "REJECT" || action === "WITHDRAW";
  },
  isValidRecord: record => record.action === "SUBMIT" && typeof record.body?.reason === "string"
    && typeof record.body.previewVersion === "string" && typeof record.selection?.month === "string"
    && Array.isArray(record.selection.types),
});
const pendingListeners = new Set<() => void>();
const notifyPending = () => pendingListeners.forEach(update => update());

let recovered: { owner: string; submit?: ExportDraft } | undefined;
function isCurrentOperator(operator: Operator) {
  const auth = useAdminAuth.getState();
  return auth.isAuthenticated && !auth.logoutPending && !auth.logoutUnknown
    && String(auth.session?.adminId) === operator.id && auth.authEpoch === operator.epoch;
}

function draftsFor(operator: Operator) {
  if (!isCurrentOperator(operator)) return undefined;
  const owner = `${operator.id}:${operator.epoch}`;
  if (recovered?.owner !== owner) recovered = { owner };
  return recovered;
}

export function useExportClock(records: readonly (ExportOriginal | undefined)[]) {
  const [, tick] = useState(0);
  const now = Date.now();
  const deadline = Math.min(...records.flatMap(record => record && record.expiresAt > now ? [record.expiresAt] : []));
  useEffect(() => {
    if (!Number.isFinite(deadline)) return;
    const timer = setTimeout(() => tick(value => value + 1), Math.max(1, deadline - Date.now()));
    return () => clearTimeout(timer);
  }, [deadline]);
  return now;
}

const scopeLabels = { SELF: "本人", MANAGED_GROUPS: "负责组", ALL: "全部范围" };
const bool = (value: unknown) => typeof value === "boolean" ? value : invalid("export.boolean");
const nullableText = (value: unknown) => value === null ? null : text(value);
const nullableNumber = (value: unknown) => value === null ? null : integer(value);
const id = (value: unknown) => {
  const key = typeof value === "number" ? String(integer(value)) : text(value);
  return /^[1-9]\d*$/.test(key) ? key : invalid("export.id");
};
/** 导出的读取有时限：一处一直不回，按读取失败处理，不挡住别处已经读到的内容。 */
const READ_LIMIT_MS = 30_000;
const read = <T>(path: string, parse: (value: unknown) => T, signal?: AbortSignal, transformResponseText?: (value: string) => string) => supportRequest(`${PATH}${path}`, parse, {
  signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(READ_LIMIT_MS)]) : AbortSignal.timeout(READ_LIMIT_MS), transformResponseText,
});
const post = <T>(path: string, body: object | undefined, parse: (value: unknown) => T, key?: string, signal?: AbortSignal, transformResponseText?: (value: string) => string) => supportRequest(`${PATH}${path}`, parse, {
  method: "POST", body: body === undefined ? undefined : JSON.stringify(body), preserveUnknownOutcome: key !== undefined,
  headers: key === undefined ? undefined : { "Idempotency-Key": key }, signal, transformResponseText,
});
const receipt = (path: string, key: string, transformResponseText?: (value: string) => string) => supportRequest(`${PATH}${path}`, object, {
  headers: { "Idempotency-Key": key }, signal: AbortSignal.timeout(READ_LIMIT_MS), transformResponseText,
});

function columns(value: unknown, type: ExportType): ExportColumns {
  const labels = value == null ? [] : array(value, text);
  if (labels.some(label => !label)) invalid("export.columns");
  return { total: labels.length, summary: labels.join("、"), groups: labels.length ? [{ name: GRAIN[type], columns: labels }] : [] };
}

function scopeTitle(value: unknown) {
  const row = object(value);
  const kind = enumeration(row.kind, SCOPES);
  const names = array(row.names, text);
  return names.length ? names.join("、") : scopeLabels[kind];
}

function parseOptions(value: unknown) {
  const root = object(value);
  const months = array(root.months, value => {
    const month = object(value);
    const key = text(month.month);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) invalid("export.month");
    enumeration(month.availability, ["READY", "PARTIAL", "UNKNOWN"]);
    const from = instant(month.from), to = instant(month.to);
    if (Date.parse(from) >= Date.parse(to)) invalid("export.monthWindow");
    return { value: key, label: key, from };
  });
  const scopes = array(root.scopes, value => {
    const row = object(value);
    return {
      kind: enumeration(row.kind, SCOPES), allowed: array(row.allowedTypes, value => enumeration(value, EXPORT_TYPES)),
      blocked: nullableText(row.blockedReason), groups: array(row.groups, value => {
        const group = object(value);
        return { id: id(group.id), name: text(group.name) };
      }),
    };
  });
  return { months, scopes, minReasonChars: integer(root.minReasonChars), maxReasonChars: integer(root.maxReasonChars) };
}
type Options = ReturnType<typeof parseOptions>;

function visibleOriginalScope(options: Options, selection: Selection, authorities: readonly string[]) {
  const { scope, types } = selection;
  return options.scopes.find(current => current.kind === scope.kind && current.blocked === null
    && types.every(type => current.allowed.includes(type) && authorities.includes(TYPES[type]))
    && (scope.kind !== "MANAGED_GROUPS" || !!scope.groupIds?.length
      && scope.groupIds.every(groupId => current.groups.some(group => group.id === groupId))));
}

function originalScopeLabel(options: Options, selection: Selection, authorities: readonly string[]) {
  const scope = visibleOriginalScope(options, selection, authorities);
  if (!scope) return undefined;
  if (scope.kind !== "MANAGED_GROUPS") return scopeLabels[scope.kind];
  const groupIds = selection.scope.groupIds ?? [];
  if (groupIds.length > 1 && groupIds.length === scope.groups.length) return "全部负责组";
  return scope.groups.filter(group => groupIds.includes(group.id)).map(group => group.name).join("、");
}

function exportChoices(options: Options, authorities: readonly string[]) {
  const choices = new Map<string, ScopeChoice>();
  for (const scope of options.scopes) {
    const types = scope.allowed.filter(type => authorities.includes(TYPES[type]));
    if (scope.blocked || !types.length) continue;
    if (scope.kind === "MANAGED_GROUPS") {
      if (scope.groups.length > 1) choices.set("MANAGED_GROUPS", { scope: { kind: scope.kind, groupIds: scope.groups.map(group => group.id) }, label: "全部负责组", types });
      for (const group of scope.groups) choices.set(`GROUP:${group.id}`, { scope: { kind: scope.kind, groupIds: [group.id] }, label: group.name, types });
    } else choices.set(scope.kind, { scope: { kind: scope.kind }, label: scopeLabels[scope.kind], types });
  }
  return choices;
}

function exportDialogCatalog(options: Options, choices: Map<string, ScopeChoice>, operator: Operator) {
  return {
    months: options.months,
    since: options.months.length ? `自 ${businessStamp(Date.parse(options.months.at(-1)!.from))} 起` : "",
    scopes: Array.from(choices, ([value, { label, types }]) => ({ value, label, types })),
    downloader: operator.name,
    downloaderIdentity: operator.nameIdentity,
    catalogState: options.months.length ? "ready" as const : "no-months" as const,
    minReasonChars: options.minReasonChars, maxReasonChars: options.maxReasonChars,
  };
}

function originalDialog(options: Options, original: SavedSubmit, operator: Operator,
  choices = exportChoices(options, operator.authorities)): ExportDialogData {
  const catalog = exportDialogCatalog(options, choices, operator);
  const label = originalScopeLabel(options, original.body, operator.authorities);
  if (label === undefined) return { ...catalog, month: "", scope: "", asOf: "—", items: [], selected: [], originalHidden: true };
  const scope = original.selection.scope;
  const { month, types } = original.body;
  const originalMonth = { value: month, label: month };
  return {
    ...catalog, month, scope, asOf: "—", items: uncheckedItems(types), selected: types,
    months: catalog.months.some(option => option.value === month) ? catalog.months : [originalMonth, ...catalog.months],
    scopes: catalog.scopes.map(choice => choice.value === scope ? { ...choice, label } : choice),
  };
}

function parsePreview(value: unknown) {
  const row = object(value);
  const window = row.window === null ? null : performanceWindow(row.window);
  const items = array(row.items, value => {
    const item = object(value);
    const type = enumeration(item.type, EXPORT_TYPES);
    const rows = nullableNumber(item.availableRows), limit = integer(item.limit);
    const reasons = array(item.reasonCodes, text);
    const coverage = item.coverage === null ? null : enumeration(object(item.coverage).status, ["COMPLETE", "PARTIAL", "UNKNOWN", "FAILED"]);
    const status = enumeration(item.status, ["AVAILABLE", "EMPTY", "LIMIT_EXCEEDED", "READ_FAILED", "UNAVAILABLE"]);
    const stale = reasons.includes("EXPORT_REFRESH_FAILED") || reasons.includes("EXPORT_DATA_STALE");
    let check: ExportCheck;
    // 这一版不可用（刷新没成功、更新延迟）、没核完、升级中各写各的原因；只有真读取失败才给重试。
    if (stale) check = { state: "stale", rows };
    else if (status === "AVAILABLE") check = { state: "ok", rows, note: coverage === "PARTIAL" ? "部分数据还在核对" : undefined };
    else if (status === "EMPTY") check = { state: "empty", text: "这个月还没有记录。" };
    else if (status === "LIMIT_EXCEEDED") {
      if (rows === null) return invalid("export.limitRows");
      check = rows > limit ? { state: "over", limitKind: "rows", rows, text: `共 ${rows.toLocaleString("en-US")} 行，行数超过上限。` }
        : { state: "over", limitKind: "file", rows, text: "文件超过本次导出大小限制。" };
    }
    else if (status === "READ_FAILED") check = { state: "failed", text: "没加载出来。" };
    else check = { state: "unavailable", text: reasons.includes("EXPORT_GENERATION_UPGRADING") ? "数据正在升级，这一项暂时不能导出。"
      : reasons.includes("EXPORT_ROWS_UNVERIFIED") ? "新的一版还没核完，行数要等核完才知道。" : "这一项的数据暂时无法确认，暂时不能导出。" };
    // 看不到明细的记录（归属不明、或现在不在你能看的客户里）合成一行匿名小计；只用来写说明。
    const anonymous = typeof item.restrictedHistoryRows === "number" && item.restrictedHistoryRows > 0;
    return { type, grain: GRAIN[type], limit, columns: columns(item.columns, type), check, reasons, anonymous };
  });
  if (new Set(items.map(item => item.type)).size !== items.length) invalid("export.previewItems");
  return { version: text(row.previewVersion), window, scope: object(row.scope), items };
}
type Preview = ReturnType<typeof parsePreview>;

function previewBlocked(preview: Preview | undefined) {
  if (!preview) return undefined;
  if (preview.items.some(item => item.reasons.includes("EXPORT_REFRESH_FAILED"))) return "这一版数据刷新没成功，暂时不能导出。关掉这个框，在页面上刷新成功后再导出。";
  if (!preview.window) return "数据正在升级，这一版暂时不能导出。升级完、页面刷新后再导出。";
  if (preview.items.some(item => item.reasons.includes("EXPORT_DATA_STALE"))) return STALE_BLOCKED;
}

function taskParser(operator: Operator) {
  return (value: unknown): ExportTask => {
    const row = object(value);
    const type = enumeration(row.type, EXPORT_TYPES);
    const status = enumeration(row.status, STATES);
    const requesterId = id(row.requesterId);
    const mine = requesterId === operator.id;
    const reasons = array(row.reasonCodes, text);
    const window = row.window === null ? null : performanceWindow(row.window);
    const approvalTime = row.approvedAt === null ? undefined : instant(row.approvedAt);
    const scopeLost = row.scope === null;
    // Legacy task responses may omit the actual mode.
    const masking = type === "CUSTOMER_DETAIL" && !scopeLost && (row.masking === "MASKED" || row.masking === "NONE")
      ? row.masking : undefined;
    const requesterIdentity = parseAdminIdentity(row.requesterIdentity);
    const reviewerIdentity = parseAdminIdentity(row.reviewerIdentity);
    const requesterName = scopeLost ? "" : optionalName(row.requesterName);
    const requesterRole = requesterName ? requesterRoleLabel(row.requesterRole) : "";
    const requester = requesterName ? [requesterName, requesterRole].filter(Boolean).join(" · ")
      : mine ? operator.name : namePending(requesterId);
    const reviewerId = row.reviewerId == null ? undefined : id(row.reviewerId);
    const reviewerName = scopeLost ? "" : optionalName(row.reviewerName);
    const decidedBy = reviewerName || (reviewerId ? reviewerId === operator.id ? operator.name : namePending(reviewerId) : undefined);
    const failure = status !== "FAILED" ? undefined
      : scopeLost ? "SCOPE_HIDDEN"
      : reasons.some(reason => reason === "EXPORT_SCOPE_CHANGED" || reason === "EXPORT_APPLICANT_INELIGIBLE") ? "SCOPE_LOST_BEFORE_GENERATE" : "GENERATE_FAILED";
    return {
      taskId: id(row.taskId), version: integer(row.version), type, mine,
      requester, requesterRole: requesterRole || undefined, hasRequesterName: !!requesterName,
      requesterIdentity: scopeLost ? undefined : requesterIdentity,
      scope: row.scope === null ? null : scopeTitle(row.scope), month: window?.month ?? null, asOf: window?.asOf ?? null,
      rows: nullableNumber(row.rowCount), columns: columns(row.columns, type),
      coverage: row.coverage == null ? null : COVERAGE_TEXT[String(object(row.coverage).status)] ?? null,
      requestReason: row.requestReason == null ? "" : text(row.requestReason), requestedAt: instant(row.requestedAt),
      state: status, masking,
      decidedBy,
      reviewerIdentity: scopeLost ? undefined : reviewerIdentity,
      decidedAt: approvalTime ? businessStamp(Date.parse(approvalTime)) : undefined,
      decidedAtRaw: approvalTime ? Date.parse(approvalTime) : undefined,
      decisionReason: row.decisionReason == null ? undefined : text(row.decisionReason), failure,
      canDownload: bool(row.canDownload) && mine && operator.authorities.includes(TYPES[type]),
      scopeLost,
    };
  };
}

const uncheckedItems = (types: readonly ExportType[]) => types.map(type => ({
  type, grain: GRAIN[type], limit: 0, columns: columns(null, type), check: { state: "unchecked" as const },
}));
const fingerprint = (query: ExportPreviewQuery) => JSON.stringify([query.month, query.scope, [...query.types].sort(), query.masked ?? null]);
const originalFields = (row: SavedSubmit) => ({ operationId: row.commandKey, createdAt: row.createdAt, expiresAt: row.expiresAt });
function restoredDraft(row: SavedSubmit): ExportDraft {
  const { month, scope, types, reason, masked } = row.body;
  return { reason, query: row.selection, selection: { month, scope, types, masked } };
}
const updateOriginal = (row: SavedSubmit) => { store.remember(row.fingerprint, row.commandKey, row); notifyPending(); };
const forget = (row: SavedSubmit) => { store.forget(row.fingerprint, row.commandKey); notifyPending(); };
function settleOriginal(row: SavedSubmit) {
  // Keep the frozen request for task read-back without occupying the pending submit slot.
  const customerTaskId = row.customerTaskId ?? row.maskingConflict?.taskId;
  if (customerTaskId) updateOriginal({ ...row, customerTaskId, fingerprint: "accepted-customer-task" });
  else forget(row);
}
const save = (slot: string, extra: PendingMutationExtra<SavedSubmit>) => {
  if (store.get(slot)) throw new ExportOutcomeUnknownError("请先查询原操作。");
  const key = crypto.randomUUID();
  store.remember(slot, key, extra);
  if (!store.isDurablyStored(slot, key)) {
    store.forget(slot, key);
    throw new Error("原操作无法保存，暂时不能提交。");
  }
  notifyPending();
  return key;
};

function apiStatus(error: SupportClientError | MContentReadError) {
  return error.status >= 200 && error.status < 300 ? error.apiCode : error.status;
}

export function isExportUnmaskedForbidden(error: unknown) {
  return (error instanceof SupportClientError || error instanceof MContentReadError)
    && apiStatus(error) === 403 && error.backendMessage === "EXPORT_UNMASKED_FORBIDDEN";
}

export function isExportPermissionDenied(error: unknown) {
  if (isSupportSessionExpired(error)) return false;
  if (isPermissionDenied(error)) return true;
  if (!(error instanceof SupportClientError || error instanceof MContentReadError)) return false;
  const status = apiStatus(error);
  return status === 403
    && ["PERMISSION_DENIED", "ADMIN_PASSWORD_CHANGE_REQUIRED", "无权限访问"].includes(error.backendMessage ?? "");
}

export function exportTaskHidden(error: unknown) {
  if (!(error instanceof SupportClientError || error instanceof MContentReadError)) return false;
  const status = apiStatus(error);
  return status === 404 && error.backendMessage === "EXPORT_TASK_NOT_FOUND"
    || status === 403 && ["EXPORT_TASK_NOT_FOUND", "EXPORT_SCOPE_CHANGED", "EXPORT_APPLICANT_INELIGIBLE"].includes(error.backendMessage ?? "");
}

export function exportPreviewChanged(error: unknown) {
  return error instanceof SupportClientError && apiStatus(error) === 409 && error.backendMessage === "EXPORT_PREVIEW_CHANGED";
}

function outcomeUnknown(error: unknown) {
  if (!(error instanceof SupportClientError)) return true;
  const status = apiStatus(error);
  return status === undefined || status >= 500 || status === 408
    || error.apiCode === undefined || error.apiCode >= 500 || error.apiCode === 408 || !error.backendMessage
    || ["IDEMPOTENCY_REQUEST_IN_PROGRESS", "IDEMPOTENCY_RESULT_UNKNOWN", "EXPORT_IDEMPOTENCY_CONFLICT"].includes(error.backendMessage);
}

function writeError(error: unknown) {
  if (isExportPermissionDenied(error)) return new Error("ADMIN_PERMISSION_DENIED", { cause: error });
  return error;
}

export const NO_EXPORT_GROUP_REASON = "没有负责的组，暂时不能导出";
/** 业绩数据升级中，后端不接新的导出（预检写 EXPORT_GENERATION_UPGRADING）：页头「导出业绩」禁用，升级完恢复。 */
export const UPGRADING_EXPORT_REASON = "数据正在升级，升级完才能导出";

function exportAvailability(options: Options | null | undefined) {
  return {
    canExport: options === undefined || options?.scopes.some(scope => scope.blocked === null && scope.allowed.length > 0) === true,
    exportBlocked: options?.scopes.some(scope => scope.blocked === "NO_MANAGED_GROUP") && !options.scopes.some(scope => scope.blocked === null)
      ? NO_EXPORT_GROUP_REASON : undefined,
  };
}

const readMineTotal = (signal: AbortSignal) => read("?view=MINE&pageNum=1&pageSize=1", value => {
  const row = object(value);
  array(row.records, object);
  return integer(row.total);
}, signal);

function keepMineView(result: PromiseSettledResult<number>) {
  if (result.status === "fulfilled") return true;
  const status = result.reason instanceof SupportClientError ? apiStatus(result.reason) : undefined;
  return !isExportPermissionDenied(result.reason) && (status === undefined || status === 408 || status >= 500);
}

export type ExportOptionsRead = "reading" | "failed" | "settled";
export function usePerformanceExportPorts(scopeRevision = 0, recordsRefresh = 0, onOptionsRead?: (state: ExportOptionsRead) => void) {
  const session = useAdminAuth(state => state.session), epoch = useAdminAuth(state => state.authEpoch);
  const active = useAdminAuth(state => state.isAuthenticated && !state.logoutPending && !state.logoutUnknown);
  const [access, setAccess] = useState<{ key: string; epoch: number; options: Options | null | undefined; canReadMine: boolean; mineTotal?: number } | null>(null);
  const [revision, setRevision] = useState(0);
  const key = `${session?.adminId}:${epoch}:${session?.authorities.join(",")}:${scopeRevision}:${revision}`;
  const authorized = active && !!session && !session.passwordChangeRequired
    && session.authorities.some(code => code === "service_m1_read" || code === "service_m3_read");
  const canRequest = !!session && (session.authorities.includes(SUMMARY) || session.authorities.includes(DETAIL));
  const name = session?.operator || session?.username || "";
  const maskingOwner = authorized && session?.authorities.includes(DETAIL) ? `${session.adminId}:${epoch}` : undefined;
  const maskingOptions = useMemo<MaskingOptions>(() => {
    let revision = 0;
    let options: Promise<MaskingCapability> | undefined;
    return {
      revision: () => revision,
      read(refresh = false) {
        if (!maskingOwner) return Promise.resolve({ revision, selectable: false });
        if (!refresh && options) return options;
        const requestRevision = ++revision;
        let timeout: ReturnType<typeof setTimeout>;
        options = Promise.race([
          fetchExportMaskingOptions().then(result => result.has("M_PERFORMANCE_CUSTOMER_DETAIL"), () => undefined),
          new Promise<undefined>(resolve => { timeout = setTimeout(resolve, READ_LIMIT_MS, undefined); }),
        ]).then(selectable => {
          if (selectable === undefined && revision === requestRevision) options = undefined;
          return { revision: requestRevision, selectable: selectable === true };
        }).finally(() => clearTimeout(timeout));
        return options;
      },
    };
  }, [maskingOwner]);
  useEffect(() => {
    if (!authorized || !canRequest) { onOptionsRead?.("settled"); return; }
    const controller = new AbortController();
    const signal = controller.signal;
    onOptionsRead?.("reading");
    void Promise.allSettled([
      // 选项只决定能不能发起导出，和导出记录分别读取。
      read("/options", parseOptions, AbortSignal.any([signal, AbortSignal.timeout(10_000)])),
      readMineTotal(signal),
    ] as const).then(([options, mine]) => {
      if (signal.aborted) return;
      const mineTotal = mine.status === "fulfilled" ? mine.value : undefined;
      const exportOptions = options.status === "fulfilled" ? options.value : isExportPermissionDenied(options.reason) ? null : undefined;
      setAccess({ key, epoch, options: exportOptions, canReadMine: keepMineView(mine), mineTotal });
      onOptionsRead?.(exportOptions === undefined ? "failed" : "settled");
    });
    return () => controller.abort();
  }, [authorized, canRequest, key, epoch, onOptionsRead]);
  const retryMineView = useEffectEvent(async (signal: AbortSignal) => {
    if (access?.key !== key || !access.canReadMine || access.mineTotal !== undefined) return;
    const [mine] = await Promise.allSettled([readMineTotal(signal)]);
    if (signal.aborted) return;
    setAccess(current => current?.key === key ? {
      ...current,
      canReadMine: keepMineView(mine),
      mineTotal: mine.status === "fulfilled" ? mine.value : current.mineTotal,
    } : current);
  });
  useEffect(() => {
    if (!recordsRefresh) return;
    const controller = new AbortController();
    void retryMineView(controller.signal);
    return () => controller.abort();
  }, [key, recordsRefresh]);
  const accessReady = access?.key === key;
  const operations = useMemo(() => {
    if (!authorized || !canRequest || !session || !accessReady) return;
    return exportPorts({ id: String(session.adminId), epoch, name, nameIdentity: session.operatorIdentity, authorities: session.authorities },
      () => { setAccess(null); setRevision(value => value + 1); },
      options => setAccess(current => current?.key === key ? { ...current, options } : current),
      total => setAccess(current => current?.key === key && current.mineTotal !== total ? { ...current, mineTotal: total } : current),
      maskingOptions);
  }, [authorized, canRequest, epoch, key, name, session?.operatorIdentity, accessReady, maskingOptions]);
  const ports = useMemo<PerfExportPorts | null | undefined>(() => {
    if (!authorized || !canRequest) return null;
    if (!operations || !access) return undefined;
    if (access.options === null && !access.canReadMine) return null;
    return { ...operations, persona: { canReadMine: access.canReadMine, mineTotal: access.mineTotal, ...exportAvailability(access.options) } };
  }, [authorized, canRequest, operations, access]);
  // Keep only the disabled trigger while retrying; never reuse stale operations or record access.
  const retryReason = ports === undefined && access?.epoch === epoch && access.options === undefined
    ? "正在加载导出内容…" : undefined;
  return { ports, retryReason };
}

function exportPorts(operator: Operator, invalidateAccess: () => void, updateOptions: (options: Options) => void,
  updateMineTotal: (total: number) => void, maskingOptions: MaskingOptions): Omit<PerfExportPorts, "persona"> {
  const requestEpoch = adminAuthLifecycleEpoch();
  const operatorCurrent = () => isCurrentOperator(operator) && requestEpoch === adminAuthLifecycleEpoch() && adminAuthActivityAllowed();
  const requireCurrentOperator = () => {
    if (!operatorCurrent()) throw new AdminAuthEpochChangedError();
  };
  const requireCurrentResponse = (value: string) => {
    requireCurrentOperator();
    return value;
  };
  let choices = new Map<string, ScopeChoice>();
  let latest: { id: string; payload: Selection; preview: Preview; maskingRevision?: number } | undefined;
  let previewSequence = 0;
  let months: string[] = [];
  let restoration: { kind: "conditions-changed"; differences: ExportConditionDifference[] } | undefined;
  let lastVisible: (ExportVisibleReceipt & { operationId: string }) | undefined;
  const readOriginalScopeLabel = async (selection: Selection, signal?: AbortSignal) =>
    originalScopeLabel(await read("/options", parseOptions, signal), selection, operator.authorities);
  const mySubmit = () => operatorCurrent() ? store.list().find(row => row.fingerprint === SUBMIT_SLOT) : undefined;
  const pendingCreation = () => {
    const original = mySubmit();
    if (!original?.maskingConflict) return original;
    // Older versions kept accepted conflicts in the creation slot.
    settleOriginal(original);
  };
  const savedSubmit = (commandKey: string) => store.list().find(row => row.commandKey === commandKey);
  const downloadBlock = (taskId: string) =>
    operatorCurrent() && store.list().some(row => row.maskingConflict?.taskId === taskId) ? "MASKING_CONFLICT" as const : undefined;
  const parseTaskResponse = taskParser(operator);
  const reconcileTaskMasking = (task: ExportTask, responseMasking: unknown): ExportTask => {
    if (!task.mine || task.type !== "CUSTOMER_DETAIL") return task;
    const original = store.list().find(row => row.customerTaskId === task.taskId || row.maskingConflict?.taskId === task.taskId);
    if (original?.maskingConflict?.taskId === task.taskId) return { ...task, ...EXPORT_TASK_MASKING_CONFLICT };
    if (responseMasking !== "NONE" || !original?.acceptedRequestId || original.body.masked === false) return task;
    settleOriginal({
      ...original,
      maskingConflict: { requestId: original.acceptedRequestId, taskId: task.taskId, masking: "NONE" },
    });
    return { ...task, ...EXPORT_TASK_MASKING_CONFLICT };
  };
  const submittedTask = (task: ExportTask, masking: Pick<ExportSubmitted, "maskingConflict" | "maskingFallback">): ExportSubmitted => {
    const { type, taskId, state, rows, canDownload, mine, decidedBy, decidedAt, decidedAtRaw, failure, scopeLost, masking: actual } = task;
    const result = { type, taskId, state, rows, canDownload, mine, requesterIdentity: task.requesterIdentity, reviewerIdentity: task.reviewerIdentity, decidedBy, decidedAt, decidedAtRaw, failure, scopeLost, masking: actual, ...masking };
    return masking.maskingConflict ? { ...result, ...EXPORT_TASK_MASKING_CONFLICT } : result;
  };
  const parseBatch = (value: unknown, masked?: boolean): { requestId: string; rows: ExportSubmitted[] } => {
    const row = object(value);
    const requestId = id(row.requestId);
    const rows = array(row.items, value => {
      const task = parseTaskResponse(value);
      if (!task.mine) invalid("export.batchOwner");
      // A legacy PENDING_APPROVAL item is still a confirmed submission.
      const customerDetail = task.type === "CUSTOMER_DETAIL";
      return submittedTask(task, {
        maskingFallback: customerDetail && !task.scopeLost && masked === false && task.masking !== "NONE",
        maskingConflict: customerDetail && (masked !== false && object(value).masking === "NONE" || downloadBlock(task.taskId) === "MASKING_CONFLICT"),
      });
    });
    return { requestId, rows };
  };
  const linkCustomerTask = (record: SavedSubmit, requestId: string, rows: ExportSubmitted[]) => {
    const task = rows.find(item => item.type === "CUSTOMER_DETAIL");
    if (!task || record.maskingConflict) return record;
    if (!task.maskingConflict && record.customerTaskId === task.taskId && record.acceptedRequestId === requestId) return record;
    const maskingConflict = task.maskingConflict ? { requestId, taskId: task.taskId, masking: "NONE" as const } : undefined;
    return { ...record, acceptedRequestId: requestId, customerTaskId: task.taskId, maskingConflict };
  };
  const readTask = (taskId: string, signal?: AbortSignal) => {
    requireCurrentOperator();
    return read(`/${id(taskId)}`, value => {
      const task = parseTaskResponse(value);
      if (task.taskId !== taskId) invalid("export.taskIdentity");
      return reconcileTaskMasking(task, object(value).masking);
    }, signal, requireCurrentResponse);
  };
  const requireCurrentMasking = (revision: number | undefined) => {
    if (revision !== undefined && revision !== maskingOptions.revision()) throw new Error("重新检查导出内容后再提交。");
  };
  const refreshAfterUnmaskedDenial = () => {
    void maskingOptions.read(true);
    announcePermissionDenied();
  };
  const postPreview = async (selection: Selection, revision: number | undefined, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    requireCurrentOperator();
    requireCurrentMasking(revision);
    try {
      const timeout = AbortSignal.timeout(READ_LIMIT_MS);
      return await post("/preview", selection, parsePreview, undefined, signal ? AbortSignal.any([signal, timeout]) : timeout, requireCurrentResponse);
    } catch (error) {
      requireCurrentOperator();
      if (isExportUnmaskedForbidden(error)) refreshAfterUnmaskedDenial();
      throw error;
    }
  };
  const requestPreview = async (query: ExportPreviewQuery, signal?: AbortSignal) => {
    const sequence = ++previewSequence;
    latest = undefined;
    const choice = choices.get(query.scope);
    if (!choice || query.types.some(type => !choice.types.includes(type))) invalid("export.scope");
    requireCurrentOperator();
    const capability = query.types.includes("CUSTOMER_DETAIL") ? await maskingOptions.read() : undefined;
    const masked = capability?.selectable ? query.masked ?? false : undefined;
    const selection: Selection = { month: query.month, scope: choice.scope, types: EXPORT_TYPES.filter(type => query.types.includes(type)), masked };
    const catalog = selection.types.length !== choice.types.length
      ? { ...selection, types: choice.types } : selection;
    // 预检只读，和其他读取一样有时限；提交导出不加。
    const display = await postPreview(catalog, capability?.revision, signal);
    if (display.items.some(item => item.reasons.includes("PERMISSION_DENIED"))) throw new Error("ADMIN_PERMISSION_DENIED");
    const accepted = selection.types.length && catalog !== selection ? await postPreview(selection, capability?.revision, signal) : display;
    if (accepted.items.some(item => item.reasons.includes("PERMISSION_DENIED"))) throw new Error("ADMIN_PERMISSION_DENIED");
    for (const [request, response] of [[catalog, display], [selection.types.length ? selection : catalog, accepted]] as const) {
      if (response.scope.kind !== request.scope.kind || JSON.stringify(array(response.scope.groupIds, id).sort()) !== JSON.stringify([...(request.scope.groupIds ?? [])].sort())
        || (response.window && response.window.month !== request.month)
        || JSON.stringify(response.items.map(item => item.type).sort()) !== JSON.stringify([...request.types].sort())) invalid("export.previewSelection");
    }
    requireCurrentOperator();
    requireCurrentMasking(capability?.revision);
    if (sequence === previewSequence && selection.types.length) {
      latest = { id: fingerprint({ ...query, masked }), payload: selection, preview: accepted, maskingRevision: capability?.revision };
    }
    const sameWindow = display.window && accepted.window ? samePerformanceWindow(display.window, accepted.window) : display.window === accepted.window;
    return { ...accepted, canSelectMasking: capability?.selectable ?? false, previewMasked: masked,
      items: display.items.map(item => accepted.items.find(other => other.type === item.type)
      ?? (sameWindow ? item : { ...item, check: { state: "failed" as const, text: "这一版数据变了，重新检查后再提交。" } })) };
  };
  const submittedBatch = (value: unknown, { types, masked }: Selection) => {
    const batch = parseBatch(value, masked);
    if (JSON.stringify(batch.rows.map(row => row.type).sort()) !== JSON.stringify([...types].sort())) invalid("export.batchTypes");
    return batch;
  };
  const settleSubmission = (record: SavedSubmit, { requestId, rows }: ReturnType<typeof submittedBatch>) => {
    const linked = linkCustomerTask(savedSubmit(record.commandKey) ?? record, requestId, rows);
    settleOriginal(linked);
    const conflict = linked.maskingConflict;
    return conflict ? rows.map(row => row.taskId === conflict.taskId ? { ...row, ...EXPORT_TASK_MASKING_CONFLICT } : row) : rows;
  };
  const deliverSubmit = async (record: SavedSubmit) => {
    try {
      requireCurrentOperator();
      const result = await post("", record.body, value => submittedBatch(value, record.body), record.commandKey, undefined, requireCurrentResponse);
      requireCurrentOperator();
      return settleSubmission(record, result);
    } catch (error) {
      requireCurrentOperator();
      if (isSupportSessionExpired(error)) throw error;
      if (isExportUnmaskedForbidden(error)) {
        forget(record);
        refreshAfterUnmaskedDenial();
        throw error;
      }
      if (exportPreviewChanged(error)) {
        const drafts = draftsFor(operator);
        if (drafts) drafts.submit = restoredDraft(record);
      } else if (outcomeUnknown(error)) {
        let result: ReturnType<typeof submittedBatch> | undefined;
        try {
          const found = await receipt("/command-receipt", record.commandKey, requireCurrentResponse);
          requireCurrentOperator();
          if (found.status === "SUCCEEDED") result = submittedBatch(found.batch, record.body);
        } catch (lookupError) {
          requireCurrentOperator();
          if (isSupportSessionExpired(lookupError)) throw lookupError;
        }
        if (result) return settleSubmission(record, result);
        throw new ExportOutcomeUnknownError("提交后没收到结果，请查询原操作。");
      }
      forget(record);
      throw writeError(error);
    }
  };
  return {
    invalidateAccess,
    async open(initial, masked = false, previewSignal) {
      requireCurrentOperator();
      previewSequence++;
      latest = undefined;
      const options = await read("/options", parseOptions, undefined, requireCurrentResponse);
      requireCurrentOperator();
      updateOptions(options);
      choices = exportChoices(options, operator.authorities);
      months = options.months.map(month => month.value);
      restoration = undefined;
      const original = pendingCreation();
      if (original) return originalDialog(options, original, operator, choices);
      const retained = draftsFor(operator)?.submit;
      const draft = retained && visibleOriginalScope(options, retained.selection, operator.authorities) ? retained : undefined;
      const recoveredMasked = draft?.selection.types.includes("CUSTOMER_DETAIL") ? draft.selection.masked ?? true : undefined;
      const differences: ExportConditionDifference[] = [];
      if (draft) {
        const approved = choices.get(draft.query.scope);
        const originalScope = draft.selection.scope;
        if (!months.includes(draft.selection.month)) differences.push({ field: "month", original: draft.selection.month });
        if (!approved || approved.scope.kind !== originalScope.kind
          || JSON.stringify([...(approved.scope.groupIds ?? [])].sort()) !== JSON.stringify([...(originalScope.groupIds ?? [])].sort())) {
          const availableGroups = options.scopes.find(entry => entry.kind === originalScope.kind && !entry.blocked)?.groups;
          const current = approved?.scope ?? (originalScope.kind === "MANAGED_GROUPS" && availableGroups?.length
            ? { kind: originalScope.kind, groupIds: availableGroups.map(group => group.id) } : undefined);
          differences.push({ field: "scope", original: originalScope, current });
        }
        const allowed = approved?.types ?? options.scopes.find(entry => entry.kind === originalScope.kind && !entry.blocked)?.allowed
          .filter(type => operator.authorities.includes(TYPES[type])) ?? [];
        const removed = draft.selection.types.filter(type => !allowed.includes(type));
        if (removed.length) differences.push({ field: "types", removed });
        if (differences.length) restoration = { kind: "conditions-changed", differences };
      }
      const defaultMonth = options.months.find(month => month.value === initial?.month)?.value ?? months[0] ?? "";
      const defaultScope = initial?.scope && choices.has(initial.scope) ? initial.scope : choices.keys().next().value ?? "";
      const month = differences.some(diff => diff.field === "month") ? "" : draft?.selection.month ?? defaultMonth;
      const scope = differences.some(diff => diff.field === "scope") ? "" : draft?.query.scope ?? defaultScope;
      const types = choices.get(scope)?.types ?? [];
      const selected = differences.some(diff => diff.field === "types") ? []
        : draft?.selection.types ?? (types.includes("SUMMARY") ? ["SUMMARY" as const] : []);
      const preview = !restoration && month && scope && types.length
        ? await requestPreview({ month, scope, types: selected, masked: recoveredMasked ?? masked }, previewSignal) : undefined;
      return {
        ...exportDialogCatalog(options, choices, operator), month, scope,
        asOf: preview?.window ? businessStamp(Date.parse(preview.window.asOf)) : "—",
        items: preview?.items ?? uncheckedItems(restoration ? types : []),
        selected: draft ? selected : selected.filter(type => preview?.items.some(item => item.type === type && !["empty", "stale", "unavailable"].includes(item.check.state))),
        blocked: exportAvailability(options).exportBlocked ?? previewBlocked(preview), restoration, recoveredReason: draft?.reason,
        recoveredMasked, canSelectMasking: preview?.canSelectMasking, previewMasked: preview?.previewMasked,
      };
    },
    async check(query, edited, previewSignal) {
      requireCurrentOperator();
      const types = choices.get(query.scope)?.types ?? [];
      if (restoration && (!edited || !months.includes(query.month) || !query.types.length || query.types.some(type => !types.includes(type)))) {
        previewSequence++;
        latest = undefined;
        return { items: uncheckedItems(types), asOf: "—", restoration };
      }
      const preview = await requestPreview(query, previewSignal);
      restoration = undefined;
      return {
        items: preview.items, asOf: preview.window ? businessStamp(Date.parse(preview.window.asOf)) : "—", blocked: previewBlocked(preview),
        canSelectMasking: preview.canSelectMasking, previewMasked: preview.previewMasked,
      };
    },
    async submit(query, reason) {
      requireCurrentOperator();
      const original = pendingCreation();
      if (original) throw new ExportOutcomeUnknownError("请先查询原操作。");
      if (restoration || !latest || latest.id !== fingerprint(query) || !latest.preview.window || latest.preview.items.some(item => item.check.state !== "ok" || item.check.rows === null)) throw new Error("重新检查导出内容后再提交。");
      requireCurrentMasking(latest.maskingRevision);
      const body = { ...latest.payload, previewVersion: latest.preview.version, reason };
      latest = undefined;
      const key = save(SUBMIT_SLOT, { action: "SUBMIT", body, selection: query });
      const drafts = draftsFor(operator);
      if (drafts) delete drafts.submit;
      const record = store.list().find(row => row.commandKey === key);
      if (!record) return invalid("export.savedSubmission");
      return deliverSubmit(record);
    },
    pendingSubmit() {
      const original = mySubmit();
      return original && !original.maskingConflict
        ? { ...originalFields(original), ...restoredDraft(original), acceptedRequestId: original.acceptedRequestId }
        : undefined;
    },
    async canShowOriginalSubmit(selection, signal) {
      return (await readOriginalScopeLabel(selection, signal)) !== undefined;
    },
    subscribePending(update) {
      pendingListeners.add(update);
      return () => { pendingListeners.delete(update); };
    },
    async lookupSubmit(): Promise<SubmitLookup> {
      requireCurrentOperator();
      const original = pendingCreation();
      if (!original) return { kind: "missing" };
      const previous = lastVisible?.operationId === original.commandKey ? lastVisible : undefined;
      const verifyOriginal = async () => {
        requireCurrentOperator();
        try {
          // 回执已经到手，核对原范围只等一小会儿：没等到就按没核实处理（原填写内容继续遮着），结果和下载照常给。
          const options = await read("/options", parseOptions, AbortSignal.timeout(8_000), requireCurrentResponse);
          requireCurrentOperator();
          const data = originalDialog(options, original, operator);
          return data.originalHidden ? undefined : data;
        } catch (error) {
          requireCurrentOperator();
          if (isSupportSessionExpired(error)) throw error;
          return undefined;
        }
      };
      const keepVisibleReceipt = (requestId: string, rows: ExportSubmitted[], originalView?: ExportDialogData): SubmitLookup => {
        const checkedAt = Date.now();
        lastVisible = { operationId: original.commandKey, rows, checkedAt };
        return { kind: "partial", requestId, rows, checkedAt, originalView };
      };
      try {
        const found = await receipt("/command-receipt", original.commandKey, requireCurrentResponse);
        requireCurrentOperator();
        if (found.status === "SUCCEEDED") {
          const { requestId, rows } = parseBatch(found.batch, original.body.masked);
          const visibleTypes = new Set(rows.map(row => row.type));
          if (visibleTypes.size !== rows.length || rows.some(row => !original.body.types.includes(row.type))) {
            return { kind: "pending", expired: isRetryExpired(original) };
          }
          const saved = savedSubmit(original.commandKey) ?? original;
          const linked = linkCustomerTask(saved, requestId, rows);
          if (linked !== saved) {
            if (linked.maskingConflict) settleOriginal(linked);
            else updateOriginal(linked);
          }
          const originalView = rows.length > 0 && rows.every(row => !row.scopeLost) ? await verifyOriginal() : undefined;
          requireCurrentOperator();
          const current = savedSubmit(original.commandKey) ?? linked;
          const conflict = current.maskingConflict;
          if (conflict) {
            const task = rows.find(row => row.taskId === conflict.taskId);
            if (task) Object.assign(task, EXPORT_TASK_MASKING_CONFLICT);
          }
          if (visibleTypes.size < original.body.types.length) {
            if (!conflict && current.acceptedRequestId !== requestId) updateOriginal({ ...current, acceptedRequestId: requestId });
            return keepVisibleReceipt(requestId, rows, originalView);
          }
          if (!conflict) settleOriginal(current);
          return { kind: "matched", rows, originalView };
        }
        if (found.status === "FAILED" || found.status === "CONFIRMED_NOT_EXECUTED") {
          const draft = restoredDraft(original);
          const drafts = draftsFor(operator);
          if (drafts) drafts.submit = draft;
          const originalView = await verifyOriginal();
          requireCurrentOperator();
          forget(original);
          return { kind: "cleared", originalView };
        }
        enumeration(found.status, ["UNKNOWN", "PROCESSING"]);
        const originalView = await verifyOriginal();
        return { kind: "pending", expired: isRetryExpired(original), originalView,
          previous: originalView ? previous : undefined };
      } catch (error) {
        requireCurrentOperator();
        if (isSupportSessionExpired(error)) throw error;
        if (isExportPermissionDenied(error)) {
          lastVisible = undefined;
          throw error;
        }
        return { kind: "check-failed" };
      }
    },
    async tasks(page, pageSize, signal) {
      requireCurrentOperator();
      return read(`?view=MINE&pageNum=${page}&pageSize=${pageSize}`, value => {
        signal?.throwIfAborted();
        const row = object(value);
        if (integer(row.pageNum) !== page || integer(row.pageSize) !== pageSize) invalid("export.taskPage");
        const total = integer(row.total);
        const records = array(row.records, value => ({ task: parseTaskResponse(value), masking: object(value).masking }));
        return { rows: records.map(({ task, masking }) => reconcileTaskMasking(task, masking)), total };
      }, signal, requireCurrentResponse).then(result => {
        if (!signal?.aborted) updateMineTotal(result.total);
        return result;
      });
    },
    task: readTask,
    downloadBlock,
    async download(taskId): Promise<ExportDownload> {
      const abandonedDownload = { kind: "unconfirmed", sessionExpired: true } as const;
      const maskingConflict = (task?: ExportTask) => downloadBlock(taskId)
        ? { kind: "masking-conflict" as const, task: task && { ...task, ...EXPORT_TASK_MASKING_CONFLICT } }
        : undefined;
      const unavailable = (task: ExportTask): ExportDownload | undefined => {
        const conflict = maskingConflict(task);
        if (conflict) return conflict;
        if (task.state === "EXPIRED") return { kind: "expired", task };
        if (task.state !== "READY") return { kind: "unconfirmed", task };
        if (!task.canDownload) return { kind: "forbidden", task };
      };
      const readFailure = (error: unknown) => {
        if (isSupportSessionExpired(error)) return { kind: "unconfirmed", sessionExpired: true } as const;
        if (isExportPermissionDenied(error)) return { kind: "forbidden", permissionDenied: true } as const;
        if (isExportUnmaskedForbidden(error)) {
          refreshAfterUnmaskedDenial();
          return { kind: "forbidden", permissionDenied: "EXPORT_UNMASKED_FORBIDDEN" } as const;
        }
        if (!(error instanceof SupportClientError || error instanceof MContentReadError)) return undefined;
        const status = apiStatus(error), code = error.backendMessage;
        if (status === 410 && code !== "EXPORT_TOKEN_EXPIRED") return { kind: "expired" } as const;
        if (status === 404 || status === 409 && code === "EXPORT_SCOPE_CHANGED"
          || status === 403 && code !== "EXPORT_TOKEN_INVALID" && code !== "EXPORT_TOKEN_REQUIRED") return { kind: "forbidden" } as const;
      };
      try {
        const task = await readTask(taskId);
        requireCurrentOperator();
        const blocked = unavailable(task);
        if (blocked) return blocked;
        const token = await post(`/${id(taskId)}/download-token`, undefined, value => {
          const row = object(value); instant(row.expiresAt); return text(row.token);
        }, undefined, undefined, requireCurrentResponse);
        requireCurrentOperator();
        const blockedBeforeFile = unavailable(task);
        if (blockedBeforeFile) return blockedBeforeFile;
        const response = await guardedFetch(`/api/admin/content${PATH}/${taskId}/file`, { headers: { "X-Download-Token": token }, cache: "no-store", credentials: "same-origin" });
        requireCurrentOperator();
        if (!response.ok || response.headers.get("Content-Type")?.split(";")[0] !== "text/csv") {
          const responseText = await readSupportResponseText(response);
          requireCurrentOperator();
          parseSupportApiEnvelope(response.status, responseText, false);
          throw new Error("下载没有完成。");
        }
        const fileName = fileNameFromContentDisposition(response.headers.get("Content-Disposition"), `performance-${taskId}.csv`);
        const blob = await response.blob();
        requireCurrentOperator();
        const blockedBeforeDelivery = unavailable(task);
        if (blockedBeforeDelivery) return blockedBeforeDelivery;
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url; link.download = fileName; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 0);
        return { kind: "downloaded" };
      } catch (error) {
        if (!operatorCurrent()) return abandonedDownload;
        const blocked = readFailure(error);
        if (blocked && ("sessionExpired" in blocked || "permissionDenied" in blocked)) return blocked;
        try {
          const task = await readTask(taskId);
          requireCurrentOperator();
          const conflict = maskingConflict(task);
          if (conflict) return conflict;
          if (blocked) return { ...blocked, task: { ...task, state: blocked.kind === "expired" ? "EXPIRED" : task.state, canDownload: false } };
          return unavailable(task) ?? { kind: "retry", task };
        } catch (readError) {
          if (!operatorCurrent()) return abandonedDownload;
          return readFailure(readError) ?? maskingConflict() ?? blocked ?? { kind: "unconfirmed" };
        }
      }
    },
  };
}
