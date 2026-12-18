import { parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { parseCustomerPhoneFields, readMaskedCustomerPhone, type CustomerPhoneFields } from "./customer-phone";
import { displayAdminReadError, formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import { explicitRejectionCode } from "@/lib/admin/explicit-rejection";
import type { M4FaqCommand } from "./m4-faq-command";
import { m4FaqCommandOrigin } from "./m4-faq-command";
import type { M5Command } from "./m5-command";
import type { SupportImTool } from "./support-im";
import { readSupportImPair } from "./support-im-pair";
import { formatBusinessTimeFull, parseBusinessTime } from "@/lib/admin/business-time";
import { compareM3Messages } from "./m3-message-order";
import { currentAdminOperator } from "@/lib/admin/current-operator";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import { supportWireId, supportRequest, supportObject, parseSupportCount, supportClient, SupportClientError, parseSupportSessionHolder, parseSupportEffectiveLanguage, parseSupportApiEnvelope, readSupportResponseText } from "@/lib/admin/m-support-client";
import type { OpsSku, PurchaseGate } from "@/lib/admin/platform-types";
import { skuBaseRateText } from "@/lib/admin/operator-copy";
import { useAdminAuth, type AdminSession } from "@/lib/store/admin-auth";
import { adminAuthActivityAllowed, adminAuthLifecycleEpoch } from "@/lib/admin/auth-lifecycle";
import type { User360Profile, UserProfileQuery } from "@/lib/admin/user360-client";
import {
  MContentReadError,
  classifySupportAgentFailure,
  loadWithBoundedAbortRetry,
  parseM1SupportAgentOverview,
  conversationProfilePeople,
  parseSupportWriteIdentities,
  supportRosterAccount,
  supportTransferTarget,
  type SupportTransferTarget,
  parseTicketAssigneeCandidates,
  type M1SupportAgentOverviewPayload,
  type MSupportAgentFailureKind,
  type MTicketAssigneeCandidate,
} from "@/lib/admin/m-support-read-contract";
export type { MTicketAssigneeCandidate } from "@/lib/admin/m-support-read-contract";

import type {
  AdvisorScript,
  CustomerProfile,
  ConversationWriteState,
  SessionCategory,
  SessionConvo,
  SessionMsg,
  SessionReplyTpl,
  SessionType,
  SupportFaq,
  SupportSla,
  SupportTicket,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
} from "@/app/components/domain-views/m-tabs/data";

export type AdminPage<T> = {
  total: number;
  pageNum: number;
  pageSize: number;
  records: T[];
};

export type MAdvisorBindingUser = CustomerPhoneFields & {
  userId: number;
  userNo: string;
  nickname: string;
  robot?: boolean;
};

function assertAdvisorBindingUser(value: unknown): MAdvisorBindingUser {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("M1_ADVISOR_BINDING_USER_MALFORMED");
  }
  const row = value as Record<string, unknown>;
  const userId = Number(row.userId);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new Error("M1_ADVISOR_BINDING_USER_ID_MISSING");
  }
  return {
    userId,
    userNo: typeof row.userNo === "string" ? row.userNo : "",
    nickname: typeof row.nickname === "string" ? row.nickname : "",
    robot: row.robot === true,
    ...parseCustomerPhoneFields(row),
  };
}

export type ConversationTimeoutPolicy = {
  policyKey: string;
  warnMinutes: number;
  closeMinutes: number;
  /** B15 无人发言自动结束；null = the backend does not return the field yet. */
  sessionEndMinutes: number | null;
  version: number;
  updatedBy?: string;
  reason?: string;
  updatedAt?: string;
};

type SupportTicketView = {
  id?: number;
  ticketNo?: string;
  sourceConversationNo?: string;
  contentRestricted?: boolean;
  userId?: number;
  category?: string;
  priority?: string;
  status?: string;
  title?: string;
  lastMessage?: string;
  assignedAdminId?: number;
  assignedAdminName?: string;
  userUnreadCount?: number;
  opsUnreadCount?: number;
  messageCount?: number;
  lastMessageAt?: string;
  closedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  archived?: boolean;
  archivedAt?: string;
  version?: number;
  userExists?: boolean;
};

type SupportTicketMessageView = {
  id?: number;
  ticketNo?: string;
  senderType?: string;
  senderName?: string;
  content?: string;
  createdAt?: string;
};

type SupportTicketDetail = {
  ticket?: SupportTicketView;
  messages?: SupportTicketMessageView[];
  slaTarget?: {
    ruleVersion?: number;
    firstResponseMins?: number;
    resolutionHours?: number;
    queue?: string;
    escalation?: string;
    firstResponseDeadlineAt?: string;
    resolutionDeadlineAt?: string;
    firstResponseAt?: string;
    resolvedAt?: string;
    firstResponseOverdue?: boolean;
    resolutionOverdue?: boolean;
    evaluatedAt?: string;
  };
};

type ContentConversationView = {
  archived?: boolean;
  id?: number;
  conversationNo?: string;
  userId?: number;
  customerId?: number;
  assignmentId?: number | string | null;
  ownerAdminId?: number | null;
  conversationType?: string;
  status?: string;
  ownerAgentId?: string | null;
  ownerAgentName?: string;
  ownerAgentIdentity?: AdminIdentity | null;
  unreadCount?: number;
  pendingReplyCount?: number | null;
  pendingReplySince?: string | null;
  lastHumanMessageAt?: string | null;
  customerNickname?: string | null;
  customerAvatarRef?: string | null;
  lastMessage?: string;
  lastPublicMessageId?: number | null;
  lastMessageKind?: string | null;
  lastMessageAt?: string;
  transferFromAgentId?: string;
  transferFromAgentName?: string;
  transferToType?: string | null;
  transferToId?: string;
  transferToName?: string;
  transferReason?: string;
  transferredAt?: string;
  updatedAt?: string;
  version?: number;
  holder?: unknown;
  robot?: boolean;
};

type ContentConversationMessageView = {
  senderId?: number;
  senderIdentity?: unknown;
  authorConfidence?: "VERIFIED" | "UNKNOWN";
  senderAvatar?: { assetId: string; version: number };
  skuId?: string;
  skuName?: string;
  linkTarget?: { type: "HOME" | "WALLET" | "SUPPORT"; params: Record<string, never> };
  targetAvailability?: "AVAILABLE" | "UNAVAILABLE";
  id?: number;
  conversationNo?: string;
  senderType?: string;
  senderName?: string;
  content?: string;
  kind?: string;
  attachmentId?: string;
  intent?: string;
  strongReminder?: boolean;
  replyTargets?: Array<{ conversationNo: string; throughMessageId: number }>;
  receiptStatus?: string;
  createdAt?: string;
  senderRole?: string | null;
  origin?: string | null;
};

// 后端 ConversationCustomerProfile record 的镜像(跨域聚合客户档案,只读快照)。
type ConversationCustomerProfile = CustomerPhoneFields & {
  uid?: string;
  nickname?: string;
  phone?: string;
  vlevel?: string;
  systemTags?: string[];
  customTags?: string[];
  risk?: string;
  riskNote?: string;
  recharge?: string;
  withdraw?: string;
  balance?: string;
  tickets?: number;
  device?: string;
  hashrate?: string;
  region?: string;
  joined?: string;
  lastActive?: string;
  ledger?: Array<{ label?: string; when?: string; amount?: string; up?: boolean; pending?: boolean }>;
  notes?: Array<{ id?: string; ts?: number; author?: string; authorIdentity?: unknown; text?: string }>;
  groups?: Record<string, unknown>;
  robot?: boolean;
};

type ContentConversationDetail = {
  conversation?: ContentConversationView;
  messages?: ContentConversationMessageView[];
  historyTruncated?: boolean;
  customerProfile?: ConversationCustomerProfile;
  writeState?: ConversationWriteState | null;
};

type SupportFaqView = {
  id?: string;
  category?: string;
  question?: string;
  answer?: string;
  status?: string;
  surface?: string;
  language?: string;
  sortOrder?: number;
  version?: number;
  updatedAt?: string;
  translations?: Record<string, { question: string; answer: string }>;
};

type SupportSlaView = {
  category?: string;
  firstResponseMins?: number;
  resolutionHours?: number;
  queue?: string;
  escalation?: string;
  version?: number;
  updatedAt?: string;
};

type SupportKnowledgeOverview = {
  faqs?: SupportFaqView[];
  sla?: SupportSlaView[];
  categories?: string[];
  surfaces?: string[];
  statuses?: string[];
  queues?: string[];
  escalations?: string[];
  sources?: string[];
  faqLastModifiedBy?: Record<string, string | null> | null;
  faqLastModifiedByIdentity?: Record<string, AdminIdentity | null | undefined> | null;
};

const SLA_CATEGORIES = ["account", "withdrawal", "deposit", "hardware", "earnings", "genesis", "technical", "other"] as const;

function assertSupportFaq(value: unknown): asserts value is SupportFaqView {
  const faq = value as SupportFaqView | null;
  if (!faq || typeof faq !== "object" || Array.isArray(faq)
    || typeof faq.id !== "string" || !faq.id.trim()
    || typeof faq.question !== "string" || !faq.question.trim()
    || typeof faq.answer !== "string" || !faq.answer.trim()
    || typeof faq.category !== "string" || typeof faq.surface !== "string"
    || !["zh-CN", "en-US", "vi-VN", "id", "ms", "fil", "ru", "kk", "uz"].includes(faq.language ?? "")
    || !["PUBLISHED", "DRAFT"].includes(faq.status?.toUpperCase() ?? "")
    || !Number.isSafeInteger(faq.sortOrder) || Number(faq.sortOrder) < 0 || Number(faq.sortOrder) > 999999
    || !Number.isSafeInteger(faq.version) || Number(faq.version) < 1
    || typeof faq.updatedAt !== "string" || !Number.isFinite(parseBusinessTime(faq.updatedAt))) {
    throw new Error("M4_KNOWLEDGE_OVERVIEW_MALFORMED");
  }
  if (faq.translations !== undefined && (!faq.translations || typeof faq.translations !== "object" || Array.isArray(faq.translations)
    || Object.entries(faq.translations).some(([code, text]) => !["id", "ms", "fil", "ru", "kk", "uz"].includes(code)
      || !text || typeof text.question !== "string" || !text.question.trim() || typeof text.answer !== "string" || !text.answer.trim()))) {
    throw new Error("M4_KNOWLEDGE_OVERVIEW_MALFORMED");
  }
}

function assertSupportKnowledgeOverview(value: unknown): SupportKnowledgeOverview {
  const malformed = () => {
    throw new Error("M4_KNOWLEDGE_OVERVIEW_MALFORMED");
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) malformed();
  const overview = value as SupportKnowledgeOverview;
  if (overview.faqLastModifiedBy != null && (typeof overview.faqLastModifiedBy !== "object"
    || Array.isArray(overview.faqLastModifiedBy)
    || Object.values(overview.faqLastModifiedBy).some(name => name !== null && typeof name !== "string"))) malformed();
  const identities = overview.faqLastModifiedByIdentity;
  if (identities != null) {
    if (typeof identities !== "object" || Array.isArray(identities)) malformed();
    for (const id of Object.keys(identities)) identities[id] = parseAdminIdentity(identities[id]);
  }
  const arrays = [
    overview.faqs,
    overview.sla,
    overview.categories,
    overview.surfaces,
    overview.statuses,
    overview.queues,
    overview.escalations,
    overview.sources,
  ];
  if (!arrays.every(Array.isArray)) malformed();
  const faqs = overview.faqs as SupportFaqView[];
  const sla = overview.sla as SupportSlaView[];
  faqs.forEach(assertSupportFaq);
  if (new Set(faqs.map((faq) => faq.id)).size !== faqs.length) {
    throw new Error("M4_KNOWLEDGE_FAQ_ID_COLLISION");
  }
  if (!sla.every((row) =>
    typeof row.category === "string"
    && Number.isSafeInteger(row.firstResponseMins) && Number(row.firstResponseMins) > 0
    && Number.isSafeInteger(row.resolutionHours) && Number(row.resolutionHours) > 0
    && typeof row.queue === "string" && row.queue.trim().length > 0
    && typeof row.escalation === "string" && row.escalation.trim().length > 0
    && Number.isSafeInteger(row.version) && Number(row.version) >= 1
    && typeof row.updatedAt === "string" && !Number.isNaN(Date.parse(row.updatedAt))
  )) malformed();
  if (new Set(sla.map((row) => row.category)).size !== sla.length
    || !SLA_CATEGORIES.every((category) => sla.some((row) => row.category === category))) malformed();
  return overview;
}

type SessionCategoryView = {
  type?: string;
  name?: string;
  roleKey?: string;
  enabled?: boolean;
  managedBy?: string;
  readOnly?: boolean;
};

type SessionAdvisorPolicyView = {
  enabled?: boolean;
  delayMs?: number;
  cooldownHours?: number;
  maxPerSession?: number;
  audience?: string;
};

type SessionWorkbenchPolicyView = {
  timeoutFallback?: boolean;
};

type SessionScriptView = {
  id?: string;
  scriptGroup?: string;
  text?: string;
  ctaPath?: string;
  status?: string;
  audience?: string;
  updatedAt?: string;
};

type SessionReplyTemplateView = {
  id?: string;
  type?: string;
  text?: string;
  status?: string;
  updatedAt?: string;
};

type SessionTemplateOverview = {
  categories?: SessionCategoryView[];
  advisorPolicy?: SessionAdvisorPolicyView;
  workbenchPolicy?: SessionWorkbenchPolicyView;
  audienceOptions?: string[];
  segmentFields?: Record<string, unknown>[];
  scripts?: SessionScriptView[];
  replyTemplates?: SessionReplyTemplateView[];
};

type SupportAgentOverview = M1SupportAgentOverviewPayload;

type SupportAgentPageView = {
  total?: number;
  pageNum?: number;
  pageSize?: number;
  records?: Record<string, unknown>[];
  advisorAssignments?: Record<string, unknown>[];
};

type SupportWorkbenchPurchaseGate = {
  rankMin?: number | null;
  activeDirectMin?: number | null;
  teamComputePointsMin?: number | null;
  mode?: "all" | "either" | null;
  quotaCap?: number | null;
  quotaSold?: number | null;
  quotaPeriod?: "month" | "lifetime" | null;
  enforce?: boolean | null;
};

type SupportWorkbenchSkuView = {
  skuId?: string;
  name?: string;
  tier?: string | null;
  tagline?: string | null;
  badge?: string | null;
  gpu?: string | null;
  vram?: string | null;
  hashRate?: string | null;
  power?: string | null;
  datacenter?: string | null;
  price?: number | string | null;
  dailyEarn?: number | string | null;
  dailyEarnNex?: number | string | null;
  monthlyTargetUsdt?: number | string | null;
  monthlyTargetBandPct?: number | string | null;
  derivedDailyEarnUsdt?: number | string | null;
  derivedShareYieldMinPct?: number | string | null;
  derivedShareYieldMaxPct?: number | string | null;
  shareYieldMin?: number | string | null;
  shareYieldMax?: number | string | null;
  baseRate?: string | null;
  sold?: number | null;
  stock?: string | null;
  aiImageGenPerMin?: number | null;
  aiLlmTokensPerSec?: number | null;
  aiVideoMinPerHour?: number | null;
  aiFineTuneMins?: number | null;
  aiUnlocks?: string | null;
  features?: string[] | null;
  generation?: number | null;
  lifecycle?: string | null;
  supersededBy?: string | null;
  tradeinDiscount?: number | string | null;
  unlockPhase?: string | null;
  purchaseGate?: SupportWorkbenchPurchaseGate | null;
  imageAssetId?: string | null;
  imageObjectKey?: string | null;
  imagePreviewUrl?: string | null;
  tag?: string | null;
  status?: string | null;
};

export type MLoadConfig = {
  version: number;
  autoBalance: boolean;
  defaultCap: number;
  burstCap: number;
  warnPct: number;
  quietHourBalance: boolean;
  overflowQueue: string;
};

export type MAgentState = Record<string, { cap: number | null; busy: boolean }>;

export type MSupportServiceType = "support" | "advisor";

export type MSupportAgent = {
  id: string;
  adminId: number;
  name: string;
  email: string;
  /** 登录账号（用户名）。名册接口还没返回时为空（后端待办 B309），页面只在有值时显示。 */
  agentAccount?: string;
  nameIdentity?: AdminIdentity | null;
  adminRole: string;
  status: string;
  seatType: "MANAGER" | "DEDICATED" | "GENERAL";
  position: string;
  serviceTypes: MSupportServiceType[];
  tags: string[];
  /** null 表示不限（自动分配不看名下客户数）。 */
  maxConcurrent: number | null;
  enabled: boolean;
  assignmentEligible: boolean;
  transferable: boolean;
  busy: boolean;
  assignedUserCount: number;
  avatarAssetId?: string;
  avatarVersion?: number;
  imTool: SupportImTool | null;
  imLink: string | null;
  imEditable: boolean;
  version: number;
  updatedAt?: string;
};

