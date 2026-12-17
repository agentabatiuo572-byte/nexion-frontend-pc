"use client";

/**
 * M5 话术与模板配置 — 会话类别启停 + 顾问 AutoPushPolicy + 受众圈定 + 话术库 + 即时回复模板(helpdesk 设计稿,由 I9 迁出)。
 * 类别 / 顾问策略 / 话术 / 回复模板读写走后端 content/session-template 接口。
 * I.session.* 为 M 容器传入的视图适配键。
 * ai(Nova)类别推送/模板归 I2,本页只渲染只读「I2 管」。高敏配置:变更走确认 + 理由。
 */
import { useReach } from "@/lib/nav/use-reach";
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { Archive, CheckCircle2, CircleOff, Headset, Lock, Megaphone, MessageSquareText, MessagesSquare, PauseCircle, Plus, SlidersHorizontal, Upload, Zap } from "lucide-react";
import {
  AdminIdentityInline, adminIdentityFullText, adminIdentityToastText,
  BlockState, Button, Cell, Change, Check, CheckGroup, ConfigList, ConfigRow, DiffField, Explain, Fact, Facts, Field, IconTip, IrreversibleTag, KeepText, Modal as RdModal, Notice, NumberInput,
  PageTabs, Pager as RdPager, Panel, Segments, StatusTag, Table, TableLoading, TableMessage, Td, Textarea, Th, Tr, useTabIds, type TabIds,
} from "@/app/components/rd";
import { SupportAvatar, advisorAvatarPath } from "./support-avatar";
import { ContentStatusTag, M5PendingWrites, type M5Tab } from "./m5-views";
import { AgentProfileImSection, RosterImCell, imToolLabel, validateImDraft, type MSupportImTool } from "./m-im-views";
import { useMOperationReason } from "./m-operation-reason";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { MContentReadError } from "@/lib/admin/m-support-read-contract";
import { MAuditLink, MReleaseModal } from "./m-release";
import { VerifiedReleaseButton } from "../verified-release";
import { mRecoveryView } from "@/lib/admin/m-recovery-copy";
import { advisorAssignmentObject, sharedWriteBody } from "@/lib/admin/m-shared-write-recovery";
import { recoveryNext } from "@/lib/admin/recovery-next";
import { compactSupportBoardValue } from "./support-leaderboard";
import { advisorAccountShown } from "@/lib/admin/support-advisor-contract";
import { rebaseRecoverySet } from "@/lib/admin/abe-recovery-access";
import { joinRead } from "@/lib/admin/join-read";
import { displayAdminError, displayAdminReadError, formatAdminApiError } from "@/lib/admin/error-messages";
import { Icon, Modal, Toggle, type IconName } from "../design-kit";
import {
  buildM5Command, explicitMContentRejectionCode, sendM5Command,
  fetchMAdvisorBindingUsers,
  type MAdvisorBindingUser,
  fetchMSupportAgentsPage,
  scriptGroupLabel,
  type MAdvisorAssignment,
  type MSupportAgentPage,
  type MSupportAgent,
  type MSupportServiceType,
} from "@/lib/admin/m-client";
import { mCommands, type MCommandRecord } from "@/lib/admin/m-pending-commands";
import type { M5Command, M5ProfileSnapshot } from "@/lib/admin/m5-command";
import { OutcomeUnknownError } from "@/lib/admin/outcome-classification";
import { isRetryExpired, RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { supportAnalyticsClient } from "@/lib/admin/support-analytics-client";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import {
  type AdvisorScript,
  type SessionCategory,
  type SessionReplyTpl,
  type SessionType,
} from "./data";
import type { ActionConfirmReq, MCtx, M5ReadHandle, MWriteFailure } from "./types";
import { customerIdentityDisplay } from "@/lib/admin/customer-phone";
import { useCustomerPhoneAccess } from "@/lib/admin/customer-phone-access";

const CAT_KEY = (t: SessionType) => `I.session.cat.${t}.enabled`;
const POLICY_KEY = (f: string) => `I.session.advisor.policy.${f}`;
const SCRIPT_KEY = (id: string) => `I.session.script.${id}.status`;
const SCRIPT_AUDIENCE_KEY = (id: string) => `I.session.script.${id}.audience`;
const TPL_KEY = (id: string) => `I.session.tpl.${id}.status`;
const CATEGORY_LIST_KEY = "I.session.categories";
const SCRIPT_LIST_KEY = "I.session.scripts";
const REPLY_TEMPLATE_LIST_KEY = "I.session.replyTemplates";
const AGENT_LIST_KEY = "I.support.agents";
const ASSIGNMENT_LIST_KEY = "I.support.advisorAssignments";
const SUPPORT_USER_PAGE_SIZE = 8;
// PATCH /profile：控制器和 updateProfile 在进入幂等回放前就可能拒绝这次发送。
const PROFILE_PRECHECK_FORBIDDEN = new Set([
  "SUPPORT_AGENT_IM_FORBIDDEN", "SUPPORT_SEAT_MANAGEMENT_FORBIDDEN", "SUPPORT_SEAT_ASSIGNMENT_FORBIDDEN",
  "SUPPORT_SEAT_ASSIGNMENT_SELF_FORBIDDEN", "SUPPORT_SEAT_MANAGER_ASSIGNMENT_SUPER_ONLY",
]);
function profileResponseStatus(error: MContentReadError) {
  return error.status === 200 ? error.apiCode : error.status;
}
const scriptI18nKey = (id: string) => `conversation.script.${id.toLowerCase()}`;
const templateI18nKey = (id: string) => `conversation.template.${id.toLowerCase()}`;

const DEFAULT_ADVISOR_POLICY = { enabled: "off", delayMs: 1500, cooldownHours: 24, maxPerSession: 1 };
const ADVISOR_AUTOPUSH_EXECUTOR_AVAILABLE = false;

const CAT_ICON: Record<SessionType, IconName> = { advisor: "users", support: "bell", ai: "power" };
const SEAT_LABEL: Record<string, string> = { MANAGER: "客服主管（管理资格）", DEDICATED: "专属客服", GENERAL: "专属客服", SUPERVISOR: "客服主管（管理资格）" };
const seatLabel = (position: string) => Object.hasOwn(SEAT_LABEL, position) ? SEAT_LABEL[position] : position.includes("主管") ? "客服主管（管理资格）" : "专属客服";

function SensTag() {
  return (
    <span className="sens-tag">
      <Icon name="shield" size={12} />
      敏感 · 需理由
    </span>
  );
}
function Sw({ on, onClick, label, disabled = false }: { on: boolean; onClick: () => void; label: string; disabled?: boolean }) {
  return <button type="button" className={`sw${on ? " on" : ""}`} role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick} />;
}
function parseParamArray<T>(raw: string | undefined, fallback: T[]): T[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}
function totalPages(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}
function clampPage(page: number, total: number, pageSize: number): number {
  return Math.min(Math.max(1, page), totalPages(total, pageSize));
}
function conflictingRosterPage(page: MSupportAgentPage, overview: MSupportAgent[]) {
  return page.records.some(agent => {
    const match = overview.find(row => row.adminId === agent.adminId);
    return match && match.version === agent.version && (
      match.seatType !== agent.seatType || match.maxConcurrent !== agent.maxConcurrent
      || match.enabled !== agent.enabled || match.transferable !== agent.transferable || match.busy !== agent.busy
      || match.imTool !== agent.imTool || match.imLink !== agent.imLink
      || match.tags.length !== agent.tags.length || match.tags.some(tag => !agent.tags.includes(tag))
    );
  });
}
function pageSlice<T>(rows: T[], page: number, pageSize: number): T[] {
  const start = (clampPage(page, rows.length, pageSize) - 1) * pageSize;
  return rows.slice(start, start + pageSize);
}

function isDedicatedSupportAgent(agent: MSupportAgent): boolean {
  return agent.enabled;
}

/**
 * 自动验收占位内容识别。M5 的自动验收脚本会写入 `M5RA<时间戳> 顾问主动话术` /
 * `M5RA<时间戳> 即时回复模板` 这类编号化文案并归档;它们不是业务草稿也不是正式话术,
 * 正式列表始终筛除这些记录；过滤不会删除或修改原记录。
 */
const AUTO_ACCEPTANCE_PLACEHOLDER = /^M5RA\d{6,}\s*(?:顾问主动话术|即时回复模板)?$/;

function isAutoAcceptancePlaceholder(text: string): boolean {
  return AUTO_ACCEPTANCE_PLACEHOLDER.test(text.trim());
}

function isSupportSupervisor(mode: string | null): boolean {
  return mode === "MANAGED";
}

function Pager({
  page,
  total,
  pageSize,
  onPage,
  available = true,
}: {
  page: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
  available?: boolean;
}) {
  const pages = totalPages(total, pageSize);
  const safePage = clampPage(page, total, pageSize);
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(total, safePage * pageSize);
  return (
    <div className="row m5-pager" style={{ justifyContent: "flex-end", gap: 8, padding: "10px 12px 4px", borderTop: total > 0 ? "1px solid var(--border)" : "none" }}>
      <span className="dim2" style={{ fontSize: 11.5, marginRight: "auto" }}>
        {!available ? "-" : total === 0 ? "暂无记录" : `${start}-${end} / ${total}`}
      </span>
      <button type="button" className="btn btn-sec btn-sm" disabled={safePage <= 1} onClick={() => onPage(safePage - 1)}>
        <span style={{ display: "inline-flex", transform: "rotate(180deg)" }}><Icon name="chevron" size={14} /></span>
        上一页
      </button>
      <span className="mono" style={{ minWidth: 54, textAlign: "center", fontSize: 12, color: "var(--ink-3)" }}>{available ? `${safePage} / ${pages}` : "-"}</span>
      <button type="button" className="btn btn-sec btn-sm" disabled={safePage >= pages} onClick={() => onPage(safePage + 1)}>
        下一页
        <Icon name="chevron" size={14} />
      </button>
    </div>
  );
}

const POLICY_HINT: Record<string, string> = {
  delayMs: "0–60000 的整数，单位毫秒（1000 毫秒 = 1 秒）",
  cooldownHours: "1–720 的整数，单位小时",
  maxPerSession: "0–20 的整数，单位条",
};

export type M5ScriptsSummary = { readReady: boolean; contentAvailable: boolean; published: number; draft: number; archived: number; agentsAvailable: boolean; agentsOpen: number; agentsBusy: number; agentsTotal: number; pending: number };

