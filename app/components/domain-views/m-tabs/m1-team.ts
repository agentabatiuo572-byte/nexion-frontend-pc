import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { drawerReturn, drawerSourceState, drawerSourceUrl, forgetDrawerSource, startDrawerTrip } from "@/lib/nav/team-drawer-trip";
import { useAdminAuth } from "@/lib/store/admin-auth";
import type { InviteesSubject, TeamMembersViewState } from "@/app/components/invitation/invitees-drawer";
import type { SupportTeamOrder } from "@/lib/admin/m-support-client";
import type { BindingSource } from "@/lib/admin/support-binding-sources";
import { ADMIN_ERROR_MESSAGES } from "@/lib/admin/error-messages";
import { TEAM_GROWTH_UNSUPPORTED_TABLE_NOTE } from "@/app/components/invitation/team-cells";
import { teamReadFailure } from "@/lib/admin/team-members-client";
import { readTeamWindow } from "@/lib/admin/team-filter-url";
import { capabilityStatus, type useCapabilities } from "@/lib/admin/support-home-capabilities";
import { fixedOrderFor, fixedOrders, type FixedOrder } from "@/lib/admin/support-opportunities";
import { DEFAULT_TEAM_WINDOW, teamSorts, type TeamContext } from "@/lib/admin/team-statistics";
import { businessStamp } from "@/lib/admin/business-time";
import { CUSTOMER_FILTER_NOT_RETAINED, CUSTOMER_FILTER_URL_MARKER } from "@/lib/admin/customer-phone";
import { listKeyword, safeResume, teamResume, validResume, type TeamDrawerEntry, type TeamResume as Resume } from "../c-tabs/c1-team-return";
import type { MCtx } from "./types";
import { m1CustomerCode } from "./m1-customer-code";

type Source = "personal" | "analytics";
// 范围复核会让外壳卸载工作台。只把越界提示交回同一会话的来源表，不保留客户数据。
let pendingMissing: { source: Source; epoch: number } | undefined;

export function useMissingCustomerNotice(source: Source, active: boolean, text: string,
  setNotice: (text: string) => void, setFocusTick: Dispatch<SetStateAction<number>>) {
  const epoch = useAdminAuth(state => state.authEpoch);
  useEffect(() => {
    if (!active || pendingMissing?.source !== source || pendingMissing.epoch !== epoch) return;
    pendingMissing = undefined;
    setNotice(text);
    setFocusTick(n => n + 1);
  }, [active, source, epoch, text, setNotice, setFocusTick]);
  return () => { pendingMissing = { source, epoch }; };
}

type ReturnState = { version?: string; queryVersion?: string; payableVersion?: string; resume?: Resume; keyword?: string };
export type M1Invitees = TeamDrawerEntry;

function sourceKeyword(value: unknown) {
  return typeof value === "string" && listKeyword(value, false) !== CUSTOMER_FILTER_URL_MARKER ? value : "";
}

// 已应用的窗口、排序留在网址里。实际请求和表上的排序标记只用当前可用的条件。
export function effectiveTeamOrder<T extends SupportTeamOrder>(order: T, enabled: boolean): T {
  if (enabled) return order.teamWindow ? order : { ...order, teamWindow: DEFAULT_TEAM_WINDOW };
  const recent = order.teamSort && !teamSorts(false).includes(order.teamSort);
  return { ...order, teamWindow: undefined, ...(recent ? { teamSort: undefined, teamDirection: undefined } : {}) };
}

export function readTeamOrder(params: URLSearchParams, source: Source, keepGrowth: boolean): SupportTeamOrder {
  const teamWindow = keepGrowth ? readTeamWindow(params) : undefined;
  const opportunity = params.getAll("opportunity").length === 1 && fixedOrderFor(params.get("opportunity"));
  if (opportunity) return { opportunity, teamWindow };
  const teamSort = teamSorts(keepGrowth).find(sort => sort === params.get("teamSort"));
  const teamDirection = params.get("teamDirection");
  if (!teamSort || teamSort === "DEFAULT" || source === "analytics" && teamSort === "TEAM_COUNT"
    || params.getAll("teamSort").length !== 1 || params.getAll("teamDirection").length > 1
    || teamDirection !== null && teamDirection !== "ASC" && teamDirection !== "DESC") return { teamWindow };
  return { teamWindow, teamSort, teamDirection: teamDirection ?? "ASC" };
}

