import { canAccessResolvedPath, resolveVisibleDomains } from "@/lib/nav/console-nav";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { adminIdentityFromParts } from "./admin-identity";
import { visibleReasonLength } from "./a2-client";
import { containsHan } from "./content-language-rules";
import { fetchDirectCommandReceiptDetails } from "./direct-command-receipt";
import { displayAdminError, formatAdminApiError, guardedFetch } from "./error-messages";
import { explicitRejectionCode } from "./explicit-rejection";
import { NOTICE_DEFAULT_COPY } from "./i9-default-copy";
import {
  NOTICE_EVENT_KEYS, NOTICE_LANGUAGES, NOTICE_TEXT_FIELDS, noticeTextLimit,
  type NoticeContent, type NoticeDraft, type NoticeFieldPath, type NoticeLanguage,
  type NoticeOverview, type NoticeSaveRequest, type NoticeTemplate, type NoticeTextField,
} from "./i9-important-notice-contract";
import { isDeterministicRejection, isIdempotencyOutcomeOpen, OutcomeUnknownError } from "./outcome-classification";
import {
  createPendingMutationStore, createPendingRecovery, ORIGINAL_UNKNOWN_TEXT, type PendingMutationRecord,
} from "./pending-mutation-store";
import { isSupportImTool, supportImLinkError } from "./support-im";

const TEMPLATES = "/api/admin/content/important-notices/templates";
const SCOPE = "I9_IMPORTANT_NOTICE_TEMPLATE_SAVE";
const STALE = "IMPORTANT_NOTICE_TEMPLATE_STALE_VERSION";
const INVALID = "IMPORTANT_NOTICE_TEMPLATE_INVALID";
const MISMATCH = "IDEMPOTENCY_KEY_PAYLOAD_MISMATCH";

export type NoticeChange = { action: "edit"; draft: NoticeDraft } | { action: "enable" | "disable" };
export type NoticeFieldErrors = Partial<Record<NoticeFieldPath, string>>;
export type NoticeQueryResult =
  | { state: "SUCCEEDED"; record: NoticeCommand }
  | { state: "REJECTED" | "NOT_EXECUTED"; error: Error }
  | { state: "NOT_FOUND" | "UNKNOWN" | "PROCESSING" | "FAILED"; message: string };

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const nullableText = (value: unknown) => value === null || typeof value === "string";
const timestamp = (value: unknown) => value === null || typeof value === "string" && Number.isFinite(Date.parse(value));
const validDays = (days: unknown) => count(days) && days >= 1 && days <= 30;

function isContent(value: unknown): value is NoticeContent {
  return object(value) && NOTICE_LANGUAGES.every(language => {
    const text = value[language];
    return object(text) && NOTICE_TEXT_FIELDS.every(field => typeof text[field] === "string");
  });
}

// 只校验读取契约。未填写的出厂模板、后来下架的页面、旧的字数上限都不能挡住读取和原样停用。
function isDraft(value: unknown): value is NoticeDraft {
  return object(value) && validDays(value.validDays) && isContent(value.content)
    && (value.targetType === "PAGE" || value.targetType === "IM" || value.targetType === "SUPPORT_CHAT")
    && (value.imTool === null || isSupportImTool(value.imTool)) && nullableText(value.imLink) && nullableText(value.pageRoute)
    && (value.targetType === "IM" || value.imTool === null && value.imLink === null)
    && (value.targetType === "PAGE" || value.pageRoute === null);
}

