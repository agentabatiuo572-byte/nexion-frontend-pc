import { adminIdentityFromOptionalParts, parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { H3_PRODUCT_DETAIL_ROUTE_PREFIX, h3QuestConfigWriteRefusal, type H3Model } from "./h3-contract";
import { SKU_SERIES_CODES } from "./device-monthly-target";
import { h5RuleWriteRefusal } from "./h5-contract";
import {
  H6_EXPORT_HEADERS, H6InvalidResponseError, h6Paths,
  parseH6Batches, parseH6BatchDetail, parseH6BatchVoid, parseH6Claims, parseH6Codes, parseH6CodeVoid,
  parseH6Created, parseH6Plaintext, parseH6Retry, parseH6TrialProducts,
  type H6BatchQuery, type H6ClaimQuery, type H6CodeQuery, type H6CreateRequest, type H6ExportFile,
  type H6ExportRequest, type H6PlaintextRequest, type H6Reason,
} from "./h6-contract";
import { assertAdminExportSession, captureAdminExportSession } from "./export-masking";
import { parseH4StatisticsJson, readH4Statistics } from "./h4-statistics";
import { h4CommandRequest } from "./h4-mutations";
import { validEventCopyReadiness, type EventCopyReadiness } from "./event-rule-form";
import { displayAdminError, formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import { isAdminAuthFailure } from "@/lib/admin/auth-session";
import { isIdempotencyOutcomeOpen, outcomeStaysUnknown } from "@/lib/admin/outcome-classification";
import { currentAdminOperator } from "@/lib/admin/current-operator";
import { createPendingMutationStore, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { validateH1DialValue } from "@/lib/admin/h1-dial-validation";
import { fetchDirectCommandReceiptDetails } from "./direct-command-receipt";
import { depositPolicyUnits } from "@/lib/admin/cregis-deposit-policy";
import { validateH7VoucherMoneyPrecision } from "./h7-voucher-money";
import { buyListProductNos, H2_BUY_LIST_PATH, isBuyListReceipt, type BuyListWrite } from "./h2-trial-purchase";
import { businessStamp, businessZone, parseBusinessTime } from "@/lib/admin/business-time";

export { visibleReasonLength as h6ReasonLength } from "./a2-client";

interface ApiResult<T> {
  code: number;
  message?: string;
  data?: T;
}

export type H1RhythmParamKey = "totalMonths" | "currentMonth" | "phaseProgressPct";

export interface H1RhythmState {
  available: boolean;
  missing: string[];
  invalid: { key: string; reason: string }[];
  zero: string[];
  totalMonths: number;
  currentMonth: number;
  phaseProgressPct: number;
}

export interface H1RhythmOverview {
  totalMonths: number | null;
  currentMonth: number | null;
  currentPhase: string;
  phaseProgressPct: number | null;
  options: number[];
  sources: string[];
  rhythmState?: H1RhythmState;
  /**
   * 服务端权威排程事实。
   *
   * 页头此前把「每月 1 日 00:00 UTC 自动推进」写死成常量,与下方「Phase 切换控制」
   * 读的 `growth.phase.control.schedule` 完全无关 —— 于是同页可以一边声称自动推进、
   * 一边显示排程未设置。现在两处都读这一个对象:未配置时不声称自动推进,已配置时
   * 展示服务端给出的原文、时区与下一次执行时刻。
   *
   * 可选:旧服务端不返回该字段,此时页面显示"排程状态不可用",而不是退回常量。
   */
  schedule?: H1Schedule | null;
}

/** 排程权威事实。`automatic` 为 false 时服务端没有真正的自动推进机制。 */
export interface H1Schedule {
  configured: boolean;
  expression: string | null;
  timezone: string | null;
  nextAdvanceAt: string | null;
  automatic: boolean;
}

let requestSeq = 0;

/** crypto.randomUUID 只在 secure context 存在;局域网 http 演示下会是 undefined。仓内统一兜底写法。 */
function randomSuffix() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
}

function nextIdempotencyKey(prefix: string) {
  requestSeq += 1;
  // 随机段:H8 命令号被持久化 24h,而 sessionStorage 是 per-tab 的 —— 两个标签页同毫秒首次提交时
  // 时间戳与各自从 0 起的序号都相同,撞号会让后端静默吞掉第二个人的操作。
  return `${prefix}-${Date.now()}-${requestSeq}-${randomSuffix()}`;
}

export function createH8CommandKey(prefix: "h8-param" | "h8-settle") {
  return nextIdempotencyKey(prefix);
}

/** H8 提交「结果未知」:命令号已随请求出手,调用方必须保留原号供原样重试,后端按号去重。 */
export class H8OutcomeUncertainError extends Error {
  constructor(message: string, readonly commandKey: string) {
    super(message);
    this.name = "H8OutcomeUncertainError";
  }
}

export function isH8OutcomeUncertainError(error: unknown): error is H8OutcomeUncertainError {
  if (error instanceof H8OutcomeUncertainError) return true;
  return error instanceof Error
    && error.name === "H8OutcomeUncertainError"
    && typeof (error as Error & { commandKey?: unknown }).commandKey === "string";
}

function numberValue(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeRhythm(raw?: Record<string, unknown> | null): H1RhythmOverview {
  if (!raw) throw new Error("H1_RESPONSE_INVALID:rhythm");
  const rawOptions = Array.isArray(raw?.options) ? raw.options : [];
  const options = rawOptions.map((item) => Number(item)).filter((item) => Number.isFinite(item));
  const readNumber = (value: unknown) => value == null || value === "" ? null : numberValue(value);
  const totalMonths = readNumber(raw.totalMonths);
  const rawCurrentMonth = readNumber(raw.currentMonth);
  const rawPhaseProgress = readNumber(raw.phaseProgressPct);
  const currentPhase = typeof raw.currentPhase === "string" && raw.currentPhase.trim()
    ? raw.currentPhase.trim()
    : "";
  let rhythmState: H1RhythmState | undefined;
  if (raw.rhythmState !== undefined) {
    const value = raw.rhythmState;
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("H1_RESPONSE_INVALID:rhythmState");
    const state = value as Record<string, unknown>;
    if (typeof state.available !== "boolean"
      || !Array.isArray(state.missing) || !state.missing.every(key => typeof key === "string" && key.trim())
      || !Array.isArray(state.zero) || !state.zero.every(key => typeof key === "string" && key.trim())
      || !Array.isArray(state.invalid) || !state.invalid.every(issue => issue && typeof issue === "object"
        && typeof issue.key === "string" && issue.key.trim() && typeof issue.reason === "string" && issue.reason.trim())
      || ![state.totalMonths, state.currentMonth, state.phaseProgressPct].every(Number.isSafeInteger)) {
      throw new Error("H1_RESPONSE_INVALID:rhythmState");
    }
    rhythmState = state as unknown as H1RhythmState;
  }
  return {
    totalMonths,
    currentMonth: rawCurrentMonth,
    currentPhase,
    phaseProgressPct: rawPhaseProgress,
    options,
    sources: Array.isArray(raw?.sources) ? raw.sources.map(String) : [],
    rhythmState,
    schedule: normalizeSchedule(raw.schedule),
  };
}

/**
 * 排程事实严格解析:形状不对就整块判为不可用(null),而不是部分采信。
 * 页头据此渲染 —— 宁可显示"不可用",也不能凭残缺字段声称自动推进。
 */
function normalizeSchedule(raw: unknown): H1Schedule | null {
  if (raw == null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.configured !== "boolean" || typeof row.automatic !== "boolean") return null;
  const asText = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
  return {
    configured: row.configured,
    automatic: row.automatic,
    expression: asText(row.expression),
    timezone: asText(row.timezone),
    nextAdvanceAt: asText(row.nextAdvanceAt),
  };
}

/**
 * 页头「实时」位的排程文案。
 *
 * 只陈述服务端给出的事实:没有排程就不说自动推进,没有自动机制就不说"自动"。
 * 「下次」按业务时区写到分钟（TX-26）并标时区,不用浏览器的日期写法。
 */
export function describeH1Schedule(schedule: H1Schedule | null | undefined): string {
  if (!schedule) return "自动切换状态未知";
  if (!schedule.configured) return "未设置自动切换";
  if (!schedule.automatic) return "未开启自动切换";
  const parts = [`自动切换 ${schedule.expression ?? "已开启"}`];
  if (schedule.timezone) parts.push(schedule.timezone);
  if (schedule.nextAdvanceAt) {
    const next = parseBusinessTime(schedule.nextAdvanceAt);
    parts.push(Number.isNaN(next) ? `下次 ${schedule.nextAdvanceAt}` : `下次 ${businessStamp(next)}（${businessZone().label}）`);
  }
  return parts.join(" · ");
}

export async function growthRequest<T>(path: string, init?: RequestInit, idempotencyPrefix?: string, strictOutcome = false): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (idempotencyPrefix && !headers.has("Idempotency-Key")) {
    headers.set("Idempotency-Key", nextIdempotencyKey(idempotencyPrefix));
  }

  const response = await guardedFetch(`/api/admin/growth${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  return readGrowthResult<T>(response, path, init, strictOutcome);
}

async function readGrowthResult<T>(response: Response, path: string, init?: RequestInit, strictOutcome = false): Promise<T> {
  // 与兄弟 client(e1/f1/a4…)同款:2xx 但响应体不是 JSON(网关 HTML 错误页)时
  // 原写法会抛英文 SyntaxError,绕过下面这条已备中文的归因分支。
  const result = (await (path === "/quest-events/tasks"
    ? response.text().then(raw => JSON.parse(raw.replace(/("(?:weeklyNex|amount)"\s*:\s*)(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*[,}])/g, '$1"$2"')))
    : (path === "/quest-events/events-overview" || path === "/quest-events/wheel-daily-usage") ? response.text().then(parseH4StatisticsJson) : response.json()).catch(() => null)) as ApiResult<T> | null;
  const unknownOutcome = strictOutcome && response.headers.get("X-Nexion-Upstream-Outcome")?.trim().toLowerCase() === "unknown";
  if (!response.ok || !result || result.code !== 0 || unknownOutcome) {
    const error = new Error(formatAdminApiError(result?.message, `GROWTH_REQUEST_FAILED_${response.status}`, init?.method && init.method !== "GET" ? "write" : "read", result?.data));
    // 带上 HTTP 状态码 + 回执是否读得出:H8 的稳定命令号靠它们区分「后端明确拒绝(4xx)」与
    // 「结果未知(5xx / 回执读不出)」。growth proxy 后端不可达时返回的是**带 JSON body 的 503**,
    // 只认解析异常会把它误判成确定性失败。网络层异常已由 guardedFetch 接管(抛出的 Error 没有 status)。
    Object.assign(error, { status: response.status, reasonCode: result?.message, apiCode: result?.code, apiMessage: result?.message, details: result?.data, bodyUnreadable: result === null, unknownOutcome });
    throw error;
  }
  return result.data as T;
}

function commandBody(
  key: string,
  value: string | number | boolean,
  reason: string,
  operator = currentAdminOperator(),
  expectedValue?: string | number | boolean,
) {
  return JSON.stringify({
    key,
    value: String(value),
    reason,
    operator: operator || currentAdminOperator(),
    ...(expectedValue === undefined ? {} : { expectedValue: String(expectedValue) }),
  });
}

export async function fetchH1Rhythm(): Promise<H1RhythmOverview> {
  return normalizeRhythm(await growthRequest<Record<string, unknown>>("/rhythm"));
}

export interface H1Phases {
  rhythm: H1RhythmOverview;
  monthlyDials: { month: number; phase: string; current?: boolean; dials: Record<string, string | number | null> }[];
  controls: { key: string; label: string; description?: string; value: string }[];
  overrides: { id: string; cohort: string; description?: string; disabled: boolean }[];
  attribution: { phase: string; name: string; driver: string; paramKey: string; value: string; owner: string }[];
  coverage: { coverageRatio: number | string | null; redlinePct: number | string | null; reliable: boolean; redlineBreached: boolean };
}

function normalizeH1Phases(data: Record<string, unknown>): H1Phases {
  const record = (value: unknown, name: string): Record<string, unknown> => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`H1_RESPONSE_INVALID:${name}`);
    return value as Record<string, unknown>;
  };
  const rows = (name: string) => {
    if (!Array.isArray(data[name])) throw new Error(`H1_RESPONSE_INVALID:${name}`);
    return data[name].map((row: unknown) => record(row, name));
  };
  const text = (value: unknown) => value == null ? "" : String(value);
  const decimal = (value: unknown): string | number | null => {
    if (value == null || value === "") return null;
    if (typeof value !== "string" && typeof value !== "number") throw new Error("H1_RESPONSE_INVALID:dial");
    return value;
  };
  const coverage = record(data.coverage, "coverage");
  return {
    rhythm: normalizeRhythm(record(data.rhythm, "rhythm")),
    monthlyDials: rows("monthlyDials").map((row) => ({ month: Number(row.month), phase: text(row.phase), current: row.current === true,
      dials: Object.fromEntries(Object.entries(record(row.dials, "dials")).map(([key, value]) => [key, decimal(value)])) })),
    controls: rows("controls").map((row) => ({ key: text(row.key), label: text(row.label), description: text(row.description), value: text(row.value) })),
    overrides: rows("overrides").map((row) => ({ id: text(row.id), cohort: text(row.cohort), description: text(row.description), disabled: row.disabled === true })),
    attribution: rows("attribution").map((row) => ({ phase: text(row.phase), name: text(row.name), driver: text(row.driver), paramKey: text(row.paramKey), value: text(row.value), owner: text(row.owner) })),
    coverage: { coverageRatio: decimal(coverage.coverageRatio), redlinePct: decimal(coverage.redlinePct), reliable: coverage.reliable === true, redlineBreached: coverage.redlineBreached !== false },
  };
}

export async function fetchH1Phases(): Promise<H1Phases> {
  return normalizeH1Phases(await growthRequest<Record<string, unknown>>("/phases"));
}

/** Replays the persisted body and key; never reads the current operator when recovering. */
export async function sendH1StoredPatch(path: string, body: string, commandKey: string): Promise<Partial<H1Phases> & { rhythm: H1RhythmOverview }> {
  const data = await growthRequest<Record<string, unknown>>(path, { method: "PATCH", body, headers: { "Idempotency-Key": commandKey } });
  if (path.startsWith("/rhythm/")) {
    // Read projections may be unavailable; a write needs a complete, parseable receipt.
    if (!data || ![data.totalMonths, data.currentMonth, data.phaseProgressPct].every((value) => value !== null && value !== "" && Number.isInteger(Number(value)))
      || typeof data.currentPhase !== "string" || !Array.isArray(data.options)) throw new Error("H1_RESPONSE_INVALID:rhythmReceipt");
    return { rhythm: normalizeRhythm(data) };
  }
  const next = normalizeH1Phases(data);
  const month = Number(path.match(/\/months\/(\d+)\//)?.[1]);
  const key = decodeURIComponent(path.split("/").at(-1)!);
  if (!next.monthlyDials.some((row) => row.month === month && row.dials[key] != null)) throw new Error("H1_RESPONSE_INVALID:monthDialReceipt");
  return next;
}

export async function updateH1RhythmParam(
  key: H1RhythmParamKey,
  value: string | number,
  reason: string,
  operator = currentAdminOperator(),
  commandKey?: string,
): Promise<H1RhythmOverview> {
  return normalizeRhythm(
    await growthRequest<Record<string, unknown>>(
      `/rhythm/${key}`,
      { method: "PATCH", body: commandBody(key, value, reason, operator), ...(commandKey ? { headers: { "Idempotency-Key": commandKey } } : {}) },
      "h1-rhythm",
    ),
  );
}

export async function updateH1MonthDial(month: number, key: string, value: string | number, reason: string, commandKey?: string, operator = currentAdminOperator()) {
  if (commandKey) return sendH1StoredPatch(`/phases/months/${month}/dials/${encodeURIComponent(key)}`, commandBody(key, value, reason, operator), commandKey);
  validateH1DialValue(key, value);
  return fetchH1PhaseMutation(`/phases/months/${month}/dials/${encodeURIComponent(key)}`, key, value, reason, "h1-month-dial");
}

export async function updateH1Control(key: string, value: string, reason: string) {
  return fetchH1PhaseMutation(`/phases/controls/${encodeURIComponent(key)}`, key, value, reason, "h1-control");
}

export async function updateH1Override(id: string, disabled: boolean, reason: string) {
  return fetchH1PhaseMutation(`/phases/overrides/${encodeURIComponent(id)}`, "disabled", disabled, reason, "h1-override");
}

async function fetchH1PhaseMutation(path: string, key: string, value: string | number | boolean, reason: string, idempotency: string) {
  const data = await growthRequest<Record<string, any>>(
    path,
    { method: "PATCH", body: commandBody(key, value, reason) },
    idempotency,
  );
  return { ...data, rhythm: normalizeRhythm(data.rhythm) };
}

export type H2PendingApproval = {
  action?: string | null; submittedBy?: string | null; submittedByIdentity?: AdminIdentity | null; submittedAt?: string | null;
};

export async function fetchH2Trials(pageNum = 1, pageSize = 20): Promise<Record<string, any>> {
  const data = await growthRequest<Record<string, any>>(`/trials?pageNum=${pageNum}&pageSize=${pageSize}`);
  if (Array.isArray(data.sessions)) {
    for (const session of data.sessions) {
      const approval = session.pendingApproval;
      if (approval != null) approval.submittedByIdentity = parseAdminIdentity(approval.submittedByIdentity);
    }
  }
  return data;
}

export function createH2CommandKey(prefix: "h2-param" | "h2-buy-list") {
  return nextIdempotencyKey(prefix);
}

/** 试用参数的结果未知：断网、回执读不出、5xx，或幂等处理中。4xx 是后端明确拒绝。口径同 H8。 */
export function isH2OutcomeUnknown(error: unknown) {
  const { status, apiCode, apiMessage, bodyUnreadable } = error as Error & { status?: number; apiCode?: number; apiMessage?: string; bodyUnreadable?: boolean };
  return typeof status !== "number" || !!bodyUnreadable || isIdempotencyOutcomeOpen(apiMessage) || outcomeStaysUnknown(status, apiCode);
}

export async function updateH2TrialParam(key: string, value: string, reason: string, commandKey: string, expectedValue?: string) {
  return growthRequest<Record<string, any>>(
    `/trials/params/${encodeURIComponent(key)}`,
    { method: "PATCH", body: commandBody(key, value, reason, undefined, expectedValue), headers: { "Idempotency-Key": commandKey } },
  );
}

export function fetchH2TrialParamReceipt(key: string, commandKey: string, actorId: number) {
  return fetchDirectCommandReceiptDetails(`GROWTH:H2:TRIAL_PARAM_UPDATE:${key.toUpperCase()}`, commandKey, actorId);
}

export async function updateH2TrialBuyList(input: BuyListWrite) {
  try {
    const receipt = await growthRequest<unknown>(H2_BUY_LIST_PATH, {
      method: "PUT", body: JSON.stringify(input),
    }, undefined, true);
    if (!isBuyListReceipt(receipt, input)) return { kind: "unknown" } as const;
    return { kind: "saved" } as const;
  } catch (cause) {
    const error = cause as Error & { status?: number; apiCode?: number; apiMessage?: string; details?: { productNo?: unknown; reason?: unknown }; unknownOutcome?: boolean };
    if (error.unknownOutcome || !Number.isInteger(error.apiCode)
      || [408, 425, 429].some((status) => status === error.status || status === error.apiCode)
      || error.apiMessage?.startsWith("IDEMPOTENCY_") || isH2OutcomeUnknown(error)) return { kind: "unknown" } as const;
    if (isAdminAuthFailure(error.status ?? 0, error.apiMessage) || error.apiCode === 401) return { kind: "unauthenticated" } as const;
    if (error.apiMessage === "TRIAL_OPTIONS_ACTOR_MISMATCH") {
      return { kind: "accountMismatch", message: displayAdminError(error) } as const;
    }
    if (error.status === 403 || error.apiCode === 403) return { kind: "forbidden" } as const;
    if (error.apiMessage === "TRIAL_OPTIONS_VERSION_CONFLICT") return { kind: "conflict" } as const;
    // The same number with other content: an operation is recorded under it, so this answer settles nothing here.
    if (error.apiMessage === "TRIAL_OPTIONS_REQUEST_CHANGED") return { kind: "unknown" } as const;
    if (error.apiMessage === "TRIAL_OPTIONS_PRODUCT_UNAVAILABLE") {
      const { productNo, reason } = error.details ?? {};
      const refused = typeof productNo === "string" && buyListProductNos(input).includes(productNo) ? productNo : undefined;
      return { kind: "rejected", message: displayAdminError(error), productNo: refused, reason } as const;
    }
    return { kind: "rejected", message: displayAdminError(error), productNo: undefined, reason: undefined } as const;
  }
}

export async function cancelH2TrialSession(sessionId: string, reason: string) {
  return growthRequest<Record<string, any>>(
    `/trials/sessions/${encodeURIComponent(sessionId)}/cancel`,
    { method: "POST", body: commandBody("cancel", "cancelled", reason) },
    "h2-cancel",
  );
}

export async function chargeH2TrialSession(sessionId: string, reason: string) {
  return growthRequest<Record<string, any>>(
    `/trials/sessions/${encodeURIComponent(sessionId)}/charge`,
    { method: "POST", body: commandBody("charge", "redeemed", reason) },
    "h2-charge",
  );
}

export type H4AppRewardPresentation = {
  appUsesAuthoredRewardName?: boolean;
  appRewardNames?: Record<"en" | "zh" | "vi", string>;
};

export function validH4AppRewardPresentation({ appUsesAuthoredRewardName, appRewardNames }: H4AppRewardPresentation) {
  return (appUsesAuthoredRewardName === undefined || typeof appUsesAuthoredRewardName === "boolean")
    && (appRewardNames === undefined || !!appRewardNames
      && typeof appRewardNames.en === "string" && typeof appRewardNames.zh === "string" && typeof appRewardNames.vi === "string");
}

export type H4EventCapabilities = H4AppRewardPresentation & {
  supported?: boolean | null;
  rewardCopyOnly?: boolean | null;
  hasRule?: boolean;
  copyReadiness?: EventCopyReadiness;
};

export function validateH4OverviewEvents(events: unknown) {
  if (!Array.isArray(events)) throw new Error("活动规则读取失败，请刷新后重试。");
    for (const event of events) {
      if (!event || typeof event !== "object" || Array.isArray(event)
        || [event.supported, event.rewardCopyOnly].some(value => value !== undefined && value !== null && typeof value !== "boolean")
        || event.hasRule !== undefined && typeof event.hasRule !== "boolean"
        || event.copyReadiness !== undefined && !validEventCopyReadiness(event.copyReadiness)
        || !validH4AppRewardPresentation(event)) throw new Error("活动规则读取失败，请刷新后重试。");
    }
}

function readH3ProductActionTargets(value: unknown): Pick<H3Model, "productActionTargets" | "productActionTargetsComplete"> {
  if (!Array.isArray(value)) throw new Error("H3_RESPONSE_INVALID");
  const targets = value.flatMap((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const { productNo, name, actionRoute, openable, seriesCode, roiEligible } = item as Record<string, unknown>;
    if (typeof productNo !== "string" || !/^[A-Za-z0-9._~-]{1,96}$/.test(productNo)
      || typeof name !== "string" || !name.trim()
      || actionRoute !== H3_PRODUCT_DETAIL_ROUTE_PREFIX + productNo
      || typeof openable !== "boolean" || typeof roiEligible !== "boolean"
      || (seriesCode !== null && (typeof seriesCode !== "string" || !SKU_SERIES_CODES.some(code => code === seriesCode)))) return [];
    return [{ productNo, name, actionRoute, openable, seriesCode, roiEligible }];
  });
  const complete = targets.length === value.length;
  return {
    productActionTargets: !complete && targets.length === 0 ? null : targets,
    productActionTargetsComplete: complete,
  };
}

export async function fetchH3QuestEvents(section: "tasks" | "events" = "tasks"): Promise<Record<string, any>> {
  if (section === "tasks") {
    const result = await growthRequest<Record<string, any>>("/quest-events/tasks");
    if (result?.productActionTargets === undefined) return result;
    return { ...result, ...readH3ProductActionTargets(result.productActionTargets) };
  }
  const result = await growthRequest<Record<string, any>>("/quest-events/events-overview");
  validateH4OverviewEvents(result.events);
  Object.assign(result, readH4Statistics(result));
  return result;
}

export type H3WeeklyRegionMapping = { callingCode: string; zoneId: string };
export type H3WeeklyRegionActivation = { effectiveFrom: string; lastLegacyInstanceKey: string };
export type H3WeeklyAllocationState = "ACTIVE" | "UNASSIGNED" | "HEADER_MISSING" | "HEADER_INVALID" | "FUTURE_ASSIGNMENT" | "EXPIRED_ASSIGNMENT";
export type H3AssignedWeeklyWindow = {
  callingCode: string | null;
  callingCodeKnown: boolean;
  mappingVersion: number | null;
  instanceKey: string | null;
  assignedWeekStart: string | null;
  calendarVersion: string | null;
  timeZone: string | null;
  frozenWeekStart: string | null;
  assignedFrom: string | null;
  assignedUntil: string | null;
  state: H3WeeklyAllocationState;
  users: number;
  boundaryShape: "UNDETERMINED" | "LEGACY_FROZEN" | "STANDARD_WEEK_BOUNDARIES" | "NONSTANDARD_WEEK_BOUNDARIES";
};
export type H3ActualWeeklyAssignments = {
  readAvailable: true;
  asOf: string;
  source: "LATEST_ACCOUNT_ASSIGNMENT_JOIN_FROZEN_WEEKLY_DEFINITION";
  scope: "ACTIVE_NON_SANDBOX_ACCOUNTS";
  callingCodeSource: "ASSIGNMENT_SNAPSHOT";
  storageTimeZone: "Asia/Shanghai";
  scopeUsers: number;
  knownCurrentAssignedUsers: number;
  allocationStateCounts: Partial<Record<H3WeeklyAllocationState, number>>;
  unknownCallingCodeUsers: number;
  currentWindowsSourceComplete: boolean;
  currentWindowCoverageComplete: boolean;
  currentWindows: H3AssignedWeeklyWindow[];
  otherAllocationStates: H3AssignedWeeklyWindow[];
  transitionCauseAvailable: false;
  transitionCauseReason: "EXPLICIT_TRANSITION_CAUSE_NOT_STORED";
};
export type H3WeeklyRegionPolicy = {
  revision: number;
  defaultZoneId: "Asia/Ho_Chi_Minh";
  mappings: H3WeeklyRegionMapping[];
  effectiveFrom: string | null;
  lastLegacyInstanceKey: string | null;
  activation: "NEXT_ACCOUNT_WEEK";
  source: "DEFAULT" | "PUBLISHED";
  nextActivation: H3WeeklyRegionActivation | null;
  actualAssignments?: H3ActualWeeklyAssignments;
};

export function validateH3WeeklyRegionMappings(mappings: H3WeeklyRegionMapping[]): string | null {
  if (mappings.length > 999) return "区号映射不能超过 999 条。";
  const seen = new Set<string>();
  for (const row of mappings) {
    if (!/^\+[1-9][0-9]{0,2}$/.test(row.callingCode)) return "请输入带 + 的国家或地区电话区号，例如 +84。";
    if (seen.has(row.callingCode)) return `区号 ${row.callingCode} 重复，请合并后再提交。`;
    seen.add(row.callingCode);
    if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)+$/.test(row.zoneId)) return "请输入地区时区名称，例如 Asia/Shanghai；不能填写 UTC 或固定偏移。";
  }
  return null;
}

export function parseH3WeeklyRegionPolicy(value: unknown): H3WeeklyRegionPolicy {
  const row = value as H3WeeklyRegionPolicy | null;
  const absolute = (value: unknown) => typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(value) && Number.isFinite(Date.parse(value));
  const activationValid = (value: H3WeeklyRegionActivation) => absolute(value.effectiveFrom)
    && typeof value.lastLegacyInstanceKey === "string" && value.lastLegacyInstanceKey.trim().length > 0;
  if (!row || !Number.isSafeInteger(row.revision) || row.revision < 0
      || row.defaultZoneId !== "Asia/Ho_Chi_Minh" || row.activation !== "NEXT_ACCOUNT_WEEK"
      || !Array.isArray(row.mappings) || row.mappings.some(item => !item || typeof item.callingCode !== "string" || typeof item.zoneId !== "string")
      || validateH3WeeklyRegionMappings(row.mappings)
      || !["DEFAULT", "PUBLISHED"].includes(row.source)
      || (row.revision === 0 ? row.source !== "DEFAULT" || row.effectiveFrom !== null || row.lastLegacyInstanceKey !== null
        : row.source !== "PUBLISHED" || !activationValid(row as H3WeeklyRegionActivation))
      || (row.nextActivation !== null && (!row.nextActivation || !activationValid(row.nextActivation)))
      || (row.revision > 0 && row.nextActivation !== null)) {
    throw new Error("每周任务地区规则暂不可用，请刷新后重试。");
  }
  if (row.actualAssignments !== undefined) {
    const invalid = () => { throw new Error(formatAdminApiError("H3_ACTUAL_ASSIGNMENTS_RESPONSE_INVALID", "H3_ACTUAL_ASSIGNMENTS_RESPONSE_INVALID")); };
    const object = (value: unknown): Record<string, unknown> => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
      return value as Record<string, unknown>;
    };
    const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
    const states = ["ACTIVE", "UNASSIGNED", "HEADER_MISSING", "HEADER_INVALID", "FUTURE_ASSIGNMENT", "EXPIRED_ASSIGNMENT"];
    const actual = object(row.actualAssignments);
    if (actual.readAvailable !== true || !absolute(actual.asOf)
      || actual.source !== "LATEST_ACCOUNT_ASSIGNMENT_JOIN_FROZEN_WEEKLY_DEFINITION"
      || actual.scope !== "ACTIVE_NON_SANDBOX_ACCOUNTS" || actual.callingCodeSource !== "ASSIGNMENT_SNAPSHOT"
      || actual.storageTimeZone !== "Asia/Shanghai"
      || ![actual.scopeUsers, actual.knownCurrentAssignedUsers, actual.unknownCallingCodeUsers].every(count)
      || typeof actual.currentWindowsSourceComplete !== "boolean" || typeof actual.currentWindowCoverageComplete !== "boolean"
      || actual.transitionCauseAvailable !== false || actual.transitionCauseReason !== "EXPLICIT_TRANSITION_CAUSE_NOT_STORED"
      || Object.entries(object(actual.allocationStateCounts)).some(([state, users]) => !states.includes(state) || !count(users))) invalid();
    for (const key of ["currentWindows", "otherAllocationStates"]) {
      const windows = actual[key];
      if (!Array.isArray(windows)) return invalid();
      for (const value of windows) {
        const window = object(value);
        if ([window.callingCode, window.instanceKey, window.calendarVersion, window.timeZone].some(cell => cell !== null && typeof cell !== "string")
          || typeof window.callingCodeKnown !== "boolean" || window.mappingVersion !== null && !count(window.mappingVersion)
          || [window.assignedWeekStart, window.frozenWeekStart].some(cell => cell !== null && !(typeof cell === "string" && /^\d{4}-\d{2}-\d{2}$/.test(cell)))
          || [window.assignedFrom, window.assignedUntil].some(cell => cell !== null && !absolute(cell))
          || !states.includes(window.state as string) || !count(window.users)
          || (key === "currentWindows") !== (window.state === "ACTIVE")
          || !["UNDETERMINED", "LEGACY_FROZEN", "STANDARD_WEEK_BOUNDARIES", "NONSTANDARD_WEEK_BOUNDARIES"].includes(window.boundaryShape as string)) invalid();
      }
    }
  }
  return row;
}

export async function fetchH3WeeklyRegionPolicy(): Promise<H3WeeklyRegionPolicy> {
  return parseH3WeeklyRegionPolicy(await growthRequest<unknown>("/quest-events/weekly-region-policy"));
}

export function h3WeeklyRegionPolicyParams(policy: H3WeeklyRegionPolicy, mappings: H3WeeklyRegionMapping[]) {
  const error = validateH3WeeklyRegionMappings(mappings);
  if (error) throw new Error(error);
  if (policy.revision === 0 && !policy.nextActivation) throw new Error("首次生效时间尚未确定，请刷新后重试。");
  return {
    expectedRevision: policy.revision,
    mappings: mappings.map(row => ({ ...row })),
    ...(policy.revision === 0 ? { ...policy.nextActivation! } : {}),
  };
}

const h3WeeklyRegionProposals = createPendingMutationStore({ storageKey: "nexion-admin-h3-weekly-region-proposals-v1", retainExpiredRecords: true });
export async function withH3WeeklyRegionProposalKey(
  params: ReturnType<typeof h3WeeklyRegionPolicyParams>, reason: string, submit: (commandKey: string) => Promise<unknown>,
) {
  const fingerprint = JSON.stringify([currentAdminOperator(), params, reason]);
  const commandKey = h3WeeklyRegionProposals.get(fingerprint) ?? nextIdempotencyKey("h3-weekly-region");
  h3WeeklyRegionProposals.remember(fingerprint, commandKey);
  await submit(commandKey);
  h3WeeklyRegionProposals.forget(fingerprint, commandKey);
}

export async function updateH3QuestConfig(key: string, value: string, reason: string, expectedValue: string) {
  const refusal = h3QuestConfigWriteRefusal(key);
  if (refusal) throw new Error(refusal);
  return growthRequest<Record<string, any>>(
    `/quest-events/config/${encodeURIComponent(key)}`,
    { method: "PATCH", body: commandBody(key, value, reason, currentAdminOperator(), expectedValue) },
    "h3-config",
  );
}

export type H4EventRewardAmount = { asset: "USDT" | "UVT"; amount: string };
export function isH4EventRewardAmount(value: unknown): value is H4EventRewardAmount {
  if (!value || typeof value !== "object") return false;
  const { asset, amount } = value as Partial<H4EventRewardAmount>;
  return (asset === "USDT" || asset === "UVT") && typeof amount === "string" && /^\d+(?:\.\d+)?$/.test(amount);
}

/** Backend owns rule presence, asset comparison, status and the reward window. This endpoint does not mutate. */
export async function previewH4EventReward(eventId: string, value: string, expectedValue: string, reason: string, signal?: AbortSignal) {
  const result = await growthRequest<{
    approvalRequired: boolean; current: string; proposed: string;
    currentReward?: H4EventRewardAmount | null; proposedReward?: H4EventRewardAmount;
  }>(
    `/quest-events/events/${encodeURIComponent(eventId)}/reward/preview`,
    { method: "POST", body: commandBody("reward", value, reason, currentAdminOperator(), expectedValue), signal },
  );
  if (!result || typeof result.approvalRequired !== "boolean" || typeof result.current !== "string" || typeof result.proposed !== "string"
    || (result.currentReward != null && !isH4EventRewardAmount(result.currentReward))
    || (result.proposedReward !== undefined && !isH4EventRewardAmount(result.proposedReward)))
    throw new Error("活动奖励预览不完整，本次未提交；请刷新活动后核对。");
  return result;
}

export async function updateH4EventReward(eventId: string, value: string, expectedValue: string, reason: string) {
  return h4EventMutation(eventId, "reward", value, expectedValue, reason);
}

export async function previewH4EventStatus(eventId: string, value: string, expectedValue: string, reason: string) {
  const preview = await growthRequest<{ approvalRequired: boolean }>(`/quest-events/events/${encodeURIComponent(eventId)}/status/preview`, {
    method: "POST", body: commandBody("status", value, reason, currentAdminOperator(), expectedValue),
  });
  if (!preview || typeof preview.approvalRequired !== "boolean") throw new Error("H4_RESPONSE_INVALID");
  return preview.approvalRequired;
}

export async function updateH4EventStatus(eventId: string, value: string, expectedValue: string, reason: string, approvalRequired: boolean) {
  return h4EventMutation(eventId, "status", value, expectedValue, reason, approvalRequired);
}

export async function updateH4EventFeatured(eventId: string, value: boolean, expectedValue: boolean, reason: string) {
  return h4EventMutation(eventId, "featured", value, expectedValue, reason);
}

async function h4EventMutation(
  eventId: string,
  field: string,
  value: string | boolean,
  expectedValue: string | boolean,
  reason: string,
  approval = false,
) {
  return h4CommandRequest(
    `/quest-events/events/${encodeURIComponent(eventId)}/${field}`,
    { method: "PATCH", body: commandBody(field, value, reason, currentAdminOperator(), expectedValue) },
    `活动${field === "reward" ? "奖励" : field === "status" ? "状态" : "主推"} · ${eventId}`,
    approval,
  );
}

export async function fetchH5CheckIn(): Promise<Record<string, any>> {
  return growthRequest<Record<string, any>>("/check-in");
}

export async function updateH5CheckInRule(key: string, value: string, expectedValue: string, reason: string) {
  const refusal = h5RuleWriteRefusal(key);
  if (refusal) throw new Error(refusal);
  return growthRequest<Record<string, any>>(
    `/check-in/rules/${encodeURIComponent(key)}`,
    { method: "PATCH", body: commandBody(key, value, reason, currentAdminOperator(), expectedValue) },
    "h5-rule",
  );
}

export async function updateH5StreakMilestone(id: number, value: string, expectedValue: string, reason: string) {
  return growthRequest<Record<string, any>>(
    `/check-in/streak-milestones/${id}`,
    { method: "PATCH", body: commandBody("reward", value, reason, currentAdminOperator(), expectedValue) },
    "h5-streak",
  );
}

export async function updateH5PowerUp(
  id: number,
  day: string | number,
  note: string,
  expectedDay: string | number,
  expectedNote: string,
  reason: string,
) {
  return growthRequest<Record<string, any>>(
    `/check-in/power-ups/${id}/config`,
    {
      method: "PATCH",
      body: JSON.stringify({
        day: Number(day),
        note,
        expectedDay: Number(expectedDay),
        expectedNote,
        reason,
        operator: currentAdminOperator(),
      }),
    },
    "h5-power",
  );
}

export async function updateH5EarnMilestone(key: string, thresholdUsd: string | number, rewardNex: string | number, reason: string) {
  return growthRequest<Record<string, any>>(
    `/earn-milestones/${encodeURIComponent(key)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ thresholdUsd: Number(thresholdUsd), rewardNex: Number(rewardNex), reason, operator: currentAdminOperator() }),
    },
    "h5-earn",
  );
}