export function M5Scripts({ ctx, tab, ids, showSeatOperations = true, showSeatProfiles = false, onSummary, hasData = true, readRef, fallback }: { ctx: MCtx; tab: M5Tab; ids: TabIds; showSeatOperations?: boolean; showSeatProfiles?: boolean; onSummary?: (summary: M5ScriptsSummary) => void; hasData?: boolean; readRef: Ref<M5ReadHandle>; fallback?: ReactNode }) {
  const reach = useReach();
  const { pget, toast } = ctx;
  const [pendingRevision, setPendingRevision] = useState(0);
  const [needsRead, setNeedsRead] = useState(false);
  const [templateReading, setTemplateReading] = useState(false);
  const [templateError, setTemplateError] = useState("");
  const templateRead = useRef<Promise<boolean> | null>(null);
  const rosterRead = useRef<Promise<boolean> | null>(null);
  const [profileRecovery, setProfileRecovery] = useState<MCommandRecord>();
  const restoring = useRef<MCommandRecord | undefined>(undefined);
  const activeConfirm = useRef<{ original?: MCommandRecord; request?: ActionConfirmReq }>({});
  const inFlight = useRef(false);
  const currentWrite = useRef<((key: string, value: string, meta: { action: string; reason: string; commandKey?: string }, successMessage: string) => Promise<boolean>) | null>(null);
  const commitM5Write = (key: string, value: string, meta: { action: string; reason: string; commandKey?: string }, successMessage: string) => currentWrite.current!(key, value, meta, successMessage);
  const pendingCommands = pendingRevision === 0 ? [] : mCommands.list().filter(row => row.m5?.actorId === useAdminAuth.getState().session?.adminId
    || !row.m5 && !row.faq && /^cmd\|(?:m5:|I\.session\.(?:cat\.|advisor\.policy\.|script\.|tpl\.|replyTemplates)|I\.support\.agentProfile)/.test(row.fingerprint));
  const syncPending = () => setPendingRevision(value => value + 1);
  useEffect(syncPending, []);
  useEffect(() => {
    const next = pendingCommands.map(row => row.expiresAt).filter(deadline => deadline > Date.now()).sort((a, b) => a - b)[0];
    if (next === undefined) return;
    const timer = window.setTimeout(syncPending, next - Date.now());
    return () => window.clearTimeout(timer);
  }, [pendingCommands]);
  const blocked = (key: string, adminId?: number) => pendingCommands.some(row => !row.m5 || row.m5.resource === (adminId ? `profile:${adminId}` : key));
  const openActionConfirm = (request: ActionConfirmReq) => {
    const state = { original: restoring.current };
    activeConfirm.current = state;
    const confirmation: ActionConfirmReq = { ...request,
      initialReason: state.original?.m5?.reason,
      edit: request.edit && { ...request.edit, initialValue: state.original?.m5 ? recoveredEditValue(state.original.m5) : request.edit.initialValue },
      getPendingReason: () => state.original?.m5 && mCommands.list().some(row => row.commandKey === state.original?.commandKey) ? state.original.m5.reason : undefined,
      blockedReason: state.original && (isRetryExpired(state.original) ? RETRY_EXPIRED_TEXT : state.original.m5 && !canRetry(state.original.m5) ? "这个账号没有这项操作的权限，请联系超级管理员。" : undefined),
      run: async (reason, value, businessValue) => state.original?.m5
        ? commitOriginal(state.original, true) : request.run(reason, value, businessValue),
    };
    activeConfirm.current.request = confirmation;
    ctx.openActionConfirm(confirmation);
  };
  const recoveredEditValue = (command: M5Command) => {
    const body = JSON.parse(command.request.body);
    return command.key.startsWith("I.session.advisor.policy.") ? body.value : body.text;
  };
  const currentRole = useAdminAuth((s) => s.session?.role ?? s.role);
  const currentAdminId = useAdminAuth((s) => s.session?.adminId ?? 0);
  const authorities = useAdminAuth((s) => s.session?.authorities);
  const readModes = useAdminAuth((s) => s.session?.supportReadModes);
  const actorStamp = useAdminAuth((state) => `${adminShellSessionKey(state.session)}:${state.authEpoch}`);
  const [managementScope, setManagementScope] = useState<{ actorStamp: string; mode: string; groupCount: number } | null>(null);
  const currentRoleKey = String(currentRole);
  const categories = parseParamArray<SessionCategory>(pget(CATEGORY_LIST_KEY), []).filter(category => category.type !== "support");
  const scripts = parseParamArray<AdvisorScript>(pget(SCRIPT_LIST_KEY), []);
  const replyTemplates = parseParamArray<SessionReplyTpl>(pget(REPLY_TEMPLATE_LIST_KEY), []);
  const supportAgents = useMemo(() => parseParamArray<MSupportAgent>(pget(AGENT_LIST_KEY), []), [ctx.params, pget]);
  const advisorAssignments = useMemo(() => parseParamArray<MAdvisorAssignment>(pget(ASSIGNMENT_LIST_KEY), []), [ctx.params, pget]);
  const audienceOptions = useMemo(() => {
    const rows = parseParamArray<string>(pget("I.session.audienceOptions"), []);
    return rows;
  }, [ctx.params, pget]);
  const defaultAudience = audienceOptions[0] ?? "";
  const scriptFact = (id: string) => <span className="m5-fact-text">{restoring.current?.m5?.text ?? scripts.find((row) => row.id === id)?.text ?? "—"}</span>;
  const templateFact = (id: string) => <span className="m5-fact-text">{restoring.current?.m5?.text ?? replyTemplates.find((row) => row.id === id)?.text ?? "—"}</span>;
  const [profileAgent, setProfileAgent] = useState<M5ProfileSnapshot | null>(null);
  const modalProfile = profileRecovery?.m5?.profile ?? profileAgent;
  const [assignAgent, setAssignAgent] = useState<MSupportAgent | null>(null);
  const [releasingBinding, setReleasingBinding] = useState<{ record: MCommandRecord; name: string; change: string }>();
  const [agentPageSize, setAgentPageSize] = useState(5);
  const [agentPage, setAgentPage] = useState(1);
  const [scriptPageSize, setScriptPageSize] = useState(5);
  const [scriptPage, setScriptPage] = useState(1);
  const [replyTemplatePageSize, setReplyTemplatePageSize] = useState(5);
  const [replyTemplatePage, setReplyTemplatePage] = useState(1);
  const [agentSnapshot, setAgentSnapshot] = useState<{ forPage: number; page: MSupportAgentPage } | null>(null);
  const [agentPageLoading, setAgentPageLoading] = useState(false);
  const [agentPageError, setAgentPageError] = useState("");
  const [rosterReading, setRosterReading] = useState(false);
  const [rosterError, setRosterError] = useState("");
  const [overviewReading, setOverviewReading] = useState(false);
  const overviewRead = useRef<Promise<MSupportAgent[] | undefined> | null>(null);
  const [scopeError, setScopeError] = useState("");
  const agentRead = useRef<{ forPage: number; size: number; promise: Promise<boolean> } | null>(null);
  const requestedAgentPage = useRef(agentPage);
  requestedAgentPage.current = agentPage;
  const [writePending, setWritePending] = useState(false);
  const [contentView, setContentView] = useState<"scripts" | "templates">("scripts");
  const contentIds = useTabIds();
  const pendingReplyTemplateDraftIds = useRef(new Map<string, string>());

  const catEnabled = (cat: { type: SessionType; enabled: boolean }): boolean => (pget(CAT_KEY(cat.type)) ?? (cat.enabled ? "on" : "off")) === "on";
  const policyVal = (field: string, def: string | number): string => pget(POLICY_KEY(field)) ?? String(def);
  const scriptStatus = (id: string, def: string): string => pget(SCRIPT_KEY(id)) ?? def;
  const scriptAudience = (id: string): string => pget(SCRIPT_AUDIENCE_KEY(id)) ?? defaultAudience;
  const tplStatus = (id: string, def: string): string => pget(TPL_KEY(id)) ?? def;

  const currentAudience = policyVal("audience", defaultAudience);
  const masterOn = policyVal("enabled", DEFAULT_ADVISOR_POLICY.enabled) === "on";
  const agentPageData = agentSnapshot?.forPage === agentPage && agentSnapshot.page.pageSize === agentPageSize ? agentSnapshot.page : null;
  const rosterBusy = rosterReading || overviewReading || agentPageLoading || ctx.contentLoading;
  const agentTotal = agentPageData?.total ?? supportAgents.length;
  const visibleSupportAgents = useMemo(
    () => agentPageData?.records ?? pageSlice(supportAgents, agentPage, agentPageSize),
    [agentPageData, supportAgents, agentPage, agentPageSize],
  );
  const visibleAdvisorAssignments = agentPageData?.advisorAssignments ?? advisorAssignments;
  const isSuperAdmin = currentRoleKey === "superadmin" || currentRoleKey === "super";
  const hasM1ReadAuthority = Boolean(authorities?.includes("service_m1_read"));
  const canReadProfiles = hasM1ReadAuthority && (showSeatProfiles || showSeatOperations);
  const agentsListed = pget("I.support.agentsAvailable") === "1" && !rosterError;
  const overviewStatus = pget("I.support.agentsError");
  const overviewFailure = rosterError || (!agentsListed && overviewStatus && overviewStatus !== "none"
    ? displayAdminReadError(new Error(overviewStatus === "malformed" ? "M1_SUPPORT_AGENT_OVERVIEW_MALFORMED"
      : overviewStatus === "permission" ? "ACCESS_DENIED" : overviewStatus === "auth" ? "AUTH_REQUIRED" : "SERVICE_UNAVAILABLE"))
    : "");
  const rosterFailure = agentPageError || (agentPageData && agentsListed && conflictingRosterPage(agentPageData, supportAgents)
    ? displayAdminReadError(new Error("M1_SUPPORT_AGENT_PAGE_MALFORMED")) : "");
  const agentPageAvailable = Boolean(agentPageData) && !rosterFailure && hasM1ReadAuthority;
  const rosterWritable = agentPageAvailable && agentsListed && !rosterBusy;
  const hasM5WriteAuthority = isSuperAdmin || Boolean(authorities?.includes("service_m5_write"));
  const isContentOperator = currentRoleKey === "content";
  const confirmedScope = managementScope?.actorStamp === actorStamp ? managementScope : null;
  const isSupportM5Supervisor = currentRoleKey === "support" && isSupportSupervisor(confirmedScope?.mode ?? null);
  const canManageM5Content = hasM5WriteAuthority && (isSuperAdmin || isContentOperator || isSupportM5Supervisor);
  const canManageM5Operations = hasM5WriteAuthority && (isSuperAdmin || isSupportM5Supervisor);
  const canManageSupportSeats = hasM1ReadAuthority && Boolean(authorities?.includes("service_m1_write"))
    && (isSuperAdmin || isSupportM5Supervisor);
  const poolPathReachable = reach("/service/scripts") && reach("/service/overview", "service_m1_read") && readModes?.length !== 0;
  const showPoolLink = poolPathReachable && (confirmedScope?.mode === "ALL"
    || confirmedScope?.mode === "MANAGED" && confirmedScope.groupCount > 0);
  const readManagementScope = hasM1ReadAuthority && currentRoleKey === "support" || Boolean(releasingBinding && poolPathReachable);
  const profileRestriction = (agent: M5ProfileSnapshot) => isSuperAdmin ? undefined
    : agent.adminId === currentAdminId ? displayAdminError(new Error("SUPPORT_SEAT_ASSIGNMENT_SELF_FORBIDDEN"))
      : agent.seatType === "MANAGER" ? displayAdminError(new Error("SUPPORT_SEAT_MANAGER_ASSIGNMENT_SUPER_ONLY")) : undefined;
  // 编辑资格可独立于档案版本变化。两路都允许时才提交 IM；分歧不阻止只改其他项。
  const canEditIm = (agent: MSupportAgent) => agent.adminId !== currentAdminId && agent.imEditable
    && supportAgents.some(item => item.adminId === agent.adminId && item.imEditable);
  // 恢复发的是存下的原请求，不用重建档案。名册没读全不等于已知不能操作。
  const canReplayProfiles = canReadProfiles && authorities?.includes("service_m1_write")
    && (isSuperAdmin || currentRoleKey === "support" && (confirmedScope ? isSupportM5Supervisor : readModes?.includes("MANAGED")));
  const profileRetryBlock = (command: M5Command) => {
    if (!command.profile) return;
    const { adminId } = command.profile;
    const target = supportAgents.find(item => item.adminId === adminId);
    const onPage = agentPageData?.records.find(item => item.adminId === adminId);
    const restriction = profileRestriction(target ?? onPage ?? command.profile) ?? (onPage && profileRestriction(onPage));
    if (restriction) return restriction;
    if (Object.hasOwn(JSON.parse(command.request.body), "imTool")
      && (adminId === currentAdminId || target?.imEditable === false || onPage?.imEditable === false)) {
      return displayAdminError(new Error("SUPPORT_AGENT_IM_FORBIDDEN"));
    }
  };
  const canRetry = (command: M5Command) => command.profile
    ? Boolean(canReplayProfiles && !profileRetryBlock(command))
    : Boolean(useAdminAuth.getState().session?.authorities.includes("service_m5_write"));
  const scopeRead = useRef<Promise<boolean> | null>(null);
  const sameActor = () => {
    const current = useAdminAuth.getState();
    return actorStamp === `${adminShellSessionKey(current.session)}:${current.authEpoch}`;
  };
  const readScope = () => joinRead(scopeRead, async () => {
    if (!readManagementScope || !currentAdminId) return true;
    try {
      const result = await supportAnalyticsClient.query({ view: "OVERVIEW", pageSize: 1 });
      if (!sameActor()) return false;
      setManagementScope({ actorStamp, mode: result.scopeSummary.mode, groupCount: result.scopeSummary.groups.length });
      setScopeError("");
      return true;
    } catch (cause) {
      if (sameActor()) { setManagementScope(null); setScopeError(displayAdminReadError(cause)); }
      return false;
    }
  });
  useEffect(() => { void readScope(); }, [actorStamp, readManagementScope, currentAdminId]);
  const templateSnapshot = pget("I.session.templatesAvailable") === "1" && !templateError;
  const templateBusy = ctx.contentLoading || templateReading;
  const sessionTemplatesAvailable = templateSnapshot && !needsRead && !templateBusy;
  const policyDisplay = (field: string) => templateSnapshot && compactSupportBoardValue(pget(POLICY_KEY(field)), "count") !== "-" ? pget(POLICY_KEY(field)) : "-";
  // M-48: show delays in seconds ("1.5 秒"), not raw milliseconds.
  const delayText = () => { const ms = Number(policyDisplay("delayMs")); return Number.isFinite(ms) ? `${Number((ms / 1000).toFixed(1))} 秒` : "-"; };
  // 正式列表与分页始终排除验收记录；不改变原记录。
  const keptScripts = scripts.filter((row) => !isAutoAcceptancePlaceholder(row.text));
  const keptReplyTemplates = replyTemplates.filter((row) => !isAutoAcceptancePlaceholder(row.text));
  // 分页与计数一律以「筛除占位后」的完整可见集为准:
  // ① 分页条不会声称有 N 条而列表只有几行;
  // ② 若某一服务端分页整页都是占位,真实业务行不会被卡在不可达的后续页。
  // 完整集来自 overview 的全量列表(与服务端分页同源),因此不改变数据权威性。
  const scriptTotal = keptScripts.length;
  const replyTemplateTotal = keptReplyTemplates.length;
  const visibleScripts = pageSlice(keptScripts, scriptPage, scriptPageSize);
  const visibleReplyTemplates = pageSlice(keptReplyTemplates, replyTemplatePage, replyTemplatePageSize);

  const readTemplates = (fresh = false) => joinRead(templateRead, async isCurrent => {
    if (!authorities?.includes("service_m5_read")) return true;
    const canApply = () => isCurrent() && sameActor();
    setNeedsRead(true);
    setTemplateReading(true);
    try {
      await ctx.refreshTemplates(canApply);
      if (!canApply()) return false;
      setNeedsRead(false);
      setTemplateError("");
      return true;
    } catch (cause) {
      if (canApply()) setTemplateError(displayAdminReadError(cause));
      return false;
    } finally {
      if (canApply()) setTemplateReading(false);
    }
  }, fresh);

  const readAgentPage = (pageNum: number, overview = agentsListed ? supportAgents : undefined, fresh = false): Promise<boolean> => {
    if (!fresh && agentRead.current?.forPage === pageNum && agentRead.current.size === agentPageSize) return agentRead.current.promise;
    setAgentPageLoading(true);
    setAgentPageError("");
    const request = (async () => {
      let page = await fetchMSupportAgentsPage(pageNum, agentPageSize);
      while (isCurrent()) {
        const effectivePage = clampPage(page.pageNum, page.total, agentPageSize);
        if (effectivePage === page.pageNum) {
          if (overview && conflictingRosterPage(page, overview)) throw new Error("M1_SUPPORT_AGENT_PAGE_MALFORMED");
          setAgentSnapshot({ forPage: effectivePage, page });
          if (effectivePage !== pageNum) {
            requestedAgentPage.current = effectivePage;
            setAgentPage(effectivePage);
          }
          return true;
        }
        page = await fetchMSupportAgentsPage(effectivePage, agentPageSize);
      }
      return false;
    })()
      .catch(cause => {
        if (isCurrent()) setAgentPageError(displayAdminReadError(cause));
        return false;
      })
      .finally(() => {
        if (agentRead.current?.promise === request) {
          agentRead.current = null;
          if (sameActor()) setAgentPageLoading(false);
        }
      });
    function isCurrent() {
      return sameActor() && requestedAgentPage.current === pageNum && agentRead.current?.promise === request;
    }
    agentRead.current = { forPage: pageNum, size: agentPageSize, promise: request };
    return request;
  };

  const readRosterOverview = (fresh = false) => joinRead(overviewRead, async isCurrent => {
    const canApply = () => isCurrent() && sameActor();
    setOverviewReading(true);
    try {
      const overview = await ctx.refreshM5Roster(fresh, canApply);
      if (!canApply()) return;
      setRosterError("");
      return overview;
    } catch (cause) {
      if (canApply()) setRosterError(displayAdminReadError(cause));
    } finally {
      if (canApply()) setOverviewReading(false);
    }
  }, fresh);
  const readRoster = (fresh = false) => joinRead(rosterRead, async isCurrent => {
    if (!hasM1ReadAuthority || (!showSeatProfiles && !showSeatOperations)) return true;
    setRosterReading(true);
    try {
      const [overview, scope] = await Promise.all([readRosterOverview(fresh), readScope()]);
      if (!isCurrent() || !sameActor()) return false;
      const pageReady = await readAgentPage(requestedAgentPage.current, overview ?? [], fresh);
      return isCurrent() && pageReady && Boolean(overview) && scope;
    } finally {
      if (isCurrent() && sameActor()) setRosterReading(false);
    }
  }, fresh);
  useImperativeHandle(readRef, () => ({
    refresh: async () => {
      const [templates, roster] = await Promise.all([readTemplates(), readRoster()]);
      return templates && roster;
    },
  }));
  const commitOriginal = async (record: MCommandRecord, recovered: boolean): Promise<boolean> => {
    const command = record.m5;
    if (!command || inFlight.current || command.actorId !== useAdminAuth.getState().session?.adminId || !canRetry(command)) return false;
    if (isRetryExpired(record)) throw new Error(RETRY_EXPIRED_TEXT);
    if (!mCommands.isDurablyStored(record.fingerprint, record.commandKey)) {
      if (!recovered) { mCommands.forget(record.fingerprint, record.commandKey); syncPending(); }
      const message = recovered ? "浏览器没能记下这次操作，这次没有发出；之前发出的原操作结果仍未知，请先读取当前内容核对。" : "浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。";
      throw new Error(message);
    }
    const owner = activeConfirm.current;
    const closeOwner = () => {
      if (owner.request) ctx.closeActionConfirm?.(owner.request);
      if (command.profile && owner === activeConfirm.current) { setProfileAgent(null); setProfileRecovery(undefined); }
    };
    inFlight.current = true; setWritePending(true);
    const epoch = useAdminAuth.getState().authEpoch;
    const current = () => epoch === useAdminAuth.getState().authEpoch && command.actorId === useAdminAuth.getState().session?.adminId;
    try {
      await sendM5Command(command, record.commandKey);
      if (!current()) return false;
      mCommands.forget(record.fingerprint, record.commandKey); syncPending();
      owner.original = undefined;
      closeOwner();
      const read = await (command.profile ? readRoster(true) : readTemplates(true));
      if (!current()) return false;
      if (!read) toast(command.profile ? "已保存，最新名册暂时读不到。" : "操作已成功，最新状态暂时读不到。", "warn");
      else toast(command.profile ? `${adminIdentityToastText(command.profile.nameIdentity, command.profile.name)} 客服接待设置已保存` : command.successMessage);
      return true;
    } catch (error) {
      if (!current()) return false;
      const status = error instanceof MContentReadError ? profileResponseStatus(error) : undefined;
      const forbidden = command.profile && status === 403;
      if (forbidden) announcePermissionDenied({ silent: true });
      const rejection = explicitMContentRejectionCode(error);
      // 只有幂等入口内的精确版本冲突能给原档案命令下结论。资格和格式检查都可能先于回放。
      const profileConflict = command.profile && status === 409 && rejection === "SUPPORT_AGENT_PROFILE_VERSION_CONFLICT";
      if (recovered && command.profile && !profileConflict && (forbidden || rejection !== undefined)) {
        await readRoster(true);
        throw error;
      }
      if ((forbidden && error instanceof MContentReadError && PROFILE_PRECHECK_FORBIDDEN.has(error.backendMessage ?? "")) || rejection !== undefined) {
        mCommands.forget(record.fingerprint, record.commandKey); syncPending();
        owner.original = undefined;
        if (recovered && command.profile) {
          // 保持同一个弹窗和本人输入，交给名册重读后的版本合并，下一次保存重新编号。
          setProfileAgent(command.profile);
          setProfileRecovery(undefined);
        } else if (recovered) closeOwner();
        await (command.profile ? readRoster(true) : readTemplates(true));
        // 只有非档案的原操作被明确拒绝时，上面才关闭了确认框。
        if (command.profile || !recovered) throw error;
        toast(displayAdminError(error), "error");
        return false;
      }
      owner.original = record;
      if (command.profile && owner === activeConfirm.current) setProfileRecovery(record);
      syncPending();
      throw new OutcomeUnknownError(displayAdminError(error));
    } finally { inFlight.current = false; if (current()) setWritePending(false); }
  };
  // An open confirmation retains its callback; new attempts must use the reread facts and permissions.
  currentWrite.current = async (key, value, meta, successMessage) => {
    if (key === "I.support.advisorAssignment.__delete") return ctx.setParam(key, value, meta);
    if (activeConfirm.current.original?.m5) return commitOriginal(activeConfirm.current.original, true);
    const profile = key === "I.support.agentProfile.__update" && profileAgent?.imEditable !== undefined ? profileAgent : undefined;
    if (key === "I.support.agentProfile.__update" && !profile) return false;
    if (currentAdminId !== useAdminAuth.getState().session?.adminId
      || !useAdminAuth.getState().session?.authorities.includes(profile ? "service_m1_write" : "service_m5_write")) return false;
    const allowed = profile ? canManageSupportSeats : key.startsWith("I.session.cat.") || key.startsWith("I.session.advisor.policy.") ? canManageM5Operations : canManageM5Content;
    if (!allowed || inFlight.current || blocked(key, profile?.adminId)) return false;
    if (profile ? !rosterWritable || rosterRead.current || agentRead.current : !sessionTemplatesAvailable || templateRead.current) {
      throw new Error("现在的数据还没读到，读到后才能提交。");
    }
    const profileProblem = profile && (profileRestriction(profile) ?? profileBlock(profile));
    if (profileProblem) throw new Error(profileProblem);
    const command = buildM5Command(key, value, ctx.params, meta, currentAdminId, successMessage, profile);
    if (profile && Object.hasOwn(JSON.parse(command.request.body), "imTool")) {
      const current = checkedProfile(profile.adminId);
      if (!current || !canEditIm(current)) throw new Error("SUPPORT_AGENT_IM_FORBIDDEN");
    }
    const fingerprint = `m5|${command.resource}`, commandKey = `m-${Date.now()}-${crypto.randomUUID()}`;
    mCommands.remember(fingerprint, commandKey, { m5: command });
    const record = mCommands.list().find(row => row.commandKey === commandKey)!;
    return commitOriginal(record, false);
  };
  const recover = (record: MCommandRecord) => {
    const command = record.m5;
    if (!command) return;
    restoring.current = record;
    try {
      if (command.profile) { activeConfirm.current = {}; setProfileRecovery(record); }
      else if (command.key === CAT_KEY("advisor")) toggleCat({ type: "advisor", name: command.text, enabled: command.beforeValue === "on" });
      else if (command.key === "I.session.script.__create") newScript();
      else if (command.key === REPLY_TEMPLATE_LIST_KEY) newReplyTemplate();
      else if (command.key === POLICY_KEY("audience")) editAudience();
      else if (command.key.startsWith("I.session.advisor.policy.")) {
        const field = command.key.split(".").at(-1)!;
        if (field === "enabled") toggleAdvisorPush();
        else editPolicy(field, field === "delayMs" ? "首推延迟" : field === "cooldownHours" ? "冷却时间" : "单会话上限", command.beforeValue, field === "delayMs" ? " 毫秒" : field === "cooldownHours" ? " 小时" : " 条");
      } else {
        const match = /^I\.session\.(script|tpl)\.(.+)\.status$/.exec(command.key);
        if (match?.[1] === "script") publishScript(match[2], command.beforeValue as AdvisorScript["status"]);
        else if (match) toggleTpl(match[2], command.beforeValue as SessionReplyTpl["status"]);
      }
    } finally { restoring.current = undefined; }
  };

  useEffect(() => {
    if (hasM1ReadAuthority && hasData && (showSeatProfiles || showSeatOperations)
      && !agentPageData && !rosterRead.current) void readAgentPage(agentPage);
  }, [agentPage, agentPageSize, hasM1ReadAuthority, actorStamp, hasData, showSeatProfiles, showSeatOperations]);
  const profileVersionConflict = formatAdminApiError("SUPPORT_AGENT_PROFILE_VERSION_CONFLICT", "SUPPORT_AGENT_PROFILE_VERSION_CONFLICT");
  const checkedProfile = (adminId: number) => {
    const current = agentPageData?.records.find(agent => agent.adminId === adminId);
    const overview = supportAgents.find(agent => agent.adminId === adminId);
    // 从别的页的待确认操作恢复时，这位客服可能不在当前页；分页已读到就用全量名册那份。
    if (!overview || !agentPageData || profileRestriction(overview)
      || current && (profileRestriction(current) || current.version !== overview.version)) return;
    return current ?? overview;
  };
  // 全量名册读成功、两路都没有这个人，才是不在可读范围；读取失败不算。
  const profileGone = (adminId: number) => agentsListed && !supportAgents.some(agent => agent.adminId === adminId)
    && !agentPageData?.records.some(agent => agent.adminId === adminId);
  const openProfileGone = Boolean(modalProfile && profileGone(modalProfile.adminId));
  useEffect(() => {
    if (!openProfileGone) return;
    setProfileAgent(null);
    setProfileRecovery(undefined);
    toast(profileRecovery ? "这位客服已不在你的范围，原操作的结果还没确认。" : "这位客服已不在你的范围，刚才的改动没有保存。", "warn");
  }, [openProfileGone]);
  const profileBlock = (profile: M5ProfileSnapshot) => {
    const current = checkedProfile(profile.adminId);
    const overview = supportAgents.find(agent => agent.adminId === profile.adminId);
    if (overview && overview.version !== profile.version) return profileVersionConflict;
    if (!current) return "名册没读到，或这位客服已不在你的范围";
    return current.version === profile.version ? undefined : profileVersionConflict;
  };
  useEffect(() => {
    setScriptPage((page) => clampPage(page, scriptTotal, scriptPageSize));
  }, [scriptTotal, scriptPageSize]);
  useEffect(() => {
    setReplyTemplatePage((page) => clampPage(page, replyTemplateTotal, replyTemplatePageSize));
  }, [replyTemplateTotal, replyTemplatePageSize]);

  const unbindAdvisor = (agent: MSupportAgent, row: MAdvisorAssignment) => {
    if (!canManageSupportSeats || writePending) return;
    openActionConfirm({
      action: <>解绑专属客服 · {row.nickname}</>,
      briefKind: "record",
      detail: <>解除 <b><AdminIdentityInline identity={agent.nameIdentity} fallback={agent.name} /></b> 与用户 <span className="mono">{row.userNo}</span> 的专属客服服务关系。解绑后该用户不再固定分配给该客服。</>,
      amplifies: false,
      reasonMin: 8,
      reasonMax: 200,
      run: (reason: string) => commitM5Write("I.support.advisorAssignment.__delete", JSON.stringify({ adminId: agent.adminId, assignmentId: row.id }), {
          action: "解除专属客服",
          reason,
        }, `${row.userNo} 已解绑`),
    });
  };

  // ── 类别启停:处置(不传 edit)──
  const toggleCat = (cat: { type: SessionType; name: string; enabled: boolean }) => {
    if (!restoring.current && (!canManageM5Operations || !sessionTemplatesAvailable || writePending || blocked(CAT_KEY(cat.type))) || cat.type !== "advisor") return;
    const on = restoring.current?.m5 ? restoring.current.m5.beforeValue === "on" : catEnabled(cat);
    openActionConfirm({
      action: <>{on ? "禁用" : "启用"}会话类别 · {cat.name}</>,
      title: on ? `停用「${cat.name}」会话` : `启用「${cat.name}」会话`,
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      confirmLabel: on ? "确认停用" : "确认启用",
      statedBrief: on
        ? { impact: "用户在 App 里不能再新建这类会话；进行中的会话和聊天记录保留，不会被关掉。", check: "只停这一类专属客服会话，不停全部客服。" }
        : { impact: "用户在 App 里又能新建这类会话；不会自动给谁发消息。", check: "核对客服人手够不够接。" },
      facts: <Facts><Fact k="会话类别">{cat.name}</Fact><Fact k="状态"><Change from={on ? "已启用" : "已停用"} to={on ? "已停用" : "已启用"} /></Fact></Facts>,
      reasonPlaceholder: on ? "例如：客服人手不足，暂停新建专属客服会话" : "例如：客服人手已补齐，恢复专属客服会话",
      briefKind: "session-category",
      detail: on ? <>用户不能再新建这类会话；进行中的会话保留，不会强制关闭。不影响全部客服能力。</> : <>启用后用户可以在 App 里新建这类会话。</>,
      amplifies: false,
      reasonMin: 8,
      reasonMax: 200,
      run: (reason: string) => commitM5Write(
        CAT_KEY(cat.type),
        on ? "off" : "on",
        { action: `${on ? "禁用" : "启用"}会话类别 ${cat.name} · admin.conversation_category_toggled`, reason },
        `${cat.name} 类别${on ? "已禁用" : "已启用"}`,
      ),
    });
  };

  const toggleAdvisorPush = () => {
    if (!restoring.current && (!canManageM5Operations || !sessionTemplatesAvailable || writePending
      || (!masterOn && !ADVISOR_AUTOPUSH_EXECUTOR_AVAILABLE))) return;
    openActionConfirm({
      action: <>{masterOn ? "停用" : "启用"}专属客服主动推送</>,
      title: masterOn ? "停用主动推送" : "启用主动推送",
      effect: <StatusTag tone="neutral" filled>只保存设置，目前不会推送</StatusTag>,
      confirmLabel: masterOn ? "确认停用" : "确认启用",
      statedBrief: { impact: "主动推送还没上线：保存这个开关不会给任何用户发消息，也不会撤回已经发出的消息。", check: "现在只能停用，启用会被拒绝。" },
      facts: <Facts><Fact k="主动推送"><Change from={masterOn ? "已启用" : "已停用"} to={masterOn ? "已停用" : "已启用"} /></Fact></Facts>,
      briefKind: "record",
      detail: <>主动推送还没上线，保存这个开关不会推送任何消息。</>,
      amplifies: false,
      reasonMin: 8,
      reasonMax: 200,
      run: (reason: string) => commitM5Write(
        POLICY_KEY("enabled"),
        masterOn ? "off" : "on",
        { action: `${masterOn ? "停用" : "启用"}专属客服主动推送 · admin.conversation_autopush_toggled`, reason },
        `专属客服主动推送${masterOn ? "已停用" : "已启用"}`,
      ),
    });
  };

  // ── AutoPushPolicy 调参:传 edit ──
  const editPolicy = (field: string, label: string, current: string, unit: string) =>
    (restoring.current || canManageM5Operations && sessionTemplatesAvailable && !writePending && !blocked(POLICY_KEY(field))) && openActionConfirm({
      action: <>调整专属客服推送 · {label}</>,
      title: `调整${label}`,
      effect: <StatusTag tone="neutral" filled>只保存设置，目前不会推送</StatusTag>,
      confirmLabel: "确认保存",
      statedBrief: { impact: "主动推送还没上线：这个参数能保存，但现在不会给任何用户推送。", check: "核对新值和单位。" },
      reasonPlaceholder: "例如：先把参数定好，等主动推送上线后直接用",
      briefKind: "config",
      detail: ADVISOR_AUTOPUSH_EXECUTOR_AVAILABLE
        ? <>影响全体进入会话中心用户的专属客服主动触达频率/时机。对新会话即时生效。</>
        : <>主动推送当前不可用；保存该参数不会触发主动推送。</>,
      amplifies: false,
      edit: { kind: "text", current, unit, hint: POLICY_HINT[field] },
      reasonMin: 8,
      reasonMax: 200,
      run: (reason: string, v?: string) => v
        ? commitM5Write(
          POLICY_KEY(field),
          v,
          { action: `调整专属客服推送 ${label} · admin.conversation_autopush_changed`, reason },
          `${label} 已更新 · ${v}${unit}`,
        )
        : false,
    });

  // ── 受众圈定:调参(select edit)──
  const editAudience = () =>
    (restoring.current || canManageM5Operations && sessionTemplatesAvailable && !writePending && !blocked(POLICY_KEY("audience")) && audienceOptions.length > 0) && openActionConfirm({
      action: <>圈定专属客服推送受众</>,
      title: "调整主动推送受众",
      effect: <StatusTag tone="neutral" filled>只保存设置，目前不会推送</StatusTag>,
      confirmLabel: "确认保存",
      statedBrief: { impact: "主动推送还没上线：受众能保存，但现在不会给任何用户推送。这是整个主动推送的受众，不是某一条话术的。", check: "核对要选的人群。" },
      reasonPlaceholder: "例如：先把受众定为新注册用户",
      briefKind: "config",
      detail: ADVISOR_AUTOPUSH_EXECUTOR_AVAILABLE
        ? <>限定专属客服主动触达的人群范围;对新会话即时生效,已在会话中的用户不受影响。</>
        : <>主动推送当前不可用；保存受众设置不会触发主动推送。</>,
      amplifies: false,
      edit: { kind: "select", current: restoring.current?.m5?.beforeValue ?? currentAudience, options: restoring.current?.m5 ? [restoring.current.m5.beforeValue, recoveredEditValue(restoring.current.m5)] : audienceOptions },
      reasonMin: 8,
      reasonMax: 200,
      run: (reason: string, v?: string) => v
        ? commitM5Write(
          POLICY_KEY("audience"),
          v,
          { action: "圈定专属客服推送受众 · admin.conversation_autopush_changed", reason },
          `推送受众已更新 · ${v}`,
        )
        : false,
    });

  // ── 话术发布 / 下架 / 新增:处置(新增传 edit 录 key)──
  const publishScript = (id: string, currentStatus: AdvisorScript["status"]) =>
    (restoring.current || canManageM5Content && sessionTemplatesAvailable && !writePending && !blocked(SCRIPT_KEY(id))) && currentStatus !== "archived" && openActionConfirm({
      action: <>{currentStatus === "published" ? "归档" : "发布"}专属客服话术 · {id}</>,
      title: currentStatus === "published" ? "归档这条话术" : "发布这条话术",
      effect: currentStatus === "published" ? <><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag>归档后不能再发布</IrreversibleTag></> : <StatusTag tone="progress" filled>立即生效</StatusTag>,
      confirmLabel: currentStatus === "published" ? "确认归档" : "确认发布",
      confirmTone: currentStatus === "published" ? "danger" : undefined,
      statedBrief: currentStatus === "published"
        ? { impact: "这条话术现在客服回复时能选到；归档后就选不到了，也不能再发布。已经发给客户的消息不受影响。", check: "核对编号和正文；只想改内容的，新建一条再发布。" }
        : { impact: "发布后可在坐席快捷话术菜单选用。发布前要先在「多语言与课程」发布这条话术的词条：词条英文与话术正文一致；填了中文、越南语的，变量要和英文相同。", check: "核对正文和受众。" },
      facts: <Facts><Fact k="编号"><span data-mono="">{id}</span></Fact><Fact k="正文">{scriptFact(id)}</Fact><Fact k="状态"><Change from={currentStatus === "published" ? "已发布，客服能选到" : "草稿，客服看不到"} to={currentStatus === "published" ? "已归档，客服选不到" : "已发布，客服能选到"} /></Fact></Facts>,
      reasonPlaceholder: currentStatus === "published" ? "例如：活动结束，这条话术不再使用" : "例如：新话术内容已核对，上线给客服用",
      briefKind: currentStatus === "published" ? "record" : "content",
      detail: currentStatus === "published" ? <>归档后客服选不到，不能再发布。</> : <>发布后可在坐席快捷话术菜单选用。发布前要先在「多语言与课程」发布这条话术的词条：词条英文与话术正文一致；填了中文、越南语的，变量要和英文相同。</>,
      amplifies: false,
      reasonMin: 8,
      reasonMax: 200,
      run: (reason: string) => commitM5Write(
        SCRIPT_KEY(id),
        currentStatus === "published" ? "archived" : "published",
        { action: `${currentStatus === "published" ? "归档" : "发布"}专属客服话术 ${id} · admin.conversation_script_published`, reason },
        `${id} ${currentStatus === "published" ? "已归档" : "发布已生效"}`,
      ),
    });
  const newScript = () =>
    (restoring.current || canManageM5Content && sessionTemplatesAvailable && !writePending && !blocked("I.session.script.__create") && audienceOptions.length > 0) && openActionConfirm({
      action: <>新增专属客服话术</>,
      title: "新建话术",
      effect: <StatusTag tone="neutral" filled>存为草稿，客服暂时看不到</StatusTag>,
      confirmLabel: "保存草稿",
      statedBrief: { impact: "新建的是草稿，客服回复时还选不到；发布后才能选。不会发给任何客户。", check: "正文最多 400 字，不能以 { 或 [ 开头，不能带网址。" },
      facts: <Facts><Fact k="分类">开场</Fact><Fact k="受众">{restoring.current?.m5?.audience || currentAudience || defaultAudience || "—"}</Fact></Facts>,
      reasonPlaceholder: "例如：补一条新客户开场话术",
      briefKind: "config",
      detail: <>填写英文原文，坐席发送的就是这段英文。保存后在「多语言与课程」生成同名词条草稿，只预填英文；中文、越南语在那里按运营区域语言补；发布走操作确认。</>,
      amplifies: false,
      edit: { kind: "text", current: "", unit: "话术文案", hint: "最多 400 字；不能以 { 或 [ 开头，不能带网址" },
      reasonMin: 8,
      reasonMax: 200,
      run: async (reason: string, v?: string) => {
        const text = v?.trim();
        if (!text) return false;
        const audience = currentAudience || defaultAudience;
        const succeeded = await commitM5Write("I.session.script.__create", JSON.stringify({ scriptGroup: "开场", text, ctaPath: "—", audience, status: "draft" }), {
          action: "新增专属客服话术 · admin.conversation_script_created",
          reason,
          commandKey: `m5:create-script:${text}:${audience}`,
        }, "话术已创建 · 待发布确认");
        if (succeeded) setScriptPage(totalPages(scriptTotal + 1, scriptPageSize));
        return succeeded;
      },
    });

  // ── 模板发布 / 归档:处置(不传 edit)──
  const toggleTpl = (id: string, currentStatus: SessionReplyTpl["status"]) =>
    (restoring.current || canManageM5Content && sessionTemplatesAvailable && !writePending && !blocked(TPL_KEY(id))) && currentStatus !== "archived" && openActionConfirm({
      action: <>{currentStatus === "published" ? "归档" : "发布"}回复模板 · {id}</>,
      title: currentStatus === "published" ? "归档这个即时回复模板" : "发布这个即时回复模板",
      effect: currentStatus === "published" ? <><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag>归档后不能再发布</IrreversibleTag></> : <StatusTag tone="progress" filled>立即生效</StatusTag>,
      confirmLabel: currentStatus === "published" ? "确认归档" : "确认发布",
      confirmTone: currentStatus === "published" ? "danger" : undefined,
      statedBrief: currentStatus === "published"
        ? { impact: "这个模板现在客服回复时能选到；归档后就选不到了，也不能再发布。已经发给客户的消息不受影响。", check: "核对编号和正文；只想改内容的，新建一个再发布。" }
        : { impact: "发布后进入坐席快捷回复池。发布前要先在「多语言与课程」发布这个模板的词条：词条英文与模板正文一致；填了中文、越南语的，变量要和英文相同。", check: "核对正文。" },
      facts: <Facts><Fact k="编号"><span data-mono="">{id}</span></Fact><Fact k="正文">{templateFact(id)}</Fact><Fact k="状态"><Change from={currentStatus === "published" ? "已发布，客服能选到" : "草稿，客服看不到"} to={currentStatus === "published" ? "已归档，客服选不到" : "已发布，客服能选到"} /></Fact></Facts>,
      reasonPlaceholder: currentStatus === "published" ? "例如：这句回复已过时，不再使用" : "例如：新模板内容已核对，上线给客服用",
      briefKind: "content",
      detail: currentStatus === "published" ? <>归档后客服选不到，不能再发布。</> : <>发布后进入坐席快捷回复池。发布前要先在「多语言与课程」发布这个模板的词条：词条英文与模板正文一致；填了中文、越南语的，变量要和英文相同。</>,
      amplifies: false,
      reasonMin: 8,
      reasonMax: 200,
      run: (reason: string) => commitM5Write(
        TPL_KEY(id),
        currentStatus === "published" ? "archived" : "published",
        { action: `${currentStatus === "published" ? "归档" : "发布"}回复模板 ${id} · admin.conversation_template_published`, reason },
        `${id} ${currentStatus === "published" ? "已归档" : "发布已生效"}`,
      ),
    });
  const newReplyTemplate = () =>
    (restoring.current || canManageM5Content && sessionTemplatesAvailable && !writePending && !blocked(REPLY_TEMPLATE_LIST_KEY)) && openActionConfirm({
      action: <>新增即时回复模板</>,
      title: "新建即时回复模板",
      effect: <StatusTag tone="neutral" filled>存为草稿，客服暂时看不到</StatusTag>,
      confirmLabel: "保存草稿",
      statedBrief: { impact: "新建的是草稿，客服回复时还选不到；发布后才能在专属会话的回复框里选用。不会发给任何客户。", check: "正文最多 400 字，不能以 { 或 [ 开头，不能带网址。" },
      reasonPlaceholder: "例如：补一句常用的到账说明回复",
      briefKind: "config",
      detail: <>填写英文原文，坐席发送的就是这段英文。保存后在「多语言与课程」生成同名词条草稿，只预填英文；中文、越南语在那里按运营区域语言补；发布后可在专属会话回复框中选用。</>,
      amplifies: false,
      edit: { kind: "text", current: "", unit: "模板文案", hint: "最多 400 字；不能以 { 或 [ 开头，不能带网址" },
      reasonMin: 8,
      reasonMax: 200,
      run: async (reason: string, v?: string) => {
        const text = v?.trim();
        if (!text) return false;
        const commandKey = `m5:create-reply-template:${text}`;
        const draftId = pendingReplyTemplateDraftIds.current.get(commandKey)
          ?? `RT-TEMP-${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
        pendingReplyTemplateDraftIds.current.set(commandKey, draftId);
        const row: SessionReplyTpl = {
          id: draftId,
          type: "support",
          text,
          status: "draft",
        };
        const succeeded = await commitM5Write(REPLY_TEMPLATE_LIST_KEY, JSON.stringify([row, ...replyTemplates]), {
          action: "新增即时回复模板 · admin.conversation_template_created",
          reason,
          commandKey: `m5:create-reply-template:${text}`,
        }, "即时回复模板已创建 · 待发布确认");
        if (succeeded) {
          pendingReplyTemplateDraftIds.current.delete(commandKey);
          setReplyTemplatePage(totalPages(replyTemplateTotal + 1, replyTemplatePageSize));
        }
        return succeeded;
      },
    });

  const shown = (value: string | undefined) => !value || value === "-" ? "—" : value;
  const statusCounts = (rows: { status: string }[]) => ({
    published: rows.filter((row) => row.status === "published").length,
    draft: rows.filter((row) => row.status === "draft").length,
    archived: rows.filter((row) => row.status === "archived").length,
  });
  const scriptRows = keptScripts.map((row) => ({ ...row, status: scriptStatus(row.id, row.status) }));
  const templateRows = keptReplyTemplates.map((row) => ({ ...row, status: tplStatus(row.id, row.status) }));
  const scriptCount = statusCounts(scriptRows);
  const templateCount = statusCounts(templateRows);
  const countSub = (count: ReturnType<typeof statusCounts>) => `已发布 ${count.published} · 草稿 ${count.draft} · 已归档 ${count.archived}`;
  const canTranslate = reach("/content/i18n", "content_i6_read");
  const pane = (key: M5Tab, children: ReactNode) => <div {...ids.panel(key)} hidden={tab !== key} className="rd-tab-pane m5-pane">{children}</div>;
  const rosterColumns = canManageSupportSeats ? 7 : 6;
  const publishedTotal = scriptCount.published + templateCount.published, draftTotal = scriptCount.draft + templateCount.draft, archivedTotal = scriptCount.archived + templateCount.archived;
  const agentsOpen = supportAgents.filter((agent) => agent.enabled).length, agentsBusy = supportAgents.filter((agent) => agent.enabled && agent.busy).length, agentsTotal = supportAgents.length;
  const readReady = !!templateSnapshot && !templateBusy
    && (!(hasM1ReadAuthority && (showSeatProfiles || showSeatOperations)) || (agentPageAvailable && agentsListed && !rosterBusy))
    && (!readManagementScope || !!confirmedScope);
  useEffect(() => {
    onSummary?.({ readReady, contentAvailable: templateSnapshot, published: publishedTotal, draft: draftTotal, archived: archivedTotal, agentsAvailable: agentsListed, agentsOpen, agentsBusy, agentsTotal, pending: pendingCommands.length });
  }, [onSummary, readReady, templateSnapshot, publishedTotal, draftTotal, archivedTotal, agentsListed, agentsOpen, agentsBusy, agentsTotal, pendingCommands.length]);

  const seatBlockFor = (agent: MSupportAgent) => profileRestriction(agent) ?? (!rosterWritable ? "名册没读到，或这位客服已不在你的范围"
    : profileBlock(agent) ?? (blocked("I.support.agentProfile.__update", agent.adminId) ? "原操作结果未知，请到操作记录与审批核对。" : undefined));
  const hasSeatBlock = canManageSupportSeats && visibleSupportAgents.some((agent) => Boolean(seatBlockFor(agent)));
  const roster = !hasM1ReadAuthority
    ? <BlockState state="denied" title="当前账号没有客服名册权限" detail="话术与模板照常能维护。" />
    : <>
      {scopeError && <Notice tone="warn" action={<Button size="sm" onClick={() => void readScope()}>重试</Button>}>客服查看范围暂时没读到，管理入口先不显示。{scopeError}</Notice>}
      {overviewFailure && <Notice tone="warn" action={<Button size="sm" loading={overviewReading} onClick={() => void readRosterOverview()}>重试</Button>}>客服名册概要加载失败，暂时不能修改接待设置。{overviewFailure}</Notice>}
      <Notice tone="neutral">暂停接新单的客服，自动分配、人工转接和主管随机分配都选不到；邀请来的新用户仍可能分给他。同时接待上限只管自动分配，「不限」就不看名下客户数。</Notice>
      <Panel flush title="客服接待名册" sub={agentPageAvailable ? `${agentTotal} 位` : undefined}
        explain={`列出你能管的客服，每页 ${agentPageSize} 位。分组、在不在线到客服工作台的「客服与分组」看；接待资格和主管资格在账号管理里改，这里不改。`}>
        <Table label="客服接待名册" className="m5-roster" data-has-reason={hasSeatBlock ? "" : undefined}>
          <thead><tr>
            <Th sticky="start" className="m5-col-agent">客服</Th>
            <Th className="m5-col-state">接待状态</Th>
            <Th className="m5-col-served"><Explain label="服务客户怎么算" content="现在绑定在这位客服名下的客户。第二行列昵称，放不下的省略；悬停或聚焦这一格看全部昵称和用户编码。">服务客户</Explain></Th>
            <Th className="m5-col-cap" align="right"><Explain label="同时接待上限是什么" content={CAP_EXPLAIN}>同时接待上限</Explain></Th>
            <Th className="m5-col-tags">标签</Th>
            <Th className="m5-col-im">IM 链接</Th>
            {canManageSupportSeats && <Th sticky="end" className="m5-col-op">操作</Th>}
          </tr></thead>
          <tbody>
            {!agentPageData && !rosterFailure && (rosterBusy || hasData) ? <TableLoading columns={rosterColumns} rows={agentPageSize} />
              : rosterFailure ? <TableMessage columns={rosterColumns} role="alert" title="客服名册加载失败">客服名册读不到：{rosterFailure} <Button size="sm" loading={rosterReading || agentPageLoading} onClick={() => void readAgentPage(agentPage)}>重试</Button></TableMessage>
                : !agentPageAvailable ? <TableMessage columns={rosterColumns} role="status">客服名册暂时不可用，读到后再列出。</TableMessage>
                  : agentTotal === 0 ? <TableMessage columns={rosterColumns} role="status">还没有客服。先在平台管理员里给账号分配客服角色。</TableMessage>
                    : visibleSupportAgents.map((agent) => {
                      const assignments = visibleAdvisorAssignments.filter((row) => row.agentAdminId === agent.adminId && row.status === "ACTIVE");
                      // 第二行先写完整登录账号（ST-04 写到人的例外：不截断、不靠悬停），再写和别人不同的：主管写身份，有邮箱写邮箱；
                      // 人人都是的「专属客服」和空邮箱的「—」不写（TX-40）。名字和第二行放不下时省略，悬停和聚焦这一格看全部。
                      const seatBlock = seatBlockFor(agent);
                      const seatNote = [seatLabel(agent.position), agent.email].filter((text) => text && text !== "专属客服").join(" · ");
                      const account = advisorAccountShown(agent.name, agent.agentAccount);
                      const fallbackCell = <Cell main={agent.name || "名称未同步"}
                        sub={account || seatNote ? <>{account && <span className="m5-agent-account">{account}</span>}{seatNote && <span className="rd-cell-clip" data-proof="m5-seat-position-label">{seatNote}</span>}</> : undefined}
                        title={[agent.name || "名称未同步", account, seatLabel(agent.position), agent.email, `账号 #${agent.adminId}`].filter(Boolean).join(" · ")} />;
                      const identity = agent.nameIdentity;
                      const identityTitle = [adminIdentityFullText(identity, agent.name || "名称未同步"), seatLabel(agent.position), agent.email, `账号 #${agent.adminId}`].filter(Boolean).join(" · ");
                      const normDisplay = identity ? (identity.displayName.trim() || identity.account.trim()) : "";
                      const normAlias = identity?.alias?.trim() || null;
                      const normAccount = identity ? (identity.account.trim() && identity.account.trim() !== normDisplay ? identity.account.trim() : null) : null;
                      return <Tr key={agent.id}>
                        <Td sticky="start">
                          <div className="m5-agent">
                            <SupportAvatar name={agent.name || "客服"} path={agent.avatarAssetId ? advisorAvatarPath(agent.adminId) : undefined} version={agent.avatarVersion} size={32} />
                            {!identity ? fallbackCell : seatNote ? (
                              <Cell
                                full={!normAlias && Boolean(normAccount)}
                                title={identityTitle}
                                main={<AdminIdentityInline identity={identity} fallback={agent.name || "名称未同步"} clip wrap={false} showTitle={false} />}
                                sub={<span className="rd-cell-clip" data-proof="m5-seat-position-label">{seatNote}</span>}
                              />
                            ) : (
                              <span className="rd-aid-cell" data-no-alias={!normAlias ? "" : undefined}>
                                <Cell
                                  full
                                  title={identityTitle}
                                  main={<AdminIdentityInline identity={identity} fallback={agent.name || "名称未同步"} clip compact showTitle={false} />}
                                  sub={normAccount ? <span className={normAlias ? "rd-aid-sub-account rd-cell-clip" : "rd-aid-sub-account rd-aid-keep"} data-mono="">{normAccount}</span> : undefined}
                                />
                              </span>
                            )}
                          </div>
                        </Td>
                        <Td>
                          {/* 一格两行（ST-04）：第一行只放一个状态（不接待 > 暂停接新单 > 开放接待，暂停接新单本身就是开放中），第二行是转交。 */}
                          <span className="m5-tags">
                            {!agent.enabled ? <StatusTag tone="done" icon={CircleOff}>不接待</StatusTag>
                              : agent.busy ? <StatusTag tone="warn" icon={PauseCircle}>暂停接新单</StatusTag>
                                : <StatusTag tone="ok" icon={CheckCircle2}>开放接待</StatusTag>}
                          </span>
                          {!agent.transferable && <span className="rd-note">不接受转交</span>}
                        </Td>
                        <Td>
                          {/* 一格两行（ST-04）：第一行人数，第二行昵称单行省略；悬停和键盘聚焦看全部昵称和用户编码。 */}
                          <Cell num main={<span className="m5-served-count" data-empty={agent.assignedUserCount === 0 ? "" : undefined}>{compactSupportBoardValue(agent.assignedUserCount, "count") === "-" ? "—" : `${agent.assignedUserCount} 位`}</span>}
                            sub={assignments.length ? assignments.map((row) => row.nickname || row.userNo).join("、") : undefined}
                            title={assignments.length ? assignments.map((row) => `${row.nickname} ${row.userNo}`).join("\n") : undefined} />
                        </Td>
                        <Td align="right"><span className="m5-cap" data-empty={agent.maxConcurrent === 0 ? "" : undefined}>{agent.maxConcurrent === null ? "不限" : compactSupportBoardValue(agent.maxConcurrent, "count") === "-" ? "—" : `${agent.maxConcurrent} 位`}</span></Td>
                        <Td>{agent.tags?.length ? <Cell main={agent.tags.map((tag) => <span key={tag} className="m5-chip">{tag}</span>)} title={agent.tags.join("、")} /> : <span className="rd-note">—</span>}</Td>
                        <Td><RosterImCell tool={agent.imTool} link={agent.imLink} /></Td>
                        {canManageSupportSeats && <Td sticky="end" className="m5-op-cell"><div className="m5-op-wrap">{seatBlock && <span className="m5-seat-reason" title={seatBlock}><KeepText text={seatBlock} /></span>}<Button size="sm" icon={<SlidersHorizontal size={14} aria-hidden />} disabled={writePending} disabledReason={seatBlock} onClick={() => {
                          if (!rosterWritable || rosterRead.current || agentRead.current || profileBlock(agent)) return;
                          activeConfirm.current = {}; setProfileRecovery(undefined); setProfileAgent(agent);
                        }}>接待设置</Button></div></Td>}
                      </Tr>;
                    })}
          </tbody>
        </Table>
        {hasM1ReadAuthority && !rosterFailure && agentSnapshot && <RdPager label="客服接待名册" total={agentSnapshot.page.total} page={agentSnapshot.forPage} pageSize={agentSnapshot.page.pageSize} sizes={[5, 20, 50, 100]} loading={rosterBusy || !agentPageData} onPage={page => { if (!rosterBusy && !rosterRead.current) setAgentPage(page); }} onPageSize={size => { if (rosterBusy || rosterRead.current) return; setAgentPageSize(size); setAgentPage(1); }} />}
      </Panel>
    </>;

  const contentActions = (kind: "script" | "template", id: string, status: string) => {
    const published = status === "published", archived = status === "archived";
    const look = { size: "sm" as const, variant: published ? "danger-outline" as const : "secondary" as const, icon: published ? <Archive size={14} aria-hidden /> : <Upload size={14} aria-hidden />, disabled: !sessionTemplatesAvailable || writePending || blocked(kind === "script" ? SCRIPT_KEY(id) : TPL_KEY(id)) };
    return <span className="m5-row-actions">
      {canManageM5Content && !archived && (kind === "script"
        ? <Button {...look} data-proof={`session-script-publish-${id}`} onClick={() => publishScript(id, status as AdvisorScript["status"])}>{published ? "归档" : "发布"}</Button>
        : <Button {...look} data-proof={`session-tpl-publish-${id}`} onClick={() => toggleTpl(id, status as SessionReplyTpl["status"])}>{published ? "归档" : "发布"}</Button>)}
      {canTranslate && <a className="rd-link" href="/content/i18n">维护翻译</a>}
      {!canTranslate && (!canManageM5Content || archived) && <span className="rd-note">—</span>}
    </span>;
  };

  const content = <>
    {!templateSnapshot && (templateBusy ? <BlockState state="loading" title="正在加载话术与模板…" />
      : <BlockState state="error" title="话术与模板加载失败" detail={templateError || "暂时不能修改。"} onRetry={() => void readTemplates()} />)}
    {sessionTemplatesAvailable && !canManageM5Content && <Notice tone="neutral">{isSupportM5Supervisor ? "你只能查看；新建、发布和归档还需要服务规则与话术的修改权限。" : "你只能查看；新建、发布和归档要超级管理员、内容运营或客服主管。"}</Notice>}
    <PageTabs level={2} label="话术与模板分类" ids={contentIds} value={contentView} onChange={setContentView} items={[
      { value: "scripts", label: "专属客服话术" },
      { value: "templates", label: "即时回复模板" },
    ]} />
    <div {...contentIds.panel("scripts")} hidden={contentView !== "scripts"} className="rd-tab-pane">
    <Panel flush title="专属客服话术" sub={templateSnapshot ? countSub(scriptCount) : undefined}
      explain="客服在专属会话里主动发话时可选的话术。只有已发布的能选到，不会自动发给客户；归档后选不到，也不能再发布。新建的不一定在最后一页。"
      actions={canManageM5Content && <Button variant="primary" size="sm" data-proof="session-script-new" icon={<Plus size={14} aria-hidden />} disabled={!sessionTemplatesAvailable || writePending || audienceOptions.length === 0 || blocked("I.session.script.__create")}
        disabledReason={sessionTemplatesAvailable && audienceOptions.length === 0 ? "没有可选的受众，暂时不能新建" : undefined} onClick={newScript}>新建话术</Button>}>
      <Table label="专属客服话术" className="m5-content-table">
        <thead><tr>
          <Th className="m5-col-id">编号</Th>
          <Th>话术</Th>
          <Th className="m5-col-aud">受众</Th>
          <Th className="m5-col-status">状态</Th>
          <Th sticky="end">操作</Th>
        </tr></thead>
        <tbody>
          {!templateSnapshot ? templateBusy ? <TableLoading columns={5} rows={3} /> : <TableMessage columns={5} role="status">读到后再列出。</TableMessage>
            : scriptTotal === 0 ? <TableMessage columns={5} role="status">{canManageM5Content ? "还没有话术。点「新建话术」写第一条，发布后客服才能选到。" : "还没有话术。"}</TableMessage>
              : visibleScripts.map((row) => {
                const status = scriptStatus(row.id, row.status);
                return <Tr key={row.id}>
                  <Td><span data-mono="" className="m5-id" title={row.id}><span className="m5-id-head">{row.id.slice(0, -12)}</span><span className="m5-id-tail">{row.id.slice(-12)}</span></span></Td>
                  <Td grow><span className="m5-text" data-user-content="">{row.text}</span><span className="rd-note">{scriptGroupLabel(row.group)} · 点击后跳转 {row.ctaHref && row.ctaHref !== "—" ? row.ctaHref : "无"}</span></Td>
                  <Td>{scriptAudience(row.id) || "—"}</Td>
                  <Td><ContentStatusTag status={status} /></Td>
                  <Td sticky="end">{contentActions("script", row.id, status)}</Td>
                </Tr>;
              })}
        </tbody>
      </Table>
      {templateSnapshot && scriptTotal > 0 && <RdPager label="专属客服话术" total={scriptTotal} page={clampPage(scriptPage, scriptTotal, scriptPageSize)} pageSize={scriptPageSize} sizes={[5, 20, 50, 100]} onPage={setScriptPage} onPageSize={size => { setScriptPageSize(size); setScriptPage(1); }} />}
    </Panel>
    </div>
    <div {...contentIds.panel("templates")} hidden={contentView !== "templates"} className="rd-tab-pane">
    <Panel flush title="即时回复模板" sub={templateSnapshot ? `给专属客服用 · ${countSub(templateCount)}` : "给专属客服用"}
      explain="只有已发布的能选到；草稿只在后台；归档后选不到，也不能再发布。"
      actions={canManageM5Content && <Button variant="primary" size="sm" data-proof="session-tpl-new" icon={<Plus size={14} aria-hidden />} disabled={!sessionTemplatesAvailable || writePending || blocked(REPLY_TEMPLATE_LIST_KEY)} onClick={newReplyTemplate}>新建模板</Button>}>
      <Table label="即时回复模板" className="m5-content-table">
        <thead><tr>
          <Th className="m5-col-id">编号</Th>
          <Th>模板</Th>
          <Th className="m5-col-status">状态</Th>
          <Th sticky="end">操作</Th>
        </tr></thead>
        <tbody>
          {!templateSnapshot ? templateBusy ? <TableLoading columns={4} rows={3} /> : <TableMessage columns={4} role="status">读到后再列出。</TableMessage>
            : replyTemplateTotal === 0 ? <TableMessage columns={4} role="status">{canManageM5Content ? "还没有即时回复模板。点「新建模板」写第一条，发布后客服才能选到。" : "还没有即时回复模板。"}</TableMessage>
              : visibleReplyTemplates.map((row) => {
                const status = tplStatus(row.id, row.status);
                return <Tr key={row.id}>
                  <Td><span data-mono="" className="m5-id" title={row.id}><span className="m5-id-head">{row.id.slice(0, -12)}</span><span className="m5-id-tail">{row.id.slice(-12)}</span></span></Td>
                  <Td grow><span className="m5-text" data-user-content="">{row.text}</span></Td>
                  <Td><ContentStatusTag status={status} /></Td>
                  <Td sticky="end">{contentActions("template", row.id, status)}</Td>
                </Tr>;
              })}
        </tbody>
      </Table>
      {templateSnapshot && replyTemplateTotal > 0 && <RdPager label="即时回复模板" total={replyTemplateTotal} page={clampPage(replyTemplatePage, replyTemplateTotal, replyTemplatePageSize)} pageSize={replyTemplatePageSize} sizes={[5, 20, 50, 100]} onPage={setReplyTemplatePage} onPageSize={size => { setReplyTemplatePageSize(size); setReplyTemplatePage(1); }} />}
    </Panel>
    </div>
  </>;

  const policyRow = (field: "delayMs" | "cooldownHours" | "maxPerSession", name: string, value: string, unit: string, what: string) => (
    <ConfigRow key={field} name={name} what={what} when="保存后立即记下；主动推送上线前不会推送" value={value}
      action={canManageM5Operations ? (describedBy) => {
        const props = { size: "sm" as const, "aria-describedby": describedBy, disabled: !sessionTemplatesAvailable || writePending || blocked(POLICY_KEY(field)), onClick: () => editPolicy(field, name, policyVal(field, DEFAULT_ADVISOR_POLICY[field]), unit) };
        return field === "delayMs" ? <Button {...props} data-proof="session-policy-delay">调整</Button>
          : field === "cooldownHours" ? <Button {...props} data-proof="session-policy-cooldown">调整</Button>
            : <Button {...props} data-proof="session-policy-max">调整</Button>;
      } : undefined} />
  );
  const channels = <>
    {!templateSnapshot && (templateBusy ? <BlockState state="loading" title="正在加载会话类别和推送设置…" />
      : <BlockState state="error" title="会话类别和推送设置加载失败" detail={templateError || "暂时不能修改。"} onRetry={() => void readTemplates()} />)}
    <Panel title="会话类别"
      explain="用户在 App 客服入口能新建哪几类会话。这里只管专属客服会话；Nova 智能问答已在 App 下线。停用全部客服能力到全局运营开关。">
      {templateSnapshot && <ConfigList label="会话类别">
        {categories.length === 0 ? <BlockState state="empty" title="没有可管理的会话类别" /> : categories.map((c) => {
          const managed = c.type === "ai";
          const on = catEnabled(c);
          return <ConfigRow key={c.type} name={c.name}
            what={managed ? "App 里已没有入口，用户不能新建；只剩历史会话" : "用户能不能新建专属客服会话"}
            effect={managed ? undefined : "停用后用户不能再新建这类会话，进行中的会话保留"}
            value={managed ? <span className="m5-tags"><StatusTag tone="done" icon={CircleOff}>已下线</StatusTag><span className="m5-inline-note"><Lock size={12} aria-hidden />后台开关：{on ? "开" : "关"}</span></span>
              : on ? <StatusTag tone="ok" icon={CheckCircle2}>已启用</StatusTag> : <StatusTag tone="done" icon={CircleOff}>已停用</StatusTag>}
            action={!managed && canManageM5Operations ? (describedBy) => <Button size="sm" aria-describedby={describedBy} data-proof={`session-cat-toggle-${c.type}`} variant={on ? "danger-outline" : "secondary"} disabled={!sessionTemplatesAvailable || writePending || blocked(CAT_KEY(c.type))} onClick={() => toggleCat(c)}>{on ? "停用" : "启用"}</Button> : undefined} />;
        })}
      </ConfigList>}
    </Panel>
    <Panel title={<span className="m5-title-tag">主动推送<StatusTag tone="neutral" icon={CircleOff}>目前不生效</StatusTag></span>}
      explain="专属客服主动给用户发消息的参数。这项功能还没上线：参数能保存，但不会给任何用户推送，也不能启用。和客服的「同时接待上限」不是一回事。">
      {templateSnapshot && <ConfigList label="主动推送">
        <ConfigRow name="总开关" what="主动推送开不开" when="现在只能停用" value={<StatusTag tone="done" icon={CircleOff}>{masterOn ? "已启用（未推送）" : "已停用"}</StatusTag>}
          action={canManageM5Operations ? (describedBy) => <Button size="sm" aria-describedby={describedBy} data-proof="session-policy-enabled" disabled={!sessionTemplatesAvailable || writePending || (!masterOn && !ADVISOR_AUTOPUSH_EXECUTOR_AVAILABLE)}
            disabledReason={sessionTemplatesAvailable && !masterOn && !ADVISOR_AUTOPUSH_EXECUTOR_AVAILABLE ? "主动推送还没上线，现在不能启用" : undefined} onClick={toggleAdvisorPush}>{masterOn ? "停用" : "启用"}</Button> : undefined} />
        {policyRow("delayMs", "首推延迟", templateSnapshot ? shown(delayText()) : "—", " 毫秒", "用户进会话后等多久发第一条")}
        {policyRow("cooldownHours", "冷却时间", shown(policyDisplay("cooldownHours")) === "—" ? "—" : `${policyDisplay("cooldownHours")} 小时`, " 小时", "同一用户两次主动推送至少隔多久")}
        {policyRow("maxPerSession", "单会话上限", shown(policyDisplay("maxPerSession")) === "—" ? "—" : `${policyDisplay("maxPerSession")} 条`, " 条", "一次会话里最多主动发几条")}
        <ConfigRow name="受众" what="主动推送发给哪类用户；是整体的，不是某一条话术的" when="保存后立即记下；主动推送上线前不会推送"
          value={templateSnapshot ? audienceOptions.length > 0 ? currentAudience || "—" : "没有可选的受众" : "—"}
          action={canManageM5Operations ? (describedBy) => <Button size="sm" aria-describedby={describedBy} data-proof="session-policy-audience" disabled={!sessionTemplatesAvailable || writePending || audienceOptions.length === 0 || blocked(POLICY_KEY("audience"))} onClick={editAudience}>调整</Button> : undefined} />
      </ConfigList>}
    </Panel>
  </>;

  const visibleCommands = pendingCommands.filter(row => !row.m5?.profile || canReadProfiles && !profileGone(row.m5.profile.adminId));
  const hiddenProfiles = pendingCommands.length - visibleCommands.length;
  const pendingRows = visibleCommands.map(record => {
    const command = record.m5;
    const body = command ? JSON.parse(command.request.body) : null;
    const statusName = (status: string) => status === "published" ? "已发布" : status === "archived" ? "已归档" : "草稿";
    const change = !command ? "结果未知" : command.profile
      ? profileChangeText(command.profile, body)
      : command.request.method === "POST" ? command.text
        : command.key === CAT_KEY("advisor") ? `${command.text} · ${body.expectedEnabled ? "已启用" : "已停用"} → ${body.enabled ? "已启用" : "已停用"}`
          : command.key.startsWith("I.session.advisor.policy.") ? `${command.beforeValue} → ${body.value}`
            : `${statusName(body.expectedStatus)} → ${statusName(body.status)} · ${command.text}`;
    const showRetry = command && !isRetryExpired(record) && (!command.profile || canReplayProfiles);
    const note = showRetry ? profileRetryBlock(command) : undefined;
    return { key: record.commandKey, name: command?.profile ? "客服接待设置" : command?.action.split(" · admin.")[0] ?? "结果未知", change, submittedAt: record.createdAt, expired: isRetryExpired(record), note, actions: <>
      <Button size="sm" disabled={writePending} onClick={() => void (command?.profile ? readRoster() : readTemplates())}>读取当前内容</Button>
      {showRetry && <Button size="sm" variant="primary" disabled={writePending || !canRetry(command)} disabledReason={note} onClick={() => recover(record)}>按原操作重试</Button>}
    </> };
  });
  // 绑定、解绑只在同一客服的绑定集合上锁。并进 pendingCommands 会锁住整页。
  const bindingRows = ctx.sharedWriteRecoveries().flatMap(({ record, objects, state, queryError }) => {
    const write = record.sharedWrite;
    if (!write || !objects.some(object => /^\/support-agents\/[^/]+\/assignments$/.test(object))) return [];
    const [, , agentPart, , assignmentPart] = write.path.split("/");
    const agentId = Number(decodeURIComponent(agentPart));
    const matchedAgent = supportAgents.find(agent => agent.adminId === agentId);
    const agentName = matchedAgent ? adminIdentityFullText(matchedAgent.nameIdentity, matchedAgent.name) : `专属客服 ${agentId}`;
    const unbind = write.method === "DELETE";
    const assignment = unbind ? [...visibleAdvisorAssignments, ...advisorAssignments].find(row => String(row.id) === decodeURIComponent(assignmentPart)) : undefined;
    const name = unbind ? "解绑专属客服" : "绑定专属客服";
    const change = unbind ? `${agentName} · ${assignment ? `${assignment.nickname} ${assignment.userNo}` : "1 位用户"}`
      : `${agentName} · ${sharedWriteBody(write.body)?.userIds?.length ?? "—"} 位用户`;
    const view = mRecoveryView(state, { last: queryError ?? (!record.replayRejection && state.capability !== "receipt"
      ? "原操作结果未知，请到操作记录与审批核对。" : undefined) });
    return [{ key: record.commandKey, name, change, submittedAt: record.createdAt, expired: isRetryExpired(record), status: view,
      note: <><KeepText text={view.line} /> <MAuditLink /></>,
      actions: <>
        {state.capability === "receipt" && <Button size="sm" disabled={!!state.busy} onClick={() => void ctx.querySharedWrite(record)}>查询原操作</Button>}
        {canManageSupportSeats && recoveryNext(state).canRetry && <Button size="sm" onClick={async () => {
          if (await ctx.retrySharedWrite(record)) toast("原操作已确认成功。");
        }}>按原操作重试</Button>}
        {record.replayRejection && <VerifiedReleaseButton disabled={!!state.busy} onClick={() => setReleasingBinding({ record, name, change })} />}
      </> }];
  });
  return (
    <>
      <M5PendingWrites rows={[...pendingRows, ...bindingRows]} restricted={hiddenProfiles ? `有 ${hiddenProfiles} 条客服接待设置的操作结果还没确认，${canReadProfiles ? "对应的客服已不在你的范围，恢复后再处理。" : "你现在没有查看名册的权限，恢复权限后再处理。"}` : undefined} />
      {releasingBinding && <MReleaseModal target={{ action: releasingBinding.name, object: releasingBinding.change, createdAt: releasingBinding.record.createdAt, rejection: releasingBinding.record.replayRejection }}
        where="被拒说明不了原操作有没有生效。" next={showPoolLink && <>还在等分配的客户可以手动分：<a className="rd-link" href="/service/overview?view=pool">到客服工作台「待分配」</a></>} onCancel={() => setReleasingBinding(undefined)} onConfirm={() => {
          const released = ctx.releaseRejectedSharedWrite(releasingBinding.record);
          setReleasingBinding(undefined);
          // 旧绑定入口已下线：解除只清本标签页的记录，不说「可以重新提交」（OP-83、OP-152）。
          toast(released ? "已解除本浏览器标签页的这条记录。" : "这条记录刚有变化，没有解除，请看最新状态。", released ? "success" : "warn");
        }} />}
      {hasData ? <>
      {(showSeatOperations || showSeatProfiles) && pane("roster", roster)}
      {pane("content", content)}
      {pane("channels", channels)}
      </> : fallback}
      {modalProfile && canReplayProfiles && !openProfileGone && <AgentProfileModal agent={modalProfile} agents={supportAgents} currentAdminId={currentAdminId} pending={profileRecovery}
        latestAgent={rosterWritable && !writePending ? checkedProfile(modalProfile.adminId) : undefined}
        canRetryPending={profileRecovery?.m5 && canRetry(profileRecovery.m5)}
        retryBlock={profileRecovery?.m5 && profileRetryBlock(profileRecovery.m5)}
        onReview={setProfileAgent}
        submitBlock={!profileAgent || !canManageSupportSeats || !rosterWritable || writePending || blocked("I.support.agentProfile.__update", modalProfile.adminId) ? "名册没读到，或这位客服已不在你的范围" : profileBlock(profileAgent)}
        ctx={{ ...ctx, setParam: (key, value, meta) => profileRecovery ? commitOriginal(profileRecovery, true)
          : commitM5Write(key, value, meta, `${adminIdentityToastText(modalProfile.nameIdentity, modalProfile.name)} 客服接待设置已保存`) }}
        onClose={() => { setProfileAgent(null); setProfileRecovery(undefined); }} />}
      {canManageSupportSeats && assignAgent && <AdvisorAssignModal agent={assignAgent} ctx={ctx} onClose={() => setAssignAgent(null)} />}
    </>
  );
}