export type MAdvisorAssignment = {
  id: number;
  agentAdminId: number;
  userId: number;
  userNo: string;
  nickname: string;
  status: string;
  startsAt?: string;
  endsAt?: string;
  operator?: string;
  reason?: string;
  updatedAt?: string;
  robot?: boolean;
};

export type MSupportAgentPage = AdminPage<MSupportAgent> & {
  advisorAssignments: MAdvisorAssignment[];
};

export type MContentData = {
  faqLastModifiedByIdentity?: SupportKnowledgeOverview["faqLastModifiedByIdentity"];
  tickets: SupportTicket[];
  conversations: SessionConvo[];
  inbox?: InboxSnapshot;
  faqs: SupportFaq[];
  faqLastModifiedBy?: Record<string, string | null> | null;
  sla: SupportSla[];
  loadConfig: MLoadConfig;
  agentState: MAgentState;
  supportAgents: MSupportAgent[];
  supportAgentsAvailable: boolean;
  supportAgentsError: MSupportAgentFailureKind;
  supportAgentsReadError?: string;
  ticketAssigneeCandidates: MTicketAssigneeCandidate[];
  ticketAssigneeCandidatesAvailable: boolean;
  advisorAssignments: MAdvisorAssignment[];
  categories: SessionCategory[];
  advisorPolicy: {
    enabled: string;
    delayMs: number;
    cooldownHours: number;
    maxPerSession: number;
    audience: string;
  };
  workbenchPolicy: {
    timeoutFallback: string;
  };
  audienceOptions: string[];
  segmentFields: Record<string, unknown>[];
  scripts: AdvisorScript[];
  scriptAudience: Record<string, string>;
  replyTemplates: SessionReplyTpl[];
  transferTargets: SupportTransferTarget[];
  loadConfigAvailable: boolean;
  ticketsAvailable: boolean;
  conversationsAvailable: boolean;
  conversationsError?: string;
  conversationsDenied?: boolean;
  conversationsFailure?: "permission" | "malformed" | "unavailable";
  knowledgeAvailable: boolean;
  knowledgeReadAt?: number;
  knowledgeError?: string;
  sessionTemplatesAvailable: boolean;
  sessionTemplatesReadAt?: number;
  loadWarnings: string[];
};

export type MLoadConfigWrite = Omit<MLoadConfig, "version"> & {
  expectedVersion: number;
  agentState: Record<string, { cap: number | null; busy?: boolean; expectedProfileVersion?: number }>;
};

const CATEGORY_LABEL: Record<string, string> = {
  advisor: "专属客服服务",
  support: "普通客服",
  ai: "Nova 智能问答（已下线）",
};

const MANAGED_BY: Record<string, string> = {
  advisor: "增长 / 客服坐席",
  support: "客服坐席",
  ai: "已下线，用户看不到；只剩历史会话",
};

function idempotencyKey() {
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function supportWorkbenchQueryString(query: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value === undefined || value === "") return;
    params.set(key, String(value));
  });
  const text = params.toString();
  return text ? `?${text}` : "";
}

export const CONTENT_API_TIMEOUT_MS = 8_000;

export function explicitMContentRejectionCode(error: unknown): string | undefined {
  if (!(error instanceof MContentReadError)) return;
  // Some content responses carry the business status in an HTTP 200 envelope.
  return explicitRejectionCode(error.status === 200 ? { ...error, status: error.apiCode } : error);
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (init?.method && init.method !== "GET" && !headers.has("Idempotency-Key")) headers.set("Idempotency-Key", idempotencyKey());
  const match=init?.method==='POST' && /^\/conversations(?:\/([^/?]+)\/(replies|read))?$/.exec(path);
  if(match){
    const { adminConversationCommand }=await import('./admin-conversation-realtime');
    const pending=adminConversationCommand(match[2]==='read'?'read':match[2]==='replies'?'reply':'create',match[1]?decodeURIComponent(match[1]):undefined,
      typeof init.body==='string'?JSON.parse(init.body):{},headers.get('Idempotency-Key')??undefined,init.signal??undefined);
    if(pending){const result=await pending;return parseSupportWriteIdentities(parseSupportApiEnvelope<T>(result.code===0?200:result.code,JSON.stringify(result),false));}
  }
  const controller = new AbortController();
  const upstreamSignal = init?.signal;
  let timedOut = false;
  const forwardAbort = () => controller.abort(upstreamSignal?.reason);
  if (upstreamSignal?.aborted) forwardAbort();
  else upstreamSignal?.addEventListener("abort", forwardAbort, { once: true });
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, CONTENT_API_TIMEOUT_MS);
  let res: Response;
  let text: string;
  try {
    res = await fetch(`/api/admin/content${path}`, {
      ...init,
      headers,
      cache: "no-store",
      signal: controller.signal,
    });
    text = await readSupportResponseText(res);
  } catch (error) {
    if (timedOut) throw new Error("CONTENT_API_TIMEOUT");
    throw error;
  } finally {
    clearTimeout(timeout);
    upstreamSignal?.removeEventListener("abort", forwardAbort);
  }
  const method = (init?.method ?? "GET").toUpperCase();
  try {
    const data = parseSupportApiEnvelope<T>(res.status, text, method === "GET");
    return method !== "GET" && path.startsWith("/conversations") ? parseSupportWriteIdentities(data) : data;
  } catch (error) {
    if (error instanceof MContentReadError) {
      throw new MContentReadError(
        error.status,
        error.apiCode,
        error.backendMessage,
        formatAdminApiError(error.backendMessage, `CONTENT_API_${error.status}`),
      );
    }
    throw error;
  }
}

export type MContentWriteRequest = {
  path: string;
  method: "POST" | "PATCH" | "DELETE";
  body: string;
};

export function sendMContentWriteRequest<T>(request: MContentWriteRequest, commandKey: string): Promise<T> {
  return apiRequest<T>(request.path, {
    method: request.method,
    headers: { "Idempotency-Key": commandKey },
    body: request.body,
  });
}

export async function replayMContentWriteRequest(request: MContentWriteRequest, commandKey: string) {
  const result = await sendMContentWriteRequest<unknown>(request, commandKey);
  const ticket = request.method === "POST" && /^\/conversations\/([^/]+)\/ticket$/.exec(request.path);
  return ticket ? readMConversationTicketResult(result, decodeURIComponent(ticket[1])) : result;
}

export function parseMConversationTimeoutPolicy(value: unknown): ConversationTimeoutPolicy {
  const row = supportObject(value, "timeout.policy"), warnMinutes = parseSupportCount(row.warnMinutes, "warn"), closeMinutes = parseSupportCount(row.closeMinutes, "close");
  const sessionEndMinutes = row.sessionEndMinutes == null ? null : parseSupportCount(row.sessionEndMinutes, "sessionEnd");
  if (typeof row.policyKey !== "string" || !row.policyKey.trim() || warnMinutes < 1 || warnMinutes > 30 || closeMinutes <= warnMinutes || closeMinutes > 120 || sessionEndMinutes !== null && (sessionEndMinutes < 2 || sessionEndMinutes > 120)) throw new Error("SUPPORT_CONTRACT_MALFORMED");
  return { policyKey: row.policyKey, warnMinutes, closeMinutes, sessionEndMinutes, version: parseSupportCount(row.version, "version"), updatedBy: typeof row.updatedBy === "string" ? row.updatedBy : undefined, reason: typeof row.reason === "string" ? row.reason : undefined, updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : undefined };
}

export function fetchMConversationTimeoutPolicy() {
  return supportRequest("/conversations/timeout-policy", parseMConversationTimeoutPolicy);
}

export function updateMConversationTimeoutPolicy(
  policy: ConversationTimeoutPolicy,
  input: { warnMinutes: number; closeMinutes: number; sessionEndMinutes?: number; reason: string },
  stableIdempotencyKey?: string,
  operator = currentAdminOperator(),
) {
  return supportRequest("/conversations/timeout-policy", parseMConversationTimeoutPolicy, {
    method: "PUT",
    headers: stableIdempotencyKey ? { "Idempotency-Key": stableIdempotencyKey } : undefined,
    body: JSON.stringify({
      warnMinutes: input.warnMinutes,
      closeMinutes: input.closeMinutes,
      sessionEndMinutes: input.sessionEndMinutes,
      expectedVersion: policy.version,
      operator,
      reason: input.reason,
    }),
  });
}

function withReason<T extends Record<string, unknown>>(body: T, reason: string) {
  return { ...body, operator: currentAdminOperator(), reason };
}

function upper(value: string | undefined, fallback: string) {
  return (value || fallback).trim().toUpperCase();
}

function str(value: unknown, fallback = "") {
  return typeof value === "string" ? value : value == null ? fallback : String(value);
}

function num(value: unknown, fallback = 0) {
  if (typeof value === "number") return value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(value: unknown, fallback = false) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return ["1", "true", "on", "enabled"].includes(value.toLowerCase());
  if (typeof value === "number") return value !== 0;
  return fallback;
}

function optionalNum(value: unknown) {
  if (value === null || value === undefined || value === "") return undefined;
  const parsed = num(value, Number.NaN);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function adaptPurchaseGate(gate: SupportWorkbenchPurchaseGate | null | undefined): PurchaseGate | undefined {
  if (!gate) return undefined;
  const purchaseGate: PurchaseGate = {
    rankMin: gate.rankMin ?? 0,
    activeDirectMin: gate.activeDirectMin ?? 0,
    teamComputePointsMin: gate.teamComputePointsMin ?? 0,
    mode: gate.mode === "either" ? "either" : "all",
    quotaCap: gate.quotaCap ?? undefined,
    quotaSold: gate.quotaSold ?? undefined,
    quotaPeriod: gate.quotaPeriod === "month" ? "month" : "lifetime",
    enforce: gate.enforce !== false,
  };
  const hasValue =
    (purchaseGate.rankMin ?? 0) > 0 ||
    (purchaseGate.activeDirectMin ?? 0) > 0 ||
    (purchaseGate.teamComputePointsMin ?? 0) > 0 ||
    purchaseGate.quotaCap != null;
  return hasValue ? purchaseGate : undefined;
}

function adaptSupportWorkbenchSku(sku: SupportWorkbenchSkuView): OpsSku {
  const mapped: OpsSku = {
    id: str(sku.skuId),
    name: str(sku.name, str(sku.skuId, "未命名 SKU")),
    tier: str(sku.tier, "Entry"),
    tagline: sku.tagline ?? undefined,
    badge: sku.badge ?? undefined,
    gpu: sku.gpu ?? undefined,
    vram: sku.vram ?? undefined,
    hashRate: sku.hashRate ?? undefined,
    power: sku.power ?? undefined,
    datacenter: sku.datacenter ?? undefined,
    price: num(sku.price),
    dailyEarn: num(sku.derivedDailyEarnUsdt ?? sku.dailyEarn),
    dailyEarnNEX: num(sku.dailyEarnNex),
    monthlyTargetUsdt: optionalNum(sku.monthlyTargetUsdt),
    monthlyTargetBandPct: optionalNum(sku.monthlyTargetBandPct),
    derivedDailyEarnUsdt: optionalNum(sku.derivedDailyEarnUsdt),
    derivedShareYieldMinPct: optionalNum(sku.derivedShareYieldMinPct),
    derivedShareYieldMaxPct: optionalNum(sku.derivedShareYieldMaxPct),
    shareYieldMin: optionalNum(sku.derivedShareYieldMinPct ?? sku.shareYieldMin),
    shareYieldMax: optionalNum(sku.derivedShareYieldMaxPct ?? sku.shareYieldMax),
    baseRate: sku.baseRate ?? undefined,
    sold: sku.sold ?? undefined,
    stock: sku.stock ?? "0",
    aiImageGenPerMin: sku.aiImageGenPerMin ?? undefined,
    aiLlmTokensPerSec: sku.aiLlmTokensPerSec ?? undefined,
    aiVideoMinPerHour: sku.aiVideoMinPerHour ?? undefined,
    aiFineTuneMins: sku.aiFineTuneMins ?? undefined,
    aiUnlocks: sku.aiUnlocks ?? undefined,
    features: sku.features ?? undefined,
    generation: sku.generation ?? undefined,
    lifecycle: sku.lifecycle ?? undefined,
    supersededBy: sku.supersededBy ?? undefined,
    tradeinDiscount: optionalNum(sku.tradeinDiscount),
    unlock: str(sku.unlockPhase),
    purchaseGate: adaptPurchaseGate(sku.purchaseGate),
    imageAssetId: sku.imageAssetId ?? undefined,
    imageObjectKey: sku.imageObjectKey ?? undefined,
    imagePreviewUrl: sku.imagePreviewUrl ?? undefined,
    tag: str(sku.tag),
    status: str(sku.status, "pending"),
  };
  return { ...mapped, baseRate: skuBaseRateText(mapped) };
}

function requireLoadRaw(raw: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!raw || typeof raw !== "object") {
    throw new Error("M_LOAD_CONFIG_BACKEND_RESPONSE_MISSING");
  }
  const nested = raw.loadConfig;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    return nested as Record<string, unknown>;
  }
  return raw;
}

function loadNumber(raw: Record<string, unknown>, field: keyof MLoadConfig): number {
  const parsed = Number(raw[field]);
  if (!Number.isFinite(parsed)) {
    throw new Error(`M_LOAD_CONFIG_FIELD_MISSING:${String(field)}`);
  }
  return parsed;
}

function loadBoolean(raw: Record<string, unknown>, field: keyof MLoadConfig): boolean {
  const value = raw[field];
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["1", "true", "on", "enabled"].includes(normalized)) return true;
    if (["0", "false", "off", "disabled"].includes(normalized)) return false;
  }
  throw new Error(`M_LOAD_CONFIG_FIELD_MISSING:${String(field)}`);
}

