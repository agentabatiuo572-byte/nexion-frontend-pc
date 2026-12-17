"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { TeamMembersViewState } from "@/app/components/invitation/invitees-drawer";
import { useTeamMembers } from "@/app/components/invitation/use-team-members";
import { displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import {
  analysisFailure, checkAnalysisMembers, fetchTeamAnalysis,
  type AnalysisTarget, type AnalysisTerminal, type TeamAnalysis,
} from "@/lib/admin/team-analysis-client";
import { teamFreshness, teamFreshUntil, teamGrowthSummaryView } from "@/lib/admin/team-display";
import { fetchTeamMembersAtPage, teamReadFailure, type TeamMembersPage, type TeamMembersQuery } from "@/lib/admin/team-members-client";
import { invalidTeamResponse, type TeamPublication } from "@/lib/admin/team-statistics";
import { readGrowthCapability, type CapabilityStatus } from "@/lib/admin/support-home-capabilities";
import { userTeamQualification } from "@/lib/nav/console-nav";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { fetchTeamIdentity } from "@/lib/admin/user360-client";

type Identity = Extract<Awaited<ReturnType<typeof fetchTeamIdentity>>, { robot: false }>;
type ReadState = "loading" | "refreshing" | "ready" | "failed" | "stale" | "not-open" | "changed";
type Read<T> = { state: ReadState; data: T | null; error: string | null; readAt: number | null };
type Failure = ReturnType<typeof teamReadFailure>;

function useRead<T>(active: boolean, load: (signal: AbortSignal) => Promise<T | null>, classify: (failure: Failure) => ReturnType<typeof analysisFailure>) {
  const [current, setCurrent] = useState<Read<T>>({ state: "loading", data: null, error: null, readAt: null });
  const [attempt, setAttempt] = useState(0);
  const request = useRef<AbortController | null>(null);
  const start = useEffectEvent(load);
  const failed = useEffectEvent(classify);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setCurrent(old => ({ ...old, error: null, state: old.data ? "refreshing" : "loading" }));
    void start(signal).then(data => {
      if (!signal.aborted) setCurrent({ state: data === null ? "not-open" : "ready", data, error: null, readAt: Date.now() });
    }, cause => {
      if (signal.aborted) return;
      const kind = failed(teamReadFailure(cause));
      if (signal.aborted) return; // 整页已接管换版。
      if (kind === "failed" || kind === "changed") {
        const error = supportContractReadError(cause) ?? displayAdminReadError(cause);
        setCurrent(old => ({ ...old, state: old.data ? "stale" : "failed", error }));
      }
    });
    return () => controller.abort();
  }, [active, attempt]);
  const busy = current.state === "loading" || current.state === "refreshing";
  function restart() {
    request.current?.abort();
    setCurrent({ state: "loading", data: null, error: null, readAt: null });
    setAttempt(n => n + 1);
  }
  return { ...current, busy, restart, retry: () => { if (!busy) setAttempt(n => n + 1); } };
}

// 只更新时效提示，既不换版也不发请求。
function useFreshness(team?: TeamPublication) {
  const [now, setNow] = useState(Date.now);
  const asOf = team?.teamAsOf;
  useEffect(() => {
    if (!asOf) return;
    const current = Date.now();
    setNow(current);
    const remaining = teamFreshUntil(asOf) - current;
    if (remaining < 0) return;
    const timer = window.setTimeout(() => setNow(Date.now()), remaining + 1);
    return () => window.clearTimeout(timer);
  }, [asOf]);
  return team ? teamFreshness(team, now) : null;
}

