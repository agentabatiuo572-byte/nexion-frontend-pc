"use client";

/**
 * 邀请名单抽屉（二期：已发布团队统计版本，team.mode === "PUBLISHED"）。
 * 版式与层次严格对齐原型 fission-list.html 与设计核心（DESIGN-CORE）：
 * - 头部：标题 + 动态排序说明（?）+ 根用户昵称与编码（客户移出范围时清空）；
 * - 根汇总条：第 2 层色阶舱（团队 / 付费 / 订单额 / 最深 + 统计截至时间与口径声明），不随页签与筛选变；
 * - 3 页签（直接邀请 / 间接邀请 / 全部，不带数字）+ 排序控件 + 分组选列（独立存储键 invitees-members-v2）；
 * - 筛选条：付费情况分段 + 关键字搜索（300ms 防抖 / Enter）+ 「更多筛选」弹层（精确层级、V0–V8）+ 清除筛选；
 * - 成员表：用户列固定首列（CustomerCell 悬停/聚焦看手机号），行不可点，仅可点成员名字链接打开资料；
 * - 6 个关键状态：加载中（首屏不放分页条）、0 人（含筛选空与无成员空）、只读到一部分（PARTIAL）、读取失败、无权查看、客户不在你的范围；
 * - 换版及资料往返由来源列表提供已应用的名单条件。
 */
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Clock3, Filter, Info, Lock, RefreshCw, Search, TriangleAlert, Users, X } from "lucide-react";
import {
  Button, ColumnPicker, Drawer, Notice, Pager, PageTabs, Segments, Select,
  Table, TableLoading, Td, Th, Tr, useTabIds,
} from "@/app/components/rd";
import { useTeamTableColumns } from "./team-columns";
import { CustomerCell } from "@/app/components/domain-views/customer-cell";
import {
  BalanceCell, LoginCell, StatusLevelCell, TotalsCell, UnfinishedCell,
} from "@/app/components/domain-views/c-tabs/c1-user-cells";
import { gapped, useEvenGaps } from "@/app/components/domain-views/even-gaps";
import {
  TEAM_FIRST_SEVEN_HEADER_TITLE, TEAM_INVITER_HEADER_TITLE,
  TEAM_SORT_LABELS, TeamAmountText, TeamDash, TeamMemberFirstPaidCell,
  TeamMemberGroupCell, TeamMemberInviterCell, TeamMemberPaymentCell,
  TeamPending, TeamSortControls, TeamSortMark, TeamTh,
} from "./team-cells";
import {
  fetchInviteesForTeam, teamReadFailure,
  type MemberInviter, type TeamMember, type TeamMembersPage,
} from "@/lib/admin/team-members-client";
import { teamFreshness, teamMembersView, teamStatsView } from "@/lib/admin/team-display";
import type { TeamDirection, TeamRelation, TeamSort, TeamStats } from "@/lib/admin/team-statistics";
import {
  DEFAULT_INVITEE_PAGE_SIZE, INVITEE_PAGE_SIZES, inviteesDenial, type InviteePageSize,
} from "@/lib/admin/invitees-client";
import { businessListTime, businessStamp, businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { useReach } from "@/lib/nav/use-reach";
import { fmtNum } from "@/lib/format";
import type { InviteesDrawerProps, TeamMembersViewState } from "./invitees-drawer";
import "./invitation-view.css";
import "./team-view.css";

const DRAWER_COLUMNS_ID = "invitees-members-v2";
const TEAM_V_RANKS = ["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8"] as const;
const DRAWER_FUND_FAILED_REASON = "这一行资金加载失败，点上方「重试」再读一次。";
const DRAWER_ALL_FUNDS_FAILED_REASON = "这一页的资金都没读出来，点上方「重试」重新加载这一页。";
const DRAWER_FUNDS_OUT_OF_SCOPE_REASON = "不是你名下的客户，不显示资金。";
const DRAWER_FUNDS_OUT_OF_SCOPE_ARIA = "不显示资金：不是你名下的客户。";

type PaymentFilter = "ALL" | "PAID" | "UNPAID";
type MembersMeta = Pick<TeamMembersPage, "showFunds" | "fundsVisibility" | "showIp">;

function InviteeRegDate({ value }: { value: unknown }) {
  useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const time = businessListTime(value);
  if (!time.iso) return <span className="rd-list-time">{time.short}</span>;
  return <time className="rd-list-time" dateTime={time.iso} title={time.full}>{time.full.slice(0, 10)}</time>;
}

function memberHref(
  row: TeamMember,
  scope: "c1" | "support",
  canOpenUserDetail: boolean,
  returnTo?: string,
): string | null {
  if (!row.navigable) return null;
  if (scope === "c1") {
    if (!canOpenUserDetail || !row.userNo) return null;
    const base = `/users/search/${encodeURIComponent(row.userNo)}`;
    return returnTo ? `${base}?${new URLSearchParams({ returnTo }).toString()}` : base;
  }
  if (row.customerId === undefined || row.customerId === null || String(row.customerId).trim() === "") return null;
  const base = `/service/customers/${encodeURIComponent(String(row.customerId))}`;
  const query = new URLSearchParams({ source: "M1" });
  if (returnTo) query.set("returnTo", returnTo);
  return `${base}?${query.toString()}`;
}

function inviterHref(
  inviter: MemberInviter | undefined,
  scope: "c1" | "support",
  canOpenUserDetail: boolean,
  returnTo?: string,
): string | null {
  if (!inviter || inviter.state !== "PRESENT" || !inviter.navigable) return null;
  if (scope === "c1") {
    if (!canOpenUserDetail || !inviter.userNo) return null;
    const base = `/users/search/${encodeURIComponent(inviter.userNo)}`;
    return returnTo ? `${base}?${new URLSearchParams({ returnTo }).toString()}` : base;
  }
  if (inviter.customerId === undefined || inviter.customerId === null) return null;
  const base = `/service/customers/${encodeURIComponent(String(inviter.customerId))}`;
  const query = new URLSearchParams({ source: "M1" });
  if (returnTo) query.set("returnTo", returnTo);
  return `${base}?${query.toString()}`;
}

export function TeamMembersDrawer({
  open,
  subject,
  initialRelation,
  initialPage = 1,
  initialViewState,
  initialFocus,
  onViewStateChange,
  onProfileNavigate,
  scopedReader,
  teamUpdatedNotice,
  scope,
  canOpenUserDetail = true,
  returnTo,
  returnFocus,
  onClose,
  onCustomerMissing,
  onTeamReadFailure,
  onOpenCustomer,
}: InviteesDrawerProps) {
  const tabIds = useTabIds();
  const reach = useReach();
  const tableId = useId();
  const layerSelectId = useId();
  const vRankSelectId = useId();
  const zoneLabel = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone).label;

  const initRelation = initialViewState?.relation ?? initialRelation;
  const initPayment = initialViewState?.paymentStatus ?? "ALL";
  const initKeyword = initialViewState?.keyword ?? "";
  const initLayer = initialViewState?.layer;
  const initVRank = initialViewState?.vRank ?? "";
  const initSortBy = initialViewState?.sortBy ?? "DEFAULT";
  const initSortDir = initialViewState?.sortDirection ?? (initSortBy === "DEFAULT" ? "ASC" : "DESC");
  const initPage = initialViewState?.page ?? initialPage;
  const initPageSize = initialViewState?.pageSize ?? DEFAULT_INVITEE_PAGE_SIZE;

  const [relation, setRelation] = useState<TeamRelation>(initRelation);
  const [paymentStatus, setPaymentStatus] = useState<PaymentFilter>(initPayment);
  const [draftKeyword, setDraftKeyword] = useState(initKeyword);
  const [keyword, setKeyword] = useState(initKeyword);
  const [layer, setLayer] = useState<number | undefined>(initLayer);
  const [vRank, setVRank] = useState(initVRank);
  const [sortBy, setSortBy] = useState<TeamSort>(initSortBy);
  const [sortDirection, setSortDirection] = useState<TeamDirection>(initSortDir);
  const [page, setPage] = useState(initPage);
  const [pageSize, setPageSize] = useState<InviteePageSize>(initPageSize);
  const [retryTick, setRetryTick] = useState(0);

  const [moreOpen, setMoreOpen] = useState(false);
  const [draftLayer, setDraftLayer] = useState(initLayer ? String(initLayer) : "");
  const [draftVRank, setDraftVRank] = useState(initVRank);

  const [loading, setLoading] = useState(false);
  const [lastRead, setLastRead] = useState<{ view: TeamMembersViewState; result: TeamMembersPage } | null>(null);
  const [rootStats, setRootStats] = useState<TeamStats | null>(null);
  const [rootIdentity, setRootIdentity] = useState<{ name: string; userNo: string } | null>(null);
  const [lastMeta, setLastMeta] = useState<MembersMeta | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState<"" | "support-team" | "generic">("");
  const [outOfScope, setOutOfScope] = useState(false);
  const [freshNow, setFreshNow] = useState(() => Date.now());
  const pendingFocusRef = useRef<{ member: string; column: "member" | "inviter" } | null>(initialFocus ?? null);

  const team = subject?.team;
  const version = team?.mode === "PUBLISHED" ? team.teamVersion : "";
  const subjectKey = open && subject ? `${subject.targetId}:${initialRelation}:${initialPage}:${version}` : "";
  const [activeKey, setActiveKey] = useState(subjectKey);
  // 重读不改变已应用条件。条件变化时只有分页器沿用上次成功的范围。
  const view = useMemo<TeamMembersViewState>(() => ({
    relation, paymentStatus, keyword, layer, vRank, sortBy, sortDirection, page, pageSize,
  }), [relation, paymentStatus, keyword, layer, vRank, sortBy, sortDirection, page, pageSize]);
  const sameSubject = activeKey === subjectKey;
  const previous = sameSubject ? lastRead : null;
  const data = previous?.view === view ? previous.result : null;

  // 打开另一个对象或从另一个入口进入时重置抽屉状态。
  useEffect(() => {
    setActiveKey(subjectKey);
    if (!open || !subject) return;
    const nextRel = initialViewState?.relation ?? initialRelation;
    const nextSort = initialViewState?.sortBy ?? "DEFAULT";
    const nextLayer = initialViewState?.layer;
    setRelation(nextRel);
    setPaymentStatus(initialViewState?.paymentStatus ?? "ALL");
    setDraftKeyword(initialViewState?.keyword ?? "");
    setKeyword(initialViewState?.keyword ?? "");
    setLayer(nextRel === "DIRECT" ? undefined : nextLayer);
    setVRank(initialViewState?.vRank ?? "");
    setSortBy(nextSort);
    setSortDirection(initialViewState?.sortDirection ?? (nextSort === "DEFAULT" ? "ASC" : "DESC"));
    setPage(initialViewState?.page ?? initialPage);
    setPageSize(initialViewState?.pageSize ?? DEFAULT_INVITEE_PAGE_SIZE);
    setMoreOpen(false);
    setDraftLayer(nextRel === "DIRECT" || !nextLayer ? "" : String(nextLayer));
    setDraftVRank(initialViewState?.vRank ?? "");
    setLastRead(null);
    setRootStats(null);
    setRootIdentity(null);
    setLastMeta(null);
    setError("");
    setForbidden("");
    setOutOfScope(false);
    setFreshNow(Date.now());
    pendingFocusRef.current = initialFocus ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectKey]);

  // 时钟刷新统计新鲜度文案（15 秒一次）。
  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => setFreshNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [open]);

  // 关键字输入 300ms 防抖查询，回第 1 页。
  useEffect(() => {
    const trimmed = draftKeyword.trim();
    if (trimmed === keyword) return;
    const timer = window.setTimeout(() => {
      setKeyword(trimmed);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draftKeyword, keyword]);

  // 把抽屉当前筛选、排序、分页状态同步给外层用于 returnTo 持久化。
  const notifyViewState = useEffectEvent((state: TeamMembersViewState) => onViewStateChange?.(state));
  useEffect(() => {
    if (!open || !subject || activeKey !== subjectKey) return;
    notifyViewState(view);
  }, [open, subject, activeKey, subjectKey, view]);

  const reportFailure = useEffectEvent((failure: ReturnType<typeof teamReadFailure>) => onTeamReadFailure?.(failure));
  const notifyMissing = useEffectEvent((targetId: string) => onCustomerMissing?.(targetId));
  const targetId = open && subject ? subject.targetId : "";

  useEffect(() => {
    if (!open || !targetId || activeKey !== subjectKey || outOfScope) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setForbidden("");

    const { page: pageNum, ...filters } = view;
    void fetchInviteesForTeam(
      scope,
      targetId,
      {
        ...filters,
        keyword: filters.keyword || undefined,
        layer: filters.relation === "DIRECT" ? undefined : filters.layer,
        vRank: filters.vRank || undefined,
        pageNum,
        signal: controller.signal,
      },
      team,
    ).then(
      (result) => {
        if (controller.signal.aborted) return;
        if (!("team" in result)) {
          setLastRead(null);
          setError("暂时没读出邀请名单，请稍后重试。");
          return;
        }
        setLastRead({ view, result });
        setFreshNow(Date.now());
        setRootStats(result.teamStats);
        setRootIdentity({ name: operatorNicknameText(result.nickname ?? ""), userNo: result.userNo });
        if (result.status === "UNAVAILABLE") {
          setError(teamMembersView(result).reason ?? "团队统计暂不可用");
          return;
        }
        setLastMeta({
          showFunds: result.showFunds,
          fundsVisibility: result.fundsVisibility,
          showIp: result.showIp,
        });
        const pages = teamMembersView(result).pageCount;
        if (pages !== null && pageNum > Math.max(1, pages)) {
          setPage(Math.max(1, pages));
        }
      },
      (cause) => {
        if (controller.signal.aborted) return;
        setLastRead(null);
        const failure = teamReadFailure(cause);
        reportFailure(failure);
        if (failure.kind === "out-of-scope") {
          // 移出查看范围：清空该客户的名字、汇总与成员数据，不保留旧画面。
          setRootStats(null);
          setRootIdentity(null);
          setLastMeta(null);
          setOutOfScope(true);
          notifyMissing(targetId);
          return;
        }
        if (failure.kind === "support-forbidden" || failure.kind === "user-forbidden") {
          setRootStats(null);
          setRootIdentity(null);
          setLastMeta(null);
          setForbidden(failure.kind === "support-forbidden" ? "support-team" : "generic");
          announcePermissionDenied({ silent: true });
          return;
        }
        const denial = inviteesDenial(cause);
        if (denial === "session") return;
        if (denial) {
          setRootStats(null);
          setRootIdentity(null);
          setLastMeta(null);
          setForbidden(denial);
          announcePermissionDenied({ silent: true });
          return;
        }
        if (failure.kind === "changed") {
          if (scope === "c1" && onTeamReadFailure) return;
          setError("团队统计已更新，点「重试」重新读取最新统计。");
          return;
        }
        setError(supportContractReadError(cause) ?? displayAdminReadError(cause));
      },
    ).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });

    return () => controller.abort();
  }, [open, targetId, activeKey, subjectKey, outOfScope, scope, view, retryTick, team]);

  // 列配置（按账号记偏好；用户列固定首列不进勾选列表，标题副文案写明「用户列不能关」）。
  const columns = useTeamTableColumns(DRAWER_COLUMNS_ID, [
    { key: "status", label: "状态 · 等级", group: "默认列" },
    { key: "layer", label: "层级", group: "默认列" },
    { key: "total", label: "团队合计", group: "默认列" },
    { key: "directIndirect", label: "直接邀请 · 间接邀请", group: "默认列" },
    { key: "registered", label: "注册日期", group: "默认列" },
    { key: "selfPayment", label: "本人付费", extra: true, group: "更多列" },
    { key: "firstPaidAt", label: "首次付款时间", extra: true, group: "更多列" },
    { key: "inviter", label: "邀请人", extra: true, group: "更多列" },
    { key: "firstSeven", label: "第 1–7 层", extra: true, group: "更多列" },
    { key: "maxDepth", label: "最深层级", extra: true, group: "更多列" },
    { key: "funds", label: "可用余额 · 提现中 · 累计充值 / 提现", extra: true, group: "更多列" },
    { key: "login", label: "在线 · 最近登录", extra: true, group: "更多列" },
  ]);

  const activeMeta = sameSubject ? data ?? lastMeta : null;
  const hasMeta = activeMeta !== null;
  const showFunds = activeMeta?.showFunds ?? false;
  const fundsVisibility = activeMeta?.fundsVisibility ?? "NONE";
  const showIp = activeMeta?.showIp ?? false;
  const inviterAvailable = relation !== "DIRECT";

  const pickerColumns = useMemo(() => ({
    ...columns,
    all: columns.all.filter((column) =>
      (column.key !== "inviter" || inviterAvailable)
      && (column.key !== "funds" || showFunds),
    ),
  }), [columns, inviterAvailable, showFunds]);

  const statusVisible = columns.isVisible("status");
  const layerVisible = columns.isVisible("layer");
  const totalVisible = columns.isVisible("total");
  const directIndirectVisible = columns.isVisible("directIndirect");
  const selfPaymentVisible = columns.isVisible("selfPayment");
  const firstPaidVisible = columns.isVisible("firstPaidAt");
  const inviterVisible = inviterAvailable && columns.isVisible("inviter");
  const firstSevenVisible = columns.isVisible("firstSeven");
  const maxDepthVisible = columns.isVisible("maxDepth");
  const fundsVisible = showFunds && columns.isVisible("funds");
  const loginVisible = columns.isVisible("login");
  const registeredVisible = columns.isVisible("registered");

  const colCount = 1
    + Number(statusVisible)
    + Number(layerVisible)
    + Number(totalVisible)
    + (directIndirectVisible ? 2 : 0)
    + Number(selfPaymentVisible)
    + Number(firstPaidVisible)
    + Number(inviterVisible)
    + Number(firstSevenVisible)
    + Number(maxDepthVisible)
    + (fundsVisible ? 3 : 0)
    + Number(loginVisible)
    + Number(registeredVisible);

  const switchRelation = (next: TeamRelation) => {
    if (next === relation) return;
    pendingFocusRef.current = null;
    setRelation(next);
    // 切页签清掉冲突的层级条件（PRD 4.2）：直接邀请无层级筛选，间接邀请从第 2 层起。
    if (next === "DIRECT") {
      setLayer(undefined);
      setDraftLayer("");
    } else if (next === "INDIRECT" && layer === 1) {
      setLayer(undefined);
      setDraftLayer("");
    }
    setPage(1);
    setError("");
    setForbidden("");
    setLoading(true);
  };

  const handlePaymentChange = (next: PaymentFilter) => {
    if (next === paymentStatus) return;
    pendingFocusRef.current = null;
    setPaymentStatus(next);
    setPage(1);
  };

  const handleSortChange = (next: TeamSort) => {
    pendingFocusRef.current = null;
    setSortBy(next);
    setSortDirection(next === "DEFAULT" ? "ASC" : (sortBy === "DEFAULT" ? "DESC" : sortDirection));
    setPage(1);
  };

  const handleDirectionToggle = () => {
    pendingFocusRef.current = null;
    setSortDirection((cur) => (cur === "DESC" ? "ASC" : "DESC"));
    setPage(1);
  };

  const openMorePopover = (nextOpen: boolean) => {
    if (nextOpen) {
      setDraftLayer(layer !== undefined ? String(layer) : "");
      setDraftVRank(vRank);
    }
    setMoreOpen(nextOpen);
  };

  const applyMoreFilters = () => {
    pendingFocusRef.current = null;
    const parsedLayer = relation === "DIRECT" || !draftLayer ? undefined : Number(draftLayer);
    setLayer(parsedLayer);
    setVRank(draftVRank);
    setPage(1);
    setMoreOpen(false);
  };

  const clearFilters = () => {
    pendingFocusRef.current = null;
    setPaymentStatus("ALL");
    setDraftKeyword("");
    setKeyword("");
    setLayer(undefined);
    setVRank("");
    setDraftLayer("");
    setDraftVRank("");
    setPage(1);
  };

  const navigate = (member: string, column: "member" | "inviter") => {
    onProfileNavigate?.(member, column);
    onClose();
  };

  // 手动刷新与局部重试共用当前页和原版本。换版由上面的 409 分支通知列表。
  const refreshMembers = () => {
    if (loading) return;
    setLoading(true);
    setRetryTick((tick) => tick + 1);
  };

  const handleClose = () => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest(".rd-drawer")) {
      const target = returnFocus?.();
      if (target?.isConnected) target.focus({ preventScroll: true });
    }
    onClose();
  };

  const isLoading = loading || (!data && !error && !forbidden && !outOfScope && Boolean(targetId));
  const isRefreshing = isLoading && data !== null && data.status !== "UNAVAILABLE";
  const isFirstLoading = isLoading && !hasMeta && (!sameSubject || !rootStats);
  const records = data?.records ?? [];
  const hasFilters = paymentStatus !== "ALL" || keyword !== "" || layer !== undefined || vRank !== "";
  const canClear = hasFilters || draftKeyword !== "";
  const moreFilterCount = Number(layer !== undefined && relation !== "DIRECT") + Number(vRank !== "");
  const isEmpty = records.length === 0 && data?.status === "AVAILABLE";
  const isPartialEmpty = data?.status === "PARTIAL" && records.length === 0;
  const hasUnnavigable = records.some((row) => !row.navigable);
  const showScopeHint = !isFirstLoading && !forbidden && !outOfScope && (scope === "support" || scopedReader || hasUnnavigable);

  const fundsReadableRows = fundsVisible ? records.filter((row) => !row.fundsOutOfScope).length : 0;
  const fundErrorRows = fundsVisible ? records.filter((row) => !row.fundsOutOfScope && row.funds?.status === "ERROR").length : 0;
  const allFundsFailed = fundsReadableRows > 0 && fundErrorRows === fundsReadableRows;
  const partialFundsFailed = fundErrorRows > 0 && !allFundsFailed;
  const fundsScopeNote = fundsVisibility === "OWN_CUSTOMERS" ? "只显示你名下客户的资金。" : "";

  const effectiveTeam = data?.team ?? team;
  const fresh = effectiveTeam ? teamFreshness(effectiveTeam, freshNow) : null;
  const rootView = sameSubject && rootStats ? teamStatsView(rootStats) : null;
  const readTime = data?.readAt ? businessListTime(data.readAt) : null;
  const readAtText = readTime?.iso
    ? (businessStamp(freshNow).slice(0, 10) === readTime.full.slice(0, 10) ? readTime.full.slice(11) : readTime.full)
    : null;
  const showReadAtLine = Boolean((fundsVisible || loginVisible) && readAtText && readTime?.iso);
  const readAtLabel = fundsVisible && loginVisible ? "资金与在线" : fundsVisible ? "资金" : "在线";

  // 从资料页返回抽屉恢复到原页后，一次性把焦点落回原成员或邀请人链接；那人已不在本页时留在抽屉（F02 / ST-56）。
  useEffect(() => {
    if (!open || !pendingFocusRef.current || isLoading || !data) return;
    const raf = window.requestAnimationFrame(() => {
      const target = pendingFocusRef.current;
      if (!target) return;
      pendingFocusRef.current = null;
      const table = document.getElementById(tableId);
      const drawer = table?.closest<HTMLElement>(".rd-drawer")
        ?? document.querySelector<HTMLElement>('.rd-drawer[data-state="open"]');
      const active = document.activeElement;
      if (active && active !== document.body && drawer && !drawer.contains(active)) return;
      const selector = target.column === "inviter"
        ? `[data-inviter-cell="${CSS.escape(target.member)}"] .c1-inviter-link`
        : `[data-member-cell="${CSS.escape(target.member)}"] .cust-cell-face[data-link]`;
      const link = table?.querySelector<HTMLElement>(selector);
      if (link) {
        link.focus();
        link.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (drawer && (!active || !drawer.contains(active))) {
        drawer.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, data, isLoading, tableId]);

  // 分页：首屏加载、失败、无权、移出范围或 0 人时不渲染（probe §6）；PARTIAL 写「已读到 N 人」；同屏去重（DP-61）。
  const pagingTotal = previous?.result.total ?? null;
  const pagingView = previous?.view ?? view;
  const showPager = !isFirstLoading && !forbidden && !outOfScope && !error && pagingTotal !== null && pagingTotal > 0;
  const lastReadablePage = pagingTotal == null ? 1 : Math.max(1, Math.ceil(pagingTotal / pagingView.pageSize));
  const matchesRoot = previous?.result.status === "AVAILABLE" && pagingView.relation === "ALL"
    && !pagingView.keyword && pagingView.layer === undefined && !pagingView.vRank
    && ((pagingView.paymentStatus === "ALL" && pagingTotal === rootView?.total.count.value)
      || (pagingView.paymentStatus === "PAID" && pagingTotal === rootView?.total.paidCount.value));
  const pagerRangeLabel = previous?.result.status === "PARTIAL" && pagingTotal !== null
    ? `已读到 ${fmtNum(pagingTotal)} 人`
    : (!matchesRoot && pagingTotal !== null ? `共 ${fmtNum(pagingTotal)} 人` : undefined);

  const identity = sameSubject ? rootIdentity : null;
  const displayName = identity?.name ?? (subject?.name.trim() || "");
  const displayUserNo = identity?.userNo ?? subject?.userNo ?? "";

  const drawerExplain = sortBy === "DEFAULT"
    ? "直接邀请为第 1 层，间接邀请为第 2 层及以下全部，全部含所有层。默认按层级从低到高、同层新注册在前、再按用户编码排列。"
    : `直接邀请为第 1 层，间接邀请为第 2 层及以下全部，全部含所有层。当前按「${TEAM_SORT_LABELS[sortBy]}」${sortDirection === "DESC" ? "从多到少" : "从少到多"}排列，缺值排在最后。`;

  const maxLayerOption = Math.max(10, Math.min(50, rootStats?.maxDepth ?? 0), layer ?? 0);
  const layerOptions = useMemo(() => {
    if (relation === "DIRECT") return [{ value: "", label: "仅第 1 层" }];
    const start = relation === "ALL" ? 1 : 2;
    const opts = [{ value: "", label: relation === "ALL" ? "全部层级" : "全部间接层级" }];
    for (let lv = start; lv <= maxLayerOption; lv += 1) {
      opts.push({ value: String(lv), label: `第 ${lv} 层` });
    }
    return opts;
  }, [relation, maxLayerOption]);

  const vRankOptions = useMemo(
    () => [{ value: "", label: "全部团队等级" }, ...TEAM_V_RANKS.map((rank) => ({ value: rank, label: rank }))],
    [],
  );

  const totalSortMark = sortBy !== "DEFAULT" && (
    sortBy === "TEAM_COUNT"
    || sortBy === "TEAM_PAID_COUNT"
    || sortBy === "TEAM_AMOUNT_USDT"
    || (sortBy === "DIRECT_PAID_COUNT" && !directIndirectVisible)
  ) ? <TeamSortMark sort={sortBy} direction={sortDirection} /> : undefined;

  const directSortMark = sortBy === "DIRECT_PAID_COUNT" && directIndirectVisible
    ? <TeamSortMark sort="DIRECT_PAID_COUNT" direction={sortDirection} />
    : undefined;

  const relationLabel = relation === "DIRECT" ? "直接邀请" : relation === "INDIRECT" ? "间接邀请" : "全部团队";
  const emptyFilterParts = [
    paymentStatus === "PAID" && "已付费",
    paymentStatus === "UNPAID" && "未付费",
    keyword && `含「${keyword}」`,
    layer !== undefined && relation !== "DIRECT" && `第 ${layer} 层`,
    vRank && `团队等级 ${vRank}`,
  ].filter(Boolean) as string[];

  useEvenGaps(tableId, [open, hasMeta, data, isLoading, colCount, pageSize, sortBy, sortDirection]);

  return (
    <Drawer
      wide
      open={open && Boolean(subject)}
      onClose={handleClose}
      title="邀请名单"
      icon={Users}
      tone="role-3"
      explain={drawerExplain}
      sub={!outOfScope && subject ? (
        <>
          {displayName && <span className="inv-drawer-who">{displayName}</span>}
          {displayName && <span aria-hidden>·</span>}
          <span data-mono="">{displayUserNo}</span>
        </>
      ) : undefined}
      footer={showPager && pagingTotal !== null ? (
        <div className="inv-drawer-footer">
          <Pager
            label="邀请名单"
            sizeLabel="邀请名单"
            total={pagingTotal}
            page={pagingView.page}
            pageSize={pagingView.pageSize}
            sizes={INVITEE_PAGE_SIZES}
            loading={isLoading}
            hideTotal
            rangeLabel={pagerRangeLabel}
            canNext={pagingView.page < lastReadablePage}
            onPage={(nextPage) => {
              if (nextPage === page || (nextPage > page && nextPage > lastReadablePage)) return;
              pendingFocusRef.current = null;
              setLoading(true);
              setPage(Math.min(nextPage, lastReadablePage));
            }}
            onPageSize={(size) => {
              const nextSize = size as InviteePageSize;
              if (nextSize === pageSize && page === 1) return;
              pendingFocusRef.current = null;
              setLoading(true);
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        </div>
      ) : undefined}
    >
      <div className="tm-drawer-body">
        {outOfScope ? (
          <div className="tm-state-box" role="status">
            <div className="tm-state-title">客户不在你的范围</div>
            <p className="tm-state-detail">这位客户已转出你的查看范围，名单已关闭，之前读到的内容不再显示。</p>
            <div className="tm-state-actions">
              <Button size="sm" onClick={handleClose}>关闭</Button>
            </div>
          </div>
        ) : forbidden ? (
          <div className="tm-state-box" role="status">
            <div className="tm-state-title">
              <Lock size={16} strokeWidth={1.9} aria-hidden />
              无权查看
            </div>
            <p className="tm-state-detail">
              {forbidden === "support-team"
                ? "需要「客户资料 · 团队与互动」权限，请联系管理员在「角色管理」里开通。"
                : "当前账号没有查看团队统计和邀请名单的权限，请联系超级管理员。"}
            </p>
          </div>
        ) : (
          <>
            {/* 根汇总条：第 2 层色阶舱，首屏骨架、有数后常显且不随筛选与页签变。 */}
            {(isFirstLoading || rootView) && (
              <div className="tm-sum" aria-label="团队汇总">
                <div className="tm-sum-it">
                  <span className="tm-sum-k">团队</span>
                  {rootView ? (
                    <span className="tm-sum-v">
                      {rootView.total.count.value === null ? (
                        <TeamDash reason={rootView.total.count.reason} />
                      ) : (
                        <>{fmtNum(rootView.total.count.value)}<small>人</small></>
                      )}
                    </span>
                  ) : <span className="tm-sum-sk" />}
                </div>
                <div className="tm-sum-it">
                  <span className="tm-sum-k">付费</span>
                  {rootView ? (
                    <span className="tm-sum-v">
                      {rootView.total.paidCount.value === null ? (
                        <TeamDash reason={rootView.total.paidCount.reason} />
                      ) : (
                        <>{fmtNum(rootView.total.paidCount.value)}<small>人</small></>
                      )}
                    </span>
                  ) : <span className="tm-sum-sk" />}
                </div>
                <div className="tm-sum-it">
                  <span className="tm-sum-k">订单额</span>
                  {rootView ? (
                    <span className="tm-sum-v">
                      {rootView.total.amountUsdt.value === null ? (
                        <TeamDash reason={rootView.total.amountUsdt.reason} />
                      ) : (
                        <><TeamAmountText raw={rootView.total.amountUsdt.value} lead /><small>USDT</small></>
                      )}
                    </span>
                  ) : <span className="tm-sum-sk is-wide" />}
                </div>
                <div className="tm-sum-it" data-last="">
                  <span className="tm-sum-k">最深</span>
                  {rootView ? (
                    <span className="tm-sum-v">
                      {rootView.maxDepth.value === null ? (
                        rootView.maxDepth.reason ? <TeamDash reason={rootView.maxDepth.reason} /> : <span className="tm-plain-dash">—</span>
                      ) : (
                        <><small className="tm-sum-pre">第</small>{fmtNum(rootView.maxDepth.value)}<small>层</small></>
                      )}
                    </span>
                  ) : <span className="tm-sum-sk" />}
                </div>
                <div className="tm-sum-asof">
                  {rootView && fresh ? (
                    <>
                      <span className="tm-sum-a1" data-tone={fresh.state === "delayed" || fresh.state === "failed" ? "warn" : undefined}>
                        {fresh.state === "delayed" || fresh.state === "failed"
                          ? <TriangleAlert size={13} strokeWidth={2} aria-hidden />
                          : <Clock3 size={13} strokeWidth={1.9} aria-hidden />}
                        {!isFirstLoading && !error && fresh.state === "delayed" ? "统计延迟"
                          : !isFirstLoading && !error && fresh.state === "failed" ? "更新失败"
                            : fresh.text}
                      </span>
                      <span className="tm-sum-a2">按当前邀请关系统计，和奖励结算记录不一定一致</span>
                      {showReadAtLine && readTime?.iso && (
                        <span className="tm-sum-a2 tm-sum-readat">
                          {readAtLabel}读取于 <time dateTime={readTime.iso} title={readTime.full}>{readAtText}</time>（{zoneLabel}）
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="tm-sum-a2">正在读取团队统计…</span>
                  )}
                </div>
              </div>
            )}

            {/* Row A：三页签（不带数字）+ 排序 + 显示更多列 */}
            <div className="tm-row-a">
              <PageTabs
                label="邀请关系"
                ids={tabIds}
                value={relation}
                onChange={switchRelation}
                items={[
                  { value: "DIRECT", label: "直接邀请" },
                  { value: "INDIRECT", label: "间接邀请" },
                  { value: "ALL", label: "全部" },
                ]}
              />
              <div className="tm-row-a-right">
                <TeamSortControls
                  sort={sortBy}
                  direction={sortDirection}
                  disabled={isLoading}
                  label="邀请名单排序"
                  onSortChange={handleSortChange}
                  onDirectionToggle={handleDirectionToggle}
                />
                <ColumnPicker
                  columns={pickerColumns}
                  title="显示更多列"
                  sub="按账号记住你的选择；用户列不能关。"
                  groupHints={{ 更多列: "付款相关只显示，不能点" }}
                />
              </div>
            </div>

            {/* Row B：付费情况分段 + 关键字 + 更多筛选弹层 + 清除筛选 */}
            <div className="tm-fbar" role="search" aria-label="筛选邀请名单">
              <span className="tm-flab">付费情况</span>
              <Segments
                label="付费情况"
                value={paymentStatus}
                onChange={handlePaymentChange}
                items={[
                  { value: "ALL", label: "全部" },
                  { value: "PAID", label: "已付费" },
                  { value: "UNPAID", label: "未付费" },
                ]}
              />
              <div className="tm-search-wrap">
                <Search size={14} className="tm-search-ico" aria-hidden />
                <input
                  type="search"
                  className="tm-search-input"
                  aria-label="按编码、昵称或手机号搜索成员"
                  placeholder="编码、昵称或手机号"
                  value={draftKeyword}
                  onChange={(event) => setDraftKeyword(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      const trimmed = draftKeyword.trim();
                      if (trimmed !== keyword) {
                        setKeyword(trimmed);
                        setPage(1);
                      }
                    }
                  }}
                />
              </div>
              <Popover.Root open={moreOpen} onOpenChange={openMorePopover}>
                <Popover.Trigger asChild>
                  <Button icon={<Filter size={13} aria-hidden />} aria-expanded={moreOpen}>
                    更多筛选
                    {moreFilterCount > 0 && <span className="tm-filter-cnt">{moreFilterCount}</span>}
                  </Button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content className="rd-pop tm-filter-pop" align="start" sideOffset={6} collisionPadding={12}>
                    <h3>更多筛选</h3>
                    <p className="tm-filter-pop-sub">和上面的付费情况、关键字一起生效。</p>
                    <div className="tm-filter-pop-field">
                      <label htmlFor={layerSelectId}>层级</label>
                      <Select
                        id={layerSelectId}
                        aria-label="层级"
                        value={relation === "DIRECT" ? "" : draftLayer}
                        disabled={relation === "DIRECT"}
                        onChange={setDraftLayer}
                        options={layerOptions}
                      />
                      {relation === "DIRECT" && (
                        <p className="tm-filter-pop-hint">直接邀请页签没有这一项。</p>
                      )}
                    </div>
                    <div className="tm-filter-pop-field">
                      <label htmlFor={vRankSelectId}>团队等级</label>
                      <Select
                        id={vRankSelectId}
                        aria-label="团队等级"
                        value={draftVRank}
                        onChange={setDraftVRank}
                        options={vRankOptions}
                      />
                    </div>
                    <div className="tm-filter-pop-foot">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!draftLayer && !draftVRank}
                        onClick={() => { setDraftLayer(""); setDraftVRank(""); }}
                      >
                        清除这两项
                      </Button>
                      <div className="tm-filter-pop-actions">
                        <Button size="sm" onClick={() => setMoreOpen(false)}>取消</Button>
                        <Button variant="primary" size="sm" onClick={applyMoreFilters}>应用</Button>
                      </div>
                    </div>
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
              <Button variant="ghost" disabled={!canClear} onClick={clearFilters}>清除筛选</Button>
            </div>

            {moreFilterCount > 0 && (
              <div className="tm-chips">
                <span>已应用</span>
                {layer !== undefined && relation !== "DIRECT" && (
                  <span className="rd-chip">
                    层级 第 {layer} 层
                    <button
                      type="button"
                      className="rd-chip-x"
                      aria-label={`移除条件 层级 第 ${layer} 层`}
                      onClick={() => { setLayer(undefined); setPage(1); }}
                    >
                      <X size={12} aria-hidden />
                    </button>
                  </span>
                )}
                {vRank && (
                  <span className="rd-chip">
                    团队等级 {vRank}
                    <button
                      type="button"
                      className="rd-chip-x"
                      aria-label={`移除条件 团队等级 ${vRank}`}
                      onClick={() => { setVRank(""); setPage(1); }}
                    >
                      <X size={12} aria-hidden />
                    </button>
                  </span>
                )}
              </div>
            )}

            {/* 409 换版联动提示条与统计延迟 / 更新失败刷新提示条 */}
            {teamUpdatedNotice && (
              <Notice tone="ok">
                <b>统计已更新到 {teamUpdatedNotice.asOfText}。</b>按原来的页签、筛选和排序回到第 1 页重读，没有把两份统计拼在一张表里。
              </Notice>
            )}
            {!isFirstLoading && !error && fresh?.state === "delayed" && (
              <Notice
                tone="warn"
                action={(
                  <Button
                    size="sm"
                    icon={<RefreshCw size={13} aria-hidden />}
                    loading={isLoading}
                    onClick={refreshMembers}
                  >
                    刷新
                  </Button>
                )}
              >
                <b>{fresh.text}。</b>团队人数、付费人数和订单额停在这一刻，刷新只重读，不会触发重算。
              </Notice>
            )}
            {!isFirstLoading && !error && fresh?.state === "failed" && (
              <Notice
                tone="warn"
                action={(
                  <Button
                    size="sm"
                    icon={<RefreshCw size={13} aria-hidden />}
                    loading={isLoading}
                    onClick={refreshMembers}
                  >
                    刷新
                  </Button>
                )}
              >
                <b>{fresh.text}。</b>最近一次团队统计没有算完，下一份算好后刷新就能看到。
              </Notice>
            )}

            {/* 客服裁剪与查看范围提示 */}
            {showScopeHint && (
              <div className="tm-scope-hint">
                <Info size={14} strokeWidth={1.9} aria-hidden />
                <span>
                  <b>只筛你能查看的成员。</b>
                  带下划线的成员在你的查看范围内，可点开资料；其余只显示基本资料和团队人数，付款相关写「—」。
                  {fundsVisibility === "OWN_CUSTOMERS" ? "资金列只显示你名下的客户。" : ""}
                </span>
              </div>
            )}

            <div {...tabIds.panel(relation)} className="inv-drawer-pane">
              {error ? (
                <div className="tm-state-box" role="alert">
                  <div className="tm-state-title">邀请名单加载失败</div>
                  <p className="tm-state-detail">{error || "这次没读出名单和团队汇总，点「重试」再读一次。"}</p>
                  <div className="tm-state-actions">
                    <Button size="sm" loading={isRefreshing} onClick={refreshMembers}>重试</Button>
                  </div>
                </div>
              ) : (
                <>
                  {data?.status === "PARTIAL" && !isPartialEmpty && (
                    <Notice tone="warn" action={<Button size="sm" loading={isRefreshing} onClick={refreshMembers}>重试</Button>}>
                      <b>名单只读到一部分。</b>其余成员这次没读出来，只能翻已读到的部分；上方团队汇总来自完整统计，照常。
                    </Notice>
                  )}
                  {allFundsFailed && (
                    <Notice tone="warn" title="资金加载失败" action={<Button size="sm" loading={isRefreshing} onClick={refreshMembers}>重试</Button>}>
                      可用余额、提现中和累计数据加载失败，其余资料照常。点「重试」重新加载这一页。
                    </Notice>
                  )}
                  {partialFundsFailed && (
                    <Notice tone="neutral" action={<Button size="sm" loading={isRefreshing} onClick={refreshMembers}>重试</Button>}>
                      部分成员的资金暂时没读出来，其余资料照常。
                    </Notice>
                  )}

                  {isEmpty ? (
                    <div className="tm-state-box" role="status">
                      <div className="tm-state-title">
                        {hasFilters
                          ? "没有符合筛选的成员"
                          : relation === "DIRECT"
                            ? "暂无直接邀请成员"
                            : relation === "INDIRECT"
                              ? "暂无间接邀请成员"
                              : "暂无团队成员"}
                      </div>
                      <p className="tm-state-detail">
                        {hasFilters
                          ? `${relationLabel}里没有符合条件的成员（${emptyFilterParts.join("、")}）。上方团队汇总不随筛选变。`
                          : relation === "DIRECT"
                            ? "这位用户还没有直接邀请注册的成员。"
                            : relation === "INDIRECT"
                              ? "这位用户的直接邀请成员还没有继续邀请他人。"
                              : "这位用户还没有邀请注册的团队成员。"}
                      </p>
                      {hasFilters && (
                        <div className="tm-state-actions">
                          <Button size="sm" onClick={clearFilters}>清除筛选</Button>
                        </div>
                      )}
                    </div>
                  ) : isPartialEmpty ? (
                    <div className="tm-state-box" role="status">
                      <div className="tm-state-title">这一页的成员暂时读不到</div>
                      <p className="tm-state-detail">
                        {page > 1
                          ? "部分邀请关系暂时无法读取，可稍后重试，或回到第 1 页查看已读到的成员。"
                          : "部分邀请关系暂时无法读取，可稍后重试。"}
                      </p>
                      <div className="tm-state-actions">
                        <Button size="sm" loading={isRefreshing} onClick={refreshMembers}>重试</Button>
                        {page > 1 && (
                          <Button size="sm" onClick={() => { setLoading(true); setPage(1); }}>回到第 1 页</Button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="inv-drawer-table">
                      {isLoading && <span className="rd-sr-only" role="status">正在加载邀请名单…</span>}
                      <Table
                        id={tableId}
                        label={`${relationLabel}名单`}
                        density="compact"
                        className="inv-list-table"
                        aria-busy={isLoading}
                      >
                        <thead>
                          <Tr>{gapped("th", [
                            <Th key="user" sticky="start" className="inv-col-user">用户</Th>,
                            statusVisible && <Th key="status" className="inv-col-status">状态 · 等级</Th>,
                            layerVisible && <Th key="layer" className="inv-col-layer">层级</Th>,
                            totalVisible && (
                              <Th key="total" align="right" className="tm-col-num" title="这位成员自己的团队统计：上行付费与总人数，下行团队累计订单额（USDT），只显示，不能点。">
                                <TeamTh align="right" main="团队合计" sortMark={totalSortMark} sub="付费 / 共 · 订单额 USDT" />
                              </Th>
                            ),
                            directIndirectVisible && (
                              <Th key="direct" align="right" className="tm-col-num" title="这位成员的直接邀请（第 1 层）人数、付费人数和订单额（USDT），只显示，不能点。">
                                <TeamTh align="right" main="直接邀请" sortMark={directSortMark} sub="第 1 层" />
                              </Th>
                            ),
                            directIndirectVisible && (
                              <Th key="indirect" align="right" className="tm-col-num" title="这位成员的间接邀请（第 2 层及以下）人数、付费人数和订单额（USDT），只显示，不能点。">
                                <TeamTh align="right" main="间接邀请" sub="第 2 层及以下" />
                              </Th>
                            ),
                            selfPaymentVisible && (
                              <Th key="selfPayment" title="这位成员本人的付费状态、累计有效付款订单额（USDT）和单数，只显示，不能点。">
                                <TeamTh main="本人付费" sub="订单额 USDT · 单数" />
                              </Th>
                            ),
                            firstPaidVisible && (
                              <Th key="firstPaidAt" title="这位成员首笔有效付款订单的时间。">
                                <TeamTh main="首次付款时间" sub={zoneLabel} />
                              </Th>
                            ),
                            inviterVisible && (
                              <Th key="inviter" title={TEAM_INVITER_HEADER_TITLE}>
                                邀请人
                              </Th>
                            ),
                            firstSevenVisible && (
                              <Th key="firstSeven" align="right" className="tm-col-num" title={TEAM_FIRST_SEVEN_HEADER_TITLE}>
                                <TeamTh align="right" main="第 1–7 层" sub="付费 / 共 · 订单额 USDT" />
                              </Th>
                            ),
                            maxDepthVisible && (
                              <Th key="maxDepth" title="这位成员团队中最远一位未删除成员所在的层，没有成员写「—」。">
                                最深层级
                              </Th>
                            ),
                            fundsVisible && (
                              <Th key="balance" align="right" className="inv-col-num" title={`${fundsScopeNote}钱包里现在能用的钱：上面 USDT，下面 UVT。`}>
                                可用余额
                              </Th>
                            ),
                            fundsVisible && (
                              <Th key="unfinished" align="right" className="inv-col-num" title={`${fundsScopeNote}钱已从余额扣出、还没到账也没退回的提现，下面是笔数。`}>
                                <span className="inv-th-two">提现中<span>（USDT）</span></span>
                              </Th>
                            ),
                            fundsVisible && (
                              <Th key="totals" align="right" className="inv-col-num" title={`${fundsScopeNote}上面是已入账的充值，下面是已到账的提现本金，各带笔数；状态未确认时写「—」。`}>
                                <span className="inv-th-two">累计充值 / 提现<span>（USDT）</span></span>
                              </Th>
                            ),
                            loginVisible && (
                              <Th
                                key="login"
                                className="inv-col-login"
                                title={showIp
                                  ? "第一行是当前登录设备和在线情况；第二行是最近一次登录的时间和 IP。"
                                  : "第一行是当前登录设备和在线情况；第二行是最近一次登录的时间。"}
                              >
                                在线 · 最近登录
                              </Th>
                            ),
                            registeredVisible && (
                              <Th key="registered" className="inv-col-reg">
                                <TeamTh main="注册日期" sub={zoneLabel} />
                              </Th>
                            ),
                          ])}</Tr>
                        </thead>
                        <tbody inert={isRefreshing}>
                          {isLoading && !isRefreshing ? (
                            <TableLoading columns={colCount * 2 - 1} rows={Math.min(pageSize, 8)} />
                          ) : records.map((row) => {
                            const nickname = operatorNicknameText(row.nickname ?? "");
                            const target = memberHref(row, scope, canOpenUserDetail, returnTo);
                            const href = scope === "support" && target && !reach(target, ["service_m1_read", "service_m3_read"]) ? null : target;
                            const canOpenViaCallback = scope === "support" && row.navigable && row.customerId != null && Boolean(onOpenCustomer);
                            const stats = teamStatsView(row.teamStats);
                            const invTarget = inviterHref(row.inviter, scope, canOpenUserDetail, returnTo);
                            const invLink = scope === "support" && invTarget && !reach(invTarget, ["service_m1_read", "service_m3_read"]) ? null : invTarget;
                            return (
                              <Tr key={`${row.layer}:${row.userNo}`}>{gapped("td", [
                                <Td key="user" sticky="start" className="inv-col-user inv-td-user" data-member-cell={row.userNo}>
                                  <CustomerCell
                                    row={{
                                      nickname,
                                      userNo: row.userNo,
                                      ...(row.navigable && Object.hasOwn(row, "phoneFull") ? { phoneFull: row.phoneFull } : {}),
                                      ...(row.navigable && Object.hasOwn(row, "phoneMasked") ? { phoneMasked: row.phoneMasked } : {}),
                                    }}
                                    href={canOpenViaCallback ? undefined : href ?? undefined}
                                    onActivate={canOpenViaCallback ? () => onOpenCustomer?.(String(row.customerId)) : undefined}
                                    onNavigate={() => navigate(row.userNo, "member")}
                                  />
                                </Td>,
                                statusVisible && (
                                  <Td key="status" className="inv-col-status inv-td-status">
                                    <StatusLevelCell status={row.status} level={row.level} />
                                  </Td>
                                ),
                                layerVisible && (
                                  <Td key="layer" className="inv-col-layer inv-td-layer">
                                    <span className="inv-layer-text">第 {row.layer} 层</span>
                                  </Td>
                                ),
                                totalVisible && (
                                  <Td key="total" align="right" className="tm-col-num">
                                    <TeamMemberGroupCell
                                      group={stats.total}
                                      teamStatus={row.teamStatus}
                                      navigable={row.navigable}
                                      leadCount={sortBy === "TEAM_COUNT"}
                                      leadPaid={sortBy === "TEAM_PAID_COUNT"}
                                      leadAmount={sortBy === "TEAM_AMOUNT_USDT"}
                                      align="right"
                                    />
                                  </Td>
                                ),
                                directIndirectVisible && (
                                  <Td key="direct" align="right" className="tm-col-num">
                                    <TeamMemberGroupCell
                                      group={stats.direct}
                                      teamStatus={row.teamStatus}
                                      navigable={row.navigable}
                                      leadPaid={sortBy === "DIRECT_PAID_COUNT"}
                                      align="right"
                                    />
                                  </Td>
                                ),
                                directIndirectVisible && (
                                  <Td key="indirect" align="right" className="tm-col-num">
                                    <TeamMemberGroupCell
                                      group={stats.indirect}
                                      teamStatus={row.teamStatus}
                                      navigable={row.navigable}
                                      align="right"
                                    />
                                  </Td>
                                ),
                                selfPaymentVisible && (
                                  <Td key="selfPayment">
                                    <TeamMemberPaymentCell
                                      payment={stats.payment}
                                      teamStatus={row.teamStatus}
                                      navigable={row.navigable}
                                    />
                                  </Td>
                                ),
                                firstPaidVisible && (
                                  <Td key="firstPaidAt">
                                    <TeamMemberFirstPaidCell
                                      payment={stats.payment}
                                      teamStatus={row.teamStatus}
                                      navigable={row.navigable}
                                    />
                                  </Td>
                                ),
                                inviterVisible && (
                                  <Td key="inviter" data-inviter-cell={row.userNo}>
                                    <TeamMemberInviterCell
                                      inviter={row.inviter}
                                      href={invLink}
                                      onOpenCustomer={scope === "support" ? onOpenCustomer : undefined}
                                      onNavigate={() => navigate(row.userNo, "inviter")}
                                    />
                                  </Td>
                                ),
                                firstSevenVisible && (
                                  <Td key="firstSeven" align="right" className="tm-col-num">
                                    <TeamMemberGroupCell
                                      group={stats.firstSeven}
                                      teamStatus={row.teamStatus}
                                      navigable={row.navigable}
                                      align="right"
                                    />
                                  </Td>
                                ),
                                maxDepthVisible && (
                                  <Td key="maxDepth">
                                    {!row.navigable ? (
                                      <span className="tm-plain-dash">—</span>
                                    ) : row.teamStatus === "PENDING" ? (
                                      <TeamPending hideIcon />
                                    ) : stats.maxDepth.value !== null ? (
                                      <span className="inv-layer-text">第 {fmtNum(stats.maxDepth.value)} 层</span>
                                    ) : stats.maxDepth.reason ? (
                                      <TeamDash reason={stats.maxDepth.reason} />
                                    ) : (
                                      <span className="tm-plain-dash">—</span>
                                    )}
                                  </Td>
                                ),
                                fundsVisible && (
                                  <Td key="balance" align="right" className="inv-col-num inv-td-num">
                                    {row.fundsOutOfScope ? (
                                      <TeamDash
                                        reason={DRAWER_FUNDS_OUT_OF_SCOPE_REASON}
                                        tone="muted"
                                        ariaLabel={DRAWER_FUNDS_OUT_OF_SCOPE_ARIA}
                                      />
                                    ) : (
                                      <BalanceCell
                                        funds={row.funds}
                                        alone={!allFundsFailed}
                                        failedReason={allFundsFailed ? DRAWER_ALL_FUNDS_FAILED_REASON : DRAWER_FUND_FAILED_REASON}
                                      />
                                    )}
                                  </Td>
                                ),
                                fundsVisible && (
                                  <Td key="unfinished" align="right" className="inv-col-num inv-td-num">
                                    {row.fundsOutOfScope ? (
                                      <TeamDash
                                        reason={DRAWER_FUNDS_OUT_OF_SCOPE_REASON}
                                        tone="muted"
                                        ariaLabel={DRAWER_FUNDS_OUT_OF_SCOPE_ARIA}
                                      />
                                    ) : (
                                      <UnfinishedCell funds={row.funds} name={nickname || row.userNo} />
                                    )}
                                  </Td>
                                ),
                                fundsVisible && (
                                  <Td key="totals" align="right" className="inv-col-num inv-td-num">
                                    {row.fundsOutOfScope ? (
                                      <TeamDash
                                        reason={DRAWER_FUNDS_OUT_OF_SCOPE_REASON}
                                        tone="muted"
                                        ariaLabel={DRAWER_FUNDS_OUT_OF_SCOPE_ARIA}
                                      />
                                    ) : (
                                      <TotalsCell funds={row.funds} />
                                    )}
                                  </Td>
                                ),
                                loginVisible && (
                                  <Td key="login" className="inv-col-login inv-td-login">
                                    <LoginCell
                                      at={row.lastLoginAt}
                                      ip={row.lastLoginIp}
                                      showIp={showIp}
                                      presence={row.presenceLine}
                                      presenceSupported
                                    />
                                  </Td>
                                ),
                                registeredVisible && (
                                  <Td key="registered" className="inv-col-reg inv-td-reg">
                                    <InviteeRegDate value={row.registeredAt} />
                                  </Td>
                                ),
                              ])}</Tr>
                            );
                          })}
                        </tbody>
                      </Table>
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </Drawer>
  );
}
