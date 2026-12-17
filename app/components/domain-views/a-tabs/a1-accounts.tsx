"use client";
import { permName } from "@/lib/admin/rbac-labels";
import { operatorCopyText } from "@/lib/admin/operator-copy";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { KeyRound, LogOut, PencilLine, RefreshCw, Search, ShieldCheck, ShieldUser, Tag, UserCog, UserMinus, UserPlus, Headset, UsersRound, LockKeyhole, Clock3 } from "lucide-react";
import { AdminIdentityCell, AdminIdentityInline, adminIdentityFullText, adminIdentityToastText, BlockState, Button, Cell, Check, ConfigList, ConfigRow, Conclusion, ConflictBar, Explain, Fact, Facts, Change, Field, FieldWarning, Fold, Input, ListBand, MoreMenu, Notice, PageHeader, Pager, Panel, Select, StatusDistributionBar, StatusTag, Table, TableMessage, Td, Th, Tr, type MoreMenuItem } from "@/app/components/rd";
import { ADMIN_SESSION_REFRESH_EVENT } from "@/lib/admin/auth-client";
import { readAdminSessionBaseline } from "@/lib/admin/session-baseline";
import { businessClock, businessStamp, businessZone } from "@/lib/admin/business-time";
import { useAdminAuth } from "@/lib/store/admin-auth";
import type { ProposeSpec } from "@/lib/admin/propose-or-execute";
import { roleLabel, canAccessResolvedPath, resolveVisibleDomains } from "@/lib/nav/console-nav";
import { useReach } from "@/lib/nav/use-reach";
import { fetchA2ProposalByKey, isA2OutcomeUncertainError, type A2OperationRow } from "@/lib/admin/a2-client";
import { isDeterministicRejection } from "@/lib/admin/outcome-classification";
import { a1PendingCommands, a1Recovery, a1IntentSlot, a1IntentAuthority, queryA1DirectReceipt, sendA1Pending, type A1Intent, type A1Pending, type A1Request, type A1Snapshot } from "@/lib/admin/a1-pending";
import { findHighOp } from "@/lib/admin/high-ops-registry";
import {
  fetchA1Overview,
  isA1OutcomeUncertainError,
  prepareDefaultAccountAvatar,
  type A1CreateAccountInput,
  type A1Operator,
  type A1Overview,
  type A1PasswordResetResult,
  type A1SecurityBaseline,
  type A1UpdateAccountInput,
} from "@/lib/admin/a1-client";
import { fetchA6RoleDetail, fetchA6RolesOverview } from "@/lib/admin/a6-client";
import { fetchA8PermissionDetail } from "@/lib/admin/a8-client";
import { groupPendingCommands, isQualificationPending, qualificationRecovery, supportGroupClient, type QualificationPending } from "@/lib/admin/support-group-client";
import { SupportClientError } from "@/lib/admin/m-support-client";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import type { A4ActionConfirmReq, ACtx } from "./types";
import { usePendingReplayDeadline, type BusinessFormValue } from "../design-kit";
import { pendingReplayReason, recoveryTitle } from "../recovery-panel";
import { RETRY_EXPIRED_TEXT, type PendingRecoveryConclusion } from "@/lib/admin/pending-mutation-store";
import { a1AvatarCancellation, a1AvatarCancellationRecovery, a1AvatarPreparationRecovery, avatarDrafts, avatarDraftFingerprint, canWriteA1Avatar, findNewAccountAvatar, linkNewAccountAvatar, queryAvatarCancellation, rememberAvatarDraft, replayAvatarCancellation } from "@/lib/admin/account-avatar-pending";
import { AVATAR_GENDER_OPTIONS } from "@/lib/admin/account-avatar-contract";
import { A_APPROVAL_PERMISSION_NAMES } from "@/lib/admin/a-approval-names";
import { SupportAvatar } from "../m-tabs/support-avatar";
import { SupportQualificationEditor, canManageSupportQualifications } from "../m-tabs/m1-group-management";
import {
  A1RecoveryNotice, AccountDetailDrawer, AccountListTime, AvatarRecoveryModal, EditAccountDrawer, NewAccountDrawer, PasswordResetDrawer,
  aliasFormatError, approvalTag, approverFacts, credentialStatusText, directTag, expiredTag, minuteText, operatorDisplayLabel, operatorDisplayName, operatorIdentity, approvalPendingTag,
  permSummary, roleName, unknownTag, zoneNote, isHighRiskCode, HIGH_RISK_EXPLAIN, PermGroups,
  type A1AccountAction, type A1RecoveryRow,
} from "./a1-account-views";

const ALIAS_APPROVAL_LOCK = "这个账号有待审批的操作，审批结束后才能改";
const ACCOUNT_OUTCOME_UNKNOWN = "这个账号还有结果未知的操作，先核实再继续";

type SecurityBaselineMeta = {
  key: string;
  name: string;
  sub: string;
  unit?: string;
  min?: number;
  max?: number;
};

type SecurityBaselineRow = SecurityBaselineMeta & {
  sourceKey: "session" | "lock";
  current: string | null;
  locked: boolean;
};

const SECURITY_BASELINE_META: Record<string, SecurityBaselineMeta> = {
  session_idle: { key: "session_idle", name: "空闲登出时限", sub: "多久无操作自动登出", unit: "分钟" },
  session_abs: { key: "session_abs", name: "最长登录时长", sub: "登录后最长可保持多久", unit: "小时" },
  lock_short_cnt: { key: "lock_short_cnt", name: "短时锁定 · 连续输错次数", sub: "连续输错几次后锁定", unit: "次", min: 3, max: 10 },
  lock_short_min: { key: "lock_short_min", name: "短时锁定 · 锁定时长", sub: "锁定多久后可重试", unit: "分钟", min: 5, max: 60 },
  lock_long_cnt: { key: "lock_long_cnt", name: "长时锁定 · 24 小时内输错次数", sub: "一天内累计输错几次后长时锁定", unit: "次" },
  lock_long_hour: { key: "lock_long_hour", name: "长时锁定 · 锁定时长", sub: "锁定多久后可重试", unit: "小时" },
};

/** 账号列表的筛选：只在已读到的全部账号里筛，不发请求。 */
type ListFilter = "all" | "ok" | "unbound" | "disabled" | "super";
/** 走审批的原操作在提醒里按页面上的叫法写，不用请求里的动作文字。 */
const PROPOSAL_NAME: Partial<Record<A1Intent["kind"], string>> = {
  create: "提交新建账号审批", profile: "编辑资料", role: "改角色", "2fa": "重置两步验证", disable: "停用账号", enable: "启用账号", logout: "撤销全部登录",
};
const PERMISSION_VERIFICATION_UNAVAILABLE = "登记已成功，核对暂时读不到。";
const PERMISSION_VERIFICATION_NOT_ALLOWED = "已按回执确认登记成功；当前账号不能读权限清单，无法再核对。";

const FILTER_TEXT: Record<Exclude<ListFilter, "all">, string> = { ok: "启用且已绑定两步验证", unbound: "启用但未绑定两步验证", disabled: "已停用", super: "超级管理员" };

function errorMessage(error: unknown) {
  return displayAdminError(error);
}

/** 卡片上的重试被后台明确拒绝：原因写在卡片上，不只在提示条里闪一下（OP-82）。 */
function replayRejectedText(code: string, expired: boolean) {
  return `后台已拒绝重试（${errorMessage(new Error(code)).replace(/[。.]$/, "")}），请先核实原操作。${expired ? RETRY_EXPIRED_TEXT : ""}`;
}