function isTemplate(value: unknown): value is NoticeTemplate {
  if (!object(value) || !NOTICE_EVENT_KEYS.some(key => key === value.eventKey)) return false;
  if (!nullableText(value.updatedByName) || !nullableText(value.updatedByUsername)) return false;
  try {
    const identity = adminIdentityFromParts(value.updatedByName ?? "", value.updatedByUsername ?? "", value.updatedByAlias);
    value.updatedByIdentity = value.updatedBy === null ? undefined
      : identity && !value.updatedByName && !value.updatedByUsername ? null : identity;
  } catch { return false; }
  const funds = value.eventKey === "WITHDRAWAL_FROZEN" || value.eventKey === "PURCHASE_REVIEW";
  return value.category === (funds ? "FUNDS" : "CONGRATS") && (!funds || value.targetType === "SUPPORT_CHAT")
    && typeof value.enabled === "boolean" && count(value.version) && timestamp(value.enabledAt) && (!value.enabled || value.enabledAt !== null)
    && timestamp(value.updatedAt) && (value.updatedBy === null || count(value.updatedBy) && value.updatedBy > 0)
    && count(value.generatedUsers) && count(value.shownUsers) && count(value.actedUsers)
    && value.shownUsers <= value.generatedUsers && value.actedUsers <= value.generatedUsers && isDraft(value);
}

function isOverview(value: unknown): value is NoticeOverview {
  if (!object(value)) return false;
  const { templates, pages, requiredLanguages } = value;
  return count(value.missingImCount) && Array.isArray(templates) && templates.length === NOTICE_EVENT_KEYS.length
    && templates.every(isTemplate) && new Set(templates.map(t => t.eventKey)).size === templates.length
    && Array.isArray(requiredLanguages) && requiredLanguages.includes("en")
    && requiredLanguages.every(language => NOTICE_LANGUAGES.includes(language)) && new Set(requiredLanguages).size === requiredLanguages.length
    && Array.isArray(pages) && pages.every(page => object(page) && typeof page.value === "string" && page.value.trim()
      && typeof page.label === "string" && page.label.trim()) && new Set(pages.map(page => page.value)).size === pages.length;
}

function hasAccess(actorId: number, write: boolean) {
  const { session, isAuthenticated, logoutPending, logoutUnknown } = useAdminAuth.getState();
  return isAuthenticated && !logoutPending && !logoutUnknown && session?.adminId === actorId && !session.passwordChangeRequired
    && canAccessResolvedPath(resolveVisibleDomains(session), "/content/important-notices")
    && (!write || session.authorities.includes("content_i9_write"));
}

function apiError(status: number, backendMessage: string, details?: unknown) {
  return Object.assign(new Error(formatAdminApiError(backendMessage, "", "write", details)), { status, backendMessage, details });
}

function requireAccess(actorId: number, write = false) {
  if (!hasAccess(actorId, write)) throw apiError(403, "ADMIN_PERMISSION_DENIED");
}

function unknownResult() {
  return new OutcomeUnknownError(formatAdminApiError("I9_RESULT_UNKNOWN", ""));
}

async function responseData(response: Response, write: boolean) {
  const raw: unknown = await response.json().catch(() => null);
  const data = object(raw) ? raw : undefined;
  const code = data?.code;
  const message = typeof data?.message === "string" ? data.message : "";
  const status = response.ok && typeof code === "number" && code !== 0 ? code : response.status;
  if (response.headers.get("X-Nexion-Upstream-Outcome")?.trim().toLowerCase() === "unknown") {
    throw write ? unknownResult() : new Error("I9_RESPONSE_INVALID");
  }
  if (status === 401 || status === 403) {
    const fallback = status === 401 ? "ADMIN_AUTH_REQUIRED" : "ADMIN_PERMISSION_DENIED";
    throw apiError(status, /^ADMIN_[A-Z_]+$/.test(message) ? message : fallback, data?.data);
  }
  if (write && (status >= 500 || [408, 425, 429].includes(status) || isIdempotencyOutcomeOpen(message)
    || message === "IDEMPOTENCY_PREVIOUS_REQUEST_FAILED")) throw unknownResult();
  if (typeof code !== "number" || !Number.isSafeInteger(code) || !message.trim() || !response.ok && code === 0) {
    throw write ? unknownResult() : new Error("I9_RESPONSE_INVALID");
  }
  if (!response.ok || code !== 0) {
    if (!isDeterministicRejection(response.status, code) && write) throw unknownResult();
    if (!/^[A-Z][A-Z0-9_]*$/.test(message)) throw write ? unknownResult() : new Error("I9_RESPONSE_INVALID");
    throw apiError(status, message, data?.data);
  }
  return data?.data;
}

