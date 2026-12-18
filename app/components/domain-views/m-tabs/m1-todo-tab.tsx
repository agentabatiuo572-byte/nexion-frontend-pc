"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { supportClient, SupportClientError, isSupportSessionExpired, type SupportCustomer } from "@/lib/admin/m-support-client";
import { readGiftPage } from "@/lib/admin/m-support-gift-codes";
import { ADMIN_ERROR_MESSAGES, displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { capabilityStatus, useCapabilities } from "@/lib/admin/support-home-capabilities";
import { readSupportFirstPage, supportReadVersionChanged } from "@/lib/admin/team-members-client";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { isOverviewTodoEntry, readTodoLocation, SUPPORT_TODO_PATH, todoListHref, type TodoListLocation } from "@/lib/admin/support-todo-route";
import { overviewEntryState, useOverviewEntry } from "@/lib/nav/use-overview-entry";
import { isSupportHomeM1Entry } from "@/lib/nav/support-home";
import { m1MayKeep, m1Stale, useM1SectionRead } from "./m1-refresh";
import { Button, Notice, adminIdentityFullText } from "@/app/components/rd";
import { inviterView } from "@/app/components/invitation/wiring";
import { allAgents } from "./m1-customer-transfer";
import { m1CustomerCode } from "./m1-customer-code";
import { M1TodoPanel, TodoHoldNotice, TodoProfileDrawer, type TodoAccess, type TodoConfigLink, type TodoListRead, type TodoOptions, type TodoRow, type TodoScope } from "./m1-todo-list";
import type { MCtx } from "./types";

export type TodoSessionTarget = { customerId: string; nickname?: string | null };
export type TodoHoldError = { row: TodoSessionTarget; inDrawer: boolean; canRead: boolean };

function todoRowOf(row: SupportCustomer): TodoRow {
  const code = m1CustomerCode(row.customerId);
  return {
    customerId: row.customerId,
    customerCode: code,
    name: operatorNicknameText(row.displayName || "") || code,
    avatarPath: row.customerAvatarRef ?? undefined,
    agentName: row.agentName ?? null,
    agentIdentity: row.agentIdentity,
    agentAccount: row.agentAccount ?? null,
    inviter: inviterView(row.inviter),
    waitingReply: row.waitingReply,
    pendingReplyCount: row.pendingReplyCount,
    waitingReplySinceAt: row.waitingReplySinceAt,
    firstContact: row.maintenanceEnabled && row.firstContact,
    firstContactSinceAt: row.firstContactSinceAt,
    due: row.maintenanceEnabled && row.due === true,
    maintenanceDueAt: row.maintenanceDueAt,
    evaluatedAt: row.evaluatedAt,
    lastLoginAt: row.lastEffectiveAt,
  };
}

type Query = TodoListLocation & { keyword: string };

function initialQuery(keywordKey: string, params: URLSearchParams, fromOverview: boolean): Query {
  let keyword = "";
  if (typeof window !== "undefined" && !fromOverview) {
    try { keyword = sessionStorage.getItem(keywordKey)?.slice(0, 200) ?? ""; }
    catch { /* The browser can deny session storage. */ }
  }
  return { ...readTodoLocation(params), keyword };
}

export function M1TodoTab({ onRefreshingChange, adminId, mode, groups, revision, conversationSnapshot, access, configLink, checkingId, holdError, scopeNotice, onStart, onOpenSessions, onDismissHold, onQueryChanged, renderProfile }: {
  onRefreshingChange: (reading: boolean) => void;
  adminId: number;
  mode: "ALL" | "MANAGED";
  groups: TodoOptions;
  revision: number;
  conversationSnapshot: string | undefined;
  access: TodoAccess;
  configLink?: TodoConfigLink;
  checkingId: string | null;
  holdError: TodoHoldError | null;
  scopeNotice?: MCtx["scopeNotice"];
  onStart: (target: TodoSessionTarget, inDrawer: boolean) => void;
  onOpenSessions: (target: TodoSessionTarget) => void;
  onDismissHold: () => void;
  onQueryChanged: () => void;
  renderProfile: (customerId: string, writeBlock?: string) => ReactNode;
}) {
  const keywordKey = "nexion-m1-todo-keyword:" + adminId;
  const searchParams = useSearchParams();
  const todoEntry = searchParams.get("view") === "todo";
  const fromOverview = useOverviewEntry(SUPPORT_TODO_PATH, isOverviewTodoEntry(searchParams) ? "entry" : "from",
    todoEntry && isSupportHomeM1Entry(searchParams));
  const [entry] = useState(() => {
    // 原地切页签时不沿用上一张表的条件，只保留首页回程。
    const params = new URLSearchParams(todoEntry ? searchParams.toString() : "");
    const returnTo = searchParams.get("returnTo");
    if (!todoEntry && returnTo) params.set("returnTo", returnTo);
    return { fromOverview, query: initialQuery(keywordKey, params, fromOverview) };
  });
  const [query, setQuery] = useState(entry.query);
  const session = useAdminAuth(state => state.session);
  const canSevere = !!session?.authorities.includes("service_m1_read") && !!session.supportReadModes?.includes(mode);
  const capabilities = useCapabilities("support", canSevere, revision);
  const capability = capabilities.data && capabilityStatus("B317", capabilities.data);
  const severe = query.reason === "SEVERE_OVERDUE";
  // 直接打开带筛选的网址也要核验；不把普通待办作为严重超时的回退结果。
  const gate = severe ? (canSevere ? capability ?? "loading" : "denied") : undefined;
  const [keyword, setKeyword] = useState(query.keyword);
  const [result, setResult] = useState<{ query: Query; read: TodoListRead }>();
  const [querying, setQuerying] = useState(true);
  const [directoryReading, setDirectoryReading] = useState(false);
  const [staleError, setStaleError] = useState("");
  useM1SectionRead(querying || directoryReading, onRefreshingChange);
  const [retry, setRetry] = useState(0);
  const [profileRow, setProfileRow] = useState<TodoRow | null>(null);
  const profileId = profileRow?.customerId ?? null;
  const [agentDirectory, setAgentDirectory] = useState<{ groupId: string; options: TodoOptions }>();

  useEffect(() => {
    const refresh = () => setRetry(value => value + 1);
    const invalidate = (event: Event) => {
      const customerId = (event as CustomEvent<{ customerId?: string }>).detail?.customerId;
      setProfileRow(current => !customerId || current?.customerId === customerId ? null : current);
      setResult(current => {
        if (!customerId) return undefined;
        if (current?.read.state !== "ready") return current;
        return { ...current, read: { ...current.read, rows: current.read.rows.filter(row => row.customerId !== customerId) } };
      });
    };
    window.addEventListener("support-todo-changed", refresh);
    window.addEventListener("support-scope-invalidated", invalidate);
    return () => {
      window.removeEventListener("support-todo-changed", refresh);
      window.removeEventListener("support-scope-invalidated", invalidate);
    };
  }, []);

  useEffect(() => {
    if (entry.fromOverview && query === entry.query) {
      if (query.returnTo) {
        try { sessionStorage.removeItem(keywordKey); } catch { /* 无会话存储仍按入口条件查询。 */ }
      }
      return;
    }
    const source = query.keyword ? null : overviewEntryState(SUPPORT_TODO_PATH);
    const gift = readGiftPage(new URLSearchParams(window.location.search));
    window.history.replaceState(source, "", todoListHref(query, false, gift));
  }, [entry, query, keywordKey]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setDirectoryReading(true);
    void allAgents(query.groupId ? Number(query.groupId) : undefined, signal)
      .then(rows => {
        if (!signal.aborted) setAgentDirectory({ groupId: query.groupId, options: rows.map(row => ({ value: String(row.adminId), label: row.name, nameIdentity: row.nameIdentity })) });
      })
      .catch(cause => {
        if (!signal.aborted && !isSupportSessionExpired(cause)) setAgentDirectory({ groupId: query.groupId, options: { unavailable: displayAdminReadError(cause) } });
      }).finally(() => { if (!signal.aborted) setDirectoryReading(false); });
    return () => controller.abort();
  }, [query.groupId, revision]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setStaleError("");
    if (gate && gate !== "supported") {
      if (gate === "denied") setProfileRow(null);
      setQuerying(gate === "loading");
      setResult({ query, read: gate === "loading" ? { state: "loading" }
        : gate === "denied" ? { state: "denied", detail: ADMIN_ERROR_MESSAGES.SUPPORT_SCOPE_FORBIDDEN }
        : gate === "unsupported" ? { state: "missing", detail: "暂未开放" }
        : { state: "error", detail: ADMIN_ERROR_MESSAGES.SUPPORT_CONTRACT_MALFORMED } });
      return;
    }
    setQuerying(true);
    const load = () => supportClient.customers({
      mode: severe ? mode : undefined,
      pageNum: query.page,
      pageSize: query.pageSize,
      filter: query.reason,
      keyword: query.keyword || undefined,
      groupId: query.groupId ? Number(query.groupId) : undefined,
      agentId: query.agentId ? Number(query.agentId) : undefined,
      signal,
    });
    void (severe && query.page === 1 ? readSupportFirstPage(load, signal) : load()).then(page => {
      if (signal.aborted) return;
      if (page.available) {
        const lastPage = Math.max(1, Math.ceil(page.total / query.pageSize));
        if (query.page > lastPage) {
          setQuery({ ...query, page: lastPage });
          return;
        }
      }
      const read: TodoListRead = page.available
        ? { state: "ready", rows: page.records.map(todoRowOf), total: page.total, evaluatedAt: page.evaluatedAt }
        : { state: "unconfigured" };
      // 分页和筛选不证明归属变化；抽屉里的单客读取会独立核对权限。
      if (read.state === "ready") setProfileRow(current => current && (read.rows.find(row => row.customerId === current.customerId) ?? current));
      setResult({ query, read });
    }).catch(cause => {
      if (signal.aborted || isSupportSessionExpired(cause)) return;
      const status = cause instanceof SupportClientError ? cause.status === 200 ? cause.apiCode : cause.status : undefined;
      if (severe && status === 403) {
        announcePermissionDenied({ silent: true });
      }
      if (severe && query.page > 1 && supportReadVersionChanged(cause)) {
        setQuery({ ...query, page: 1 });
        return;
      }
      const detail = supportContractReadError(cause) ?? displayAdminReadError(cause);
      if (result?.query === query && result.read.state === "ready" && m1MayKeep(cause)) { setStaleError(detail); return; }
      if (status === 401 || status === 403) setProfileRow(null);
      setResult({ query, read: { state: status === 403 ? "denied" : status === 404 ? "missing" : "error", detail } });
    }).finally(() => {
      if (!signal.aborted) setQuerying(false);
    });
    return () => controller.abort();
  }, [query, retry, revision, conversationSnapshot, severe, mode, gate]);

  function apply(next: Query) {
    onQueryChanged();
    if (next.keyword !== query.keyword) {
      try { sessionStorage.setItem(keywordKey, next.keyword); }
      catch { /* Search remains usable without session storage. */ }
    }
    if (entry.fromOverview && query === entry.query && next.keyword === query.keyword && todoListHref(next) === todoListHref(query)) {
      setRetry(value => value + 1);
      return;
    }
    setQuery(next);
  }

  const change = (next: Partial<Query>) => apply({ ...query, ...next, page: 1 });
  const agents = agentDirectory?.groupId === query.groupId ? agentDirectory.options : { unavailable: "" };
  const groupName = Array.isArray(groups) ? groups.find(option => option.value === query.groupId)?.label : undefined;
  const selectedAgent = Array.isArray(agents) ? agents.find(option => option.value === query.agentId) : undefined;
  const agentName = selectedAgent?.label;
  const scope: TodoScope = query.agentId ? { kind: "agent", nameIdentity: selectedAgent?.nameIdentity, name: agentName ?? "账号 " + query.agentId }
    : query.groupId ? { kind: "group", name: groupName ?? "组名未同步" }
    : mode === "ALL" ? { kind: "all" } : { kind: "managed", groups: Array.isArray(groups) ? groups.length : null };
  const chips = [
    ...(query.groupId ? [{ key: "group", label: "负责组：" + (groupName ?? "组名未同步"), onRemove: () => change({ groupId: "", agentId: "" }) }] : []),
    ...(query.agentId ? [{ key: "agent", label: "客服：" + adminIdentityFullText(selectedAgent?.nameIdentity, agentName ?? "账号 " + query.agentId), onRemove: () => change({ agentId: "" }) }] : []),
    ...(query.keyword ? [{ key: "keyword", label: "关键词：" + query.keyword, onRemove: () => { setKeyword(""); change({ keyword: "" }); } }] : []),
  ];
  const read: TodoListRead = result?.query === query ? result.read : { state: "loading" };
  const keptTotal = result?.read.state === "ready" && result.read.rows.length > 0 ? result.read.total : undefined;
  const rows = read.state === "ready" ? read.rows : [];
  const profileBlock = querying || read.state === "loading" ? "正在加载…" : staleError || ("detail" in read ? read.detail : undefined);
  const profileIndex = rows.findIndex(row => row.customerId === profileId);
  const toTarget = (row: TodoRow): TodoSessionTarget => ({ customerId: row.customerId, nickname: row.name });
  const holdNotice = (inDrawer: boolean) => holdError?.inDrawer === inDrawer
    && (inDrawer ? holdError.row.customerId === profileRow?.customerId : rows.some(row => row.customerId === holdError.row.customerId))
    ? <TodoHoldNotice name={holdError.row.nickname || m1CustomerCode(holdError.row.customerId)} onRead={access !== "none" && holdError.canRead ? () => onOpenSessions(holdError.row) : undefined} onDismiss={onDismissHold} /> : undefined;
  const canClear = query.reason !== "TODO" || chips.length > 0;
  const noGroups = mode === "MANAGED" && Array.isArray(groups) && groups.length === 0 && !canClear;
  const selectProfile = (row: TodoRow | null) => { onQueryChanged(); setProfileRow(row); };

  return <>
    {staleError && read.state === "ready" && <Notice tone="warn" title={m1Stale(read.evaluatedAt)} action={<Button size="sm" onClick={() => setRetry(n => n + 1)}>重试</Button>}>{staleError}</Notice>}
    <M1TodoPanel scope={scope} read={read} filter={query.reason} showSevere={canSevere && (capability === "supported" || severe)} onFilter={reason => change({ reason })}
      keyword={keyword} onKeyword={setKeyword} onSubmit={() => change({ keyword: keyword.trim() })} draftChanged={keyword.trim() !== query.keyword} appliedKeyword={query.keyword}
      groupValue={query.groupId} groupOptions={groups} onGroup={groupId => change({ groupId, agentId: "" })}
      agentValue={query.agentId} agentOptions={agents} onAgent={agentId => change({ agentId })}
      applied={chips} moreCount={[query.groupId, query.agentId].filter(Boolean).length} canClear={canClear}
      onClear={() => { setKeyword(""); change({ reason: "TODO", groupId: "", agentId: "", keyword: "" }); }}
      querying={querying || read.state === "loading" || (gate === "failed" && capabilities.retrying)} keptTotal={keptTotal}
      onRetry={gate === "failed" ? capabilities.onRetry : () => setRetry(n => n + 1)} configLink={configLink} noGroups={noGroups}
      page={query.page} pageSize={query.pageSize} onPage={page => apply({ ...query, page })} onPageSize={pageSize => change({ pageSize })}
      access={access} startBlocked={!!staleError} checkingId={checkingId} selectedId={profileId}
      onStart={row => onStart(toTarget(row), false)} onRead={row => onOpenSessions(toTarget(row))} onProfile={selectProfile}
      notice={scopeNotice ? <TodoHoldNotice message={scopeNotice.text} onDismiss={scopeNotice.dismiss} /> : holdNotice(false)} />
    {profileRow && <TodoProfileDrawer row={profileRow} access={access} checking={checkingId === profileRow.customerId} refreshing={!!profileBlock}
      nav={{ hasPrev: profileIndex > 0, hasNext: profileIndex >= 0 && profileIndex < rows.length - 1, onPrev: () => selectProfile(rows[profileIndex - 1] ?? profileRow), onNext: () => selectProfile(rows[profileIndex + 1] ?? profileRow) }}
      holdNotice={holdNotice(true)} onStart={() => onStart(toTarget(profileRow), true)} onRead={() => onOpenSessions(toTarget(profileRow))} onClose={() => selectProfile(null)}>
      {renderProfile(profileRow.customerId, profileBlock)}
    </TodoProfileDrawer>}
  </>;
}
