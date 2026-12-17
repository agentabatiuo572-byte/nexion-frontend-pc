"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useTeamTableColumns } from "./team-columns";
import { fetchInviteesForTeam, teamReadFailure, type TeamMembersPage, type TeamMembersQuery, type MemberInviter, type TeamMember } from "@/lib/admin/team-members-client";
import { teamFreshness, teamFreshUntil, teamGrowthView, teamMembersView, teamStatsView } from "@/lib/admin/team-display";
import { capabilityStatus, useCapabilitySnapshot, type CapabilityStatus } from "@/lib/admin/support-home-capabilities";
import { DEFAULT_TEAM_WINDOW, teamSorts, type TeamDirection, type TeamRelation, type TeamSort, type TeamStats, type TeamWindow } from "@/lib/admin/team-statistics";
import { DEFAULT_INVITEE_PAGE_SIZE, inviteesDenial, type InviteePageSize } from "@/lib/admin/invitees-client";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { canSearchCustomerPhone, customerPhoneUnavailableReason, isPhoneKeyword, isPossibleCustomerPhone } from "@/lib/admin/customer-phone";
import { useCustomerPhoneAccess } from "@/lib/admin/customer-phone-access";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { fmtNum } from "@/lib/format";
import { forgetDrawerSource } from "@/lib/nav/team-drawer-trip";
import type { InviteesDrawerProps, TeamMembersViewState } from "./invitees-drawer";

const TEAM_V_RANKS = ["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8"] as const;
type PaymentFilter = "ALL" | "PAID" | "UNPAID";
type MembersMeta = Pick<TeamMembersPage, "showFunds" | "fundsVisibility" | "showIp">;