export async function updateH5EarnTickInterval(value: string | number, reason: string) {
  return growthRequest<Record<string, any>>(
    "/earn-milestones/tick-interval",
    { method: "PATCH", body: commandBody("tick", value, reason) },
    "h5-earn-tick",
  );
}

// H6：建批未知只查 A2，重试生成和作废可带原键原参重发。明文、导出再次申请要新理由和新键。
function h6Post(body: H6Reason, key: string): RequestInit {
  if (!key?.trim()) throw new Error("IDEMPOTENCY_KEY_REQUIRED");
  if (key.length > 128) throw new Error("REQUEST_PARAMETER_INVALID");
  return {
    method: "POST", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
  };
}

export async function fetchH6Batches(filters: H6BatchQuery = {}) {
  return parseH6Batches(await growthRequest(h6Paths.batches(filters)));
}

export async function createH6Batch(body: H6CreateRequest, key: string) {
  return parseH6Created(await growthRequest(h6Paths.create, h6Post(body, key), undefined, true));
}

export async function fetchH6BatchDetail(batchId: string) {
  return parseH6BatchDetail(await growthRequest(h6Paths.detail(batchId)), batchId);
}

export async function fetchH6Codes(batchId: string, query: H6CodeQuery) {
  return parseH6Codes(await growthRequest(h6Paths.codes(batchId, query)));
}

