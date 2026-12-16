"use client";
import { permName } from "@/lib/admin/rbac-labels";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { Ban, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Clock3, EyeOff, FolderTree, History, Hourglass, LayoutList, Minus, PanelLeft, Pencil, Plus, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import {
  fetchA7MenusOverview,
  type A7MenuOverview,
  type A7MenuTreeNode,
  type A7MenuCreateInput,
  type A7MenuUpdateInput,
} from "@/lib/admin/a7-client";
import { updatePageTabRecord, usePageTabRecord } from "@/lib/nav/page-tab-record";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { OperationConfirmModal, useToast, type OperatorBriefKind } from "@/app/components/domain-views/design-kit";
import "../a-domain.css";
import { PlatformMutationReadbackError } from "@/lib/admin/platform-contracts";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { a7Recovery, a7RequiresSuperAdmin, useRbacCommands, type A7Original, type RbacCommand } from "@/lib/admin/a6a7-mutations";
import { rebaseRecoveryFields, recoveryQueryConclusion, sendRecoveredDraft } from "@/lib/admin/abe-recovery-access";
import { isRetryExpired } from "@/lib/admin/pending-mutation-store";
import { canInvestigateECommand, eCommandResult, eCommandSettled } from "@/lib/admin/e-command-investigation";
import { FundClosureModal } from "../fund-command-check";
import { eCommandClosureRequests } from "@/lib/admin/e-command-investigation";
import { TechInfo, pendingReplayReason, receiptFact } from "../recovery-panel";
import { rbacClosureConclusions, rbacPendingConfirmation, rbacRecoveryView, rbacSettledText, type RbacOutcome } from "./rbac-recovery";
import { useRecoveryDraftDiscard } from "../recovery-draft-discard";
import { useVerifiedRelease, VerifiedReleaseButton } from "../verified-release";
import { businessClock, businessZone } from "@/lib/admin/business-time";
import { H6_PERMISSIONS } from "@/lib/admin/h6-contract";
import { CONSOLE_NAV, menuCodeForPage, resolveVisibleDomains, type EffectiveMenuNode, type NavDomain } from "@/lib/nav/console-nav";
import { useReach } from "@/lib/nav/use-reach";
import {
  ListTime,
  BlockState, Button, Change, Conclusion, Decision, Drawer, Explain, Fact, Facts, Field, FieldWarning, Input, Notice, NumberInput,
  PageHeader, Panel, RdPage, SearchSelect, Segments, Select, StatusTag,
} from "@/app/components/rd";

type FormMode = ({ kind: "create"; parent?: A7MenuTreeNode } | { kind: "update"; node: A7MenuTreeNode }) & {
  draft?: { record: RbacCommand; values: MenuFormValues };
} | null;
type ConfirmReq = {
  briefKind: OperatorBriefKind;
  /** 记进操作记录的名字，和改版前一样。 */
  action: ReactNode;
  title: ReactNode;
  detail: ReactNode;
  effect: ReactNode;
  confirmLabel: string;
  confirmTone?: "primary" | "danger";
  statedBrief: { impact: string; check: string };
  facts: ReactNode;
  content?: ReactNode;
  blockedReason?: string;
  initialReason?: string;
  run: (reason: string) => Promise<void>;
  getRecord: () => RbacCommand | undefined;
};

const directTag = () => <StatusTag tone="progress" filled explain="填写理由并确认后立即生效，不走审批，保留操作记录。">立即生效</StatusTag>;
const ROUTE_HELP = "后台页面的地址，要和已上线页面的地址一模一样，比如 /platform/roles。对不上时这个菜单不会出现在左侧导航里；这里不会生成新页面。";
const ICON_HELP = "导航图标是固定的，改这里不会换。";
const PAGE_PICK_HELP = "只能选已上线的页面，这里不会生成新页面。";

/** 已上线的页面：和左侧导航、导航预览同一份登记（CONSOLE_NAV），二级菜单的地址只能从这里选（PCN-13）。 */
const ONLINE_PAGES = new Map(CONSOLE_NAV.flatMap((domain) => domain.l2.map((item) => [item.path, { domain, item }] as const)));
const onlinePageText = (path: string) => {
  const page = ONLINE_PAGES.get(path);
  return page ? `${page.item.name} · ${path}` : path;
};

function submenuRouteProblem(path: string, parentCode: string | undefined, menuCode: string, originalPath?: string) {
  if (path === originalPath) return;
  const page = ONLINE_PAGES.get(path);
  if (!page) return { kind: "unlisted", message: path ? "这个地址没有上线，请改选一个已上线的页面。" : "请选择一个已上线的页面。" } as const;
  if (page.domain.code !== parentCode) return { kind: "mismatch", message: `这个页面在「${page.domain.name}」下，和上一级对不上。` } as const;
  if (menuCodeForPage(page.item.id) !== menuCode) return { kind: "mismatch", message: `这个页面的菜单标识应填 ${menuCodeForPage(page.item.id)}。` } as const;
}

function menuReferenceProblem(node: A7MenuTreeNode) {
  if (node.activePermissionCount !== undefined && node.activePermissionCount > 0) return "MENU_NODE_HAS_PERMISSIONS";
  if (node.roleBindingCount !== undefined && node.roleBindingCount > 0) return "MENU_NODE_HAS_ROLE_BINDINGS";
}

/** 后端给了引用计数时，写清是哪几种引用挡住了删除或停用。只改文字，拦不拦照 menuReferenceProblem。 */
function referenceBlockText(node: A7MenuTreeNode, verb: "删除" | "停用") {
  const parts = [
    node.roleBindingCount ? `${node.roleBindingCount} 个角色勾了它` : "",
    node.activePermissionCount ? `挂着 ${node.activePermissionCount} 项启用的权限` : "",
  ].filter(Boolean);
  return parts.length ? `${parts.join("、")}，不能${verb}` : undefined;
}
const ROLE_COUNT_EXPLAIN = "勾了这个菜单的角色数，包括已停用的角色；不等于能看到它的账号数。";
const PERM_COUNT_EXPLAIN = "挂在这个菜单下、启用中的权限条数。权限清单里没有改所属菜单的入口。";

/**
 * 菜单在不在左侧导航里显示。用侧栏同一个函数 resolveVisibleDomains 算：拿全部启用的节点当作一个拥有全部菜单的账号，
 * 只有登记在导航里的页面、地址和所属一级菜单都对上才显示。只改显示，不发请求。
 */
function navPreview(tree: readonly A7MenuTreeNode[]) {
  const nodes: EffectiveMenuNode[] = [];
  const codes: string[] = [];
  for (const root of tree) {
    if (root.status !== 1) continue;
    codes.push(root.menuCode);
    nodes.push({ menuCode: root.menuCode, menuName: root.menuNameZh || root.menuName, routePath: root.routePath, parentCode: null, sortOrder: root.sortOrder });
    for (const child of root.children) {
      if (child.status !== 1) continue;
      codes.push(child.menuCode);
      nodes.push({ menuCode: child.menuCode, menuName: child.menuNameZh || child.menuName, routePath: child.routePath, parentCode: root.menuCode, sortOrder: child.sortOrder });
    }
  }
  // 预览模拟拥有全部菜单和对应读取权限的账号。
  const domains = resolveVisibleDomains({ role: "super", menuCodes: codes, menuNodes: nodes,
    authorities: ["service_m1_read", "overview_b5_read", "bi_l5_read", "finance_d1_read", "finance_d2_read", "finance_d5_read", "finance_d7_read", H6_PERMISSIONS.read, "content_i9_read"],
  });
  const shownPages = new Set<string>();
  const shownDomains = new Set<string>();
  for (const domain of domains) {
    shownDomains.add(domain.code);
    for (const item of domain.l2) shownPages.add(`${domain.code}/${menuCodeForPage(item.id)}`);
  }
  return { domains, shownPages, shownDomains };
}

type NavState = { shown: true } | { shown: false; reason: string };

function navStateOf(node: A7MenuTreeNode, parent: A7MenuTreeNode | undefined, preview: ReturnType<typeof navPreview>): NavState {
  if (node.status !== 1) return { shown: false, reason: "已停用" };
  if (parent && parent.status !== 1) return { shown: false, reason: "上一级已停用" };
  if (!parent) {
    if (preview.shownDomains.has(node.menuCode)) return { shown: true };
    const registered = CONSOLE_NAV.some((domain) => domain.code === node.menuCode);
    return { shown: false, reason: registered ? "下面没有能显示的页面" : "不是导航里登记的一级菜单" };
  }
  if (preview.shownPages.has(`${parent.menuCode}/${node.menuCode}`)) return { shown: true };
  const registered = CONSOLE_NAV.find((domain) => domain.code === parent.menuCode)?.l2.find((item) => menuCodeForPage(item.id) === node.menuCode);
  if (!registered) return { shown: false, reason: "不是导航里登记的页面" };
  if (registered.path !== node.routePath) return { shown: false, reason: `地址没对上已上线的页面 ${registered.path}` };
  return { shown: false, reason: "导航里不显示" };
}

/** A7 菜单管理：左边菜单树，右边选中节点的详情和动作，下面是左侧导航的预览。写操作都直接执行，要填理由。 */
export default function A7Menus() {
  const [, setToast] = useToast();
  const verifiedRelease = useVerifiedRelease(setToast);
  const discardRecovery = useRecoveryDraftDiscard();
  const operator = useAdminAuth((s) => s.operator || s.session?.operator || s.session?.username || "");
  const role = useAdminAuth((s) => s.session?.role ?? s.role);
  const authorities = useAdminAuth((s) => s.session?.authorities ?? []);
  const isSuperAdmin = role === "super" || role === "superadmin";
  const hasWriteAuthority = authorities.includes("platform_a7_write");
  const canWrite = isSuperAdmin || hasWriteAuthority;
  const hasWriteForRecord = (record: RbacCommand) => hasWriteAuthority && (isSuperAdmin || !a7RequiresSuperAdmin(record.original));
  const writeForbidden = displayAdminError(new Error("RBAC_RECOVERY_FORBIDDEN"));
  const replayUnavailable = displayAdminError(new Error("RBAC_RECOVERY_REPLAY_UNAVAILABLE"));
  const unknownMessage = displayAdminError(new Error("A7_MUTATION_OUTCOME_UNKNOWN"));
  const canClose = canInvestigateECommand("platform_a7_read");
  const actorId = useAdminAuth((s) => s.session?.adminId);
  const commands = useRbacCommands("a7", actorId);
  useSyncExternalStore(a7Recovery.subscribe, a7Recovery.getRevision, () => 0);
  const [overview, setOverview] = useState<A7MenuOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const expandedIds = usePageTabRecord(({ account }) => account && account.adminId === actorId
    ? account.entries.find(entry => entry.key === "/platform/menus")?.expandedMenuIds : undefined);
  const expanded = useMemo(() => new Set(expandedIds), [expandedIds]);
  const setExpanded = (ids: Set<number>) => {
    if (actorId === undefined) return;
    updatePageTabRecord(actorId, entries => entries.map(entry => entry.key === "/platform/menus"
      ? { ...entry, expandedMenuIds: [...ids] } : entry));
  };
  const [mode, setMode] = useState<FormMode>(null);
  const [confirmReq, setConfirmReq] = useState<ConfirmReq | null>(null);
  /** 查询原操作后记录还保留时，这一行写查到了什么；重试或解除后不再用。 */
  const [outcomes, setOutcomes] = useState<Record<string, RbacOutcome>>({});
  const [closing, setClosing] = useState<RbacCommand | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const freshOverview = useRef<A7MenuOverview | null>(null);
  const busy = useRef(false);
  const reach = useReach();

  const refresh = useCallback(async (quiet = false) => {
    freshOverview.current = null;
    if (!quiet) setLoading(true);
    setLoadError(null);
    try {
      const next = await fetchA7MenusOverview();
      freshOverview.current = next;
      setOverview(next);
      return next;
    } catch (err) {
      const message = displayAdminReadError(err);
      setOverview(null);
      setLoadError(message);
      setToast(message.startsWith("操作未完成") ? "菜单列表没读到，请重试。" : message);
      return null;
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [setToast]);

  useEffect(() => { void refresh(); }, [refresh]);
  const [readAt, setReadAt] = useState<number | null>(null);
  useEffect(() => { if (overview) setReadAt(Date.now()); }, [overview]);

  const toggleExpand = (id: number) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpanded(next);
  };

  const tree = useMemo(() => overview?.tree ?? [], [overview]);
  const preview = useMemo(() => navPreview(tree), [tree]);
  const index = useMemo(() => {
    const byId = new Map<number, { node: A7MenuTreeNode; parent?: A7MenuTreeNode }>();
    for (const root of tree) {
      byId.set(root.id, { node: root });
      for (const child of root.children) byId.set(child.id, { node: child, parent: root });
    }
    return byId;
  }, [tree]);
  const selected = selectedId == null ? null : index.get(selectedId) ?? null;
  const all = [...index.values()];
  const stoppedCount = all.filter(({ node }) => node.status !== 1).length;
  const hidden = all.filter(({ node, parent }) => node.status === 1 && (!parent || parent.status === 1) && !navStateOf(node, parent, preview).shown);
  const parents = tree.filter((node) => node.children.length > 0).map((node) => node.id);
  const allOpen = parents.length > 0 && parents.every((id) => expanded.has(id));

  const pick = (node: A7MenuTreeNode) => {
    setSelectedId(node.id);
    requestAnimationFrame(() => document.getElementById("a7-node-detail")?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  };

  const requireActor = (original?: A7Original) => {
    const auth = useAdminAuth.getState(), session = auth.session;
    if (!auth.isAuthenticated || auth.logoutPending || auth.logoutUnknown || !session || session.adminId !== actorId || session.passwordChangeRequired) throw new Error("RBAC_SESSION_CHANGED");
    const isSuper = session.role === "super" || session.role === "superadmin";
    if (original && (!session.authorities.includes("platform_a7_write") || (a7RequiresSuperAdmin(original) && !isSuper))) throw new Error("RBAC_OPERATION_FORBIDDEN");
  };
  const requireNew = (original: A7Original) => {
    requireActor(original);
    const current = freshOverview.current;
    if (busy.current || !current) throw new Error("RBAC_FRESH_READ_REQUIRED");
    if (commands.blocked(original)) throw new Error("RBAC_ORIGINAL_UNRESOLVED");
    if (original.kind === "a7-create") {
      if (original.input.parentCode && !current.tree.some(node => node.menuCode === original.input.parentCode && node.parentId === null && node.status === 1)) throw new Error("PARENT_MENU_NOT_FOUND");
      return;
    }
    const node = current.tree.flatMap(root => [root, ...root.children]).find(node => node.id === original.node.id);
    if (!node || node.version !== original.node.version) throw new Error("MENU_VERSION_STALE");
    if (original.kind === "a7-delete") {
      if (node.children.length > 0) throw new Error("MENU_NODE_HAS_CHILDREN");
    } else if (original.input.status === 0 && node.children.some(child => child.status === 1)) throw new Error("MENU_NODE_HAS_ACTIVE_CHILDREN");
    else if (original.input.status === 1 && node.parentId !== null && !current.tree.some(root => root.id === node.parentId && root.status === 1)) throw new Error("PARENT_MENU_NOT_ACTIVE");
    if (original.kind === "a7-delete" || original.input.status === 0) {
      const problem = menuReferenceProblem(node);
      if (problem) throw new Error(problem);
    }
  };
  const settleOriginal = (record: RbacCommand, notExecuted: boolean) => {
    freshOverview.current = null;
    setConfirmReq(null); setMode(null);
    if (notExecuted) commands.preserveDraft(record);
    else commands.forget(record);
  };
  const queryOriginal = async (record: RbacCommand) => {
    requireActor();
    const result = await a7Recovery.query(record, async (original) => {
      const state = await commands.queryReceipt(original).catch(() => "ERROR" as const);
      requireActor();
      // UNKNOWN also covers governed nonexecution; expired failures need server-owned rollback proof.
      const receipt = state === "REJECTED" || state === "UNKNOWN" || state === "FAILED" && isRetryExpired(original)
        ? await commands.queryInvestigation(original).catch(() => undefined) : undefined;
      return { state, receipt, conclusion: recoveryQueryConclusion(state) };
    });
    if (!result) return;
    requireActor();
    const { state, receipt } = result;
    const concluded = !!receipt && eCommandSettled(receipt);
    const notExecuted = state === "NOT_EXECUTED" || state === "FAILED" && !receipt
      || concluded && eCommandResult(receipt!) !== "SUCCEEDED";
    const settled = !commands.saved(record.commandKey)?.replayRejection && (state === "SUCCEEDED" || notExecuted || concluded);
    if (settled) settleOriginal(record, notExecuted);
    else setOutcomes(all => ({ ...all, [record.commandKey]: { state, receipt } }));
    if (!await refresh()) throw new Error("RBAC_FRESH_READ_REQUIRED");
    requireActor();
    if (settled) setToast(concluded ? rbacSettledText(receipt!) : state === "SUCCEEDED" ? record.original.kind === "a7-delete" ? "查到原结果：已删除。" : "查到原结果：已保存。"
      : "查到原结果：没有执行，记录已解除。");
  };
  const openOperation = (original: A7Original, view: Omit<ConfirmReq, "run" | "getRecord">, recovery?: RbacCommand, rechecked = false, draft?: RbacCommand) => {
    let blockedReason = view.blockedReason;
    try {
      if (recovery) {
        requireActor(original);
        const reason = pendingReplayReason(a7Recovery.state(recovery), replayUnavailable);
        if (reason) throw new Error(reason);
      } else requireNew(original);
    } catch (error) { if (!rechecked) { setToast(displayAdminError(error)); return; } blockedReason = displayAdminError(error); }
    let saved = recovery;
    let stale = false;
    const getRecord = () => saved ? commands.saved(saved.commandKey) : undefined;
    const rereadBaseline = async () => {
      const latest = await refresh(true);
      if (!latest || original.kind === "a7-create") throw new Error("RBAC_FRESH_READ_REQUIRED");
      const node = latest.tree.flatMap(root => [root, ...root.children]).find(node => node.id === original.node.id);
      if (!node) {
        setConfirmReq(current => current && { ...current, blockedReason: displayAdminError(new Error("MENU_NODE_NOT_FOUND")) });
        return;
      }
      const parent = latest.tree.find(root => root.id === node.parentId);
      busy.current = false;
      if (original.kind === "a7-delete") openDelete(node, parent, undefined, true, draft);
      else {
        setMode(current => current?.kind === "update" ? { ...current, node } : current);
        const [, action, detail, view] = menuFormConfirmation({ kind: "update", node }, latest.tree, {
          menuCode: node.menuCode, menuName: original.input.menuNameZh ?? original.input.menuName ?? "", parentCode: parent?.menuCode ?? "",
          routePath: original.input.routePath ?? "", icon: original.input.icon ?? "", sortOrder: original.input.sortOrder ?? node.sortOrder, status: original.input.status ?? node.status,
        });
        openOperation({ ...original, node, parent, input: { ...original.input, expectedVersion: node.version } }, { briefKind: "config", action, detail, ...view }, undefined, true, draft);
      }
    };
    setConfirmReq({ ...view, blockedReason, initialReason: draft?.reason, getRecord, run: async (reason) => {
      try {
        requireActor(original);
        if (stale) { await rereadBaseline(); throw new Error("RBAC_CONFLICT_RECHECK_REQUIRED"); }
        if (saved && !getRecord()) throw new Error("RBAC_ORIGINAL_REOPEN_REQUIRED");
        const retry = !!saved;
        if (saved) { const key = saved.commandKey; setOutcomes(all => { const next = { ...all }; delete next[key]; return next; }); }
        if (!saved) {
          requireNew(original);
          saved = commands.capture(original, reason, operator, String(view.action), original.kind === "a7-create" ? original.input.menuCode : original.node.menuCode);
        }
        if (busy.current) throw new Error("RBAC_OPERATION_BUSY");
        busy.current = true;
        if (retry) { freshOverview.current = null; setMode(null); }
        try {
          const record = saved;
          try {
            await sendRecoveredDraft(() => commands.send(record, retry),
              () => !!commands.saved(record.commandKey), draft && (() => commands.forget(draft)));
          }
          catch (error) {
            const current = commands.saved(saved.commandKey);
            if (!retry && !current && (error as { reasonCode?: string }).reasonCode === "MENU_VERSION_STALE") {
              stale = true; freshOverview.current = null;
              await rereadBaseline().catch(cause => setToast(displayAdminReadError(cause)));
            } else if (retry && !current) { setConfirmReq(null); setMode(null); await refresh(); }
            else if (retry && current?.replayRejection) await refresh(true);
            throw error;
          }
          requireActor();
          setConfirmReq(null); setMode(null);
          // The replay is a historical node. Close old inputs and GET the whole authoritative tree before allowing a new edit.
          if (!await refresh()) { setToast(new PlatformMutationReadbackError(new Error("RBAC_FRESH_READ_REQUIRED")).message); return; }
          setToast(original.kind === "a7-delete" ? "已删除" : "已保存");
        } finally { busy.current = false; }
      } catch (error) {
        if (!isPermissionDenied(error)) setToast(displayAdminError(error));
        throw error;
      }
      finally { if (!recovery && saved && !commands.saved(saved.commandKey)) saved = undefined; }
    } });
  };

  const openDelete = (n: A7MenuTreeNode, parent: A7MenuTreeNode | undefined, recovery?: RbacCommand, rechecked = false, draft?: RbacCommand) => {
    const name = n.menuNameZh || n.menuName;
    openOperation({ kind: "a7-delete", node: n, parent }, { briefKind: "config",
      action: `删除菜单 · ${name}`,
      title: `删除菜单「${menuNameText(n)}」`,
      detail: <>删除菜单 <b>{name}</b>（<span data-mono>{n.menuCode}</span>）。</>,
      effect: directTag(),
      confirmLabel: "确认删除",
      confirmTone: "danger",
      statedBrief: {
        impact: "确认后立即删除，左侧导航不再有这个入口；已打开的后台要刷新登录信息才更新。",
        check: "不连带删除下级、页面和角色授权。有下级菜单、挂着启用的权限，或有角色（含已停用的）勾了它时，删除会被拒绝，什么都不改。",
      },
      facts: <Facts>
        <Fact k="菜单">{menuNameText(n)} <span className="a7-code" data-mono>{n.menuCode}</span></Fact>
        <Fact k="位置">{parent ? `${menuNameText(parent)} 下的页面` : "一级菜单"}</Fact>
        {n.routePath && <Fact k="页面地址"><span data-mono>{n.routePath}</span></Fact>}
        <Fact k="下级菜单" tone={n.children.length ? "danger" : undefined}>{n.children.length ? `${n.children.length} 个，删除会被拒绝` : "无"}</Fact>
        {n.roleBindingCount !== undefined && <Fact k="勾了它的角色" tone={n.roleBindingCount ? "danger" : undefined}>{n.roleBindingCount ? `${n.roleBindingCount} 个（含已停用的），删除会被拒绝` : "无"}</Fact>}
        {n.activePermissionCount !== undefined && <Fact k="挂着的权限" tone={n.activePermissionCount ? "danger" : undefined}>{n.activePermissionCount ? `${n.activePermissionCount} 项启用的，删除会被拒绝` : "无"}</Fact>}
        {(n.roleBindingCount === undefined || n.activePermissionCount === undefined) && <Fact k="权限和角色引用">这页读不到，提交时再检查</Fact>}
      </Facts>,
      content: n.children.length ? (
        <Notice tone="danger" title={`还有 ${n.children.length} 个下级菜单`}>
          <p>不会连带删除下级，这次会被拒绝；先删除下级菜单。</p>
        </Notice>
      ) : referenceBlockText(n, "删除") ? (
        <Notice tone="danger" title={referenceBlockText(n, "删除")} />
      ) : n.roleBindingCount === undefined || n.activePermissionCount === undefined ? (
        <Notice tone="warn" title="有权限或角色引用时删不掉">
          <p>挂着启用的权限或有角色勾了它时，删除会被拒绝；角色的勾选到「角色管理」取消。</p>
        </Notice>
      ) : undefined,
    }, recovery, rechecked, draft);
  };

  const openRecoveredDraft = async (record: RbacCommand) => {
    const original = record.original;
    if (!record.verifiedNotExecuted || mode || confirmReq || busy.current
      || original.kind !== "a7-create" && original.kind !== "a7-update" && original.kind !== "a7-delete") return;
    try {
      requireActor(original);
      const latest = await refresh(true);
      requireActor(original);
      if (!latest) throw new Error("RBAC_FRESH_READ_REQUIRED");
      if (original.kind === "a7-create") {
        const input = original.input;
        const parent = latest.tree.find(node => node.menuCode === input.parentCode);
        const values = normalizeMenuForm({
          menuCode: input.menuCode, menuName: input.menuNameZh ?? input.menuName, parentCode: input.parentCode ?? "",
          routePath: input.routePath ?? "", icon: input.icon ?? "", sortOrder: input.sortOrder ?? 0, status: 1,
        });
        if (values.parentCode && submenuRouteProblem(values.routePath, values.parentCode, values.menuCode)) {
          setMode({ kind: "create", parent, draft: { record, values } });
          return;
        }
        const [, action, detail, view] = menuFormConfirmation({ kind: "create", parent }, latest.tree, values);
        openOperation({ ...original, parent }, { briefKind: "config", action, detail, ...view }, undefined, false, record);
        return;
      }
      const node = latest.tree.flatMap(root => [root, ...root.children]).find(node => node.id === original.node.id);
      if (!node) throw new Error("MENU_NODE_NOT_FOUND");
      const parent = latest.tree.find(root => root.id === node.parentId);
      setSelectedId(node.id);
      if (original.kind === "a7-delete") { openDelete(node, parent, undefined, false, record); return; }

      const fields = (menu: A7MenuTreeNode) => ({
        menuName: menu.menuNameZh || menu.menuName, routePath: menu.routePath,
        icon: menu.icon, sortOrder: menu.sortOrder, status: menu.status,
      });
      const input = original.input;
      const before = fields(original.node);
      const current = fields(node);
      const recovered = rebaseRecoveryFields(before, {
        menuName: input.menuNameZh ?? input.menuName ?? before.menuName,
        routePath: input.routePath ?? before.routePath, icon: input.icon ?? before.icon,
        sortOrder: input.sortOrder ?? before.sortOrder, status: input.status ?? before.status,
      }, current);
      const values = normalizeMenuForm({
        menuCode: node.menuCode, parentCode: parent?.menuCode ?? "", ...recovered,
      });
      if (node.parentId != null && submenuRouteProblem(values.routePath, parent?.menuCode, node.menuCode, node.routePath)) {
        setMode({ kind: "update", node, draft: { record, values } });
        return;
      }
      const [payload, action, detail, view] = menuFormConfirmation({ kind: "update", node }, latest.tree, values);
      const blockedReason = JSON.stringify(recovered) === JSON.stringify(current) ? "和当前值一样，没有改动" : undefined;
      openOperation({ kind: "a7-update", node, parent, input: payload as A7MenuUpdateInput },
        { briefKind: "config", action, detail, ...view, blockedReason }, undefined, false, record);
    } catch (error) { setToast(displayAdminError(error)); }
  };

  // 恢复区「按原操作重试」接这里：打开原操作的确认框，按原操作重发。
  const restoreOriginal = (record: RbacCommand) => {
    const original = record.original;
    if (original.kind === "a7-delete") openDelete(original.node, original.parent, record);
    else if (original.kind === "a7-create" || original.kind === "a7-update") {
      const mode: Exclude<FormMode, null> = original.kind === "a7-create" ? { kind: "create", parent: original.parent } : { kind: "update", node: original.node };
      const input = original.input;
      const [, action, detail, view] = menuFormConfirmation(mode, original.parent ? [original.parent] : [], {
        menuCode: original.kind === "a7-create" ? original.input.menuCode : original.node.menuCode,
        menuName: input.menuNameZh ?? input.menuName ?? "", parentCode: original.parent?.menuCode ?? "",
        routePath: input.routePath ?? "", icon: input.icon ?? "", sortOrder: input.sortOrder ?? 0, status: original.kind === "a7-update" ? original.input.status! : 1,
      });
      openOperation(original, { briefKind: "config", action, detail, ...view }, record);
    }
  };
  const releaseOriginal = (record: RbacCommand) => verifiedRelease.ask({
    operation: record.name, target: record.change, createdAt: record.createdAt, canReadAudit: reach("/platform/audit"),
    getSnapshot: a7Recovery.releaseSnapshot(record),
    release: () => {
      requireActor();
      const released = a7Recovery.releaseRejectedReplay(record);
      if (released) commands.sync();
      return released;
    },
  });
  const readReason = loading || !overview || loadError ? displayAdminError(new Error("RBAC_FRESH_READ_REQUIRED")) : undefined;
  const nodeReason = readReason ?? (selected && commands.blocked({ kind: "a7-delete", node: selected.node }) ? displayAdminError(new Error("RBAC_ORIGINAL_UNRESOLVED")) : undefined);
  const recoveryRecord = confirmReq?.getRecord();
  // 读不到菜单只是没读到：写操作的兜底句「操作未完成…」不放进读取失败块，保存成功后重读失败时它会和「操作已提交成功」打架。
  const readDetail = loadError?.startsWith("操作未完成") ? undefined : loadError ?? undefined;

  const counts = overview ? (
    <>{overview.domainCount} 个一级菜单、{overview.pageCount} 个页面</>
  ) : null;

  const conclusion = loading ? (
    <Conclusion state="neutral" icon={Clock3}>正在加载菜单…</Conclusion>
  ) : loadError || !overview ? (
    <Conclusion state="danger" icon={TriangleAlert} hint="点菜单树里的「重试」再读一次。">菜单列表没读到，这部分没有判断</Conclusion>
  ) : tree.length === 0 ? (
    <Conclusion state="warn" icon={TriangleAlert}>还没有菜单，左侧导航只能按系统默认目录显示</Conclusion>
  ) : (
    <Conclusion state={stoppedCount ? "warn" : "ok"} icon={stoppedCount ? TriangleAlert : CheckCircle2}
      hint={hidden.length ? `另有 ${hidden.length} 个启用的菜单对不上已上线的页面，不会出现在导航里。` : undefined}
      explain="个数包括停用的菜单，和左侧导航实际显示的页数不同。每个账号能看到哪些菜单，还取决于它的角色。">
      {counts}{stoppedCount ? `，${stoppedCount} 个已停用` : "，都在启用"}
    </Conclusion>
  );

  return (
    <RdPage className="adom a7-page">
      <PageHeader pageId="A7" title="菜单管理" summary="管左侧导航怎么分组、排序和显示。"
        meta={<span className="rd-toolbar">
          {readAt !== null && <span>{`${businessClock(readAt)} 加载（${businessZone().label}）`}<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span>}
          <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={loading} disabledReason={mode ? "先关掉正在改的菜单再刷新" : undefined} onClick={() => void refresh()}>刷新</Button>
        </span>}
        actions={isSuperAdmin ? <Button variant="primary" disabledReason={readReason} onClick={() => setMode({ kind: "create" })}><Plus size={14} aria-hidden />新建一级菜单</Button> : undefined}
        readOnly={canWrite ? undefined : `你只能查看；修改需要「${permName("platform_a7_write")}」权限`} />
      {conclusion}

      {commands.recoveryRecords.length > 0 && (
        <Notice tone="warn" title={`${commands.recoveryRecords.length} 个菜单原操作${commands.recoveryRecords.some(record => record.verifiedNotExecuted || record.replayRejection || outcomes[record.commandKey]) ? "要处理" : "结果未知"}`}>
          <ul className="a7-recovery" aria-label="结果未知的菜单原操作">
            {commands.recoveryRecords.map((record) => {
              const draft = record.verifiedNotExecuted;
              const state = a7Recovery.state(record);
              const { expired, replayBlock, replayRejection, busy: recoveryBusy } = state;
              const outcome = outcomes[record.commandKey];
              const canRetry = !replayBlock;
              const shown = rbacRecoveryView(outcome, state, canClose);
              const writeReason = hasWriteForRecord(record) ? undefined : writeForbidden;
              const conclusions = rbacClosureConclusions(outcome, expired);
              // The existing form consumes the exact requestable conclusions, including rollback candidates.
              const closable = canClose && conclusions.length > 0;
              return (
                <li key={record.commandKey}>
                  <span className="a7-recovery-name">{record.name}</span>
                  <span className="a7-recovery-change" data-mono>{record.change}</span>
                  <span className="a7-recovery-time"><ListTime value={record.createdAt} /> 提交</span>
                  {draft ? <StatusTag tone="neutral" explain={writeReason}>未执行</StatusTag>
                    : shown ? <StatusTag tone={shown.tone} explain={shown.more ?? writeReason}>{shown.label}</StatusTag> : expired
                    ? <StatusTag tone="neutral" icon={Hourglass} explain="超过 24 小时，不能再重试，仍可以查询原操作。">已过期</StatusTag>
                    : <StatusTag tone="warn" icon={CircleHelp} explain={writeReason ?? unknownMessage}>结果未知</StatusTag>}
                  <span className="a7-recovery-actions">
                    {draft ? <>
                      {!writeReason && <Button variant="ghost" disabled={!!(mode || confirmReq) || loading} onClick={() => void openRecoveredDraft(record)}>重新确认</Button>}
                      <Button variant="ghost" onClick={() => discardRecovery.ask(() => commands.forget(record))}>放弃这份草稿</Button>
                    </> : <>
                      <Button variant="ghost" onClick={() => void queryOriginal(record).catch(error => setToast(displayAdminReadError(error)))}>查询原操作</Button>
                      {closable && <Button variant="danger-outline" onClick={() => setClosing(record)}>核查结案</Button>}
                      {canRetry && <Button variant="ghost" onClick={() => restoreOriginal(record)}>按原操作重试</Button>}
                      {replayRejection && <VerifiedReleaseButton disabled={!!recoveryBusy} onClick={() => releaseOriginal(record)} />}
                    </>}
                  </span>
                  {!draft && shown && <span className="a7-recovery-line" role="status">{shown.line} <TechInfo commandKey={record.commandKey} receipt={outcome?.receipt} /></span>}
                </li>
              );
            })}
          </ul>
          <p className="a7-recovery-zone">提交时间为{businessZone().label}。菜单树是现在的样子，证明不了原操作的结果。</p>
        </Notice>
      )}

      <div className="a7-layout">
        <div className="rd-split a7-main" data-detail="">
          <Panel title="菜单树" sub={overview ? `${overview.domainCount + overview.pageCount} 个` : undefined}
            explain="一级菜单下面是页面，最多两级。点一行在右边看详情和动作；排序数字小的排前面。"
            actions={parents.length > 0 ? <Button variant="ghost" onClick={() => setExpanded(allOpen ? new Set() : new Set(parents))}>{allOpen ? "全部收起" : "全部展开"}</Button> : undefined}>
            {loading ? <BlockState state="loading" title="正在加载…" />
              : loadError ? <BlockState state="error" title="菜单列表加载失败，请重试。" detail={readDetail} onRetry={() => void refresh()} />
              : tree.length === 0 ? <BlockState state="empty" title="暂无菜单" detail={isSuperAdmin ? "点页头「新建一级菜单」开始。" : undefined} />
              : (
                <div className="a7-tree" role="list" aria-label="菜单树">
                  {tree.map((node) => (
                    <MenuRow key={node.id} node={node} depth={0} expanded={expanded} onToggle={toggleExpand}
                      selectedId={selectedId} onPick={pick} preview={preview} />
                  ))}
                </div>
              )}
          </Panel>

          <div className="a7-side">
            <div id="a7-node-detail" className="a7-detail-col">
              {selected ? (
                <NodeDetail node={selected.node} parent={selected.parent} canWrite={canWrite} isSuperAdmin={isSuperAdmin} nav={navStateOf(selected.node, selected.parent, preview)} reach={reach}
                  writeReason={nodeReason}
                  onCreate={() => setMode({ kind: "create", parent: selected.node })}
                  onEdit={() => setMode({ kind: "update", node: selected.node })}
                  onDelete={() => openDelete(selected.node, selected.parent)} />
              ) : (
                <Panel title="菜单详情">
                  <p className="a7-muted">{overview && tree.length ? "点左边一个菜单看详情。" : "菜单读到后在这里看详情。"}</p>
                </Panel>
              )}
            </div>
            {overview && tree.length > 0 && (
              <NavPreviewPanel preview={preview} hidden={hidden} selected={selected} />
            )}
          </div>
        </div>
      </div>

      {mode && (
        <MenuFormDrawer
          mode={mode}
          tree={tree}
          isSuperAdmin={isSuperAdmin}
          onClose={() => setMode(null)}
          onSubmit={(payload, action, detail, view) => {
            const submittedMode = mode;
            const original: A7Original = submittedMode.kind === "create" ? { kind: "a7-create", input: payload as A7MenuCreateInput,
              parent: tree.find(node => node.menuCode === (payload as A7MenuCreateInput).parentCode) }
              : { kind: "a7-update", node: submittedMode.node, input: payload as A7MenuUpdateInput,
                parent: tree.find(node => node.id === submittedMode.node.parentId) };
            openOperation(original, { briefKind: "config", action, detail, ...view }, undefined, false, submittedMode.draft?.record);
          }}
        />
      )}

      {closing && (() => {
        const receipt = outcomes[closing.commandKey]?.receipt ?? null;
        return <FundClosureModal label={closing.name} createdAt={closing.createdAt} offer={eCommandClosureRequests(receipt, isRetryExpired(closing))}
          facts={<>
            <Fact k="菜单"><span data-mono>{closing.change}</span></Fact>
            <Fact k="系统记录">{receiptFact(receipt, "记录保留")}</Fact>
          </>}
          onClose={() => setClosing(null)}
          onSubmit={async (evidence) => {
            const record = closing;
            const next = await commands.queryInvestigation(record, evidence);
            requireActor();
            setClosing(null);
            if (!next || !eCommandSettled(next)) { setOutcomes(all => ({ ...all, [record.commandKey]: { state: next?.businessState === "PROCESSING" ? "PROCESSING" : next?.businessState === "REJECTED" ? "REJECTED" : "UNKNOWN", receipt: next } })); return; }
            settleOriginal(record, eCommandResult(next) !== "SUCCEEDED");
            setToast(rbacSettledText(next), "success");
            if (!await refresh()) setToast(new PlatformMutationReadbackError(new Error("RBAC_FRESH_READ_REQUIRED")).message);
          }} />;
      })()}

      {verifiedRelease.dialog}
      {discardRecovery.dialog}

      {confirmReq && (
        <OperationConfirmModal briefKind={confirmReq.briefKind}
          initialReason={recoveryRecord?.reason ?? confirmReq.initialReason} getPendingReason={() => confirmReq.getRecord()?.reason}
          blockedReason={!recoveryRecord ? confirmReq.blockedReason ?? readReason : undefined}
          getPendingRecovery={() => {
            const record = confirmReq.getRecord();
            if (!record) return;
            const state = a7Recovery.state(record);
            const shown = rbacRecoveryView(outcomes[record.commandKey], state, canClose);
            return rbacPendingConfirmation(state, shown, () => queryOriginal(record), unknownMessage,
              hasWriteForRecord(record) ? replayUnavailable : writeForbidden, hasWriteForRecord(record) ? undefined : writeForbidden);
          }}
          action={confirmReq.action}
          title={confirmReq.title}
          detail={confirmReq.detail}
          effect={confirmReq.effect}
          confirmLabel={confirmReq.confirmLabel}
          confirmTone={confirmReq.confirmTone}
          statedBrief={confirmReq.statedBrief}
          facts={confirmReq.facts}
          content={confirmReq.content}
          onClose={() => setConfirmReq(null)}
          onConfirm={async (reason) => { await confirmReq.run(reason); setConfirmReq(null); }}
        />
      )}
    </RdPage>
  );
}

function menuNameText(node: A7MenuTreeNode): string {
  const name = node.menuNameZh || node.menuName;
  return node.menuCode === "I" && name === "内容与合规 CMS" ? "内容与合规" : name;
}

const DOMAIN_ICON = new Map(CONSOLE_NAV.map((domain) => [domain.code, domain.icon]));

function MenuRow({ node, depth, expanded, onToggle, selectedId, onPick, preview, parent }: {
  node: A7MenuTreeNode;
  depth: number;
  expanded: Set<number>;
  onToggle: (id: number) => void;
  selectedId: number | null;
  onPick: (node: A7MenuTreeNode) => void;
  preview: ReturnType<typeof navPreview>;
  parent?: A7MenuTreeNode;
}) {
  const hasChildren = node.children.length > 0;
  const isOpen = expanded.has(node.id);
  const isDomain = node.parentId == null;
  const targetName = node.menuNameZh || node.menuName;
  const Icon = isDomain ? DOMAIN_ICON.get(node.menuCode) : undefined;
  const nav = navStateOf(node, parent, preview);
  const stoppedChildren = node.children.filter((child) => child.status !== 1).length;
  const selected = node.id === selectedId;
  return (
    <div className="a7-node" role="listitem" data-depth={depth}>
      <div className="a7-row" data-selected={selected ? "" : undefined} data-stopped={node.status !== 1 ? "" : undefined}>
        {hasChildren ? (
          <button type="button" className="a7-toggle" onClick={() => onToggle(node.id)} aria-expanded={isOpen}
            aria-label={`${isOpen ? "收起" : "展开"} ${targetName}`}>
            {isOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
          </button>
        ) : <span className="a7-toggle" aria-label={`${targetName} 无子级`} />}
        <button type="button" className="a7-pick" aria-pressed={selected} aria-label={`查看菜单 ${targetName}`} onClick={() => onPick(node)}>
          {isDomain && (Icon ? <Icon size={16} aria-hidden className="a7-icon" /> : <span className="a7-icon" aria-hidden />)}
          <span className="a7-name" data-root={isDomain ? "" : undefined}>{menuNameText(node)}</span>
          <span className="a7-code">{node.menuCode}</span>
          {!isDomain && node.routePath && <span className="a7-route" title={node.routePath}>{node.routePath}</span>}
          <span className="a7-row-tags">
            {node.status !== 1 && <StatusTag tone="neutral" icon={Ban}>已停用</StatusTag>}
            {node.legacyNavigationNode && <StatusTag tone="neutral" icon={History} explain="改版前留下的菜单节点，现在的左侧导航不用它。">老节点</StatusTag>}
            {node.status === 1 && !nav.shown && (!parent || parent.status === 1) && <StatusTag tone="warn" icon={EyeOff}>导航不显示</StatusTag>}
            {isDomain && <span className="a7-count">{node.children.length} 页{stoppedChildren ? ` · 停用 ${stoppedChildren}` : ""}</span>}
            <span className="a7-sort" title="排序">#{node.sortOrder}</span>
          </span>
        </button>
      </div>
      {hasChildren && isOpen && node.children.map((child) => (
        <MenuRow key={child.id} node={child} depth={depth + 1} expanded={expanded} onToggle={onToggle} selectedId={selectedId} onPick={onPick} preview={preview} parent={node} />
      ))}
    </div>
  );
}

function NodeDetail({ node, parent, canWrite, isSuperAdmin, writeReason, nav, reach, onCreate, onEdit, onDelete }: {
  node: A7MenuTreeNode;
  parent?: A7MenuTreeNode;
  canWrite: boolean;
  isSuperAdmin: boolean;
  writeReason?: string;
  nav: NavState;
  reach: (href: string) => boolean;
  onCreate: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const isDomain = node.parentId == null;
  const Icon = isDomain ? DOMAIN_ICON.get(node.menuCode) : undefined;
  const targetName = node.menuNameZh || node.menuName;
  const referenceProblem = menuReferenceProblem(node);
  return (
    <Panel title={menuNameText(node)} sub={<span data-mono>{node.menuCode}</span>}
      actions={<span className="a7-tags">
        <StatusTag tone="neutral" icon={isDomain ? FolderTree : LayoutList}>{isDomain ? "一级菜单" : "页面"}</StatusTag>
        {node.status === 1 ? <StatusTag tone="ok" icon={CheckCircle2}>已启用</StatusTag> : <StatusTag tone="neutral" icon={Ban}>已停用</StatusTag>}
      </span>}>
      <div className="a7-detail">
        <div className="a7-navline" data-shown={nav.shown ? "" : undefined}>
          {nav.shown ? <PanelLeft size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}
          <span>{nav.shown ? "会出现在左侧导航里" : `不会出现在左侧导航里：${nav.reason}`}</span>
          <Explain label="左侧导航显示规则" content={<><p>按拥有全部菜单的账号算：菜单启用、上一级启用，而且是导航里登记过的页面、地址一模一样，才会显示。</p><p>其他账号还要角色勾了这个菜单。</p></>} />
        </div>
        {node.legacyNavigationNode && <Notice tone="neutral" title="改版前留下的老节点">
          <p>{node.roleBindingCount ? `还有 ${node.roleBindingCount} 个角色勾着它（含已停用的）；` : "没有角色勾着它；"}这页不会自动收回授权。</p>
          <p>要清理，可以在这里停用（立即生效），或到「角色管理」把它从角色里去掉（要另一位超级管理员批准）。</p>
        </Notice>}
        <dl className="a7-kv">
          {parent && <div><dt>上一级</dt><dd>{menuNameText(parent)} <span className="a7-code">{parent.menuCode}</span></dd></div>}
          <div><dt>页面地址<Explain label="页面地址" content={ROUTE_HELP} /></dt><dd data-empty={node.routePath ? undefined : ""}>{node.routePath ? <span data-mono>{node.routePath}</span> : "—"}</dd></div>
          <div><dt>图标名称<Explain label="图标名称" content={ICON_HELP} /></dt><dd data-empty={node.icon ? undefined : ""}>
            {Icon && <Icon size={14} aria-hidden className="a7-icon" />}{node.icon ? <span data-mono>{node.icon}</span> : "—"}
          </dd></div>
          <div><dt>排序<Explain label="排序" content="同一级里数字小的排前面，数字一样时按建的先后。改排序在「编辑」里填数字。" /></dt><dd>{node.sortOrder}</dd></div>
          {node.roleBindingCount !== undefined && <div><dt>勾了它的角色<Explain label="勾了它的角色" content={ROLE_COUNT_EXPLAIN} /></dt><dd data-empty={node.roleBindingCount ? undefined : ""}>{node.roleBindingCount} 个</dd></div>}
          {node.activePermissionCount !== undefined && <div><dt>挂着的权限<Explain label="挂着的权限" content={PERM_COUNT_EXPLAIN} /></dt><dd data-empty={node.activePermissionCount ? undefined : ""}>{node.activePermissionCount} 项</dd></div>}
          {isDomain && <div><dt>下级菜单</dt><dd data-empty={node.children.length ? undefined : ""}>{node.children.length} 个{node.children.some((child) => child.status !== 1) ? `，其中 ${node.children.filter((child) => child.status !== 1).length} 个已停用` : ""}</dd></div>}
        </dl>
        {canWrite && (
          <div className="a7-actions">
            {(!isDomain || isSuperAdmin) && <Button variant="primary" disabledReason={writeReason} aria-label={`编辑 ${targetName}`} onClick={onEdit}><Pencil size={14} aria-hidden />编辑</Button>}
            {isDomain && <Button variant="secondary" disabledReason={writeReason ?? (node.status !== 1 ? displayAdminError(new Error("PARENT_MENU_NOT_FOUND")) : undefined)} aria-label={`为 ${targetName} 新建下级菜单`} onClick={onCreate}><Plus size={14} aria-hidden />新建下级菜单</Button>}
            {isSuperAdmin && <>
              <Button variant="danger-outline" disabledReason={writeReason ?? (node.children.length ? displayAdminError(new Error("MENU_NODE_HAS_CHILDREN")) : referenceProblem ? referenceBlockText(node, "删除") : undefined)} aria-label={`删除 ${targetName}`} onClick={onDelete}><Trash2 size={14} aria-hidden />删除</Button>
              {node.children.length > 0 ? <span className="a7-note"><TriangleAlert size={14} aria-hidden />还有 {node.children.length} 个下级菜单，删除会被拒绝</span>
                : referenceProblem && <span className="a7-note"><TriangleAlert size={14} aria-hidden />{referenceBlockText(node, "删除")}</span>}
            </>}
          </div>
        )}
        {reach("/platform/roles") && <p className="a7-muted">给角色勾菜单：<Link className="rd-link" href="/platform/roles">角色管理</Link></p>}
      </div>
    </Panel>
  );
}

function NavPreviewPanel({ preview, hidden, selected }: {
  preview: ReturnType<typeof navPreview>;
  hidden: { node: A7MenuTreeNode; parent?: A7MenuTreeNode }[];
  selected: { node: A7MenuTreeNode; parent?: A7MenuTreeNode } | null;
}) {
  const focusDomain = selected ? (selected.parent ?? selected.node).menuCode : null;
  return (
    <Panel title="左侧导航预览"
      sub={`${preview.domains.length} 组 · ${preview.domains.reduce((sum, domain) => sum + domain.l2.length, 0)} 页`}
      explain="拥有全部菜单的账号（比如超级管理员）看到的左侧导航，按现在的菜单表算。菜单里还是旧名称的，导航按系统定的名称显示。其他账号只看到自己角色勾了的那部分；已经打开的页面要刷新登录信息后才更新。">
      <ul className="a7-preview" aria-label="左侧导航预览">
        {preview.domains.map((domain: NavDomain) => {
          const Icon = domain.icon;
          const open = domain.code === focusDomain;
          return (
            <li key={domain.code} data-open={open ? "" : undefined}>
              <span className="a7-preview-domain"><Icon size={14} aria-hidden /><span>{domain.name}</span><span className="a7-count">{domain.l2.length}</span></span>
              {open && (
                <ul>
                  {domain.l2.map((item) => (
                    <li key={item.id} data-current={selected?.node.menuCode === menuCodeForPage(item.id) && selected.parent ? "" : undefined}>{item.name}</li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {hidden.length > 0 && (
        <p className="a7-muted a7-preview-hidden">
          <Minus size={14} aria-hidden />{hidden.length} 个启用的菜单不在导航里
          <Explain label="不在导航里的菜单" rows={hidden.map(({ node, parent }) => ({ k: `${parent ? `${menuNameText(parent)} / ` : ""}${menuNameText(node)}`, v: node.menuCode }))} />
        </p>
      )}
    </Panel>
  );
}

type ConfirmView = Pick<ConfirmReq, "title" | "effect" | "confirmLabel" | "statedBrief" | "facts" | "content">;
type FieldKey = "code" | "name" | "route" | "sort";

type MenuFormValues = { menuCode: string; menuName: string; parentCode: string; routePath: string; icon: string; sortOrder: number; status: number };
function normalizeMenuForm(values: MenuFormValues): MenuFormValues {
  return { ...values, menuCode: values.menuCode.trim().toUpperCase(), menuName: values.menuName.trim(),
    parentCode: values.parentCode.trim(), routePath: values.routePath.trim(), icon: values.icon.trim() };
}

/** Blank route and icon are omitted from the update, which keeps their stored values. */
function hasMenuEdits(node: A7MenuTreeNode, values: MenuFormValues) {
  return values.menuName !== (node.menuNameZh ?? node.menuName).trim()
    || (values.routePath || node.routePath) !== node.routePath
    || (values.icon || node.icon) !== node.icon
    || values.sortOrder !== node.sortOrder || values.status !== node.status;
}

function menuFormConfirmation(mode: Exclude<FormMode, null>, tree: A7MenuTreeNode[], values: MenuFormValues) {
  const { menuCode, menuName } = values;
  const { menuCode: normalizedCode, menuName: normalizedName, parentCode, routePath: normalizedRoute, icon, sortOrder, status } = normalizeMenuForm(values);
  const isCreate = mode.kind === "create";
  const existing = isCreate ? null : mode.node;
  const existingParent = existing ? tree.find((root) => root.children.some((child) => child.id === existing.id)) : undefined;
    if (isCreate) {
      const payload: A7MenuCreateInput = { menuCode: normalizedCode, menuName: normalizedName, menuNameZh: normalizedName, parentCode: parentCode || undefined, routePath: normalizedRoute || undefined, icon: icon || undefined, sortOrder };
      const parent = tree.find((node) => node.menuCode === parentCode);
      return [payload, `新建菜单 · ${menuName}`, <>新建菜单 <b>{menuName}</b>（<span data-mono>{menuCode}</span>）。</>, {
        title: `新建菜单「${normalizedName}」`,
        effect: directTag(),
        confirmLabel: "确认新建",
        statedBrief: {
          impact: "确认后立即建好并启用；不生成页面，不给角色授权。",
          check: "只有导航里登记过、地址和上一级都对上的才会显示；其他账号要到「角色管理」给角色勾上。用过又删除的标识会恢复原菜单。",
        },
        facts: <Facts>
          <Fact k="菜单标识"><span data-mono>{normalizedCode}</span></Fact>
          <Fact k="名称">{normalizedName}</Fact>
          <Fact k="位置">{parent ? `${menuNameText(parent)} 下的页面` : "一级菜单"}</Fact>
          <Fact k="页面地址">{normalizedRoute ? <span data-mono>{normalizedRoute}</span> : "—"}</Fact>
          <Fact k="图标名称">{icon ? <span data-mono>{icon}</span> : "—"}</Fact>
          <Fact k="排序">{sortOrder}</Fact>
        </Facts>,
        content: parent && parent.status !== 1 ? (
          <Notice tone="danger" title="上一级菜单已停用"><p>上一级必须是启用中的一级菜单，这次提交会被拒绝。先启用「{menuNameText(parent)}」。</p></Notice>
        ) : undefined,
      }] as const;
    } else if (existing) {
      const payload: A7MenuUpdateInput = { menuName: normalizedName, menuNameZh: normalizedName, routePath: normalizedRoute || undefined, icon: icon || undefined, sortOrder, status, expectedVersion: existing.version };
      const oldName = existing.menuNameZh || existing.menuName;
      const routeCleared = !normalizedRoute && Boolean(existing.routePath);
      const iconCleared = !icon && Boolean(existing.icon);
      const routeChanged = Boolean(normalizedRoute) && normalizedRoute !== existing.routePath;
      const stopping = existing.status === 1 && status === 0;
      const starting = existing.status !== 1 && status === 1;
      const notes: ReactNode[] = [];
      if (stopping) notes.push(
        <Notice key="stop" tone="warn" title="停用后左侧导航不再显示它">
          <p>有启用的下级、启用的权限或任何角色勾了它时，停用会被拒绝{existing.parentId == null ? "；停用后下面的页面也不显示" : ""}。</p>
        </Notice>);
      if (starting && existingParent && existingParent.status !== 1) notes.push(
        <Notice key="start" tone="danger" title="上一级菜单已停用"><p>要先启用上一级「{menuNameText(existingParent)}」，这次提交会被拒绝。</p></Notice>);
      // 二级菜单的新地址只能从已上线页面里选、且对得上，这句只对手填地址的一级菜单成立。
      if (routeChanged && existing.parentId == null) notes.push(
        <Notice key="route" tone="warn" title="改了页面地址">
          <p>新地址和已上线页面对不上时，菜单从导航消失，不会生成页面。</p>
        </Notice>);
      return [payload, `编辑菜单 · ${menuName}`, <>修改菜单 <b>{menuName}</b>（<span data-mono>{existing.menuCode}</span>）。</>, {
        title: `修改菜单「${menuNameText(existing)}」`,
        effect: <>{directTag()}<StatusTag tone="neutral" icon={Minus}>不改任何角色的授权</StatusTag></>,
        confirmLabel: stopping ? "确认停用" : "确认保存",
        statedBrief: {
          impact: stopping
            ? "确认后立即停用，左侧导航不再显示它。"
            : "确认后立即保存；左侧导航要等账号刷新登录信息才更新。",
          check: stopping ? "留空的地址和图标不会清掉原值。提交时会再检查下级、权限和角色勾选。" : "留空的地址和图标不会清掉原值。保存为启用时，会再检查上一级是否启用。",
        },
        facts: <Facts>
          <Fact k="菜单">{menuNameText(existing)} <span className="a7-code" data-mono>{existing.menuCode}</span></Fact>
          {normalizedName !== oldName && <Fact k="名称"><Change from={oldName} to={normalizedName} /></Fact>}
          {routeCleared
            ? <Fact k="页面地址" tone="warn">留空不会清掉原地址 {existing.routePath}</Fact>
            : routeChanged ? <Fact k="页面地址"><Change from={existing.routePath || "—"} to={normalizedRoute} /></Fact> : null}
          {iconCleared
            ? <Fact k="图标名称" tone="warn">留空不会清掉原图标名 {existing.icon}</Fact>
            : icon && icon !== existing.icon ? <Fact k="图标名称"><Change from={existing.icon || "—"} to={icon} /></Fact> : null}
          {sortOrder !== existing.sortOrder && <Fact k="排序"><Change from={existing.sortOrder} to={sortOrder} /></Fact>}
          <Fact k="状态">{status !== existing.status ? <Change from={existing.status === 1 ? "已启用" : "已停用"} to={status === 1 ? "已启用" : "已停用"} /> : status === 1 ? "已启用（不变）" : "已停用（不变）"}</Fact>
        </Facts>,
        content: notes.length ? <div className="a7-notes">{notes}</div> : undefined,
      }] as const;
    }
  throw new Error("RBAC_ORIGINAL_REOPEN_REQUIRED");
}

function MenuFormDrawer({ mode, tree, isSuperAdmin, onClose, onSubmit }: {
  mode: Exclude<FormMode, null>;
  tree: A7MenuTreeNode[];
  isSuperAdmin: boolean;
  onClose: () => void;
  onSubmit: (payload: A7MenuCreateInput | A7MenuUpdateInput, action: ReactNode, detail: ReactNode, view: ConfirmView) => void;
}) {
  const isCreate = mode.kind === "create";
  const existing = isCreate ? null : mode.node;
  const initial = mode.draft?.values;
  const [menuCode, setMenuCode] = useState(initial?.menuCode ?? existing?.menuCode ?? "");
  const [menuName, setMenuName] = useState(initial?.menuName ?? existing?.menuNameZh ?? existing?.menuName ?? "");
  const [parentCode, setParentCode] = useState(initial?.parentCode ?? (isCreate ? mode.parent?.menuCode ?? "" : ""));
  const isChild = isCreate ? Boolean(parentCode) : existing?.parentId != null;
  const originalRoute = existing?.routePath ?? "";
  const [routePath, setRoutePath] = useState(initial?.routePath ?? originalRoute);
  /** 页面地址框里正在打的字；没在打字时为 null，框里显示已选页面。 */
  const [routeTyping, setRouteTyping] = useState<string | null>(null);
  /** 离开过页面地址框，或点过被拦的「下一步」：之后地址不合格就写在字段下（OP-15 刚打开不报，离开后报）。 */
  const [routeLeft, setRouteLeft] = useState(Boolean(mode.draft));  // 草稿因地址不合格才回到表单，一打开就写原因
  const [icon, setIcon] = useState(initial?.icon ?? existing?.icon ?? "");
  const [sortOrder, setSortOrder] = useState(initial?.sortOrder ?? existing?.sortOrder ?? 0);
  const [status, setStatus] = useState(initial?.status ?? existing?.status ?? 1);
  const [validationError, setValidationError] = useState("");
  // 只决定错误写在哪个框下面；校验规则和原文不变。
  const [errorField, setErrorField] = useState<FieldKey | null>(null);
  const fail = (field: FieldKey, message: string) => { setErrorField(field); setValidationError(message); };

  const existingParent = existing ? tree.find((root) => root.children.some((child) => child.id === existing.id)) : undefined;
  const referenceProblem = existing && status === 0 ? menuReferenceProblem(existing) : undefined;
  // 二级菜单新建或改了地址时，只能是已上线的页面，并且和上一级、菜单标识对得上（和 navStateOf 同一判定），对不上导航不显示。
  // 编辑时地址没动，原地址哪怕没上线也照常能存，只在字段下提醒。一级菜单的地址仍按原样手填。
  const values = { menuCode, menuName, parentCode, routePath, icon, sortOrder, status };
  const normalized = normalizeMenuForm(values);
  const routeChanged = isCreate || normalized.routePath !== originalRoute;
  const routeProblem = isChild ? submenuRouteProblem(normalized.routePath, isCreate ? normalized.parentCode : existingParent?.menuCode,
    existing?.menuCode ?? normalized.menuCode, existing?.routePath) : undefined;
  const routeMismatch = routeProblem?.kind === "mismatch" ? routeProblem.message : undefined;
  // 新建或改了地址而地址还不合格时，「下一步」不可点，原因写在按钮提示里（OP-126）；地址没动的旧记录 routeProblem 为空，不拦。
  const routeBlock = routeProblem ? (routeProblem.kind === "unlisted" ? "先选一个已上线的页面" : "先改好页面地址") : undefined;
  const staleKept = isChild && !routeChanged && Boolean(originalRoute) && !ONLINE_PAGES.has(originalRoute);
  const noChanges = existing && isChild && !routeProblem && !hasMenuEdits(existing, normalized);

  const submit = () => {
    if (referenceProblem || noChanges) return;
    const { menuCode: normalizedCode, menuName: normalizedName, routePath: normalizedRoute } = normalized;
    if (isCreate && !/^[A-Z][A-Z0-9_]{0,63}$/.test(normalizedCode)) {
      fail("code", "菜单编码需以大写字母开头，只能包含大写字母、数字和下划线，最长 64 位。");
      return;
    }
    if (!normalizedName || normalizedName.length > 64) {
      fail("name", "菜单名称不能为空，且不能超过 64 个字符。");
      return;
    }
    if (routeProblem?.kind === "unlisted") {
      fail("route", routeProblem.message);
      return;
    }
    if (routeMismatch) return;
    if (!isChild && normalizedRoute && !/^\/[A-Za-z0-9/_-]*$/.test(normalizedRoute)) {
      fail("route", "页面地址须以 / 开头，只能包含字母、数字、/、_ 或 -。");
      return;
    }
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) {
      fail("sort", "排序必须是 0 到 100000 之间的整数。");
      return;
    }
    setValidationError("");
    setErrorField(null);
    const [payload, action, detailNode, view] = menuFormConfirmation(mode, tree, values);
    onSubmit(payload, action, detailNode, view);
  };

  // 只允许挂在顶级业务域下，避免生成控制台无法展示的第三级菜单。
  const parentOptions = tree
    .filter((node) => node.parentId == null && node.status === 1 && node.menuCode !== existing?.menuCode)
    .map((node) => ({ code: node.menuCode, label: `${menuNameText(node)} (${node.menuCode})`, stopped: node.status !== 1 }));
  const pickedParent = parentOptions.find((option) => option.code === parentCode);
  const parentChoices = parentOptions.map((o) => ({ value: o.code, label: o.stopped ? `${o.label} · 已停用` : o.label }));
  if (isSuperAdmin) parentChoices.unshift({ value: "", label: "（一级菜单）" });
  const err = (field: FieldKey) => (errorField === field ? validationError : undefined);
  const parentDomain = isCreate ? parentCode : existingParent?.menuCode;
  const routeQuery = routeTyping?.trim().toLowerCase() ?? "";
  // 上一级对应的那组排最前；按名称、编号或地址搜（ST-29）。
  const routeOptions = [...ONLINE_PAGES.values()]
    .filter(({ item }) => !routeQuery || [item.name, item.id, item.path].some((text) => text.toLowerCase().includes(routeQuery)))
    .sort((a, b) => Number(b.domain.code === parentDomain) - Number(a.domain.code === parentDomain))
    .map(({ domain, item }) => ({ value: item.path, label: item.name, extra: <span style={{ fontFamily: "var(--rd-font-mono)" }}>{item.id} · {item.path}</span>, group: domain.name }));

  return (
    <Drawer open
      title={isCreate ? (parentCode ? "新建下级菜单" : "新建一级菜单") : "编辑菜单"}
      sub={isCreate ? undefined : <>{existing?.menuNameZh || existing?.menuName} · <span data-mono>{existing?.menuCode}</span></>}
      explain="填好后点「下一步：确认」，在确认框里核对并填理由。保存后直接生效，不走审批。"
      onClose={onClose}
      footer={<Decision others={<Button variant="secondary" onClick={onClose}>取消</Button>}
        primary={<Button variant="primary" disabledReason={referenceProblem && existing ? referenceBlockText(existing, "停用") : routeBlock ?? (noChanges ? "还没有改动" : undefined)}
          onBlockedClick={() => setRouteLeft(true)} onClick={submit}>下一步：确认</Button>} />}
    >
      <div className="a7-form">
        <Field label="菜单标识" required={isCreate} hint={isCreate ? "最长 64 位" : "不能修改"} help={isCreate ? "大写字母开头，只用大写字母、数字和下划线。" : undefined} error={err("code")}
          explain={isCreate ? "要出现在导航里，一级菜单用模块字母（如 A），页面用页面编号（如 A6），和导航里登记的一致。" : undefined}>
          {(control) => <Input {...control} value={menuCode} onChange={(e) => setMenuCode(e.target.value)} disabled={!isCreate} placeholder="如 A9 或 CUSTOM_X" data-mono="" />}
        </Field>
        <Field label="菜单名称（中文）" required hint="最多 64 字" error={err("name")}>
          {(control) => <Input {...control} value={menuName} onChange={(e) => setMenuName(e.target.value)} placeholder="如 角色管理" />}
        </Field>
        {isCreate && (
          <Field label="上一级" help={isSuperAdmin ? "不选就是一级菜单；最多两级。" : undefined} error={pickedParent?.stopped ? "这个一级菜单已停用，选它会被拒绝" : undefined}>
            {(control) => <Select {...control} aria-label="上一级" value={parentCode}
              onChange={(next) => { if (Boolean(next) !== Boolean(parentCode)) { setRoutePath(""); setRouteTyping(null); } setParentCode(next); }}
              options={parentChoices} />}
          </Field>
        )}
        {isChild ? (
          <Field label="页面地址" required error={err("route") ?? (routeLeft && routeProblem?.kind === "unlisted" ? routeProblem.message : undefined) ?? routeMismatch} explain={PAGE_PICK_HELP}>
            {/* 框里显示的是已选页面时，点进去先全选，打字就替换它（同 H3「去完成」）。 */}
            {(control) => <><div
              onBlur={(event) => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setRouteLeft(true); }}
              onFocus={(event) => { if (routeTyping === null && event.target instanceof HTMLInputElement) event.target.select(); }}
              onClick={(event) => { if (routeTyping === null && event.target instanceof HTMLInputElement) event.target.select(); }}>
              <SearchSelect {...control} aria-label="页面地址" aria-required placeholder="搜索页面名称、编号或地址"
                value={routeTyping ?? (routePath ? onlinePageText(routePath) : "")}
                onChange={(next) => { setRouteTyping(next); if (routePath) setRoutePath(""); }}
                options={routeOptions} selected={routePath || undefined} empty="没有匹配的已上线页面"
                onSelect={(next) => {
                  setRouteTyping(null); setRoutePath(next);
                  // 新建时带出这个页面的编号当菜单标识，导航按它找页面。
                  if (isCreate) setMenuCode(menuCodeForPage(ONLINE_PAGES.get(next)?.item.id ?? menuCode));
                  if (errorField === "route") { setErrorField(null); setValidationError(""); }
                }} />
            </div>
            {staleKept && <FieldWarning>原地址没有上线，导航不显示它；改选已上线页面后才显示。</FieldWarning>}</>}
          </Field>
        ) : (
          <Field label="页面地址" hint="以 / 开头" error={err("route")} explain={ROUTE_HELP}
            help={!isCreate && existing?.routePath ? "只用字母、数字、/、_ 或 -。留空不会清掉原地址。" : "只用字母、数字、/、_ 或 -。填错时菜单不会出现在导航里，不会自动生成页面。"}>
            {(control) => <Input {...control} value={routePath} onChange={(e) => setRoutePath(e.target.value)} placeholder="/platform/xxx" data-mono="" />}
          </Field>
        )}
        <div className="rd-form-grid" data-cols="2" data-dense="">
          <Field label="图标名称" hint="最多 64 字" explain={ICON_HELP} help={!isCreate && existing?.icon ? "留空不会清掉原图标名。" : undefined}>
            {(control) => <Input {...control} value={icon} onChange={(e) => setIcon(e.target.value)} placeholder="shield-check" data-mono="" />}
          </Field>
          <Field label="排序" help="0–100000 的整数，小的在前。" error={err("sort")}>
            {(control) => <NumberInput {...control} min={0} max={100000} step={1} value={sortOrder} onChange={(e) => setSortOrder(Number(e.target.value))} />}
          </Field>
        </div>
        {!isCreate && (
          <Field label="状态" error={referenceProblem && existing ? referenceBlockText(existing, "停用") : undefined}
            help={status === 0 && existing?.status === 1 && !referenceProblem ? "停用后左侧导航不再显示它；有启用的下级、启用的权限或角色勾了它时会被拒绝。" : undefined}>
            <Segments label="状态" value={status} onChange={setStatus} items={[{ value: 1, label: "启用" }, { value: 0, label: "停用" }]} />
          </Field>
        )}
      </div>
    </Drawer>
  );
}
