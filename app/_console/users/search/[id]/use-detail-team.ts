import { useEffect } from "react";
import { prioritizeExplicitPageScroll } from "@/app/components/shell/use-page-tab-scroll";
import { teamHref } from "@/lib/nav/team-analysis";
import { useReach } from "@/lib/nav/use-reach";
import { businessStamp } from "@/lib/admin/business-time";
import { teamGroupView, teamGrowthSummaryView, teamStatsView } from "@/lib/admin/team-display";
import type { TeamMember, MemberInviter, teamReadFailure } from "@/lib/admin/team-members-client";
import type { DetailTeam } from "@/lib/admin/user360-team";
import type { CapabilityStatus } from "@/lib/admin/support-home-capabilities";
import { memberHref, inviterHref, useTeamMembers } from "@/app/components/invitation/use-team-members";
import type { createTeamVisit } from "./detail-team-visit";

// 多个详情可能同时挂载，工单锚点和团队定位只找当前可见的档案。
export function detailSection(selector: string) {
  return [...document.querySelectorAll<HTMLElement>(".ud-page")].find(page => page.getClientRects().length)?.querySelector<HTMLElement>(selector) ?? null;
}

export function useDetailTeam({
  visit, route, projection, selected, pending, identity, userKey, userNo, nickname, support, scoped, growthCapability, onFailure,
}: {
  visit: ReturnType<typeof createTeamVisit>;
  route: string;
  projection?: DetailTeam;
  growthCapability?: CapabilityStatus;
  selected: boolean;
  pending: boolean;
  identity: string;
  userKey: string;
  userNo: string;
  nickname: string;
  support: boolean;
  scoped: boolean;
  onFailure: (failure: ReturnType<typeof teamReadFailure>) => void;
}) {
  const reach = useReach();
  const scope = support ? "support" : "c1";
  const canList = projection?.mode === "READY";
  const updating = projection?.mode === "UPDATING";
  const subject = canList || updating
    ? { userNo, name: nickname, targetId: userKey, team: canList ? projection.publication : undefined }
    : null;
  const members = useTeamMembers({
    open: selected && !!subject, paused: pending || updating, identity, subject, scope, scopedReader: scoped,
    tableKey: "detail-team-members-v2", initialRelation: "ALL", initialViewState: visit.view,
    growthCapability: growthCapability === "supported" ? undefined : growthCapability,
    onViewStateChange: visit.apply, onTeamReadFailure: onFailure,
  });

  const returnTo = visit.returnTo(members.view, route);
  const source = visit.analysisSource(members.view, route);
  useEffect(() => {
    if (visit.focus !== "analysis" || !selected || pending || !projection || updating) return;
    const block = detailSection("#hub-referral");
    if (!block) return;
    visit.focus = undefined;
    prioritizeExplicitPageScroll(block);
    block.scrollIntoView({ block: "start" });
    block.querySelector<HTMLElement>(".ud-team-analysis-btn")?.focus({ preventScroll: true });
  }, [visit, selected, pending, projection, updating]);
  const reachable = (href: string | null) => href && !members.isLoading
    && reach(href, support ? ["service_m1_read", "service_m3_read"] : "user_c1hub_read") ? href : null;
  const stats = canList ? teamStatsView(projection.stats) : null;
  const reason = projection?.mode === "PENDING" ? "待统计"
    : projection?.mode === "NO_STATS" ? "团队统计暂不可用"
    : projection?.mode === "RELATION_ERROR" ? teamGroupView({ reason: projection.reason }).count.reason
    : projection?.mode === "ERROR" ? "推荐团队加载失败"
    : projection?.mode === "OUT_OF_SCOPE" ? "客户不在你的范围"
    : projection?.mode === "UPDATING" ? "正在加载…"
    : stats?.total.amountUsdt.reason;
  const stamp = canList && visit.updated ? projection.publication.teamAsOf.slice(0, 16) : null;
  return {
    mode: projection?.mode, stats, reason, canList, members,
    growth: !canList || !growthCapability ? null
      : growthCapability === "failed" ? teamGrowthSummaryView(null, members.teamWindow)
      : growthCapability === "unsupported" || projection.publication.growthCapability === "supported"
        ? teamGrowthSummaryView(projection.stats.growth, members.teamWindow) : null,
    counts: projection?.mode === "NO_STATS" ? projection.counts : null,
    updatedAt: stamp && (businessStamp(Date.now()).slice(0, 10) === stamp.slice(0, 10) ? stamp.slice(11) : stamp),
    lostPhone: visit.lostPhone, focus: visit.focus === "analysis" ? undefined : visit.focus, revoked: visit.revoked,
    analysisHref: projection && projection.mode !== "NO_ACCESS" && projection.mode !== "OUT_OF_SCOPE" && !visit.revoked
      ? teamHref(scope, support ? userKey : userNo, reach, source) : null,
    onOpenAnalysis: () => visit.remember(members.view, "analysis", source),
    memberLink: (row: TeamMember) => reachable(memberHref(row, scope, canList, returnTo)),
    inviterLink: (inviter: MemberInviter | undefined) => reachable(inviterHref(inviter, scope, canList, returnTo)),
    onProfileNavigate: (member: string, column: "member" | "inviter") => visit.remember(members.view, { member, column }, returnTo),
  };
}