// 同时接待上限的三种取值，名册列头和接待设置共用一句。
const CAP_EXPLAIN = "只管自动分配：「不限」不看他名下有多少客户；填 1–40，名下有效绑定客户到这个数就不再自动分给他；填 0，自动分配不选他。不是同时会话数，邀请继承和主管指定不受它限制。";
const capShown = (value: unknown) => value === null ? "不限" : String(value);
const onOff = (value: unknown) => value ? "开" : "关";
const tagText = (tags: unknown) => Array.isArray(tags) && tags.length ? tags.join("、") : "—";
const sameTags = (a: unknown, b: unknown) => Array.isArray(a) && Array.isArray(b) && [...a].sort().join("\u0000") === [...b].sort().join("\u0000");

/** 结果未知记录的一行摘要：按存下的档案和原请求写实际改了什么，上限没变就不写上限。 */
function profileChangeText(profile: M5ProfileSnapshot, body: Record<string, unknown>): string {
  const beforeIm = profile.imTool ? `${imToolLabel(profile.imTool)} ${profile.imLink}` : "未填";
  const capAfter = body.maxConcurrentUnlimited === true ? null : body.maxConcurrent;
  const changes = [
    profile.maxConcurrent !== capAfter && `同时接待上限 ${capShown(profile.maxConcurrent)} → ${capShown(capAfter)}`,
    profile.enabled !== body.enabled && `开放接待 ${onOff(profile.enabled)} → ${onOff(body.enabled)}`,
    profile.transferable !== body.transferable && `允许被转交 ${onOff(profile.transferable)} → ${onOff(body.transferable)}`,
    profile.busy !== body.busy && `暂停接新单 ${onOff(profile.busy)} → ${onOff(body.busy)}`,
    !sameTags(profile.tags, body.tags) && `标签 ${tagText(profile.tags)} → ${tagText(body.tags)}`,
    Object.hasOwn(body, "imTool") && (body.imTool === null ? `清除 IM 工具和链接（提交前 ${beforeIm}）`
      : `IM 工具和链接 ${beforeIm} → ${imToolLabel(body.imTool as MSupportImTool)} ${body.imLink}`),
  ].filter(Boolean);
  return `${adminIdentityFullText(profile.nameIdentity, profile.name)} · ${changes.length ? changes.join("，") : "没有改动"}`;
}