function roleKeyFromCode(roleCode: string) {
  const normalized = roleCode.trim().toUpperCase().replaceAll("-", "_");
  const builtins: Record<string, string> = {
    SUPER_ADMIN: "super", CONFIG_ADMIN: "config", FINANCE: "finance", RISK: "risk",
    CONTENT: "content", GROWTH: "growth", SUPPORT: "support", AUDITOR: "audit",
  };
  return builtins[normalized] ?? normalized.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function firstMatch(value: string | undefined, pattern: RegExp) {
  const match = value?.match(pattern);
  return match?.[1];
}

function operatorAccountId(id: string | number | null | undefined) {
  if (id === null || id === undefined) return null;
  const normalized = String(id).trim();
  if (!normalized) return null;
  if (/^\d+$/.test(normalized)) return Number(normalized);
  const tail = normalized.match(/(\d+)$/);
  return tail ? Number(tail[1]) : null;
}

function forceLogoutRole(role: string | undefined | null) {
  if (role === "superadmin" || role === "super") return "super";
  if (role === "risk") return "risk";
  if (role === "auditor") return "audit";
  return role ?? "";
}

export function A1Accounts({ ctx }: { ctx: ACtx }) {
  const reach = useReach();
  const { toast, openActionConfirm } = ctx;
  const operator = useAdminAuth((s) => s.operator || s.session?.operator || s.session?.username || "");
  const currentAdminId = useAdminAuth((s) => s.session?.adminId ?? null);
  const currentSessionRole = useAdminAuth((s) => s.session?.role ?? s.role);
  const isSuperAdmin = useAdminAuth((s) => s.session?.role === "super" || s.session?.role === "superadmin");
  const authorities = useAdminAuth((s) => s.session?.authorities ?? []);
  const canPropose = authorities.includes("platform_a2_write");
  const canReadRoles = authorities.includes("platform_a6_read");
  const canCreateAccount = isSuperAdmin && authorities.includes("platform_a1_write");
  const canChangeAlias = isSuperAdmin && authorities.includes("platform_a1_write");
  const canEditAccount = authorities.includes("platform_a1_write") && canPropose;
  const canChangeRole = authorities.includes("platform_a1_account_role_change") && canPropose;
  const canReset2fa = authorities.includes("platform_a1_account_2fa_reset") && canPropose;
  const canResetPassword = isSuperAdmin && authorities.includes("platform_a1_account_password_reset");
  const canChangeStatus = authorities.includes("platform_a1_account_disable") && canPropose;
  const canRegisterPermission = authorities.includes("platform_a1_rbac_grants_update");
  const [overview, setOverview] = useState<A1Overview | null>(null);
  /** 上次读成总览的时间：刷新失败、显示旧数据时写出来（ST-36）。 */
  const [overviewAt, setOverviewAt] = useState<number | null>(null);
  const [permissionCodesByRole, setPermissionCodesByRole] = useState<Record<string, string[]>>({});
  const [permissionDiffReady, setPermissionDiffReady] = useState(false);
  const [permissionDiffError, setPermissionDiffError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mutatingAction, setMutatingAction] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [perPage, setPerPage] = useState(10);
  const [naOpen, setNaOpen] = useState(false);
  const [accountOperations, setAccountOperations] = useState<A1Pending[]>([]);
  const [firstSendKey, setFirstSendKey] = useState<string>();
  const reloadPending = useCallback(() => setAccountOperations(a1PendingCommands.list().filter(r => r.actorId === useAdminAuth.getState().session?.adminId)), []);
  useEffect(() => { setAccountOperations(a1PendingCommands.list().filter(r => r.actorId === currentAdminId)); }, [currentAdminId]);
  const pendingOperations = accountOperations.filter(record => !record.verifiedNotExecuted && !record.permissionVerificationPending);
  useSyncExternalStore(a1Recovery.subscribe, a1Recovery.getRevision, () => 0);
  useSyncExternalStore(a1AvatarPreparationRecovery.subscribe, a1AvatarPreparationRecovery.getRevision, () => 0);
  useSyncExternalStore(a1AvatarCancellationRecovery.subscribe, a1AvatarCancellationRecovery.getRevision, () => 0);
  useSyncExternalStore(qualificationRecovery.subscribe, qualificationRecovery.getRevision, () => 0);
  const qualificationPending = groupPendingCommands.list().filter(isQualificationPending).filter(record => record.actorId === currentAdminId);
  const pendingAvatars = avatarDrafts.list().filter(row => row.actorId === currentAdminId && row.scope === "admin" && (!row.asset || row.cancelKey));
  const recoveryDeadlines = [...pendingOperations, ...pendingAvatars.map(draft => a1AvatarCancellation(draft) ?? draft)].map(record => record.expiresAt);
  recoveryDeadlines.push(...qualificationPending.map(record => qualificationRecovery.state(record).expiresAt));
  usePendingReplayDeadline(recoveryDeadlines.reduce<number | undefined>((first, deadline) =>
    deadline <= Date.now() ? first : Math.min(first ?? deadline, deadline), undefined));
  const submitting = useRef<{ intent: A1Intent; snapshot: A1Snapshot; reason: string; businessValue?: BusinessFormValue } | null>(null);
  const freshOverview = useRef<A1Overview | null>(null);
  const [overviewReady, setOverviewReady] = useState(false);
  const [detailAccount, setDetailAccount] = useState<A1Operator | null>(null);
  const canManageQualifications = useAdminAuth(s => canManageSupportQualifications(s.session));
  const canReadQualifications = isSuperAdmin && authorities.includes("platform_a1_read");
  const [avatarRecovery, setAvatarRecovery] = useState<string | null>(null);
  const [qualificationTarget, setQualificationTarget] = useState<{ id: string; kind: "SERVICE" | "SUPERVISOR" } | null>(null);
  const [editAccountTarget, setEditAccountTarget] = useState<A1Operator | null>(null);
  const [passwordReset, setPasswordReset] = useState<A1PasswordResetResult | null>(null);
  const [permissionDraft, setPermissionDraft] = useState({ code: "", name: "", path: "", type: "WRITE" as "READ" | "WRITE", amplifies: false });
  // 列表筛选、关键词搜索、新建重名提示、临时密码来自新建还是重置。
  const [filter, setFilter] = useState<ListFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const initialFiltersRead = useRef(false);
  const [createAliasTaken, setCreateAliasTaken] = useState(false);
  const [passwordFromCreate, setPasswordFromCreate] = useState(false);
  const [recheckIntent, setRecheckIntent] = useState<A1Intent | null>(null);
  const needsRecheck = useRef(false);
  const [recoveredForm, setRecoveredForm] = useState<(Extract<A1Intent, { kind: "create" | "profile" }> & { commandKey: string }) | null>(null);
  const roleFactsReady = useRef(false);
  const accountWriteInFlight = useRef(false);
  const businessRevision = useRef(0);
  const businessListeners = useRef(new Set<() => void>());
  useEffect(() => {
    businessRevision.current++;
    businessListeners.current.forEach(listener => listener());
  }, [currentAdminId, overview, overviewReady, permissionDiffReady, mutatingAction, authorities]);
  const subscribeRecovery = useCallback((listener: () => void) => {
    const stop = a1Recovery.subscribe(listener);
    businessListeners.current.add(listener);
    return () => { stop(); businessListeners.current.delete(listener); };
  }, []);
  const recoveryRevision = useCallback(() => a1Recovery.getRevision() + businessRevision.current, []);

  const refreshOverview = useCallback(async (quiet = false) => {
    const actorId = useAdminAuth.getState().session?.adminId;
    freshOverview.current = null;
    setOverviewReady(false);
    if (!quiet) {
      setLoading(true);
    }
    setLoadError(null);
    roleFactsReady.current = false;
    setPermissionDiffReady(false);
    setPermissionDiffError(null);
    try {
      const data = await fetchA1Overview();
      if (useAdminAuth.getState().session?.adminId !== actorId) return null;
      if (!initialFiltersRead.current && data.aliasSupported) {
        initialFiltersRead.current = true;
        const params = new URLSearchParams(window.location.search);
        const status = params.get("status"), size = Number(params.get("pageSize")), page = Number(params.get("page"));
        setSearchQuery(params.get("q") ?? "");
        if (status && Object.hasOwn(FILTER_TEXT, status)) setFilter(status as ListFilter);
        if ([10, 20, 50].includes(size)) setPerPage(size);
        if (Number.isSafeInteger(page) && page > 0) setPage(page - 1);
      }
      // 只有已拿到成功回执的花名操作才等待读回；列表里的值不能证明原命令的结果。
      for (const record of a1PendingCommands.list()) {
        if (record.actorId === actorId && record.request.kind === "alias" && record.received) {
          a1Recovery.settleAcknowledged(record);
          reloadPending();
        }
      }
      setOverview(data);
      setOverviewAt(Date.now());
      freshOverview.current = data;
      setOverviewReady(true);
      setDetailAccount(current => current ? data.operators.find(op => op.id === current.id) ?? null : null);
      if (!canReadRoles) {
        setPermissionCodesByRole({});
        return data;
      }
      try {
        const a6 = await fetchA6RolesOverview();
        const details = await Promise.all(a6.roles.filter((role) => role.status === 1).map((role) => fetchA6RoleDetail(role.id)));
        if (useAdminAuth.getState().session?.adminId !== actorId) return null;
        const codesByRole = Object.fromEntries(details.map((role) => [roleKeyFromCode(role.roleCode), role.permissionCodes]));
        if (!data.roles.every((role) => Array.isArray(codesByRole[role.key]))
          || !data.operators.every(op => !op.role || op.role === "unassigned" || Array.isArray(codesByRole[op.role]))) {
          throw new Error("A6_ROLE_PERMISSION_DIFF_INCOMPLETE");
        }
        setPermissionCodesByRole(codesByRole);
        roleFactsReady.current = true;
        setPermissionDiffReady(true);
      } catch (error) {
        setPermissionCodesByRole({});
        setPermissionDiffError(`角色权限没有读到：${displayAdminReadError(error)}`);
      }
      return data;
    } catch (error) {
      setLoadError(displayAdminReadError(error));
      return null;
    } finally {
      if (!quiet) {
        setLoading(false);
      }
    }
  }, [canReadRoles, reloadPending]);

  useEffect(() => {
    void refreshOverview();
  }, [currentAdminId, refreshOverview]);

  const roles = overview?.roles ?? [];
  const roleOptions = useMemo(() => [
    { key: "unassigned", name: "暂未分配", scope: "没有任何权限和菜单，在「角色管理」授权后再分配" },
    ...roles,
  ], [roles]);
  const operators = overview?.operators ?? [];
  const aliasSupported = overview?.aliasSupported ?? false;
  const currentOperator = useMemo(() => {
    const id = currentAdminId === null ? null : String(currentAdminId);
    return id ? operators.find((op) => op.id === id) ?? null : null;
  }, [currentAdminId, operators]);
  const currentForceLogoutRole = forceLogoutRole(currentOperator?.role ?? currentSessionRole);
  const canRevokeSession = isSuperAdmin && currentForceLogoutRole === "super" && authorities.includes("platform_a1_account_sessions_revoke");
  const canWriteAvatar = canWriteA1Avatar(currentAdminId ?? undefined);
  const securityBaselines = overview?.securityBaselines ?? [];
  const stats = overview?.stats;
  const effectiveSupers = stats?.effectiveSupers ?? 0;
  const governanceFrozen = effectiveSupers < 2;
  const canOpenCreate = canCreateAccount && (!overview || !governanceFrozen || canPropose);
  const profileEditBlockReason = !overviewReady ? errorMessage(new Error("A1_FRESH_OVERVIEW_REQUIRED"))
    : governanceFrozen ? "有效的超级管理员不足 2 人，暂时不能编辑账号资料"
    : mutatingAction ? "正在提交，请稍候" : null;
  const backendSessionBaseline = securityBaselines.find((b) => b.key === "session")?.value;
  const parsedSessionBaseline = readAdminSessionBaseline(backendSessionBaseline);
  const backendLockBaseline = securityBaselines.find((b) => b.key === "lock")?.value;
  const baselineCurrent = (key: string) => {
    if (key === "session_idle") return parsedSessionBaseline.idleDisabled ? "已停用" : parsedSessionBaseline.idleMinutes;
    if (key === "session_abs") return parsedSessionBaseline.unlimited ? "无固定上限" : parsedSessionBaseline.absoluteHours;
    if (key === "lock_short_cnt") return firstMatch(backendLockBaseline, /(\d+(?:\.\d+)?)\s*(?:times|次)/i) ?? null;
    if (key === "lock_short_min") return firstMatch(backendLockBaseline, /\/\s*(\d+(?:\.\d+)?)\s*min/i) ?? null;
    if (key === "lock_long_cnt") return firstMatch(backendLockBaseline, /\+\s*(\d+(?:\.\d+)?)\s*(?:times|次)/i) ?? null;
    if (key === "lock_long_hour") return firstMatch(backendLockBaseline, /\+\s*\d+(?:\.\d+)?\s*(?:times|次)\s*\/\s*(\d+(?:\.\d+)?)\s*h/i) ?? null;
    return null;
  };
  const registeredBaseline = (key: string): A1SecurityBaseline | undefined =>
    securityBaselines.find((baseline) => baseline.key === key);
  const securityBaselineRows: SecurityBaselineRow[] = [];
  if (registeredBaseline("session")) {
    securityBaselineRows.push(
      { ...SECURITY_BASELINE_META.session_idle, sourceKey: "session", current: baselineCurrent("session_idle"),
        unit: parsedSessionBaseline.idleDisabled ? undefined : "分钟",
        sub: parsedSessionBaseline.idleDisabled ? "无操作自动登出已关闭" : SECURITY_BASELINE_META.session_idle.sub, locked: true },
      { ...SECURITY_BASELINE_META.session_abs, sourceKey: "session", current: baselineCurrent("session_abs"), unit: parsedSessionBaseline.unlimited ? undefined : "小时", locked: true },
    );
  }
  if (registeredBaseline("lock")) {
    securityBaselineRows.push(
      { ...SECURITY_BASELINE_META.lock_short_cnt, sourceKey: "lock", current: baselineCurrent("lock_short_cnt"), locked: registeredBaseline("lock")?.locked ?? false },
      { ...SECURITY_BASELINE_META.lock_short_min, sourceKey: "lock", current: baselineCurrent("lock_short_min"), locked: registeredBaseline("lock")?.locked ?? false },
      { ...SECURITY_BASELINE_META.lock_long_cnt, sourceKey: "lock", current: baselineCurrent("lock_long_cnt"), locked: true },
      { ...SECURITY_BASELINE_META.lock_long_hour, sourceKey: "lock", current: baselineCurrent("lock_long_hour"), locked: true },
    );
  }
  const baselineDisplay = (baseline: SecurityBaselineRow) => (
    baseline.current == null ? "—" : `${baseline.current} ${baseline.unit ?? ""}`.trim()
  );
  const lockBaseline = backendLockBaseline || "未获取到";

  // 状态和关键词只筛选已读账号，不改变总览统计。
  const enabledOps = operators.filter((op) => op.status === "enabled");
  const unboundOps = enabledOps.filter((op) => !op.tfa);
  const okOps = enabledOps.filter((op) => op.tfa);
  const disabledOps = operators.filter((op) => op.status !== "enabled");
  const enabledSupers = enabledOps.filter((op) => op.role === "super");
  const onlineAccounts = operators.filter((op) => op.sessions > 0).length;
  const statusFiltered = filter === "all" ? operators
    : filter === "ok" ? okOps : filter === "unbound" ? unboundOps : filter === "disabled" ? disabledOps : operators.filter((op) => op.role === "super");
  const trimmedSearch = aliasSupported ? searchQuery.trim().toLowerCase() : "";
  const listed = trimmedSearch
    ? statusFiltered.filter(op => [op.name, op.alias, op.username].some(value => value?.toLowerCase().includes(trimmedSearch)))
    : statusFiltered;
  const pickFilter = (next: ListFilter) => { setFilter((current) => current === next ? "all" : next); setPage(0); };
  const clearListFilters = () => { setFilter("all"); setSearchQuery(""); setPage(0); };

  const totalPages = Math.max(1, Math.ceil(listed.length / perPage));
  const safePage = Math.min(page, totalPages - 1);
  const pageStart = listed.length ? safePage * perPage : 0;
  const pageEnd = Math.min(pageStart + perPage, listed.length);
  const pageRows = listed.slice(pageStart, pageEnd);
  const forceLogoutBlockReason = (op: A1Operator) => {
    const targetId = operatorAccountId(op.id);
    if (currentAdminId !== null && targetId !== null && targetId === currentAdminId) {
      return "不能撤销自己的登录";
    }
    if (op.role === "super") {
      return "超级管理员账号的登录不能被撤销";
    }
    if (op.sessions === 0) {
      return "该账号当前未登录";
    }
    return null;
  };
  const protectsEffectiveSuperFloor = (op: A1Operator) =>
    op.role === "super" && op.status === "enabled" && op.tfa && effectiveSupers <= 2;
  const changeRoleBlockReason = (op: A1Operator) => {
    if (!permissionDiffReady) return "角色权限没有读到，暂时不能改角色";
    if (governanceFrozen && op.role === "super") return "恢复期间只能把其他账号提升为超级管理员";
    if (protectsEffectiveSuperFloor(op)) return "改后有效的超级管理员会少于 2 人";
    return null;
  };
  const reset2faBlockReason = (op: A1Operator) => {
    if (!op.tfa) return "该账号尚未绑定两步验证，无需重置";
    if (governanceFrozen) return "有效的超级管理员不足 2 人，账号操作已暂停";
    if (protectsEffectiveSuperFloor(op)) return "重置后有效的超级管理员会少于 2 人";
    return null;
  };
  const disableAccountBlockReason = (op: A1Operator) => {
    if (governanceFrozen) return "有效的超级管理员不足 2 人，账号操作已暂停";
    if (protectsEffectiveSuperFloor(op)) return "停用后有效的超级管理员会少于 2 人";
    return null;
  };

  const pendingFor = (intent: A1Intent) => a1PendingCommands.list().find(r => r.actorId === currentAdminId && !r.verifiedNotExecuted && !r.permissionVerificationPending && a1IntentSlot(r.intent) === a1IntentSlot(intent));
  // 调用时现读存储：确认框里的 run 可能是旧渲染的闭包，同框重试头像成功后不能还拿旧的未决记录拦提交。
  const otherAccountPending = (id: string) => groupPendingCommands.list().some(row => isQualificationPending(row) && row.actorId === currentAdminId && row.intent.targetId === id)
    || avatarDrafts.list().some(row => row.actorId === currentAdminId && row.scope === "admin" && (!row.asset || row.cancelKey) && row.fingerprint === avatarDraftFingerprint(row.actorId, "admin", id));
  const accountLockReason = (account: A1Operator, forAlias = false) => {
    const pending = pendingFor({ kind: "alias", account });
    if (pending?.ticket?.status === "pending") return forAlias ? ALIAS_APPROVAL_LOCK : "已提交，等待审批后执行";
    if (pending?.request.kind === "alias" || otherAccountPending(account.id)) return ACCOUNT_OUTCOME_UNKNOWN;
    return pending ? errorMessage(new Error("A1_ORIGINAL_OPERATION_PENDING")) : null;
  };
  const recoveryStarted = () => {
    freshOverview.current = null;
    setOverviewReady(false);
    setNaOpen(false); setEditAccountTarget(null); setDetailAccount(null);
  };
  const requireActor = (intent: A1Intent | null, writing: boolean, approval = false) => {
    const auth = useAdminAuth.getState(), session = auth.session;
    if (!auth.isAuthenticated || auth.logoutPending || auth.logoutUnknown || !session || session.adminId !== currentAdminId || session.passwordChangeRequired
      || !session.authorities.includes("platform_a1_read") || !canAccessResolvedPath(resolveVisibleDomains(session), "/platform/rbac")) throw new Error("A1_SESSION_CHANGED");
    if (writing && (!intent || !session.authorities.includes(a1IntentAuthority(intent)) || approval && !session.authorities.includes("platform_a2_write")
      || ["create", "alias", "password", "session", "logout"].includes(intent.kind) && !["super", "superadmin"].includes(session.role))) throw new Error("A1_OPERATION_FORBIDDEN");
    return session;
  };
  const canWriteOriginal = (record: A1Pending, asDraft = false) => {
    if (record.actorId !== currentAdminId) return false;
    if ((record.intent.kind === "logout" || record.intent.kind === "session") && !canRevokeSession) return false;
    const approval = asDraft && record.intent.kind === "create" ? !!overview && governanceFrozen : record.request.kind === "proposal";
    try { requireActor(record.intent, true, approval); return true; }
    catch { return false; }
  };
  const requireWritableIntent = (intent: A1Intent, retry = false) => {
    const data = freshOverview.current;
    if (!data || needsRecheck.current || accountWriteInFlight.current) throw new Error("A1_FRESH_OVERVIEW_REQUIRED");
    const recovery = data.stats.effectiveSupers < 2;
    requireActor(intent, true, intent.kind === "create" ? intent.approval : !["alias", "password", "permission", "session"].includes(intent.kind));
    if (intent.kind === "create") {
      if (intent.form.alias && !data.aliasSupported) throw new Error("A1_FRESH_OVERVIEW_REQUIRED");
      if (intent.approval !== recovery || recovery && intent.form.role !== "super") throw new Error("A1_FRESH_OVERVIEW_REQUIRED");
      return;
    }
    if (intent.kind === "permission") { if (recovery) throw new Error("ADMIN_GOVERNANCE_FROZEN"); return; }
    const current = data.operators.find(op => op.id === intent.account.id);
    if (!retry && otherAccountPending(intent.account.id)) throw new Error(ACCOUNT_OUTCOME_UNKNOWN);
    if (intent.kind === "alias") {
      if (!current || !data.aliasSupported || intent.account.alias === undefined) throw new Error("A1_FRESH_OVERVIEW_REQUIRED");
      return;
    }
    if (!current || !retry && current.version !== intent.account.version) throw new Error("ACCOUNT_VERSION_STALE");
    if (recovery && !["role", "enable", "logout", "session"].includes(intent.kind)) throw new Error("ADMIN_GOVERNANCE_FROZEN");
    if (intent.kind === "role" && (!roleFactsReady.current || (intent.picked !== "unassigned" && !data.roles.some(role => role.key === intent.picked))
      || intent.picked === current.role || recovery && (current.role === "super" || intent.picked !== "super"))) throw new Error("A1_FRESH_OVERVIEW_REQUIRED");
    if (intent.kind === "enable" && recovery && (current.role !== "super" || !current.tfa)) throw new Error("ADMIN_GOVERNANCE_FROZEN");
    if (intent.kind === "2fa" && !current.tfa) throw new Error("ADMIN_MFA_NOT_BOUND");
    if ((intent.kind === "disable" || intent.kind === "2fa" || intent.kind === "role" && intent.picked !== "super") && current.role === "super" && current.status === "enabled" && current.tfa && data.stats.effectiveSupers <= 2) throw new Error("MIN_EFFECTIVE_SUPER_REQUIRED");
    if ((intent.kind === "disable" && current.status !== "enabled") || (intent.kind === "enable" && current.status !== "disabled")) throw new Error("ACCOUNT_VERSION_STALE");
    if (intent.kind === "logout" || intent.kind === "session") {
      if (current.id === String(currentAdminId) || current.role === "super" || current.sessions === 0) throw new Error("FORCE_LOGOUT_FORBIDDEN");
      if (intent.kind === "session" && !current.sessionDetails?.some(s => s.sessionId === intent.sessionId)) throw new Error("ADMIN_SESSION_NOT_FOUND");
    }
  };
  const requireNewIntent = (intent: A1Intent) => {
    if (pendingFor(intent)) throw new Error("A1_ORIGINAL_OPERATION_PENDING");
    requireWritableIntent(intent);
  };
  const checkTicket = (record: A1Pending, ticket: A2OperationRow) => {
    if (record.request.kind !== "proposal" || !ticket.mine || ticket.obj !== record.request.input.obj || ticket.action !== record.request.input.action
      || ticket.operationCode !== record.request.input.command.op) throw new Error("A1_PROPOSAL_RECEIPT_MISMATCH");
  };
  const queryOriginal = async (original: A1Pending, announce = true, fromConfirm = false) => {
    const result = await a1Recovery.query(original, async (record): Promise<{
      conclusion: PendingRecoveryConclusion; ticket?: A2OperationRow;
      permissionVerification?: "checked" | "unavailable" | "not-allowed";
    }> => {
      requireActor(record.intent, false);
      if (record.actorId !== currentAdminId) throw new Error("A1_SESSION_CHANGED");
      if (record.request.kind === "proposal") {
        const ticket = await fetchA2ProposalByKey(record.commandKey, true, "a");
        requireActor(record.intent, false);
        if (!ticket) return { conclusion: record.received || record.ticket ? "unknown" : "not-found" };
        checkTicket(record, ticket);
        return { conclusion: ticket.status === "approved" ? "succeeded" : ticket.status === "pending" ? "unknown" : "not-executed", ticket };
      }

      if (record.request.kind === "session") {
        const request = record.request;
        const data = await refreshOverview(true);
        if (!data) throw new Error("A1_FRESH_OVERVIEW_REQUIRED");
        requireActor(record.intent, false);
        const account = data.operators.find(item => item.id === request.accountId);
        // Absence in a complete session list proves the original device is offline.
        const offline = account?.sessionDetails && account.sessions === account.sessionDetails.length
          && !account.sessionDetails.some(item => item.sessionId === request.sessionId);
        return { conclusion: offline ? "succeeded" : "unknown" };
      }

      const conclusion = record.permissionVerificationPending ? "succeeded" : await queryA1DirectReceipt(record);
      const session = requireActor(record.intent, false);
      if (conclusion === "succeeded" && record.request.kind === "permission") {
        if (!session.authorities.includes("platform_a8_read")) return { conclusion, permissionVerification: "not-allowed" };
        const code = record.request.input.permissionCode.toLowerCase();
        const detail = await fetchA8PermissionDetail(code).catch(() => null);
        requireActor(record.intent, false);
        return { conclusion, permissionVerification: detail?.permissionCode === code ? "checked" : "unavailable" };
      }
      return { conclusion: record.received && conclusion !== "succeeded" ? "unknown" : conclusion };
    });
    if (!result) return false;
    if (result.ticket?.status === "pending") {
      a1PendingCommands.remember(original.fingerprint, original.commandKey, { ...original, received: true, ticket: result.ticket });
      reloadPending();
      if (announce) {
        if (fromConfirm) ctx.closeActionConfirm?.();
        toast("已提交，等待审批后执行");
      }
      return true;
    }

    const { conclusion } = result;
    if (conclusion === "not-found" || conclusion === "unknown") {
      if (announce) toast(conclusion === "not-found" ? "没查到原操作，原记录继续保留。"
        : original.request.kind === "session" ? errorMessage(new Error("A1_READBACK_ONLY"))
          : errorMessage(new Error("A1_ORIGINAL_OPERATION_PENDING")));
      return false;
    }

    const request = original.request;
    if (result.permissionVerification === "unavailable") {
      a1PendingCommands.remember(original.fingerprint, original.commandKey, { ...original, received: true, permissionVerificationPending: true });
      reloadPending();
      if (fromConfirm) ctx.closeActionConfirm?.();
      if (announce) toast(PERMISSION_VERIFICATION_UNAVAILABLE);
      return true;
    }
    if (request.kind !== "session" && announce && (request.kind === "proposal" || conclusion !== "succeeded")) {
      if (!await refreshOverview(true)) throw new Error("A1_FRESH_OVERVIEW_REQUIRED");
    }
    requireActor(original.intent, false);
    if (conclusion !== "succeeded") {
      if (a1Recovery.state(original).conclusion !== conclusion) return false;
      a1PendingCommands.remember(original.fingerprint, original.commandKey, { ...original, ticket: result.ticket ?? original.ticket, verifiedNotExecuted: true });
      reloadPending();
      if (fromConfirm) ctx.closeActionConfirm?.();
      if (announce) toast("查到原结果：没有执行，记录已解除。");
      return true;
    }
    if (!a1Recovery.settleFromQuery(original, conclusion)) return false;
    reloadPending();
    if (fromConfirm) ctx.closeActionConfirm?.();
    if (original.intent.kind === "create" || original.intent.kind === "profile") {
      const { intent, actorId } = original;
      const avatar = intent.kind === "create" ? findNewAccountAvatar(actorId, intent.form.avatarAssetId)
        : avatarDrafts.list().find(row => row.fingerprint === avatarDraftFingerprint(actorId, "admin", intent.account.id) && row.asset?.assetId === (intent.form.avatarAssetId ?? null));
      if (avatar) avatarDrafts.forget(avatar.fingerprint, avatar.commandKey);
    }
    if (request.kind === "create" || request.kind === "password") void refreshOverview(true);
    if (announce) toast(result.ticket ? "原审批单：已批准"
      : original.request.kind === "create" ? "查到原结果：账号已建好。一次性密码这里拿不到，请给这个账号重置一次密码，把新的一次性密码交给对方。"
        : original.request.kind === "password" ? "查到原结果：密码已重置。一次性密码这里拿不到，请再重置一次，把新的一次性密码交给对方。"
          : original.request.kind === "session" ? "该设备已下线" : result.permissionVerification === "not-allowed"
            ? PERMISSION_VERIFICATION_NOT_ALLOWED : "已核对权限登记成功。");
    return true;
  };

  const retryReason = (record: A1Pending, state = a1Recovery.state(record)) => {
    if (state.replayBlock) return pendingReplayReason(state, errorMessage(new Error("A1_COMMAND_STORAGE_UNAVAILABLE")));
    try { requireWritableIntent(record.intent, true); }
    catch (error) { return errorMessage(error); }
  };
  const executeOriginal = async (record: A1Pending, retry: boolean) => {
    requireActor(record.intent, true, record.request.kind === "proposal");
    if (retry) {
      const blocked = retryReason(record);
      if (blocked) throw new Error(blocked);
    }
    if (!a1PendingCommands.isDurablyStored(record.fingerprint, record.commandKey)) throw new Error("A1_COMMAND_STORAGE_UNAVAILABLE");
    accountWriteInFlight.current = true;
    if (!retry) setFirstSendKey(record.commandKey);
    setMutatingAction(record.request.kind === "proposal" ? record.request.input.action.replace(/ \(A1\)$/, "")
      : record.intent.kind === "alias" ? "修改账号花名" : record.intent.kind === "create" ? "新建账号" : record.intent.kind === "password" ? "重置密码" : record.intent.kind === "session" ? "让这台设备下线" : "登记新权限");
    let result: Awaited<ReturnType<typeof sendA1Pending>>;
    try { result = await (retry ? a1Recovery.replay(record, sendA1Pending) : sendA1Pending(record)); }
    catch (error) {
      const uncertain = isA1OutcomeUncertainError(error) || isA2OutcomeUncertainError(error);
      const status = (error as { status?: number } | null)?.status;
      if (!retry && !uncertain && typeof status === "number" && isDeterministicRejection(status)) {
        a1PendingCommands.forget(record.fingerprint, record.commandKey);
        // 花名有独立的冲突处理；只有操作者点「加载最新」才更换基准。
        if (record.intent.kind === "alias") {
          reloadPending();
          throw error;
        }
        // 重名直接回到仍在编辑的抽屉，不触发重新打开确认框的通用复核流程。
        if (record.intent.kind === "create" && (error as { backendMessage?: string }).backendMessage === "ADMIN_ALIAS_TAKEN") {
          reloadPending();
          setCreateAliasTaken(true);
          ctx.closeActionConfirm?.();
          throw error;
        }
        if (record.intent.kind !== "role" || !isPermissionDenied(error)) {
          needsRecheck.current = true;
          setRecheckIntent(record.intent);
        }
        await refreshOverview(true);
      }
      reloadPending();
      if (record.intent.kind !== "alias" && isA1OutcomeUncertainError(error)) Object.assign(error, { confirmCopy: "结果未知，可能已经生效。原请求已保留，请查询原操作。" });
      throw error;
    } finally {
      accountWriteInFlight.current = false;
      setMutatingAction(null);
      if (!retry) setFirstSendKey(undefined);
    }
    if (useAdminAuth.getState().session?.adminId !== record.actorId) throw new Error("A1_SESSION_CHANGED");
    if (result.kind === "alias") {
      a1PendingCommands.remember(record.fingerprint, record.commandKey, { ...record, received: true });
      reloadPending();
      setDetailAccount(null);
      toast(retry ? `原操作已成功：花名已改为 ${result.account.alias}` : `花名已改为 ${result.account.alias}`, "success");
      if (result.account.id === String(record.actorId)) window.dispatchEvent(new Event(ADMIN_SESSION_REFRESH_EVENT));
      void refreshOverview(true);
      return result;
    }
    if (result.kind === "proposal") {
      checkTicket(record, result.ticket);
      a1PendingCommands.remember(record.fingerprint, record.commandKey, { ...record, received: true });
      reloadPending();
      // A replayed POST is the old creation receipt, never today's ticket state.
      if (retry) {
        if (!await queryOriginal(record)) throw new Error("A1_PROPOSAL_STATUS_UNKNOWN");
      } else {
        a1PendingCommands.remember(record.fingerprint, record.commandKey, { ...record, received: true, ticket: result.ticket }); reloadPending();
        toast("已提交，等待审批后执行");
      }
      return result;
    }
    if (result.kind === "create" && record.request.kind === "create") {
      if (result.account.username !== record.request.input.username || result.account.role !== (record.request.input.role || "unassigned")) throw new Error("A1_MUTATION_RESPONSE_UNREADABLE");
      setPasswordFromCreate(true); setPasswordReset({ account: result.account, temporaryPassword: result.account.temporaryPassword! });
      const avatar = findNewAccountAvatar(record.actorId, record.request.input.avatarAssetId);
      if (avatar) avatarDrafts.forget(avatar.fingerprint, avatar.commandKey);
    } else if (result.kind === "password") {
      if (record.request.kind !== "password" || result.result.account.id !== record.request.accountId) throw new Error("A1_MUTATION_RESPONSE_UNREADABLE");
      setPasswordFromCreate(false); setPasswordReset(result.result);
    } else if (result.kind === "session" && record.request.kind === "session" && result.account.id !== record.request.accountId
      || result.kind === "permission" && record.request.kind === "permission" && result.permission.permissionCode !== record.request.input.permissionCode.toLowerCase()) throw new Error("A1_MUTATION_RESPONSE_UNREADABLE");
    recoveryStarted();
    await refreshOverview(true);
    a1Recovery.settleAcknowledged(record);
    reloadPending();
    if (retry) toast(displayAdminError(new Error("A1_ORIGINAL_OPERATION_CONFIRMED")));
    return result;
  };
  const submitRequest = async (request: A1Request, draft = submitting.current) => {
    if (!draft || !currentAdminId) throw new Error("A1_SESSION_CHANGED");
    requireNewIntent(draft.intent);
    const fingerprint = `${currentAdminId}:${a1IntentSlot(draft.intent)}`, commandKey = crypto.randomUUID();
    const extra = JSON.parse(JSON.stringify({ actorId: currentAdminId, intent: draft.intent, snapshot: draft.snapshot, request, confirmationReason: draft.reason, businessValue: draft.businessValue }));
    a1PendingCommands.remember(fingerprint, commandKey, extra);
    const record = a1PendingCommands.list().find(row => row.commandKey === commandKey);
    if (!record || !a1PendingCommands.isDurablyStored(fingerprint, commandKey)) {
      a1PendingCommands.forget(fingerprint, commandKey); reloadPending();
      throw new Error("A1_COMMAND_STORAGE_UNAVAILABLE");
    }
    if (draft.intent.kind === "create") linkNewAccountAvatar(currentAdminId, commandKey, draft.intent.form.avatarAssetId);
    reloadPending();
    return executeOriginal(record, false);
  };
  const propose = async (_toast: typeof toast, spec: ProposeSpec) => {
    const session = requireActor(submitting.current!.intent, true, true);
    await submitRequest({ kind: "proposal", input: {
      action: `${spec.action} (A1)`, obj: spec.obj, beforeValue: spec.before, afterValue: spec.after,
      operator: session.operator || session.username || operator, operatorRole: roleLabel(session.role), type: spec.type,
      amplifies: !!spec.amplifies, sos: !!spec.sos, roleGate: spec.gateLabel, reason: spec.reason, sourceDomain: spec.sourceDomain,
      command: spec.command, target: spec.target, targets: spec.targets,
    } });
    return "proposed" as const;
  };
  // 改角色的新角色在确认框里选：intent 传函数时按提交时选的值生成，存下的原操作和以前一样（BUG-918）。
  const openOperation = (intentFor: A1Intent | ((value?: string) => A1Intent), spec: A4ActionConfirmReq) => {
    const snapshot = { roles, codes: permissionCodesByRole, permissionReady: permissionDiffReady, effectiveSupers };
    let saved: A1Pending | null = null;
    openActionConfirm({ ...spec,
      getPendingReason: () => saved && a1PendingCommands.list().some(r => r.commandKey === saved!.commandKey) ? saved.confirmationReason : undefined,
      getPendingBusinessValue: () => saved?.businessValue,
      getPendingRecovery: () => {
        const record = saved;
        if (!record) return;
        const state = a1Recovery.state(record);
        const queryOnly = !canWriteOriginal(record);
        return {
          state, expiresAt: state.expiresAt, queryOnly, blockedReason: queryOnly ? undefined : retryReason(record, state),
          subscribe: subscribeRecovery, getRevision: recoveryRevision,
          query: async () => { await queryOriginal(record, true, true); },
        };
      },
      run: async (reason, value, businessValue) => {
        if (saved) {
          if (!a1PendingCommands.list().some(r => r.commandKey === saved!.commandKey)) throw new Error("A1_OPERATION_REOPEN_REQUIRED");
          await executeOriginal(saved, true);
          return true;
        }
        const intent = typeof intentFor === "function" ? intentFor(value) : intentFor;
        requireNewIntent(intent);
        submitting.current = { intent, snapshot, reason, businessValue };
        try { return await spec.run(reason, value, businessValue); }
        finally { saved = pendingFor(intent) ?? null; submitting.current = null; }
      },
    });
  };

  useEffect(() => {
    if (!overviewReady) return;
    if (page !== safePage) setPage(safePage);
    if (!aliasSupported) return;
    const url = new URL(window.location.href);
    const params = { q: searchQuery.trim(), status: filter === "all" ? "" : filter,
      page: safePage ? String(safePage + 1) : "", pageSize: perPage === 10 ? "" : String(perPage) };
    for (const [key, value] of Object.entries(params)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [aliasSupported, filter, overviewReady, page, perPage, safePage, searchQuery]);

  const codesOf = (role: string) => role === "unassigned" || !role ? [] : permissionCodesByRole[role] ?? [];
  const gainLoss = (from: string, to: string) => {
    const before = new Set(codesOf(from)), after = new Set(codesOf(to));
    return { gained: [...after].filter((code) => !before.has(code)).length, lost: [...before].filter((code) => !after.has(code)).length };
  };

  // 改角色一步完成（BUG-918）：点「改角色」直接打开确认框，框里选新角色（默认现在的角色），选了以后同框对照权限、填理由提交审批。
  const changeRole = (op: A1Operator) => {
    const blocked = changeRoleBlockReason(op);
    if (blocked) {
      toast(blocked);
      return;
    }
    confirmRoleChange(op, op.role);
  };

  const confirmRoleChange = (op: A1Operator, initialPicked: string) => {
    const displayName = operatorDisplayName(op);
    const displayLabel = operatorDisplayLabel(op);
    const identity = operatorIdentity(op);
    const currentName = roleName(roles, op.role);
    const allowedRoles = governanceFrozen ? roleOptions.filter((role) => role.key === op.role || role.key === "super") : roleOptions;
    // 打开时把每个能选的角色的增减算好。
    const changes = Object.fromEntries(allowedRoles.map((role) => {
      const diff = gainLoss(op.role, role.key);
      const beforeCodes = new Set(codesOf(op.role)), afterCodes = new Set(codesOf(role.key));
      const gainedCodes = [...afterCodes].filter((code) => !beforeCodes.has(code)), lostCodes = [...beforeCodes].filter((code) => !afterCodes.has(code));
      return [role.key, { diff, gainedCodes, lostCodes, riskyGained: gainedCodes.filter(isHighRiskCode).length, beforeSize: beforeCodes.size, afterSize: afterCodes.size }];
    }));
    openOperation((picked = "") => ({ kind: "role", account: op, picked }), { briefKind: "security",
      action: `变更角色 · ${displayName}`,
      title: `改角色 · ${adminIdentityToastText(identity, displayName)}`,
      detail: "",
      icon: "sliders",
      amplifies: false,
      effect: approvalTag("批准前角色和权限不变。"),
      confirmLabel: "提交审批",
      // 角色有十来个，新角色用下拉选（CP-57），默认选中现在的角色；选回现在的角色时确认不可用，原因进按钮提示。
      businessForm: {
        kind: "multi-field",
        hint: governanceFrozen ? "恢复期间只能把账号提升为超级管理员。" : undefined,
        // 批准时的影响不写在下拉下面：写在事实块里固定高度的一块，下拉的位置不随选的角色变（BUG-918）。
        feedback: ({ role: picked = op.role }) => {
          if (picked === op.role) return { message: "先选一个新角色", invalid: true, field: "role" };
          return { message: "", invalid: false };
        },
        fields: [{
          key: "role", label: "新角色", inputKind: "select", current: initialPicked,
          options: allowedRoles.map((role) => role.key),
          optionLabels: Object.fromEntries(allowedRoles.map((role) => [role.key, `${role.name}${role.key === op.role ? "（现在）" : ""}`])),
        }],
      },
      // 没选新角色时「角色」只写现在的，「权限变化」和明细折叠也占着位置，选了以后只换内容，下拉不往下挪（BUG-918）。
      facts: (_value, form) => {
        const picked = form?.role && form.role !== op.role ? form.role : undefined;
        const change = picked ? changes[picked] : undefined;
        const effect = picked && [
          picked === "unassigned" && "批准后这个账号没有任何权限和菜单",
          picked !== "support" && picked !== "super" && "批准时会移除客服资格，名下还有客户或组成员时会被拒绝",
        ].filter(Boolean).join("；");
        return (
          <>
            <Facts>
              <Fact k="账号"><AdminIdentityInline identity={identity} fallback={displayLabel} /></Fact>
              <Fact k="角色">{picked ? <Change from={currentName} to={roleName(roles, picked)} /> : currentName}</Fact>
              {approverFacts(A_APPROVAL_PERMISSION_NAMES.platform_a1_account_role_change)}
              <Fact k="权限变化" tone={change && change.diff.gained > 0 ? "warn" : undefined}>
                {change ? <>多出 {change.diff.gained} 项{change.riskyGained > 0 ? `（${change.riskyGained} 项高风险）· ` : " · "}少掉 {change.diff.lost} 项</>
                  : <span className="a1-role-pending">选了新角色后显示</span>}
              </Fact>
            </Facts>
            {/* 紧跟「权限变化」：多出权限时的风险句（没有多出不出）和批准时的影响。这块选之前就占着两行，选哪个角色高度都不变，下面的下拉不挪（BUG-918）。 */}
            <div className="a1-role-effect">
              {change && change.diff.gained > 0 && <FieldWarning>多出的权限批准后马上能用，请确认这个人确实需要。</FieldWarning>}
              {effect && <p>{effect}。</p>}
            </div>
            <Fold inset title="多出和少掉的权限" summary={change ? `改前 ${change.beforeSize} 项 → 改后 ${change.afterSize} 项` : "还没选新角色"} explain={HIGH_RISK_EXPLAIN}>
              {change ? (
                <div className="a1-page a1-sheet">
                  <div className="a1-role-lists" data-proof="role-perm-diff-confirm">
                    <section aria-label="多出的权限"><h4 className="a1-role-list-title" data-tone="gain">多出的权限<span>{change.gainedCodes.length} 项</span></h4><PermGroups codes={change.gainedCodes} label="多出的权限" tone="gain" markRisk empty="没有多出的权限" /></section>
                    <section aria-label="少掉的权限"><h4 className="a1-role-list-title" data-tone="loss">少掉的权限<span>{change.lostCodes.length} 项</span></h4><PermGroups codes={change.lostCodes} label="少掉的权限" tone="loss" markRisk empty="没有少掉的权限" /></section>
                  </div>
                </div>
              ) : <p>选了新角色后，这里分两列列出多出和少掉的权限。</p>}
            </Fold>
          </>
        );
      },
      statedBrief: {
        impact: "换成新角色的权限，已登录的设备不会被踢下线。",
        check: "批准时账号已被别人改过，或有效的超级管理员会少于 2 人，会被拒绝。",
      },
      run: async (reason, picked) => {
        const roleStr = (picked || "").trim();
        if (!allowedRoles.some((r) => r.key === roleStr)) {
          toast(`无法保存：角色无效（${roleStr}）`);
          return;
        }
        if (roleStr === op.role) {
          toast("新角色与当前角色相同");
          return;
        }
        if (op.role === "super" && op.status === "enabled" && op.tfa && roleStr !== "super" && effectiveSupers - 1 < 2) {
          toast("不能执行：有效的超级管理员会少于 2 人");
          return;
        }
        const def = findHighOp("a1_account_change_role")!;
        await propose(toast, {
          action: `变更角色 · ${displayName} → ${roleName(roles, roleStr)}`,
          obj: String(op.id),
          before: roleName(roles, op.role),
          after: roleName(roles, roleStr),
          type: "acct",
          amplifies: false,
          gate: { roles: [] },
          gateLabel: def.gateLabel,
          reason,
          sourceDomain: "A1",
          command: def.buildCommand({ accountId: op.id, role: roleStr, expectedVersion: op.version }),
          target: def.buildTarget({ accountId: op.id }),
        });
      },
    });
  };

  const reset2fa = (op: A1Operator) => {
    const identity = operatorIdentity(op);
    openOperation({ kind: "2fa", account: op }, { briefKind: "security",
    action: `重置两步验证 · ${operatorDisplayName(op)}`,
    title: "重置两步验证",
    detail: "",
    amplifies: false,
    effect: approvalTag("批准前两步验证不变，账号照常可以登录。"),
    confirmTone: "danger",
    confirmLabel: "提交审批",
    facts: (
      <Facts>
        <Fact k="账号"><AdminIdentityInline identity={identity} fallback={operatorDisplayLabel(op)} /></Fact>
        <Fact k="两步验证"><Change from="已绑定" to="待重新绑定" /></Fact>
        <Fact k="在线设备">{op.sessions} 台，批准后全部下线</Fact>
        {approverFacts(A_APPROVAL_PERMISSION_NAMES.platform_a1_account_2fa_reset)}
      </Facts>
    ),
    statedBrief: {
      impact: "骗子常用这一步盗号，先用另一种方式核实是本人。",
      check: "核验方式、时间和工单号写进理由，系统不另外核对；批准时账号已被别人改过或已解绑，会被拒绝。",
    },
    businessForm: {
      kind: "identity-verify",
      subject: adminIdentityFullText(identity, operatorDisplayLabel(op)),
      channels: ["视频核实", "当面核实", "回拨预留工作号"],
      ticketHint: "如 SEC-20260618-001",
    },
    run: async (reason, _value, businessValue) => {
      const verify = `核验 ${businessValue?.channel ?? "—"} · ${businessValue?.verifiedAt || "—"} · 工单 ${businessValue?.ticket || "—"}`;
      const def = findHighOp("a1_account_reset_2fa")!;
      await propose(toast, {
        action: `重置两步验证 · ${operatorDisplayName(op)}`,
        obj: String(op.id),
        before: "已绑定",
        after: "待重新绑定",
        type: "acct",
        amplifies: false,
        gate: { roles: [] },
        gateLabel: def.gateLabel,
        reason: `${reason}；${verify}`,
        sourceDomain: "A1",
        command: def.buildCommand({ accountId: op.id, expectedVersion: op.version }),
        target: def.buildTarget({ accountId: op.id }),
      });
    },
  });
  };

  const resetPassword = (op: A1Operator) => {
    const identity = operatorIdentity(op);
    openOperation({ kind: "password", account: op }, { briefKind: "security",
    action: `重置密码 · ${operatorDisplayName(op)}`,
    title: "重置密码",
    detail: "",
    amplifies: false,
    effect: <>{directTag()}</>,
    confirmTone: "danger",
    confirmLabel: "确认重置密码",
    facts: (
      <Facts>
        <Fact k="账号"><AdminIdentityInline identity={identity} fallback={operatorDisplayLabel(op)} /></Fact>
        <Fact k="登录名"><span data-mono>{op.username || "读不到"}</span></Fact>
        <Fact k="在线设备">{op.sessions} 台，确认后马上全部下线</Fact>
        <Fact k="两步验证">不变</Fact>
      </Facts>
    ),
    statedBrief: {
      impact: "生成 20 位临时密码，只在结果里显示一次；这个账号所有设备下线，下次登录先改密码。",
      check: "核验方式、时间和工单号写进理由；账号刚被别人改过时会提示失败，刷新后重来。",
    },
    businessForm: {
      kind: "identity-verify",
      subject: adminIdentityFullText(identity, operatorDisplayLabel(op)),
      channels: ["视频核实", "当面核实", "回拨预留工作号"],
      ticketHint: "如 SEC-20260618-001",
    },
    run: async (reason, _value, businessValue) => {
      const verify = `核验 ${businessValue?.channel ?? "—"} · ${businessValue?.verifiedAt || "—"} · 工单 ${businessValue?.ticket || "—"}`;
      await submitRequest({ kind: "password", accountId: op.id, expectedVersion: op.version, reason: `${reason}；${verify}`, operator });
      toast(`${adminIdentityToastText(identity, operatorDisplayName(op))} 密码已重置 · 临时密码只展示在当前弹窗`);
      return true;
    },
  });
  };

  const editAccount = (op: A1Operator, form: A1UpdateAccountInput) => {
    const usernameChanged = form.username !== (op.username || "").trim().toLowerCase();
    const changes: Array<[string, string, string]> = [
      ["登录名", (op.username || "").trim().toLowerCase(), form.username],
      ["显示名", op.name, form.displayName],
      ["工作邮箱", op.email || "", form.email ?? op.email ?? ""],
    ];
    if (form.avatarAssetId !== undefined) changes.push(["头像", op.avatarAssetId ?? "", form.avatarAssetId]);
    if (form.avatarGender !== undefined) changes.push(["头像分类", AVATAR_GENDER_OPTIONS.find(item => item.value === op.avatarGender)?.label ?? "", AVATAR_GENDER_OPTIONS.find(item => item.value === form.avatarGender)!.label]);
    const changed = changes.filter(([, before, after]) => before !== after);
    const genderLabel = (value?: string | null) => AVATAR_GENDER_OPTIONS.find(item => item.value === value)?.label ?? "未指定";
    const genderFrom = genderLabel(op.avatarGender), genderTo = form.avatarGender === undefined ? genderFrom : genderLabel(form.avatarGender);
    openOperation({ kind: "profile", account: op, form }, { briefKind: "security",
      action: `编辑账号 · ${operatorDisplayName(op)}`,
      title: "提交资料修改",
      detail: "",
      amplifies: false,
      effect: approvalTag("批准前资料和头像都不变。"),
      confirmLabel: "提交审批",
      facts: (
        <Facts>
          <Fact k="账号"><AdminIdentityInline identity={operatorIdentity(op)} fallback={operatorDisplayLabel(op)} /></Fact>
          {usernameChanged && <Fact k="登录名"><Change from={op.username || "读不到"} to={form.username} /></Fact>}
          {form.displayName !== operatorDisplayName(op) && <Fact k="显示名"><Change from={operatorDisplayName(op)} to={form.displayName} /></Fact>}
          {(form.email ?? "") !== (op.email || "") && <Fact k="工作邮箱"><Change from={op.email || "未填写"} to={form.email || "未填写"} /></Fact>}
          {form.avatarAssetId && form.avatarAssetId !== op.avatarAssetId && <Fact k="头像">换成新头像</Fact>}
          {genderFrom !== genderTo && <Fact k="头像分类"><Change from={genderFrom} to={genderTo} /></Fact>}
          {approverFacts(A_APPROVAL_PERMISSION_NAMES.platform_a1_write)}
        </Facts>
      ),
      statedBrief: {
        impact: usernameChanged
          ? "登录名改了，这个账号所有设备下线，要用新登录名重新登录。"
          : "已登录的设备不下线。",
        check: "批准时登录名或邮箱已被占用、账号已被别人改过，会被拒绝。",
      },
      run: async (reason) => {
        const def = findHighOp("a1_account_update_profile")!;
        const outcome = await propose(toast, {
          action: `编辑账号 · ${operatorDisplayName(op)}`,
          obj: String(op.id),
          before: changed.map(([label, before]) => `${label}：${before || "未设置"}`).join("；"),
          after: changed.map(([label, , after]) => `${label}：${after || "未设置"}`).join("；"),
          type: "acct",
          amplifies: false,
          gate: { roles: [] },
          gateLabel: def.gateLabel,
          reason,
          sourceDomain: "A1",
          command: def.buildCommand({
            accountId: op.id,
            username: form.username,
            displayName: form.displayName,
            email: form.email,
            avatarAssetId: form.avatarAssetId,
            avatarGender: form.avatarGender,
            expectedVersion: op.version,
          }),
          target: def.buildTarget({ accountId: op.id }),
        });
        if (outcome === "proposed") { setEditAccountTarget(null); setRecoveredForm(null); }
        return outcome === "proposed";
      },
    });
  };

  const disableAcct = (op: A1Operator) => {
    if (protectsEffectiveSuperFloor(op)) {
      toast("不能执行：有效的超级管理员会少于 2 人");
      return;
    }
    const displayName = operatorDisplayName(op);
    const countsAsEffective = op.role === "super" && op.status === "enabled" && op.tfa;
    // 决定表「A1-自停」：允许停用自己，确认框必须写明后果。
    const isSelf = currentAdminId !== null && operatorAccountId(op.id) === currentAdminId;
    openOperation({ kind: "disable", account: op }, { briefKind: "security",
      action: `禁用账号 · ${displayName}`,
      title: isSelf ? "停用你自己的账号" : "停用账号",
      detail: isSelf ? "停用后只能请别的超级管理员重新启用；你发起的待审批单先到「操作记录与审批」处理。" : "它发起的待审批单到「操作记录与审批」处理。",
      amplifies: false,
      effect: approvalTag("批准前账号照常可以登录。"),
      confirmTone: "danger",
      confirmLabel: "提交审批",
      facts: (
        <Facts>
          <Fact k="账号" tone={isSelf ? "danger" : undefined}><AdminIdentityInline identity={operatorIdentity(op)} fallback={operatorDisplayLabel(op)} />{isSelf ? "（你自己）" : ""}</Fact>
          <Fact k="角色">{roleName(roles, op.role)}，停用后保留</Fact>
          <Fact k="状态"><Change from="已启用" to="已停用" /></Fact>
          <Fact k="在线设备">{op.sessions} 台，批准后全部下线</Fact>
          {countsAsEffective && <Fact k="有效的超级管理员"><Change from={`${effectiveSupers} 人`} to={`${effectiveSupers - 1} 人`} /></Fact>}
          {approverFacts(A_APPROVAL_PERMISSION_NAMES.platform_a1_account_disable)}
        </Facts>
      ),
      statedBrief: {
        impact: isSelf ? "这是你自己的账号，你会被登出、不能再登录。你发起的待审批单不会自动撤回；有主管资格时要先交接负责的组。"
          : "停用后不能再登录。它发起的待审批单不会自动撤回；有主管资格时要先交接负责的组。",
        check: "批准时账号已被别人改过、有效的超级管理员会少于 2 人，或客服还没交接，会被拒绝。",
      },
    run: async (reason) => {
      const def = findHighOp("a1_account_status_update")!;
      await propose(toast, {
        action: `禁用账号 · ${displayName}`,
        obj: String(op.id),
        before: "启用",
        after: "已停用",
        type: "acct",
        amplifies: false,
        gate: { roles: [] },
        gateLabel: def.gateLabel,
        reason,
        sourceDomain: "A1",
        command: def.buildCommand({ accountId: op.id, status: "disabled", expectedVersion: op.version }),
        target: def.buildTarget({ accountId: op.id }),
      });
    },
    });
  };

  const enableAccountBlockReason = (op: A1Operator) => {
    if (governanceFrozen && (op.role !== "super" || !op.tfa)) return "恢复期间只能启用已绑定两步验证的超级管理员";
    return null;
  };

  const enableAcct = (op: A1Operator) => {
    const blocked = enableAccountBlockReason(op);
    if (blocked) { toast(blocked); return; }
    openOperation({ kind: "enable", account: op }, { briefKind: "security",
    action: `启用账号 · ${operatorDisplayName(op)}`,
    title: "启用账号",
    detail: "",
    amplifies: false,
    effect: approvalTag("批准前账号仍是停用的。"),
    confirmLabel: "提交审批",
    facts: (
      <Facts>
        <Fact k="账号"><AdminIdentityInline identity={operatorIdentity(op)} fallback={operatorDisplayLabel(op)} /></Fact>
        <Fact k="状态"><Change from="已停用" to="已启用" /></Fact>
        <Fact k="角色">{roleName(roles, op.role)}，不变</Fact>
        <Fact k="两步验证">{op.tfa ? "已绑定，不变" : "未绑定，登录时先绑定"}</Fact>
        {approverFacts(A_APPROVAL_PERMISSION_NAMES.platform_a1_account_disable)}
      </Facts>
    ),
    statedBrief: {
      impact: "可以重新登录，角色和两步验证保持原样；之前撤掉的客服资格不会自动恢复。",
      check: "批准时账号已被别人改过会被拒绝；恢复期只能启用已绑定两步验证的超级管理员。",
    },
    run: async (reason) => {
      const def = findHighOp("a1_account_status_update")!;
      await propose(toast, {
        action: `启用账号 · ${operatorDisplayName(op)}`,
        obj: String(op.id),
        before: "已停用",
        after: "启用",
        type: "acct",
        amplifies: false,
        gate: { roles: [] },
        gateLabel: def.gateLabel,
        reason,
        sourceDomain: "A1",
        command: def.buildCommand({ accountId: op.id, status: "enabled", expectedVersion: op.version }),
        target: def.buildTarget({ accountId: op.id }),
      });
    },
    });
  };

  const kickAllSessions = (op: A1Operator) => {
    const displayName = operatorDisplayName(op);
    const blocked = forceLogoutBlockReason(op);
    if (blocked) {
      toast(`${displayName}: ${blocked}`);
      return;
    }
    openOperation({ kind: "logout", account: op }, { briefKind: "security",
      action: `强制登出 · ${displayName}`,
      title: "撤销全部登录",
      detail: "只有超级管理员能提交；不能撤销自己的登录。",
      amplifies: false,
      effect: approvalTag("批准前设备仍在线。"),
      confirmLabel: "提交审批",
      facts: (
        <Facts>
          <Fact k="账号"><AdminIdentityInline identity={operatorIdentity(op)} fallback={operatorDisplayLabel(op)} /></Fact>
          <Fact k="在线设备">现在 {op.sessions} 台，批准时在线的全部下线</Fact>
          <Fact k="密码和两步验证">不变，可以马上重新登录</Fact>
          {approverFacts()}
        </Facts>
      ),
      statedBrief: {
        impact: "要让对方登录不了，用「停用账号」。",
        check: "对方是超级管理员、是批准人自己，或账号已被别人改过时，批准会被拒绝。",
      },
      run: async (reason) => {
        const def = findHighOp("a1_account_force_logout")!;
        await propose(toast, {
          action: `强制登出 · ${displayName}`,
          obj: String(op.id),
          before: `${op.sessions} 台在线`,
          after: "全部下线",
          type: "acct",
          amplifies: false,
          gate: { roles: [] },
          gateLabel: def.gateLabel,
          reason,
          sourceDomain: "A1",
          command: def.buildCommand({ accountId: op.id, expectedVersion: op.version }),
          target: def.buildTarget({ accountId: op.id }),
        });
      },
    });
  };

  const adjustBaseline = (baseline: SecurityBaselineRow) => {
    if (baseline.sourceKey === "session") {
      const idlePolicy = parsedSessionBaseline.idleDisabled ? "无操作自动登出已关闭"
        : parsedSessionBaseline.idleMinutes ? `${parsedSessionBaseline.idleMinutes} 分钟无操作自动登出` : "无操作登出时间未获取到";
      const absolutePolicy = parsedSessionBaseline.unlimited ? "无固定登录上限"
        : parsedSessionBaseline.absoluteHours ? `最长保持登录 ${parsedSessionBaseline.absoluteHours} 小时` : "最长登录时间未获取到";
      toast(`登录时长由系统固定，不能修改：${idlePolicy}，${absolutePolicy}`);
      return;
    }
    if (baseline.locked) {
      toast("这项设置由系统固定，不能修改");
      return;
    }
    if (baseline.current == null) {
      toast("没有获取到当前值，请刷新后重试");
      return;
    }
    const curN = Number(baseline.current);
    const siblingNumber = (key: string) => {
      const current = baselineCurrent(key);
      if (current == null) return null;
      const value = Number(current);
      return Number.isFinite(value) ? value : null;
    };
    if (!Number.isFinite(curN)) {
      toast("没有获取到当前值，请刷新后重试");
      return;
    }
    openActionConfirm({ briefKind: "config",
      action: `调整 · ${baseline.name}`,
      detail: `可填 ${baseline.min}–${baseline.max} ${baseline.unit ?? ""}。`,
      amplifies: false,
      edit: { kind: "number", current: `${curN} ${baseline.unit}`, unit: baseline.unit },
      run: (reason, value) => {
        const n = Number((value ?? "").replace(/[^\d.]/g, "").trim());
        if (!Number.isFinite(n) || n < baseline.min! || n > baseline.max!) {
          toast(`${baseline.name}需在 ${baseline.min}–${baseline.max} ${baseline.unit} 之间`);
          return;
        }
        let backendKey: "session" | "lock";
        let backendValue: string;
        if (baseline.key === "lock_short_cnt" || baseline.key === "lock_short_min") {
          const count = baseline.key === "lock_short_cnt" ? n : siblingNumber("lock_short_cnt");
          const minutes = baseline.key === "lock_short_min" ? n : siblingNumber("lock_short_min");
          if (count == null || minutes == null) {
            toast("当前锁定设置不完整，请刷新后重试");
            return;
          }
          backendKey = "lock";
          backendValue = `${count} 次 / ${minutes}min`;
        } else {
          toast("这项设置暂不支持修改");
          return;
        }
        const def = findHighOp("a1_security_baseline_update")!;
        void propose(toast, {
          action: `调整 · ${baseline.name}`,
          obj: backendKey,
          before: baselineDisplay(baseline),
          after: `${n} ${baseline.unit ?? ""}`.trim(),
          type: "param",
          amplifies: false,
          gate: { roles: [] },
          gateLabel: def.gateLabel,
          reason,
          sourceDomain: "A1",
          command: def.buildCommand({
            baselineKey: backendKey,
            value: backendValue,
            expectedValue: registeredBaseline(backendKey)?.value ?? "",
          }),
          target: def.buildTarget({ baselineKey: backendKey }),
        });
      },
    });
  };

  const createFacts = (form: A1CreateAccountInput, includeAvatar = form.role === "support") => (
    <Facts>
      <Fact k="显示名">{form.displayName}</Fact>
      {aliasSupported && <Fact k="花名">{form.alias?.trim() || "—"}</Fact>}
      <Fact k="登录名"><span data-mono>{form.username}</span></Fact>
      <Fact k="工作邮箱">{form.email || "未填写"}</Fact>
      <Fact k="角色">{roleName(roles, form.role)} · {permSummary(form.role ? permissionDiffReady ? codesOf(form.role) : null : [])}</Fact>
      {includeAvatar && <Fact k="头像">{form.useDefaultAvatar ? "随机默认头像" : form.avatarAssetId ? "已上传的新头像" : "暂不设置"}</Fact>}
    </Facts>
  );

  const createAccount = (form: A1CreateAccountInput) => {
    const formAlias = aliasSupported ? form.alias?.trim() : undefined;
    if (governanceFrozen) {
      const definition = findHighOp("a1_account_create")!;
      openOperation({ kind: "create", form, approval: true }, { briefKind: "security",
        action: `提交新建账号审批 · ${form.displayName}`,
        title: "提交新建超级管理员审批",
        detail: "",
        amplifies: false,
        effect: approvalTag("批准前账号不会建好。"),
        confirmLabel: "提交审批",
        facts: <>{createFacts(form, true)}<Facts>{approverFacts(...(form.useDefaultAvatar || form.avatarAssetId ? [A_APPROVAL_PERMISSION_NAMES.platform_a1_write] : []))}</Facts></>,
        statedBrief: {
          impact: "本页拿不到临时密码，批准后到账号列表点「重置密码」，把临时密码交给本人。",
          check: "批准时登录名或邮箱已被占用会被拒绝；恢复期只能新建超级管理员。",
        },
        run: async (reason) => {
          await propose(toast, {
            action: definition.action, obj: form.username, before: "账号尚未创建",
            after: `${form.displayName} · ${roleName(roles, form.role)}`, type: definition.type,
            amplifies: false, gate: { roles: [] }, gateLabel: definition.gateLabel,
            reason, sourceDomain: "A1",
            command: definition.buildCommand({ ...form, alias: formAlias }), target: definition.buildTarget({ ...form }),
          });
          setCreateAliasTaken(false);
          setNaOpen(false);
          setRecoveredForm(null);
        },
      });
      return;
    }
    openOperation({ kind: "create", form, approval: false }, { briefKind: "security",
      action: `新建运营账号 · ${form.displayName}`,
      title: "新建运营账号",
      detail: form.role === "support" ? "专属客服只服务本人绑定的客户，主管资格要另外授予。" : "",
      amplifies: false,
      effect: directTag(),
      confirmLabel: "确认创建账号",
      facts: createFacts(form),
      statedBrief: {
        impact: form.role === "support"
          ? "建好启用的账号，显示一次 20 位临时密码；首次登录先绑定两步验证再改密码。客服账号自动有专属客服资格（未分组）。"
          : "建好启用的账号，显示一次 20 位临时密码；首次登录先绑定两步验证再改密码。",
        check: "登录名或邮箱已被占用、角色不可用时会提示失败；按原操作重试不会建第二个账号。",
      },
      run: async (reason) => {
        const result = await submitRequest({ kind: "create", input: {
          username: form.username, displayName: form.displayName, ...(formAlias && { alias: formAlias }),
          email: form.email, avatarAssetId: form.avatarAssetId,
          avatarGender: form.avatarGender, useDefaultAvatar: form.useDefaultAvatar, role: form.role,
        }, reason, operator });
        setCreateAliasTaken(false);
        setNaOpen(false);
        setRecoveredForm(null);
        const createdName = formAlias ? `${form.displayName} · ${formAlias}` : form.displayName;
        toast(`${createdName} 已创建，首次登录需绑定两步验证并修改密码`);
        if (result.kind === "create" && form.useDefaultAvatar && !result.account.avatarAssetId) toast("账号已创建，但默认头像暂缺，请在账号资料里上传头像。不要重复创建账号。");
        return true;
      },
    });
  };

  const submitPermissionRegistration = (originalDraft?: typeof permissionDraft) => {
    const draft = originalDraft ?? permissionDraft;
    if (governanceFrozen || !canRegisterPermission || !draft.code.trim() || !draft.name.trim() || !draft.path.trim()) return;
    openOperation({ kind: "permission", draft }, { briefKind: "config",
      action: `登记动作权限 · ${draft.code.trim()}`,
      title: "登记新权限",
      detail: "",
      amplifies: draft.amplifies,
      coverageLead: "这项权限标记为「会让平台多付钱」",
      coverageCheck: "登记本身不付款、不检查覆盖率；勾了这项，按「高危」类型登记。",
      effect: <>{directTag()}<StatusTag tone="neutral">不改任何人的权限</StatusTag></>,
      confirmLabel: "确认登记",
      facts: (
        <Facts>
          <Fact k="权限编码"><span data-mono>{draft.code.trim()}</span></Fact>
          <Fact k="权限名称">{draft.name.trim()}</Fact>
          <Fact k="资源路径"><span data-mono>{draft.path.trim()}</span></Fact>
          <Fact k="权限类型">{draft.amplifies ? "高危" : draft.type === "READ" ? "查询" : "修改"}</Fact>
        </Facts>
      ),
      statedBrief: {
        impact: "写进权限清单，不分给任何角色；要用这项权限，到「角色管理」分配给角色。",
        check: "权限编码格式不对、资源路径不对或这个编码已登记过时，会提示失败。",
      },
      reasonMin: 8,
      reasonMax: 200,
      run: async (reason) => {
        await submitRequest({ kind: "permission", input: {
          permissionCode: draft.code.trim(), permissionName: draft.name.trim(), resourcePath: draft.path.trim(),
          permType: draft.amplifies ? "HIGH" : draft.type, amplifies: draft.amplifies, reason, operator,
        } });
        toast(`${draft.code.trim()} 已登记，尚未分给任何角色`);
        setPermissionDraft({ code: "", name: "", path: "", type: "WRITE", amplifies: false });
        return true;
      },
    });
  };

  const revokeOneSession = (target: A1Operator, sessionId: string) => {
    const session = (target.sessionDetails ?? []).find((row) => row.sessionId === sessionId);
    openOperation({ kind: "session", account: target, sessionId }, { briefKind: "security",
      action: `让单台设备下线 · ${operatorDisplayName(target)}`,
      title: "让这台设备下线",
      detail: "",
      amplifies: false,
      effect: directTag(),
      confirmLabel: "确认让这台设备下线",
      facts: (
        <Facts>
          <Fact k="账号"><AdminIdentityInline identity={operatorIdentity(target)} fallback={operatorDisplayLabel(target)} /></Fact>
          <Fact k="设备">{session?.device || "未知设备"}</Fact>
          <Fact k="IP"><span data-mono>{session?.ipAddress || "读不到"}</span></Fact>
          <Fact k="最近活动">{minuteText(session?.lastSeenAt)}</Fact>
        </Facts>
      ),
      statedBrief: {
        impact: "只让这台设备马上下线，这个账号的其他设备不受影响；对方可以重新登录。",
        check: "这台设备已经下线，或账号刚被别人改过时，会提示失败。",
      },
      run: async (reason) => {
        await submitRequest({ kind: "session", accountId: target.id, sessionId, expectedVersion: target.version, reason, operator });
        setDetailAccount(null);
        toast("该设备已下线");
        return true;
      },
    });
  };

  const changeAliasBlockReason = (op: A1Operator) => {
    if (mutatingAction) return "正在提交，请稍候";
    if (!overviewReady) return errorMessage(new Error("A1_FRESH_OVERVIEW_REQUIRED"));
    return accountLockReason(op, true);
  };

  /**
   * 改花名／设置花名确认框（EX-21、OP-12、OP-18、OP-19、OP-64、OP-93、OP-97）：
   * 直接在确认框里填，不放理由框、不走审批；当前花名（没有写「—」）和新花名并排，新值留空。
   */
  const openRenameAlias = (op: A1Operator) => {
    const buildAliasConfirmReq = (
      latestOp: A1Operator,
      overrides?: Partial<A4ActionConfirmReq>,
    ): A4ActionConfirmReq => {
      const currentAlias = latestOp.alias?.trim() || null;
      const hasAlias = Boolean(currentAlias);
      const req: A4ActionConfirmReq = {
        briefKind: "security",
        action: "修改账号花名",
        title: hasAlias ? "改花名" : "设置花名",
        detail: "",
        icon: "sliders",
        requireReason: false,
        amplifies: false,
        effect: directTag(),
        confirmLabel: hasAlias ? "确认改花名" : "确认设置花名",
        facts: (
          <Facts>
            <Fact k="账号">
              <AdminIdentityInline identity={operatorIdentity(latestOp)} fallback={operatorDisplayLabel(latestOp)} />
            </Fact>
          </Facts>
        ),
        statedBrief: {
          impact: "确认后立即生效，不影响登录。",
          check: "花名只在后台显示，不能与其他账号重名；设过以后只能改，不能清空。",
        },
        edit: {
          kind: "text",
          currentLabel: "当前花名",
          current: currentAlias ?? "",
          displayCurrent: currentAlias ?? "—",
          initialValue: "",
          label: "新花名",
          placeholder: "输入新花名",
          hint: "1–8 个字，只能用中文、英文字母和数字",
          disallowCurrent: hasAlias,
          liveValidate: true,
          emptyMessage: "请填写花名",
          sameMessage: "新花名和当前花名相同，没有改动",
          validate: (value) => aliasFormatError(value, true),
          submitEditValue: true,
        },
        run: async (_reason, newValue) => {
          const nextAlias = (newValue ?? "").trim();
          const formatErr = aliasFormatError(nextAlias, true);
          if (formatErr) throw new Error(formatErr);
          const showStaleConflict = () => {
            openActionConfirm(buildAliasConfirmReq(latestOp, {
              inputsFrozen: true,
              blockedReason: (
                <ConflictBar
                  message="花名已被其他人修改"
                  onRead={async () => {
                    const refreshed = await refreshOverview(true);
                    const updated = refreshed?.operators.find((item) => item.id === latestOp.id);
                    if (!updated || updated.alias === undefined) throw new Error("A1_FRESH_OVERVIEW_REQUIRED");
                    // 不改 formKey：弹窗保持挂载，当前花名与账号事实刷新为最新，保留用户输入的新花名（OP-97）。
                    openActionConfirm(buildAliasConfirmReq(updated));
                  }}
                />
              ),
            }));
          };
          try {
            await submitRequest({ kind: "alias", accountId: latestOp.id, alias: nextAlias, expectedAlias: currentAlias }, {
              intent: { kind: "alias", account: latestOp }, reason: "",
              snapshot: { roles, codes: permissionCodesByRole, permissionReady: permissionDiffReady, effectiveSupers },
            });
          } catch (error) {
            if (isA1OutcomeUncertainError(error)) {
              setDetailAccount(null);
              return true;
            }
            const code = (error as { backendMessage?: string } | null)?.backendMessage;
            if (code === "ADMIN_ALIAS_STALE") {
              showStaleConflict();
              return false;
            }
            if (code === "OBJECT_LOCKED_BY_A2") throw new Error(ALIAS_APPROVAL_LOCK);
            throw error;
          }
        },
        ...overrides,
      };
      return req;
    };
    openActionConfirm(buildAliasConfirmReq(op));
  };

  // 每个账号能做的事：行尾菜单和详情抽屉用同一份（改花名只放在详情里，不放进行菜单和编辑资料），按钮上写明为什么不能做。
  const busyReason = mutatingAction ? "正在提交，请稍候" : !overviewReady ? errorMessage(new Error("A1_FRESH_OVERVIEW_REQUIRED")) : null;
  const accountActions = (op: A1Operator): A1AccountAction[] => {
    const enabled = op.status === "enabled";
    const allowed: Record<string, boolean> = {
      edit: canEditAccount, role: canChangeRole, password: canResetPassword, "2fa": canReset2fa,
      logout: canRevokeSession && canPropose, status: canChangeStatus,
      service: canManageQualifications, supervisor: canManageQualifications,
    };
    const qualificationBlock = busyReason ?? (governanceFrozen ? "有效的超级管理员不足 2 人，暂时不能改资格" : null);
    const list: A1AccountAction[] = [
      { key: "edit", label: "编辑资料", verb: "编辑", icon: PencilLine, mode: "approval", impact: "改登录名会让全部设备下线", disabledReason: profileEditBlockReason, onSelect: () => { setDetailAccount(null); setEditAccountTarget(op); } },
      { key: "role", label: "改角色", verb: "改角色", icon: UserCog, mode: "approval", impact: "权限随新角色变，已登录的不下线", disabledReason: busyReason ?? (!roles.length ? "角色目录没有读到" : changeRoleBlockReason(op)), onSelect: () => changeRole(op) },
      { key: "password", label: "重置密码", verb: "重置", icon: KeyRound, mode: "direct", impact: "全部设备马上下线，下次先改密码", disabledReason: busyReason ?? (governanceFrozen ? "有效的超级管理员不足 2 人，暂时不能重置密码" : null), onSelect: () => resetPassword(op) },
      { key: "2fa", label: "重置两步验证", verb: "重置", icon: ShieldUser, mode: "approval", impact: "全部设备下线，下次登录重新绑定", disabledReason: busyReason ?? reset2faBlockReason(op), onSelect: () => reset2fa(op) },
      { key: "logout", label: "撤销全部登录", verb: "撤销", icon: LogOut, mode: "approval", impact: "全部设备下线，可以马上重新登录", disabledReason: busyReason ?? forceLogoutBlockReason(op), onSelect: () => kickAllSessions(op) },
      enabled
        ? { key: "status", label: "停用账号", verb: "停用", icon: UserMinus, mode: "approval", impact: "全部设备下线，之后不能再登录", danger: true, disabledReason: busyReason ?? disableAccountBlockReason(op), onSelect: () => disableAcct(op) }
        : { key: "status", label: "启用账号", verb: "启用", icon: UserPlus, mode: "approval", impact: "可以重新登录，角色不变", disabledReason: busyReason ?? enableAccountBlockReason(op), onSelect: () => enableAcct(op) },
      { key: "service", label: "专属客服资格", verb: "管理", icon: Headset, mode: "direct", impact: "不改角色，管能否接待本人客户", explain: "资格不是角色，单独管理；首次启用会把账号放进未分组成员，不会自动绑定或改派客户。停用、移除前要先交接本人客户并退出组。", disabledReason: qualificationBlock, onSelect: () => setQualificationTarget({ id: op.id, kind: "SERVICE" }) },
      { key: "supervisor", label: "主管资格", verb: "管理", icon: UsersRound, mode: "direct", impact: "不改角色，管客服组", explain: "和专属客服资格互相独立，可以兼任；主管资格不带账号管理权限。停用、移除前要把负责的组（含已归档的）交接给别的主管。", disabledReason: qualificationBlock, onSelect: () => setQualificationTarget({ id: op.id, kind: "SUPERVISOR" }) },
    ];
    const lockReason = accountLockReason(op);
    return list.filter(action => allowed[action.key])
      .map(action => ({ ...action, disabledReason: action.disabledReason ?? lockReason }));
  };
  /** 详情抽屉的账号操作：支持花名时在「编辑资料」后放单独的「改花名／设置花名」入口（PRD 3.2）。 */
  const detailActions = (op: A1Operator): A1AccountAction[] => {
    const base = accountActions(op);
    if (!aliasSupported || !canChangeAlias) return base;
    const hasAlias = Boolean(op.alias?.trim());
    const aliasEntry: A1AccountAction = {
      key: "alias",
      label: hasAlias ? "改花名" : "设置花名",
      verb: hasAlias ? "改花名" : "设置花名",
      icon: Tag,
      mode: "direct",
      impact: "只在后台显示，确认后立即生效，不影响登录",
      disabledReason: changeAliasBlockReason(op),
      onSelect: () => openRenameAlias(op),
    };
    base.splice(base[0]?.key === "edit" ? 1 : 0, 0, aliasEntry);
    return base;
  };
  /** 账号行上的「等批准」标记：和操作菜单的「已提交，等待审批后执行」用同一个判断。 */
  const PENDING_KIND: Partial<Record<A1Intent["kind"], string>> = { profile: "资料修改", role: "改角色", "2fa": "重置两步验证", disable: "停用", enable: "启用", logout: "撤销全部登录" };
  const pendingTag = (op: A1Operator) => {
    const pending = pendingFor({ kind: "password", account: op });
    if (!pending?.ticket || pending.ticket.status !== "pending") return null;
    return <StatusTag tone="warn" icon={Clock3} explain={`审批单 ${pending.ticket.id}：等另一位有相应审批权限的超级管理员在「操作记录与审批」批准，你自己不能批。批准前这个账号什么都不变，其他操作也先不能提交；批准后按这次申请执行。`}>{PENDING_KIND[pending.intent.kind] ?? "申请"}待审批</StatusTag>;
  };
  const menuItems = (op: A1Operator): MoreMenuItem[] => accountActions(op).map((action) => ({ key: action.key, label: action.label, danger: action.danger, disabledReason: action.disabledReason ?? undefined, onSelect: action.onSelect }));

  const canWriteSomething = canOpenCreate || canEditAccount || canChangeRole || canReset2fa || canResetPassword || canChangeStatus || canRevokeSession || canRegisterPermission || canManageQualifications;
  const header = (
    <PageHeader pageId="A1" guideId={canWriteSomething ? "A1" : "A1-read"} align="summary" title="运营账号与权限" summary="管谁能登录后台、是什么角色、能做什么。"
      readOnly={!canWriteSomething ? `你只能查看；修改需要「${permName("platform_a1_write")}」等权限` : undefined}
      meta={<span className="rd-toolbar">
        {overviewAt !== null && <span>{`${businessClock(overviewAt)} 加载（${businessZone().label}）`}<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span>}
        <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={loading && Boolean(overview)} disabledReason={mutatingAction ? "正在提交，请稍候" : undefined} onClick={() => void refreshOverview(true)}>刷新</Button>
      </span>}
      actions={canOpenCreate && (
        <Button variant="primary" icon={<UserPlus size={14} />} disabledReason={!overviewReady ? errorMessage(new Error("A1_FRESH_OVERVIEW_REQUIRED")) : !roles.length ? "角色目录没有读到" : mutatingAction ? "正在提交，请稍候" : undefined} onClick={() => setNaOpen(true)}>{governanceFrozen && overview ? "新建超级管理员" : "新建账号"}</Button>
      )} />
  );

  const showIntent = (intent: A1Intent) => {
      switch (intent.kind) {
        case "create": createAccount(intent.form); break;
        case "profile": editAccount(intent.account, intent.form); break;
        case "role": confirmRoleChange(intent.account, intent.picked); break;
        case "2fa": reset2fa(intent.account); break;
        case "password": resetPassword(intent.account); break;
        case "disable": disableAcct(intent.account); break;
        case "enable": enableAcct(intent.account); break;
        case "logout": kickAllSessions(intent.account); break;
        case "session": revokeOneSession(intent.account, intent.sessionId); break;
        case "permission": submitPermissionRegistration(intent.draft); break;
      }
  };
  const retryOriginal = (record: A1Pending) => {
    void executeOriginal(record, true).catch(error => toast(errorMessage(error)));
  };
  const recoveredDraftBlock = (record: A1Pending) => {
    if (!overviewReady || !freshOverview.current) return errorMessage(new Error("A1_FRESH_OVERVIEW_REQUIRED"));
    if (pendingFor(record.intent)) return errorMessage(new Error("A1_ORIGINAL_OPERATION_PENDING"));
    if ("account" in record.intent && otherAccountPending(record.intent.account.id)) return ACCOUNT_OUTCOME_UNKNOWN;
    if (naOpen || editAccountTarget || detailAccount || mutatingAction
      || record.intent.kind === "permission" && permissionDraft.code && a1IntentSlot(record.intent) !== a1IntentSlot({ kind: "permission", draft: permissionDraft })) {
      return "请先结束当前编辑。";
    }
    try {
      requireActor(record.intent, true, record.intent.kind === "create" ? governanceFrozen : record.request.kind === "proposal");
    } catch (error) { return errorMessage(error); }
  };
  const openRecoveredDraft = (record: A1Pending) => {
    if (recoveredDraftBlock(record)) return;
    const intent = record.intent, commandKey = record.commandKey;
    if (intent.kind === "create") {
      linkNewAccountAvatar(record.actorId, commandKey, intent.form.avatarAssetId);
      setRecoveredForm({ ...intent, commandKey });
      setNaOpen(true);
    } else if (intent.kind === "permission") {
      setPermissionDraft(intent.draft);
    } else {
      const account = freshOverview.current?.operators.find(op => op.id === intent.account.id);
      if (!account) { toast(errorMessage(new Error("ACCOUNT_VERSION_STALE"))); return; }
      if (intent.kind === "profile") {
        setRecoveredForm({ ...intent, account, commandKey });
        setEditAccountTarget(account);
      } else {
        showIntent({ ...intent, account });
      }
    }
    a1PendingCommands.forget(record.fingerprint, commandKey);
    reloadPending();
  };
  useEffect(() => {
    if (!recheckIntent || !overviewReady || mutatingAction || recheckIntent.kind === "role" && !permissionDiffReady) return;
    setRecheckIntent(null);
    needsRecheck.current = false;
    if ("account" in recheckIntent) {
      const account = freshOverview.current?.operators.find(op => op.id === recheckIntent.account.id);
      if (!account) {
        ctx.closeActionConfirm?.();
        return;
      }
      showIntent({ ...recheckIntent, account });
    } else showIntent(recheckIntent);
    // Replace the confirmation's baseline after a refusal; the mounted modal retains input and reason.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recheckIntent, overviewReady, mutatingAction, permissionDiffReady]);
  useEffect(() => {
    for (const record of a1PendingCommands.list()) {
      if (record.actorId !== currentAdminId || record.verifiedNotExecuted || record.ticket?.status !== "pending") continue;
      const { conclusion, busy } = a1Recovery.state(record);
      if (conclusion === "unknown" && !busy) void queryOriginal(record, false).catch(error => toast(errorMessage(error)));
    }
    // Reconcile saved observations on entry and after each successful overview read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentAdminId, overview]);
  const confirmLocalRelease = (record: { createdAt: number }, name: React.ReactNode, release: () => boolean) => ctx.openConfirm({
    briefKind: "security", action: "解除原操作记录", title: "解除原操作记录", reason: false,
    requireReleaseCheck: true,
    detail: "请先核实原操作的实际结果。",
    statedBrief: {
      impact: "确认后解除这个浏览器标签页里的原操作记录。",
      check: "只解除本地记录，不发请求，不进操作记录。",
    },
    content: <Facts>
      <Fact k="原操作">{name}</Fact>
      <Fact k="提交时间">{`${businessStamp(record.createdAt)}（${businessZone().label}）`}</Fact>
    </Facts>,
    run: () => {
      requireActor(null, false);
      if (!release()) throw new Error("A1_ORIGINAL_OPERATION_PENDING");
      reloadPending();
    },
  });
  // 资格和头像使用各自的原操作记录；在卡片直接重发时也和账号写入共用提交锁。
  const retryRelated = async (name: string, replay: () => Promise<void>) => {
    if (accountWriteInFlight.current) return;
    accountWriteInFlight.current = true;
    setMutatingAction(name);
    try {
      requireActor(null, false);
      await replay();
    } catch (error) {
      toast(errorMessage(error));
    } finally {
      accountWriteInFlight.current = false;
      setMutatingAction(null);
    }
  };
  const retryQualification = async (record: QualificationPending) => {
    if (!freshOverview.current || needsRecheck.current) throw new Error("A1_FRESH_OVERVIEW_REQUIRED");
    if (freshOverview.current.stats.effectiveSupers < 2) throw new Error("ADMIN_GOVERNANCE_FROZEN");
    await qualificationRecovery.replay(record, original =>
      supportGroupClient.setSupportQualification(original.intent.targetId, original.intent.payload, original.commandKey));
    requireActor(null, false);
    await supportGroupClient.qualifications(record.intent.targetId);
    requireActor(null, false);
    qualificationRecovery.settleAcknowledged(record);
    void refreshOverview(true);
    toast("资格已更新，已重新加载账号资格。");
  };
  // 只剩查看权时不能打开带提交按钮的资格编辑器，仍可按原号查回执并核对资格版本。
  const queryReadOnlyQualification = async (record: QualificationPending) => {
    requireActor(null, false);
    const result = await qualificationRecovery.query(record, async (original): Promise<{ conclusion: PendingRecoveryConclusion }> => {
      const receipt = await supportGroupClient.command(original.commandKey).catch(error => {
        if (error instanceof SupportClientError && (error.status === 404 || error.apiCode === 404)
          && error.backendMessage === "SUPPORT_COMMAND_NOT_FOUND") return null;
        throw error;
      });
      requireActor(null, false);
      if (!receipt) return { conclusion: "not-found" };
      const succeeded = receipt.status === "SUCCEEDED";
      if (!succeeded && !["CONFIRMED_REJECTED", "CONFIRMED_NOT_EXECUTED"].includes(receipt.status)) return { conclusion: "unknown" };
      const { targetId, payload } = original.intent;
      const current = await supportGroupClient.qualifications(targetId);
      requireActor(null, false);
      const fact = current.qualifications.find(row => row.kind === payload.qualificationKind);
      if (succeeded && (fact?.observationState !== "AVAILABLE" || fact.version === null || fact.version <= payload.expectedQualificationVersion)) return { conclusion: "unknown" };
      return { conclusion: succeeded ? "succeeded" : "not-executed" };
    });
    if (!result) return;
    if (!qualificationRecovery.settleFromQuery(record, result.conclusion)) {
      toast(result.conclusion === "not-found" ? "没查到原操作，原记录继续保留。" : "原操作结果未知，请稍后再查询原操作。");
      return;
    }
    void refreshOverview(true);
    toast(result.conclusion === "succeeded" ? "原操作已成功，已读取当前账号资格。" : "查到原结果：没有执行，记录已解除。");
  };
  // The durable record still backs the write lock while its first request is pending.
  const recoveryOperations = pendingOperations.filter(record => record.commandKey !== firstSendKey && record.request.kind !== "alias");
  const recoveryRows: A1RecoveryRow[] = recoveryOperations.map(record => {
    const intent = record.intent, request = record.request;
    const recoveryState = a1Recovery.state(record);
    const { expired, capability, busy } = recoveryState;
    const replayRejection = record.ticket?.status !== "pending" && recoveryState.replayRejection;
    const canRetry = canWriteOriginal(record) && !record.ticket && !record.received && !expired && !replayRejection && capability !== "readback";
    const retryBlock = canRetry ? retryReason(record, recoveryState) : undefined;
    const name = request.kind === "proposal" ? PROPOSAL_NAME[intent.kind] ?? request.input.action.replace(/ \(A1\)$/, "")
      : intent.kind === "create" ? "新建账号" : intent.kind === "password" ? "重置密码" : intent.kind === "session" ? "让这台设备下线" : "登记新权限";
    return {
      key: record.commandKey,
      name,
      changeIdentity: "account" in intent ? intent.account.nameIdentity : undefined,
      change: request.kind === "proposal"
        ? intent.kind === "logout" ? <><AdminIdentityInline identity={operatorIdentity(intent.account)} fallback={operatorDisplayLabel(intent.account)} /> · <Change from={`${intent.account.sessions} 台在线`} to="全部下线" /></>
          : intent.kind === "disable" ? <><AdminIdentityInline identity={operatorIdentity(intent.account)} fallback={operatorDisplayLabel(intent.account)} /> · <Change from="已启用" to="已停用" /></>
          : intent.kind === "enable" ? <><AdminIdentityInline identity={operatorIdentity(intent.account)} fallback={operatorDisplayLabel(intent.account)} /> · <Change from="已停用" to="已启用" /></>
          : intent.kind === "create" ? <><span data-mono>{intent.form.username}</span> · <Change from={request.input.beforeValue} to={request.input.afterValue} /></>
          : <>{"account" in intent ? <><AdminIdentityInline identity={operatorIdentity(intent.account)} fallback={operatorDisplayLabel(intent.account)} /> · </> : ""}<Change from={request.input.beforeValue} to={request.input.afterValue} /></>
        : intent.kind === "create" ? <>{intent.form.displayName} · <span data-mono>{intent.form.username}</span> · {roleName(record.snapshot.roles, intent.form.role)} · {intent.form.email || "未填邮箱"}</>
        : intent.kind === "permission" ? `${intent.draft.code} · ${intent.draft.name}` : <AdminIdentityInline identity={operatorIdentity(intent.account)} fallback={operatorDisplayLabel(intent.account)} />,
      submittedAt: record.createdAt,
      note: replayRejection ? replayRejectedText(replayRejection, expired) : expired ? RETRY_EXPIRED_TEXT
        : record.ticket?.status === "pending" ? undefined : record.received ? "请查询原操作，核对当前业务记录。"
          : retryBlock ?? (canRetry && capability === "replay" ? "按原操作重试会原样重新发送一次，不会重复执行。" : undefined),
      tag: record.ticket?.status === "pending" ? approvalPendingTag()
        : expired ? expiredTag(RETRY_EXPIRED_TEXT)
        : unknownTag(request.kind === "proposal" ? "approval" : "direct", retryBlock ?? "提交时没收到确定结果，可能已经生效。"),
      actions: <>
        <Button size="sm" disabledReason={mutatingAction || busy ? "正在核对原操作，请稍候。" : undefined} onClick={() => void queryOriginal(record).catch(error => toast(errorMessage(error)))}>查询原操作</Button>
        {canRetry && <Button size="sm" disabledReason={mutatingAction ? "正在提交，请稍候" : retryBlock} onClick={() => retryOriginal(record)}>按原操作重试</Button>}
        {replayRejection && <Button size="sm" disabled={!!busy} onClick={() => confirmLocalRelease(record, name, () => a1Recovery.releaseRejectedReplay(record))}>核实后解除</Button>}
      </>,
    };
  });
  const availableDrafts = accountOperations.filter(record => record.actorId === currentAdminId && record.verifiedNotExecuted);
  for (const record of availableDrafts) {
    const intent = record.intent;
    recoveryRows.push({
      key: record.commandKey, name: PROPOSAL_NAME[intent.kind] ?? (intent.kind === "permission" ? "登记新权限" : intent.kind === "password" ? "重置密码" : intent.kind === "session" ? "让这台设备下线" : "新建账号"),
      change: intent.kind === "create" ? intent.form.username : "account" in intent ? <AdminIdentityInline identity={operatorIdentity(intent.account)} fallback={operatorDisplayLabel(intent.account)} /> : intent.draft.code,
      changeIdentity: "account" in intent ? intent.account.nameIdentity : undefined,
      submittedAt: record.createdAt, tag: <StatusTag tone="neutral">未执行</StatusTag>,
      actions: canWriteOriginal(record, true) && <Button size="sm" disabledReason={recoveredDraftBlock(record)} onClick={() => openRecoveredDraft(record)}>重新确认</Button>,
    });
  }
  const permissionVerifications = accountOperations.filter(record => record.actorId === currentAdminId && record.permissionVerificationPending && record.request.kind === "permission");
  for (const record of permissionVerifications) {
    if (record.request.kind !== "permission") continue;
    const { permissionCode, permissionName } = record.request.input;
    const busy = a1Recovery.state(record).busy;
    recoveryRows.push({
      key: record.commandKey, name: "登记新权限", change: `${permissionCode} · ${permissionName}`, submittedAt: record.createdAt,
      note: authorities.includes("platform_a8_read") ? PERMISSION_VERIFICATION_UNAVAILABLE : undefined,
      tag: <StatusTag tone="ok">已登记</StatusTag>,
      actions: authorities.includes("platform_a8_read") && <Button size="sm" disabledReason={busy ? "正在核对原操作，请稍候。" : undefined}
        onClick={() => void queryOriginal(record).catch(error => toast(errorMessage(error)))}>查询原操作</Button>,
    });
  }
  for (const record of qualificationPending) {
    const intent = record.intent;
    const status = qualificationRecovery.state(record);
    const open = () => canManageQualifications
      ? setQualificationTarget({ id: intent.targetId, kind: intent.payload.qualificationKind })
      : void queryReadOnlyQualification(record).catch(error => toast(errorMessage(error)));
    const retryBlock = !overviewReady ? errorMessage(new Error("A1_FRESH_OVERVIEW_REQUIRED"))
      : governanceFrozen ? "有效的超级管理员不足 2 人，暂时不能改资格"
        : pendingReplayReason(status, errorMessage(new Error("A1_COMMAND_STORAGE_UNAVAILABLE")));
    recoveryRows.push({ key: record.commandKey, name: record.label, nameIdentity: record.labelIdentity, change: ({ ENABLED: "已启用", DISABLED: "已停用", REMOVED: "已移除" } as Record<string, string>)[intent.payload.state] ?? intent.payload.state, submittedAt: record.createdAt,
      note: status.replayRejection ? replayRejectedText(status.replayRejection, status.expired) : status.expired ? RETRY_EXPIRED_TEXT : canManageQualifications ? retryBlock : undefined,
      tag: status.expired ? expiredTag(RETRY_EXPIRED_TEXT) : unknownTag("direct", "提交时没收到确定结果，资格可能已经改了。请查询原操作。"),
      actions: <>
        {canReadQualifications && <Button size="sm" disabled={!!status.busy} onClick={open}>查询原操作</Button>}
        {canManageQualifications && !status.expired && !status.replayRejection && <Button size="sm"
          disabledReason={mutatingAction ? "正在提交，请稍候" : retryBlock}
          onClick={() => void retryRelated(record.label, () => retryQualification(record))}>按原操作重试</Button>}
        {status.replayRejection && <Button size="sm" disabled={!!status.busy}
          onClick={() => confirmLocalRelease(record, record.label, () => qualificationRecovery.releaseRejectedReplay(record))}>核实后解除</Button>}
      </>,
    });
  }
  const readAfterAvatarCancellation = async () => {
    recoveryStarted();
    setAvatarRecovery(null);
    reloadPending();
    if (!await refreshOverview(true)) throw new Error("A1_FRESH_OVERVIEW_REQUIRED");
    requireActor(null, false);
  };
  for (const draft of pendingAvatars) {
    const target = draft.fingerprint.split(":")[2] ?? "new";
    const cancellation = a1AvatarCancellation(draft);
    const replay = cancellation ? a1AvatarCancellationRecovery.state(cancellation) : a1AvatarPreparationRecovery.state(draft);
    const avatarRetryBlock = canWriteAvatar ? pendingReplayReason(replay, errorMessage(new Error("A1_COMMAND_STORAGE_UNAVAILABLE"))) : undefined;
    const disabledReason = mutatingAction ? "正在提交，请稍候" : avatarRetryBlock;
    const name = cancellation ? "取消账号头像" : "准备账号头像";
    recoveryRows.push({ key: cancellation?.commandKey ?? draft.commandKey, name, change: <>{draft.kind === "UPLOAD" ? draft.fileName ?? "上传的图片" : "随机默认头像"} · {target === "new" ? "新建账号" : <>账号编号 <span data-mono>{target}</span></>}</>,
      submittedAt: cancellation?.createdAt ?? draft.createdAt,
      note: replay.replayRejection ? replayRejectedText(replay.replayRejection, replay.expired) : replay.expired ? RETRY_EXPIRED_TEXT : avatarRetryBlock,
      tag: replay.expired ? expiredTag(RETRY_EXPIRED_TEXT)
        : unknownTag("direct", replay.replayRejection ? "后台已拒绝重试，请先核实原操作。" : cancellation
          ? avatarRetryBlock ?? "提交时没收到确定结果，取消可能已经生效。"
          : canWriteAvatar ? draft.kind === "UPLOAD"
            ? "提交时没收到确定结果，头像可能已经准备好。24 小时内可以点「处理原头像」，选同一张图片按原操作重试，不会重复准备。"
            : "提交时没收到确定结果，头像可能已经准备好。24 小时内可以按原操作重试，原样重新发送，不会重复准备。"
          : "提交时没收到确定结果，可能已经生效。"),
      actions: <>
        <Button size="sm" disabled={!!replay.busy} onClick={() => void (async () => {
          requireActor(null, false);
          if (cancellation) {
            const state = await queryAvatarCancellation(cancellation);
            if (state === "SUCCEEDED" || state === "REJECTED" || state === "NOT_EXECUTED") {
              await readAfterAvatarCancellation();
              toast(state === "SUCCEEDED" ? "查到原结果：新头像已取消，记录已解除。" : "查到原结果：取消没有执行，准备好的新头像还在。");
            } else toast("没查到取消的结果，原记录继续保留。");
            return;
          }
          if (!await refreshOverview(true)) throw new Error("A1_FRESH_OVERVIEW_REQUIRED");
          toast(errorMessage(new Error("A1_AVATAR_READBACK_ONLY")));
        })().catch(error => toast(errorMessage(error)))}>查询原操作</Button>
        {canWriteAvatar && !replay.expired && !replay.replayRejection && (cancellation
          ? <Button size="sm" disabledReason={disabledReason} onClick={() => void retryRelated(name, async () => {
            await replayAvatarCancellation(cancellation);
            await readAfterAvatarCancellation();
          })}>按原操作重试</Button>
          : <Button size="sm" disabledReason={disabledReason} onClick={() => {
            if (draft.kind === "UPLOAD") { setAvatarRecovery(target); return; }
            void retryRelated(name, async () => {
              const asset = await a1AvatarPreparationRecovery.replay(draft, original =>
                prepareDefaultAccountAvatar("admin", original.gender!, original.clientUploadId, original.commandKey));
              requireActor(null, false);
              rememberAvatarDraft({ ...draft, asset }, true);
              toast(target === "new" ? "默认头像已准备好，还没用上：在「新建账号」里提交后才生效。" : "默认头像已准备好，还没保存到账号：在这个账号的「编辑资料」里提交后才生效。");
            });
          }}>{draft.kind === "UPLOAD" ? "处理原头像" : "按原操作重试"}</Button>)}
        {replay.replayRejection && <Button size="sm" disabled={!!replay.busy} onClick={() => confirmLocalRelease(cancellation ?? draft, name, () => cancellation
          ? a1AvatarCancellationRecovery.releaseRejectedReplay(cancellation) : a1AvatarPreparationRecovery.releaseRejectedReplay(draft))}>核实后解除</Button>}
      </>,
    });
  }
  const aliasPendingRecords = pendingOperations.flatMap(record => {
    const { intent, request } = record;
    if (intent.kind !== "alias" || request.kind !== "alias" || record.commandKey === firstSendKey || record.received && !loadError) return [];
    return [{ ...record, account: intent.account, expectedAlias: request.expectedAlias, newAlias: request.alias, readbackFailed: record.received }];
  });
  for (const record of aliasPendingRecords) {
    const expired = record.expiresAt <= Date.now();
    const name = record.expectedAlias ? "改花名" : "设置花名";
    const canRetry = canWriteOriginal(record) && !expired && !record.replayRejection && !record.received;
    const retryBlock = !canRetry ? undefined : mutatingAction ? "正在提交，请稍候" : retryReason(record);
    recoveryRows.push({
      key: record.commandKey,
      name,
      change: (
        <>
          <AdminIdentityInline identity={operatorIdentity(record.account)} fallback={operatorDisplayLabel(record.account)} />
          {" · "}
          <Change from={record.expectedAlias ?? "—"} to={record.newAlias} />
        </>
      ),
      submittedAt: record.createdAt,
      note: record.readbackFailed
        ? `原操作已成功：花名已改为 ${record.newAlias}，但最新列表没读到。点「刷新」更新，不要重发。`
        : record.replayRejection
          ? replayRejectedText(record.replayRejection, expired)
          : expired
            ? RETRY_EXPIRED_TEXT
            : canRetry ? retryBlock ?? "按原操作重试会原样重新发送一次，不会重复执行。" : undefined,
      tag: record.readbackFailed
        ? <StatusTag tone="ok">已生效</StatusTag>
        : expired
          ? expiredTag(RETRY_EXPIRED_TEXT)
          : unknownTag("direct", canRetry ? retryBlock : "提交时没收到确定结果，可能已经生效。"),
      actions: record.readbackFailed ? (
        <Button size="sm" onClick={() => void refreshOverview(true)}>刷新</Button>
      ) : (
        <>
          {canRetry && (
            <Button size="sm" disabledReason={retryBlock} onClick={() => retryOriginal(record)}>按原操作重试</Button>
          )}
          {record.replayRejection && (
            <Button
              size="sm"
              onClick={() => confirmLocalRelease(record, name, () => a1Recovery.releaseRejectedReplay(record))}
            >
              核实后解除
            </Button>
          )}
        </>
      ),
    });
  }
  const aliasReadbackCount = aliasPendingRecords.filter((record) => record.readbackFailed).length;
  const pendingCount = recoveryRows.filter(row => recoveryOperations.some(record => record.commandKey === row.key && record.ticket?.status === "pending")).length;
  const unknownCount = recoveryRows.length - pendingCount - availableDrafts.length - permissionVerifications.length - aliasReadbackCount;
  // 原操作未执行（留作草稿）、权限已登记（只差核对能不能看到）、改花名已生效待刷新都已有结论，和其他页的恢复条一样算「已有结论」。
  const recovery = <><A1RecoveryNotice title={recoveryTitle(unknownCount, pendingCount, availableDrafts.length + permissionVerifications.length + aliasReadbackCount)} rows={recoveryRows} />
    {canWriteAvatar && avatarRecovery !== null && <AvatarRecoveryModal target={avatarRecovery} onClose={() => setAvatarRecovery(null)} />}
    {canManageQualifications && qualificationTarget && <SupportQualificationEditor adminId={qualificationTarget.id} kind={qualificationTarget.kind} writeBlockedReason={busyReason ?? (governanceFrozen ? "有效的超级管理员不足 2 人，暂时不能改资格" : undefined)} onClose={() => setQualificationTarget(null)} onChanged={() => void refreshOverview(true)} />}</>;

  if (loading && !overview) {
    return <div className="a1-page">{header}{recovery}<BlockState state="loading" title="正在加载运营账号与权限" /></div>;
  }

  if (!overview) {
    return (
      <div className="a1-page">
        {header}
        {recovery}
        <Conclusion state="warn" icon={ShieldCheck}>运营账号没有读到，安全状况这部分没有判断</Conclusion>
        <BlockState state="error" title="运营账号加载失败" detail={loadError || "请重试，持续失败请联系值班人员。"} onRetry={() => void refreshOverview()} retryLabel="重试" />
      </div>
    );
  }

  const sessionSummary = parsedSessionBaseline.idleDisabled ? "无操作不自动登出" : parsedSessionBaseline.idleMinutes ? `无操作 ${parsedSessionBaseline.idleMinutes} 分钟登出` : "登录时长没有读到";
  const lockSummary = baselineCurrent("lock_short_cnt") && baselineCurrent("lock_short_min") ? `连续输错 ${baselineCurrent("lock_short_cnt")} 次锁 ${baselineCurrent("lock_short_min")} 分钟` : "锁定规则没有读到";
  const pending = stats?.pendingAcctTickets;

  const creations = recoveryOperations.filter(record => record.intent.kind === "create");
  const conclusion = !stats
    ? { state: "warn" as const, text: "账号统计没有读到，有效的超级管理员人数这部分没有判断", hint: "点「刷新」重读。" }
    : governanceFrozen
      ? { state: "danger" as const, text: `有效的超级管理员只有 ${effectiveSupers} 人，账号管理进入恢复期`, hint: "先新建或提升一位超级管理员，要另一位超级管理员批准。" }
      : creations.length
        ? (() => {
          const states = creations.map(record => {
            const state = a1Recovery.state(record);
            return { record, state, retryBlock: retryReason(record, state) };
          });
          const waiting = states.filter(({ record }) => record.ticket?.status === "pending").length;
          const expired = states.filter(({ record, state }) => record.ticket?.status !== "pending" && !state.replayRejection && state.expired).length;
          const rejected = states.filter(({ record, state }) => record.ticket?.status !== "pending" && !!state.replayRejection).length;
          const retryable = states.filter(({ retryBlock }) => !retryBlock).length;
          const queryOnly = creations.length - waiting - expired - rejected - retryable;
          const hints = [
            retryable && `${retryable} 个可按原操作重试`,
            queryOnly && `${queryOnly} 个需查询或核对原操作`,
            rejected && `${rejected} 个重试被拒，需人工核实`,
            expired && `${expired} 个已过期`,
            waiting && `${waiting} 个在等审批`,
          ].filter(Boolean);
          return { state: "warn" as const, text: waiting === creations.length ? `有 ${waiting} 个新建账号在等审批` : `有 ${creations.length - waiting} 个新建账号结果未知，同一登录名先核对再新建`, hint: `${hints.join("；")}。` };
        })()
        : unboundOps.length
          ? { state: "warn" as const, text: `${unboundOps.length} 个启用中的账号还没绑定两步验证`, hint: "提醒本人登录后完成绑定。" }
          : effectiveSupers === 2
            ? { state: "ok" as const, text: "后台账号安全正常，有效的超级管理员正好 2 人", hint: "再停用或降级一位会被拦下。" }
            : { state: "ok" as const, text: `后台账号安全正常：有效的超级管理员 ${effectiveSupers} 人，启用账号都已绑定两步验证`, hint: undefined };

  const activeDetailAccount = detailAccount ? operators.find((op) => op.id === detailAccount.id) ?? detailAccount : null;
  const detailIndex = activeDetailAccount ? pageRows.findIndex((row) => row.id === activeDetailAccount.id) : -1;
  const roleCodesOf = (op: A1Operator) => permissionDiffReady ? codesOf(op.role) : null;

  return (
    <div className="a1-page">
      {header}
      {loadError && <Notice tone="danger" title={overviewAt ? `刷新失败，下面是 ${businessStamp(overviewAt)}（${businessZone().label}）读到的数据` : "刷新失败，下面是上次读到的数据"} action={<Button size="sm" onClick={() => void refreshOverview()}>重试</Button>}>{loadError}</Notice>}
      {mutatingAction && <Notice tone="progress">正在提交：{mutatingAction}</Notice>}
      {recovery}
      <Conclusion state={conclusion.state} icon={ShieldCheck} hint={conclusion.hint}
        explainTitle={governanceFrozen && stats ? "恢复期能做什么" : undefined}
        explain={governanceFrozen && stats
          ? <><p>只能新建或提升超级管理员、启用已绑定两步验证的超级管理员，都要另一位超级管理员批准。</p><p>资料、密码、两步验证、停用、资格和权限登记暂停；撤销登录不受影响。</p><p>没有第二位能批准的超级管理员时，请运维执行服务器恢复。</p></>
          : "启用、超级管理员角色、已绑定两步验证三样都满足，才算有效的超级管理员。"}>{conclusion.text}</Conclusion>

      <ListBand label="账号安全" mode="summary" items={[
        {
          key: "super",
          label: "有效的超级管理员",
          dot: !stats ? "neutral" : effectiveSupers < 2 ? "danger" : "ok",
          tone: !stats ? "neutral" : effectiveSupers < 2 ? "danger" : "ok",
          value: stats ? String(effectiveSupers) : "—",
          unit: stats ? "人" : undefined,
          sub: filter === "super" ? `底线 2 人 · 已启用 ${enabledSupers.length} 人 · 已筛选` : `底线 2 人 · 已启用 ${enabledSupers.length} 人`,
          explain: { label: "有效的超级管理员的说明", content: "启用、超级管理员角色、已绑定两步验证三样都满足才算。少于 2 人时进入恢复期，只能新建或恢复超级管理员。点这格只看超级管理员。" },
          onSelect: () => pickFilter("super"),
          openLabel: "只看超级管理员",
          selected: filter === "super",
        },
        {
          key: "unbound",
          label: "未绑定两步验证",
          dot: unboundOps.length ? "warn" : "neutral",
          tone: unboundOps.length ? "warn" : "neutral",
          value: String(unboundOps.length),
          unit: "个",
          sub: filter === "unbound" ? `启用账号 ${enabledOps.length} 个 · 已筛选` : `启用账号 ${enabledOps.length} 个`,
          explain: { label: "未绑定两步验证的说明", content: "启用中、还没绑定两步验证的账号，登录时要先绑定才能用后台，超级管理员也一样。点这格只看这些账号。" },
          onSelect: () => pickFilter("unbound"),
          openLabel: "只看未绑定两步验证的账号",
          selected: filter === "unbound",
        },
        {
          key: "pending",
          label: "待审批的账号变更",
          dot: "neutral",
          value: pending === undefined || pending === null ? "—" : String(pending),
          unit: pending === undefined || pending === null ? undefined : "件",
          explain: { label: "待审批的账号变更的说明", content: "资料、角色、两步验证、启停、撤销全部登录的申请都算在内。只有早期少数缺少申请内容的旧申请不计，所以可能比「操作记录与审批」里少几件。" },
          href: reach("/platform/audit", "platform_a2_read") ? "/platform/audit" : undefined,
          openLabel: "去操作记录与审批 →",
        },
        {
          key: "sessions",
          label: "在线登录",
          dot: "all",
          value: stats ? stats.activeSessions.toLocaleString("en-US") : "—",
          unit: stats ? "个" : undefined,
          sub: `${onlineAccounts} 个账号在线`,
          explain: { label: "在线登录的说明", content: "一个账号在几台设备上登录就算几个，不是在线人数。" },
        },
      ]} />

      <Panel title="运营账号" flush
        sub={`${operators.length} 个 · 已启用 ${stats ? stats.activeAccounts : enabledOps.length} · 已停用 ${stats ? stats.disabledAccounts : disabledOps.length} · 时间为${zoneNote()}`}
        actions={reach("/platform/roles", "platform_a6_read") && <Link className="rd-link" href="/platform/roles">角色管理</Link>}
        explain={canWriteSomething ? "角色能做什么在「角色管理」设置；这里只给账号分配角色。点一行看详情和全部操作。" : "角色能做什么在「角色管理」设置；这里只给账号分配角色。点一行看详情。"}>
        <div className="a1-list-tools">
          <StatusDistributionBar label="账号按安全状态" selectedKey={filter === "all" || filter === "super" ? null : filter} segments={[
            { key: "ok", label: "启用且已绑定两步验证", value: okOps.length, text: `${okOps.length} 个`, tone: "ok", onSelect: () => pickFilter("ok") },
            { key: "unbound", label: "启用但未绑定两步验证", value: unboundOps.length, text: `${unboundOps.length} 个`, tone: "warn", onSelect: () => pickFilter("unbound") },
            { key: "disabled", label: "已停用", value: disabledOps.length, text: `${disabledOps.length} 个`, tone: "done", onSelect: () => pickFilter("disabled") },
          ]} emptyText="暂无运营账号" />
          {aliasSupported && (
            <div className="a1-search">
              <Search size={14} className="a1-search-icon" aria-hidden />
              <Input
                type="search"
                className="a1-search-input"
                aria-label="搜索显示名、花名或登录名"
                placeholder="搜索显示名、花名或登录名"
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); setPage(0); }}
              />
            </div>
          )}
          {(filter !== "all" || Boolean(trimmedSearch)) && (!aliasSupported || listed.length > 0) && (
            <span className="a1-filter-note">
              {filter !== "all" ? `只看${FILTER_TEXT[filter]} · ${listed.length} 个` : `找到 ${listed.length} 个账号`}
              <Button size="sm" variant="ghost" onClick={clearListFilters}>{aliasSupported ? "清除筛选" : "显示全部"}</Button>
            </span>
          )}
        </div>
        {canReadRoles && permissionDiffError && (
          <div className="a1-inset"><Notice tone="warn" title="角色权限没有读到，暂时不能改角色" action={<Button size="sm" onClick={() => void refreshOverview(true)}>重试</Button>}>{permissionDiffError.replace(/。$/, "")}。其他账号操作不受影响。</Notice></div>
        )}
        <Table label="运营账号" className="a1-accounts">
          <thead><tr><Th sticky="start">账号</Th><Th>角色</Th><Th>两步验证</Th><Th>状态</Th><Th align="right">最近登录</Th><Th align="right">在线设备</Th><Th sticky="end">操作</Th></tr></thead>
          <tbody>
            {pageRows.map((op) => {
              const self = currentAdminId !== null && operatorAccountId(op.id) === currentAdminId;
              const identity = operatorIdentity(op);
              const items = menuItems(op);
              return (
                <Tr key={op.id} selected={activeDetailAccount?.id === op.id} onOpen={() => setDetailAccount(op)} aria-label={`查看账号详情 ${adminIdentityFullText(identity, operatorDisplayName(op))}`}>
                  <Td sticky="start">
                    <span className="a1-who">
                      <SupportAvatar name={operatorDisplayName(op)} path={op.avatarAssetId?`/api/admin/platform/accounts/${op.id}/avatar`:undefined} version={op.avatarVersion??undefined}/>
                      <AdminIdentityCell
                        identity={identity}
                        after={self ? <span className="a1-self">你</span> : undefined}
                        fallback={<Cell main={<>{operatorDisplayName(op)}{self && <span className="a1-self">你</span>}</>} sub={<span data-mono>{op.username || "登录名读不到"}</span>} title={operatorDisplayLabel(op)} />}
                      />
                    </span>
                  </Td>
                  <Td><Cell main={roleName(roles, op.role)} sub={permissionDiffReady ? permSummary(codesOf(op.role)) : undefined} /></Td>
                  <Td>{op.tfa ? <StatusTag tone="ok" icon={ShieldCheck}>已绑定</StatusTag> : <StatusTag tone="warn" icon={LockKeyhole}>未绑定</StatusTag>}</Td>
                  <Td><Cell main={<span className="a1-status">{op.status === "enabled" ? "已启用" : <StatusTag tone="done">已停用</StatusTag>}{pendingTag(op)}</span>} sub={op.credentialDeliveryStatus === "PASSWORD_CHANGE_REQUIRED" ? credentialStatusText(op.credentialDeliveryStatus) : undefined} /></Td>
                  <Td align="right"><Cell num main={<AccountListTime value={op.lastLogin} />} /></Td>
                  <Td align="right"><span className="a1-sessions-count" data-empty={op.sessions > 0 ? undefined : ""}>{op.sessions > 0 ? `${op.sessions.toLocaleString("en-US")} 台` : "无"}</span></Td>
                  <Td sticky="end" data-fit="">{items.length > 0 ? <MoreMenu label={`账号操作 ${adminIdentityFullText(identity, operatorDisplayLabel(op))}`} items={items} /> : <Button size="sm" variant="ghost" onClick={() => setDetailAccount(op)}>查看详情</Button>}</Td>
                </Tr>
              );
            })}
            {!pageRows.length && (
              <TableMessage columns={7}>
                {aliasSupported && (filter !== "all" || Boolean(trimmedSearch)) ? (
                  <span className="a1-empty-filter">
                    <span>没有符合条件的账号</span>
                    <Button size="sm" variant="ghost" onClick={clearListFilters}>清除筛选</Button>
                  </span>
                ) : filter === "all" ? "暂无运营账号" : `没有${FILTER_TEXT[filter]}的账号`}
              </TableMessage>
            )}
          </tbody>
        </Table>
        {listed.length > 0 && <Pager label="运营账号" total={listed.length} page={safePage + 1} pageSize={perPage} sizes={[10, 20, 50]} onPage={(next) => setPage(next - 1)} onPageSize={(size) => { setPerPage(size); setPage(0); }} />}
      </Panel>

      <Fold title="后台登录规则" summary={securityBaselineRows.length ? `${sessionSummary} · ${lockSummary}` : "登录规则没有读到"}
        explain="只针对后台账号，App 用户的登录规则在「注册与登录风险」设置。这些规则由系统固定，这里只能看。">
        {securityBaselineRows.length ? (
          <ConfigList label="后台登录规则">
            {securityBaselineRows.map((baseline) => (
              <ConfigRow key={baseline.key} name={baseline.name} what={baseline.sub} when={baseline.locked ? "由系统固定，不能在这里改" : "从下次登录开始生效"} value={baselineDisplay(baseline)}
                action={baseline.locked ? undefined : (describedBy) => <Button size="sm" aria-describedby={describedBy} disabledReason={mutatingAction ? "正在提交，请稍候" : governanceFrozen ? "有效的超级管理员不足 2 人，暂时不能调整" : undefined} onClick={() => adjustBaseline(baseline)}>调整</Button>} />
            ))}
          </ConfigList>
        ) : <BlockState compact state="empty" title="暂未获取到登录安全设置。" />}
        <p className="a1-help">{canWriteSomething ? "账号疑似被盗：先在详情里「让此设备下线」，再「重置密码」；要彻底收回，停用账号。" : "账号疑似被盗时，请超级管理员让设备下线、重置密码或停用账号。"}<Explain label="锁定规则原文" content={`锁定规则原文：${operatorCopyText(lockBaseline)}`} /></p>
      </Fold>

      {canRegisterPermission && <Fold title="登记新权限" summary="登记后不会自动分给任何角色"
        explain="登记只是把新操作写进权限清单，不等于任何人有了这个权限；要在「角色管理」里分配给角色才生效。">
        <div className="a1-register" data-capability="a1-permission-registration">
          <div className="rd-form-grid" data-cols="3" data-dense="">
            <Field label="权限编码" required hint="小写字母开头">
              <Input aria-label="权限编码" data-mono="" placeholder="domain_action_write" value={permissionDraft.code} onChange={(e) => setPermissionDraft((v) => ({ ...v, code: e.target.value }))} />
            </Field>
            <Field label="权限名称" required>
              <Input aria-label="权限名称" placeholder="权限名称" value={permissionDraft.name} onChange={(e) => setPermissionDraft((v) => ({ ...v, name: e.target.value }))} />
            </Field>
            <Field label="资源路径" required hint="/api/admin/ 开头">
              <Input aria-label="资源路径" data-mono="" placeholder="/api/admin/..." value={permissionDraft.path} onChange={(e) => setPermissionDraft((v) => ({ ...v, path: e.target.value }))} />
            </Field>
            <Field label="权限类型">
              {(control) => <Select {...control} aria-label="权限类型" value={permissionDraft.type} onChange={(value) => setPermissionDraft((v) => ({ ...v, type: value as "READ" | "WRITE" }))} options={[{ value: "READ", label: "查询" }, { value: "WRITE", label: "修改" }]} />}
            </Field>
            <div className="a1-register-check">
              <Check label="会让平台多付钱" checked={permissionDraft.amplifies} onChange={(e) => setPermissionDraft((v) => ({ ...v, amplifies: e.target.checked }))}
                help={permissionDraft.amplifies ? "勾选后按「高危」类型登记，左边选的类型不用。" : undefined} />
            </div>
          </div>
          <div className="rd-toolbar" data-end="">
            <Button variant="primary" disabledReason={!overviewReady ? errorMessage(new Error("A1_FRESH_OVERVIEW_REQUIRED")) : pendingFor({ kind: "permission", draft: permissionDraft }) ? errorMessage(new Error("A1_ORIGINAL_OPERATION_PENDING")) : governanceFrozen ? "有效的超级管理员不足 2 人，暂时不能登记" : mutatingAction ? "正在提交，请稍候" : !permissionDraft.code.trim() || !permissionDraft.name.trim() || !permissionDraft.path.trim() ? "先填权限编码、名称和资源路径" : undefined} onClick={() => submitPermissionRegistration()}>登记权限</Button>
          </div>
        </div>
      </Fold>}

      {canOpenCreate && naOpen && (
        <NewAccountDrawer
          key={recoveredForm?.kind === "create" ? recoveredForm.commandKey : "new"}
          roles={roles}
          codesByRole={permissionDiffReady ? permissionCodesByRole : null}
          recoveryMode={governanceFrozen}
          disabled={!!mutatingAction}
          aliasSupported={aliasSupported}
          aliasTakenError={createAliasTaken}
          onClearAliasTaken={() => setCreateAliasTaken(false)}
          initialForm={recoveredForm?.kind === "create" ? recoveredForm.form : undefined}
          originalCommandKey={recoveredForm?.kind === "create" ? recoveredForm.commandKey : undefined}
          onClose={() => { setNaOpen(false); setRecoveredForm(null); setCreateAliasTaken(false); }}
          onSubmit={createAccount}
        />
      )}
      {activeDetailAccount && (
        <AccountDetailDrawer
          account={activeDetailAccount}
          roles={roles}
          canReadRoles={canReadRoles}
          roleCodes={roleCodesOf(activeDetailAccount)}
          materialPermissionCodes={permissionDiffReady ? permissionCodesByRole[activeDetailAccount.role] ?? [] : null}
          isSelf={currentAdminId !== null && operatorAccountId(activeDetailAccount.id) === currentAdminId}
          sessionRevokeBlockReason={busyReason ?? accountLockReason(activeDetailAccount) ?? forceLogoutBlockReason(activeDetailAccount)}
          actions={detailActions(activeDetailAccount)}
          busy={Boolean(mutatingAction)}
          nav={detailIndex >= 0 ? {
            hasPrev: detailIndex > 0, hasNext: detailIndex < pageRows.length - 1,
            onPrev: () => setDetailAccount(pageRows[detailIndex - 1] ?? activeDetailAccount),
            onNext: () => setDetailAccount(pageRows[detailIndex + 1] ?? activeDetailAccount),
          } : undefined}
          onClose={() => setDetailAccount(null)}
          onRevokeSession={canRevokeSession ? (sessionId) => revokeOneSession(activeDetailAccount, sessionId) : undefined}
        />
      )}
      {canEditAccount && editAccountTarget && (
        <EditAccountDrawer
          canWriteAvatar={canWriteAvatar}
          key={recoveredForm?.kind === "profile" && recoveredForm.account.id === editAccountTarget.id ? recoveredForm.commandKey : editAccountTarget.id}
          account={editAccountTarget}
          initialForm={recoveredForm?.kind === "profile" && recoveredForm.account.id === editAccountTarget.id ? recoveredForm.form : undefined}
          disabled={!!mutatingAction}
          onClose={() => { setEditAccountTarget(null); setRecoveredForm(null); }}
          onSubmit={(form) => editAccount(editAccountTarget, form)}
        />
      )}
      {passwordReset && (
        <PasswordResetDrawer
          result={passwordReset}
          created={passwordFromCreate}
          onClose={() => setPasswordReset(null)}
        />
      )}
    </div>
  );
}

