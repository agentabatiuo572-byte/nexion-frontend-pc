"use client";
import { useListSize, usePagerSnapshot } from "@/app/components/rd/use-list-size";
import { fmtNum } from "@/lib/format";
import { m1CustomerCode } from "./m1-customer-code";
import { ADMIN_ERROR_MESSAGES, displayAdminError } from "@/lib/admin/error-messages";
import { operatorNicknameText } from "@/lib/admin/brand-copy";

import { useEffect, useRef, useState } from "react";
import { Users } from "lucide-react";
import { m1MayKeep, m1Stale, useM1Resume, useM1SectionRead, type M1SectionRead } from "./m1-refresh";
import { supportClient, isIndeterminateSupportError, type SupportAgentCandidate, type SupportBindingPoolItem, type SupportPoolReason } from "../../../../lib/admin/m-support-client";
import { AdminIdentityInline, adminIdentityFullText, ListTime, Modal, Button, BatchBar, BlockState, Checkbox, Drawer, Explain, Facts, Fact, Field, FilterBar, FilterField, Fold, IconTip, Input, MoreMenu, Notice, Pager, Panel, Select, StatusTag, Table, Th, Tr, Td, Textarea } from "@/app/components/rd";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { createPendingMutationStore } from "../../../../lib/admin/pending-mutation-store";
import { businessZone, formatBusinessTimeCompact, parseBusinessTime } from "../../../../lib/admin/business-time";
import { adminShellSessionKey } from "../../../../lib/admin/shell-authorities";
import { useAdminAuth } from "../../../../lib/store/admin-auth";
import type { MCtx } from "./types";
import type { MSupportPermission } from "./m5-service-rules";
import "./m-support-admin.css";
import { CustomerPhone } from "../customer-cell";
import { customerPhoneDisplay } from "@/lib/admin/customer-phone";
import { useCustomerPhoneAccess } from "@/lib/admin/customer-phone-access";
import { SupportRandomAssignment, hasPendingRandomAssignment } from "./support-random-assignment";
import { compactSupportBoardValue } from "./support-leaderboard";
import { SupportAvatar, advisorAvatarPath } from "./support-avatar";
import { supportGroupClient, type SupportGroup } from "../../../../lib/admin/support-group-client";
import { setSupportPoolRoute, readSupportPoolCustomer, findSupportPoolCustomer, verifySupportTransfer, type SupportRouteInput, type SupportReadMode } from "../../../../lib/admin/m-support-client";

const actorStamp = () => { const auth = useAdminAuth.getState(); return adminShellSessionKey(auth.session, auth.authEpoch); };
const POOL_REASONS: Record<SupportPoolReason, string> = {
  NO_INVITER: "无邀请人", INVITER_UNBOUND: "邀请人未绑定", DEPTH_LIMIT: "已达自动继承的邀请次数上限", RULE_UNCONFIGURED: "继承规则未配置", AGENT_UNAVAILABLE: "专属客服暂不可接新继承", MIGRATION_REVIEW: "历史归属需人工确认",
};

type PoolPage = Awaited<ReturnType<typeof supportClient.bindingPool>>;
type AgentPage = Awaited<ReturnType<typeof supportClient.agents>>;
type TransferPayload = Parameters<typeof supportClient.transfer>[0];
type PoolPendingRecord = { fingerprint: string; commandKey: string; createdAt: number; expiresAt: number; actorId: number; groupId?: number; payload: TransferPayload; selected: SupportBindingPoolItem[]; target: SupportAgentCandidate };
export const poolCommands = createPendingMutationStore<PoolPendingRecord>({ storageKey: "nexion-admin-m-pool-transfer-v1", ttlMs: Math.floor(Number.MAX_SAFE_INTEGER / 2), retainExpiredRecords: true, isValidRecord: (row) => Boolean(Number.isSafeInteger(row.actorId) && row.payload && Array.isArray(row.payload.customers) && Array.isArray(row.selected) && row.target) });
type RoutePending = { fingerprint: string; commandKey: string; createdAt: number; expiresAt: number; actorId: number; item: SupportBindingPoolItem; payload: SupportRouteInput };
export const routeCommands = createPendingMutationStore<RoutePending>({ storageKey: "nexion-admin-support-pool-route-v1", ttlMs: Math.floor(Number.MAX_SAFE_INTEGER / 2), retainExpiredRecords: true, isValidRecord: row => Boolean(Number.isSafeInteger(row.actorId) && row.item?.customerId && row.payload && typeof row.payload.reason === "string") });

export function isAssignable(agent: SupportAgentCandidate): boolean {
  return agent.assignmentEligible === true && !agent.busy;
}