function loadText(raw: Record<string, unknown>, field: keyof MLoadConfig): string {
  if (!(field in raw) || raw[field] == null) {
    throw new Error(`M_LOAD_CONFIG_FIELD_MISSING:${String(field)}`);
  }
  return str(raw[field]).trim();
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function asStringArray(value: unknown): string[] {
  return asArray<unknown>(value).map((item) => str(item).trim()).filter(Boolean);
}

function requireSessionTemplateOverview(value: unknown): SessionTemplateOverview {
  const invalid = () => {
    throw new Error("M5_SESSION_TEMPLATE_PROTOCOL_INVALID");
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  const overview = value as SessionTemplateOverview;
  if (!Array.isArray(overview.categories)
    || !overview.advisorPolicy || typeof overview.advisorPolicy !== "object"
    || !overview.workbenchPolicy || typeof overview.workbenchPolicy !== "object"
    || !Array.isArray(overview.audienceOptions)
    || !Array.isArray(overview.segmentFields)
    || !Array.isArray(overview.scripts)
    || !Array.isArray(overview.replyTemplates)) {
    invalid();
  }

  const categories = overview.categories ?? [];
  const categoryTypes = new Set(categories.map((row) => row.type));
  if (categories.length !== 3
    || categoryTypes.size !== 3
    || !["advisor", "support", "ai"].every((type) => categoryTypes.has(type))
    || categories.some((row) => !row.name?.trim()
      || !row.roleKey?.trim()
      || !row.managedBy?.trim()
      || typeof row.enabled !== "boolean"
      || typeof row.readOnly !== "boolean")
    || categories.some((row) => row.type === "ai" || row.type === "support" ? row.readOnly !== true : row.readOnly !== false)) {
    invalid();
  }

  const audienceOptions = overview.audienceOptions ?? [];
  if (audienceOptions.length === 0
    || audienceOptions.some((item) => typeof item !== "string" || !item.trim())
    || new Set(audienceOptions).size !== audienceOptions.length) {
    invalid();
  }
  const advisorPolicy = overview.advisorPolicy ?? {};
  if (typeof advisorPolicy.enabled !== "boolean"
    || !Number.isSafeInteger(advisorPolicy.delayMs) || (advisorPolicy.delayMs ?? -1) < 0
    || !Number.isSafeInteger(advisorPolicy.cooldownHours) || (advisorPolicy.cooldownHours ?? 0) < 1
    || !Number.isSafeInteger(advisorPolicy.maxPerSession) || (advisorPolicy.maxPerSession ?? -1) < 0
    || typeof advisorPolicy.audience !== "string"
    || !audienceOptions.includes(advisorPolicy.audience)) {
    invalid();
  }
  if (typeof overview.workbenchPolicy?.timeoutFallback !== "boolean") invalid();

  const statuses = new Set(["draft", "published", "archived"]);
  const scripts = overview.scripts ?? [];
  if (new Set(scripts.map((row) => row.id)).size !== scripts.length
    || scripts.some((row) => !row.id?.trim()
      || !row.scriptGroup?.trim()
      || !row.text?.trim()
      || typeof row.ctaPath !== "string"
      || !statuses.has(row.status ?? "")
      || !audienceOptions.includes(row.audience ?? ""))) {
    invalid();
  }
  const replyTemplates = overview.replyTemplates ?? [];
  if (new Set(replyTemplates.map((row) => row.id)).size !== replyTemplates.length
    || replyTemplates.some((row) => !row.id?.trim()
      || !["advisor", "support"].includes(row.type ?? "")
      || !row.text?.trim()
      || !statuses.has(row.status ?? ""))) {
    invalid();
  }
  return overview;
}

function asTs(value: string | undefined, fallback = Date.now()) {
  if (!value) return fallback;
  const ts = parseBusinessTime(value);
  return Number.isFinite(ts) ? ts : fallback;
}

function asDate(value: string | undefined) {
  if (!value) return new Date().toISOString().slice(0, 10);
  const ts = new Date(value);
  return Number.isFinite(ts.getTime()) ? ts.toISOString().slice(0, 10) : value.slice(0, 10);
}

function ticketStatus(value: string | undefined): SupportTicketStatus {
  const v = upper(value, "OPEN");
  if (v === "IN_PROGRESS") return "in_progress";
  if (v === "PENDING_USER") return "pending_user";
  if (v === "RESOLVED") return "resolved";
  if (v === "CLOSED") return "closed";
  return "open";
}

export function toBackendTicketStatus(value: SupportTicketStatus) {
  if (value === "in_progress") return "IN_PROGRESS";
  if (value === "pending_user") return "PENDING_USER";
  return value.toUpperCase();
}

function ticketPriority(value: string | undefined): SupportTicketPriority {
  const v = upper(value, "NORMAL").toLowerCase();
  return ["low", "normal", "high", "urgent"].includes(v) ? (v as SupportTicketPriority) : "normal";
}

export function toBackendTicketPriority(value: SupportTicketPriority) {
  return value.toUpperCase();
}

function ticketCategory(value: string | undefined): SupportTicketCategory {
  const v = (value || "other").toLowerCase();
  return ["account", "withdrawal", "deposit", "hardware", "earnings", "genesis", "technical", "other"].includes(v)
    ? (v as SupportTicketCategory)
    : "other";
}

function faqCategory(value: string | undefined): SupportFaq["category"] {
  const v = (value || "general").toLowerCase();
  return v === "general" ? "general" : ticketCategory(v);
}

function surface(value: string | undefined): SupportFaq["surface"] {
  if (value === "Ticket Create") return "Ticket Create";
  if (value === "Nova") return "Nova";
  return "Help Center";
}

function status(value: string | undefined): "published" | "draft" {
  return (value || "").toLowerCase() === "published" ? "published" : "draft";
}

function templateStatus(value: string | undefined): "published" | "draft" | "archived" {
  const normalized = (value || "").toLowerCase();
  return value === "archived" ? "archived" : normalized === "published" ? "published" : normalized === "archived" ? "archived" : "draft";
}

function conversationStatus(value: string | undefined): SessionConvo["status"] {
  const v = upper(value, "OPEN");
  if (v === "RESOLVED") return "resolved";
  if (v === "CLOSED") return "closed";
  if (v === "TRANSFERRED") return "transferred";
  return "open";
}

type ConversationExpectedStatus = SessionConvo["status"] | "transferred";

export function toBackendConversationStatus(value: ConversationExpectedStatus) {
  return value.toUpperCase();
}

function conversationType(value: string | undefined): SessionConvo["type"] {
  const type = (value || "").toLowerCase();
  return type === "ai" ? "ai" : type === "advisor" ? "advisor" : "support";
}

function roleKey(type: SessionConvo["type"]) {
  return type === "ai" ? "conversations.roleAi" : "conversations.roleAdvisor";
}

// 客户档案适配:detail 场景用后端跨域聚合的真实档案;列表行(只有 ContentConversationView,
// 无 detail)或会话未关联用户时降级为占位档案,待打开 detail 后由真实档案覆盖。
function adaptCustomerProfile(
  detail: ContentConversationDetail | ContentConversationView,
  base: ContentConversationView,
): CustomerProfile {
  const type = conversationType(base.conversationType);
  const backend = "customerProfile" in detail && detail.customerProfile ? detail.customerProfile : undefined;
  const fallbackUid = base.userId ? `U-${String(base.userId).padStart(5, "0")}` : "—";
  if (!backend) {
    // 列表场景 / 会话未关联用户:占位档案(只读辅助,真实数据在打开 detail 时由后端聚合返回)
    return {
      uid: fallbackUid,
      // List rows carry the customer's nickname, so the same person reads the same everywhere (M-2 / M-38).
      nickname: base.customerNickname?.trim() || (fallbackUid === "—" ? "未关联用户" : `用户 ${fallbackUid}`),
      phone: "—",
      vlevel: "—",
      systemTags: [type === "advisor" ? "顾问会话" : "客服会话"],
      customTags: [],
      risk: "中",
      riskNote: "打开会话后显示客户的资金、风险和设备资料。",
      recharge: "—",
      withdraw: "—",
      balance: "—",
      tickets: 0,
      device: "—",
      hashrate: "—",
      region: "—",
      joined: "—",
      lastActive: "刚刚",
      ledger: [],
      notes: [],
      robot: base.robot === true,
    };
  }
  // detail 场景:后端已跨域聚合真实档案,逐字段兜底
  const riskRaw = str(backend.risk);
  const risk: CustomerProfile["risk"] = riskRaw === "高" ? "高" : riskRaw === "低" ? "低" : "中";
  const systemTags = asStringArray(backend.systemTags);
  const customTags = asStringArray(backend.customTags);
  return {
    uid: str(backend.uid, fallbackUid),
    nickname: str(backend.nickname, fallbackUid === "—" ? "未关联用户" : `用户 ${fallbackUid}`),
    ...parseCustomerPhoneFields(backend),
    phone: (Object.hasOwn(backend, "phoneMasked") ? readMaskedCustomerPhone(backend.phoneMasked) : readMaskedCustomerPhone(backend.phone)) ?? "—",
    vlevel: str(backend.vlevel, "—"),
    systemTags: systemTags.length ? systemTags : [type === "advisor" ? "顾问会话" : "客服会话"],
    customTags,
    risk,
    riskNote: str(backend.riskNote, "按客服流程核对"),
    recharge: str(backend.recharge, "—"),
    withdraw: str(backend.withdraw, "—"),
    balance: str(backend.balance, "—"),
    tickets: num(backend.tickets, 0),
    device: str(backend.device, "—"),
    hashrate: str(backend.hashrate, "—"),
    region: str(backend.region, "—"),
    joined: str(backend.joined, "—"),
    lastActive: str(backend.lastActive, "—") || "—",
    ledger: asArray<Record<string, unknown>>(backend.ledger).map((row) => ({
      label: str(row.label),
      when: str(row.when),
      amount: str(row.amount),
      up: typeof row.up === "boolean" ? row.up : undefined,
      pending: typeof row.pending === "boolean" ? row.pending : undefined,
    })),
    groups: backend.groups == null ? undefined : conversationProfilePeople(backend.groups),
    notes: asArray<Record<string, unknown>>(backend.notes).map((row) => ({
      id: str(row.id),
      ts: num(row.ts, Date.now()),
      author: str(row.author),
      authorIdentity: parseAdminIdentity(row.authorIdentity),
      text: str(row.text),
    })),
    robot: backend.robot === true || base.robot === true,
  };
}

function adaptTicket(detail: SupportTicketDetail | SupportTicketView): SupportTicket {
  const base = "ticket" in detail && detail.ticket ? detail.ticket : (detail as SupportTicketView);
  const slaTarget = "ticket" in detail ? detail.slaTarget : undefined;
  const created = asTs(base.createdAt);
  const updated = asTs(base.updatedAt, created);
  const contentRestricted = base.contentRestricted === true;
  const messages = asArray<SupportTicketMessageView>("messages" in detail ? detail.messages : [])
    .filter((message) => !contentRestricted || ["INTERNAL", "SYSTEM"].includes(upper(message.senderType, "")))
    .map((m) => {
    const senderType = upper(m.senderType, "USER");
    return {
      id: typeof m.id === "number" && Number.isSafeInteger(m.id) ? m.id : undefined,
      ts: asTs(m.createdAt, updated),
      author: senderType === "USER"
        ? ("user" as const)
        : senderType === "SYSTEM"
          ? ("system" as const)
          : senderType === "INTERNAL"
            ? ("internal" as const)
            : ("agent" as const),
      agentName: senderType === "USER"
        ? undefined
        : str(m.senderName, senderType === "SYSTEM" ? "系统" : base.assignedAdminName || "客服台"),
      body: str(m.content, ""),
    };
  });
  return {
    id: str(base.ticketNo, `TK-${base.id ?? "UNKNOWN"}`),
    sourceConversationNo: base.sourceConversationNo,
    contentRestricted,
    userId: base.userId,
    userVerified: Boolean(base.userExists),
    subject: contentRestricted ? "私聊内容仅当前专属客服和客服主管可阅" : str(base.title, "未命名工单"),
    category: ticketCategory(base.category),
    status: ticketStatus(base.status),
    priority: ticketPriority(base.priority),
    createdAt: created,
    updatedAt: updated,
    lastReplyAt: asTs(base.lastMessageAt, updated),
    unread: num(base.opsUnreadCount, 0),
    ownerAdminId: base.assignedAdminId,
    owner: str(base.assignedAdminName, "Unassigned"),
    archived: Boolean(base.archived),
    archivedAt: base.archivedAt ? asTs(base.archivedAt) : undefined,
    version: num(base.version, 0),
    slaTarget: {
      ruleVersion: num(slaTarget?.ruleVersion, 0),
      firstResponseMins: num(slaTarget?.firstResponseMins, 0),
      resolutionHours: num(slaTarget?.resolutionHours, 0),
      queue: str(slaTarget?.queue, ""),
      escalation: str(slaTarget?.escalation, ""),
      firstResponseDeadlineAt: asTs(slaTarget?.firstResponseDeadlineAt),
      resolutionDeadlineAt: asTs(slaTarget?.resolutionDeadlineAt),
      firstResponseAt: slaTarget?.firstResponseAt ? asTs(slaTarget.firstResponseAt) : undefined,
      resolvedAt: slaTarget?.resolvedAt ? asTs(slaTarget.resolvedAt) : undefined,
      firstResponseOverdue: Boolean(slaTarget?.firstResponseOverdue),
      resolutionOverdue: Boolean(slaTarget?.resolutionOverdue),
      evaluatedAt: asTs(slaTarget?.evaluatedAt),
    },
    messages,
  };
}

export async function fetchSupportTicketDetail(ticketNo: string, signal?: AbortSignal): Promise<SupportTicket> {
  return adaptTicket(assertSupportTicketDetail(await apiRequest<unknown>(`/tickets/${encodeURIComponent(ticketNo)}`, { signal })));
}

function assertSupportTicketPage(value: unknown): AdminPage<SupportTicketView> {
  if (!value || typeof value !== "object") throw new Error("M2_TICKET_PAGE_MALFORMED");
  const page = value as Partial<AdminPage<SupportTicketView>>;
  if (
    !Array.isArray(page.records)
    || !Number.isSafeInteger(page.total)
    || Number(page.total) < 0
    || !Number.isSafeInteger(page.pageNum)
    || !Number.isSafeInteger(page.pageSize)
  ) {
    throw new Error("M2_TICKET_PAGE_MALFORMED");
  }
  return page as AdminPage<SupportTicketView>;
}

function assertSupportTicketDetail(value: unknown): SupportTicketDetail {
  if (!value || typeof value !== "object") throw new Error("M2_TICKET_DETAIL_MALFORMED");
  const detail = value as SupportTicketDetail;
  const ticket = detail.ticket;
  const slaTarget = detail.slaTarget;
  const allowedStatuses = new Set(["OPEN", "IN_PROGRESS", "PENDING_USER", "RESOLVED", "CLOSED"]);
  const allowedPriorities = new Set(["LOW", "NORMAL", "HIGH", "URGENT"]);
  const allowedCategories = new Set(["ACCOUNT", "WITHDRAWAL", "DEPOSIT", "HARDWARE", "EARNINGS", "GENESIS", "TECHNICAL", "OTHER"]);
  if (
    !ticket
    || typeof ticket.ticketNo !== "string"
    || !ticket.ticketNo.trim()
    || !allowedStatuses.has(upper(ticket.status, ""))
    || !allowedPriorities.has(upper(ticket.priority, ""))
    || !allowedCategories.has(upper(ticket.category, ""))
    || typeof ticket.title !== "string"
    || !Number.isSafeInteger(ticket.version)
    || Number(ticket.version) < 0
    || typeof ticket.userExists !== "boolean"
    || !slaTarget
    || !Number.isSafeInteger(slaTarget.ruleVersion)
    || Number(slaTarget.ruleVersion) < 1
    || !Number.isSafeInteger(slaTarget.firstResponseMins)
    || Number(slaTarget.firstResponseMins) < 1
    || !Number.isSafeInteger(slaTarget.resolutionHours)
    || Number(slaTarget.resolutionHours) < 1
    || typeof slaTarget.queue !== "string"
    || !slaTarget.queue.trim()
    || typeof slaTarget.escalation !== "string"
    || !slaTarget.escalation.trim()
    || typeof slaTarget.firstResponseDeadlineAt !== "string"
    || Number.isNaN(Date.parse(slaTarget.firstResponseDeadlineAt))
    || typeof slaTarget.resolutionDeadlineAt !== "string"
    || Number.isNaN(Date.parse(slaTarget.resolutionDeadlineAt))
    || typeof slaTarget.firstResponseOverdue !== "boolean"
    || typeof slaTarget.resolutionOverdue !== "boolean"
    || typeof slaTarget.evaluatedAt !== "string"
    || Number.isNaN(Date.parse(slaTarget.evaluatedAt))
    || !Array.isArray(detail.messages)
  ) {
    throw new Error("M2_TICKET_DETAIL_MALFORMED");
  }
  const validMessages = detail.messages.every((message) =>
    message
    && typeof message === "object"
    && ["USER", "AGENT", "SYSTEM", "INTERNAL"].includes(upper(message.senderType, ""))
    && typeof message.content === "string"
    && typeof message.createdAt === "string"
    && Boolean(message.createdAt.trim()));
  if (!validMessages) throw new Error("M2_TICKET_DETAIL_MALFORMED");
  return detail;
}

function assertConversationRow(value: unknown): ContentConversationView {
  const row = assertConversationFields(value);
  row.ownerAgentIdentity = parseAdminIdentity(row.ownerAgentIdentity);
  return row;
}

function assertConversationFields(value: unknown): ContentConversationView {
  if (!value || typeof value !== "object") throw new Error("M3_CONVERSATION_DETAIL_INVALID");
  const row = value as ContentConversationView;
  const transferType = typeof row.transferToType === "string" ? row.transferToType.toLowerCase() : null;
  if (
    !Number.isSafeInteger(row.id)
    || typeof row.conversationNo !== "string"
    || !row.conversationNo.trim()
    // The backend advertises AI conversation rows alongside advisor/support.
    // M3 renders them through its existing non-advisor, read/write-safe lane;
    // rejecting one valid AI row must not erase the real inbox.
    || !["ADVISOR", "SUPPORT", "AI"].includes(upper(row.conversationType, ""))
    || !["OPEN", "TRANSFERRED", "RESOLVED", "CLOSED"].includes(upper(row.status, ""))
    || !Number.isSafeInteger(row.unreadCount)
    || Number(row.unreadCount) < 0
    || !Number.isSafeInteger(row.version)
    || Number(row.version) < 0
    || (row.lastPublicMessageId != null && (!Number.isSafeInteger(row.lastPublicMessageId) || row.lastPublicMessageId < 0))
    || typeof row.updatedAt !== "string"
    || Number.isNaN(Date.parse(row.updatedAt))
    // This is an optional projection of the current PENDING transfer, not
    // the status of the historical conversation segment itself.
    || (row.transferToType != null && !["agent", "queue", "standby"].includes(transferType || ""))
  ) {
    throw new Error("M3_CONVERSATION_DETAIL_INVALID");
  }
  return row;
}

function assertConversationPage(value: unknown): AdminPage<ContentConversationView> {
  if (!value || typeof value !== "object") throw new Error("M3_CONVERSATION_PAGE_MALFORMED");
  const page = value as Partial<AdminPage<ContentConversationView>>;
  if (
    !Array.isArray(page.records)
    || !Number.isSafeInteger(page.total)
    || Number(page.total) < 0
    || !Number.isSafeInteger(page.pageNum)
    || Number(page.pageNum) < 1
    || !Number.isSafeInteger(page.pageSize)
    || Number(page.pageSize) < 1
  ) {
    throw new Error("M3_CONVERSATION_PAGE_MALFORMED");
  }
  page.records.forEach(assertConversationRow);
  return page as AdminPage<ContentConversationView>;
}

function assertConversationDetail(value: unknown): ContentConversationDetail {
  if (!value || typeof value !== "object") throw new Error("M3_CONVERSATION_DETAIL_INVALID");
  const detail = value as ContentConversationDetail;
  assertConversationRow(detail.conversation);
  const state = detail.writeState;
  if (state != null && (typeof state !== "object" || Array.isArray(state)
    || typeof state.canReply !== "boolean"
    || (["threadOwnerAgentId", "threadOwnerAgentName", "currentAssignmentAgentId", "currentAssignmentAgentName", "writableConversationNo"] as const)
      .some(key => state[key] !== null && typeof state[key] !== "string"))) {
    throw new Error("M3_CONVERSATION_DETAIL_INVALID");
  }
  if (state) {
    state.threadOwnerAgentIdentity = parseAdminIdentity(state.threadOwnerAgentIdentity);
    state.currentAssignmentAgentIdentity = parseAdminIdentity(state.currentAssignmentAgentIdentity);
  }
  if ((detail.historyTruncated !== undefined && typeof detail.historyTruncated !== "boolean")
    || !Array.isArray(detail.messages) || !detail.messages.every((message) =>
    message
    && typeof message === "object"
    && Number.isSafeInteger(message.id)
    && ["USER", "AGENT", "SYSTEM", "INTERNAL"].includes(upper(message.senderType, ""))
    && typeof message.content === "string"
    && typeof message.createdAt === "string"
    && !Number.isNaN(Date.parse(message.createdAt)))) {
    throw new Error("M3_CONVERSATION_DETAIL_INVALID");
  }
  return detail;
}

async function fetchAllSupportTickets(): Promise<AdminPage<SupportTicketView>> {
  const pageSize = 100;
  const first = assertSupportTicketPage(
    await apiRequest<unknown>(`/tickets?pageNum=1&pageSize=${pageSize}`),
  );
  const records = [...asArray<SupportTicketView>(first.records)];
  const total = first.total;
  let pageNum = 2;
  while (records.length < total) {
    const page = assertSupportTicketPage(
      await apiRequest<unknown>(`/tickets?pageNum=${pageNum}&pageSize=${pageSize}`),
    );
    const next = asArray<SupportTicketView>(page.records);
    if (next.length === 0) throw new Error("M2_TICKET_PAGE_INCOMPLETE");
    records.push(...next);
    pageNum += 1;
  }
  if (
    records.length !== total
    || records.some((row) => typeof row.ticketNo !== "string" || !row.ticketNo.trim())
    || new Set(records.map((row) => row.ticketNo)).size !== records.length
  ) {
    throw new Error("M2_TICKET_PAGE_INCOMPLETE");
  }
  return { total, pageNum: 1, pageSize: Math.max(records.length, pageSize), records };
}

async function fetchAllSupportConversations(signal?: AbortSignal): Promise<AdminPage<ContentConversationView>> {
  signal?.throwIfAborted();
  const auth = useAdminAuth.getState(), identity = adminShellSessionKey(auth.session, auth.authEpoch);
  const { scope } = await supportClient.overview({ signal });
  if (scope.actorId !== auth.session?.adminId) throw new Error("M3_CONVERSATION_IDENTITY_CHANGED");
  const modes = scope.mode === "MANAGED" && scope.availableModes.includes("PERSONAL") ? ["MANAGED", "PERSONAL"] : [scope.mode];
  const pageSize = 100;
  const merged = new Map<string, ContentConversationView>();
  for (const readMode of modes) {
    signal?.throwIfAborted();
    const first = assertConversationPage(await apiRequest<unknown>(`/conversations?readMode=${readMode}&pageNum=1&pageSize=${pageSize}`, { signal }));
    if (first.pageNum !== 1 || first.pageSize !== pageSize) throw new Error("M3_CONVERSATION_PAGE_INCOMPLETE");
    const records = [...first.records], total = first.total;
    let pageNum = 2;
    while (records.length < total) {
      signal?.throwIfAborted();
      const count = Math.min(3, Math.ceil((total - records.length) / pageSize));
      const pages = await Promise.all(Array.from({ length: count }, async (_, offset) => {
        const expected = pageNum + offset;
        const page = assertConversationPage(await apiRequest<unknown>(`/conversations?readMode=${readMode}&pageNum=${expected}&pageSize=${pageSize}`, { signal }));
        if (page.pageNum !== expected || page.pageSize !== pageSize || page.total !== total || page.records.length === 0) throw new Error("M3_CONVERSATION_PAGE_INCOMPLETE");
        return page;
      }));
      for (const page of pages) records.push(...page.records);
      pageNum += count;
    }
    if (records.length !== total || new Set(records.map(row => row.conversationNo)).size !== records.length) throw new Error("M3_CONVERSATION_PAGE_INCOMPLETE");
    for (const row of records) {
      const no = row.conversationNo;
      if (!no) throw new Error("M3_CONVERSATION_PAGE_MALFORMED");
      const previous = merged.get(no);
      if (previous && JSON.stringify(previous) !== JSON.stringify(row)) throw new Error("M3_CONVERSATION_SNAPSHOT_UNSTABLE");
      merged.set(no, row);
    }
  }
  signal?.throwIfAborted();
  const { scope: after } = await supportClient.overview({ signal }), current = useAdminAuth.getState();
  signal?.throwIfAborted();
  if (identity !== adminShellSessionKey(current.session, current.authEpoch) || after.actorId !== scope.actorId) throw new Error("M3_CONVERSATION_IDENTITY_CHANGED");
  if (after.mode !== scope.mode || JSON.stringify([...after.availableModes].sort()) !== JSON.stringify([...scope.availableModes].sort())) throw new Error("M3_CONVERSATION_SCOPE_CHANGED");
  const records = [...merged.values()];
  return { total: records.length, pageNum: 1, pageSize: Math.max(records.length, pageSize), records };
}

function parseSupportMessageKind(message: ContentConversationMessageView, payloadRequired = true): NonNullable<SessionMsg["kind"]> {
  const kind = message.kind ?? "TEXT";
  // B15: 「客服已切换」 is the only system row with its own kind.
  if (kind === "AGENT_SWITCH" && upper(message.senderType, "") === "SYSTEM") return kind;
  if (!["TEXT", "IMAGE", "SKU", "LINK"].includes(kind)
      || payloadRequired && kind === "IMAGE" && !message.attachmentId
      || payloadRequired && kind === "SKU" && (!message.skuId || !message.skuName)
      || payloadRequired && kind === "LINK" && (!message.linkTarget || !["HOME", "WALLET", "SUPPORT"].includes(message.linkTarget.type) || !message.linkTarget.params || Object.keys(message.linkTarget.params).length)) {
    throw new Error("M3_MESSAGE_PAYLOAD_INVALID");
  }
  return kind as NonNullable<SessionMsg["kind"]>;
}

function adaptConversation(detail: ContentConversationDetail | ContentConversationView): SessionConvo {
  const base = "conversation" in detail && detail.conversation ? detail.conversation : (detail as ContentConversationView);
  const detailReady = "messages" in detail && Array.isArray(detail.messages);
  const type = conversationType(base.conversationType);
  const updated = asTs(base.updatedAt);
  const messages = asArray<ContentConversationMessageView>("messages" in detail ? detail.messages : []).map((m) => {
    const sourceSenderType = upper(m.senderType, "USER") as "USER" | "AGENT" | "SYSTEM" | "INTERNAL";
    const agent = sourceSenderType !== "USER";
    // B16: a welcome sent while the user had no advisor has no author; it is the system's, never the current owner's.
    const ownerlessWelcome = m.origin === "WELCOME" && m.senderId == null;
    return {
      id: m.id,
      ts: asTs(m.createdAt, updated),
      sender: agent ? ("agent" as const) : ("user" as const),
      sourceSenderType,
      agentName: agent ? sourceSenderType === "SYSTEM" ? m.kind === "AGENT_SWITCH" ? str(m.senderName) : "系统" : ownerlessWelcome ? "系统" : str(m.senderName, base.ownerAgentName || "客服台") : undefined,
      status: str(m.receiptStatus, "sent").toLowerCase() === "read" ? ("read" as const) : ("sent" as const),
      text: str(m.content, ""),
      kind: parseSupportMessageKind(m),
      senderId: m.senderId,
      senderIdentity: parseAdminIdentity(m.senderIdentity),
      authorConfidence: m.authorConfidence ?? "UNKNOWN",
      senderAvatar: m.authorConfidence === "VERIFIED" ? m.senderAvatar : undefined,
      skuId: m.skuId,
      skuName: m.skuName,
      linkTarget: m.linkTarget,
      targetAvailability: m.targetAvailability,
      intent: m.intent === "MAINTENANCE" ? "MAINTENANCE" as const : "SERVICE" as const,
      ...(m.strongReminder === true && { strongReminder: true }),
      replyTargets: m.replyTargets,
      attachmentId: typeof m.attachmentId === "string" ? m.attachmentId : undefined,
      senderRole: m.senderRole === "ADVISOR" || m.senderRole === "SUPERVISOR" || m.senderRole === "ADMIN" ? m.senderRole as SessionMsg["senderRole"] : undefined,
      origin: m.origin === "WELCOME" ? "WELCOME" as const : undefined,
    };
  });
  const transferType = base.transferToType?.toLowerCase();
  const transfer = transferType
    ? {
        from: str(base.transferFromAgentName, "客服台"),
        to:
          transferType === "agent"
            ? ({ kind: "agent" as const, agentId: str(base.transferToId), name: str(base.transferToName, "Unassigned") })
            : transferType === "queue"
              ? ({ kind: "queue" as const, queue: str(base.transferToName, "客服队列") })
              : ({ kind: "standby" as const }),
        reason: str(base.transferReason, "转入待处理"),
        ts: asTs(base.transferredAt, updated),
      }
    : undefined;
  const profile = adaptCustomerProfile(detail, base);
  return {
    id: str(base.conversationNo, `CV-${base.id ?? "UNKNOWN"}`),
    version: num(base.version, -1),
    type,
    agentName: str(base.ownerAgentName, type === "advisor" ? "Mia" : "客服台"),
    roleKey: roleKey(type),
    unread: num(base.unreadCount, 0),
    pendingReplySince: base.pendingReplySince ? parseBusinessTime(base.pendingReplySince) : null,
    pendingReplyCount: typeof base.pendingReplyCount === "number" && Number.isSafeInteger(base.pendingReplyCount) && base.pendingReplyCount >= 0 ? base.pendingReplyCount : null,
    lastTs: asTs(base.lastMessageAt, updated),
    lastHumanTs: base.lastHumanMessageAt ? asTs(base.lastHumanMessageAt) : undefined,
    status: conversationStatus(base.status),
    ownerAgentId: str(base.ownerAgentId),
    ownerAgentIdentity: base.ownerAgentIdentity,
    ownerUnbound: base.ownerAgentId === null,
    customerId: Number.isSafeInteger(base.customerId ?? base.userId) && Number(base.customerId ?? base.userId) > 0 ? String(base.customerId ?? base.userId) : undefined,
    customerAvatarRef: typeof base.customerAvatarRef === "string" && /^\/api\/admin\/content\/support-workbench\/customers\/\d+\/avatar$/.test(base.customerAvatarRef) ? base.customerAvatarRef : null,
    assignmentId: base.assignmentId == null ? null : String(base.assignmentId),
    ownerAdminId: Number.isSafeInteger(Number(base.ownerAgentId)) && Number(base.ownerAgentId) > 0
      ? Number(base.ownerAgentId)
      : Number.isSafeInteger(base.ownerAdminId) && Number(base.ownerAdminId) > 0 ? base.ownerAdminId : null,
    owner: str(base.ownerAgentName, "Unassigned"),
    messages,
    detailReady,
    writeState: "writeState" in detail ? detail.writeState : undefined,
    historyTruncated: "historyTruncated" in detail ? detail.historyTruncated : undefined,
    lastPreview: str(base.lastMessage),
    lastPublicMessageId: base.lastPublicMessageId,
    lastMessageKind: base.lastMessageKind == null ? undefined : base.lastMessageKind === "IDLE_TIMEOUT_CLOSE" ? "TEXT" : parseSupportMessageKind({ kind: base.lastMessageKind }, false),
    customer: profile.nickname,
    profile,
    archived: base.archived === true,
    origin: undefined,
    transfer,
    // B15 inbox holder: undefined while the backend does not send the field.
    holder: base.holder === undefined ? undefined : parseSupportSessionHolder(base.holder, "conversation.holder"),
    robot: base.robot === true || profile.robot === true,
  };
}

function adaptFaq(row: SupportFaqView): SupportFaq {
  return {
    id: str(row.id, `FAQ-${Date.now()}`),
    category: faqCategory(row.category),
    question: str(row.question, "未命名 FAQ"),
    answer: str(row.answer, ""),
    status: status(row.status),
    surface: surface(row.surface),
    language: row.language as SupportFaq["language"],
    ...(row.translations ? { translations: row.translations } : {}),
    sortOrder: num(row.sortOrder, 0),
    version: num(row.version, 1),
    updatedAt: formatBusinessTimeFull(row.updatedAt),
    updatedAtRaw: row.updatedAt,
  };
}

function adaptSla(row: SupportSlaView): SupportSla {
  return {
    category: ticketCategory(row.category),
    firstResponseMins: num(row.firstResponseMins, 30),
    resolutionHours: num(row.resolutionHours, 24),
    queue: str(row.queue, "客服队列"),
    escalation: str(row.escalation, "客服主管"),
    version: num(row.version, 1),
  };
}

function adaptCategory(row: SessionCategoryView): SessionCategory {
  const type = (["advisor", "support", "ai"].includes(str(row.type)) ? row.type : "support") as SessionType;
  return {
    type,
    // ai 是已下线的 Nova 智能问答（决定表「全站-Nova」）：不管后端种子叫什么，显示统一名字；类别值不变。
    name: type === "ai" ? CATEGORY_LABEL.ai : str(row.name, CATEGORY_LABEL[type] || type),
    roleKey: str(row.roleKey, type === "advisor" ? "conversations.roleAdvisor" : type === "ai" ? "conversations.roleAi" : "conversations.roleSupport"),
    enabled: bool(row.enabled, true),
    managedBy: type === "ai" ? MANAGED_BY.ai : str(row.managedBy, MANAGED_BY[type] || "客服坐席"),
  };
}

/** 后端话术分组「复投」的运营显示名；存取仍用原值。 */
export function scriptGroupLabel(group: string): string {
  return group === "复投" ? "锁定计划" : group;
}

function scriptGroup(value: string | undefined): AdvisorScript["group"] {
  const group = str(value, "开场");
  return ["开场", "升级", "锁仓", "复投"].includes(group) ? (group as AdvisorScript["group"]) : "开场";
}

function adaptScript(row: SessionScriptView): AdvisorScript {
  return {
    id: str(row.id, `AS-${Date.now()}`),
    group: scriptGroup(row.scriptGroup),
    text: str(row.text, ""),
    ctaHref: str(row.ctaPath, "—") || "—",
    status: templateStatus(row.status),
  };
}

function adaptReplyTemplate(row: SessionReplyTemplateView): SessionReplyTpl {
  const type = str(row.type, "support") === "advisor" ? "advisor" : "support";
  return {
    id: str(row.id, `RT-${Date.now()}`),
    type,
    text: str(row.text, ""),
    status: templateStatus(row.status),
  };
}

function supportServiceType(value: string): MSupportServiceType | null {
  const normalized = value.trim().toLowerCase();
  if (normalized === "advisor") return "advisor";
  if (normalized === "support") return "support";
  return null;
}

function adaptSupportAgent(row: Record<string, unknown>): MSupportAgent {
  const im = readSupportImPair(row);
  if (!im || typeof row.imEditable !== "boolean"
    || !Number.isSafeInteger(row.adminId) || Number(row.adminId) <= 0
    || row.id !== String(row.adminId)
    || typeof row.name !== "string" || !row.name.trim()
    || typeof row.assignmentEligible !== "boolean"
    || (row.status !== "enabled" && row.status !== "disabled")
    || typeof row.enabled !== "boolean"
    || (row.assignmentEligible && (row.status !== "enabled" || !row.enabled))) {
    throw new Error("M1_SUPPORT_AGENT_OVERVIEW_MALFORMED");
  }
  const serviceTypes = asStringArray(row.serviceTypes)
    .map(supportServiceType)
    .filter((item): item is MSupportServiceType => item != null);
  const adminId = num(row.adminId, 0);
  const name = str(row.name, row.email ? str(row.email) : adminId ? `客服 ${adminId}` : "客服坐席");
  const seatTypeRaw = str(row.seatType, "").trim().toUpperCase();
  const position = str(row.position, "通用客服");
  const seatType = seatTypeRaw === "MANAGER" || seatTypeRaw === "DEDICATED" || seatTypeRaw === "GENERAL"
    ? seatTypeRaw
    : position.includes("主管")
      ? "MANAGER"
      : position.includes("专属") || position.includes("顾问")
        ? "DEDICATED"
        : "GENERAL";
  return {
    ...im,
    imEditable: row.imEditable,
    id: str(row.id, adminId ? `agent-${adminId}` : agentIdForName(name)),
    adminId,
    name,
    email: str(row.email, ""),
    adminRole: str(row.adminRole, ""),
    status: str(row.status, ""),
    seatType,
    position,
    serviceTypes: serviceTypes.length ? serviceTypes : ["support"],
    tags: asStringArray(row.tags),
    maxConcurrent: row.maxConcurrent === null ? null : parseSupportCount(row.maxConcurrent, "maxConcurrent"),
    enabled: bool(row.enabled, true),
    assignmentEligible: row.assignmentEligible,
    transferable: bool(row.transferable, true),
    busy: bool(row.busy, false),
    assignedUserCount: parseSupportCount(row.assignedUserCount, "assignedUserCount"),
    avatarAssetId: typeof row.avatarAssetId === "string" ? row.avatarAssetId : undefined,
    avatarVersion: typeof row.avatarVersion === "number" ? row.avatarVersion : undefined,
    ...supportRosterAccount(name, row),
    version: num(row.version, 1),
    updatedAt: str(row.updatedAt, ""),
  };
}

function adaptAdvisorAssignment(row: Record<string, unknown>): MAdvisorAssignment {
  return {
    id: num(row.id, 0),
    agentAdminId: num(row.agentAdminId, 0),
    userId: num(row.userId, 0),
    userNo: str(row.userNo, row.userId ? `U${String(row.userId).padStart(8, "0")}` : ""),
    nickname: str(row.nickname, "未命名用户"),
    status: str(row.status, ""),
    startsAt: str(row.startsAt, ""),
    endsAt: str(row.endsAt, ""),
    operator: str(row.operator, ""),
    reason: str(row.reason, ""),
    updatedAt: str(row.updatedAt, ""),
    robot: row.robot === true,
  };
}

function adaptLoadConfig(raw: Record<string, unknown> | undefined, agents: MSupportAgent[]): MLoadConfig & { agentState: MAgentState } {
  const loadRaw = requireLoadRaw(raw);
  const base: MLoadConfig = {
    version: loadNumber(loadRaw, "version"),
    autoBalance: loadBoolean(loadRaw, "autoBalance"),
    defaultCap: loadNumber(loadRaw, "defaultCap"),
    burstCap: loadNumber(loadRaw, "burstCap"),
    warnPct: loadNumber(loadRaw, "warnPct"),
    quietHourBalance: loadBoolean(loadRaw, "quietHourBalance"),
    overflowQueue: loadText(loadRaw, "overflowQueue"),
  };
  const agentRaw = raw?.agentState && typeof raw.agentState === "object" ? (raw.agentState as Record<string, unknown>) : {};
  const agentState: MAgentState = {};
  agents.forEach((agent) => {
    agentState[agent.id] = {
      cap: agent.maxConcurrent,
      busy: agent.busy,
    };
  });
  Object.entries(agentRaw).forEach(([id, value]) => {
    const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
    const current = agentState[id];
    agentState[id] = {
      cap: current?.cap === null || row.cap === null ? null : num(row.cap, current?.cap ?? base.defaultCap),
      // M5 profile is routing authority; a legacy load flag must not override it.
      busy: agents.find((agent) => agent.id === id)?.busy ?? false,
    };
  });
  return {
    ...base,
    agentState,
  };
}

const M1_SUPPORT_AGENT_MAX_ATTEMPTS = 2;
let m1SupportAgentGeneration = 0;
let m1SupportAgentTask: {
  sessionKey: string;
  generation: number;
  promise: Promise<SupportAgentOverview>;
} | null = null;

function fetchSharedM1SupportAgentOverview(fresh = false): Promise<SupportAgentOverview> {
  const sessionKey = currentMContentSessionKey();
  if (!fresh && m1SupportAgentTask?.sessionKey === sessionKey) return m1SupportAgentTask.promise;
  const generation = ++m1SupportAgentGeneration;
  const promise = loadWithBoundedAbortRetry(
    async () => parseM1SupportAgentOverview(await apiRequest<unknown>("/support-agents")),
    M1_SUPPORT_AGENT_MAX_ATTEMPTS,
  ).then(overview => {
    if (!isMContentSessionCurrent(sessionKey)) throw new Error("M_CONTENT_AUTH_EPOCH_CHANGED");
    return overview;
  });
  const task = { sessionKey, generation, promise };
  m1SupportAgentTask = task;
  void promise.then(
    () => {
      if (m1SupportAgentGeneration === generation && m1SupportAgentTask === task) m1SupportAgentTask = null;
    },
    () => {
      if (m1SupportAgentGeneration === generation && m1SupportAgentTask === task) m1SupportAgentTask = null;
    },
  );
  return promise;
}

export function initialMContentData(): MContentData {
  return {
    tickets: [],
    conversations: [],
    faqs: [],
    sla: [],
    loadConfig: {
      version: 1,
      autoBalance: false,
      defaultCap: 8,
      burstCap: 12,
      warnPct: 80,
      quietHourBalance: false,
      overflowQueue: "转人工备勤队列",
    },
    agentState: {},
    supportAgents: [],
    supportAgentsAvailable: false,
    supportAgentsError: "none",
    ticketAssigneeCandidates: [],
    ticketAssigneeCandidatesAvailable: false,
    advisorAssignments: [],
    categories: [],
    advisorPolicy: { enabled: "on", delayMs: 1500, cooldownHours: 24, maxPerSession: 1, audience: "" },
    workbenchPolicy: { timeoutFallback: "off" },
    audienceOptions: [],
    segmentFields: [],
    scripts: [],
    scriptAudience: {},
    replyTemplates: [],
    transferTargets: [],
    loadConfigAvailable: false,
    ticketsAvailable: false,
    conversationsAvailable: false,
    knowledgeAvailable: false,
    sessionTemplatesAvailable: false,
    loadWarnings: [],
  };
}

function currentMContentSessionKey(): string {
  const authState = useAdminAuth.getState();
  return `${adminAuthLifecycleEpoch()}|${adminShellSessionKey(authState.session, authState.authEpoch)}`;
}

function isMContentSessionCurrent(sessionKey: string): boolean {
  return adminAuthActivityAllowed() && sessionKey === currentMContentSessionKey();
}

/** One read of the knowledge base, shared by the full M load and the FAQ picker's retry. */
/** Materialize once, before persistence; replay never re-derives operator, reason or CAS values. */
export function buildM4FaqCommand(kind: M4FaqCommand["kind"], row: SupportFaq, before: SupportFaq | null, reason: string, actorId: number): M4FaqCommand {
  const path = `/knowledge/faqs${before ? `/${encodeURIComponent(before.id)}` : ""}`;
  const payload = { category: row.category, question: row.question, answer: row.answer, status: row.status, surface: row.surface, language: row.language, sortOrder: row.sortOrder };
  const statusOnly = !!before && row.status !== before.status && row.category === before.category && row.question === before.question
    && row.answer === before.answer && row.surface === before.surface && row.language === before.language && row.sortOrder === before.sortOrder;
  const expectation = before ? { expectedStatus: before.status, expectedVersion: before.version } : {};
  const body = kind === "delete" ? expectation : statusOnly ? { status: row.status, ...expectation } : { ...payload, ...expectation };
  const request: M4FaqCommand["request"] = { method: kind === "create" ? "POST" : kind === "delete" ? "DELETE" : "PATCH", path: statusOnly && kind !== "delete" ? `${path}/status` : path, body: JSON.stringify(withReason(body, reason)) };
  return { actorId, kind, row, before, request, commandOrigin: m4FaqCommandOrigin(request) };
}

export async function sendM4FaqCommand(command: M4FaqCommand, commandKey: string): Promise<void> {
  const result = await apiRequest<unknown>(command.request.path, { method: command.request.method, body: command.request.body, headers: { "Idempotency-Key": commandKey } });
  if (command.kind === "delete") {
    if (result !== null) throw new Error("CONTENT_API_MALFORMED_RESPONSE");
    return;
  }
  assertSupportFaq(result);
  if (command.kind !== "create" && result.id !== command.row.id || result.version !== (command.before ? command.before.version + 1 : 1)
    || result.status?.toLowerCase() !== command.row.status) throw new Error("CONTENT_API_MALFORMED_RESPONSE");
}

/** M5 materializes its existing REST adapter before saving the original request. */
export function buildM5Command(key: string, value: string, params: Record<string, string>, meta: { reason: string; action: string }, actorId: number, successMessage: string, profile?: MSupportAgent): M5Command {
  let path: string, body: Record<string, unknown>, method: "POST" | "PATCH" = "PATCH";
  let beforeValue = params[key] ?? "", text = "", audience = "";
  if (key === "I.support.agentProfile.__update") {
    body = JSON.parse(value);
    path = `/support-agents/${body.adminId}/profile`;
    beforeValue = JSON.stringify(profile);
  } else if (key === "I.session.script.__create") {
    const row = JSON.parse(value);
    body = { scriptGroup: row.scriptGroup || "开场", text: row.text, ctaPath: row.ctaPath || "—", audience: row.audience.trim(), status: row.status || "draft" };
    path = "/session-templates/scripts"; method = "POST"; text = row.text; audience = row.audience;
  } else if (key === "I.session.replyTemplates") {
    const previous = JSON.parse(params[key] ?? "[]") as SessionReplyTpl[];
    const row = (JSON.parse(value) as SessionReplyTpl[]).find(item => !previous.some(before => before.id === item.id));
    if (!row) throw new Error("M5_SESSION_TEMPLATE_PROTOCOL_INVALID");
    body = { type: row.type, text: row.text, status: row.status };
    path = "/session-templates/reply-templates"; method = "POST"; text = row.text; beforeValue = "";
  } else {
    const category = /^I\.session\.cat\.(advisor)\.enabled$/.exec(key);
    const policy = /^I\.session\.advisor\.policy\.(enabled|delayMs|cooldownHours|maxPerSession|audience)$/.exec(key);
    const status = /^I\.session\.(script|tpl)\.(.+)\.status$/.exec(key);
    if (category) {
      body = { enabled: value === "on", expectedEnabled: beforeValue === "on" };
      path = `/session-templates/categories/${category[1]}`;
      text = (JSON.parse(params["I.session.categories"] ?? "[]") as SessionCategory[]).find(row => row.type === "advisor")?.name ?? "";
    } else if (policy) {
      body = { value, expectedValue: beforeValue };
      path = `/session-templates/advisor-policy/${policy[1]}`;
    } else if (status) {
      body = { status: templateStatus(value), expectedStatus: templateStatus(beforeValue) };
      path = `/session-templates/${status[1] === "script" ? "scripts" : "reply-templates"}/${encodeURIComponent(status[2])}/status`;
      const rows = JSON.parse(params[status[1] === "script" ? "I.session.scripts" : "I.session.replyTemplates"] ?? "[]") as (AdvisorScript | SessionReplyTpl)[];
      text = rows.find(row => row.id === status[2])?.text ?? "";
    } else throw new Error("M5_SESSION_TEMPLATE_PROTOCOL_INVALID");
  }
  return { actorId, key, value: key === "I.session.replyTemplates" ? JSON.stringify(body) : value, reason: meta.reason, action: meta.action, successMessage,
    resource: key === "I.support.agentProfile.__update" ? `profile:${profile?.adminId}` : key,
    beforeValue, text, audience, profile, request: { path, method, body: JSON.stringify(withReason(body, meta.reason)) } };
}

export async function sendM5Command(command: M5Command, commandKey: string) {
  const value = await apiRequest<unknown>(command.request.path, { method: command.request.method, body: command.request.body, headers: { "Idempotency-Key": commandKey } });
  const result = supportObject(value, "m5.receipt"), input = JSON.parse(command.request.body);
  if (command.profile) {
    const expectedCap = input.maxConcurrentUnlimited === true ? null : input.maxConcurrent;
    if (result.adminId !== command.profile.adminId || result.version !== command.profile.version + 1
      || result.maxConcurrent !== expectedCap || result.enabled !== input.enabled || result.transferable !== input.transferable || result.busy !== input.busy
      || JSON.stringify(result.tags) !== JSON.stringify(input.tags)
      || (Object.hasOwn(input, "imTool") && (result.imTool !== input.imTool || result.imLink !== input.imLink))) {
      throw new Error("M5_PROFILE_RECEIPT_INVALID");
    }
    return supportRosterAccount(str(result.name), result);
  } else if (command.request.path.includes("/categories/")) {
    if (result.type !== "advisor" || result.enabled !== input.enabled) throw new Error("M5_SESSION_TEMPLATE_PROTOCOL_INVALID");
  } else if (command.request.path.includes("/advisor-policy/")) {
    const field = command.request.path.split("/").at(-1)!;
    const expected = field === "enabled" ? input.value === "on" : field === "audience" ? input.value : Number(input.value);
    if (result[field] !== expected) throw new Error("M5_SESSION_TEMPLATE_PROTOCOL_INVALID");
  } else {
    if (typeof result.id !== "string" || !result.id || typeof result.text !== "string" || result.status !== input.status
      || command.request.method === "POST" && result.text !== input.text
      || command.request.method === "PATCH" && result.id !== decodeURIComponent(command.request.path.split("/").at(-2)!)) throw new Error("M5_SESSION_TEMPLATE_PROTOCOL_INVALID");
  }
}

export async function readSupportKnowledge(signal?: AbortSignal) {
  const knowledge = assertSupportKnowledgeOverview(await apiRequest<unknown>("/knowledge/overview", signal ? { signal, priority: "low" } : undefined));
  return { faqs: knowledge.faqs!.map(adaptFaq), faqLastModifiedBy: knowledge.faqLastModifiedBy, faqLastModifiedByIdentity: knowledge.faqLastModifiedByIdentity, sla: knowledge.sla!.map(adaptSla), knowledgeAvailable: true, knowledgeReadAt: Date.now(), knowledgeError: undefined };
}

function adaptSupportRoster(overview: SupportAgentOverview) {
  return {
    supportAgents: overview.agents!.map(adaptSupportAgent),
    advisorAssignments: overview.advisorAssignments!.map(adaptAdvisorAssignment),
  };
}

export async function readSupportRoster(fresh = false) {
  return adaptSupportRoster(await fetchSharedM1SupportAgentOverview(fresh));
}

export async function readMContentRoster(fresh = false) {
  try {
    const overview = await fetchSharedM1SupportAgentOverview(fresh);
    return {
      ...adaptSupportRoster(overview),
      supportAgentsAvailable: true,
      supportAgentsError: "none" as const,
      supportAgentsReadError: undefined,
      transferTargets: [...overview.transferTargets],
    };
  } catch (error) {
    return {
      supportAgents: [],
      supportAgentsAvailable: false,
      supportAgentsError: classifySupportAgentFailure(error),
      supportAgentsReadError: displayAdminReadError(error),
      advisorAssignments: [],
      transferTargets: [],
    };
  }
}

const INCOMPLETE_CONVERSATION_READ = new Set([
  "CONTENT_API_MALFORMED_RESPONSE",
  "M3_CONVERSATION_DETAIL_INVALID",
  "M3_CONVERSATION_PAGE_MALFORMED",
  "M3_CONVERSATION_PAGE_INCOMPLETE",
  "M3_CONVERSATION_SNAPSHOT_UNSTABLE",
]);

export type InboxQuery = { summaryOnly: boolean; dock?: string; includeRouting?: boolean };
type InboxRoute = { routeState: "GROUP"; routeGroupId: number } | { routeState: "GLOBAL_UNROUTED" | "UNKNOWN" };
export type InboxRecord = SessionConvo & { routing?: InboxRoute };
type InboxSnapshot = {
  version: string;
  mode: "PERSONAL" | "MANAGED" | "ALL";
  records: InboxRecord[];
  summary?: { waiting: number; unassigned: number; oldest: number | null };
};
type InboxPreview = { id: number; conversationNo: string; version: number; lastMessage?: string | null };

function inboxScope(value: unknown) {
  const row = supportObject(value, "inbox.scope");
  const mode = row.mode;
  if (mode !== "PERSONAL" && mode !== "MANAGED" && mode !== "ALL") throw new Error("SUPPORT_READ_SCOPE_INVALID");
  return { actorId: supportWireId(row.actorId, "inbox.actorId"), mode } as const;
}

export function readInboxScope(signal: AbortSignal) {
  return supportRequest("/conversations/inbox/scope", inboxScope, { signal });
}

function parsePreviews(value: unknown): InboxPreview[] {
  if (!Array.isArray(value) || value.some(row => !row || !Number.isSafeInteger(row.id) || !Number.isSafeInteger(row.version)
      || typeof row.conversationNo !== "string" || row.lastMessage != null && typeof row.lastMessage !== "string")) {
    throw new Error("M3_CONVERSATION_PAGE_MALFORMED");
  }
  return value;
}

export function readInboxPreviews(ids: number[], signal: AbortSignal) {
  return supportRequest("/conversations/inbox/previews?ids=" + ids.join(","), parsePreviews, { signal });
}

// 路由缺失或矛盾只影响单组无人接待，不能用 UNKNOWN 掩盖缺字段，也不影响已归属会话。
function inboxRoute(value: unknown): InboxRoute | undefined {
  const { routeState, routeGroupId } = supportObject(value, "history.routing");
  if (routeState === "GROUP" && typeof routeGroupId === "number" && Number.isSafeInteger(routeGroupId) && routeGroupId > 0) {
    return { routeState, routeGroupId };
  }
  if ((routeState === "GLOBAL_UNROUTED" || routeState === "UNKNOWN") && routeGroupId == null) return { routeState };
}

export function parseInboxHistoryRow(item: unknown, includeRouting: boolean): InboxRecord {
  const row = assertConversationRow(item);
  const type = conversationType(row.conversationType);
  const owner = str(row.ownerAgentName, "Unassigned");
  const customerId = String(supportWireId(row.userId, "history.customer"));
  return { id: row.conversationNo!, version: row.version!, customerId, type, roleKey: roleKey(type),
    owner, agentName: owner, ownerAgentIdentity: row.ownerAgentIdentity, ownerAgentId: str(row.ownerAgentId), ownerUnbound: row.ownerAgentId === null,
    ownerAdminId: row.ownerAgentId == null ? null : supportWireId(row.ownerAgentId, "history.owner"),
    ...(includeRouting && row.ownerAgentId === null && { routing: inboxRoute(item) }),
    customer: row.customerNickname?.trim() || "用户 U-" + customerId.padStart(5, "0"), unread: row.unreadCount!,
    robot: row.robot === true, previewId: row.robot ? undefined : row.id, lastPublicMessageId: row.lastPublicMessageId,
    status: conversationStatus(row.status), lastTs: asTs(row.lastMessageAt, asTs(row.updatedAt)),
    archived: row.archived === true, messages: [], pendingReplyCount: row.pendingReplyCount,
    pendingReplySince: row.pendingReplySince ? parseBusinessTime(row.pendingReplySince) : null };
}

export async function fetchInbox(query: InboxQuery, signal?: AbortSignal, previous?: InboxSnapshot): Promise<InboxSnapshot> {
  const auth = useAdminAuth.getState();
  const params = new URLSearchParams();
  const includeRouting = query.summaryOnly && query.includeRouting === true && auth.session?.authorities.includes("service_m3_read") === true;
  if (query.summaryOnly) params.set("summaryOnly", "true");
  if (includeRouting) params.set("includeRouting", "true");
  if (query.dock) params.set("dock", query.dock);
  if (previous) params.set("knownVersion", previous.version);
  const result = supportObject(await apiRequest<unknown>("/conversations/inbox?" + params, { signal }), "inbox");
  const { actorId, mode } = inboxScope(result);
  const current = useAdminAuth.getState();
  if (auth.authEpoch !== current.authEpoch || actorId !== current.session?.adminId || auth.session?.adminId !== actorId)
    throw new Error("M3_CONVERSATION_IDENTITY_CHANGED");
  if (result.unchanged === true && previous && result.version === previous.version && mode === previous.mode) return previous;
  if (result.unchanged !== false || !Array.isArray(result.records) || typeof result.version !== "string" || !/^[a-f0-9]{64}$/.test(result.version))
    throw new Error("M3_CONVERSATION_PAGE_INCOMPLETE");
  const previews = new Map(parsePreviews(result.previews).map(row => [row.conversationNo, row]));
  const records: InboxRecord[] = result.records.map(item => {
    const row = assertConversationRow(item);
    const preview = previews.get(row.conversationNo!);
    if (preview && (preview.id !== row.id || preview.version !== row.version)) throw new Error("M3_CONVERSATION_SNAPSHOT_UNSTABLE");
    const conversation = adaptConversation(row);
    if (preview) conversation.lastPreview = preview.lastMessage ?? "";
    else if (!query.summaryOnly && !row.robot) conversation.previewId = row.id;
    return conversation;
  });
  if (query.summaryOnly) {
    if (!Array.isArray(result.history)) throw new Error("M3_CONVERSATION_PAGE_INCOMPLETE");
    const complete = new Set(records.map(row => row.id));
    for (const item of result.history) {
      const row = parseInboxHistoryRow(item, includeRouting);
      if (!complete.has(row.id)) records.push(row); // The dock has a complete row.
    }
  }
  if (new Set(records.map(row => row.id)).size !== records.length) throw new Error("M3_CONVERSATION_PAGE_INCOMPLETE");
  const snapshot: InboxSnapshot = { version: result.version, mode, records };
  if (query.summaryOnly) {
    const summary = supportObject(result.summary, "inbox.summary");
    const oldest = summary.oldest == null ? null : parseBusinessTime(String(summary.oldest));
    if (oldest !== null && !Number.isFinite(oldest)) throw new Error("M3_CONVERSATION_PAGE_MALFORMED");
    snapshot.summary = { waiting: parseSupportCount(summary.waiting, "inbox.waiting"),
      unassigned: parseSupportCount(summary.unassigned, "inbox.unassigned"), oldest };
  }
  return snapshot;
}

export async function readMContentConversations({ bounded = false, query, signal }: { bounded?: boolean; query?: InboxQuery; signal?: AbortSignal } = {}): Promise<Pick<MContentData,
  "conversations" | "inbox" | "conversationsAvailable" | "conversationsError" | "conversationsDenied" | "conversationsFailure"
>> {
  // M1 retries include scope checks outside the individual content request timeout.
  const timeout = bounded ? AbortSignal.timeout(CONTENT_API_TIMEOUT_MS) : undefined;
  const deadline = timeout && signal ? AbortSignal.any([signal, timeout]) : timeout ?? signal;
  try {
    const inbox = query ? await fetchInbox(query, deadline) : undefined;
    const conversations = inbox?.records ?? await fetchMConversationSnapshot(deadline, false);
    return { conversations, inbox, conversationsAvailable: true, conversationsError: undefined, conversationsDenied: false, conversationsFailure: undefined };
  } catch (error) {
    const permission = (error instanceof MContentReadError || error instanceof SupportClientError)
      && (error.status === 403 || error.apiCode === 403);
    const malformed = error instanceof Error
      && (INCOMPLETE_CONVERSATION_READ.has(error.message) || error.message.startsWith("SUPPORT_CONTRACT_MALFORMED:"));
    return {
      conversations: [],
      inbox: undefined,
      conversationsAvailable: false,
      conversationsError: displayAdminReadError(deadline?.aborted ? new Error("CONTENT_API_TIMEOUT") : error),
      conversationsDenied: error instanceof MContentReadError && error.status === 403,
      conversationsFailure: permission ? "permission" : malformed ? "malformed" : "unavailable",
    };
  }
}

export async function readSupportTemplates(signal?: AbortSignal) {
  const templates = requireSessionTemplateOverview(await apiRequest<unknown>("/session-templates/overview", signal ? { signal, priority: "low" } : undefined));
  const scripts = templates.scripts!.map(adaptScript);
  return {
        categories: templates.categories!.map(adaptCategory),
        advisorPolicy: {
          enabled: bool(templates.advisorPolicy?.enabled, true) ? "on" : "off",
          delayMs: num(templates.advisorPolicy?.delayMs, 1500),
          cooldownHours: num(templates.advisorPolicy?.cooldownHours, 24),
          maxPerSession: num(templates.advisorPolicy?.maxPerSession, 1),
          audience: str(templates.advisorPolicy?.audience),
        },
        workbenchPolicy: {
          timeoutFallback: bool(templates.workbenchPolicy?.timeoutFallback, false) ? "on" : "off",
        },
        audienceOptions: templates.audienceOptions!.map((item) => str(item)).filter(Boolean),
        segmentFields: [...templates.segmentFields!],
        scripts,
        scriptAudience: Object.fromEntries(templates.scripts!.map((row) => [str(row.id), str(row.audience)])),
        replyTemplates: templates.replyTemplates!.map(adaptReplyTemplate),
        sessionTemplatesAvailable: true,
        sessionTemplatesReadAt: Date.now(),
      };
}

/** 名册和会话既要读权，也要有客服读取范围。首读和断线恢复共用，话术模板不依赖这个范围。 */
export function canReadScopedSupport(session: AdminSession | null, permission: "service_m1_read" | "service_m3_read") {
  return Boolean(session?.supportReadModes?.length && session.authorities.includes(permission));
}

export async function fetchMContentData(onProgress?: (data: MContentData) => void, page?: string, inboxQuery?: InboxQuery, signal?: AbortSignal): Promise<MContentData> {
  const mContentSessionKey = currentMContentSessionKey();
  let snapshot = initialMContentData();
  const { session } = useAdminAuth.getState();
  const authorities = session?.authorities ?? [];
  const canReadConversations = canReadScopedSupport(session, "service_m3_read");
  const publish = (patch: Partial<MContentData>, warning?: string) => {
    if (signal?.aborted || !isMContentSessionCurrent(mContentSessionKey)) return;
    const loadWarnings = warning && !snapshot.loadWarnings.includes(warning)
      ? [...snapshot.loadWarnings, warning]
      : snapshot.loadWarnings;
    snapshot = { ...snapshot, ...patch, loadWarnings };
    onProgress?.(snapshot);
  };

  const ticketsTask = Promise.resolve();

  const conversationsTask = (async () => {
    if (!canReadConversations) {
      publish({ conversations: [], conversationsAvailable: false, conversationsFailure: "permission", transferTargets: [] });
      return;
    }
    const result = await readMContentConversations({ query: inboxQuery, signal });
    publish(result, result.conversationsAvailable ? undefined : "会话数据");
  })();

  const m1Task = (async () => {
    if (!canReadScopedSupport(session, "service_m1_read")) {
      publish({
        supportAgents: [],
        supportAgentsAvailable: false,
        supportAgentsError: "permission",
        advisorAssignments: [],
        transferTargets: [],
        loadConfigAvailable: false,
      });
      return;
    }
    // The M3 transfer dialog depends only on the validated support-agent
    // overview.  Start the unrelated load-config read concurrently, but never
    // make a usable transfer target wait for it to settle.
    const loadConfigTask: Promise<PromiseSettledResult<Record<string, unknown>>> | null = page === "M1" ? null : apiRequest<Record<string, unknown>>("/tickets/load-config", { signal })
      .then((value) => ({ status: "fulfilled", value }) as const)
      .catch((reason: unknown) => ({ status: "rejected", reason }) as const);
    const roster = await readMContentRoster();
    const { supportAgents, supportAgentsAvailable, supportAgentsError } = roster;
    // M_FINAL13_TRANSFER_CANDIDATES_PROGRESS: publish validated seats immediately.
    publish(roster, supportAgentsAvailable ? undefined : supportAgentsError === "permission" ? "坐席名单权限" : "坐席名单数据不可用");

    // M_FINAL13_TRANSFER_CANDIDATES_PROGRESS: load-config is independent.
    if (!loadConfigTask) return;
    let loadConfigAvailable = false;
    const loadResult = await loadConfigTask;
    if (loadResult.status === "fulfilled") {
      try {
        const adapted = adaptLoadConfig(loadResult.value, supportAgents);
        loadConfigAvailable = true;
        publish({
          loadConfig: {
            version: adapted.version,
            autoBalance: adapted.autoBalance,
            defaultCap: adapted.defaultCap,
            burstCap: adapted.burstCap,
            warnPct: adapted.warnPct,
            quietHourBalance: adapted.quietHourBalance,
            overflowQueue: adapted.overflowQueue,
          },
          agentState: adapted.agentState,
          loadConfigAvailable,
        });
      } catch {
        publish({ loadConfigAvailable }, "负载策略");
      }
    } else {
      publish({ loadConfigAvailable }, "负载策略");
    }
  })();

  const m2CandidatesTask = Promise.resolve();

  const knowledgeTask = (async () => {
    if (!authorities.includes("service_m4_read")) {
      publish({ faqs: [], sla: [], knowledgeAvailable: false });
      return;
    }
    try {
      publish(await readSupportKnowledge(signal));
    } catch (error) {
      publish({ faqs: [], sla: [], knowledgeAvailable: false, knowledgeError: displayAdminReadError(error) }, "响应时限");
    }
  })();

  const templatesTask = (async () => {
    if (!authorities.includes("service_m5_read")) {
      publish({ sessionTemplatesAvailable: false });
      return;
    }
    try {
      publish(await readSupportTemplates(signal));
    } catch {
      publish({
        categories: [],
        audienceOptions: [],
        segmentFields: [],
        scripts: [],
        scriptAudience: {},
        replyTemplates: [],
        sessionTemplatesAvailable: false,
      }, "客服话术协议");
    }
  })();

  const m3RuntimeTask = (async () => {
    if (!canReadConversations) return;
    try {
      const rawTargets = await apiRequest<Array<Record<string, unknown>>>("/conversations/transfer-targets", { signal });
      const transferTargets = Array.isArray(rawTargets) ? rawTargets.map(supportTransferTarget) : [];
      if (authorities.includes("service_m5_read")) {
        publish({ transferTargets });
        return;
      }
      signal?.throwIfAborted();
      const runtime = await apiRequest<SessionTemplateOverview>("/session-templates/runtime", { signal });
      publish({
        transferTargets,
        workbenchPolicy: { timeoutFallback: bool(runtime.workbenchPolicy?.timeoutFallback, false) ? "on" : "off" },
        scripts: asArray<SessionScriptView>(runtime.scripts).map(adaptScript),
        replyTemplates: asArray<SessionReplyTemplateView>(runtime.replyTemplates).map(adaptReplyTemplate),
      });
    } catch {
      publish({ transferTargets: [] }, "会话运行配置");
    }
  })();

  const tasks = [ticketsTask, conversationsTask, m1Task, m2CandidatesTask, knowledgeTask, templatesTask, m3RuntimeTask];
  await Promise.all(tasks);
  if (!isMContentSessionCurrent(mContentSessionKey)) {
    throw new Error("M_CONTENT_AUTH_EPOCH_CHANGED");
  }
  return snapshot;
}

/** Narrow shell-badge read: never loads the M1 seat-management bundle. */
export async function fetchMServicePendingConversations(): Promise<SessionConvo[]> {
  const page = await fetchAllSupportConversations();
  return page.records.map(adaptConversation);
}

/** First page uses the server's most-recent ordering and current assignment filter. */
export async function fetchMRecentAdvisorConversations(ownerAdminId: number, signal?: AbortSignal) {
  const owner = supportWireId(ownerAdminId, "recent.ownerAdminId");
  const page = assertConversationPage(await apiRequest<unknown>(`/conversations?readMode=PERSONAL&type=HUMAN&ownerAgentId=${owner}&pageNum=1&pageSize=5`, { signal }));
  return page.records.flatMap((row) => {
    if (!["ADVISOR", "SUPPORT"].includes(upper(row.conversationType, ""))) return [];
    const customerId = row.customerId ?? row.userId;
    if (!Number.isSafeInteger(customerId) || Number(customerId) <= 0 || !row.conversationNo) return [];
    return [{ conversationNo: row.conversationNo, customerId: String(customerId), lastMessage: str(row.lastMessage), lastMessageKind: str(row.lastMessageKind), lastTs: asTs(row.lastMessageAt ?? row.updatedAt), unreadCount: num(row.unreadCount, 0), customerName: row.customerNickname?.trim() || undefined, robot: row.robot === true }];
  });
}

export async function markMConversationRead(no:string,lastSeenMessageId:number,signal:AbortSignal){
  const detail=await apiRequest<{conversation:{status:string;version:number};messages:Array<{id:number;receiptStatus?:string}>}>(`/conversations/${encodeURIComponent(no)}?includeCustomerProfile=false`,{signal});
  if(signal.aborted || detail.messages.find(m=>m.id===lastSeenMessageId)?.receiptStatus==='read')return;
  await apiRequest(`/conversations/${encodeURIComponent(no)}/read`,{method:'POST',signal,body:JSON.stringify({lastSeenMessageId,expectedStatus:detail.conversation.status,expectedVersion:detail.conversation.version})});
}

/**
 * Authoritative M3 reconnect snapshot. The list is fully paged and checked
 * for a stable conversation set; message detail loads when a row is opened.
 */
export async function fetchMConversationSnapshot(signal?: AbortSignal, verifySet = true): Promise<SessionConvo[]> {
  if (!verifySet) return (await fetchAllSupportConversations(signal)).records.map(adaptConversation);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const page = await fetchAllSupportConversations(signal);
    const verification = await fetchAllSupportConversations(signal);
    const beforeIds = page.records.map((row) => row.conversationNo).sort();
    const afterIds = verification.records.map((row) => row.conversationNo).sort();
    if (page.total === verification.total && JSON.stringify(beforeIds) === JSON.stringify(afterIds)) {
      return page.records.map(adaptConversation);
    }
  }
  throw new Error("M3_CONVERSATION_SNAPSHOT_UNSTABLE");
}

export async function fetchM3CustomerConversations(customerId: string, signal?: AbortSignal): Promise<SessionConvo[] | null> {
  const page = assertConversationPage(await apiRequest<unknown>(
    `/conversations?userId=${supportWireId(customerId, "conversation.customerId")}&pageNum=1&pageSize=100`, { signal },
  ));
  const rows = page.records.map(adaptConversation);
  return page.total === rows.length && rows.every(row => row.customerId === customerId) ? rows : null;
}

export function parseM3ReplySnapshot(value: unknown): SessionConvo | undefined {
  // sendConversationReply has already parsed the owner on the successful receipt.
  try { return adaptConversation(assertConversationFields(value)); }
  catch { /* Older reply receipts may only identify the conversation. */ }
}

export async function fetchMConversationDetail(no: string, signal?: AbortSignal, includeCustomerProfile = true): Promise<SessionConvo> {
  const detail = assertConversationDetail(await apiRequest<unknown>(`/conversations/${encodeURIComponent(no)}${includeCustomerProfile ? "" : "?includeCustomerProfile=false"}`, { signal }));
  const conversation = adaptConversation(detail);
  if (conversation.id !== no || !conversation.detailReady) throw new Error("M3_CONVERSATION_DETAIL_INVALID");
  return conversation;
}

export type M3ReadContext = { conversationNo: string; status: string; version: number; lastSeenMessageId: number; alreadyRead: boolean };
export type M3MessagePage = {
  conversation: SessionConvo; messages: SessionMsg[]; hasMore: boolean; nextBeforeMessageId: number | null;
  customerIdentity: CustomerPhoneFields & { customerId: number; userNo: string; nickname: string | null; effectiveLanguage: string; robot: boolean };
  replyContext: { ready: boolean; targets: Array<{ conversationNo: string; throughMessageId: number }> };
  readContexts: M3ReadContext[];
};
export function parseM3MessagePage(value: unknown, no: string): M3MessagePage {
  const invalid = (): never => { throw new Error("M3_MESSAGE_PAGE_INVALID"); };
  const obj = (item: unknown): Record<string, unknown> => item && typeof item === "object" && !Array.isArray(item) ? item as Record<string, unknown> : invalid();
  const positive = (item: unknown): number => Number.isSafeInteger(item) && Number(item) > 0 ? Number(item) : invalid();
  const nonempty = (item: unknown): string => typeof item === "string" && item.trim() ? item : invalid();
  const nullable = (item: unknown): string | null => item === null || typeof item === "string" ? item : invalid();
  const row = obj(value), identity = obj(row.customerIdentity), reply = obj(row.replyContext);
  const customerIdentity = {
    customerId: positive(identity.customerId),
    userNo: nonempty(identity.userNo),
    nickname: nullable(identity.nickname),
    ...parseCustomerPhoneFields(identity),
    effectiveLanguage: parseSupportEffectiveLanguage(identity.effectiveLanguage),
    robot: identity.robot === true,
  };
  if (!Array.isArray(row.messages) || row.messages.length > 10 || typeof row.hasMore !== "boolean" || !Array.isArray(reply.targets) || typeof reply.ready !== "boolean" || !Array.isArray(row.readContexts)) invalid();
  const detail = assertConversationDetail({ conversation: row.conversation, messages: row.messages, historyTruncated: row.hasMore });
  const conversation = adaptConversation({ ...detail, customerProfile: { uid: customerIdentity.userNo, nickname: customerIdentity.nickname ?? undefined, robot: customerIdentity.robot, ...parseCustomerPhoneFields(customerIdentity) } });
  if (conversation.id !== no || conversation.customerId !== String(customerIdentity.customerId)) invalid();
  const rawMessages = row.messages as Array<Record<string, unknown>>;
  const messages = conversation.messages.map((message, index) => ({ ...message, id: positive(message.id), sourceConversationNo: nonempty(rawMessages[index].conversationNo), sourceCreatedAt: String(rawMessages[index].createdAt) }));
  if (new Set(messages.map(message => message.id)).size !== messages.length || messages.some((message, index) => index > 0 && compareM3Messages(messages[index - 1], message) >= 0)) invalid();
  const nextBeforeMessageId = row.nextBeforeMessageId === null ? null : positive(row.nextBeforeMessageId);
  if (row.hasMore ? messages.length !== 10 || nextBeforeMessageId !== messages[0]?.id : nextBeforeMessageId !== null) invalid();
  const targets = (reply.targets as unknown[]).map(item => { const target = obj(item); return { conversationNo: nonempty(target.conversationNo), throughMessageId: positive(target.throughMessageId) }; });
  if (new Set(targets.map(target => target.conversationNo)).size !== targets.length || !reply.ready && targets.length) invalid();
  const readContexts = (row.readContexts as unknown[]).map(item => {
    const context = obj(item), conversationNo = nonempty(context.conversationNo), lastSeenMessageId = positive(context.lastSeenMessageId);
    if (typeof context.alreadyRead !== "boolean" || !["OPEN", "CLOSED", "RESOLVED", "TRANSFERRED"].includes(String(context.status)) || !Number.isSafeInteger(context.version) || Number(context.version) < 0 || !messages.some(message => message.sourceConversationNo === conversationNo && message.id === lastSeenMessageId && message.sourceSenderType === "USER")) invalid();
    return { conversationNo, status: String(context.status), version: Number(context.version), lastSeenMessageId, alreadyRead: context.alreadyRead as boolean };
  });
  if (new Set(readContexts.map(context => context.conversationNo)).size !== readContexts.length) invalid();
  return { conversation, messages, hasMore: row.hasMore as boolean, nextBeforeMessageId, customerIdentity, replyContext: { ready: reply.ready as boolean, targets }, readContexts };
}
/** Resolves the current assignment's thread without changing the historical thread owner. */
export async function resolveMConversationContinuation(no: string, actorId: number) {
  const detail = await fetchMConversationDetail(no);
  const customerId = String(detail.customerId);
  const customer = await supportClient.customerDetail(customerId);
  if (customer.agentAdminId !== actorId || !customer.assignmentId) throw new Error("CONVERSATION_PEER_CHANGED");
  const state = detail.writeState;
  if (!state || state.currentAssignmentAgentId !== String(actorId)) throw new Error("M3_CONVERSATION_DETAIL_INVALID");
  return { customerId, conversationNo: state.writableConversationNo };
}

export async function fetchM3MessagePage(no: string, beforeMessageId?: number, signal?: AbortSignal): Promise<M3MessagePage> {
  const cursor = beforeMessageId === undefined ? "" : `?beforeMessageId=${supportWireId(beforeMessageId, "beforeMessageId")}`;
  return parseM3MessagePage(await apiRequest<unknown>(`/conversations/${encodeURIComponent(no)}/messages${cursor}`, { signal }), no);
}
export async function markM3MessagePageRead(context: M3ReadContext, signal: AbortSignal) {
  if (context.alreadyRead || signal.aborted) return;
  await apiRequest(`/conversations/${encodeURIComponent(context.conversationNo)}/read`, { method: "POST", signal, body: JSON.stringify({ lastSeenMessageId: context.lastSeenMessageId, expectedStatus: context.status, expectedVersion: context.version }) });
}

export async function fetchMSupportAgentsPage(pageNum = 1, pageSize = 5, signal?: AbortSignal): Promise<MSupportAgentPage> {
  const page = await apiRequest<SupportAgentPageView>(`/support-agents/page?pageNum=${encodeURIComponent(String(pageNum))}&pageSize=${encodeURIComponent(String(pageSize))}`, { signal });
  const total = parseSupportCount(page.total, "total");
  if (page.pageNum !== pageNum || page.pageSize !== pageSize
    || !Array.isArray(page.records) || !Array.isArray(page.advisorAssignments)
    || page.records.length !== Math.min(pageSize, Math.max(0, total - (pageNum - 1) * pageSize))
    || new Set(page.records.map(row => row?.adminId)).size !== page.records.length
    || page.records.some(row => !row || typeof row.busy !== "boolean" || typeof row.transferable !== "boolean"
      || !Number.isSafeInteger(row.version) || Number(row.version) < 1
      || !Array.isArray(row.tags) || !row.tags.every(tag => typeof tag === "string")
      || (row.maxConcurrent !== null && (!Number.isSafeInteger(row.maxConcurrent) || Number(row.maxConcurrent) < 0)))) {
    throw new Error("M1_SUPPORT_AGENT_PAGE_MALFORMED");
  }
  return {
    total, pageNum, pageSize,
    records: page.records.map(adaptSupportAgent),
    advisorAssignments: page.advisorAssignments.map(adaptAdvisorAssignment),
  };
}

export async function fetchMSupportWorkbenchSkus(pageNum = 1, pageSize = 100): Promise<OpsSku[]> {
  const page = await apiRequest<AdminPage<SupportWorkbenchSkuView>>(
    `/support-workbench/skus?pageNum=${encodeURIComponent(String(pageNum))}&pageSize=${encodeURIComponent(String(pageSize))}`,
  );
  return asArray<SupportWorkbenchSkuView>(page.records).map(adaptSupportWorkbenchSku);
}

export async function fetchMSupportWorkbenchUsers(query: UserProfileQuery = {}): Promise<AdminPage<User360Profile>> {
  return fetchSupportUsersPage("users", query);
}

export async function fetchMAdvisorBindingUsers(query: UserProfileQuery = {}): Promise<AdminPage<MAdvisorBindingUser>> {
  const pageNum = query.pageNum ?? 1;
  const pageSize = query.pageSize ?? 10;
  const { includeRobots: _includeRobots, ...rest } = query;
  void _includeRobots;
  const page = await apiRequest<AdminPage<unknown>>(
    `/support-workbench/advisor-users${supportWorkbenchQueryString({ ...rest, pageNum, pageSize })}`,
  );
  return {
    total: num(page.total, 0),
    pageNum: num(page.pageNum, pageNum),
    pageSize: num(page.pageSize, pageSize),
    records: asArray<unknown>(page.records).map(assertAdvisorBindingUser),
  };
}

async function fetchSupportUsersPage(endpoint: "users", query: UserProfileQuery): Promise<AdminPage<User360Profile>> {
  const pageNum = query.pageNum ?? 1;
  const pageSize = query.pageSize ?? 10;
  const { includeRobots: _includeRobots, ...rest } = query;
  void _includeRobots;
  const page = await apiRequest<AdminPage<User360Profile>>(
    `/support-workbench/${endpoint}${supportWorkbenchQueryString({ ...rest, pageNum, pageSize })}`,
  );
  return {
    total: num(page.total, 0),
    pageNum: num(page.pageNum, pageNum),
    pageSize: num(page.pageSize, pageSize),
    records: asArray<User360Profile>(page.records).map(row => ({ ...row, ...parseCustomerPhoneFields(row), robot: row.robot === true })),
  };
}

export function buildMLegacyParams(data: MContentData): Record<string, string> {
  const params: Record<string, string> = {
    "I.support.tickets": JSON.stringify(data.tickets),
    "I.support.sla": JSON.stringify(data.sla),
    "I.support.faqs": JSON.stringify(data.faqs),
    "I.support.faqLastModifiedBy": data.faqLastModifiedBy == null ? "" : JSON.stringify(data.faqLastModifiedBy),
    "I.support.faqLastModifiedByIdentity": data.faqLastModifiedByIdentity == null ? "" : JSON.stringify(data.faqLastModifiedByIdentity),
    "I.support.agents": JSON.stringify(data.supportAgents),
    "I.support.agentsAvailable": data.supportAgentsAvailable ? "1" : "0",
    "I.support.agentsError": data.supportAgentsError,
    "I.support.agentsReadError": data.supportAgentsReadError ?? "",
    "I.support.ticketAssigneeCandidates": JSON.stringify(data.ticketAssigneeCandidates),
    "I.support.ticketAssigneeCandidatesAvailable": data.ticketAssigneeCandidatesAvailable ? "1" : "0",
    "I.support.advisorAssignments": JSON.stringify(data.advisorAssignments),
    "I.session.convos": JSON.stringify(data.conversations),
    "I.session.inboxVersion": data.inbox?.version ?? "",
    "I.session.inboxMode": data.inbox?.mode ?? "",
    "I.session.summary": data.inbox?.summary ? JSON.stringify(data.inbox.summary) : "",
    "I.session.categories": JSON.stringify(data.categories),
    "I.session.scripts": JSON.stringify(data.scripts),
    "I.session.replyTemplates": JSON.stringify(data.replyTemplates),
    "I.session.transferTargets": JSON.stringify(data.transferTargets),
    "I.support.loadWarnings": JSON.stringify(data.loadWarnings),
    "I.support.ticketsAvailable": data.ticketsAvailable ? "1" : "0",
    "I.session.conversationsAvailable": data.conversationsAvailable ? "1" : "0",
    "I.session.conversationsError": data.conversationsError ?? "",
    "I.session.conversationsDenied": data.conversationsDenied ? "1" : "0",
    "I.session.conversationsFailure": data.conversationsFailure ?? "",
    "I.support.knowledgeAvailable": data.knowledgeAvailable ? "1" : "0",
    "I.support.knowledgeError": data.knowledgeError ?? "",
    "I.session.templatesAvailable": data.sessionTemplatesAvailable ? "1" : "0",
    "I.session.advisor.policy.enabled": data.advisorPolicy.enabled,
    "I.session.advisor.policy.delayMs": String(data.advisorPolicy.delayMs),
    "I.session.advisor.policy.cooldownHours": String(data.advisorPolicy.cooldownHours),
    "I.session.advisor.policy.maxPerSession": String(data.advisorPolicy.maxPerSession),
    "I.session.advisor.policy.audience": data.advisorPolicy.audience,
    "I.session.workbench.timeoutFallback": data.workbenchPolicy.timeoutFallback,
    "I.session.audienceOptions": JSON.stringify(data.audienceOptions),
    "I.session.segmentFields": JSON.stringify(data.segmentFields),
  };
  if (data.loadConfigAvailable) {
    params["I.support.load.version"] = String(data.loadConfig.version);
    params["I.support.load.autoBalance"] = data.loadConfig.autoBalance ? "1" : "0";
    params["I.support.load.defaultCap"] = String(data.loadConfig.defaultCap);
    params["I.support.load.burstCap"] = String(data.loadConfig.burstCap);
    params["I.support.load.warnPct"] = String(data.loadConfig.warnPct);
    params["I.support.load.quietHourBalance"] = data.loadConfig.quietHourBalance ? "1" : "0";
    params["I.support.load.overflowQueue"] = data.loadConfig.overflowQueue;
  }
  data.categories.forEach((cat) => {
    params[`I.session.cat.${cat.type}.enabled`] = cat.enabled ? "on" : "off";
  });
  data.scripts.forEach((script) => {
    params[`I.session.script.${script.id}.status`] = script.status;
    params[`I.session.script.${script.id}.audience`] = data.scriptAudience[script.id] || "";
  });
  data.replyTemplates.forEach((tpl) => {
    params[`I.session.tpl.${tpl.id}.status`] = tpl.status;
  });
  data.supportAgents.forEach((agent) => {
    const state = data.agentState[agent.id] ?? { cap: agent.maxConcurrent, busy: agent.busy };
    if (state.cap !== null) params[`I.support.agent.${agent.name}.cap`] = String(state.cap);
    params[`I.support.agent.${agent.name}.busy`] = agent.busy ? "1" : "0";
  });
  Object.entries(data.agentState).forEach(([id, state]) => {
    if (data.supportAgents.some((agent) => agent.id === id)) return;
    if (state) {
      if (state.cap !== null) params[`I.support.agent.${id}.cap`] = String(state.cap);
      params[`I.support.agent.${id}.busy`] = state.busy ? "1" : "0";
    }
  });
  return params;
}

export function adminIdForAgent(name: string, data?: MContentData | null) {
  const agent = data?.supportAgents.find((item) => item.name === name || item.id === name);
  if (agent) return agent.adminId;
  return data?.ticketAssigneeCandidates.find((item) => item.name === name)?.adminId ?? 0;
}

export function agentIdForName(name: string, data?: MContentData | null) {
  const agent = data?.supportAgents.find((item) => item.name === name || item.id === name);
  if (agent) return agent.id;
  const fallback = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  return fallback || "agent";
}

function readMConversationTicketResult(value: unknown, conversationNo: string) {
  const result = supportObject(value, "conversation.ticketResult");
  const created = result.ticket === undefined ? result : supportObject(supportObject(result.ticket, "conversation.ticketDetail").ticket, "conversation.ticket");
  if (result.ticket !== undefined && (supportObject(result.conversation, "conversation.ticketSource").conversationNo !== conversationNo || created.sourceConversationNo !== conversationNo)) throw new Error("M3_TICKET_SOURCE_MISMATCH");
  if (typeof created.ticketNo !== "string" || !created.ticketNo.trim()) throw new Error("M3_TICKET_RESULT_MALFORMED");
  return { ticketNo: created.ticketNo };
}

const requestMContent = apiRequest;
export const createMContentActions = (apiRequest = requestMContent) => ({
  updateLoadConfig(payload: MLoadConfigWrite, reason: string, idempotencyKey?: string) {
    return apiRequest<Record<string, unknown>>("/tickets/load-config", {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason(payload, reason)),
    });
  },
  rebalanceLoad(agents: Array<Record<string, unknown>>, expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<Record<string, unknown>>("/tickets/load-config/rebalance", {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ agents, expectedVersion }, reason)),
    });
  },
  createTicket(ticket: {
    userId?: number;
    category: SupportTicketCategory;
    priority: SupportTicketPriority;
    title: string;
    body: string;
    assignedAdminId: number;
    assignedAdminName: string;
  }, reason: string, idempotencyKey?: string) {
    return apiRequest<SupportTicketDetail>("/tickets", {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ ...ticket, category: ticket.category.toUpperCase(), priority: toBackendTicketPriority(ticket.priority) }, reason)),
    });
  },
  replyTicket(ticketNo: string, body: string, expectedStatus: SupportTicketStatus, expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<SupportTicketDetail>(`/tickets/${encodeURIComponent(ticketNo)}/replies`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({
        body,
        expectedStatus: toBackendTicketStatus(expectedStatus),
        expectedVersion,
      }, reason)),
    });
  },
  updateTicketStatus(ticketNo: string, statusValue: SupportTicketStatus, expectedStatus: SupportTicketStatus, expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<SupportTicketDetail>(`/tickets/${encodeURIComponent(ticketNo)}/status`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({
        status: toBackendTicketStatus(statusValue),
        expectedStatus: toBackendTicketStatus(expectedStatus),
        expectedVersion,
      }, reason)),
    });
  },
  updateTicketPriority(ticketNo: string, priority: SupportTicketPriority, expectedStatus: SupportTicketStatus, expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<SupportTicketDetail>(`/tickets/${encodeURIComponent(ticketNo)}/priority`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({
        priority: toBackendTicketPriority(priority),
        expectedStatus: toBackendTicketStatus(expectedStatus),
        expectedVersion,
      }, reason)),
    });
  },
  assignTicket(ticketNo: string, assignedAdminName: string, assignedAdminId: number, expectedStatus: SupportTicketStatus, expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<SupportTicketDetail>(`/tickets/${encodeURIComponent(ticketNo)}/assignee`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({
        assignedAdminId,
        assignedAdminName,
        expectedStatus: toBackendTicketStatus(expectedStatus),
        expectedVersion,
      }, reason)),
    });
  },
  archiveTicket(ticketNo: string, archived: boolean, expectedStatus: SupportTicketStatus, expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<SupportTicketDetail>(`/tickets/${encodeURIComponent(ticketNo)}/archive`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({
        archived,
        expectedStatus: toBackendTicketStatus(expectedStatus),
        expectedVersion,
      }, reason)),
    });
  },
  escalateTicket(
    ticketNo: string,
    owner: { ownerAgentId: string; ownerAgentName: string },
    expectedStatus: SupportTicketStatus,
    expectedVersion: number,
    reason: string,
    idempotencyKey?: string,
  ) {
    return apiRequest<{ ticket?: SupportTicketDetail; conversation?: ContentConversationView }>(`/tickets/${encodeURIComponent(ticketNo)}/escalate`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({
        ...owner,
        expectedStatus: toBackendTicketStatus(expectedStatus),
        expectedVersion,
      }, reason)),
    });
  },
  addInternalNote(ticketNo: string, body: string, expectedStatus: SupportTicketStatus, expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<SupportTicketDetail>(`/tickets/${encodeURIComponent(ticketNo)}/internal-notes`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({
        body,
        expectedStatus: toBackendTicketStatus(expectedStatus),
        expectedVersion,
      }, reason)),
    });
  },
  replyConversation(conversationNo: string, body: string, expectedStatus: SessionConvo["status"], expectedVersion: number, reason: string, idempotencyKey?: string, message?: Pick<SessionMsg, "kind" | "attachmentId" | "intent" | "replyTargets" | "clientMessageId"> & { expectedAssignmentId?: string | null }) {
    return apiRequest<ContentConversationView>(`/conversations/${encodeURIComponent(conversationNo)}/replies`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ body, kind: message?.kind ?? "TEXT", attachmentId: message?.attachmentId, intent: message?.intent ?? "SERVICE", clientMessageId: message?.clientMessageId, replyTargets: message?.replyTargets, expectedAssignmentId: supportWireId(message?.expectedAssignmentId, "conversation.expectedAssignmentId"), expectedStatus: toBackendConversationStatus(expectedStatus), expectedVersion }, reason)),
    });
  },
  updateConversationStatus(conversationNo: string, statusValue: SessionConvo["status"], expectedStatus: SessionConvo["status"], expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<ContentConversationView>(`/conversations/${encodeURIComponent(conversationNo)}/status`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({
        status: toBackendConversationStatus(statusValue),
        expectedStatus: toBackendConversationStatus(expectedStatus),
        expectedVersion,
      }, reason)),
    });
  },
  archiveConversation(conversationNo: string, archived: boolean, expectedStatus: SessionConvo["status"], expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<ContentConversationView>(`/conversations/${encodeURIComponent(conversationNo)}/archive`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ archived, expectedStatus: toBackendConversationStatus(expectedStatus), expectedVersion }, reason)),
    });
  },
  archiveConversations(conversationNos: string[], expectedVersions: Record<string, number>, reason: string, idempotencyKey?: string) {
    return apiRequest<ContentConversationView[]>("/conversations/archive/batch", {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ conversationNos, expectedVersions }, reason)),
    });
  },
  addCustomerTag(conversationNo: string, tag: string, reason: string, idempotencyKey?: string) {
    return apiRequest<string[]>(`/conversations/${encodeURIComponent(conversationNo)}/customer-tags`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ tag }, reason)),
    });
  },
  removeCustomerTag(conversationNo: string, tag: string, reason: string, idempotencyKey?: string) {
    return apiRequest<string[]>(`/conversations/${encodeURIComponent(conversationNo)}/customer-tags`, {
      method: "DELETE",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ tag }, reason)),
    });
  },
  addCustomerNote(conversationNo: string, text: string, reason: string, idempotencyKey?: string) {
    return apiRequest<{ id?: string; ts?: number; author?: string; authorIdentity?: AdminIdentity | null; text?: string }>(`/conversations/${encodeURIComponent(conversationNo)}/customer-notes`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ text }, reason)),
    });
  },
  removeCustomerNote(conversationNo: string, noteId: string, reason: string, idempotencyKey?: string) {
    return apiRequest<unknown>(`/conversations/${encodeURIComponent(conversationNo)}/customer-notes/${encodeURIComponent(noteId)}`, {
      method: "DELETE",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({}, reason)),
    });
  },
  transferConversation(conversationNo: string, transfer: SessionConvo["transfer"], expectedStatus: SessionConvo["status"], expectedVersion: number, reason: string, idempotencyKey?: string) {
    const target = transfer?.to;
    const body =
      target?.kind === "agent"
        ? { targetType: "agent", targetId: target.agentId, targetName: target.name }
        : target?.kind === "queue"
          ? { targetType: "queue", targetId: target.queue, targetName: target.queue }
          : { targetType: "standby", targetId: "standby-pool", targetName: "备勤池" };
    return apiRequest<ContentConversationView>(`/conversations/${encodeURIComponent(conversationNo)}/transfer`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ ...body, expectedStatus: toBackendConversationStatus(expectedStatus), expectedVersion }, transfer?.reason || reason)),
    });
  },
  acceptTransfer(conversationNo: string, expectedStatus: ConversationExpectedStatus, expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<ContentConversationView>(`/conversations/${encodeURIComponent(conversationNo)}/transfer/accept`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ expectedStatus: toBackendConversationStatus(expectedStatus), expectedVersion }, reason)),
    });
  },
  returnTransfer(conversationNo: string, target: "from" | "standby", expectedStatus: ConversationExpectedStatus, expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<ContentConversationView>(`/conversations/${encodeURIComponent(conversationNo)}/transfer/return`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ target, expectedStatus: toBackendConversationStatus(expectedStatus), expectedVersion }, reason)),
    });
  },
  waitTransfer(conversationNo: string, expectedStatus: ConversationExpectedStatus, expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<ContentConversationView>(`/conversations/${encodeURIComponent(conversationNo)}/transfer/wait`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ expectedStatus: toBackendConversationStatus(expectedStatus), expectedVersion }, reason)),
    });
  },
  initiateConversation(convo: {
    conversationType: SessionConvo["type"];
    userId?: number;
    ownerAgentId?: string;
    ownerAgentName: string;
    openingText: string;
  }, reason: string, idempotencyKey?: string) {
    return apiRequest<ContentConversationView>("/conversations", {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ ...convo, ownerAgentId: convo.ownerAgentId || agentIdForName(convo.ownerAgentName), conversationType: convo.conversationType.toUpperCase() }, reason)),
    });
  },
  convertConversationToTicket(conversationNo: string, ticket: {
    category: SupportTicketCategory;
    priority: SupportTicketPriority;
    title: string;
    assignedAdminId?: number;
    assignedAdminName: string;
    expectedStatus: SessionConvo["status"];
    expectedVersion: number;
  }, reason: string, idempotencyKey?: string) {
    return apiRequest<unknown>(`/conversations/${encodeURIComponent(conversationNo)}/ticket`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ ...ticket, expectedStatus: toBackendConversationStatus(ticket.expectedStatus), category: ticket.category.toUpperCase(), priority: toBackendTicketPriority(ticket.priority) }, reason)),
    }).then((value) => readMConversationTicketResult(value, conversationNo));
  },
  updateSupportAgentProfile(adminId: number, profile: {
    serviceTypes?: MSupportServiceType[];
    tags?: string[];
    maxConcurrent?: number;
    maxConcurrentUnlimited?: boolean;
    enabled?: boolean;
    transferable?: boolean;
    busy?: boolean;
    expectedVersion: number;
  }, reason: string, idempotencyKey?: string) {
    return apiRequest<MSupportAgent>(`/support-agents/${encodeURIComponent(String(adminId))}/profile`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason(profile, reason)),
    }).then(row => ({ ...row, ...supportRosterAccount(row.name, row) }));
  },
  assignSupportSeat(adminId: number, seat: {
    position: string;
    serviceTypes?: MSupportServiceType[];
    tags?: string[];
    maxConcurrent?: number;
    maxConcurrentUnlimited?: boolean;
    enabled?: boolean;
    transferable?: boolean;
    busy?: boolean;
    userIds?: number[];
    expectedVersion: number;
  }, reason: string, idempotencyKey?: string) {
    return apiRequest<MSupportAgent>(`/support-agents/${encodeURIComponent(String(adminId))}/seat-assignment`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason(seat, reason)),
    });
  },
  assignAdvisorUser(adminId: number, userId: number, reason: string) {
    return apiRequest<MAdvisorAssignment>(`/support-agents/${encodeURIComponent(String(adminId))}/assignments`, {
      method: "POST",
      body: JSON.stringify(withReason({ userId }, reason)),
    });
  },
  async assignAdvisorUsers(adminId: number, userIds: number[], reason: string, idempotencyKey?: string) {
    const normalizedUserIds = Array.from(new Set(userIds
      .map((userId) => Number(userId))
      .filter((userId) => Number.isFinite(userId) && userId > 0)));
    return apiRequest<MAdvisorAssignment[]>(`/support-agents/${encodeURIComponent(String(adminId))}/assignments/batch`, {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ userIds: normalizedUserIds }, reason)),
    });
  },
  deactivateAdvisorAssignment(adminId: number, assignmentId: number, reason: string, idempotencyKey?: string) {
    return apiRequest<MAdvisorAssignment>(`/support-agents/${encodeURIComponent(String(adminId))}/assignments/${encodeURIComponent(String(assignmentId))}`, {
      method: "DELETE",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({}, reason)),
    });
  },
  createFaq(faq: Omit<SupportFaq, "id" | "updatedAt" | "version">, reason: string, idempotencyKey?: string) {
    const { version: _version, ...payload } = faq as Omit<SupportFaq, "id" | "updatedAt">;
    return apiRequest<SupportFaqView>("/knowledge/faqs", {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason(payload, reason)),
    });
  },
  updateFaq(faq: SupportFaq, before: SupportFaq, reason: string, idempotencyKey?: string) {
    const { id, updatedAt: _updatedAt, version: _version, ...payload } = faq;
    return apiRequest<SupportFaqView>(`/knowledge/faqs/${encodeURIComponent(faq.id)}`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ ...payload, expectedStatus: before.status, expectedVersion: before.version }, reason)),
    });
  },
  updateFaqStatus(id: string, nextStatus: SupportFaq["status"], expectedStatus: SupportFaq["status"], expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<SupportFaqView>(`/knowledge/faqs/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ status: nextStatus, expectedStatus, expectedVersion }, reason)),
    });
  },
  deleteFaq(id: string, expectedStatus: SupportFaq["status"], expectedVersion: number, reason: string, idempotencyKey?: string) {
    return apiRequest<void>(`/knowledge/faqs/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ expectedStatus, expectedVersion }, reason)),
    });
  },
  updateSla(row: SupportSla, expectedVersion: number, reason: string, idempotencyKey?: string) {
    const { version: _version, ...payload } = row;
    return apiRequest<SupportSlaView>(`/knowledge/sla/${encodeURIComponent(row.category)}`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ ...payload, expectedVersion }, reason)),
    });
  },
  updateCategory(type: SessionType, enabled: boolean, expectedEnabled: boolean, reason: string, idempotencyKey?: string) {
    return apiRequest<SessionCategoryView>(`/session-templates/categories/${encodeURIComponent(type)}`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ enabled, expectedEnabled }, reason)),
    });
  },
  updateAdvisorPolicy(field: string, value: string, expectedValue: string, reason: string, idempotencyKey?: string) {
    return apiRequest<SessionAdvisorPolicyView>(`/session-templates/advisor-policy/${encodeURIComponent(field)}`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ value, expectedValue }, reason)),
    });
  },
  updateWorkbenchPolicy(field: string, value: string, expectedValue: string, reason: string, idempotencyKey?: string) {
    return apiRequest<SessionWorkbenchPolicyView>(`/session-templates/workbench-policy/${encodeURIComponent(field)}`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ value, expectedValue }, reason)),
    });
  },
  createScript(script: { scriptGroup: AdvisorScript["group"]; text: string; ctaPath: string; audience: string; status: AdvisorScript["status"] }, reason: string, idempotencyKey?: string) {
    return apiRequest<SessionScriptView>("/session-templates/scripts", {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason(script, reason)),
    });
  },
  updateScriptStatus(scriptId: string, nextStatus: AdvisorScript["status"], expectedStatus: AdvisorScript["status"], reason: string, idempotencyKey?: string) {
    return apiRequest<SessionScriptView>(`/session-templates/scripts/${encodeURIComponent(scriptId)}/status`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ status: nextStatus, expectedStatus }, reason)),
    });
  },
  updateScriptAudience(scriptId: string, audience: string, expectedAudience: string, reason: string, idempotencyKey?: string) {
    return apiRequest<SessionScriptView>(`/session-templates/scripts/${encodeURIComponent(scriptId)}/audience`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ audience, expectedAudience }, reason)),
    });
  },
  createReplyTemplate(template: { type: SessionReplyTpl["type"]; text: string; status: SessionReplyTpl["status"] }, reason: string, idempotencyKey?: string) {
    return apiRequest<SessionReplyTemplateView>("/session-templates/reply-templates", {
      method: "POST",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason(template, reason)),
    });
  },
  updateReplyTemplateStatus(templateId: string, nextStatus: SessionReplyTpl["status"], expectedStatus: SessionReplyTpl["status"], reason: string, idempotencyKey?: string) {
    return apiRequest<SessionReplyTemplateView>(`/session-templates/reply-templates/${encodeURIComponent(templateId)}/status`, {
      method: "PATCH",
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      body: JSON.stringify(withReason({ status: nextStatus, expectedStatus }, reason)),
    });
  },
});

export const mContentActions = createMContentActions();
