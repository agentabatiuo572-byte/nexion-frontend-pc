"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import type { AnalysisScope, AnalysisTarget } from "@/lib/admin/team-analysis-client";
import { teamStatsView } from "@/lib/admin/team-display";
import type { TeamMember } from "@/lib/admin/team-members-client";
import { fmtNum } from "@/lib/format";
import { useReach } from "@/lib/nav/use-reach";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { analysisAddress, readAnalysisVisit } from "./analysis-visit";
import { formatAsOfShort, TeamAnalysisView } from "./team-analysis-view";
import { useTeamAnalysis, type TeamAnalysisModel } from "./use-team-analysis";

export default function TeamAnalysisPage({ scope }: { scope: AnalysisScope }) {
  const { id } = useParams<{ id: string }>();
  const session = useAdminAuth(state => state.session);
  const epoch = useAdminAuth(state => state.authEpoch);
  const scoped = scope === "support" || (session?.supportScopedReader ?? session?.role === "support");
  return <AnalysisReader key={`${adminShellSessionKey(session, epoch)}:${scope}:${id}`} scope={scope} targetId={id} scoped={scoped} />;
}

function memberTeamPath(scope: AnalysisScope, row: TeamMember): string | null {
  if (!row.navigable) return null;
  const total = teamStatsView(row.teamStats).total.count.value;
  if (total === null || total <= 0) return null;
  if (scope === "support") {
    const id = String(row.customerId ?? "");
    return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? `/service/customers/${id}/team` : null;
  }
  return /^U\d+$/.test(row.userNo) ? `/users/search/${row.userNo}/team` : null;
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
    const layer = view.relation === "DIRECT" ? 1 : view.layer;
    if (layer && (layer <= 7 || data.layers.length === 8 || expanded)) {
      if (data.layers[layer - 1]?.count === result.total) return null;
    } else if (!layer && view.relation === "ALL" && data.summary.total.count === result.total) return null;
  }
  return `共 ${fmtNum(result.total)} 人`;
}

function AnalysisReader(target: AnalysisTarget) {
  const pathname = usePathname();
  const params = useSearchParams();
  const reach = useReach();
  const [visit] = useState(() => readAnalysisVisit(params.toString()));
  const [lostKeyword, setLostKeyword] = useState(visit.lostPhone || visit.lostPrivate);
  const [expandedVersion, setExpandedVersion] = useState<string | null>(null);
  const membersTitleRef = useRef<HTMLHeadingElement>(null);
  const model = useTeamAnalysis(target, visit.view);
  const active = model.state === "active" ? model : null;
  const view = active?.members.view;
  const version = active?.team?.teamVersion;
  const returnTo = params.get("returnTo");
  useEffect(() => {
    if (!view || window.location.pathname !== pathname) return;
    if (view.keyword) setLostKeyword(false);
    const address = analysisAddress(pathname, view, returnTo);
    if (address !== pathname + window.location.search) window.history.replaceState(null, "", address);
  }, [view, pathname, returnTo]);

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

  const selectedLayer = view && view.paymentStatus === "ALL" && !view.vRank && !view.keyword
    ? view.relation === "DIRECT" ? 1 : view.layer : null;
  const picked = active?.members.pickedLayer;
  const showScope = (layer?: number) => {
    active?.members.showScope(layer);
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
      membersTitleRef={membersTitleRef}
      selectedLayer={selectedLayer}
      layerOriginNote={picked && `来自逐层分布 · 第 ${picked} 层`}
      onShowAll={() => showScope()}
      onPickLayer={showScope}
      onDeepExpandedChange={expanded => setExpandedVersion(expanded && version ? version : null)}
      pagerRangeLabelOverride={active && rangeLabel(active, Boolean(version && expandedVersion === version))}
      memberTeamHref={row => {
        const path = memberTeamPath(target.scope, row);
        return path && reach(path) ? path : null;
      }}
    />
  );
}