export function PoolRouteModal({ item, groups, onClose, onDone }: { item: SupportBindingPoolItem; groups: SupportGroup[]; onClose: () => void; onDone: (applied?: boolean) => void }) {
  const adminId = useAdminAuth(state => state.session?.adminId);
  const [pending, setPending] = useState(() => routeCommands.list().find(row => row.actorId === adminId && row.item.customerId === item.customerId) ?? null);
  const [targetId, setTargetId] = useState(pending?.payload.targetGroupId ?? "");
  const [reason, setReason] = useState(pending?.payload.reason ?? "");
  const [versions, setVersions] = useState<{ source: number | null; target: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [requiresFreshPool, setRequiresFreshPool] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (pending || requiresFreshPool) return;
    const controller = new AbortController(); setVersions(null); setError("");
    Promise.all([item.routeGroupId ? supportGroupClient.detail(item.routeGroupId, controller.signal) : null, targetId ? supportGroupClient.detail(targetId, controller.signal) : null])
      .then(([source, target]) => { if (!controller.signal.aborted) { if (target && target.group.status !== "ENABLED") throw new Error("TARGET_UNAVAILABLE"); setVersions({ source: source?.group.version ?? null, target: target?.group.version ?? null }); } })
      .catch(cause => { if (!controller.signal.aborted) setError(errorText(cause, true)); });
    return () => controller.abort();
  }, [item.routeGroupId, targetId, pending, reload, requiresFreshPool]);
  const reasonLength = Array.from(reason.trim()).length;
  const canSave = !pending && !requiresFreshPool && !busy && !error && Boolean(versions) && item.routeState !== "UNKNOWN" && (targetId || null) !== item.routeGroupId && reasonLength >= 8 && reasonLength <= 200;
  async function verifyRouteFacts(record: RoutePending, receipt?: Awaited<ReturnType<typeof setSupportPoolRoute>>) {
    const current = await readSupportPoolCustomer(record.item.customerId);
    if (current.routeGroupId) await supportGroupClient.detail(current.routeGroupId);
    const matches = current.routeState === "AVAILABLE" && current.customerId === record.item.customerId && current.routeGroupId === record.payload.targetGroupId && current.routeId !== record.item.routeId && current.routeVersion !== null && current.routeVersion > record.payload.expectedRouteVersion && (!receipt || current.routeId === receipt.id && current.routeVersion === receipt.version);
    if (!matches) throw new Error("SUPPORT_ROUTE_RECOVERY_FACTS_CHANGED");
  }
  async function save() {
    if (!canSave || !versions || !adminId || inFlight.current || routeCommands.list().some(row => row.actorId === adminId && row.item.customerId === item.customerId)) return;
    const stamp = actorStamp();
    const payload: SupportRouteInput = { targetGroupId: targetId || null, expectedRouteVersion: item.routeState === "ABSENT" ? 0 : item.routeVersion!, sourceGroupVersion: versions.source, targetGroupVersion: versions.target, reason: reason.trim() };
    const fingerprint = `pool-route:${item.customerId}`, commandKey = crypto.randomUUID();
    routeCommands.remember(fingerprint, commandKey, { actorId: adminId, item, payload });
    const record = routeCommands.list().find(row => row.commandKey === commandKey)!;
    if (!routeCommands.isDurablyStored(fingerprint, commandKey)) { routeCommands.forget(fingerprint, commandKey); setError("浏览器存不下这次操作，没有提交调整；请允许浏览器保存网站数据后重试。"); return; }
    inFlight.current = true; setBusy(true);
    try {
      const receipt = await setSupportPoolRoute(item.customerId, payload, commandKey);
      if (stamp !== actorStamp() || !mounted.current) return;
      await verifyRouteFacts(record, receipt);
      if (stamp !== actorStamp() || !mounted.current || record.actorId !== useAdminAuth.getState().session?.adminId) return;
      routeCommands.forget(fingerprint, commandKey); onDone();
    } catch (cause) {
      if (stamp !== actorStamp() || !mounted.current) return;
      setPending(record); setVersions(null); setError("调整结果未知，原内容和理由已保留，请查询原操作。");
    } finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  }
  async function check() {
    if (!pending || inFlight.current) return;
    const stamp = actorStamp(); inFlight.current = true; setBusy(true);
    try {
      const result = await supportClient.command(pending.commandKey);
      if (stamp !== actorStamp() || !mounted.current) return;
      if (result.status === "SUCCEEDED" || result.status === "FAILED") {
        if (stamp !== actorStamp() || !mounted.current || pending.actorId !== useAdminAuth.getState().session?.adminId) return;
        routeCommands.forget(pending.fingerprint, pending.commandKey);
        if (result.status === "SUCCEEDED") onDone(true);
        else { setPending(null); setVersions(null); setRequiresFreshPool(true); setError("原调整没有成功；请回到客户池读最新资料后重新确认。"); }
      }
      else setError("原调整结果仍然未知，请稍后再查询。");
    } catch (cause) { if (stamp === actorStamp() && mounted.current) setError("暂时查不到原调整结果，原内容和理由已保留。"); }
    finally { inFlight.current = false; if (mounted.current) setBusy(false); }
  }
  if (pending) return <Modal title="组范围调整结果未知" icon={Users} busy={busy} onClose={onClose} footer={<><Button size="sm" disabled={busy} onClick={onClose}>返回</Button><Button variant="primary" disabled={busy} onClick={() => void check()}>查询原操作</Button></>}><Notice tone="warn">有一次调整结果未知，原客户和内容已锁定。</Notice><Facts><Fact k="客户">{m1CustomerCode(pending.item.customerId)}</Fact><Fact k="原组">{groups.find(g => g.id === pending.item.routeGroupId)?.name || "未分组"}</Fact><Fact k="目标组">{groups.find(g => g.id === pending.payload.targetGroupId)?.name || "未分组"}</Fact><Fact k="原理由">{pending.payload.reason}</Fact></Facts><Fold title="技术信息" summary="操作编号和版本"><Facts><Fact k="操作编号">{pending.commandKey}</Fact><Fact k="路由版本">{pending.payload.expectedRouteVersion}</Fact><Fact k="源组版本">{pending.payload.sourceGroupVersion ?? "—"}</Fact><Fact k="目标组版本">{pending.payload.targetGroupVersion ?? "—"}</Fact></Facts></Fold>{error && <Notice tone="danger">{error}</Notice>}</Modal>;
  if (requiresFreshPool) return <Modal title="返回客户池重新确认" icon={Users} onClose={() => onDone()} footer={<><Button size="sm" onClick={() => onDone()}>返回</Button></>}><Notice tone="danger">{error}</Notice></Modal>;
  return <Modal title="调整待绑定客户组范围" icon={Users} busy={busy} onClose={onClose} footer={<><Button size="sm" disabled={busy} onClick={onClose}>返回</Button><Button variant="primary" disabled={busy} disabledReason={!canSave ? "选一个不同的目标组，填 8–200 字理由；分组资料读完后才能提交" : undefined} onClick={() => void save()}>确认调整</Button></>}>
    <div className="m1-command-form">
    <Facts><Fact k="客户">{operatorNicknameText(item.displayName || "") || item.customerNo || item.customerId}</Fact><Fact k="当前范围">{item.routeState === "UNKNOWN" ? "资料未同步" : groups.find(g => g.id === item.routeGroupId)?.name || "未分组"}</Fact><Fact k="调整到">{groups.find(g => g.id === targetId)?.name || "未分组"}</Fact></Facts>
    <p className="rd-note">调整范围后仍须明确分配给专属客服。</p>
    <Field label="目标组"><Select aria-label="目标客服组" value={targetId} disabled={busy || Boolean(pending)} onChange={setTargetId} options={[{ value: "", label: "未分组" }, ...groups.filter(g => g.status === "ENABLED").map(g => ({ value: g.id, label: g.name }))]} /></Field>
    <Field label="调整理由" required help="请填写 8–200 字，将记入操作记录。"><Textarea value={reason} maxLength={200} count={`${reasonLength}/200`} disabled={busy || Boolean(pending)} onChange={event => setReason(event.target.value)} /></Field>
    {pending ? <Button size="sm" disabled={busy} onClick={() => void check()}>查询原操作</Button> : !versions && !error ? <p className="rd-note" role="status">正在加载分组资料…</p> : null}
    {error && <Notice tone="danger" action={!pending && !requiresFreshPool ? <Button size="sm" disabled={busy} onClick={() => setReload(n => n + 1)}>重读组资料</Button> : undefined}>{error}</Notice>}
    </div>
  </Modal>;
}