export async function requestH6Plaintext(batchId: string, serial: number, body: H6PlaintextRequest, key: string) {
  const isCurrent = captureAdminExportSession();
  const path = h6Paths.plaintext(batchId, serial);
  const result = await growthRequest(path, h6Post(body, key), undefined, true);
  assertAdminExportSession(isCurrent);
  return parseH6Plaintext(result, serial);
}

export async function exportH6Codes(batchId: string, body: H6ExportRequest, key: string): Promise<H6ExportFile> {
  const isCurrent = captureAdminExportSession();
  const path = h6Paths.export(batchId);
  const init = h6Post(body, key);
  const response = await guardedFetch(`/api/admin/growth${path}`, { ...init, cache: "no-store" });
  const { headers } = response;
  if (!response.ok || headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "text/csv") {
    // 和其他 H 域请求一样抛出带 status、apiCode、apiMessage、details 的 ApiResult 错误。
    await readGrowthResult(response, path, init, true);
    throw new H6InvalidResponseError();
  }
  const bytes = await response.arrayBuffer();
  assertAdminExportSession(isCurrent);
  if (!bytes.byteLength) throw new H6InvalidResponseError();
  return {
    bytes,
    mode: headers.get(H6_EXPORT_HEADERS.mode),
    range: headers.get(H6_EXPORT_HEADERS.range),
    recordedAt: headers.get(H6_EXPORT_HEADERS.recordedAt),
  };
}

