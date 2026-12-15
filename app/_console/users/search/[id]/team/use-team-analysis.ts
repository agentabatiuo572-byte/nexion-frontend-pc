"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useTeamMembers } from "@/app/components/invitation/use-team-members";
import { displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import {
  analysisFailure, checkAnalysisMembers, fetchTeamAnalysis,
  type AnalysisTarget, type AnalysisTerminal, type TeamAnalysis,
} from "@/lib/admin/team-analysis-client";
import { teamFreshness, teamFreshUntil } from "@/lib/admin/team-display";
import { fetchTeamMembersAtPage, teamReadFailure, type TeamMembersQuery } from "@/lib/admin/team-members-client";
import { invalidTeamResponse, teamVersionQuery, type TeamPublication } from "@/lib/admin/team-statistics";
import { fetchTeamIdentity } from "@/lib/admin/user360-client";

type Identity = Extract<Awaited<ReturnType<typeof fetchTeamIdentity>>, { robot: false }>;
type ReadState = "loading" | "refreshing" | "ready" | "failed" | "stale" | "not-open" | "changed";
type Read<T> = { state: ReadState; data: T | null; error: string | null; readAt: number | null };
type Failure = ReturnType<typeof teamReadFailure>;

function useRead<T>(active: boolean, load: (signal: AbortSignal) => Promise<T>, classify: (failure: Failure) => ReturnType<typeof analysisFailure>) {
  const [current, setCurrent] = useState<Read<T>>({ state: "loading", data: null, error: null, readAt: null });
  const [attempt, setAttempt] = useState(0);
  const start = useEffectEvent(load);
  const failed = useEffectEvent(classify);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    setCurrent(old => ({ ...old, error: null, state: old.data ? "refreshing" : "loading" }));
    void start(signal).then(data => {
      if (!signal.aborted) setCurrent({ state: "ready", data, error: null, readAt: Date.now() });
    }, cause => {
      if (signal.aborted) return;
      const kind = failed(teamReadFailure(cause));
      if (kind === "not-open" || kind === "changed") {
        setCurrent({ state: kind, data: null, error: null, readAt: null });
      } else if (kind === "failed") {
        const error = supportContractReadError(cause) ?? displayAdminReadError(cause);
        setCurrent(old => ({ ...old, state: old.data ? "stale" : "failed", error }));
      }
    });
    return () => controller.abort();
  }, [active, attempt]);
  const busy = current.state === "loading" || current.state === "refreshing";
  return { ...current, busy, retry: () => { if (!busy) setAttempt(n => n + 1); } };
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

/** 页面按权限代次、入口和目标重新挂载。分析和名单共用一次访问的统计版本，身份不依赖统计。 */
export function useTeamAnalysis(target: AnalysisTarget) {
  const { scope, targetId, scoped } = target;
  const pathname = usePathname();
  const [terminal, setTerminal] = useState<AnalysisTerminal | null>(null);
  const [userMissing, setUserMissing] = useState(false);
  const active = !terminal;
  const rootCode = useRef(scope === "c1" ? targetId : undefined);
  const publication = useRef<TeamPublication | undefined>(undefined);
  function accept(userNo: string, team?: TeamPublication) {
    if (rootCode.current && rootCode.current !== userNo) invalidTeamResponse();
    const known = publication.current;
    if (known?.mode === "PUBLISHED" && team && (known.teamVersion !== team.teamVersion || known.teamAsOf !== team.teamAsOf)) invalidTeamResponse();
    rootCode.current = userNo;
    if (team) publication.current = team;
  }
  function reject(failure: Failure, analysisRoute = false) {
    const kind = analysisFailure(failure, scoped, analysisRoute);
    // 旧资料和名单的 USER_NOT_FOUND 不能区分删除与不存在，等分析给出明确原因。
    if (!analysisRoute && kind === "notfound") setUserMissing(true);
    else if (kind !== "failed" && kind !== "not-open" && kind !== "changed") setTerminal(kind);
    return kind;
  }
  useEffect(() => {
    if (terminal === "denied") announcePermissionDenied(pathname);
  }, [terminal, pathname]);

  const identity = useRead<Identity>(active && !userMissing, async signal => {
    const profile = await fetchTeamIdentity(targetId, scope === "support", signal);
    signal.throwIfAborted();
    if (profile.robot) {
      setTerminal(scoped ? "outscope" : "robot");
      return invalidTeamResponse();
    }
    accept(profile.userNo);
    return profile;
  }, reject);
  const analysis = useRead<TeamAnalysis>(active, async signal => {
    const data = await fetchTeamAnalysis(target, publication.current?.teamVersion ?? undefined, signal);
    signal.throwIfAborted();
    accept(data.root.userNo, data.team);
    return data;
  }, failure => reject(failure, true));
  useEffect(() => {
    if (userMissing && !analysis.busy && active) setTerminal("notfound");
  }, [userMissing, analysis.busy, active]);

  async function readAnalysisPage(query: TeamMembersQuery) {
    const page = await fetchTeamMembersAtPage(scope, targetId, { ...query, ...teamVersionQuery(publication.current) });
    query.signal?.throwIfAborted();
    if (analysis.data) checkAnalysisMembers(analysis.data, page, query);
    accept(page.userNo, page.team);
    return page;
  }
  const members = useTeamMembers({
    open: active && !userMissing, scope, scopedReader: scoped, tableKey: "analysis-team-members-v1", initialRelation: "ALL",
    subject: { targetId, userNo: scope === "c1" ? targetId : "", name: "" },
    // 首读优先带分析返回的版本；分析缺路由或读取失败也要独立进入二期名单。
    paused: analysis.state === "loading" && !publication.current,
    readAnalysisPage, onTeamReadFailure: failure => reject(failure),
  });
  const team = analysis.data?.team ?? members.data?.team ?? publication.current;
  const fresh = useFreshness(team);
  const busy = identity.busy || analysis.busy || members.isLoading;
  const refresh = () => {
    if (busy) return;
    identity.retry();
    analysis.retry();
    members.refreshMembers();
  };
  if (terminal) return { state: terminal } as const;
  if (userMissing) return { state: "resolving" } as const;
  const memberState: ReadState = members.error ? members.data ? "stale" : "failed"
    : members.isRefreshing ? "refreshing" : members.isLoading ? "loading" : "ready";
  return {
    state: "active", scope, targetId, scoped, userNo: identity.data?.userNo ?? analysis.data?.root.userNo ?? members.data?.userNo
      ?? (scope === "c1" ? targetId : null),
    identity, analysis, team, fresh, busy, refresh,
    members: { ...members, state: memberState, retry: members.refreshMembers,
      readAt: members.data?.readAt ? Date.parse(members.data.readAt) : null },
  } as const;
}

export type TeamAnalysisModel = ReturnType<typeof useTeamAnalysis>;