export async function fetchNoticeOverview(actorId: number, saved?: NoticeCommand, signal?: AbortSignal): Promise<NoticeOverview> {
  requireAccess(actorId);
  const timeout = AbortSignal.timeout(12_000);
  const response = await guardedFetch(TEMPLATES, { cache: "no-store", signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  const data = await responseData(response, false);
  requireAccess(actorId);
  if (!isOverview(data)) throw new Error("I9_RESPONSE_INVALID");
  // 原号重放可能拿到历史成功；异体回执则不能拿这次的内容核对原操作。
  if (saved && saved.queryOnly !== "mismatch") {
    const current = data.templates.find(t => t.eventKey === saved.base.eventKey);
    const request = noticeCommandRequest(saved);
    if (!current || current.version <= request.expectedVersion
      || current.version === request.expectedVersion + 1 && !matchesSave(current, request)) throw new Error("I9_RESPONSE_INVALID");
  }
  return data;
}

function mapContent(get: (language: NoticeLanguage, field: NoticeTextField) => string): NoticeContent {
  const text = (language: NoticeLanguage) => Object.fromEntries(NOTICE_TEXT_FIELDS.map(field => [field, get(language, field)])) as NoticeContent[NoticeLanguage];
  return { zh: text("zh"), en: text("en"), vi: text("vi") };
}

function destination(draft: NoticeDraft) {
  const { targetType, imTool, imLink, pageRoute } = draft;
  return {
    targetType, imTool: targetType === "IM" ? imTool : null, imLink: targetType === "IM" ? imLink : null,
    pageRoute: targetType === "PAGE" ? pageRoute : null,
  };
}

/** 编辑时按确认差异的口径去掉三语文字首尾空白。启停和原号重放不改写原文。 */
export function noticeDraft(source: NoticeDraft): NoticeDraft {
  return {
    ...destination(source), validDays: source.validDays,
    content: mapContent((language, field) => source.content[language][field].trim()),
  };
}

/** 还没填过文字的祝贺类模板，编辑时带出默认文案；其余从已保存的内容开始。 */
export function noticeStartDraft(base: NoticeTemplate): NoticeDraft {
  const draft = noticeDraft(base);
  const empty = NOTICE_LANGUAGES.every(language => NOTICE_TEXT_FIELDS.every(field => !draft.content[language][field]));
  return { ...draft, content: empty && NOTICE_DEFAULT_COPY[base.eventKey] || draft.content };
}

function sameDestination(a: ReturnType<typeof destination>, b: ReturnType<typeof destination>) {
  return a.targetType === b.targetType && a.imTool === b.imTool && a.imLink === b.imLink && a.pageRoute === b.pageRoute;
}

function sameDraft(a: NoticeDraft, b: NoticeDraft) {
  return a.validDays === b.validDays && sameDestination(a, b)
    && NOTICE_LANGUAGES.every(language => NOTICE_TEXT_FIELDS.every(field => a.content[language][field] === b.content[language][field]));
}

export function noticeDraftChanged(base: NoticeTemplate, mine: NoticeDraft) {
  return !sameDraft(noticeDraft(base), noticeDraft(mine));
}

/** 冲突后只合并编辑项，不继承开关意图、旧理由或操作编号。工具和链接不能来自两次编辑。 */
export function mergeNoticeDraft(base: NoticeTemplate, mine: NoticeDraft, latest: NoticeTemplate) {
  if (base.eventKey !== latest.eventKey) throw new Error("I9_RESPONSE_INVALID");
  const target = destination(mine);
  const start = noticeStartDraft(base).content;
  const draft: NoticeDraft = {
    ...sameDestination(base, target) ? destination(latest) : target,
    validDays: base.validDays === mine.validDays ? latest.validDays : mine.validDays,
    content: mapContent((language, field) => start[language][field] === mine.content[language][field].trim()
      ? latest.content[language][field] : mine.content[language][field]),
  };
  return { base: latest, draft, reason: "" };
}

const LANGUAGES = { zh: "中文", en: "英文", vi: "越南语" };
const REQUIRED_TEXT = { title: "标题", body: "正文", buttonLabel: "按钮文字" };
// OpsImportantNoticeTemplateService：LINE 只匹配独立的大写工具名，资金类另查联系方式、金额和奖励。
const TOOL = /telegram|whats[ -]?app|zalo|电报|纸飞机/iu;
const LINE = /(?:^|[^a-zA-Z])LINE(?![a-zA-Z])/;
const VARIABLE = /\{[a-zA-Z_][a-zA-Z0-9_.]*\}/;
const FUNDS_DETAIL = /https?:\/\/|www\.|(?:t|wa)\.me\/|@\w|\+?\d{7,}|\p{Sc}|\d[\d,.]*\s*(?:USDT?|UVT|VND|元|đồng)|(?:USDT?|UVT|VND)\s*\d|奖励|奖金|\b(?:rewards?|bonus|prize)\b|phần thưởng/iu;

export function validateNoticeChange(base: NoticeTemplate, change: NoticeChange, overview: NoticeOverview): NoticeFieldErrors {
  const errors: NoticeFieldErrors = {};
  const draft = change.action === "edit" ? noticeDraft(change.draft) : base;
  if (!validDays(draft.validDays)) errors.validDays = "要填 1–30 的整数";
  // 列表启停只取已保存整套，不能夹带编辑中的改动。
  if (change.action === "disable" && base.enabled) return errors;
  const funds = base.category === "FUNDS";
  if (funds && draft.targetType !== "SUPPORT_CHAT") errors.targetType = "资金类弹窗只能去站内专属客服。";
  else if (draft.targetType === "IM") {
    if (!isSupportImTool(draft.imTool)) errors.imTool = "请选择兜底 IM 工具。";
    if (!draft.imLink?.trim()) errors.imLink = "兜底 IM 未填，不能保存";
    else if (draft.imTool) {
      const error = supportImLinkError(draft.imTool, draft.imLink);
      if (error) errors.imLink = error;
    }
  } else if (draft.targetType === "PAGE") {
    if (!draft.pageRoute) errors.pageRoute = "请选择站内页面。";
    else if (!overview.pages.some(page => page.value === draft.pageRoute)) errors.pageRoute = "原页面已不可选，换一个页面或改去向。";
  }
  const hasReward = NOTICE_LANGUAGES.some(language => !!draft.content[language].reward);
  for (const language of NOTICE_LANGUAGES) {
    const text = draft.content[language];
    const required = language === "en" || overview.requiredLanguages.includes(language);
    if (!required && NOTICE_TEXT_FIELDS.every(field => !text[field])) continue;
    for (const field of NOTICE_TEXT_FIELDS) {
      const path: NoticeFieldPath = `content.${language}.${field}`;
      const value = text[field];
      const limit = noticeTextLimit(field, language);
      if (funds && field === "reward" && value) errors[path] = "资金类弹窗不能填写奖励。";
      else if (!value && field !== "reward" && field !== "note") {
        errors[path] = `还要填${REQUIRED_TEXT[field]}${required ? "" : `，或把${LANGUAGES[language]}整份清空`}`;
      } else if (!funds && field === "reward" && hasReward && !value) errors[path] = "补上这一种，或清空所有奖励";
      else if (language !== "zh" && containsHan(value)) errors[path] = `${LANGUAGES[language]}里不能有中文字`;
      else if (value.length > limit) errors[path] = `多了 ${value.length - limit} 个字符`;
      else if (VARIABLE.test(value)) errors[path] = "这一项不符合内容规则：不能用变量";
      else if ((funds || field === "buttonLabel") && (TOOL.test(value) || LINE.test(value))) errors[path] = "不能写具体工具名，请改写这一项。";
      else if (funds && FUNDS_DETAIL.test(value)) errors[path] = "只写状态和联系客服，不写原因、金额、奖励和站外联系方式。";
    }
  }
  return errors;
}

export function noticeFormValidation(form: {
  baseline: NoticeTemplate; draft: NoticeDraft; validDaysInput?: string;
  touched?: Partial<Record<NoticeFieldPath, boolean>>; submitted?: boolean; rejected?: NoticeFieldErrors;
}, overview: NoticeOverview) {
  const { baseline, draft, validDaysInput } = form;
  const errors = validateNoticeChange(baseline, { action: "edit", draft }, overview);
  // NumberInput 保留空串和小数的编辑过程，不能把它上一次的整数当成这次的值。
  if (validDaysInput !== undefined && !/^\d+$/.test(validDaysInput)) errors.validDays = "要填 1–30 的整数";
  Object.assign(errors, form.rejected);
  const dirty = noticeDraftChanged(baseline, draft) || !!errors.validDays;
  // 只带出默认文案、自己还没改过的，关掉时不用拦。
  const edited = !!errors.validDays || !sameDraft(noticeStartDraft(baseline), noticeDraft(draft));
  const fieldErrors = form.submitted ? errors : Object.fromEntries(
    Object.entries(errors).filter(([path]) => form.touched?.[path as NoticeFieldPath]),
  );
  const saveBlockedReason = !dirty ? "还没有改动，不能保存"
    : Object.keys(fieldErrors).length ? "请先修正标出的问题，才能保存"
      : Object.keys(errors).length ? "先填齐必填内容再保存" : undefined;
  return { dirty, edited, fieldErrors, saveBlockedReason };
}

/** OperationConfirmModal 还会按当前理由政策核对可见字数。模板接口额外限制去首尾空白后的 UTF-16 长度。 */
export function noticeReasonError(reason: string) {
  const length = visibleReasonLength(reason);
  if (length < 8) return `还差 ${8 - length} 字`;
  if (reason.trim().length > 200) return "操作理由过长，去掉首尾空白后不能超过 200 个字符。";
}

function fieldPath(value: unknown): value is NoticeFieldPath {
  return typeof value === "string" && (["targetType", "imTool", "imLink", "pageRoute", "validDays"].includes(value)
    || NOTICE_LANGUAGES.some(language => NOTICE_TEXT_FIELDS.some(field => value === `content.${language}.${field}`)));
}

class NoticeValidationError extends Error {
  fields: NoticeFieldErrors;
  reasonError?: string;
  constructor(fields: NoticeFieldErrors, reasonError?: string) {
    super(Object.values(fields)[0] ?? reasonError);
    this.fields = fields;
    this.reasonError = reasonError;
  }
}

function isMismatch(code: unknown) {
  return code === MISMATCH || code === "IDEMPOTENCY_KEY_CONFLICT";
}
function isInvestigated(code: unknown) {
  return typeof code === "string" && code.startsWith("IDEMPOTENCY_INVESTIGATION_CONFIRMED_");
}

/** 只按机器码分流；未知字段留在整组，不能把接口原文、字段路径或版本号当成提示。 */
export function noticeFailure(error: unknown) {
  const info = object(error) ? error : {};
  const code = info.backendMessage;
  const message = displayAdminError(error);
  if (error instanceof NoticeValidationError) return { kind: "validation", fields: error.fields, reasonError: error.reasonError, message } as const;
  const fields: NoticeFieldErrors = {};
  const details = object(info.details) ? info.details : undefined;
  const field = details?.field;
  const invalid = info.status === 422 && (code === INVALID || code === "APP_TEXT_CHINESE_NOT_ALLOWED");
  const pageNotAllowed = invalid && details?.reason === "PAGE_NOT_ALLOWED";
  if (pageNotAllowed) fields.pageRoute = message;
  else if (invalid && fieldPath(field)) fields[field] = message;
  const reasonError = invalid && field === "reason" || typeof code === "string" && /^REASON_TOO_(SHORT_MIN|LONG_MAX)_\d+$/.test(code)
    ? message : undefined;
  const kind = error instanceof OutcomeUnknownError ? "unknown"
    : code === STALE ? "conflict"
    : isMismatch(code) ? "mismatch"
    : isInvestigated(code) ? "query"
    : info.status === 401 || info.status === 403 ? "access"
    : code === "IMPORTANT_NOTICE_TEMPLATE_NOT_FOUND" || invalid && (field === "expectedVersion" || field === "enabled") ? "refresh"
    : invalid || reasonError ? "validation" : "rejected";
  return { kind, fields, reasonError, pageNotAllowed, message: kind === "mismatch" ? displayAdminError("I9_COMMAND_MISMATCH") : message } as const;
}

export interface NoticeCommand extends PendingMutationRecord {
  commandOwnerId: number;
  base: NoticeTemplate;
  action: NoticeChange["action"];
  method: "PUT";
  path: string;
  body: string;
  queryOnly?: "mismatch" | "investigated";
}

function requestFor(base: NoticeTemplate, change: NoticeChange, reason: string): NoticeSaveRequest {
  // 这里只序列化；校验存量记录时必须原样重建旧请求，不能按今天的规则重新 trim。
  const source = change.action === "edit" ? change.draft : base;
  return {
    expectedVersion: base.version, reason: reason.trim(), enabled: change.action === "edit" ? base.enabled : change.action === "enable",
    validDays: source.validDays, content: mapContent((language, field) => source.content[language][field]), ...destination(source),
  };
}

/** 记录是跨刷新输入：只认这套模板自己的路径、整套请求和原始指纹，不能从存储转发任意请求。 */
function isNoticeCommand(record: NoticeCommand) {
  const { base, action, method, path, body, commandKey, fingerprint } = record;
  if (!isTemplate(base) || method !== "PUT" || path !== `${TEMPLATES}/${base.eventKey}` || typeof body !== "string"
    || fingerprint !== `${method}:${path}:${body}` || commandKey.length > 128 || commandKey.trim() !== commandKey
    || action !== "edit" && action !== "enable" && action !== "disable") return false;
  try {
    const data: unknown = JSON.parse(body);
    if (!object(data) || typeof data.reason !== "string" || !isDraft(data)) return false;
    const change: NoticeChange = action === "edit" ? { action, draft: data } : { action };
    return body === JSON.stringify(requestFor(base, change, data.reason));
  } catch { return false; }
}

const commands = createPendingMutationStore<NoticeCommand>({
  storageKey: "nexion-admin-i9-important-notices", retainExpiredRecords: true, isValidRecord: isNoticeCommand,
});
const recovery = createPendingRecovery(commands, {
  capability: () => "receipt",
  canReplay: record => !record.queryOnly && hasAccess(record.commandOwnerId, true),
  explicitRejectionCode,
});

export const noticeRecovery = {
  state: recovery.state, subscribe: recovery.subscribe, getRevision: recovery.getRevision,
  releaseSnapshot: recovery.releaseSnapshot, releaseRejectedReplay: recovery.releaseRejectedReplay,
};

export function pendingNoticeCommands(actorId: number) {
  return hasAccess(actorId, false) ? commands.list().filter(record => record.commandOwnerId === actorId) : [];
}

export function noticeCommandRequest(record: NoticeCommand): NoticeSaveRequest {
  return JSON.parse(record.body);
}

function matchesSave(template: NoticeTemplate, request: NoticeSaveRequest) {
  return template.version === request.expectedVersion + 1 && template.enabled === request.enabled && sameDraft(template, request);
}

async function send(record: NoticeCommand, replay: boolean) {
  const { path, method, commandKey, body, fingerprint } = record;
  try {
    const response = await guardedFetch(path, {
      method, body, headers: { "Content-Type": "application/json", "Idempotency-Key": commandKey }, signal: AbortSignal.timeout(20_000),
    }).catch(() => { throw unknownResult(); });
    const data = await responseData(response, true);
    if (!isTemplate(data) || data.eventKey !== record.base.eventKey || !matchesSave(data, noticeCommandRequest(record))) throw unknownResult();
  } catch (error) {
    const code = object(error) ? error.backendMessage : undefined;
    if (isMismatch(code) || isInvestigated(code)) {
      commands.updateMetadata(fingerprint, commandKey, { queryOnly: isMismatch(code) ? "mismatch" : "investigated" });
    } else if (!replay && !(error instanceof OutcomeUnknownError)) {
      commands.forget(fingerprint, commandKey);
    }
    throw error;
  }
  recovery.settleAcknowledged(record);
  return record;
}

/** 只传可写的最新快照，首次未读到或刷新失败时传 null。列表开关不接受编辑草稿。 */
export async function saveNoticeTemplate(actorId: number, overview: NoticeOverview | null, base: NoticeTemplate, change: NoticeChange, reason: string) {
  requireAccess(actorId, true);
  if (!overview) throw new Error("请先刷新列表，读到最新内容后再保存。");
  const current = overview.templates.find(t => t.eventKey === base.eventKey);
  if (!current || current.version !== base.version) throw apiError(409, STALE);
  if (commands.list().some(record => record.base.eventKey === base.eventKey)) throw new Error(ORIGINAL_UNKNOWN_TEXT);
  const errors = validateNoticeChange(current, change, overview);
  const reasonError = noticeReasonError(reason);
  if (Object.keys(errors).length || reasonError) throw new NoticeValidationError(errors, reasonError);
  const request = requestFor(current, change.action === "edit" ? { ...change, draft: noticeDraft(change.draft) } : change, reason);
  if (request.enabled === current.enabled && !noticeDraftChanged(current, request)) throw new Error("还没有修改内容，请修改后再保存。");
  const method = "PUT", path = `${TEMPLATES}/${current.eventKey}`, body = JSON.stringify(request);
  const fingerprint = `${method}:${path}:${body}`, commandKey = `i9-${crypto.randomUUID()}`;
  commands.remember(fingerprint, commandKey, { base: current, action: change.action, method, path, body });
  const saved = commands.list().find(record => record.commandKey === commandKey);
  if (!saved || !commands.isDurablyStored(fingerprint, commandKey)) {
    commands.forget(fingerprint, commandKey);
    throw new Error("I9_COMMAND_STORAGE_UNAVAILABLE");
  }
  return send(saved, false);
}

export async function queryNoticeCommand(original: NoticeCommand): Promise<NoticeQueryResult | undefined> {
  requireAccess(original.commandOwnerId);
  const result = await recovery.query(original, async record => {
    const receipt = await fetchDirectCommandReceiptDetails(SCOPE, record.commandKey, record.commandOwnerId);
    requireAccess(record.commandOwnerId);
    const conclusion = receipt.state === "NOT_FOUND" ? "not-found" : receipt.state === "SUCCEEDED" ? "succeeded"
      : receipt.state === "REJECTED" ? "rejected" : receipt.state === "NOT_EXECUTED" ? "not-executed" : "unknown";
    return { record, receipt, conclusion } as const;
  });
  if (!result) return;
  const { record, receipt, conclusion } = result;
  if (receipt.state === "NOT_FOUND") return { state: receipt.state, message: "暂未查到原操作，结果仍未确认。" };
  if (receipt.state === "PROCESSING") return { state: receipt.state, message: "原操作还在处理中，请稍后再查。" };
  if (receipt.state === "UNKNOWN" || receipt.state === "FAILED") {
    return { state: receipt.state, message: "原操作的结果仍未确认，请稍后再查，不要重复提交。" };
  }
  if (!recovery.settleFromQuery(record, conclusion)) return;
  if (receipt.state === "SUCCEEDED") return { state: receipt.state, record };
  if (receipt.state === "REJECTED") {
    const code = receipt.businessMessage;
    const error = apiError(receipt.businessCode ?? 422, code && /^[A-Z][A-Z0-9_]*$/.test(code) ? code : "I9_COMMAND_REJECTED");
    return { state: receipt.state, error };
  }
  return { state: "NOT_EXECUTED", error: new Error("I9_NOT_EXECUTED") };
}

export async function replayNoticeCommand(original: NoticeCommand) {
  requireAccess(original.commandOwnerId, true);
  return recovery.replay(original, record => send(record, true));
}