export function memberHref(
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

export function inviterHref(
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

export type RecentMembersTarget = "total" | "direct" | { layer: number };

/** 四期 §5：只给根的确数入口使用。成员自己的团队数、小计、新付费和金额没有入口。 */
export function recentMembersView(target: RecentMembersTarget, count: number | null, teamWindow: TeamWindow,
  canReadList: boolean, current?: TeamMembersViewState): TeamMembersViewState | null {
  if (!canReadList || count === null || !Number.isSafeInteger(count) || count <= 0) return null;
  return {
    teamWindow, registeredWithin: teamWindow, relation: target === "direct" ? "DIRECT" : "ALL",
    layer: typeof target === "object" ? target.layer : undefined,
    paymentStatus: "ALL", keyword: "", vRank: "", page: 1, pageSize: current?.pageSize ?? DEFAULT_INVITEE_PAGE_SIZE,
    sortBy: current?.sortBy ?? "DEFAULT", sortDirection: current?.sortDirection ?? "ASC",
  };
}

type MembersOptions = Pick<InviteesDrawerProps, "open" | "subject" | "scope" | "initialRelation" | "initialPage"
  | "initialFocus" | "initialViewState" | "scopedReader" | "onViewStateChange" | "onTeamReadFailure" | "onCustomerMissing"> & {
  tableKey: "invitees-members-v2" | "detail-team-members-v2" | "analysis-team-members-v1";
  /** 分析页自行校验根和统计版本，未发布或没有分析接口也不退到一期。 */
  readAnalysisPage?: (query: TeamMembersQuery) => Promise<TeamMembersPage>;
  analysisDepth?: number | null;
  growthCapability?: CapabilityStatus;
  identity?: string;
  paused?: boolean;
};

export function useTeamMembers({
  open, subject, scope, initialRelation, initialPage = 1, initialViewState, initialFocus, scopedReader,
  onViewStateChange, onTeamReadFailure, onCustomerMissing, tableKey, identity = "", paused = false, readAnalysisPage, analysisDepth,
  growthCapability: suppliedCapability,
}: MembersOptions) {
  const analysis = tableKey === "analysis-team-members-v1";
  const embedded = tableKey === "detail-team-members-v2" || analysis;
  // 列表首读可能早于信号。已经打开的名单也要跟上同一轮信号，不另发能力请求。
  const signals = useCapabilitySnapshot(scope)?.data;
  const published = subject?.team?.mode === "PUBLISHED" ? subject.team : undefined;
  const growthCapability = suppliedCapability ?? (published && signals && !embedded
    ? capabilityStatus("B316", signals) : published?.growthCapability);
  const { access: phoneAccess } = useCustomerPhoneAccess(open);
  const initRelation = initialViewState?.relation ?? initialRelation;
  const initPayment = initialViewState?.paymentStatus ?? "ALL";
  const initKeyword = initialViewState?.keyword ?? "";
  const initLayer = initialViewState?.layer;
  const initVRank = initialViewState?.vRank ?? "";
  // 分析首读和详情换版期间尚未得到能力，不提前把网址和当前条件写回默认值。
  const growthEnabled = growthCapability === "supported";
  const keepGrowth = growthCapability !== "unsupported";
  const initWindow = keepGrowth ? initialViewState?.teamWindow ?? DEFAULT_TEAM_WINDOW : DEFAULT_TEAM_WINDOW;
  const initRegistered = keepGrowth ? initialViewState?.registeredWithin : undefined;
  const initSortBy = teamSorts(keepGrowth).find(key => key === initialViewState?.sortBy) ?? "DEFAULT";
  const initSortDir = initialViewState?.sortDirection ?? (initSortBy === "DEFAULT" ? "ASC" : "DESC");
  const initPage = initialViewState?.page ?? initialPage;
  const initPageSize = initialViewState?.pageSize ?? DEFAULT_INVITEE_PAGE_SIZE;

  const [relation, setRelation] = useState<TeamRelation>(initRelation);
  const [paymentStatus, setPaymentStatus] = useState<PaymentFilter>(initPayment);
  const [draftKeyword, setDraftKeyword] = useState(initKeyword);
  const [keyword, setKeyword] = useState(initKeyword);
  const [keywordBlocked, setKeywordBlocked] = useState<"" | "phone" | "format">("");
  const [layer, setLayer] = useState<number | undefined>(initLayer);
  const [pickedLayer, setPickedLayer] = useState<number>();
  const [vRank, setVRank] = useState(initVRank);
  const [teamWindow, setTeamWindow] = useState(initWindow);
  const [registration, setRegisteredWithin] = useState(initRegistered);
  const registeredWithin = growthEnabled ? registration : undefined;
  const [draftRegisteredWithin, setDraftRegisteredWithin] = useState(initRegistered);
  const [selectedSort, setSortBy] = useState<TeamSort>(initSortBy);
  const sortBy = teamSorts(growthEnabled).includes(selectedSort) ? selectedSort : "DEFAULT";
  const [sortDirection, setSortDirection] = useState<TeamDirection>(initSortDir);
  const [requestedPage, setPage] = useState(initPage);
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

  const pendingFocusRef = useRef(initialFocus ?? null);
  const activeRequest = useRef<AbortController | null>(null);

  const team = subject?.team;
  const version = team?.mode === "PUBLISHED" ? team.teamVersion : "";
  // 详情换版仍在查看同一个人。只让版本控制读取和页码，不重置查询区。
  const subjectId = open && subject ? `${identity}:${scope}:${subject.targetId}:${initialRelation}:${initialPage}:${embedded ? "" : version}` : "";
  // 每次点近期人数都会生成新的初始视图；即使对象和页签相同，也要重新应用注册筛选。
  const recentEntry = !embedded && initRegistered ? initialViewState : undefined;
  const subjectKey = useMemo(() => subjectId && { subjectId, recentEntry }, [subjectId, recentEntry]);
  const [activeKey, setActiveKey] = useState(subjectKey);
  const sameSubject = open && activeKey === subjectKey;
  const previous = sameSubject ? lastRead : null;
  const changingVersion = embedded && !analysis && sameSubject && (!version || (previous !== null && previous.result.team.teamVersion !== version));
  const page = changingVersion ? 1 : requestedPage;
  useEffect(() => {
    if (changingVersion) setPage(1);
  }, [changingVersion]);

  // 重读不改变已应用条件。条件变化时只有分页器沿用上次成功的范围。
  const requestView = useMemo<TeamMembersViewState>(() => ({
    relation, paymentStatus, keyword, layer, vRank, sortBy, sortDirection: sortBy === "DEFAULT" ? "ASC" : sortDirection, page, pageSize,
    ...(growthEnabled ? { teamWindow, registeredWithin } : {}),
  }), [relation, paymentStatus, keyword, layer, vRank, sortBy, sortDirection, page, pageSize, teamWindow, registeredWithin, growthEnabled]);
  const view = useMemo<TeamMembersViewState>(() => keepGrowth && !growthEnabled
    ? { ...requestView, teamWindow, registeredWithin: registration, sortBy: selectedSort, sortDirection } : requestView,
  [requestView, keepGrowth, growthEnabled, teamWindow, registration, selectedSort, sortDirection]);
  const data = !changingVersion && previous?.view === requestView ? previous.result : null;

  // 打开另一个对象或从另一个入口进入时重置抽屉状态。
  useEffect(() => {
    // C1 详情切回也会重连 effect；同一名单沿用已读行、展开状态和未应用的筛选草稿。
    if (scope === "c1" && tableKey === "detail-team-members-v2" && activeKey === subjectKey) return;
    setActiveKey(subjectKey);
    setLoading(false);
    const nextRel = initialViewState?.relation ?? initialRelation;
    const nextSort = initSortBy;
    const nextLayer = initialViewState?.layer;
    setRelation(nextRel);
    setPaymentStatus(initialViewState?.paymentStatus ?? "ALL");
    setDraftKeyword(initialViewState?.keyword ?? "");
    setKeyword(initialViewState?.keyword ?? "");
    setKeywordBlocked("");
    setLayer(nextRel === "DIRECT" ? undefined : nextLayer);
    setVRank(initialViewState?.vRank ?? "");
    setTeamWindow(initWindow);
    setRegisteredWithin(initRegistered);
    setDraftRegisteredWithin(initRegistered);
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

  // 名单关闭后详情仍显示摘要，只在跨过两分钟时更新，不定期重绘整档或请求名单。
  const summaryAsOf = embedded && !open && team?.mode === "PUBLISHED" ? team.teamAsOf : null;
  useEffect(() => {
    if (!open) {
      if (!summaryAsOf) return;
      const now = Date.now();
      setFreshNow(now);
      const remaining = teamFreshUntil(summaryAsOf) - now;
      if (remaining < 0) return;
      const timer = window.setTimeout(() => setFreshNow(Date.now()), remaining + 1);
      return () => window.clearTimeout(timer);
    }
    if (analysis) return; // 分析页按整页统计截至时间统一计时。
    const timer = window.setInterval(() => setFreshNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [open, summaryAsOf, analysis]);

  // 防抖和回车只应用合法条件。受限读者仍能按脱敏号和 12 位以内的数字编码查询。
  const phoneAllowed = canSearchCustomerPhone(phoneAccess, "C1_PROFILES");
  // 能力恢复后被拦的号码仍没查过，提示要一直留到回车、改写或清空。
  const keywordProblem = keywordBlocked === "format" ? "手机号请输 4 到 15 位数字，可带 +、空格或 -。这次没有查询。"
    : keywordBlocked !== "phone" ? ""
    : phoneAllowed ? "现在可以按手机号查了，这个号码还没有查询，按回车查询。"
    : `${customerPhoneUnavailableReason(phoneAccess, "teamMembers")}。这次没有查询。`;
  const submitKeyword = useCallback(() => {
    const trimmed = draftKeyword.trim();
    if (trimmed === keyword) return false;
    if (isPossibleCustomerPhone(trimmed) && !/^\d{1,12}$/.test(trimmed)) {
      // 和 C1 用户列表同一判断：不完整的号码后端会整表拒读，就地拦下。
      const blocked = !phoneAllowed ? "phone" : trimmed.length <= 32 && (isPhoneKeyword(trimmed) || /^\d{1,15}$/.test(trimmed)) ? "" : "format";
      if (blocked) {
        setKeywordBlocked(blocked);
        return false;
      }
    }
    setKeywordBlocked("");
    pendingFocusRef.current = null;
    setKeyword(trimmed);
    setPage(1);
    return true;
  }, [draftKeyword, keyword, phoneAllowed]);

  // 重读权限只更新提示。被拦的输入要等用户再编辑或按回车才提交。
  useEffect(() => {
    if (keywordBlocked || draftKeyword.trim() === keyword) return;
    const timer = window.setTimeout(submitKeyword, 300);
    return () => window.clearTimeout(timer);
  }, [draftKeyword, keyword, keywordBlocked, submitKeyword]);

  // 把当前筛选、排序、分页状态同步给外层用于 returnTo 持久化。
  const notifyViewState = useEffectEvent((state: TeamMembersViewState) => onViewStateChange?.(state));
  useEffect(() => {
    if (!subjectKey || activeKey !== subjectKey) return;
    notifyViewState(view);
  }, [activeKey, subjectKey, view]);

  const reportFailure = useEffectEvent((failure: ReturnType<typeof teamReadFailure>) => onTeamReadFailure?.(failure));
  const notifyMissing = useEffectEvent((targetId: string) => onCustomerMissing?.(targetId));
  const targetId = open && subject ? subject.targetId : "";
  const userNo = subject?.userNo;
  const read = useEffectEvent((query: TeamMembersQuery) => readAnalysisPage
    ? readAnalysisPage(query) : fetchInviteesForTeam(scope, targetId, query, team));

  useEffect(() => {
    if (paused || !open || !targetId || activeKey !== subjectKey || outOfScope) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setLoading(true);
    setError("");
    setForbidden("");

    const { page: pageNum, ...filters } = requestView;
    void read({
      ...filters, growthCapability,
      keyword: filters.keyword || undefined,
      layer: filters.relation === "DIRECT" ? undefined : filters.layer,
      vRank: filters.vRank || undefined,
      pageNum,
      signal: controller.signal,
    }).then(
      (result) => {
        if (controller.signal.aborted) return;
        if (!("team" in result) || (embedded && !analysis && result.userNo !== userNo)) {
          setLastRead(null);
          setError("暂时没读出邀请名单，请稍后重试。");
          return;
        }
        setLastRead({ view: requestView, result });
        setFreshNow(Date.now());
        setRootStats(result.teamStats);
        setRootIdentity({ name: operatorNicknameText(result.nickname ?? ""), userNo: result.userNo });
        if (result.status === "UNAVAILABLE" && analysis) return;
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
        const failure = teamReadFailure(cause);
        if (analysis) {
          setLastRead(last => failure.kind === "other" && last?.view === requestView ? last : null);
        } else if (!embedded || failure.kind !== "changed") setLastRead(null);
        reportFailure(failure);
        if (controller.signal.aborted) return;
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
          if (!embedded) announcePermissionDenied({ silent: true });
          return;
        }
        const denial = inviteesDenial(cause);
        if (denial === "session") return;
        if (denial) {
          setRootStats(null);
          setRootIdentity(null);
          setLastMeta(null);
          setForbidden(denial);
          if (!embedded) announcePermissionDenied({ silent: true });
          return;
        }
        if (failure.kind === "changed") {
          if (!analysis && (scope === "c1" || embedded) && onTeamReadFailure) return;
          setError("团队统计已更新，点「重试」加载最新统计。");
          return;
        }
        setError(supportContractReadError(cause) ?? displayAdminReadError(cause));
      },
    ).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });

    return () => controller.abort();
  }, [open, targetId, activeKey, subjectKey, outOfScope, scope, requestView, retryTick, paused, userNo, embedded, analysis, version]);

  // 列配置（按账号记偏好；用户列固定首列不进勾选列表，标题副文案写明「用户列不能关」）。
  const columns = useTeamTableColumns(tableKey, [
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

  const pickerColumns = useMemo(() => {
    const all = columns.all.filter((column) =>
      (column.key !== "inviter" || inviterAvailable)
      && (column.key !== "funds" || showFunds),
    );
    return { ...columns, all, extraSelected: all.filter(column => column.extra && columns.isVisible(column.key)).length };
  }, [columns, inviterAvailable, showFunds]);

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
    setPickedLayer(undefined);
    // 切页签清掉冲突的层级条件（PRD 4.2）：直接邀请无层级筛选，间接邀请从第 2 层起。
    if (next === "DIRECT") {
      setLayer(undefined);
      setDraftLayer("");
    } else if (next === "INDIRECT") {
      if (layer === 1) setLayer(undefined);
      if (draftLayer === "1" || (!embedded && layer === 1)) setDraftLayer("");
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

  const changeTeamWindow = (next: TeamWindow) => {
    if (!growthEnabled || next === teamWindow) return;
    pendingFocusRef.current = null;
    setTeamWindow(next);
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
    if (nextOpen && !embedded) {
      setDraftLayer(layer !== undefined ? String(layer) : "");
      setDraftVRank(vRank);
      setDraftRegisteredWithin(registeredWithin);
    }
    setMoreOpen(nextOpen);
  };

  const applyMoreFilters = () => {
    pendingFocusRef.current = null;
    const parsedLayer = relation === "DIRECT" || !draftLayer ? undefined : Number(draftLayer);
    if (parsedLayer !== layer) setPickedLayer(undefined);
    setLayer(parsedLayer);
    setVRank(draftVRank);
    setRegisteredWithin(draftRegisteredWithin);
    setPage(1);
    setMoreOpen(false);
  };

  const clearFilters = () => {
    pendingFocusRef.current = null;
    setKeywordBlocked("");
    setPaymentStatus("ALL");
    setPickedLayer(undefined);
    setDraftKeyword("");
    setKeyword("");
    setLayer(undefined);
    setVRank("");
    setDraftLayer("");
    setDraftVRank("");
    setRegisteredWithin(undefined);
    setDraftRegisteredWithin(undefined);
    setPage(1);
  };

  // 分析页的范围选择一次性提交：同页签也清草稿，防抖 effect 随输入一起取消。
  const showScope = (level?: number) => {
    clearFilters();
    setMoreOpen(false);
    setRelation(level === undefined ? "ALL" : level === 1 ? "DIRECT" : "INDIRECT");
    setPickedLayer(level);
    if (level && level >= 2) {
      setLayer(level);
      setDraftLayer(String(level));
    }
    setError("");
    setRetryTick(tick => tick + 1);
  };

  const showRecentMembers = (target: RecentMembersTarget, count: number | null) => {
    const next = recentMembersView(target, count, teamWindow, growthEnabled && open && !forbidden && !outOfScope, view);
    if (!next) return;
    clearFilters();
    setMoreOpen(false);
    setRelation(next.relation);
    setLayer(next.layer);
    setPickedLayer(next.layer);
    setDraftLayer(next.layer ? String(next.layer) : "");
    setRegisteredWithin(next.registeredWithin);
    setDraftRegisteredWithin(next.registeredWithin);
    setError("");
    setRetryTick(tick => tick + 1);
  };

  // 只丢弃旧统计，不重建查询区。重新取版期间由分析页暂停请求。
  const resetPublication = (firstPage: boolean) => {
    activeRequest.current?.abort();
    setLastRead(null);
    setLastMeta(null);
    setRootStats(null);
    setRootIdentity(null);
    setError("");
    setLoading(true);
    if (firstPage) setPage(1);
    setRetryTick(tick => tick + 1);
  };

  // 手动刷新与局部重试共用当前页和原版本。换版由上面的 409 分支通知列表。
  const refreshMembers = () => {
    if (loading || paused) return;
    setLoading(true);
    setRetryTick((tick) => tick + 1);
  };

  const isLoading = paused || activeKey !== subjectKey || loading || (!data && !error && !forbidden && !outOfScope && Boolean(targetId));
  const isRefreshing = isLoading && data !== null && data.status !== "UNAVAILABLE";
  const isFirstLoading = isLoading && !hasMeta && (!sameSubject || !rootStats);
  const records = data?.records ?? [];
  const hasFilters = paymentStatus !== "ALL" || keyword !== "" || layer !== undefined || vRank !== "" || registeredWithin !== undefined;
  const canClear = hasFilters || draftKeyword !== "" || draftRegisteredWithin !== undefined;
  const moreFilterCount = Number(layer !== undefined && relation !== "DIRECT") + Number(vRank !== "") + Number(registeredWithin !== undefined);
  const isEmpty = records.length === 0 && data?.status === "AVAILABLE";
  const isPartialEmpty = data?.status === "PARTIAL" && records.length === 0;
  const hasUnnavigable = records.some((row) => !row.navigable);
  const showScopeHint = !isFirstLoading && !forbidden && !outOfScope && (scope === "support" || scopedReader || hasUnnavigable || (embedded && fundsVisibility === "OWN_CUSTOMERS"));

  const fundsReadableRows = fundsVisible ? records.filter((row) => !row.fundsOutOfScope).length : 0;
  const fundErrorRows = fundsVisible ? records.filter((row) => !row.fundsOutOfScope && row.funds?.status === "ERROR").length : 0;
  const allFundsFailed = fundsReadableRows > 0 && fundErrorRows === fundsReadableRows;
  const partialFundsFailed = fundErrorRows > 0 && !allFundsFailed;
  const fundsScopeNote = fundsVisibility === "OWN_CUSTOMERS" ? "只显示你名下客户的资金。" : "";

  const effectiveTeam = data?.team ?? team;
  const fresh = effectiveTeam ? teamFreshness(effectiveTeam, freshNow) : null;
  const rootView = sameSubject && !changingVersion && rootStats ? teamStatsView(rootStats) : null;
  const rootGrowth = !rootView || !growthCapability ? null
    : growthCapability === "failed" ? { state: "failed" } as const
    : growthEnabled && rootStats?.growth === undefined ? null : teamGrowthView({ teamStats: rootStats }, teamWindow);

  // 分页：首屏加载、失败、无权、移出范围或 0 人时不渲染（probe §6）；PARTIAL 写「已读到 N 人」；同屏去重（DP-61）。
  const pagingTotal = previous?.result.total ?? null;
  const pagingView = previous?.view ?? requestView;
  const showPager = !isFirstLoading && !forbidden && !outOfScope && !error && pagingTotal !== null && pagingTotal > 0;
  const lastReadablePage = pagingTotal == null ? 1 : Math.max(1, Math.ceil(pagingTotal / pagingView.pageSize));
  const rootGroup = pagingView.relation === "DIRECT" ? rootView?.direct : rootView?.indirect;
  const recentGroup = pagingView.relation === "ALL" ? "total" : pagingView.relation === "DIRECT" ? "direct" : null;
  const matchesRoot = previous?.result.status === "AVAILABLE"
    && !pagingView.keyword && pagingView.layer === undefined && !pagingView.vRank
    && (pagingView.registeredWithin ? pagingView.paymentStatus === "ALL" && pagingView.registeredWithin === teamWindow
      && recentGroup && rootGrowth?.state === "ready" && pagingTotal === rootGrowth[recentGroup].count.value
      : (pagingView.paymentStatus === "ALL" && (pagingView.relation === "ALL"
        ? pagingTotal === rootView?.total.count.value
        : embedded && pagingTotal === rootGroup?.count.value))
      || (pagingView.relation === "ALL" && pagingView.paymentStatus === "PAID" && pagingTotal === rootView?.total.paidCount.value));
  const pagerRangeLabel = previous?.result.status === "PARTIAL" && pagingTotal !== null
    ? `已读到 ${fmtNum(pagingTotal)} 人`
    : (!matchesRoot && pagingTotal !== null ? `共 ${fmtNum(pagingTotal)} 人` : undefined);

  const maxLayerOption = analysisDepth !== undefined ? analysisDepth ?? 0 : rootView?.maxDepth.value ?? 0;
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

  const relationLabel = relation === "DIRECT" ? "直接邀请" : relation === "INDIRECT" ? "间接邀请" : "全部团队";
  const emptyFilterParts = [
    paymentStatus === "PAID" && "已付费",
    paymentStatus === "UNPAID" && "未付费",
    keyword && `含「${keyword}」`,
    layer !== undefined && relation !== "DIRECT" && `第 ${layer} 层`,
    vRank && `团队等级 ${vRank}`,
    registeredWithin && `注册日期在近 ${registeredWithin === "7d" ? 7 : 30} 天`,
  ].filter(Boolean) as string[];

  const selectPage = (nextPage: number) => {
    if (!embedded && nextPage !== page) forgetDrawerSource();
    setPage(nextPage);
  };
  const changePage = (nextPage: number) => {
    if (nextPage === page || (nextPage > page && nextPage > lastReadablePage)) return;
    pendingFocusRef.current = null;
    setLoading(true);
    selectPage(Math.min(nextPage, lastReadablePage));
  };
  const changePageSize = (size: number) => {
    const nextSize = size as InviteePageSize;
    if (nextSize === pageSize && page === 1) return;
    pendingFocusRef.current = null;
    setLoading(true);
    setPageSize(nextSize);
    setPage(1);
  };
  const removeLayer = () => { setPickedLayer(undefined); setLayer(undefined); setDraftLayer(""); setPage(1); };
  const removeVRank = () => { setVRank(""); setDraftVRank(""); setPage(1); };
  const removeRegisteredWithin = () => { setRegisteredWithin(undefined); setDraftRegisteredWithin(undefined); setPage(1); };
  const cancelMore = () => {
    setDraftRegisteredWithin(registeredWithin);
    setDraftLayer(layer === undefined ? "" : String(layer));
    setDraftVRank(vRank);
    setMoreOpen(false);
  };
  return {
    relation, paymentStatus, draftKeyword, keywordProblem, layer, vRank, changingVersion,
    teamWindow, changeTeamWindow, rootGrowth, showRecentMembers,
    growthEnabled: growthEnabled && (previous?.result.team ?? team)?.mode !== "NO_STATS",
    registeredWithin, draftRegisteredWithin, setDraftRegisteredWithin, removeRegisteredWithin,
    canRetryPhone: keywordBlocked === "phone" && phoneAccess?.status === "failed",
    setDraftKeyword(value: string) {
      setKeywordBlocked("");
      setDraftKeyword(value);
    },
    sortBy, sortDirection, page, setPage: selectPage, pageSize, moreOpen,
    draftLayer, setDraftLayer, draftVRank, setDraftVRank, loading, setLoading,
    rootIdentity: sameSubject ? rootIdentity : null, error, forbidden, outOfScope, data,
    hasMeta, fundsVisibility, showIp, pickerColumns,
    statusVisible, layerVisible, totalVisible, directIndirectVisible, selfPaymentVisible, firstPaidVisible,
    inviterVisible, firstSevenVisible, maxDepthVisible, fundsVisible, loginVisible, registeredVisible,
    colCount, switchRelation, handlePaymentChange, handleSortChange, handleDirectionToggle, openMorePopover,
    applyMoreFilters, clearFilters, refreshMembers, isRefreshing, isLoading, isFirstLoading, records,
    hasFilters, canClear, moreFilterCount, isEmpty, isPartialEmpty, showScopeHint,
    allFundsFailed, partialFundsFailed, fundsScopeNote, fresh, rootView, pagingTotal,
    showPager, lastReadablePage, pagerRangeLabel, layerOptions, vRankOptions, relationLabel,
    emptyFilterParts, changePage, changePageSize, submitKeyword, removeLayer, removeVRank,
    cancelMore, showScope, pickedLayer, resetPublication,
    view, pagingView, pagingResult: previous?.result, pendingFocusRef, freshNow,
  };
}