function readReturn(key: string, source: Source, adminId: number): ReturnState | undefined {
  try {
    const trip = drawerReturn(key);
    const saved = JSON.parse(trip ?? sessionStorage.getItem(key) ?? "null");
    const href = location.pathname + location.search;
    if (!adminId || saved?.adminId !== adminId || typeof saved.returnTo !== "string"
      || (trip ? drawerSourceUrl(saved.returnTo, source) !== drawerSourceUrl(href, source) : saved.returnTo !== href)
      || (saved.version === undefined ? !saved.resume?.analysisEntry : typeof saved.version !== "string" || !saved.version.trim())
      || saved.queryVersion !== undefined && !/^saq-v1:[0-9a-f]{64}$/.test(saved.queryVersion)
      || saved.payableVersion !== undefined && !/^[0-9a-f]{64}$/.test(saved.payableVersion)
      || saved.resume !== undefined && (!/^[1-9]\d*$/.test(saved.resume.root) || !Number.isSafeInteger(Number(saved.resume.root))
        || !validResume(saved.resume, saved.version))) return;
    // 校正后的历史按当前网址续读，不再把原续页的失效查询版补回首页。
    const queryVersion = !trip || drawerSourceUrl(saved.returnTo) === drawerSourceUrl(href) ? saved.queryVersion : undefined;
    return { version: saved.version, queryVersion, payableVersion: saved.payableVersion, resume: saved.resume && safeResume(saved.resume),
      keyword: saved.resume?.analysisEntry ? sourceKeyword(saved.keyword) : undefined };
  } catch { return; }
}

