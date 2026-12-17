"use client";

import { useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { inviterHref, memberHref } from "@/app/components/invitation/use-team-members";
import { PageTabDetailRead } from "@/app/components/shell/use-page-tabs";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import type { AnalysisScope, AnalysisTarget } from "@/lib/admin/team-analysis-client";
import { teamStatsView } from "@/lib/admin/team-display";
import type { TeamMember } from "@/lib/admin/team-members-client";
import { fmtNum } from "@/lib/format";
import { teamHref, teamSource } from "@/lib/nav/team-analysis";
import { drawerTripId } from "@/lib/nav/team-drawer-trip";
import { useReach } from "@/lib/nav/use-reach";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { analysisAddress, clearProfileTrip, readAnalysisVisit, rememberProfileTrip } from "./analysis-visit";
import { formatAsOfShort, TeamAnalysisView } from "./team-analysis-view";
import { useTeamAnalysis, type TeamAnalysisModel } from "./use-team-analysis";

export default function TeamAnalysisPage({ scope }: { scope: AnalysisScope }) {
  const { id } = useParams<{ id: string }>();
  const session = useAdminAuth(state => state.session);
  const epoch = useAdminAuth(state => state.authEpoch);
  const scoped = scope === "support" || (session?.supportScopedReader ?? session?.role === "support");
  return session && <AnalysisReader key={`${adminShellSessionKey(session, epoch)}:${scope}:${id}`} adminId={session.adminId} scope={scope} targetId={id} scoped={scoped} />;
}

function memberTeamTarget(scope: AnalysisScope, row: TeamMember) {
  if (!row.navigable || row.status === "DELETED" || teamStatsView(row.teamStats).total.count.value === 0) return null;
  return scope === "support" ? String(row.customerId ?? "") : row.userNo;
}

function terminalExit(reach: ReturnType<typeof useReach>) {
  if (reach("/users/search", "user_c1_read")) return { href: "/users/search", name: "用户列表" };
  if (reach("/service/overview", "service_m1_read")) return { href: "/service/overview", name: "工作台" };
  if (reach("/service/sessions", "service_m3_read")) return { href: "/service/sessions", name: "专属会话" };
  return { href: "/", name: "有权限的页面" };
}

type ActiveModel = Extract<TeamAnalysisModel, { state: "active" }>;

// 加载时分页器沿用上次范围，去重也必须比较那一次的条件和版本，而非正在请求的条件。
function rangeLabel({ analysis, members }: ActiveModel, expanded: boolean) {
  const { pagingView: view, pagingResult: result } = members;
  if (!result || result.total === null) return null;
  if (result.status === "PARTIAL") return members.pagerRangeLabel;
  const data = analysis.data;
  if (data?.rootStatus === "READY" && data.team.teamVersion === result.team.teamVersion
      && view.paymentStatus === "ALL" && !view.keyword && !view.vRank) {
    if (view.registeredWithin) {
      const window = view.registeredWithin;
      if (window === members.teamWindow) {
        if (view.layer && (view.layer <= 7 || data.layers.length === 8 || expanded)) {
          if (data.layers[view.layer - 1]?.newMembers?.[window].value === result.total) return null;
        } else if (!view.layer && view.relation !== "INDIRECT") {
          const group = view.relation === "ALL" ? "total" : "direct";
          if (data.summary.growth?.[window][group].count.value === result.total) return null;
        }
      }
      return `共 ${fmtNum(result.total)} 人`;
    }
    const layer = view.relation === "DIRECT" ? 1 : view.layer;
    if (layer && (layer <= 7 || data.layers.length === 8 || expanded)) {
      if (data.layers[layer - 1]?.count === result.total) return null;
    } else if (!layer && view.relation === "ALL" && data.summary.total.count === result.total) return null;
  }
  return `共 ${fmtNum(result.total)} 人`;
}

function AnalysisReader({ adminId, ...target }: AnalysisTarget & { adminId: number }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const reach = useReach();
  const [visit] = useState(() => readAnalysisVisit(adminId, pathname, params.toString()));
  useEffect(clearProfileTrip, []);
  const [lostKeyword, setLostKeyword] = useState(visit.lostPhone || visit.lostPrivate);
  const [expandedVersion, setExpandedVersion] = useState<string | null>(null);
  const membersTitleRef = useRef<HTMLHeadingElement>(null);
  const model = useTeamAnalysis(target, visit.view, visit.version);
  const active = model.state === "active" ? model : null;
  const view = active?.members.view;
  const version = active?.team?.teamVersion;
  const source = teamSource(target.scope, params.get("returnTo"), reach);
  const returnTo = source?.href;
  const tripId = source && !source.detail ? drawerTripId(params.get("teamTrip")) : undefined;
  const reportTabRead = useContext(PageTabDetailRead);
  const code = active?.identity.data?.userNo ?? active?.analysis.data?.root.userNo ?? active?.members.data?.userNo;
  const reading = !code && active?.busy;
  useEffect(() => {
    if (model.state === "resolving" || reading) reportTabRead(pathname, { state: "loading" });
    else if (model.state !== "active") reportTabRead(pathname, { state: "denied" });
    else if (!code) reportTabRead(pathname, { state: "error" });
    else reportTabRead(pathname, { state: "ready", objectId: code, code });
  }, [pathname, reportTabRead, reading, code, model.state]);
  const address = view && analysisAddress(pathname, view, returnTo, tripId);
  useEffect(() => {
    if (!address || window.location.pathname !== pathname) return;
    if (view?.keyword) setLostKeyword(false);
    if (address !== pathname + window.location.search) window.history.replaceState(null, "", address);
  }, [view, pathname, address]);

  const terminal = ["outscope", "notfound", "deleted", "robot"].includes(model.state);
  // 被拒的根不能再把人送回其档案。其余来源（包括上级/成员跳转前的档案）按原地址返回。
  const unavailable = terminal && source?.detail && source.href.split(/[?#]/)[0] === pathname.slice(0, -5);
  const fallbackExit = terminal && (!source || unavailable);
  const exit = fallbackExit ? terminalExit(reach) : source;
  const exitHref = exit && tripId ? `${exit.href}${exit.href.includes("?") ? "&" : "?"}teamTrip=${tripId}` : exit?.href;
  const back = exit && exitHref && model.state !== "outscope" ? (
    <Link href={exitHref} prefetch={false}>
      <ArrowLeft size={14} aria-hidden />
      {`返回${exit.name}`}
    </Link>
  ) : undefined;
  const terminalAction = exit && exitHref && model.state === "outscope" ? (
    <Link href={exitHref} prefetch={false} className="rd-btn" data-variant="secondary">
      <ArrowLeft size={14} aria-hidden />
      {`${fallbackExit ? "去" : "返回"}${exit.name}`}
    </Link>
  ) : undefined;
  const profileLink = (href: string | null) => href && reach(href, target.scope === "support"
    ? ["service_m1_read", "service_m3_read"] : "user_c1hub_read") ? href : null;

  const selectedLayer = view && view.paymentStatus === "ALL" && !view.vRank && !view.keyword
    ? view.relation === "DIRECT" ? 1 : view.layer : null;
  const picked = active?.members.pickedLayer;
  const showScope = (layer?: number) => {
    active?.members.showScope(layer);
    membersTitleRef.current?.scrollIntoView({ block: "start" });
    membersTitleRef.current?.focus({ preventScroll: true });
  };
  const showRecent = (target: "total" | "direct" | { layer: number }, count: number) => {
    active?.members.showRecentMembers(target, count);
    membersTitleRef.current?.scrollIntoView({ block: "start" });
    membersTitleRef.current?.focus({ preventScroll: true });
  };
  const updatedNotice = active?.updated && active.fresh?.state === "ready" && active.team?.mode === "PUBLISHED"
    ? { asOfText: formatAsOfShort(active.team.teamAsOf), membersOnly: active.analysis.state === "not-open" } : null;

  return (
    <TeamAnalysisView
      model={model}
      scope={target.scope}
      back={back}
      terminalAction={terminalAction}
      notFoundCode={target.scoped ? undefined : target.targetId}
      updatedNotice={updatedNotice}
      lostPhoneNotice={lostKeyword}
      lostKeywordText={visit.lostPrivate && !visit.lostPhone ? "昵称关键字没有保留，请重新输入" : undefined}
      guidePageId={target.scope === "support" ? "C1ST" : "C1T"}
      membersTitleRef={membersTitleRef}
      selectedLayer={selectedLayer}
      layerOriginNote={picked && `来自逐层分布 · 第 ${picked} 层`}
      onShowAll={() => showScope()}
      onShowRecentMembers={(recentTarget, count) => showRecent(recentTarget, count)}
      onPickLayer={showScope}
      onPickLayerRecent={(layer, count) => showRecent({ layer }, count)}
      onDeepExpandedChange={expanded => setExpandedVersion(expanded && version ? version : null)}
      pagerRangeLabelOverride={active && rangeLabel(active, Boolean(version && expandedVersion === version))}
      ancestorHref={ancestor => teamHref(target.scope, ancestor.targetId, reach, returnTo, tripId)}
      memberTeamHref={row => {
        const id = memberTeamTarget(target.scope, row);
        return id ? teamHref(target.scope, id, reach, returnTo, tripId) : null;
      }}
      memberProfileHref={row => profileLink(memberHref(row, target.scope, true, address))}
      inviterProfileHref={inviter => profileLink(inviterHref(inviter, target.scope, true, address))}
      onMemberProfileNavigate={(member, column) => {
        const row = active?.members.records.find(item => item.userNo === member);
        if (!row || !address || !view) return;
        const profile = column === "member" ? memberHref(row, target.scope, true) : inviterHref(row.inviter, target.scope, true);
        if (profile) rememberProfileTrip(adminId, address, profile, { member, column }, view.keyword, version ?? undefined);
      }}
      memberFocusTarget={visit.focus}
    />
  );
}