export async function retryH6Batch(batchId: string, body: H6Reason, key: string) {
  return parseH6Retry(await growthRequest(h6Paths.retry(batchId), h6Post(body, key), undefined, true));
}

export async function voidH6Batch(batchId: string, body: H6Reason, key: string) {
  return parseH6BatchVoid(await growthRequest(h6Paths.voidBatch(batchId), h6Post(body, key), undefined, true));
}

export async function voidH6Code(batchId: string, serial: number, body: H6Reason, key: string) {
  const path = h6Paths.voidCode(batchId, serial);
  return parseH6CodeVoid(await growthRequest(path, h6Post(body, key), undefined, true), serial);
}

export async function fetchH6Claims(filters: H6ClaimQuery = {}) {
  return parseH6Claims(await growthRequest(h6Paths.claims(filters)));
}

export async function fetchH6TrialProducts() {
  return parseH6TrialProducts(await growthRequest(h6Paths.trialProducts));
}

export type H7PendingApproval = {
  action: string | null; ticketId: string | null; submittedBy: string | null; submittedByIdentity?: AdminIdentity | null; submittedAt: string | null;
};

export type H7Voucher = {
  id: string; name: string; type: "fixed" | "percent";
  amountUSD?: number; percent?: number; minPurchaseUSD?: number; maxDiscountUSD?: number;
  applicableSkus: string[]; audience: "new" | "all"; startAt: number; endAt: number; claimSurfaces: string[];
  wheelOnly?: boolean;
  popupEnabled: boolean; popupDelayMs: number; popupCooldownHours: number; popupMaxPerSession: number;
  popupCadenceEnabled: boolean; stackWithTrial: boolean; stackWithOthers: boolean; splittable: boolean;
  splittableConfigurable?: boolean; splittableRetired?: boolean; splittableWriteBlockedReason?: string;
  issuanceLimit: number; version: number; issuedCount: number; availableCount: number;
  redeemedCount: number; revokedCount: number; batchCount: number; status: "active" | "paused";
  /** GET is authoritative. Write receipts deliberately do not project locks. */
  pendingApproval?: H7PendingApproval | null;
};
export type H7Overview = {
  vouchers: H7Voucher[];
  skus: { id: string; name: string; status: "on" | "off" }[];
  stats: { total: number; active: number; paused: number; popup: number };
};

/** Decode the GET boundary once; null is never a numeric zero or an unlocked object. */
export function parseH7Voucher(raw: unknown): H7Voucher {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("H7_VOUCHER_RESPONSE_INVALID");
  const row = raw as Record<string, unknown>;
  const number = (key: string, integer = true, min = 0, max = Number.MAX_SAFE_INTEGER) => {
    const value = row[key];
    if (typeof value !== "number" || !Number.isFinite(value) || integer && !Number.isSafeInteger(value)
      || value < min || value > max) throw new Error(`H7_VOUCHER_RESPONSE_INVALID:${key}`);
    return value;
  };
  const boolean = (key: string) => {
    if (typeof row[key] !== "boolean") throw new Error(`H7_VOUCHER_RESPONSE_INVALID:${key}`);
    return row[key];
  };
  const strings = (key: string) => {
    const value = row[key];
    if (!Array.isArray(value) || value.some(v => typeof v !== "string")) throw new Error(`H7_VOUCHER_RESPONSE_INVALID:${key}`);
    return value as string[];
  };
  if (typeof row.id !== "string" || !row.id.trim() || typeof row.name !== "string" || !row.name.trim()
    || row.type !== "fixed" && row.type !== "percent" || row.audience !== "new" && row.audience !== "all"
    || row.status !== "active" && row.status !== "paused") throw new Error("H7_VOUCHER_RESPONSE_INVALID");
  let pendingApproval: H7PendingApproval | null | undefined;
  if (row.pendingApproval === null) pendingApproval = null;
  else if (row.pendingApproval !== undefined) {
    if (!row.pendingApproval || typeof row.pendingApproval !== "object" || Array.isArray(row.pendingApproval)) throw new Error("H7_VOUCHER_RESPONSE_INVALID:pendingApproval");
    const pending = row.pendingApproval as Record<string, unknown>;
    for (const key of ["action", "ticketId", "submittedBy", "submittedAt"]) {
      if (pending[key] !== null && typeof pending[key] !== "string") throw new Error("H7_VOUCHER_RESPONSE_INVALID:pendingApproval");
    }
    pendingApproval = { ...pending as H7PendingApproval, submittedByIdentity: parseAdminIdentity(pending.submittedByIdentity) };
  }
  if (row.splittableWriteBlockedReason !== undefined && typeof row.splittableWriteBlockedReason !== "string") {
    throw new Error("H7_VOUCHER_RESPONSE_INVALID:splittableWriteBlockedReason");
  }
  return {
    id: row.id, name: row.name, type: row.type, audience: row.audience, status: row.status,
    amountUSD: number("amountUSD", false), percent: number("percent", false),
    minPurchaseUSD: number("minPurchaseUSD", false), maxDiscountUSD: number("maxDiscountUSD", false),
    applicableSkus: strings("applicableSkus"), claimSurfaces: strings("claimSurfaces"),
    wheelOnly: row.wheelOnly === undefined ? false : boolean("wheelOnly"),
    startAt: number("startAt"), endAt: number("endAt"), issuanceLimit: number("issuanceLimit"), version: number("version", true, 1),
    issuedCount: number("issuedCount"), availableCount: number("availableCount"), redeemedCount: number("redeemedCount"),
    revokedCount: number("revokedCount"), batchCount: number("batchCount"),
    popupEnabled: boolean("popupEnabled"), popupCadenceEnabled: boolean("popupCadenceEnabled"),
    popupDelayMs: number("popupDelayMs", true, 0, 60000), popupCooldownHours: number("popupCooldownHours", true, 0, 720),
    popupMaxPerSession: number("popupMaxPerSession", true, 1, 10),
    stackWithTrial: boolean("stackWithTrial"), stackWithOthers: boolean("stackWithOthers"), splittable: boolean("splittable"),
    splittableConfigurable: row.splittableConfigurable === undefined ? undefined : boolean("splittableConfigurable"),
    splittableRetired: row.splittableRetired === undefined ? undefined : boolean("splittableRetired"),
    splittableWriteBlockedReason: row.splittableWriteBlockedReason,
    pendingApproval,
  };
}