// 每张表各自持有一次查看的版本。去完整档案或团队分析时只保存返回坐标，不保存客户行和金额。
export function useM1Team(source: Source, adminId: number | undefined, authorized: boolean, toast: MCtx["toast"],
  { data, growth: capability, onRetry: retryCapability, retrying }: ReturnType<typeof useCapabilities>) {
  const key = "nexion-m1-team-return:" + source;
  const [inviteesView, setInviteesView] = useState<M1Invitees | null>(null);
  const [updated, setUpdated] = useState<string>();
  const [denied, setDenied] = useState(false);
  const view = useRef<TeamMembersViewState | null>(null);
  const pending = useRef<Resume | undefined>(undefined);
  const changing = useRef(false);
  const version = useRef<string | undefined>(undefined);
  const payableVersion = useRef<string | undefined>(undefined);
  const known = useRef(false);
  const returnedQuery = useRef<string | undefined>(undefined);
  const returnedKeyword = useRef<string | undefined>(undefined);
  const sourceQuery = useRef<string | undefined>(undefined);
  const allowed = authorized && !denied;
  // 固定条件缺能力时不能回退成普通名单；来源筛选不要求团队读权。
  function opportunityState(order?: FixedOrder, bindingSource?: BindingSource) {
    const denied = order && order !== "PAYABLE_ONLY" && !allowed;
    const binding = bindingSource && data && capabilityStatus("B310", data);
    const status = binding && binding !== "supported" ? binding
      : order ? data && capabilityStatus(fixedOrders[order].feature, data) : binding;
    const growth = order === "FASTEST_GROWTH" && (!bindingSource || binding === "supported");
    const opportunityError = denied ? ADMIN_ERROR_MESSAGES.SUPPORT_TEAM_READ_FORBIDDEN
      : status === "unsupported" ? growth ? TEAM_GROWTH_UNSUPPORTED_TABLE_NOTE : "暂未开放"
      : status === "failed" ? growth ? ADMIN_ERROR_MESSAGES.TEAM_GROWTH_READ_FAILED : ADMIN_ERROR_MESSAGES.SUPPORT_CONTRACT_MALFORMED
      : undefined;
    const capabilityFailed = !denied && status === "failed";
    return { opportunityError, capabilityFailed, waitingForOpportunity: !!(order || bindingSource) && !denied && (!status || capabilityFailed && retrying) };
  }

  // 两张表都会在初次读取时写回网址；仅更换已应用查询时解除这条历史的绑定。
  function replaceQuery(url: URL, keyword = "") {
    const query = JSON.stringify([drawerSourceUrl(url.pathname + url.search, source), keyword]);
    if (sourceQuery.current !== undefined && sourceQuery.current !== query) forgetDrawerSource();
    sourceQuery.current = query;
    window.history.replaceState(drawerSourceState(), "", url);
  }

  function clearReturn() {
    try { sessionStorage.removeItem(key); } catch { /* 无会话存储仍能按网址返回 */ }
  }

  // 可见范围读完、来源表确定后再接回原版本。首次渲染时地址或会话可能还没就绪。
  function restore() {
    if (!adminId || location.pathname !== "/service/overview") return;
    const saved = allowed ? readReturn(key, source, adminId) : undefined;
    clearReturn();
    if (!saved) return;
    version.current = saved.version;
    payableVersion.current = saved.payableVersion;
    known.current = true;
    returnedQuery.current = saved.queryVersion;
    returnedKeyword.current = saved.keyword;
    pending.current = saved.resume;
    return saved.keyword;
  }

  function close() {
    view.current = null;
    setInviteesView(null);
  }

  function currentResume(): Resume | undefined {
    if (!inviteesView || !view.current) return;
    return teamResume(inviteesView, view.current);
  }

  function remember(team?: TeamContext, queryVersion?: string | null, focus?: Resume["focus"] | { tripId: string; keyword?: string }) {
    const trip = focus && "tripId" in focus ? focus : undefined;
    if (!allowed || !adminId || !team || team.mode === "NO_ACCESS" || (team.mode !== "PUBLISHED" && !trip)) return;
    const resume = focus && currentResume();
    if (trip && !resume) return;
    try {
      const returnTo = location.pathname + location.search;
      const raw = JSON.stringify({
        adminId, returnTo: trip ? drawerSourceUrl(returnTo) : returnTo,
        version: team.mode === "PUBLISHED" ? team.teamVersion : undefined,
        queryVersion: queryVersion ?? undefined, payableVersion: payableVersion.current,
        keyword: trip && sourceKeyword(trip.keyword),
        resume: resume && safeResume(focus && "tripId" in focus ? { ...resume, analysisEntry: true } : { ...resume, focus }),
      });
      if (trip) startDrawerTrip(trip.tripId, key, raw);
      else sessionStorage.setItem(key, raw);
    } catch { /* 无会话存储仍能按网址返回 */ }
  }

  function reset(revoke = false) {
    if (revoke) setDenied(true);
    clearReturn();
    version.current = returnedQuery.current = payableVersion.current = undefined;
    known.current = changing.current = false;
    pending.current = undefined;
    setUpdated(undefined);
    close();
  }

  function restart(teamChanged: boolean) {
    const resume = currentResume() ?? pending.current;
    const savedVersion = version.current;
    reset();
    changing.current = teamChanged;
    if (!teamChanged && resume?.analysisEntry) version.current = savedVersion;
    if (resume) pending.current = teamChanged || !resume.analysisEntry ? { ...resume, view: { ...resume.view, page: 1 } } : resume;
  }

  function accept(team: TeamContext, legacySubject: (id: string) => InviteesSubject | undefined) {
    const firstPublication = !version.current && pending.current?.analysisEntry;
    known.current = true;
    returnedQuery.current = undefined;
    const resume = pending.current;
    pending.current = undefined;
    if (team.mode === "PUBLISHED" && allowed) {
      version.current = team.teamVersion;
      if (changing.current) {
        const at = team.teamAsOf.slice(0, 16);
        setUpdated(businessStamp(Date.now()).slice(0, 10) === at.slice(0, 10) ? at.slice(11) : at);
      } else {
        setUpdated(undefined);
      }
      if (resume) {
        if (resume.qPhone) toast(CUSTOMER_FILTER_NOT_RETAINED, "info");
        setInviteesView({ relation: resume.trigger,
          resume: firstPublication ? { ...resume, view: { ...resume.view, page: 1 } } : resume,
          subject: { targetId: resume.root, userNo: m1CustomerCode(resume.root), name: "", team } });
      }
    } else {
      version.current = undefined;
      const subject = allowed && team.mode !== "NO_ACCESS" && resume?.analysisEntry && legacySubject(resume.root);
      if (resume && subject) setInviteesView({ relation: resume.trigger, resume, subject });
      else close();
    }
    changing.current = false;
  }

  const drawer = {
    initialViewState: inviteesView?.resume?.view ?? inviteesView?.initialViewState,
    initialFocus: inviteesView?.resume?.focus,
    focusAnalysis: inviteesView?.resume?.analysisEntry,
    onViewStateChange: (state: TeamMembersViewState) => { view.current = state; },
    teamUpdatedNotice: inviteesView?.resume && updated ? { asOfText: updated, onDismiss: () => setUpdated(undefined) } : null,
    onClose: close,
  };
  const dismissUpdated = () => setUpdated(undefined);
  const deviceCapability = data && capabilityStatus("B311", data);
  return { allowed, opportunityState, payableVersion, retryCapability, deviceCapability, growthCapability: allowed ? capability : undefined, growthEnabled: allowed && capability === "supported", version, known, returnedQuery, returnedKeyword, replaceQuery, changing, updated, dismissUpdated, inviteesView, setInviteesView, drawer, remember, restore, reset, restart, accept };
}

export type TeamFailure = ReturnType<typeof teamReadFailure>;
export function teamForbidden(failure: TeamFailure) {
  return failure.kind === "support-forbidden";
}