/** 页面按权限代次、入口和目标重新挂载。新开只消费一次网址，局部重试不重新进入握手。 */
export function useTeamAnalysis(target: AnalysisTarget, initialViewState: TeamMembersViewState, initialVersion?: string) {
  const { scope, targetId, scoped } = target;
  const pathname = usePathname();
  const session = useAdminAuth(state => state.session);
  const allowed = scope === "support" ? session?.authorities.includes("service_customer_team_read")
    && session.authorities.some(code => code === "service_m1_read" || code === "service_m3_read")
    : session?.authorities.includes("user_c1hub_read") && userTeamQualification(session);
  const [terminal, setTerminal] = useState<AnalysisTerminal | null>(allowed ? null : "denied");
  const [growthCapability, setGrowthCapability] = useState<CapabilityStatus>();
  const [userMissing, setUserMissing] = useState(false);
  const active = !terminal;
  const rootCode = useRef(scope === "c1" ? targetId : undefined);
  const publication = useRef<TeamPublication | undefined>(undefined);
  // 明确从资料返回时，第一次读取也要核版；拿到发布信息后只认这份发布。
  const returning = useRef(initialVersion);
  const expectedVersion = () => publication.current?.teamVersion ?? returning.current;
  const opening = useRef(!initialVersion);
  const recovering = useRef(false);
  const [waitingForAnalysis, setWaitingForAnalysis] = useState(true);
  const [changedFrom, setChangedFrom] = useState<string>();
  const [updatedView, setUpdatedView] = useState<TeamMembersViewState>();

  function accept(userNo: string, team?: TeamPublication) {
    if (rootCode.current && rootCode.current !== userNo) invalidTeamResponse();
    const known = publication.current;
    if (known?.mode === "PUBLISHED" && team && (known.teamVersion !== team.teamVersion || known.teamAsOf !== team.teamAsOf)) invalidTeamResponse();
    rootCode.current = userNo;
    // 同版后一次读取仍可能带回新的发布失败/延迟标志。
    if (team) {
      returning.current = undefined;
      publication.current = team;
    }
  }

  function reject(failure: Failure, analysisRoute = false): ReturnType<typeof analysisFailure> {
    const kind = analysisFailure(failure, scoped);
    if (kind === "changed") {
      if (!recovering.current) {
        recovering.current = true;
        const previous = opening.current ? undefined : expectedVersion();
        returning.current = undefined;
        publication.current = undefined;
        setUpdatedView(undefined);
        setChangedFrom(previous);
        setWaitingForAnalysis(true);
        // 同步取消其余两支，不能让同一轮的多个 409 分别重启。
        identity.restart();
        analysis.restart();
        members.resetPublication(Boolean(previous));
      }
      return kind;
    }
    // 旧资料和名单的 USER_NOT_FOUND 不能区分删除与不存在，等分析给出明确原因。
    if (!analysisRoute && kind === "notfound") setUserMissing(true);
    else if (kind !== "failed") setTerminal(kind);
    return kind;
  }
  useEffect(() => {
    if (terminal === "denied") announcePermissionDenied(pathname);
  }, [terminal, pathname]);

  const identity = useRead<Identity>(active && !userMissing && !(waitingForAnalysis && changedFrom), async signal => {
    const profile = await fetchTeamIdentity(targetId, scope === "support", signal, expectedVersion());
    signal.throwIfAborted();
    if (profile.robot) {
      setTerminal(scoped ? "outscope" : "robot");
      return invalidTeamResponse();
    }
    accept(profile.userNo);
    return profile;
  }, reject);
  const analysis = useRead<TeamAnalysis>(active, async signal => {
    const capability = await readGrowthCapability(scope);
    signal.throwIfAborted();
    setGrowthCapability(capability);
    if (capability === "unsupported") return null;
    const data = await fetchTeamAnalysis(target, capability, expectedVersion(), signal);
    signal.throwIfAborted();
    const page = members.data;
    const firstPublication = page?.team.mode === "NO_STATS" && data.team.mode === "PUBLISHED";
    if (page && !firstPublication) checkAnalysisMembers(data, page, { ...members.view, pageNum: members.page });
    accept(data.root.userNo, data.team);
    if (firstPublication) members.resetPublication(false);
    return data;
  }, failure => reject(failure, true));
  useEffect(() => {
    if (!analysis.busy) setWaitingForAnalysis(false);
    if (userMissing && !analysis.busy && active) setTerminal("notfound");
  }, [userMissing, analysis.busy, active]);

  async function readAnalysisPage(query: TeamMembersQuery): Promise<TeamMembersPage> {
    const page = await fetchTeamMembersAtPage(scope, targetId, { ...query, expectedTeamVersion: expectedVersion() }, accept);
    query.signal?.throwIfAborted();
    // 无首版时两次不带版本的读取之间可能刚好发布。用名单取得的首版重读上方，绝不与旧的 NO_STATS 对平。
    const firstPublication = analysis.data?.rootStatus === "NO_STATS" && page.team.mode === "PUBLISHED";
    if (analysis.data && !firstPublication) checkAnalysisMembers(analysis.data, page, query);
    accept(page.userNo, page.team);
    if (firstPublication) analysis.restart();
    return page;
  }
  const members = useTeamMembers({
    open: active && !userMissing, scope, scopedReader: scoped, tableKey: "analysis-team-members-v1", initialRelation: "ALL",
    subject: { targetId, userNo: scope === "c1" ? targetId : "", name: "" },
    initialViewState, growthCapability, analysisDepth: analysis.data?.rootStatus === "READY" ? analysis.data.summary.maxDepth : undefined,
    paused: waitingForAnalysis, readAnalysisPage, onTeamReadFailure: failure => reject(failure),
  });
  const team = publication.current;
  const fresh = useFreshness(team);
  const busy = identity.busy || analysis.busy || members.isLoading;
  useEffect(() => {
    if (busy) return;
    opening.current = false;
    recovering.current = false;
    if (!changedFrom) return;
    setChangedFrom(undefined);
    if (team?.teamVersion && team.teamVersion !== changedFrom && identity.state === "ready"
        && (analysis.state === "ready" || analysis.state === "not-open") && !members.error
        && members.page === 1 && members.data?.team.teamVersion === team.teamVersion) {
      setUpdatedView(members.view);
    }
  }, [busy, changedFrom, team, identity.state, analysis.state, members.error, members.data, members.page, members.view]);

  const refresh = () => {
    if (busy) return;
    setUpdatedView(undefined);
    if (growthCapability === "failed") void readGrowthCapability(scope, true);
    identity.retry();
    if (team?.mode === "PUBLISHED") {
      analysis.retry();
      members.refreshMembers();
    } else {
      // 首份发布没有 409。与首开相同，先取分析版本，失败时让名单自行取版。
      setWaitingForAnalysis(true);
      analysis.restart();
      members.resetPublication(false);
    }
  };
  if (terminal) return { state: terminal } as const;
  if (userMissing) return { state: "resolving" } as const;
  const memberState: ReadState = members.error ? members.data ? "stale" : "failed"
    : members.isRefreshing ? "refreshing" : members.isLoading ? "loading" : "ready";
  const updated = updatedView === members.view && !busy && memberState === "ready";
  return {
    state: "active", scope, targetId, scoped, userNo: identity.data?.userNo ?? analysis.data?.root.userNo ?? members.data?.userNo
      ?? (scope === "c1" ? targetId : null),
    identity, analysis: { ...analysis, retry: analysis.data?.rootStatus === "NO_STATS" && !analysis.error ? refresh : analysis.retry },
    team, fresh, busy, refresh, updated,
    growth: analysis.state === "not-open" ? { state: "unsupported", text: "暂未开放" } as const
      : analysis.data?.rootStatus === "READY" ? teamGrowthSummaryView(analysis.data.summary.growth, members.teamWindow) : null,
    members: { ...members, state: memberState, retry: members.data?.team.mode === "NO_STATS" && !members.error ? refresh : members.refreshMembers,
      readAt: members.data?.readAt ? Date.parse(members.data.readAt) : null },
  } as const;
}

export type TeamAnalysisModel = ReturnType<typeof useTeamAnalysis>;