function toggleList<T extends string>(rows: T[], item: T): T[] {
  return rows.includes(item) ? rows.filter((row) => row !== item) : [...rows, item];
}

export type AgentProfileImInit = {
  draftTool?: MSupportImTool | null;
  draftLink?: string;
  clearPending?: boolean;
  touched?: boolean;
  conflict?: boolean;
  initialReason?: string;
};

export function AgentProfileModal({ agent, agents, ctx, currentAdminId, pending, latestAgent, onReview, submitBlock, submitError, canRetryPending, retryBlock, imInit, onClose }: {
  agent: M5ProfileSnapshot;
  agents: MSupportAgent[];
  ctx: MCtx;
  currentAdminId?: number;
  pending?: MCommandRecord;
  latestAgent?: MSupportAgent;
  onReview: (agent: MSupportAgent) => void;
  submitBlock?: string;
  /** 确定提交失败原因（接线后留于弹窗内展示，不只弹提示条）。 */
  submitError?: string;
  /** 结果未知时是否允许按原操作重试，默认读取当前会话 service_m1_write。 */
  canRetryPending?: boolean;
  retryBlock?: string;
  /** 仅开发预览或外部初始草稿注入使用，正式入口不传。 */
  imInit?: AgentProfileImInit;
  onClose: () => void;
}) {
  const originalInput = pending?.m5 ? JSON.parse(pending.m5.request.body) : null;
  const tagOptions = useMemo(
    () => Array.from(new Set([...agents.flatMap(item => item.tags ?? []), ...agent.tags, ...(originalInput?.tags ?? [])].filter(Boolean))) as string[],
    [agents, agent, pending],
  );
  const position = agent.position;
  const [tags, setTags] = useState<string[]>(originalInput?.tags ?? agent.tags ?? []);
  const [maxConcurrent, setMaxConcurrent] = useState(String(originalInput?.maxConcurrent ?? agent.maxConcurrent ?? ""));
  const [unlimited, setUnlimited] = useState<boolean>(originalInput ? originalInput.maxConcurrentUnlimited === true : agent.maxConcurrent === null);
  // 刚切到「设上限」、框还空着时不报错，离开输入框后才报（OP-15）。
  const [capLeft, setCapLeft] = useState(false);
  const [enabled, setEnabled] = useState<boolean>(originalInput?.enabled ?? agent.enabled);
  const [transferable, setTransferable] = useState<boolean>(originalInput?.transferable ?? agent.transferable);
  const [busy, setBusy] = useState<boolean>(originalInput?.busy ?? agent.busy);
  const savedImTool: MSupportImTool | null = agent.imTool ?? null;
  const savedImLink: string | null = agent.imLink ?? null;
  const hasSavedIm = Boolean(savedImTool && savedImLink);
  const actorId = currentAdminId ?? useAdminAuth.getState().session?.adminId ?? 0;
  const isSelfAgent = actorId > 0 && agent.adminId === actorId;
  const imReadOnly = !pending && (isSelfAgent || !(latestAgent ?? agent).imEditable
    || !agents.some(row => row.adminId === agent.adminId && row.imEditable));
  const originalHasIm = Boolean(originalInput && (Object.hasOwn(originalInput, "imTool") || Object.hasOwn(originalInput, "imLink")));
  const originalImClear = Boolean(originalHasIm && originalInput.imTool === null && originalInput.imLink === null);
  const [imDraftTool, setImDraftTool] = useState<MSupportImTool | null>(
    imInit?.draftTool !== undefined
      ? imInit.draftTool
      : originalHasIm
        ? (originalInput.imTool ?? null)
        : savedImTool,
  );
  const [imDraftLink, setImDraftLink] = useState<string>(
    imInit?.draftLink !== undefined
      ? imInit.draftLink
      : originalHasIm
        ? (originalInput.imLink ?? "")
        : (savedImLink ?? ""),
  );
  const [imClearPending, setImClearPending] = useState<boolean>(imInit?.clearPending ?? originalImClear);
  const [imBeforeClear, setImBeforeClear] = useState<{ tool: MSupportImTool | null; link: string } | null>(null);
  const [imTouched, setImTouched] = useState<boolean>(imInit?.touched ?? false);
  const [imConflict, setImConflict] = useState(imInit?.conflict ?? false);
  const [imRejection, setImRejection] = useState<string>();
  const [failure, setFailure] = useState<{ message: string; code?: string }>();
  const [reason, setReason] = useState(imInit?.initialReason ?? pending?.m5?.reason ?? "");
  const [reasonLeft, setReasonLeft] = useState(false);
  const reasonRule = useMOperationReason(!pending, reason);
  const [saving, setSaving] = useState(false);
  const imChanged = imClearPending ? hasSavedIm : imDraftTool !== savedImTool || imDraftLink !== (savedImLink ?? "");
  useEffect(() => {
    if (pending || saving || !latestAgent) return;
    if (latestAgent.version === agent.version) {
      // 编辑资格不跟随档案版本。保存前的快照也要使用重读后的资格，草稿和理由不动。
      if (latestAgent.imEditable !== agent.imEditable) onReview(latestAgent);
      return;
    }
    // Keep only this operator's edits when the verified roster advances.
    setTags(current => rebaseRecoverySet(agent.tags, current, latestAgent.tags));
    const originalCap = String(agent.maxConcurrent ?? "");
    if (unlimited === (agent.maxConcurrent === null) && (unlimited || maxConcurrent.trim() === originalCap)) {
      setUnlimited(latestAgent.maxConcurrent === null);
      setMaxConcurrent(String(latestAgent.maxConcurrent ?? ""));
    }
    setEnabled(current => current === agent.enabled ? latestAgent.enabled : current);
    setTransferable(current => current === agent.transferable ? latestAgent.transferable : current);
    setBusy(current => current === agent.busy ? latestAgent.busy : current);
    setImConflict(latestAgent.imTool !== savedImTool || latestAgent.imLink !== savedImLink);
    if (!imChanged || (imClearPending && latestAgent.imTool === null)) {
      setImDraftTool(latestAgent.imTool);
      setImDraftLink(latestAgent.imLink ?? "");
      setImClearPending(false);
      setImBeforeClear(null);
      setImTouched(false);
    }
    setReason("");
    setReasonLeft(false);
    onReview(latestAgent);
  }, [agent, latestAgent, maxConcurrent, onReview, pending, saving, unlimited, imChanged, imClearPending, savedImTool, savedImLink]);
  const capText = maxConcurrent.trim();
  const capNumber = Number(capText);
  const capProblem = !unlimited && (capText === "" || !Number.isInteger(capNumber) || capNumber < 0 || capNumber > 40) ? "要填 0–40 的整数" : "";
  const imValidation = imReadOnly || imClearPending || pending
    ? { valid: true }
    : validateImDraft(imDraftTool, imDraftLink, hasSavedIm);
  const showImError = !imReadOnly && !imClearPending && !pending && !imValidation.valid && imTouched;
  const readOnlyDraft = imChanged && imReadOnly;
  const imBlocked = readOnlyDraft ? displayAdminError(new Error("SUPPORT_AGENT_IM_FORBIDDEN")) : undefined;
  const changed = (unlimited ? null : capNumber) !== agent.maxConcurrent
    || enabled !== agent.enabled || transferable !== agent.transferable || busy !== agent.busy
    || tags.length !== agent.tags.length || tags.some(tag => !agent.tags.includes(tag))
    || imChanged;
  const tagProblem = tags.length > 10 ? "标签最多 10 个" : undefined;
  const canRetry = canRetryPending ?? Boolean(useAdminAuth.getState().session?.authorities.includes("service_m1_write"));
  const canSave = !saving && (pending
    ? !isRetryExpired(pending) && canRetry
    : !submitBlock && reasonRule.ok && !capProblem && !tagProblem && !imBlocked && !imRejection && imValidation.valid && changed);

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      setFailure(undefined);
      setImConflict(false);
      await ctx.setParam("I.support.agentProfile.__update", JSON.stringify({
        adminId: agent.adminId,
        expectedVersion: agent.version,
        // M-56: the displayed type ("advisor") is the canonical role; the stored legacy routing flag is
        // left alone, so saving tags or capacity no longer rewrites it.
        tags,
        ...(imChanged && !imReadOnly ? { imTool: imClearPending ? null : imDraftTool, imLink: imClearPending ? null : imDraftLink } : {}),
        ...(unlimited ? { maxConcurrentUnlimited: true } : { maxConcurrent: capNumber }),
        enabled,
        transferable,
        busy,
      }), {
        action: "客服接待设置",
        reason: reason.trim(),
      });
    } catch (cause) {
      if (cause instanceof OutcomeUnknownError) return; // 待确认记录驱动原框锁定。
      const status = cause instanceof MContentReadError ? profileResponseStatus(cause) : undefined;
      const code = cause instanceof MContentReadError ? cause.backendMessage : undefined;
      if (!pending && status === 422 && code === "SUPPORT_AGENT_IM_LINK_INVALID") setImRejection(displayAdminError(cause));
      else {
        if (status === 409 && code === "SUPPORT_AGENT_PROFILE_VERSION_CONFLICT") {
          setReason("");
          setReasonLeft(false);
        }
        setFailure({ message: displayAdminError(cause), code });
      }
    } finally {
      setSaving(false);
    }
  };

  const capNote = unlimited
    ? agent.maxConcurrent !== null ? "改成不限：自动分配不再看他名下有多少客户。" : undefined
    : capText === "" || capProblem ? undefined
      : capNumber === 0 ? "填 0：自动分配不再选他；已有客户、邀请继承和主管指定不受影响。"
        : capNumber !== agent.maxConcurrent ? `改成 ${capNumber}：名下有效绑定客户到 ${capNumber} 位，自动分配就不再选他。` : undefined;
  const capLocked = saving || Boolean(pending);
  const saveDisabledReason = saving ? undefined : pending ? retryBlock : submitBlock || tagProblem || (readOnlyDraft ? "先放弃 IM 工具和链接的改动，再保存其他设置" : imRejection && "IM 链接格式不对")
    || (capProblem ? "同时接待上限要填 0–40 的整数" : imValidation.footerReason)
    || (!changed ? "还没有改动" : reasonRule.blocked);
  const error = submitError ?? (failure?.code === "SUPPORT_AGENT_PROFILE_VERSION_CONFLICT" && latestAgent
    ? imConflict && !imReadOnly ? undefined : "设置刚被别人改过，你填写的内容还在；请看最新设置后重新确认。"
    : failure?.code === "SUPPORT_AGENT_IM_FORBIDDEN" && (imBlocked || retryBlock) ? undefined : failure?.message);

  // 提交时人停在最下面的操作理由旁，被拒原因在正文顶部，要滚到看得见的地方。
  const errorBox = useRef<HTMLDivElement>(null);
  useEffect(() => { if (failure) errorBox.current?.scrollIntoView({ block: "nearest" }); }, [failure]);

  return (
    <RdModal title="客服接待设置" icon={SlidersHorizontal} wide busy={saving} dirty={changed} onClose={onClose}
      sub={<><StatusTag tone="progress" filled>保存后立即生效</StatusTag><span className="m5-modal-id"><AdminIdentityInline identity={agent.nameIdentity} fallback={agent.name} /> · 账号 #{agent.adminId}</span></>}
      footer={<>
        {saveDisabledReason && <span className="rd-modal-foot-lead"><span className="rd-modal-foot-note">{saveDisabledReason}</span></span>}
        <Button disabled={saving} onClick={onClose}>取消</Button>
        <Button variant="primary" loading={saving} disabled={!canSave} disabledReason={saveDisabledReason} onClick={() => void save()}>{pending ? "按原操作重试" : "保存"}</Button>
      </>}>
      <Facts>
        <Fact k="客服"><AdminIdentityInline identity={agent.nameIdentity} fallback={agent.name || "名称未同步"} /> · {agent.email || "—"}</Fact>
        <Fact k="客服类型"><span data-proof="m5-seat-position-field">{seatLabel(position)}</span></Fact>
        <Fact k="现在服务">{agent.assignedUserCount} 位客户</Fact>
      </Facts>
      {pending && <Notice tone="warn" title="结果未知">{isRetryExpired(pending) ? "原请求超过 24 小时，不能再重试；只能读取当前内容核对，现在的内容证明不了原操作成没成。" : "上次保存可能已经生效。内容已锁定为原请求，按原操作重试不会重复执行。"}</Notice>}
      {error && <div ref={errorBox}><Notice tone="danger" variant="bordered">{error}</Notice></div>}
      <p className="rd-note">接待资格和主管资格在账号管理里改。</p>
      <DiffField label="同时接待上限" explain={CAP_EXPLAIN} before={agent.maxConcurrent === null ? "不限" : String(agent.maxConcurrent)} unit={agent.maxConcurrent === null ? undefined : "位"} hint={unlimited ? undefined : "0–40 的整数"} error={capProblem && (capText !== "" || capLeft) ? capProblem : undefined} note={capNote}>
        {(control) => <>
          <span className="m5-cap-mode"><Segments label="同时接待上限" value={unlimited ? "unlimited" : "limited"} onChange={(value) => { setUnlimited(value === "unlimited"); setCapLeft(false); }}
            items={[{ value: "unlimited", label: "不限", disabled: capLocked }, { value: "limited", label: "设上限", disabled: capLocked }]} /></span>
          <NumberInput {...control} unit="位" min={0} max={40} step={1} value={unlimited ? "" : maxConcurrent} disabled={capLocked || unlimited} onBlur={() => setCapLeft(true)} onChange={(event) => setMaxConcurrent(event.target.value)} />
        </>}
      </DiffField>
      <div className="m5-profile-grid">
      <CheckGroup legend="接待开关">
        <Check label="开放接待" help="关闭后不参与自动分配和邀请继承" checked={enabled} disabled={saving || Boolean(pending)} onChange={() => setEnabled((v) => !v)} />
        <Check label="允许被转交" help="关闭后转交会话时选不到他" checked={transferable} disabled={saving || Boolean(pending)} onChange={() => setTransferable((v) => !v)} />
        <Check label="暂停接新单" help="自动分配、人工转接和主管随机分配都选不到他；邀请来的新用户仍可能分给他" checked={busy} disabled={saving || Boolean(pending)} onChange={() => setBusy((v) => !v)} />
      </CheckGroup>
      <div className="m5-tag-checks">
        <CheckGroup legend="标签" explain="只能从名册里已有的标签里选，最多 10 个。" help={tagOptions.length === 0 ? "名册里还没有任何标签。" : tags.length >= 10 ? "已选满 10 个，取消一个才能再选。" : undefined}>
          {tagOptions.map((tag) => <Check key={tag} label={tag} checked={tags.includes(tag)} disabled={saving || Boolean(pending) || (tags.length >= 10 && !tags.includes(tag))} onChange={() => setTags((rows) => toggleList(rows, tag))} />)}
        </CheckGroup>
      </div>
      </div>
      {(!pending || originalHasIm) && <AgentProfileImSection
        savedTool={savedImTool}
        savedLink={savedImLink}
        draftTool={imDraftTool}
        draftLink={imDraftLink}
        clearPending={imClearPending}
        readOnly={imReadOnly}
        readOnlyDraft={readOnlyDraft ? imClearPending ? "你要清除 IM 工具和链接，还没保存"
          : `你填的还没保存：${imDraftTool ? imToolLabel(imDraftTool) : ""} ${imDraftLink}` : undefined}
        isSelf={isSelfAgent}
        locked={Boolean(pending)}
        disabled={saving}
        conflict={imConflict}
        fieldError={imRejection ?? (showImError ? imValidation.fieldError : undefined)}
        groupError={showImError ? imValidation.groupError : undefined}
        onToolChange={(tool) => {
          setImRejection(undefined);
          setImDraftTool(tool);
          setImClearPending(false);
        }}
        onLinkChange={(link) => {
          setImRejection(undefined);
          setImDraftLink(link);
          setImClearPending(false);
        }}
        onLinkBlur={() => setImTouched(true)}
        onResetDraft={() => {
          setImRejection(undefined);
          if (failure?.code === "SUPPORT_AGENT_IM_FORBIDDEN") setFailure(undefined);
          setImBeforeClear(null);
          setImDraftTool(savedImTool);
          setImDraftLink(savedImLink ?? "");
          setImClearPending(false);
          setImTouched(false);
        }}
        onClear={() => {
          setImRejection(undefined);
          // 未编辑的值不是草稿；撤销时要取重读后的基线，而不是清除前的旧值。
          setImBeforeClear(imChanged ? { tool: imDraftTool, link: imDraftLink } : null);
          setImClearPending(true);
          setImTouched(false);
        }}
        onUndoClear={() => {
          if (imBeforeClear) {
            setImDraftTool(imBeforeClear.tool);
            setImDraftLink(imBeforeClear.link);
          } else {
            setImDraftTool(savedImTool);
            setImDraftLink(savedImLink ?? "");
          }
          setImClearPending(false);
        }}
      />}
      <Field label="操作理由" required hint={pending ? undefined : reasonRule.hint} error={!pending && reasonLeft ? reasonRule.fieldError : undefined}>
        {(control) => <Textarea {...control} rows={3} value={reason} disabled={saving || Boolean(pending)} count={reasonRule.count} onBlur={() => setReasonLeft(true)} onChange={(e) => setReason(e.target.value)} placeholder="例如：主管调整分工，这位客服本周只接高价值客户" />}
      </Field>
    </RdModal>
  );
}