export async function fetchH7Vouchers(): Promise<H7Overview> {
  const payload = await growthRequest<Record<string, unknown>>("/vouchers");
  if (!payload || !Array.isArray(payload.vouchers) || !Array.isArray(payload.skus)
    || !payload.stats || typeof payload.stats !== "object") throw new Error("H7_VOUCHER_RESPONSE_INVALID");
  const vouchers = payload.vouchers.map(parseH7Voucher);
  if (vouchers.some(v => v.pendingApproval === undefined)) throw new Error("H7_VOUCHER_RESPONSE_INVALID:pendingApproval");
  const skus = payload.skus.map<H7Overview["skus"][number]>((raw: unknown) => {
    if (!raw || typeof raw !== "object") throw new Error("H7_VOUCHER_RESPONSE_INVALID:skus");
    const sku = raw as Record<string, unknown>;
    if (typeof sku.id !== "string" || typeof sku.name !== "string" || sku.status !== "on" && sku.status !== "off") throw new Error("H7_VOUCHER_RESPONSE_INVALID:skus");
    return { id: sku.id, name: sku.name, status: sku.status };
  });
  const stats = payload.stats as H7Overview["stats"];
  if (![stats.total, stats.active, stats.paused, stats.popup].every(n => typeof n === "number" && Number.isSafeInteger(n) && n >= 0)) throw new Error("H7_VOUCHER_RESPONSE_INVALID:stats");
  return { vouchers, skus, stats };
}

export function validateH7VoucherWrite(voucher: { splittable?: boolean; type?: string; amountUSD?: number | string | null; minPurchaseUSD?: number | string | null; maxDiscountUSD?: number | string | null }) {
  if (voucher.splittable === true) throw new Error("H7_VOUCHER_SPLITTABLE_RETIRED");
  validateH7VoucherMoneyPrecision(voucher);
}

export async function createH7Voucher(voucher: Record<string, any>, reason: string) {
  validateH7VoucherWrite(voucher);
  return growthRequest<Record<string, any>>(
    "/vouchers",
    { method: "POST", body: JSON.stringify({ ...voucher, reason, operator: currentAdminOperator() }) },
    "h7-create",
  );
}

