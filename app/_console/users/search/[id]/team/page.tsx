"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import type { AnalysisScope, AnalysisTarget } from "@/lib/admin/team-analysis-client";
import { teamStatsView } from "@/lib/admin/team-display";
import type { TeamMember } from "@/lib/admin/team-members-client";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { TeamAnalysisView } from "./team-analysis-view";
import { useTeamAnalysis } from "./use-team-analysis";

export default function TeamAnalysisPage({ scope }: { scope: AnalysisScope }) {
  const { id } = useParams<{ id: string }>();
  const session = useAdminAuth(state => state.session);
  const epoch = useAdminAuth(state => state.authEpoch);
  const scoped = scope === "support" || (session?.supportScopedReader ?? session?.role === "support");
  return <AnalysisReader key={`${adminShellSessionKey(session, epoch)}:${scope}:${id}`} scope={scope} targetId={id} scoped={scoped} />;
}

/** 占位路由拼装：最终显示条件、回退链与来源参数由下一项接线替换。 */
function placeholderMemberTeamHref(scope: AnalysisScope, row: TeamMember): string | null {
  if (!row.navigable) return null;
  if (row.teamStatus === "PENDING" || row.teamStatus === "UNAVAILABLE") return null;
  const total = teamStatsView(row.teamStats).total.count.value;
  if (total === null || total <= 0) return null;
  if (scope === "support") {
    return row.customerId != null && String(row.customerId).trim()
      ? `/service/customers/${encodeURIComponent(String(row.customerId))}/team`
      : null;
  }
  return row.userNo ? `/users/search/${encodeURIComponent(row.userNo)}/team` : null;
}

function AnalysisReader(target: AnalysisTarget) {
  const model = useTeamAnalysis(target);

  // 占位回退出口与返回链：实际来源判断与权限可达检查由下一项接线替换。
  const fallbackHref = target.scope === "support" ? "/service/workbench" : "/users/search";
  const fallbackLabel = target.scope === "support" ? "去工作台" : "返回用户列表";
  const back = model.state === "outscope" ? undefined : (
    <Link href={fallbackHref} prefetch={false}>
      <ArrowLeft size={14} aria-hidden />
      {fallbackLabel}
    </Link>
  );
  const terminalAction = model.state === "outscope" ? (
    <Link href={fallbackHref} prefetch={false} className="rd-btn" data-variant="secondary">
      <ArrowLeft size={14} aria-hidden />
      {fallbackLabel}
    </Link>
  ) : undefined;

  // 仅映射当前成员表已选层号用于高亮预览；点层/点汇总联动逻辑由下一项接线替换。
  const selectedLayer = model.state === "active"
    ? model.members.relation === "DIRECT"
      ? (model.members.paymentStatus === "ALL" && !model.members.vRank && !model.members.view.keyword ? 1 : null)
      : (model.members.layer !== undefined && model.members.paymentStatus === "ALL" && !model.members.vRank && !model.members.view.keyword
        ? model.members.layer
        : null)
    : null;

  const handleShowAll = () => {
    // 占位回调：汇总「团队人数」点选切全部成员由下一项接线实现。
  };
  const handlePickLayer = (_layer: number) => {
    // 占位回调：逐层分布点层联动成员表由下一项接线实现。
  };

  return (
    <TeamAnalysisView
      model={model}
      scope={target.scope}
      back={back}
      terminalAction={terminalAction}
      notFoundCode={target.scoped ? undefined : target.targetId}
      selectedLayer={selectedLayer}
      onShowAll={handleShowAll}
      onPickLayer={handlePickLayer}
      memberTeamHref={(row) => placeholderMemberTeamHref(target.scope, row)}
    />
  );
}
