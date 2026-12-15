import { useReach } from "@/lib/nav/use-reach";
import { businessStamp } from "@/lib/admin/business-time";
import { teamGroupView, teamStatsView } from "@/lib/admin/team-display";
import type { TeamMember, MemberInviter, teamReadFailure } from "@/lib/admin/team-members-client";
import type { DetailTeam } from "@/lib/admin/user360-team";
import { memberHref, inviterHref, useTeamMembers } from "@/app/components/invitation/use-team-members";
import type { createTeamVisit } from "./detail-team-visit";

export function useDetailTeam({
  visit, route, projection, selected, pending, identity, userKey, userNo, nickname, support, scoped, onFailure,
}: {
  visit: ReturnType<typeof createTeamVisit>;
  route: string;
  projection?: DetailTeam;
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
    onViewStateChange: visit.apply, onTeamReadFailure: onFailure,
  });

  const returnTo = visit.returnTo(members.view, route);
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
    counts: projection?.mode === "NO_STATS" ? projection.counts : null,
    updatedAt: stamp && (businessStamp(Date.now()).slice(0, 10) === stamp.slice(0, 10) ? stamp.slice(11) : stamp),
    lostPhone: visit.lostPhone, focus: visit.focus, revoked: visit.revoked,
    memberLink: (row: TeamMember) => reachable(memberHref(row, scope, canList, returnTo)),
    inviterLink: (inviter: MemberInviter | undefined) => reachable(inviterHref(inviter, scope, canList, returnTo)),
    onProfileNavigate: (member: string, column: "member" | "inviter") => visit.remember(members.view, { member, column }, returnTo),
  };
}