export async function updateH7Voucher(
  id: string,
  voucher: Record<string, any>,
  reason: string,
  expectedVersion: number,
) {
  validateH7VoucherWrite(voucher);
  return growthRequest<Record<string, any>>(
    `/vouchers/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify({ ...voucher, id, expectedVersion, reason, operator: currentAdminOperator() }) },
    "h7-update",
  );
}

export async function updateH7VoucherStatus(
  id: string,
  status: "active" | "paused",
  reason: string,
  expectedVersion: number,
) {
  return growthRequest<Record<string, any>>(
    `/vouchers/${encodeURIComponent(id)}/status`,
    { method: "PATCH", body: commandBody("status", status, reason, currentAdminOperator(), expectedVersion) },
    "h7-status",
  );
}

export type H8RewardLeg = "NEWCOMER" | "INVITER";

interface H8SettlementSnapshotRow {
  settlementNo?: string;
  invitedUserId?: number;
  inviterUserId?: number;
  newcomerUsdt?: number | string;
  newcomerNex?: number | string;
  inviterNex?: number | string;
  status?: string;
  createdAt?: string;
  frozenCount?: number | null;
  proposerName?: string | null;
  approverName?: string | null;
}

export interface H8SettlementRow extends H8SettlementSnapshotRow {
  legs: H8RewardLeg | "BOTH";
  trigger: "AUTO" | "MANUAL";
  proposerAccount?: string | null;
  approverAccount?: string | null;
  proposerIdentity?: AdminIdentity | null;
  approverIdentity?: AdminIdentity | null;
}

export interface H8SettlementEligibilitySnapshot {
  invitedUserId: number;
  effectiveAt: string;
  configReady: boolean;
  registeredAt: string | null;
  walletPresent: boolean | null;
  settled: boolean | null;
  freezeGift: boolean | null;
  frozenGiftCount: number | null;
  firstPaidOrder: boolean | null;
  riskBlocked: boolean | null;
  eligible: boolean;
  willFreeze: boolean;
  releasePossible: boolean;
  reason: string;
}

export interface H8SettlementEligibility extends H8SettlementEligibilitySnapshot {
  newcomerSettled: boolean | null;
  inviterSettled: boolean | null;
  legsToSettle: H8RewardLeg[];
  giftSettlementNo: string | null;
}

const H8_REWARD_DELAY_MAX = 72;
export const H8_REWARD_DELAY_PATTERN = /^(?:[0-9]|[1-6][0-9]|7[0-2])$/;
export const H8_REWARD_DELAY_LABELS = {
  "newcomer.delayHours": "新人礼到账时效",
  "inviter.delayHours": "邀请奖励到账时效",
} as const;
export type H8RewardDelayKey = keyof typeof H8_REWARD_DELAY_LABELS;
export type H8RewardParamKey = "newcomer.usdt" | "newcomer.nex" | "inviter.nex" | "newcomer.lockMode" | "enabled" | "autoSettle.enabled" | H8RewardDelayKey;

export function isH8RewardDelayKey(key: H8RewardParamKey): key is H8RewardDelayKey {
  return key === "newcomer.delayHours" || key === "inviter.delayHours";
}

const H8_AMOUNT_MAX = {
  "newcomer.usdt": "50",
  "newcomer.nex": "500",
  "inviter.nex": "249999999.75",
} as const;

export function h8RewardParamValid(key: H8RewardParamKey, value: string): boolean {
  if (key === "enabled" || key === "autoSettle.enabled") return value === "true" || value === "false";
  if (key === "newcomer.lockMode") return value === "risk_bucket" || value === "direct";
  if (isH8RewardDelayKey(key)) return typeof value === "string" && H8_REWARD_DELAY_PATTERN.test(value);
  const units = depositPolicyUnits(value);
  return units !== null && units <= depositPolicyUnits(H8_AMOUNT_MAX[key])!;
}

export function h8RewardParamAmplifies(key: H8RewardParamKey, before: string, after: string): boolean {
  if (!h8RewardParamValid(key, before) || !h8RewardParamValid(key, after)) return false;
  if (key === "enabled" || key === "autoSettle.enabled") return before === "false" && after === "true";
  if (key === "newcomer.lockMode") return before === "risk_bucket" && after === "direct";
  if (isH8RewardDelayKey(key)) return Number(after) < Number(before);
  return depositPolicyUnits(after)! > depositPolicyUnits(before)!;
}

/** H1 is a proposal-time reference; the server recalculates it at approval. */
export function h8EffectiveRewardReference(base: string, multiplier: string | number): string | null {
  const amount = depositPolicyUnits(base), factor = depositPolicyUnits(String(multiplier));
  if (amount === null || factor === null) return null;
  const scale = BigInt(1000000);
  const effective = (amount * factor + scale / BigInt(2)) / scale;
  if (effective > depositPolicyUnits("999999999")!) return null;
  return `${effective / scale}.${String(effective % scale).padStart(6, "0")}`;
}

export type H8AutoSettleBlockedReason = "B1_COVERAGE_DATA_UNAVAILABLE" | "B1_COVERAGE_BELOW_REDLINE" | "REFERRAL_REWARD_DISABLED";

export type H8AutoSettleRun = { at: string; settled: number; skipped: number } & (
  | { status: "COMPLETED"; reason: null }
  | { status: "BLOCKED"; reason: H8AutoSettleBlockedReason }
);

export interface H8AutoSettleOverview {
  lastRun: H8AutoSettleRun | null;
}

export interface H8RewardLegCounts {
  pending: number;
  waiting: number;
  settled: number;
}

export interface H8RewardSnapshot {
  enabled: boolean;
  version: number;
  rewardSnapshotHash: string;
  effectiveAt: string;
  params: Record<string, number | string | boolean> & { "autoSettle.enabled"?: boolean };
  effectiveRewards: Record<string, number | string>;
  rhythmMonth: number;
  newcomerMultiplier: number | string;
  inviterMultiplier: number | string;
  pending: number;
  settled: number;
  blockedByK2: number;
  recentSettlements: H8SettlementSnapshotRow[];
  settlementPageSize: number;
  settlementHasMore: boolean;
  settlementNextCursor: string;
  source: string;
  settlementMode: string;
}

export interface H8ReferralRewardOverview extends H8RewardSnapshot {
  params: H8RewardSnapshot["params"] & { "autoSettle.enabled": boolean } & Record<H8RewardDelayKey, number>;
  recentSettlements: H8SettlementRow[];
  autoSettle: H8AutoSettleOverview;
  legs: { newcomer: H8RewardLegCounts; inviter: H8RewardLegCounts };
  freezeGiftOnRegistration: boolean;
}

export async function updateH3LocalizedContent(
  entity: "mission",
  code: string,
  field: "name",
  locale: "en" | "zh" | "vi",
  value: string,
  expectedValue: string,
  reason: string,
) {
  return updateH3QuestConfig(`content.${entity}.${code}.${field}.${locale}`, value, reason, expectedValue);
}

export async function updateH4LocalizedContent(
  eventCode: string,
  field: "name" | "description" | "rewardName",
  locale: "en" | "zh" | "vi",
  value: string,
  expectedValue: string | null | undefined,
  reason: string,
) {
  return h4CommandRequest(
    `/quest-events/events/${encodeURIComponent(eventCode)}/content/${field}/${locale}`,
    { method: "PATCH", body: commandBody(field, value, reason, currentAdminOperator(), expectedValue ?? "__MISSING__") },
    `编辑 ${locale.toUpperCase()} 内容 · ${eventCode}`,
  );
}

function h8Invalid(field: string): never {
  throw new Error(`H8_RESPONSE_INVALID:${field}`);
}

function h8Record(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) h8Invalid(field);
  return value as Record<string, unknown>;
}

function h8NonNegativeCount(value: unknown, field: string): number {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value))) h8Invalid(field);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) h8Invalid(field);
  return parsed;
}

function h8PositiveCount(value: unknown, field: string): number {
  const parsed = h8NonNegativeCount(value, field);
  if (parsed < 1) h8Invalid(field);
  return parsed;
}

function h8Decimal(value: unknown, field: string): number | string {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(text)) h8Invalid(field);
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 999_999_999) h8Invalid(field);
  return typeof value === "string" ? text : parsed;
}

function h8PositiveDecimal(value: unknown, field: string): number | string {
  const parsed = h8Decimal(value, field);
  if (Number(parsed) <= 0) h8Invalid(field);
  return parsed;
}

function h8String(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) h8Invalid(field);
  return value.trim();
}

function h8IsoInstant(value: unknown, field: string): string {
  const text = h8String(value, field);
  // OffsetDateTime.toString() drops the seconds when they are zero (e.g. 1970-01-01T08:00+08:00).
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(text)
      || Number.isNaN(Date.parse(text))) {
    h8Invalid(field);
  }
  return text;
}

export function h8EffectiveAt(value: unknown, field = "effectiveAt") {
  const instant = h8IsoInstant(value, field);
  if (Date.parse(instant) === 0) throw new Error("H8_EFFECTIVE_AT_INVALID");
  return instant;
}

function parseH8RewardSnapshotBase(root: Record<string, unknown>): Omit<H8RewardSnapshot, "recentSettlements"> {
  const params = h8Record(root.params, "params");
  const effective = h8Record(root.effectiveRewards, "effectiveRewards");
  const expectedParams = ["enabled", "newcomer.usdt", "newcomer.nex", "newcomer.lockMode", "inviter.nex"];
  if (expectedParams.some((key) => !(key in params))) h8Invalid("params.keys");
  if (typeof root.enabled !== "boolean" || typeof params.enabled !== "boolean"
      || root.enabled !== params.enabled) h8Invalid("enabled");
  const lockMode = h8String(params["newcomer.lockMode"], "params.newcomer.lockMode");
  if (lockMode !== "risk_bucket" && lockMode !== "direct") h8Invalid("params.newcomer.lockMode");
  const source = h8String(root.source, "source");
  const settlementMode = h8String(root.settlementMode, "settlementMode");
  if (source !== "nx_user.sponsor_user_id" || settlementMode !== "REAL_WALLET_LEDGER") {
    h8Invalid("production.provenance");
  }
  const settlementPageSize = h8PositiveCount(root.settlementPageSize, "settlementPageSize");
  if (settlementPageSize > 100 || typeof root.settlementHasMore !== "boolean"
      || typeof root.settlementNextCursor !== "string"
      || (root.settlementHasMore && !/^[1-9]\d*$/.test(root.settlementNextCursor))) {
    h8Invalid("settlementPagination");
  }
  return {
    enabled: root.enabled,
    version: h8PositiveCount(root.version, "version"),
    rewardSnapshotHash: (() => {
      const value = h8String(root.rewardSnapshotHash, "rewardSnapshotHash");
      if (!/^[a-f0-9]{64}$/i.test(value)) h8Invalid("rewardSnapshotHash");
      return value.toLowerCase();
    })(),
    effectiveAt: h8IsoInstant(root.effectiveAt, "effectiveAt"),
    params: {
      enabled: params.enabled,
      "newcomer.usdt": h8Decimal(params["newcomer.usdt"], "params.newcomer.usdt"),
      "newcomer.nex": h8Decimal(params["newcomer.nex"], "params.newcomer.nex"),
      "newcomer.lockMode": lockMode,
      "inviter.nex": h8Decimal(params["inviter.nex"], "params.inviter.nex"),
    },
    effectiveRewards: {
      "newcomer.usdt": h8Decimal(effective["newcomer.usdt"], "effectiveRewards.newcomer.usdt"),
      "newcomer.nex": h8Decimal(effective["newcomer.nex"], "effectiveRewards.newcomer.nex"),
      "inviter.nex": h8Decimal(effective["inviter.nex"], "effectiveRewards.inviter.nex"),
    },
    rhythmMonth: h8PositiveCount(root.rhythmMonth, "rhythmMonth"),
    newcomerMultiplier: h8PositiveDecimal(root.newcomerMultiplier, "newcomerMultiplier"),
    inviterMultiplier: h8PositiveDecimal(root.inviterMultiplier, "inviterMultiplier"),
    pending: h8NonNegativeCount(root.pending, "pending"),
    settled: h8NonNegativeCount(root.settled, "settled"),
    blockedByK2: h8NonNegativeCount(root.blockedByK2, "blockedByK2"),
    settlementPageSize,
    settlementHasMore: root.settlementHasMore,
    settlementNextCursor: root.settlementNextCursor,
    source,
    settlementMode,
  };
}

function h8SettlementRows(root: Record<string, unknown>): unknown[] {
  if (!Array.isArray(root.recentSettlements)) h8Invalid("recentSettlements");
  return root.recentSettlements;
}

function parseH8SettlementRow(row: Record<string, unknown>, field: string): H8SettlementSnapshotRow {
  const status = h8String(row.status, `${field}.status`);
  if (status !== "SETTLED") h8Invalid(`${field}.status`);
  return {
    settlementNo: h8String(row.settlementNo, `${field}.settlementNo`),
    invitedUserId: h8PositiveCount(row.invitedUserId, `${field}.invitedUserId`),
    inviterUserId: row.inviterUserId == null ? undefined : h8PositiveCount(row.inviterUserId, `${field}.inviterUserId`),
    newcomerUsdt: h8Decimal(row.newcomerUsdt, `${field}.newcomerUsdt`),
    newcomerNex: h8Decimal(row.newcomerNex, `${field}.newcomerNex`),
    inviterNex: h8Decimal(row.inviterNex, `${field}.inviterNex`),
    status,
    createdAt: row.createdAt == null ? undefined : h8String(row.createdAt, `${field}.createdAt`),
    frozenCount: row.frozenCount == null ? row.frozenCount : h8NonNegativeCount(row.frozenCount, `${field}.frozenCount`),
    proposerName: row.proposerName == null ? row.proposerName : h8String(row.proposerName, `${field}.proposerName`),
    approverName: row.approverName == null ? row.approverName : h8String(row.approverName, `${field}.approverName`),
  };
}

function parseH8AutoSettle(value: unknown): H8AutoSettleOverview {
  const auto = h8Record(value, "autoSettle");
  if (auto.lastRun === null) return { lastRun: null };
  const run = h8Record(auto.lastRun, "autoSettle.lastRun");
  const { status, reason, settled, skipped } = run;
  const at = h8IsoInstant(run.at, "autoSettle.lastRun.at");
  if (typeof settled !== "number" || !Number.isSafeInteger(settled) || settled < 0) h8Invalid("autoSettle.lastRun.settled");
  if (typeof skipped !== "number" || !Number.isSafeInteger(skipped) || skipped < 0) h8Invalid("autoSettle.lastRun.skipped");
  if (status === "COMPLETED" && reason === null) return { lastRun: { at, status, reason, settled, skipped } };
  if (status === "BLOCKED" && (reason === "B1_COVERAGE_DATA_UNAVAILABLE" || reason === "B1_COVERAGE_BELOW_REDLINE" || reason === "REFERRAL_REWARD_DISABLED")) {
    return { lastRun: { at, status, reason, settled, skipped } };
  }
  return h8Invalid("autoSettle.lastRun.statusOrReason");
}

function parseH8TriggeredRewardSnapshot(root: Record<string, unknown>) {
  const snapshot = parseH8RewardSnapshotBase(root);
  const autoSettleEnabled = h8Record(root.params, "params")["autoSettle.enabled"];
  if (typeof autoSettleEnabled !== "boolean") h8Invalid("params.autoSettle.enabled");
  return { ...snapshot, params: { ...snapshot.params, "autoSettle.enabled": autoSettleEnabled }, autoSettle: parseH8AutoSettle(root.autoSettle) };
}

function parseH8TriggeredSettlementRow(row: Record<string, unknown>, field: string): H8SettlementSnapshotRow & Pick<H8SettlementRow, "trigger"> {
  const { trigger } = row;
  if (trigger !== "AUTO" && trigger !== "MANUAL") h8Invalid(`${field}.trigger`);
  if (trigger === "AUTO" && (row.proposerName !== null || row.approverName !== null)) h8Invalid(`${field}.autoActors`);
  return { ...parseH8SettlementRow(row, field), trigger };
}

function parseH8LegCounts(value: unknown, field: string): H8RewardLegCounts {
  const leg = h8Record(value, field);
  const count = (key: keyof H8RewardLegCounts) => {
    const raw = leg[key];
    if (typeof raw !== "number") h8Invalid(`${field}.${key}`);
    return h8NonNegativeCount(raw, `${field}.${key}`);
  };
  const pending = count("pending");
  const waiting = count("waiting");
  if (waiting > pending) h8Invalid(`${field}.waiting`);
  return { pending, waiting, settled: count("settled") };
}

function parseH8CurrentRewardSnapshot(root: Record<string, unknown>, online: boolean): H8ReferralRewardOverview {
  const snapshot = parseH8TriggeredRewardSnapshot(root);
  const rawParams = h8Record(root.params, "params");
  const delay = (key: H8RewardDelayKey) => {
    const hours = rawParams[key];
    if (typeof hours !== "number" || !Number.isInteger(hours) || hours < 0 || hours > H8_REWARD_DELAY_MAX) h8Invalid(`params.${key}`);
    return hours;
  };
  const params = { ...snapshot.params, "newcomer.delayHours": delay("newcomer.delayHours"), "inviter.delayHours": delay("inviter.delayHours") };
  if (typeof root.freezeGiftOnRegistration !== "boolean") h8Invalid("freezeGiftOnRegistration");
  const rawLegs = h8Record(root.legs, "legs");
  const newcomer = parseH8LegCounts(rawLegs.newcomer, "legs.newcomer");
  const inviter = parseH8LegCounts(rawLegs.inviter, "legs.inviter");
  for (const key of ["pending", "settled"] as const) {
    if (snapshot[key] < Math.max(newcomer[key], inviter[key]) || snapshot[key] > newcomer[key] + inviter[key]) h8Invalid(`legs.${key}`);
  }
  const recentSettlements = h8SettlementRows(root).map((value, index): H8SettlementRow => {
    const field = `recentSettlements.${index}`;
    const row = h8Record(value, field);
    const { legs } = row;
    if (legs !== "BOTH" && legs !== "NEWCOMER" && legs !== "INVITER") h8Invalid(`${field}.legs`);
    const settlement: H8SettlementRow = { ...parseH8TriggeredSettlementRow(row, field), legs };
    if ((legs === "INVITER" && (Number(settlement.newcomerUsdt) !== 0 || Number(settlement.newcomerNex) !== 0))
      || (legs === "NEWCOMER" && Number(settlement.inviterNex) !== 0)) h8Invalid(`${field}.legs`);
    if (!online) return settlement;
    if ((legs === "NEWCOMER") !== (settlement.inviterUserId === undefined)) h8Invalid(`${field}.inviterUserId`);
    const { proposerAccount, approverAccount } = row;
    if (settlement.trigger === "AUTO" && (proposerAccount != null || approverAccount != null)) h8Invalid(`${field}.autoActors`);
    if (proposerAccount != null && typeof proposerAccount !== "string") h8Invalid(`${field}.proposerAccount`);
    if (approverAccount != null && typeof approverAccount !== "string") h8Invalid(`${field}.approverAccount`);
    return {
      ...settlement, proposerAccount, approverAccount,
      proposerIdentity: adminIdentityFromOptionalParts(settlement.proposerName, proposerAccount, row.proposerAlias),
      approverIdentity: adminIdentityFromOptionalParts(settlement.approverName, approverAccount, row.approverAlias),
    };
  });
  return { ...snapshot, params, recentSettlements, legs: { newcomer, inviter }, freezeGiftOnRegistration: root.freezeGiftOnRegistration };
}

/** Validate saved originals against the fields available when they were recorded. */
export function parseH8RewardSnapshot(value: unknown): H8RewardSnapshot {
  const root = h8Record(value, "root");
  const params = h8Record(root.params, "params");
  if ("legs" in root || "freezeGiftOnRegistration" in root || "newcomer.delayHours" in params || "inviter.delayHours" in params) {
    return parseH8CurrentRewardSnapshot(root, false);
  }
  const b214 = "autoSettle" in root || "autoSettle.enabled" in params;
  return {
    ...(b214 ? parseH8TriggeredRewardSnapshot(root) : parseH8RewardSnapshotBase(root)),
    recentSettlements: h8SettlementRows(root).map((value, index) => {
      const field = `recentSettlements.${index}`;
      const row = h8Record(value, field);
      return b214 ? parseH8TriggeredSettlementRow(row, field) : parseH8SettlementRow(row, field);
    }),
  };
}

/** B214 snapshots stored the fixed 24-hour rule without per-reward parameters. */
export function h8SnapshotDelayHours(snapshot: H8RewardSnapshot): readonly [number, number] | undefined {
  const { "newcomer.delayHours": newcomer, "inviter.delayHours": inviter, "autoSettle.enabled": automatic } = snapshot.params;
  if (typeof newcomer === "number" && typeof inviter === "number") return [newcomer, inviter];
  if (newcomer === undefined && inviter === undefined && typeof automatic === "boolean") return [24, 24];
}

/** Before B225, a stored snapshot could contain only one settlement row for this newcomer. */
export function h8HistoricalGiftSettlementNo(snapshot: H8RewardSnapshot, invitedUserId: number): string | undefined {
  if ("newcomer.delayHours" in snapshot.params || "inviter.delayHours" in snapshot.params) return;
  return snapshot.recentSettlements.find(row => row.invitedUserId === invitedUserId)?.settlementNo;
}

export function parseH8ReferralRewardOverview(value: unknown): H8ReferralRewardOverview {
  const overview = parseH8CurrentRewardSnapshot(h8Record(value, "root"), true);
  h8EffectiveAt(overview.effectiveAt);
  return overview;
}

export async function fetchH8ReferralRewards(cursor = "", pageSize = 20): Promise<H8ReferralRewardOverview> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}&pageSize=${pageSize}` : `?pageSize=${pageSize}`;
  return parseH8ReferralRewardOverview(await growthRequest<unknown>(`/referral-rewards${query}`));
}

/** Eligibility is a point-in-time read, not a promise of release or sufficient coverage. */
export async function fetchH8SettlementEligibility(invitedUserId: number): Promise<H8SettlementEligibility> {
  return parseH8SettlementEligibility(await growthRequest<unknown>(`/referral-rewards/settlements/eligibility?invitedUserId=${encodeURIComponent(invitedUserId)}`));
}

function parseH8Eligibility(value: unknown) {
  const row = h8Record(value, "eligibility");
  const boolean = (key: string, nullable = false): boolean | null => {
    if (nullable && row[key] === null) return null;
    if (typeof row[key] !== "boolean") h8Invalid(`eligibility.${key}`);
    return row[key];
  };
  const snapshot: H8SettlementEligibilitySnapshot = {
    invitedUserId: h8PositiveCount(row.invitedUserId, "eligibility.invitedUserId"),
    effectiveAt: h8EffectiveAt(row.effectiveAt, "eligibility.effectiveAt"),
    configReady: boolean("configReady")!,
    registeredAt: row.registeredAt === null ? null : h8IsoInstant(row.registeredAt, "eligibility.registeredAt"),
    walletPresent: boolean("walletPresent", true), settled: boolean("settled", true),
    freezeGift: boolean("freezeGift", true), firstPaidOrder: boolean("firstPaidOrder", true),
    riskBlocked: boolean("riskBlocked", true),
    frozenGiftCount: row.frozenGiftCount === null ? null : h8NonNegativeCount(row.frozenGiftCount, "eligibility.frozenGiftCount"),
    eligible: boolean("eligible")!, willFreeze: boolean("willFreeze")!, releasePossible: boolean("releasePossible")!,
    reason: h8String(row.reason, "eligibility.reason"),
  };
  return { row, boolean, snapshot };
}

function parseH8EligibilityWithLegs(value: unknown): H8SettlementEligibility {
  const { row, boolean, snapshot } = parseH8Eligibility(value);
  const newcomerSettled = boolean("newcomerSettled", true);
  const inviterSettled = boolean("inviterSettled", true);
  const giftSettlementNo = row.giftSettlementNo === null ? null : h8String(row.giftSettlementNo, "eligibility.giftSettlementNo");
  if (!Array.isArray(row.legsToSettle)) h8Invalid("eligibility.legsToSettle");
  const legsToSettle = row.legsToSettle.map((leg): H8RewardLeg => {
    if (leg !== "NEWCOMER" && leg !== "INVITER") h8Invalid("eligibility.legsToSettle");
    return leg;
  });
  const paysNewcomer = legsToSettle.includes("NEWCOMER");
  const paysInviter = legsToSettle.includes("INVITER");
  if (legsToSettle.length > Number(paysNewcomer) + Number(paysInviter)
    || (paysNewcomer && newcomerSettled) || (paysInviter && inviterSettled !== false)) h8Invalid("eligibility.legsToSettle");
  if (snapshot.eligible !== (legsToSettle.length > 0)) h8Invalid("eligibility.eligible");
  if (snapshot.willFreeze && !paysNewcomer) h8Invalid("eligibility.willFreeze");
  if (snapshot.releasePossible && (snapshot.settled !== true || legsToSettle.length > 0 || giftSettlementNo === null)) {
    h8Invalid("eligibility.releasePossible");
  }
  return { ...snapshot, newcomerSettled, inviterSettled, legsToSettle, giftSettlementNo };
}

export function parseH8SettlementEligibility(value: unknown): H8SettlementEligibility {
  const result = parseH8EligibilityWithLegs(value);
  const { settled, newcomerSettled, inviterSettled, legsToSettle, giftSettlementNo } = result;
  if ((settled === null) !== (newcomerSettled === null)
    || (newcomerSettled === null && (inviterSettled !== null || legsToSettle.length > 0))) h8Invalid("eligibility.newcomerSettled");
  if (settled === true && (legsToSettle.length > 0 || (!newcomerSettled && inviterSettled !== true))) h8Invalid("eligibility.settled");
  if (giftSettlementNo !== null && newcomerSettled !== true) h8Invalid("eligibility.giftSettlementNo");
  if (result.releasePossible && (result.freezeGift !== true || result.firstPaidOrder !== true || !result.frozenGiftCount)) {
    h8Invalid("eligibility.releasePossible");
  }
  return result;
}

export function parseH8StoredSettlementEligibility(value: unknown): H8SettlementEligibilitySnapshot | H8SettlementEligibility {
  const row = h8Record(value, "eligibility");
  if ("newcomerSettled" in row || "inviterSettled" in row || "legsToSettle" in row || "giftSettlementNo" in row) {
    return parseH8EligibilityWithLegs(row);
  }
  return parseH8Eligibility(row).snapshot;
}

export async function updateH8ReferralRewardParam(
  key: string,
  value: string,
  reason: string,
  expectedVersion: number,
  idempotencyKey: string,
) {
  try {
    return await growthRequest<Record<string, unknown>>(
      `/referral-rewards/params/${encodeURIComponent(key)}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          key,
          value,
          expectedVersion,
          reason,
          operator: currentAdminOperator(),
        }),
        headers: { "Idempotency-Key": idempotencyKey },
      },
    );
  } catch (error) {
    // 三类「结果未知」,后端都可能已执行,必须保留命令号供原样重试:
    //   ① 没有 HTTP 状态码 = 网络层异常(guardedFetch 已转中文抛出),请求可能已到达后端;
    //   ② 回执读不出(网关 HTML 错误页);③ 5xx(growth proxy 后端不可达就是带 JSON body 的 503)。
    // 4xx 与「200 但业务码非 0」= 后端明确拒绝,确定性失败弃号。口径与 f1-client 同款。
    const { status, bodyUnreadable } = error as Error & { status?: number; bodyUnreadable?: boolean };
    if (typeof status !== "number" || bodyUnreadable || outcomeStaysUnknown(status)) {
      throw new H8OutcomeUncertainError(
        (error instanceof Error && error.message) || "H8_REQUEST_OUTCOME_UNKNOWN",
        idempotencyKey,
      );
    }
    throw error;
  }
}


// ===== H3/H4 业务实体创建(后端 POST /growth/quest-events/*) =====

const h3MissionCommands = createPendingMutationStore({
  storageKey: "nexion-admin-h3-mission-commands-v1",
  retainExpiredRecords: true,
});

export class H3MissionOutcomeUncertainError extends Error {
  constructor(message: string, readonly commandKey: string, readonly readback?: Record<string, any>) {
    super(message);
    this.name = "H3MissionOutcomeUncertainError";
  }
}

export function isH3MissionOutcomeUncertainError(error: unknown): error is H3MissionOutcomeUncertainError {
  return error instanceof H3MissionOutcomeUncertainError
    || (error instanceof Error
      && error.name === "H3MissionOutcomeUncertainError"
      && typeof (error as Error & { commandKey?: unknown }).commandKey === "string");
}

async function h3MissionCommand(
  path: string,
  method: "POST" | "PATCH" | "DELETE",
  command: Record<string, unknown>,
) {
  const body = JSON.stringify({ ...command, operator: currentAdminOperator() });
  const fingerprint = `${method} ${path}\n${body}`;
  const commandKey = h3MissionCommands.get(fingerprint) ?? nextIdempotencyKey(`h3-mission-${method.toLowerCase()}`);
  h3MissionCommands.remember(fingerprint, commandKey);
  let writeAcknowledged = false;
  try {
    await growthRequest<Record<string, any>>(path, {
      method,
      headers: { "Idempotency-Key": commandKey },
      body,
    });
    writeAcknowledged = true;
    const readback = await fetchH3QuestEvents("tasks");
    h3MissionCommands.forget(fingerprint);
    return readback;
  } catch (error) {
    const { status, apiCode, bodyUnreadable } = error as Error & {
      status?: number;
      apiCode?: number;
      bodyUnreadable?: boolean;
    };
    if (writeAcknowledged || typeof status !== "number" || bodyUnreadable || outcomeStaysUnknown(status, apiCode)) {
      const readback = await fetchH3QuestEvents("tasks").catch(() => undefined);
      throw new H3MissionOutcomeUncertainError(
        (error instanceof Error && error.message) || "H3_MISSION_OUTCOME_UNKNOWN",
        commandKey,
        readback,
      );
    }
    h3MissionCommands.forget(fingerprint);
    throw error;
  }
}

export function createH3Mission(mission: Record<string, any>, reason: string) {
  return h3MissionCommand("/quest-events/missions", "POST", { ...mission, reason });
}

export function createH3MonthlyMission(mission: Record<string, any>, reason: string) {
  return h3MissionCommand("/quest-events/monthly-missions", "POST", { ...mission, reason });
}

export type H3MissionKind = "MISSION" | "MONTHLY";

export type H3QuestEventBinding = {
  bindingCode: string;
  producer: "ORDER" | "REFERRAL" | "LEARNING" | "DEVICE" | "COMMISSION" | "SYSTEM";
  eventType: string;
  questCode: string;
  userIdField: "user_id" | "inviter_user_id";
  status: number;
  targetInTaskCatalog?: boolean | null;
  targetActiveInTaskCatalog?: boolean | null;
  liveTargetState?: "TARGET_MISSING" | "TARGET_INACTIVE" | "BINDING_DISABLED" | "TARGET_READY" | null;
};

export type H3QuestEventBindingCommand = {
  producer?: H3QuestEventBinding["producer"];
  eventType?: string;
  questCode?: string;
  userIdField?: H3QuestEventBinding["userIdField"];
  enabled?: boolean;
  expectedProducer?: H3QuestEventBinding["producer"];
  expectedEventType?: string;
  expectedQuestCode?: string;
  expectedUserIdField?: H3QuestEventBinding["userIdField"];
  expectedEnabled?: boolean;
  reason: string;
};

/**
 * 绑定命令会改变任务完成归因；响应丢失时不能另铸命令号，否则可能产生重复审计或覆盖重绑。
 * 成功后强制读回 H3 任务投影，避免用写入响应推断最终绑定状态。
 */
const h3BindingCommands = createPendingMutationStore({
  storageKey: "nexion-admin-h3-binding-commands-v1",
  retainExpiredRecords: true,
});

// H3's redesigned view shares the existing instances with the legacy client.
// Metadata is validated at the recovery reader, before it can authorize a replay.
const h3ConfigCommands = createPendingMutationStore({ storageKey: "nexion-admin-h3-config-commands-v1", retainExpiredRecords: true });
const h3Stores = { config: h3ConfigCommands, mission: h3MissionCommands, binding: h3BindingCommands, region: h3WeeklyRegionProposals };
export type H3CommandStore = keyof typeof h3Stores;
export const h3CommandStorage = {
  list: () => Object.entries(h3Stores).flatMap(([store, commands]) => commands.list().map(record => ({ store: store as H3CommandStore, record }))),
  remember: (store: H3CommandStore, record: PendingMutationRecord) => h3Stores[store].remember(record.fingerprint, record.commandKey, record),
  forget: (store: H3CommandStore, record: PendingMutationRecord) => h3Stores[store].forget(record.fingerprint, record.commandKey),
  markReplayRejected: (store: H3CommandStore, fingerprint: string, commandKey: string, code: string) =>
    h3Stores[store].markReplayRejected(fingerprint, commandKey, code),
  durable: (store: H3CommandStore, record: Pick<PendingMutationRecord, "fingerprint" | "commandKey">) => h3Stores[store].isDurablyStored(record.fingerprint, record.commandKey),
};

export class H3BindingOutcomeUncertainError extends Error {
  constructor(message: string, readonly commandKey: string, readonly readback?: Record<string, any>) {
    super(message);
    this.name = "H3BindingOutcomeUncertainError";
  }
}

export function isH3BindingOutcomeUncertainError(error: unknown): error is H3BindingOutcomeUncertainError {
  return error instanceof H3BindingOutcomeUncertainError
    || (error instanceof Error
      && error.name === "H3BindingOutcomeUncertainError"
      && typeof (error as Error & { commandKey?: unknown }).commandKey === "string");
}

async function h3BindingCommand(
  bindingCode: string,
  method: "POST" | "PATCH" | "DELETE",
  command: H3QuestEventBindingCommand,
) {
  const path = `/quest-events/bindings/${encodeURIComponent(bindingCode)}`;
  const body = JSON.stringify({ ...command, operator: currentAdminOperator() });
  const fingerprint = `${method} ${path}\n${body}`;
  const commandKey = h3BindingCommands.get(fingerprint) ?? nextIdempotencyKey(`h3-quest-binding-${method.toLowerCase()}`);
  h3BindingCommands.remember(fingerprint, commandKey);
  let writeAcknowledged = false;
  try {
    await growthRequest<Record<string, any>>(path, {
      method,
      headers: { "Idempotency-Key": commandKey },
      body,
    });
    writeAcknowledged = true;
    // 服务端 mutation 响应只是提交确认；读回才是 UI 的最终事实。
    const readback = await fetchH3QuestEvents("tasks");
    h3BindingCommands.forget(fingerprint);
    return readback;
  } catch (error) {
    const { status, apiCode, bodyUnreadable } = error as Error & {
      status?: number;
      apiCode?: number;
      bodyUnreadable?: boolean;
    };
    if (writeAcknowledged || typeof status !== "number" || bodyUnreadable || outcomeStaysUnknown(status, apiCode)) {
      // 即便本次写回执丢失，也先尽力回读权威投影；调用方只能显示回读结果，不能假定写入成功。
      const readback = await fetchH3QuestEvents("tasks").catch(() => undefined);
      throw new H3BindingOutcomeUncertainError(
        (error instanceof Error && error.message) || "H3_BINDING_OUTCOME_UNKNOWN",
        commandKey,
        readback,
      );
    }
    h3BindingCommands.forget(fingerprint);
    throw error;
  }
}

export function createH3QuestEventBinding(bindingCode: string, command: H3QuestEventBindingCommand) {
  return h3BindingCommand(bindingCode, "POST", command);
}

export function updateH3QuestEventBinding(bindingCode: string, command: H3QuestEventBindingCommand) {
  return h3BindingCommand(bindingCode, "PATCH", command);
}

export function deleteH3QuestEventBinding(bindingCode: string, command: H3QuestEventBindingCommand) {
  return h3BindingCommand(bindingCode, "DELETE", command);
}

export function editH3Mission(
  taskCode: string,
  taskKind: H3MissionKind,
  name: string,
  expectedName: string,
  reason: string,
) {
  return h3MissionCommand(`/quest-events/tasks/${encodeURIComponent(taskCode)}`, "PATCH",
    { taskKind, name, expectedName, reason });
}

export function updateH3MissionPresentation(
  taskCode: string,
  category: string,
  actionRoute: string,
  expectedCategory: string,
  expectedActionRoute: string,
  reason: string,
) {
  return h3MissionCommand(`/quest-events/tasks/${encodeURIComponent(taskCode)}/presentation`, "PATCH", {
    category, actionRoute, expectedCategory, expectedActionRoute, reason,
  });
}

export function transitionH3Mission(
  taskCode: string,
  taskKind: H3MissionKind,
  targetStatus: "active" | "paused",
  expectedStatus: "active" | "paused",
  reason: string,
) {
  return h3MissionCommand(`/quest-events/tasks/${encodeURIComponent(taskCode)}/status`, "PATCH",
    { taskKind, targetStatus, expectedStatus, reason });
}

export function archiveH3Mission(
  taskCode: string,
  taskKind: H3MissionKind,
  expectedStatus: "active" | "paused",
  reason: string,
) {
  return h3MissionCommand(`/quest-events/tasks/${encodeURIComponent(taskCode)}/archive`, "POST",
    { taskKind, targetStatus: "archived", expectedStatus, reason });
}

export function deleteH3Mission(taskCode: string, taskKind: H3MissionKind, reason: string) {
  return h3MissionCommand(`/quest-events/tasks/${encodeURIComponent(taskCode)}`, "DELETE",
    { taskKind, targetStatus: "deleted", expectedStatus: "archived", reason });
}

export { pendingH4EventDeletes } from "./h4-mutations";
export async function deleteH4QuestEvent(eventId: string, expectedVersion: string, reason: string) {
  return h4CommandRequest(`/quest-events/events/${encodeURIComponent(eventId)}`, {
    method: "DELETE", body: JSON.stringify({ expectedVersion, reason }),
  }, `删除既有活动 · ${eventId}`);
}

// 5676c145: supported IDs, independent of the seven existing legal gameplay kinds.
const H4_SUPPORTED_EVENT_CODES = new Set([
  "evt-pro-upgrade-7d", "evt-refer-5-get-pro", "evt-weekend-double-nex", "evt-regional-pk",
  "evt-spring-spin", "evt-reinvest-bonus", "evt-onboarding-7d", "evt-black-friday", "evt-anniversary-spin",
]);

type H4EventCreateCandidate = { id: string; occupied: boolean };

export async function fetchH4EventCreateCandidates(): Promise<H4EventCreateCandidate[]> {
  const result = await growthRequest<{ candidates: H4EventCreateCandidate[] }>("/quest-events/events/create-candidates");
  const candidates = result?.candidates;
  if (!Array.isArray(candidates) || candidates.length !== H4_SUPPORTED_EVENT_CODES.size
    || candidates.some(row => !row || !H4_SUPPORTED_EVENT_CODES.has(row.id) || typeof row.occupied !== "boolean")
    || new Set(candidates.map(row => row.id)).size !== candidates.length) {
    throw new Error("活动编号读取失败");
  }
  return candidates;
}

export async function createH4QuestEvent(event: Record<string, any>, reason: string) {
  if (!H4_SUPPORTED_EVENT_CODES.has(String(event.id ?? "").trim())) throw new Error("EVENT_CODE_UNSUPPORTED");
  return h4CommandRequest(
    "/quest-events/events",
    { method: "POST", body: JSON.stringify({ ...event, reason, operator: currentAdminOperator() }) },
    `新建既有活动 · ${event.id}`,
  );
}

export async function createH4WheelTier(tier: Record<string, any>, expectedSignature: string, reason: string) {
  return h4CommandRequest(
    "/quest-events/wheel-tiers",
    { method: "POST", body: JSON.stringify({ ...tier, expectedSignature, reason, operator: currentAdminOperator() }) },
    `新建转盘奖项 · ${tier.tierName}`,
  );
}

export async function updateH4WheelProbabilities(
  probabilities: Record<string, number>,
  expectedSignature: string,
  reason: string,
) {
  return h4CommandRequest(
    "/quest-events/wheel-tiers/probabilities",
    { method: "PATCH", body: JSON.stringify({ probabilities, expectedSignature, reason, operator: currentAdminOperator() }) },
    "调整转盘奖项概率",
  );
}

export async function updateH4WheelTier(
  tierName: string,
  tier: Record<string, any>,
  expectedSignature: string,
  reason: string,
) {
  return h4CommandRequest(
    `/quest-events/wheel-tiers/${encodeURIComponent(tierName)}`,
    { method: "PATCH", body: JSON.stringify({ ...tier, expectedSignature, reason, operator: currentAdminOperator() }) },
    `编辑转盘奖项 · ${tierName}`,
  );
}

export async function deleteH4WheelTier(tierName: string, expectedSignature: string, reason: string) {
  return h4CommandRequest(
    `/quest-events/wheel-tiers/${encodeURIComponent(tierName)}`,
    {
      method: "DELETE",
      body: commandBody("delete", "delete", reason, currentAdminOperator(), expectedSignature),
    },
    `删除转盘奖项 · ${tierName}`,
  );
}

export async function createH4WheelGuard(guard: Record<string, any>, reason: string) {
  return h4CommandRequest(
    "/quest-events/wheel-guards",
    { method: "POST", body: JSON.stringify({ ...guard, reason, operator: currentAdminOperator() }) },
    `新建转盘护栏 · ${guard.guardLabel}`,
  );
}

export async function updateH4WheelGuard(
  guardKey: string,
  value: string,
  expectedValue: string,
  reason: string,
) {
  return h4CommandRequest(
    `/quest-events/wheel-guards/${encodeURIComponent(guardKey)}`,
    {
      method: "PATCH",
      body: commandBody(guardKey, value, reason, currentAdminOperator(), expectedValue),
    },
    `转盘安全限制 · ${guardKey}`,
  );
}