function userIdOf(profile: MAdvisorBindingUser): number {
  return Number.isSafeInteger(profile.userId) && profile.userId > 0 ? profile.userId : 0;
}

function userNoOf(profile: MAdvisorBindingUser): string {
  return profile.userNo || `U${String(profile.userId).padStart(8, "0")}`;
}

function AdvisorAssignModal({ agent, ctx, onClose }: { agent: MSupportAgent; ctx: MCtx; onClose: () => void }) {
  const { access: phoneAccess } = useCustomerPhoneAccess();
  /** 号码按客户手机号规则取值（PRD 第 2–4 条）：有权限且有完整号写完整号，否则写脱敏号。 */
  const phoneOf = (user: MAdvisorBindingUser) => { const shown = customerIdentityDisplay(user, phoneAccess); return shown.kind === "full" || shown.kind === "masked" ? shown.value : undefined; };
  const [keyword, setKeyword] = useState("");
  const [userPage, setUserPage] = useState(1);
  const [userTotal, setUserTotal] = useState(0);
  const [userReload, setUserReload] = useState(0);
  const [users, setUsers] = useState<MAdvisorBindingUser[]>([]);
  const [selectedUsers, setSelectedUsers] = useState<MAdvisorBindingUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<MWriteFailure>();
  const assignmentObject = advisorAssignmentObject(agent.adminId);
  const pending = ctx.sharedWriteRecoveries().find(entry => entry.objects.includes(assignmentObject));
  const binding = pending?.record.sharedWrite?.key === "I.support.advisorAssignment.__create" ? pending : undefined;
  const frozen = binding?.record.sharedWrite ? sharedWriteBody(binding.record.sharedWrite.body) : undefined;
  const blockReason = ctx.sharedWriteBlockReason(assignmentObject);
  const outcomeUnknown = saveError?.kind === "unknown";
  const inputsLocked = saving || !!blockReason || outcomeUnknown;
  const allActiveAssignments = useMemo(
    () => parseParamArray<MAdvisorAssignment>(ctx.pget(ASSIGNMENT_LIST_KEY), [])
      .filter((row) => row.status === "ACTIVE"),
    [ctx.params, ctx],
  );
  const activeAssignmentByUserId = useMemo(() => {
    const map = new Map<number, MAdvisorAssignment>();
    allActiveAssignments.forEach((row) => {
      if (Number.isFinite(Number(row.userId)) && !map.has(row.userId)) {
        map.set(row.userId, row);
      }
    });
    return map;
  }, [allActiveAssignments]);
  const boundUserIds = useMemo(
    () => new Set(activeAssignmentByUserId.keys()),
    [activeAssignmentByUserId],
  );
  const selectedUserIds = useMemo(
    () => new Set(selectedUsers.map(userIdOf).filter((userId) => userId > 0)),
    [selectedUsers],
  );
  const bindableSelectedUsers = selectedUsers.filter((user) => {
    const userId = userIdOf(user);
    return userId > 0 && !boundUserIds.has(userId);
  });
  const originalIds = Array.isArray(frozen?.userIds) ? frozen.userIds : [];
  const displayedUsers = binding ? originalIds.map(id => ({ id, user: [...selectedUsers, ...users].find(row => userIdOf(row) === id) }))
    : bindableSelectedUsers.map(user => ({ id: userIdOf(user), user }));
  const reasonOk = reason.trim().length >= 8 && reason.trim().length <= 200;
  const canSave = !saving && (binding ? recoveryNext(binding.state).canRetry : !inputsLocked && bindableSelectedUsers.length > 0 && reasonOk);

  useEffect(() => {
    let alive = true;
    let pageRedirected = false;
    setLoading(true);
    setError("");
    const timer = window.setTimeout(() => {
      fetchMAdvisorBindingUsers({ keyword: keyword.trim(), pageNum: userPage, pageSize: SUPPORT_USER_PAGE_SIZE })
        .then((page) => {
          if (!alive) return;
          const safePage = clampPage(userPage, page.total, SUPPORT_USER_PAGE_SIZE);
          if (safePage !== userPage) {
            setUsers([]);
            setUserTotal(page.total);
            pageRedirected = true;
            setUserPage(safePage);
            return;
          }
          setUsers(page.records);
          setUserTotal(page.total);
        })
        .catch((err) => {
          if (!alive) return;
          setUsers([]);
          setUserTotal(0);
          setError(displayAdminError(err));
        })
        .finally(() => {
          if (alive && !pageRedirected) setLoading(false);
        });
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [keyword, userPage, userReload]);

  const toggleUser = (user: MAdvisorBindingUser) => {
    const userId = userIdOf(user);
    if (inputsLocked || !userId || boundUserIds.has(userId)) return;
    setSelectedUsers((prev) => {
      const exists = prev.some((row) => userIdOf(row) === userId);
      return exists ? prev.filter((row) => userIdOf(row) !== userId) : [...prev, user];
    });
  };

  const save = async () => {
    if (!canSave) return;
    const userIds = binding ? originalIds : Array.from(new Set(bindableSelectedUsers.map(userIdOf).filter((userId) => userId > 0)));
    if (userIds.length === 0) return;
    setSaving(true);
    setSaveError(undefined);
    const onFailure = (_message: string, failure: MWriteFailure) => setSaveError(failure);
    try {
      const succeeded = binding ? await ctx.retrySharedWrite(binding.record, onFailure)
        : await ctx.setParam("I.support.advisorAssignment.__create", JSON.stringify({ adminId: agent.adminId, userIds }), {
          action: "绑定专属客服",
          reason: reason.trim(),
          onFailure,
        });
      if (succeeded) {
        ctx.toast(`${adminIdentityToastText(agent.nameIdentity, agent.name)} 已绑定 ${userIds.length} 个用户`);
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };
  const pendingView = pending && mRecoveryView(pending.state, { last: pending.queryError });
  const feedback = pendingView?.line ?? saveError?.message ?? blockReason;

  return (
    <Modal
      title="绑定专属客服服务用户"
      icon="users"
      wide
      onClose={onClose}
      footer={<><span className="sub">已选 {displayedUsers.length} 人</span><span style={{ flex: 1 }} /><button type="button" className="btn btn-sec btn-sm" disabled={saving} onClick={onClose}>取消</button><button type="button" data-proof="advisor-assignment-save" className="btn btn-pri btn-sm" disabled={!canSave} onClick={() => void save()}>{saving ? "绑定中..." : binding ? "按原操作重试" : `绑定${canSave ? ` ${displayedUsers.length} 人` : " · 待补全"}`}</button></>}
    >
      <div className="mcol m5-modal-grid" style={{ gap: 22 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 600 }}><AdminIdentityInline identity={agent.nameIdentity} fallback={agent.name} /></div>
            <div data-proof="m5-seat-position-label" className="dim2" style={{ fontSize: 11.5, marginTop: 3 }}>{seatLabel(agent.position)} · <span className="mono">账号 #{agent.adminId}</span></div>
          </div>
          <label className="field" style={{ marginBottom: 0 }}>
            <span>搜索用户</span>
            <div className="inp">
              <Icon name="search" size={15} />
              <input value={keyword} onChange={(e) => { setKeyword(e.target.value); setUserPage(1); }} placeholder="用户名 / 用户编码 / 手机号（后4位起）" />
            </div>
            <span className="tiny" style={{ color: "var(--ink-4)", marginTop: 4 }}>支持完整手机号、带区号手机号或末尾至少 4 位；不搜索时可翻页浏览全部用户。</span>
          </label>
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            <div className="sub" style={{ fontWeight: 600 }}>已选用户</div>
            {displayedUsers.length === 0 ? (
              <div className="itint" style={{ padding: "10px 12px" }}>从右侧搜索结果中多选用户。</div>
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {displayedUsers.map(({ id, user }) => (
                  <button
                    key={id}
                    type="button"
                    className="chip"
                    disabled={inputsLocked}
                    onClick={() => { if (user) toggleUser(user); }}
                    title="移除已选用户"
                    style={{ height: 24, fontSize: 11.5 }}
                  >
                    {user ? `${userNoOf(user)} · ${user.nickname || "未命名用户"}` : `用户 ${id}`}
                    <Icon name="x" size={12} />
                  </button>
                ))}
              </div>
            )}
          </div>
          <label className="field" style={{ marginBottom: 0 }}>
            <span>绑定理由 <b style={{ color: "var(--danger)" }}>*</b></span>
            <textarea className="fld m5-bind-reason" rows={3} maxLength={200} disabled={inputsLocked} value={frozen?.reason ?? reason} onChange={(e) => setReason(e.target.value)} placeholder="例：高价值用户进入专属客服服务名单，由客服主管分配跟进。" />
            <span className="tiny" style={{ color: "var(--ink-4)", marginTop: 4 }}>理由需填写 8-200 字。</span>
          </label>
          {feedback && <Notice tone={pending || blockReason || saveError?.kind === "unknown" ? "warn" : "danger"}
            action={pending?.state.capability === "receipt" ? <Button size="sm" disabled={saving || !!pending.state.busy} onClick={async () => {
              const outcome = await ctx.querySharedWrite(pending.record);
              if (outcome === "succeeded" && binding) onClose();
              if (outcome === "not-executed") setSaveError({ kind: "failed", message: "原操作没有生效。" });
            }}>查询原操作</Button> : undefined}>{feedback}</Notice>}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
          <div className="sub" style={{ fontWeight: 600 }}>可选用户</div>
          {loading && <div className="itint">正在查询用户…</div>}
          {!loading && error && <div className="itint">用户加载失败 · {error} <button type="button" className="btn btn-sec btn-sm" onClick={() => setUserReload((value) => value + 1)}>重试</button></div>}
          {!loading && !error && users.length === 0 && (
            <div className="itint">
              <div style={{ fontSize: 13 }}>暂无匹配用户</div>
              <div className="tiny" style={{ color: "var(--ink-4)", marginTop: 4 }}>换一个昵称、用户编码或手机号关键词。</div>
            </div>
          )}
          {!loading && !error && users.map((user) => {
            const id = userIdOf(user);
            const checked = selectedUserIds.has(id);
            const boundAssignment = activeAssignmentByUserId.get(id);
            const alreadyBound = Boolean(boundAssignment);
            const boundToCurrent = boundAssignment?.agentAdminId === agent.adminId;
            // 第二行写用户编码；手机号在悬停和键盘聚焦时看（同 customer-cell 的用户格）。
            const phone = phoneOf(user);
            const phoneTip = phone ? `手机号 ${phone}` : Object.hasOwn(user, "phoneMasked") && Object.hasOwn(user, "phoneFull") ? "没有可显示的手机号" : undefined;
            const blocked = inputsLocked || alreadyBound;
            return (
              <IconTip key={`${userNoOf(user)}-${id}`} label={phoneTip ?? `用户编码 ${userNoOf(user)}`}>
              <button
                type="button"
                data-proof="advisor-user-option"
                aria-disabled={blocked || undefined}
                onClick={() => { if (!blocked) toggleUser(user); }}
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", borderRadius: 10, border: `1px solid ${checked ? "var(--m-hd-border)" : "var(--border)"}`, background: checked ? "var(--m-hd-soft)" : alreadyBound ? "var(--bg-2)" : "transparent", cursor: alreadyBound ? "not-allowed" : "pointer", textAlign: "left", fontFamily: "inherit", opacity: alreadyBound ? 0.62 : 1 }}
              >
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 13, fontWeight: 500, color: "var(--ink)" }}>{user.nickname || "未命名用户"}</span>
                  <span className="mono dim2" style={{ fontSize: 11.5 }}>{userNoOf(user)}</span>
                  {phone && <span className="rd-sr-only">，手机号 {phone}</span>}
                </span>
                {alreadyBound && <span className="chip m5-bound-chip">{boundToCurrent ? "已绑定" : "已绑定其他客服"}</span>}
                {checked && <Icon name="check" size={15} />}
              </button>
              </IconTip>
            );
          })}
          {!loading && !error && <Pager page={userPage} total={userTotal} pageSize={SUPPORT_USER_PAGE_SIZE} onPage={setUserPage} />}
        </div>
      </div>
    </Modal>
  );
}