function errorText(error: unknown, reading = false): string {
  if (reading) {
    const status = error instanceof Error && "status" in error ? Number(error.status) : 0;
    return status === 401 ? "登录已失效，请重新登录后读取待分配资料。" : status === 403 ? "当前账号无权读取待分配资料，请核对获准范围。" : "待分配资料读取失败，请重试。";
  }
  if (error instanceof Error && "backendMessage" in error && typeof error.backendMessage === "string" && ADMIN_ERROR_MESSAGES[error.backendMessage]) return displayAdminError(error);
  if (isIndeterminateSupportError(error)) return "分配结果未知，请查询原操作。";
  const status = error && typeof error === "object" && "status" in error ? Number(error.status) : 0;
  if (status === 401) return "登录已失效，请重新登录。";
  if (status === 403) return "当前账号无权查看或分配待绑定客户。";
  if (status === 409) return "客户或专属客服状态已变化，已保留选择。请刷新预览后重新确认。";
  return "待分配服务暂时不可用，没有提交任何分配，请重试。";
}

export function M1SupervisorPool({ permission, initialGroupId, toast, scopeBlock, onRefreshingChange, revision }: M1SectionRead & { revision: number; permission: MSupportPermission; initialGroupId?: number; toast: MCtx["toast"] }) {
  const adminId = useAdminAuth((state) => state.session?.adminId);
  const authEpoch = useAdminAuth((state) => state.authEpoch);
  const hasWrite = useAdminAuth(state => Boolean(state.session?.authorities.includes("service_m1_write")));
  const isSuper = useAdminAuth(state => state.session?.role === "super" || state.session?.role === "superadmin");
  const { access: phoneAccess } = useCustomerPhoneAccess();
  const [poolDetail, setPoolDetail] = useState<SupportBindingPoolItem | null>(null);
  const [assignmentCustomers, setAssignmentCustomers] = useState<SupportBindingPoolItem[]>([]);
  const [reasonLeft, setReasonLeft] = useState(false);
  const [scope, setScope] = useState<{ mode: SupportReadMode; groups: SupportGroup[] } | null>(null);
  const [scopeError, setScopeError] = useState("");
  const [scopeReload, setScopeReload] = useState(0);
  const [groupId, setGroupId] = useState<number | undefined>(initialGroupId);
  const [routeItem, setRouteItem] = useState<SupportBindingPoolItem | null>(null);
  const poolSize = useListSize(8, () => setPage(1));
  const agentSize = useListSize(100, () => setAgentPage(1));
  const [page, setPage] = useState(1);
  const [keywordInput, setKeywordInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [reasonFilter, setReasonFilter] = useState<SupportPoolReason | "">("");
  const [pool, setPool] = useState<PoolPage | null>(null);
  const [agents, setAgents] = useState<AgentPage | null>(null);
  const [agentPage, setAgentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [agentsLoading, setAgentsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [agentsError, setAgentsError] = useState("");
  const [reload, setReload] = useState(0);
  const [agentsReload, setAgentsReload] = useState(0);
  const [selected, setSelected] = useState<Map<string, SupportBindingPoolItem>>(() => new Map());
  const [staleIds, setStaleIds] = useState<Set<string>>(() => new Set());
  const [departedId, setDepartedId] = useState<string>();
  const [unchecked, setUnchecked] = useState<string[]>([]);
  const checkedScope = useRef<typeof scope>(null);
  const [confirm, setConfirm] = useState(false);
  const [assignmentError, setAssignmentError] = useState("");
  const [randomCustomers,setRandomCustomers]=useState<SupportBindingPoolItem[]|null>(null);
  const [target, setTarget] = useState<SupportAgentCandidate | null>(null);
  const [assignmentReason, setAssignmentReason] = useState("");
  const [failedReason, setFailedReason] = useState<string | null>(null);
  const [pending, setPending] = useState<{ key: string; payload: Parameters<typeof supportClient.transfer>[0] } | null>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const assignmentInFlight = useRef(false);
  const [scopeReading, setScopeReading] = useState(true);
  const waitingScope = useRef(true);
  const poolQuery = JSON.stringify([authEpoch, page, poolSize.pageSize, groupId, keyword, reasonFilter]);
  const lastPool = useRef<{ query: string; at: string } | null>(null);
  const restored = useRef<string>("");
  useM1Resume(() => {
    setScopeReading(true); setRandomCustomers(null); setRouteItem(null);
    if (!saving) setConfirm(false);
    if (!pending) {
      if (!saving) { setAssignmentCustomers([]); setTarget(null); }
    }
  });
  useEffect(() => {
    const actor = `${adminId}|${authEpoch}`;
    if (actor === restored.current) return;
    restored.current = actor;
    setFailedReason(null);
    const record = poolCommands.list().find((row) => row.actorId === adminId);
    if (!record) { setPending(null); setSelected(new Map()); setTarget(null); return; }
    setGroupId(record.groupId);
    setPending({ key: record.commandKey, payload: record.payload });
    setSelected(new Map(record.selected.map((item) => [item.customerId, item])));
    setAssignmentCustomers(record.selected); setTarget(record.target); setAssignmentReason(record.payload.reason);
  }, [adminId, authEpoch]);

  useEffect(() => {
    if (permission === "agent") return;
    const controller = new AbortController();
    waitingScope.current = true;
    // Cross-page selections need a fresh pool row before another assignment.
    if (!pending) setStaleIds(new Set(selected.keys()));
    setDepartedId(undefined); setUnchecked([]);
    setScopeReading(true); setScopeError(""); setRouteItem(null);
    Promise.all([supportClient.overview({ signal: controller.signal }), supportGroupClient.groups(controller.signal)])
      .then(([overview, groups]) => {
        if (controller.signal.aborted) return;
        if (overview.scope.mode === "PERSONAL") throw new Error("MANAGEMENT_SCOPE_REQUIRED");
        waitingScope.current = false;
        if (scope && (scope.mode !== overview.scope.mode || scope.groups.some(old => !groups.some(group => group.id === old.id)))) {
          setPool(null); setAgents(null); setPoolDetail(null); setSelected(new Map()); setStaleIds(new Set());
        }
        setScope({ mode: overview.scope.mode, groups });
      }).catch(cause => {
        if (controller.signal.aborted) return;
        if (!m1MayKeep(cause)) { setScope(null); setPool(null); setPoolDetail(null); setSelected(new Map()); setAgents(null); }
        setScopeError(errorText(cause, true));
      }).finally(() => { if (!controller.signal.aborted) setScopeReading(false); });
    return () => controller.abort();
  }, [permission, adminId, authEpoch, scopeReload, revision]);

  const readableScope = Boolean(scope && (scope.mode === "ALL" || scope.groups.length > 0) && (groupId === undefined || scope.groups.some(group => Number(group.id) === groupId)));

  useEffect(() => {
    if (permission === "agent" || !readableScope || waitingScope.current) return;
    const controller = new AbortController();
    setLoading(true); setError("");
    if (lastPool.current?.query !== poolQuery) setPool(null);
    supportClient.bindingPool({ pageNum: page, pageSize: poolSize.pageSize, groupId, keyword: keyword || undefined, reason: reasonFilter || undefined, signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, Math.ceil(result.total / result.pageSize));
        if (page > lastPage) { setPage(lastPage); return; }
        const removed = lastPool.current?.query === poolQuery ? pool?.records.filter(row => !result.records.some(item => item.customerId === row.customerId)) : undefined;
        lastPool.current = { query: poolQuery, at: new Date().toISOString() };
        if (checkedScope.current !== scope) {
          checkedScope.current = scope;
          setUnchecked([...staleIds].filter(id => !result.records.some(row => row.customerId === id) && !removed?.some(row => row.customerId === id)));
        }
        setPool(result); setError("");
        setPoolDetail(old => old && (result.records.find(row => row.customerId === old.customerId) ?? null));
        setSelected((prior) => {
          const next = new Map(prior);
          removed?.forEach(row => next.delete(row.customerId));
          for (const item of result.records) if (next.has(item.customerId)) next.set(item.customerId, item);
          return next;
        });
        setStaleIds((prior) => {
          const next = new Set(prior);
          removed?.forEach(row => next.delete(row.customerId));
          for (const item of result.records) next.delete(item.customerId);
          return next;
        });
      }).catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        if (!m1MayKeep(cause)) { setPool(null); setPoolDetail(null); setSelected(new Map()); setStaleIds(new Set()); }
        setError(errorText(cause, true));
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, poolSize.pageSize, keyword, reasonFilter, reload, permission, groupId, readableScope, scope, authEpoch]);

  useEffect(() => {
    if (permission === "agent" || !readableScope || waitingScope.current) return;
    const controller = new AbortController();
    setAgentsLoading(true); setAgentsError("");
    setAgents(null);
    supportClient.agents({ pageNum: agentPage, pageSize: agentSize.pageSize, groupId, signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) { setAgents(result); setAgentsError(""); } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setAgentsError(errorText(cause, true)); })
      .finally(() => { if (!controller.signal.aborted) setAgentsLoading(false); });
    return () => controller.abort();
  }, [agentPage, agentSize.pageSize, agentsReload, permission, groupId, readableScope, scope, authEpoch]);

  useEffect(() => { window.dispatchEvent(new Event("m1-pending-changed")); }, [pending, confirm, routeItem, randomCustomers]);
  useM1SectionRead(scopeReading || readableScope && !scopeError && (loading || agentsLoading), onRefreshingChange);
  const poolBlock = scopeBlock || scopeError || error || (scopeReading || loading || !pool ? "正在加载待分配客户…" : undefined);
  const assignBlock = poolBlock || agentsError || (agentsLoading || !agents ? "正在加载专属客服…"
    : hasPendingRandomAssignment(adminId ?? 0) ? "上次随机分配结果未知，不能另发分配。" : undefined);
  // 不在本页不等于出池。只对重读后仍待核对的选择按 ID 查证，不替代翻页读回的版本。
  const needsCheck = staleIds.size > 0;
  useEffect(() => {
    if (!needsCheck || !unchecked.length || waitingScope.current || !readableScope) return;
    const controller = new AbortController();
    void (async () => {
      for (const id of unchecked) {
        const row = await findSupportPoolCustomer(id, groupId, controller.signal);
        if (controller.signal.aborted) return;
        if (!row) { setDepartedId(id); return; }
      }
      setDepartedId(undefined);
    })().catch(() => { /* 读取失败不能证明出池，保留待核对状态。 */ });
    return () => controller.abort();
  }, [unchecked, groupId, readableScope, needsCheck]);
  const staleSelection = departedId && staleIds.has(departedId) ? "已选客户里有人已不在待分配，清空选择后重新勾选。"
    : staleIds.size > 0 ? "其他页已选的客户还没重新核对，翻到所在页或清空选择后再操作" : undefined;
  const poolPager = usePagerSnapshot(pool ? { total: pool.total, page: pool.pageNum, pageSize: pool.pageSize } : null, loading, authEpoch);
  const agentPager = usePagerSnapshot(agents && !agentsError ? { total: agents.total, page: agents.pageNum, size: agents.pageSize } : null, agentsLoading, authEpoch);
  const records = pool?.records ?? [];
  const visibleSelected = records.filter((item) => selected.has(item.customerId)).length;
  const wholePageSelected = records.length > 0 && visibleSelected === records.length;
  useEffect(() => { if (selectAllRef.current) selectAllRef.current.indeterminate = visibleSelected > 0 && !wholePageSelected; }, [visibleSelected, wholePageSelected]);
  const candidates = (agents?.records ?? []).filter(isAssignable);
  // Keep the submitted label during the read, never use it to validate a submission.
  const displayedCandidates = agentsLoading && target ? [target] : candidates;
  const targetFresh = Boolean(target && candidates.some((agent) => agent.adminId === target.adminId && agent.version === target.version));
  const reasonOk = assignmentReason.trim().length >= 8 && assignmentReason.trim().length <= 200;
  const canSubmit = !assignBlock && !hasPendingRandomAssignment(adminId ?? 0) && hasWrite && permission !== "agent" && !loading && !agentsLoading && !error && !agentsError && Boolean(pool) && Boolean(agents) && targetFresh && assignmentCustomers.length > 0 && assignmentCustomers.length <= 100 && !assignmentCustomers.some(c => staleIds.has(c.customerId)) && reasonOk && !saving;

  function toggle(item: SupportBindingPoolItem) {
    if (pending || saving) return;
    setSelected((prior) => {
      const next = new Map(prior);
      if (next.has(item.customerId)) next.delete(item.customerId);
      else if (next.size < 100) next.set(item.customerId, item);
      return next;
    });
    setStaleIds((prior) => { const next = new Set(prior); next.delete(item.customerId); return next; });
  }

  function toggleVisible() {
    if (pending || saving) return;
    setSelected((prior) => {
      const next = new Map(prior);
      if (wholePageSelected) for (const item of records) next.delete(item.customerId);
      else for (const item of records) if (next.size < 100) next.set(item.customerId, item);
      return next;
    });
    if (wholePageSelected) setStaleIds((prior) => { const next = new Set(prior); for (const item of records) next.delete(item.customerId); return next; });
  }

  function openFor(item?: SupportBindingPoolItem) {
    if (assignBlock || !hasWrite || hasPendingRandomAssignment(adminId ?? 0) || pending && item) return;
    if (!item && selected.size === 0) return;
    setAssignmentCustomers(item ? [item] : [...selected.values()]); setTarget(null); setAssignmentReason(failedReason ?? "新客户首次咨询分配"); setReasonLeft(false);
    setFailedReason(null);
    setConfirm(true); setAssignmentError(""); setError("");
  }

  async function assign() {
    if (!canSubmit || pending || saving || assignmentInFlight.current || !target || !adminId || !readableScope) return;
    const actor = actorStamp();
    setAssignmentError("");
    const command = pending ?? {
      key: crypto.randomUUID(),
      payload: { targetAgentAdminId: target.adminId, customers: assignmentCustomers.map((item) => ({ id: item.customerId, expectedAssignmentId: null, expectedVersion: item.version })), reason: assignmentReason.trim() },
    };
    const fingerprint = `pool-transfer:${command.payload.customers.map((item) => item.id).sort().join(",")}`;
    if (poolCommands.list().some(row => row.actorId === adminId)) return;
    if (!pending) poolCommands.remember(fingerprint, command.key, { actorId: adminId, groupId, payload: command.payload, selected: assignmentCustomers, target });
    if (!poolCommands.isDurablyStored(fingerprint, command.key)) { poolCommands.forget(fingerprint, command.key); setError("浏览器存不下这次操作，没有提交分配；请允许浏览器保存网站数据后重试。"); return; }
    assignmentInFlight.current = true; setSaving(true); setError("");
    let acknowledged = false;
    try {
      await supportClient.transfer(command.payload, command.key);
      if (actor !== actorStamp()) return;
      acknowledged = true;
      await verifySupportTransfer(command.payload, "SUCCEEDED", groupId);
      if (actor !== actorStamp()) return;
      poolCommands.forget(fingerprint, command.key);
      window.dispatchEvent(new Event("support-todo-changed"));
      setSelected(new Map()); setStaleIds(new Set()); setPending(null); setTarget(null); setAssignmentReason(""); setConfirm(false); setReload((n) => n + 1);
    } catch (cause) {
      if (actor !== actorStamp()) return;
      if (!acknowledged && isExplicitRejection(cause)) { poolCommands.forget(fingerprint, command.key); setAssignmentError(errorText(cause)); setReload(n => n + 1); return; }
      setPending(command); setSelected(new Map()); setTarget(null); setConfirm(false); setPool(null); setAgents(null);
      setError("分配结果未知，原操作已保留，请查询原操作。");
    } finally { assignmentInFlight.current = false; setSaving(false); }
  }

  async function checkPending() {
    if (!pending || saving) return;
    const actor = actorStamp();
    setSaving(true);
    try {
      const result = await supportClient.command(pending.key);
      if (actor !== actorStamp()) return;
      if (result.status === "FAILED") {
        poolCommands.forget(`pool-transfer:${pending.payload.customers.map((item) => item.id).sort().join(",")}`, pending.key);
        setAssignmentReason(pending.payload.reason); setFailedReason(pending.payload.reason);
        setPool(null); setAgents(null); setSelected(new Map()); setStaleIds(new Set()); setPending(null); setTarget(null); setConfirm(false);
        setScopeReload(n => n + 1);
      } else if (result.status === "SUCCEEDED") {
        await verifySupportTransfer(pending.payload, "SUCCEEDED", groupId);
        const refreshed = await supportClient.bindingPool({ pageNum: page, pageSize: poolSize.pageSize, groupId, keyword: keyword || undefined, reason: reasonFilter || undefined });
        if (actor !== actorStamp()) return;
        poolCommands.forget(`pool-transfer:${pending.payload.customers.map((item) => item.id).sort().join(",")}`, pending.key);
        setPool(refreshed); setSelected(new Map()); setStaleIds(new Set()); setPending(null); setTarget(null); setConfirm(false); setReload(n => n + 1); setError("");
      } else setError("原分配还在处理，请稍后再查询。");
    } catch { if (actor === actorStamp()) setError("暂时查不到原分配结果；所选客户和原操作已保留。"); }
    finally { setSaving(false); }
  }

  if (permission === "agent") return <Panel title="待分配"><BlockState state="empty" title="只有客服主管或超级管理员能查看待分配客户。" /></Panel>;
  if (scopeError && !scope) return <Panel title="待分配"><BlockState state="error" title="分配范围加载失败" detail={scopeError} onRetry={() => setScopeReload(n => n + 1)} /></Panel>;
  if (!scope) return <Panel title="待分配"><BlockState state="loading" title="正在加载分配范围…" /></Panel>;
  if (pending) { const savedTarget = poolCommands.list().find(r => r.commandKey === pending.key)?.target; return <Panel className="m1-pool-pending" title="上次分配结果未知" icon={Users} tone="warn"><Notice tone="warn" action={<Button size="sm" disabled={saving} onClick={() => void checkPending()}>查询原操作</Button>}>有一次分配结果未知，先查询原操作，查到后才能继续。</Notice><Facts><Fact k="原目标专属客服"><AdminIdentityInline identity={savedTarget?.nameIdentity} fallback={savedTarget?.name || pending.payload.targetAgentAdminId} /></Fact><Fact k="原分配原因">{pending.payload.reason}</Fact><Fact k="原名单">{pending.payload.customers.length} 位</Fact></Facts><Fold title="原名单与命令" summary="保留原对象与版本"><p data-mono>{pending.key}</p><Table label="原分配名单"><thead><Tr><Th>客户</Th><Th>原版本</Th></Tr></thead><tbody>{pending.payload.customers.map(c => <Tr key={c.id}><Td>{m1CustomerCode(c.id)}</Td><Td>{c.expectedVersion}</Td></Tr>)}</tbody></Table></Fold>{error && <Notice tone="danger">{error}</Notice>}</Panel>; }
  if (!readableScope) return <Panel title="待分配"><BlockState state="empty" title={groupId === undefined ? "当前没有可管理的客服组，请先在组管理中建立或接管组。" : "所选组不在当前授权范围，请重新选择。"} />{groupId !== undefined && <div className="m1-pool-back"><Button size="sm" disabled={Boolean(pending)} onClick={() => setGroupId(undefined)}>返回授权范围</Button></div>}</Panel>;
  return <section className="m1-pool" aria-label="待绑定客户池">
    <Panel title="待分配" sub={pool ? `共 ${pool.total} 位 · ${businessZone().label}` : "尚未读取"} explain="明确选择客户后分配，最多 100 位。忙碌或离线不会自动改派。未选客户及已有团队成员保持原归属。">
      {failedReason !== null && <Notice tone="warn">原分配没有成功，理由已保留；请按最新资料重新选择并预览。</Notice>}
      {scope.mode === "ALL" && isSuper && adminId && routeCommands.list().some(row => row.actorId === adminId) && <Notice tone="warn" action={<Button size="sm" onClick={() => setRouteItem(routeCommands.list().find(row => row.actorId === adminId)!.item)}>查询原操作</Button>}>有一次组范围调整结果未知。</Notice>}
      {adminId && hasPendingRandomAssignment(adminId) && <Notice tone="warn" action={<Button size="sm" onClick={() => setRandomCustomers([])}>查询上次随机分配结果</Button>}>上次随机分配结果未知，不能另发分配。</Notice>}
      <FilterBar onSubmit={() => { setPage(1); setKeyword(keywordInput.trim()); }} onClear={() => { setKeywordInput(""); setKeyword(""); setReasonFilter(""); setPage(1); }} canClear={Boolean(keyword || reasonFilter)} action={<Button type="submit">搜索</Button>}>
        <FilterField label="分配范围"><Select aria-label="选择客服组" value={String(groupId ?? "")} disabled={saving || Boolean(randomCustomers)} onChange={value => {
          if (value === String(groupId ?? "")) return;
          setLoading(true); setAgentsLoading(true); setError(""); setAgentsError("");
          setGroupId(value ? Number(value) : undefined); setPage(1); setAgentPage(1); setPool(null); setAgents(null); setSelected(new Map()); setStaleIds(new Set()); setTarget(null); setAssignmentReason(""); setFailedReason(null); setConfirm(false); }} options={[{ value: "", label: scope.mode === "ALL" ? "全部授权组及未分组客户" : "全部主管管理组" }, ...scope.groups.map(group => ({ value: group.id, label: group.name }))]} /></FilterField>
        <FilterField label="客户" grow><Input aria-label="搜索客户名称或编码" value={keywordInput} onChange={event => setKeywordInput(event.target.value)} placeholder="客户名称或编码" /></FilterField>
        <FilterField label="入池原因"><Select aria-label="筛选入池原因" value={reasonFilter} onChange={value => { setPage(1); setReasonFilter(value as SupportPoolReason | ""); }} options={[{ value: "", label: "全部入池原因" }, ...Object.entries(POOL_REASONS).map(([value, label]) => ({ value, label }))]} /></FilterField>
      </FilterBar>
      {scopeError && <Notice tone="warn" title={pool && lastPool.current ? m1Stale(lastPool.current.at) : undefined} action={<Button size="sm" onClick={() => setScopeReload(n => n + 1)}>重试</Button>}>{scopeError}</Notice>}
      {agentsError && !confirm && <Notice tone="warn" action={<Button size="sm" onClick={() => setAgentsReload(n => n + 1)}>重试</Button>}>专属客服列表不可用。</Notice>}
      {error && pool && lastPool.current && <Notice tone="warn" title={m1Stale(lastPool.current.at)} action={<Button size="sm" onClick={() => setReload(n => n + 1)}>重试</Button>}>{error}</Notice>}
      {error && !pool && <BlockState state="error" title="待分配客户加载失败" detail={error} onRetry={pending ? undefined : () => setReload((n) => n + 1)} />}
      {pending && <Notice tone="warn" action={<Button type="button" size="sm" onClick={() => setConfirm(true)}>继续确认上次分配</Button>}>上次分配结果未知，原客户范围已锁定。</Notice>}
      {loading && !pool && <BlockState state="loading" title="正在加载待分配客户…" />}
      {pool && <>
        {records.length === 0 ? <BlockState state="empty" title={keyword || reasonFilter || groupId !== undefined ? "当前筛选下没有待分配客户，可调整或清除筛选。" : "当前没有待分配客户。"} /> : <Table label="待分配客户" className="m1-pool-table"><colgroup><col /><col /><col /><col /><col /><col /></colgroup><thead><Tr><Th control><Checkbox checked={wholePageSelected} indeterminate={visibleSelected > 0 && !wholePageSelected} disabled={!hasWrite || hasPendingRandomAssignment(adminId ?? 0)} onChange={toggleVisible} aria-label="选择或取消当前页客户" /></Th><Th>客户</Th><Th>入池原因</Th><Th>等待起点</Th><Th>客户留言</Th><Th sticky="end">操作</Th></Tr></thead><tbody>{records.map(item => <Tr key={item.customerId} selected={selected.has(item.customerId)}>
          <Td><Checkbox checked={selected.has(item.customerId)} disabled={!hasWrite || hasPendingRandomAssignment(adminId ?? 0)} onChange={() => toggle(item)} aria-label={`选择客户 ${item.customerNo || item.customerId}`} /></Td>
          {/* 昵称和用户编码两行是同一个入口，点开入池详情；悬停和键盘聚焦看手机号（同 customer-cell 的用户格）。没有昵称时编码只写一次。 */}
          <Td>{(() => {
            const nick = operatorNicknameText(item.displayName || "");
            const phone = customerPhoneDisplay(item, phoneAccess);
            const code = m1CustomerCode(item.customerId);
            const phoneText = phone ? <>手机号 <span className="m-user-code">{phone}</span></>
              : Object.hasOwn(item, "phoneMasked") && Object.hasOwn(item, "phoneFull") ? "没有可显示的手机号" : undefined;
            const face = <button type="button" className="m1-pool-customer" onClick={() => setPoolDetail(item)}>
              <span className="m1-pool-customer-main">{nick || code}</span>
              {nick && <span className="rd-note m-user-code">{code}</span>}
              {phone && <span className="rd-sr-only">，手机号 {phone}</span>}
            </button>;
            return phoneText ? <IconTip label={<span className="cust-tip">{nick && <span className="cust-tip-nick">{nick}</span>}<span>{phoneText}</span></span>}>{face}</IconTip> : face;
          })()}</Td>
          <Td><span title={POOL_REASONS[item.reason]}>{POOL_REASONS[item.reason]}</span><span className="rd-note">{item.autoEligible == null ? "自动资格未知" : item.autoEligible ? "可自动重试" : "需主管处理"}</span></Td>
          <Td><span className="sa-nowrap"><ListTime value={item.waitingSince || item.enteredAt} /></span><span className="rd-note">{item.waitingSince ? "客户留言后等待" : "进入待分配池"}</span></Td>
          <Td>{item.pendingMessageCount == null ? "—" : item.pendingMessageCount ? `${item.pendingMessageCount} 条未回复` : <span className="rd-weak">无</span>}<span className="rd-note" title={item.lastMessagePreview || undefined} data-user-content>{item.lastMessagePreview || ""}</span></Td>
          <Td sticky="end"><div className="m1-row-actions">{hasWrite && <Button size="sm" disabledReason={assignBlock} onClick={() => openFor(item)}>分配此客户</Button>}<MoreMenu label="客户池更多操作" items={[{ key: "detail", label: "入池详情", onSelect: () => setPoolDetail(item) }, ...(scope.mode === "ALL" && isSuper && hasWrite ? [{ key: "route", label: "调整组范围", disabledReason: poolBlock || (item.routeState === "UNKNOWN" ? "这位客户的分组没读到，暂时不能调整" : undefined), onSelect: () => { if (!poolBlock) setRouteItem(item); } }] : [])]} /></div></Td>
        </Tr>)}</tbody></Table>}
        {selected.size > 0 && hasWrite && <BatchBar summary={`已选择 ${selected.size} 位${staleSelection ? ` · ${staleSelection}` : ""}`} hint="跨页与搜索保留选择，换组清除；一次最多 100 位。"><Button disabledReason={assignBlock || staleSelection} disabled={selected.size > 100} onClick={() => openFor()}>批量分配已选 {selected.size} 位</Button><Button variant="ghost" onClick={() => { setSelected(new Map()); setStaleIds(new Set()); }}>清空选择</Button><Button disabledReason={poolBlock || staleSelection} disabled={selected.size > 100 || hasPendingRandomAssignment(adminId ?? 0)} onClick={() => { if (!poolBlock) setRandomCustomers([...selected.values()]); }}>预览已选客户随机分配</Button></BatchBar>}
      </>}
      {poolPager && <Pager label="待分配客户" {...poolPager} sizes={poolSize.sizes} loading={loading || Boolean(pending)}
          onPage={setPage} onPageSize={poolSize.onPageSize} />}
    </Panel>
    {poolDetail && <Drawer open title="入池详情" sub={operatorNicknameText(poolDetail.displayName || "") || poolDetail.customerNo || poolDetail.customerId} onClose={() => setPoolDetail(null)} footer={<div className="m1-drawer-actions"><Button onClick={() => setPoolDetail(null)}>返回</Button>{poolDetail.pendingMessageCount ? <Button onClick={() => { window.location.href = `/service/sessions?customerId=${encodeURIComponent(poolDetail.customerId)}`; }}>查看会话记录</Button> : null}{hasWrite && <Button variant="primary" disabledReason={assignBlock} onClick={() => { if (assignBlock) return; openFor(poolDetail); setPoolDetail(null); }}>分配此客户</Button>}</div>}>
      <Facts><Fact k="用户编码"><span data-mono="">{m1CustomerCode(poolDetail.customerId)}</span></Fact><Fact k="手机号"><CustomerPhone row={poolDetail} /></Fact><Fact k="入池原因">{POOL_REASONS[poolDetail.reason]}</Fact><Fact k="自动分配资格">{poolDetail.autoEligible == null ? "未知" : poolDetail.autoEligible ? "当前可自动重试" : "需主管处理"}</Fact><Fact k="已尝试">{poolDetail.attempts == null ? "—" : `${poolDetail.attempts} 次`}</Fact><Fact k="最近尝试">{poolDetail.lastAttemptAt ? `${formatBusinessTimeCompact(poolDetail.lastAttemptAt, "时间待核验")}（北京时间）` : <span className="rd-weak">无</span>}</Fact><Fact k="最近尝试状态">{{ ASSIGNED: "已分配", WAITING_CANDIDATE: "等待合格候选，将按规则重试", PAUSED: "已暂停，需核对分配模式", NONE: "历史记录需明确处理" }[poolDetail.autoAttemptState || ""] || "未知"}</Fact><Fact k="最近结果">{{ NO_CANDIDATE: "无合格候选", ASSIGNED: "已成功分配", SUPERVISOR_MODE: "当前由主管处理" }[poolDetail.lastOutcome || ""] || (poolDetail.lastOutcome ? "需刷新资料后核对" : <span className="rd-weak">无</span>)}</Fact><Fact k="客户留言">{poolDetail.lastMessagePreview ? <span data-user-content>{poolDetail.lastMessagePreview}</span> : <span className="rd-weak">无</span>}</Fact></Facts><Fold title="技术信息" summary="客户、路由与池版本"><Facts><Fact k="系统编号">{poolDetail.customerId}</Fact><Fact k="池版本">{poolDetail.version}</Fact><Fact k="路由版本">{poolDetail.routeVersion ?? "—"}</Fact></Facts></Fold>
    </Drawer>}
    {randomCustomers&&<SupportRandomAssignment customers={randomCustomers} canWrite={hasWrite} writeBlock={poolBlock} onClose={()=>setRandomCustomers(null)} onDone={()=>{setSelected(new Map());setReload(n=>n+1);window.dispatchEvent(new Event("support-todo-changed"));}}/>}
    {routeItem && scope.mode === "ALL" && isSuper && <PoolRouteModal item={routeItem} groups={scope.groups} onClose={() => setRouteItem(null)} onDone={applied => {
      setRouteItem(null); setPool(null); setSelected(new Map()); setTarget(null); setReload(n => n + 1);
      if (applied) toast("原组范围调整已生效。", "success");
    }} />}
    {confirm && <Modal title="确认分配客户" icon={Users} wide busy={saving} onClose={() => { if (!saving) setConfirm(false); }} footer={<><Button type="button" size="sm" disabled={saving} onClick={() => setConfirm(false)}>返回</Button><Button type="button" variant="primary" disabled={saving} disabledReason={pending ? "先查询原操作" : !canSubmit ? "请选择有效专属客服并填写 8–200 字原因" : undefined} onClick={() => void assign()}>{saving ? "分配中…" : pending ? "等待原命令结果" : `确认分配 ${assignmentCustomers.length} 位`}</Button></>}>
      <div className="m1-command-form">
      <section className="m1-assign-customers" aria-label="本次分配的客户"><h3>本次分配 <b>{assignmentCustomers.length}</b> 位客户</h3><ul>{assignmentCustomers.map((item) => <li key={item.customerId}><span data-mono>{m1CustomerCode(item.customerId)}</span><span>{POOL_REASONS[item.reason]}</span></li>)}</ul><p className="rd-note">只分配下列选中的客户，其他客户不变。之后这些客户邀请的新用户会跟随同一位专属客服。</p></section>
      {staleIds.size > 0 && <Notice tone="warn" action={<Button type="button" size="sm" onClick={() => setReload((n) => n + 1)}>刷新本页预览</Button>}>{staleIds.size} 位已选客户的资料变了，需要刷新。已选的还在，刷新本页或取消这些客户后再确认。</Notice>}
      <Field label="接待专属客服" required><Select aria-label="选择接待专属客服" value={String(target?.adminId ?? "")} disabled={agentsLoading || Boolean(pending) || saving} onChange={value => setTarget(candidates.find(agent => agent.adminId === Number(value)) ?? null)} options={[{ value: "", label: "请选择专属客服" }, ...displayedCandidates.map(agent => ({ value: String(agent.adminId), label: `${adminIdentityFullText(agent.nameIdentity, agent.name)}${agent.busy ? " · 忙碌" : ""}` }))]} /></Field>
      {agentsLoading && <p className="rd-note" role="status">正在加载专属客服…</p>}
      {agentsError && <Notice tone="danger" action={<Button type="button" size="sm" onClick={() => setAgentsReload((n) => n + 1)}>重试</Button>}>专属客服列表不可用。</Notice>}
      {!agentsLoading && !agentsError && candidates.length === 0 && <Notice tone="warn">本页没有可分配的专属客服，请翻页或先配置专属客服资格。</Notice>}
      {agentPager && agentPager.total > 0 && <nav className="rd-pager m1-group-pager m1-inline-pager" aria-label="专属客服分页"><span className="rd-pager-range">第 {agentPager.page} / {Math.max(1, Math.ceil(agentPager.total / agentPager.size))} 页 · 共 {fmtNum(agentPager.total)} 条</span><div className="rd-pager-tools"><span className="rd-pager-size"><Select aria-label="专属客服每页条数" value={String(agentPager.size)} disabled={agentsLoading || Boolean(pending)} onChange={value => agentSize.onPageSize(Number(value))} options={agentSize.sizes.map(size => ({ value: String(size), label: `${size} 条/页` }))} /></span><Button type="button" size="sm" disabled={agentsLoading || agentPage <= 1 || Boolean(pending)} onClick={() => setAgentPage((n) => n - 1)}>上一页专属客服</Button><Button type="button" size="sm" disabled={agentsLoading || agentPage >= Math.ceil(agentPager.total / agentPager.size) || Boolean(pending)} onClick={() => setAgentPage((n) => n + 1)}>下一页专属客服</Button></div></nav>}
      {target && <Facts><Fact k="目标专属客服"><AdminIdentityInline identity={target.nameIdentity} fallback={target.name} /></Fact><Fact k="已绑定客户">{target.assignedUserCount} 人</Fact><Fact k="当前会话负载">{target.currentActiveSessions ?? "—"}</Fact><Fact k="同时接待上限">{target.maxConcurrent ?? "不限"}</Fact></Facts>}
      {target && agents && !agentsLoading && !agentsError && !targetFresh && <Notice tone="danger">已选专属客服不在当前有效名单或资料已变化，请返回相应页重新选择。</Notice>}
      {target && <p className="rd-note">专属客服当前{target.busy ? "忙碌" : "可接待"}；忙碌或离线不会自动改派。绑定人数没有额外上限。</p>}
      <Field label="分配原因" required help={reasonLeft && !reasonOk ? undefined : "请填写 8–200 字，将记入操作记录。"} error={reasonLeft && !reasonOk ? "请填写 8–200 字的分配原因。" : undefined}>{control => <Textarea {...control} value={assignmentReason} maxLength={200} disabled={saving || Boolean(pending)} count={`${assignmentReason.trim().length}/200`} onBlur={() => setReasonLeft(true)} onChange={event => setAssignmentReason(event.target.value)} placeholder="说明本次分配的原因" />}</Field>
      {pending && <Notice tone="warn" action={<Button type="button" size="sm" disabled={saving} onClick={() => void checkPending()}>查询原操作</Button>}>上次提交结果未知；客户范围和目标专属客服已锁定。</Notice>}
      {(assignmentError || error) && <Notice tone="danger">{assignmentError || error}</Notice>}
      </div>
    </Modal>}
  </section>;
}
