"use client";

import { useParams } from "next/navigation";
import { BlockState, Button, Notice, PageHeader } from "@/app/components/rd";
import { TeamAmountText } from "@/app/components/invitation/team-cells";
import { TeamMembersContent } from "@/app/components/invitation/team-members-content";
import { businessStamp, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { formatAccountStatus } from "@/lib/admin/c1-detail-display";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import { analysisTerminalText, type AnalysisScope, type AnalysisTarget } from "@/lib/admin/team-analysis-client";
import { teamGroupView, teamMembersView } from "@/lib/admin/team-display";
import { fmtNum } from "@/lib/format";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { useTeamAnalysis } from "./use-team-analysis";

export default function TeamAnalysisPage({ scope }: { scope: AnalysisScope }) {
  const { id } = useParams<{ id: string }>();
  const session = useAdminAuth(state => state.session);
  const epoch = useAdminAuth(state => state.authEpoch);
  const scoped = scope === "support" || (session?.supportScopedReader ?? session?.role === "support");
  return <AnalysisReader key={`${adminShellSessionKey(session, epoch)}:${scope}:${id}`} scope={scope} targetId={id} scoped={scoped} />;
}

// 待下一项按 v3 搭。这里只把各支结果接到现有组件，保留状态和重读入口。
function AnalysisReader(target: AnalysisTarget) {
  const model = useTeamAnalysis(target);
  if (model.state === "session" || model.state === "denied") return null;
  if (model.state === "resolving") return <BlockState state="loading" title="正在加载…" />;
  if (model.state !== "active") return <BlockState state="empty" title={analysisTerminalText[model.state]} />;
  const { identity, analysis, members } = model;
  const user = identity.data, data = analysis.data;
  const chain = data && "chain" in data ? data.chain : null;
  return <>
    <PageHeader title={model.scope === "support" ? "客户团队分析" : "团队分析"} useMenuName={false}
      meta={model.fresh?.text} actions={<Button loading={model.busy} onClick={model.refresh}>刷新</Button>} />
    <div data-identity={identity.state}>
      {identity.state === "loading" && <BlockState state="loading" title="正在加载身份…" />}
      {user && <span>{user.nickname} · {formatAccountStatus(user.status).label} · {user.userLevel} · {user.vRank} · {formatBusinessTimeCompact(user.registeredAt, "—")}（{businessZone().label}） · </span>}{model.userNo}
      {identity.error && <BlockState state="error" title="身份信息加载失败" detail={identity.error} onRetry={identity.retry} />}
    </div>
    <div data-analysis={analysis.state} data-root={data?.rootStatus} data-chain={chain?.state}>
      {analysis.state === "loading" && <BlockState state="loading" title="正在加载团队分析…" />}
      {analysis.state === "not-open" && <Notice tone="neutral">团队分析暂未开放</Notice>}
      {analysis.state === "changed" && <Notice tone="warn">数据已更新，请重新查询</Notice>}
      {analysis.error && <BlockState state="error" title="团队分析加载失败" detail={analysis.error} onRetry={analysis.retry} />}
      {data?.root.sandbox && <Notice tone="warn">测试环境用户，只统计同环境的人</Notice>}
      {chain?.state === "NONE" && <div>没有邀请人，是最上层</div>}
      {chain?.state === "UNKNOWN" && <Notice tone="warn">上级链路无法确认</Notice>}
      {chain?.state === "READY" && <div>{chain.ancestors.map(row => <span key={row.userNo}>{row.userNo} · {row.state === "DELETED" ? "已删除" : row.nickname} </span>)}</div>}
      {data?.rootStatus === "RELATION_ERROR" && <Notice tone="warn">{teamGroupView({ reason: data.reason }).count.reason}</Notice>}
      {(data?.rootStatus === "NO_STATS" || data?.rootStatus === "PENDING") && <BlockState state="empty"
        title={data.rootStatus === "PENDING" ? "待统计，下一份统计后出现" : "团队统计暂不可用"} onRetry={analysis.retry} retryLabel="重读" />}
      {data?.rootStatus === "READY" && <>
        <div>最深层级：{data.summary.maxDepth ?? "—"}</div>
        {[data.summary.total, ...data.layers].map((group, i) => <div key={i}>
          {i ? `第 ${i} 层` : "团队人数"}：{fmtNum(group.count)} 人 · 付费 {group.paidCount === undefined ? "—" : fmtNum(group.paidCount)} · {group.amountUsdt === undefined
            ? teamGroupView(group).amountUsdt.reason : <><TeamAmountText raw={group.amountUsdt} /> USDT</>}
        </div>)}
      </>}
    </div>
    {[identity, analysis, members].map((branch, i) => branch.state === "refreshing" ? <Notice key={i} tone="neutral">更新中</Notice>
      : branch.state === "stale" && branch.readAt !== null && <Notice key={i} tone="warn">以下是 {businessStamp(branch.readAt)} 的数据，刷新失败</Notice>)}
    <div data-members={members.state} data-result={members.data?.status}>
      {members.state === "stale" && <BlockState state="error" title="团队名单加载失败" detail={members.error} onRetry={members.retry} />}
      {members.data?.status === "UNAVAILABLE" ? <BlockState state="empty" title={teamMembersView(members.data).reason} onRetry={members.retry} retryLabel="重读" />
        : <TeamMembersContent variant="embedded" scope={model.scope} title="团队成员" members={members.state === "stale" ? { ...members, error: "" } : members} />}
    </div>
  </>;
}
