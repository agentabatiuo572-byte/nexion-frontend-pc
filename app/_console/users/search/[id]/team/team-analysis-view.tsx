"use client";

import { useRef, type ReactNode, type RefObject } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  Clock3,
  Info,
  Loader2,
  Lock,
  Network,
  RefreshCw,
  Search,
  TriangleAlert,
  UserX,
} from "lucide-react";
import { BlockState, Button, Notice, PageHeader } from "@/app/components/rd";
import { TeamMembersContent, type TeamMembersFocus } from "@/app/components/invitation/team-members-content";
import { businessStamp } from "@/lib/admin/business-time";
import type { PageGuideContent } from "@/lib/admin/page-guides";
import {
  analysisTerminalText,
  type AnalysisAncestor,
  type AnalysisScope,
  type TeamAnalysis,
} from "@/lib/admin/team-analysis-client";
import { teamMembersView } from "@/lib/admin/team-display";
import { teamTitle } from "@/lib/nav/team-analysis";
import type { MemberInviter, TeamMember } from "@/lib/admin/team-members-client";
import { TeamAnalysisIdentityCard } from "./team-analysis-header";
import { TeamAnalysisOverview, TeamAnalysisOverviewSkeleton } from "./team-analysis-overview";
import type { TeamAnalysisModel } from "./use-team-analysis";
import "./team-analysis.css";

type ActiveModel = Extract<TeamAnalysisModel, { state: "active" }>;
type TerminalState = Exclude<TeamAnalysisModel["state"], "session" | "denied" | "resolving" | "active">;

export interface TeamAnalysisViewProps {
  model: TeamAnalysisModel;
  /** 页头返回链接（由接入方按来源与可达规则传入）。 */
  back?: ReactNode;
  /** 终态页（已删除 / 机器人 / 找不到 / 客户不在你的范围）底部出口动作。 */
  terminalAction?: ReactNode;
  /** 「这页怎么用」页面指南 ID 或自定义内容（由接入方传入）。 */
  guidePageId?: string;
  guideContent?: PageGuideContent;
  /** 同页换版成功后的提示；暂未开放时传 membersOnly: true，只说明成员表已更新。 */
  updatedNotice?: { asOfText: string; membersOnly?: boolean } | null;
  /** 恢复访问时手机号筛选未保留的提示。 */
  lostPhoneNotice?: boolean;
  lostKeywordText?: string;
  /** 逐层分布当前被成员表选中的层号（1..N），用于整行高亮与「成员表」标记。 */
  selectedLayer?: number | null;
  /** 成员表条件条右侧来源提示（如「来自逐层分布 · 第 n 层」）。 */
  layerOriginNote?: ReactNode;
  /** 点击汇总「团队人数」数字时触发。 */
  onShowAll?: () => void;
  /** 点击汇总「近期新增」人数时触发。 */
  onShowRecentMembers?: (target: "total" | "direct", count: number) => void;
  /** 点击逐层分布某一层人数数字时触发。 */
  onPickLayer?: (layer: number) => void;
  /** 点击逐层分布某一层「近期新增」人数时触发。 */
  onPickLayerRecent?: (layer: number, count: number) => void;
  /** 展开/收起「第 8 层及以后」时通知外层（可选）。 */
  onDeepExpandedChange?: (expanded: boolean) => void;
  /** 上级链路可打开节点的链接构造器（不传则按 scope 拼默认路由）。 */
  ancestorHref?: (ancestor: Extract<AnalysisAncestor, { navigable: true }>) => string | null;
  /** 成员表「操作」列「看团队」链接构造器；返回 null/undefined 时该行操作列留空。 */
  memberTeamHref?: (row: TeamMember) => string | null;
  /** 成员表用户资料链接构造器。 */
  memberProfileHref?: (row: TeamMember) => string | null;
  /** 成员表邀请人资料链接构造器。 */
  inviterProfileHref?: (inviter: MemberInviter | undefined) => string | null;
  /** 从成员表跳往资料前的焦点记录回调。 */
  onMemberProfileNavigate?: (member: string, column: "member" | "inviter") => void;
  /** 返回成员表时的焦点落点。 */
  memberFocusTarget?: TeamMembersFocus;
  /** 成员表标题 ref，供外层（点层/返回）滚动或交接焦点。 */
  membersTitleRef?: RefObject<HTMLElement | null>;
  /** 分页范围文案覆盖（如暂未开放或需显式带总数时）。 */
  pagerRangeLabelOverride?: string | null;
  /** 仅用于非受限 notfound 终态文案提示网址里的编码；受限/客服态绝不展示。 */
  notFoundCode?: string;
  /** 终态与解析中页头标题域（默认按 model.state === "active" 的 scope，非 active 时由调用方传入）。 */
  scope: AnalysisScope;
}

export function formatAsOfShort(asOf: string): string {
  const stamp = asOf.slice(0, 16);
  const today = businessStamp(Date.now()).slice(0, 10);
  return stamp.slice(0, 10) === today ? stamp.slice(11) : stamp;
}

export function cleanReadErrorReason(error: string | null | undefined): string {
  const trimmed = error?.trim();
  if (!trimmed) return "";
  return trimmed
    .replace(/[。.;；，,]*请重试[。.;；]*$/, "")
    .replace(/[。.;；]+$/, "")
    .trim();
}

function relationErrorDetail(
  reason: Extract<TeamAnalysis, { rootStatus: "RELATION_ERROR" }>["reason"],
  scope: AnalysisScope,
): string {
  const subject = scope === "support" ? "这位客户" : "这位用户";
  if (reason === "CYCLE") {
    return `${subject}的邀请关系出现成环异常，团队人数、付费人数、订单额和逐层暂不显示（不当 0），不影响别人的团队数。请联系值班人员核对。`;
  }
  if (reason === "ENVIRONMENT_CONFLICT") {
    return `${subject}的邀请关系存在跨测试与正式环境冲突，团队人数、付费人数、订单额和逐层暂不显示（不当 0），不影响别人的团队数。请联系值班人员核对。`;
  }
  return `${subject}的邀请关系环境数据异常，团队人数、付费人数、订单额和逐层暂不显示（不当 0），不影响别人的团队数。请联系值班人员核对。`;
}

function TerminalView({
  state,
  scope,
  back,
  terminalAction,
  guidePageId,
  guideContent,
  notFoundCode,
}: {
  state: TerminalState;
  scope: AnalysisScope;
  back?: ReactNode;
  terminalAction?: ReactNode;
  guidePageId?: string;
  guideContent?: PageGuideContent;
  notFoundCode?: string;
}) {
  const pageTitle = teamTitle(scope);
  const icon = state === "deleted"
    ? <UserX size={22} strokeWidth={1.9} aria-hidden />
    : state === "robot"
      ? <Bot size={22} strokeWidth={1.9} aria-hidden />
      : state === "notfound"
        ? <Search size={22} strokeWidth={1.9} aria-hidden />
        : <Lock size={22} strokeWidth={1.9} aria-hidden />;

  const detail = state === "deleted"
    ? "已删除的用户不计入任何团队，也没有自己的团队分析。"
    : state === "robot"
      ? "机器人不在用户邀请树里，没有团队数。"
      : state === "notfound"
        ? (notFoundCode
          ? `网址里的用户编码 ${notFoundCode} 没有对应的用户，可能输错了。`
          : "网址里的用户编码没有对应的用户，可能输错了。")
        : "这位客户不在你的可查看范围内，或已不存在。";

  return (
    <div className="rd-page ta-page" data-analysis-terminal={state}>
      <PageHeader
        title={pageTitle}
        useMenuName={false}
        back={back}
        pageId={guidePageId}
        guideContent={guideContent}
      />
      <section className="rd-panel ta-endp" role="status" aria-label={analysisTerminalText[state]}>
        <span className="ta-endp-ico">{icon}</span>
        <b>{analysisTerminalText[state]}</b>
        <p>{detail}</p>
        {terminalAction && <div className="ta-endp-act">{terminalAction}</div>}
      </section>
    </div>
  );
}

function ResolvingView({
  scope,
  back,
  guidePageId,
  guideContent,
}: {
  scope: AnalysisScope;
  back?: ReactNode;
  guidePageId?: string;
  guideContent?: PageGuideContent;
}) {
  const pageTitle = teamTitle(scope);
  return (
    <div className="rd-page ta-page" aria-busy="true">
      <PageHeader
        title={pageTitle}
        useMenuName={false}
        back={back}
        pageId={guidePageId}
        guideContent={guideContent}
        actions={(
          <Button
            variant="ghost"
            icon={<RefreshCw size={14} strokeWidth={2} aria-hidden />}
            aria-disabled={true}
          >
            刷新
          </Button>
        )}
      />
      <section className="rd-panel ta-idp" aria-label={scope === "support" ? "被看的客户加载中" : "被看的用户加载中"}>
        <div className="ta-idrow">
          <span className="ta-sk is-av" />
          <div className="ta-skl" style={{ gap: 8, width: 420, maxWidth: "100%" }}>
            <span className="ta-sk is-h20 is-w60" />
            <span className="ta-sk is-w40" />
          </div>
        </div>
        <div className="ta-lin">
          <div className="ta-lin-lab"><b>上级链路</b></div>
          <div className="ta-chain" aria-hidden>
            <span className="ta-sk is-h44" style={{ width: 150 }} />
            <span className="ta-sk is-h44" style={{ width: 120 }} />
            <span className="ta-sk is-h44" style={{ width: 150 }} />
            <span className="ta-sk is-h44" style={{ width: 150 }} />
          </div>
        </div>
      </section>
      <TeamAnalysisOverviewSkeleton />
    </div>
  );
}

function ActiveTeamAnalysisView({
  model,
  back,
  guidePageId,
  guideContent,
  updatedNotice,
  lostPhoneNotice,
  lostKeywordText,
  selectedLayer,
  layerOriginNote,
  onShowAll,
  onShowRecentMembers,
  onPickLayer,
  onPickLayerRecent,
  onDeepExpandedChange,
  ancestorHref,
  memberTeamHref,
  memberProfileHref,
  inviterProfileHref,
  onMemberProfileNavigate,
  memberFocusTarget,
  membersTitleRef: externalMembersTitleRef,
  pagerRangeLabelOverride,
}: Omit<TeamAnalysisViewProps, "model" | "terminalAction" | "notFoundCode" | "scope"> & {
  model: ActiveModel;
}) {
  const localMembersHeadingRef = useRef<HTMLHeadingElement>(null);
  const membersTitleRef = externalMembersTitleRef ?? localMembersHeadingRef;

  const { scope, identity, analysis, team, fresh, busy, refresh, members } = model;
  const pageTitle = teamTitle(scope);

  const isNoStats = analysis.data?.rootStatus === "NO_STATS" || team?.mode === "NO_STATS";
  const isInitialLoading = !team
    && identity.state === "loading"
    && analysis.state === "loading"
    && members.state === "loading";
  const isRefreshing = identity.state === "refreshing"
    || analysis.state === "refreshing"
    || members.state === "refreshing";

  const staleBranches = [identity, analysis, members].filter((branch) => branch.state === "stale");
  const hasStale = staleBranches.length > 0;
  const staleReadAt = staleBranches.reduce<number | null>(
    (latest, branch) => (branch.readAt !== null && (latest === null || branch.readAt > latest) ? branch.readAt : latest),
    null,
  );
  const asOfShort = team?.mode === "PUBLISHED" ? formatAsOfShort(team.teamAsOf) : null;
  const staleTimeLabel = asOfShort ?? (staleReadAt !== null ? businessStamp(staleReadAt).slice(11, 16) : null);

  const staleReasons = Array.from(
    new Set(
      staleBranches
        .map((branch) => cleanReadErrorReason(branch.error))
        .filter(Boolean),
    ),
  );
  const staleReasonText = staleReasons.join("；");
  const subjectLabel = scope === "support" ? "这位客户" : "这位用户";

  const retryStale = () => {
    if (busy) return;
    if (identity.state === "stale") identity.retry();
    if (analysis.state === "stale") analysis.retry();
    if (members.state === "stale") members.retry();
  };

  // 页头统计截至胶囊：不与下方 Notice 重复同一时刻（probe §8）；首次加载读回前留空（ST-31）。
  let headerMeta: ReactNode = null;
  if (!isNoStats) {
    if (isInitialLoading || (!team && (analysis.state === "loading" || members.state === "loading"))) {
      headerMeta = null;
    } else if (isRefreshing) {
      headerMeta = (
        <span className="ta-asofp is-prog" title="整页的团队数来自同一份统计">
          <Loader2 size={13} className="rd-spin" aria-hidden />
          {asOfShort ? `更新中 · 显示 ${asOfShort} 的统计` : "更新中…"}
        </span>
      );
    } else if (hasStale) {
      headerMeta = (
        <span className="ta-asofp is-danger" title={staleTimeLabel ? `显示的是 ${staleTimeLabel} 的统计` : undefined}>
          <AlertTriangle size={13} strokeWidth={2} aria-hidden />
          刷新失败
        </span>
      );
    } else if (fresh?.state === "delayed") {
      headerMeta = (
        <span className="ta-asofp is-warn" title={fresh.text}>
          <AlertTriangle size={13} strokeWidth={2} aria-hidden />
          统计延迟
        </span>
      );
    } else if (fresh?.state === "failed") {
      headerMeta = (
        <span className="ta-asofp is-warn" title={fresh.text}>
          <AlertTriangle size={13} strokeWidth={2} aria-hidden />
          更新失败
        </span>
      );
    } else if (fresh?.state === "ready") {
      headerMeta = (
        <span
          className="ta-asofp"
          title={analysis.state === "not-open" ? "成员表的统计截至时间" : "整页的团队数来自同一份统计"}
        >
          <Clock3 size={13} strokeWidth={2} aria-hidden />
          {fresh.text}
        </span>
      );
    }
  }

  const headerActions = isNoStats ? undefined : (
    <Button
      variant="ghost"
      icon={<RefreshCw size={14} strokeWidth={2} aria-hidden />}
      loading={isRefreshing}
      loadingText={<><Loader2 size={14} className="rd-spin" aria-hidden />更新中</>}
      aria-disabled={(!isRefreshing && (isInitialLoading || busy)) || undefined}
      onClick={refresh}
    >
      刷新
    </Button>
  );

  // 分析区状态判定
  const analysisReady = analysis.data?.rootStatus === "READY" ? analysis.data : null;
  const membersAlsoFailed = members.state === "failed";
  const showSameStatsHint = Boolean(analysisReady && members.data && members.data.status !== "UNAVAILABLE"
    && analysisReady.team.teamVersion === members.data.team.teamVersion);

  // 成员表 UNAVAILABLE 映射（NO_STATS / PENDING / RELATION_ERROR）
  const memberUnavailableState = (() => {
    if (members.data?.status !== "UNAVAILABLE") return null;
    const isMemNoStats = members.data.team.mode === "NO_STATS" || analysis.data?.rootStatus === "NO_STATS";
    const isMemPending = members.data.team.teamStatus === "PENDING" || analysis.data?.rootStatus === "PENDING";
    const isMemRelationErr = Boolean(members.data.teamStats?.reason) || analysis.data?.rootStatus === "RELATION_ERROR";
    if (isMemNoStats) {
      return {
        title: "团队统计暂不可用",
        detail: "首份团队统计还没算出来，成员表等统计出来后才有。点「重读」只看统计是否就绪，不会触发重算。",
        onRetry: members.retry,
        retryLabel: "重读",
        retrying: members.isRefreshing,
      };
    }
    if (isMemPending) {
      return {
        title: "待统计，下一份统计后出现",
        detail: `${subjectLabel}刚注册，还没进团队统计。下一份统计里有了就照常显示。`,
        onRetry: members.retry,
        retryLabel: "重读",
        retrying: members.isRefreshing,
      };
    }
    if (isMemRelationErr) {
      return {
        title: "团队关系异常，成员表暂不列出",
        detail: `${subjectLabel}的邀请关系有异常，成员表暂不列出。请联系值班人员核对。`,
        onRetry: members.retry,
        retryLabel: "重读",
        retrying: members.isRefreshing,
      };
    }
    return {
      title: "团队统计暂不可用",
      detail: teamMembersView(members.data).reason ?? "成员表暂时无法读取，可稍后重读。",
      onRetry: members.retry,
      retryLabel: "重读",
      retrying: members.isRefreshing,
    };
  })();

  // stale 或 UNAVAILABLE 时不要把旧表/状态框覆盖成读取失败卡片
  const effectiveMembers = members.state === "stale" || memberUnavailableState
    ? { ...members, error: "" }
    : members;

  const hasNotices = Boolean(
    updatedNotice
    || analysis.state === "changed"
    || hasStale
    || (!isNoStats && !isInitialLoading && (fresh?.state === "delayed" || fresh?.state === "failed"))
    || analysis.data?.root.sandbox,
  );

  const actionColumn = memberTeamHref ? {
    header: "操作",
    renderCell: (row: TeamMember) => {
      const href = memberTeamHref(row);
      if (!href) return null;
      return (
        <Link
          href={href}
          prefetch={false}
          className="tm-go-team"
          aria-label={`查看 ${row.userNo} 的团队分析`}
        >
          <Network size={13} strokeWidth={2} aria-hidden />
          看团队
        </Link>
      );
    },
  } : undefined;

  return (
    <div className="rd-page ta-page" data-analysis-scope={scope}>
      <PageHeader
        title={pageTitle}
        useMenuName={false}
        back={back}
        pageId={guidePageId}
        guideContent={guideContent}
        meta={headerMeta}
        actions={headerActions}
      />

      <TeamAnalysisIdentityCard model={model} ancestorHref={ancestorHref} />

      {hasNotices && (
        <div className="ta-notices">
          {updatedNotice && (
            <Notice tone="progress">
              <b>统计已更新。</b>
              {updatedNotice.membersOnly
                ? `成员表已换成 ${updatedNotice.asOfText} 的统计，保留条件并回到第 1 页。`
                : `汇总、链路、逐层和成员表都换成了 ${updatedNotice.asOfText} 的统计；成员表保留条件，回到第 1 页。`}
            </Notice>
          )}

          {analysis.state === "changed" && (
            <Notice
              tone="warn"
              action={(
                <Button
                  size="sm"
                  icon={<RefreshCw size={13} aria-hidden />}
                  loading={busy}
                  onClick={refresh}
                >
                  刷新
                </Button>
              )}
            >
              <b>统计已更新。</b>当前查看的是上一份统计，点「刷新」按最新一份统计刷新整页。
            </Notice>
          )}

          {hasStale && (
            <Notice
              tone="danger"
              action={(
                <Button
                  size="sm"
                  icon={<RefreshCw size={13} aria-hidden />}
                  loading={busy}
                  aria-label="重试刷新页面数据"
                  onClick={retryStale}
                >
                  重试
                </Button>
              )}
            >
              <b>
                刷新失败
                {staleTimeLabel ? `，显示的是 ${staleTimeLabel} 的统计` : ""}
              </b>
              {staleReasonText ? ` · ${staleReasonText}。` : "。"}
              上一次的结果保留着。
            </Notice>
          )}

          {!isNoStats && !isInitialLoading && fresh?.state === "delayed" && (
            <Notice
              tone="warn"
              action={(
                <Button
                  size="sm"
                  icon={<RefreshCw size={13} aria-hidden />}
                  loading={busy}
                  onClick={refresh}
                >
                  刷新
                </Button>
              )}
            >
              <b>{fresh.text}。</b>页面上的团队数已超过 2 分钟没更新，可以刷新重读；重读不会触发重算。
            </Notice>
          )}

          {!isNoStats && !isInitialLoading && fresh?.state === "failed" && (
            <Notice tone="warn">
              <b>{fresh.text}。</b>最近一次统计没有发布成功，系统会自动再算；不用操作。
            </Notice>
          )}

          {analysis.data?.root.sandbox && (
            <Notice tone="neutral">
              <b>测试环境用户，只统计同环境的人。</b>正式用户的团队不含他，他的团队也只含同环境的用户。
            </Notice>
          )}
        </div>
      )}

      {/* 汇总与逐层分析主区 */}
      <div
        data-analysis={analysis.state}
        data-root={analysis.data?.rootStatus}
        data-chain={analysis.data && "chain" in analysis.data ? analysis.data.chain.state : undefined}
      >
        {analysis.state === "loading" && !analysis.data ? (
          <TeamAnalysisOverviewSkeleton />
        ) : analysis.state === "not-open" ? (
          <section className="rd-panel ta-state-panel" aria-label="团队分析暂未开放">
            <div className="ta-bstate" role="status">
              <span className="ta-bstate-ico" aria-hidden>
                <Info size={18} strokeWidth={1.9} />
              </span>
              <div className="ta-bstate-body">
                <b>团队分析暂未开放</b>
                <p>
                  {membersAlsoFailed
                    ? "当前仅支持查看身份信息与成员表，汇总、上级链路和逐层分布暂未开放。"
                    : "汇总、上级链路和逐层分布暂未开放，身份信息与成员表照常。"}
                </p>
              </div>
            </div>
          </section>
        ) : analysis.state === "failed" && !analysis.data ? (
          <section className="rd-panel ta-state-panel" aria-label="团队分析加载失败">
            {(() => {
              const cleanErr = cleanReadErrorReason(analysis.error);
              const base = cleanErr
                ? `汇总、上级链路和逐层分布这次没读出来 · ${cleanErr}。`
                : "汇总、上级链路和逐层分布这次没读出来。";
              return (
                <BlockState
                  state="error"
                  title="团队分析加载失败"
                  detail={membersAlsoFailed ? base : `${base}成员表照常，可以先看成员。`}
                  onRetry={analysis.retry}
                  retrying={analysis.busy}
                  retryLabel="重试"
                  retryKey="team-analysis-main"
                />
              );
            })()}
          </section>
        ) : analysis.data?.rootStatus === "NO_STATS" ? (
          <section className="rd-panel ta-state-panel" aria-label="团队统计暂不可用">
            <div className="ta-bstate" role="status">
              <span className="ta-bstate-ico" aria-hidden>
                <Info size={18} strokeWidth={1.9} />
              </span>
              <div className="ta-bstate-body">
                <b>团队统计暂不可用</b>
                <p>首份团队统计还没算出来，汇总、上级链路、逐层和成员表等统计出来后才有。点「重读」只看统计是否就绪，不会触发重算。</p>
              </div>
              <div className="ta-bstate-act">
                <Button
                  size="sm"
                  icon={<RefreshCw size={13} aria-hidden />}
                  loading={analysis.busy}
                  aria-label="重读团队统计"
                  onClick={analysis.retry}
                >
                  重读
                </Button>
              </div>
            </div>
          </section>
        ) : analysis.data?.rootStatus === "PENDING" ? (
          <section className="rd-panel ta-state-panel" aria-label="待统计">
            <div className="ta-bstate is-prog" role="status">
              <span className="ta-bstate-ico" aria-hidden>
                <Clock3 size={18} strokeWidth={1.9} />
              </span>
              <div className="ta-bstate-body">
                <b>待统计，下一份统计后出现</b>
                <p>{subjectLabel}刚注册，还没进团队统计。下一份统计里有了，汇总、链路、逐层和成员表就照常显示。</p>
              </div>
              <div className="ta-bstate-act">
                <Button
                  size="sm"
                  icon={<RefreshCw size={13} aria-hidden />}
                  loading={analysis.busy}
                  aria-label="重读团队统计"
                  onClick={analysis.retry}
                >
                  重读
                </Button>
              </div>
            </div>
          </section>
        ) : analysis.data?.rootStatus === "RELATION_ERROR" ? (
          <section className="rd-panel ta-state-panel" aria-label="团队关系异常">
            <div className="ta-bstate is-warn" role="status">
              <span className="ta-bstate-ico" aria-hidden>
                <TriangleAlert size={18} strokeWidth={1.9} />
              </span>
              <div className="ta-bstate-body">
                <b>团队关系异常，团队数暂不显示</b>
                <p>{relationErrorDetail(analysis.data.reason, scope)}</p>
              </div>
              <div className="ta-bstate-act">
                <Button
                  size="sm"
                  icon={<RefreshCw size={13} aria-hidden />}
                  loading={analysis.busy}
                  aria-label="重读团队关系状态"
                  onClick={analysis.retry}
                >
                  重读
                </Button>
              </div>
            </div>
          </section>
        ) : analysisReady ? (
          <TeamAnalysisOverview
            data={analysisReady}
            selectedLayer={selectedLayer}
            showGrowth={members.growthEnabled}
            teamWindow={members.teamWindow}
            growth={model.growth}
            onTeamWindowChange={members.changeTeamWindow}
            onShowAll={onShowAll}
            onShowRecentMembers={onShowRecentMembers}
            onPickLayer={onPickLayer}
            onPickLayerRecent={onPickLayerRecent}
            onDeepExpandedChange={onDeepExpandedChange}
          />
        ) : null}
      </div>

      {/* 成员表区：复用二期 embedded 名单，附分析页专用标题、来源提示、操作列与状态文案 */}
      <section
        className="rd-panel ta-memp"
        aria-label="团队成员"
        data-members={members.state}
        data-result={members.data?.status}
      >
        <div className="ta-c-hd">
          <h2 ref={membersTitleRef as RefObject<HTMLHeadingElement | null>} tabIndex={-1}>
            团队成员
          </h2>
          {showSameStatsHint && <span className="ta-hint">和汇总、逐层是同一份统计</span>}
        </div>
        <TeamMembersContent
          variant="embedded"
          analysisMode
          analysisAvailable={Boolean(analysisReady)}
          scope={scope}
          updating={members.isRefreshing}
          members={effectiveMembers}
          titleRef={membersTitleRef}
          memberLink={memberProfileHref}
          inviterLink={inviterProfileHref}
          onProfileNavigate={onMemberProfileNavigate}
          focusTarget={memberFocusTarget}
          lostPhoneNotice={lostPhoneNotice}
          lostKeywordText={lostKeywordText}
          layerOriginNote={layerOriginNote}
          actionColumn={actionColumn}
          unavailableState={memberUnavailableState}
          pagerRangeLabelOverride={pagerRangeLabelOverride}
        />
      </section>
    </div>
  );
}

export function TeamAnalysisView({
  model,
  scope,
  back,
  terminalAction,
  guidePageId,
  guideContent,
  notFoundCode,
  ...rest
}: TeamAnalysisViewProps) {
  if (model.state === "session" || model.state === "denied") return null;
  if (model.state === "resolving") {
    return (
      <ResolvingView
        scope={scope}
        back={back}
        guidePageId={guidePageId}
        guideContent={guideContent}
      />
    );
  }
  if (model.state !== "active") {
    return (
      <TerminalView
        state={model.state}
        scope={scope}
        back={back}
        terminalAction={terminalAction}
        guidePageId={guidePageId}
        guideContent={guideContent}
        notFoundCode={model.state === "notfound" ? notFoundCode : undefined}
      />
    );
  }
  return (
    <ActiveTeamAnalysisView
      model={model}
      back={back}
      guidePageId={guidePageId}
      guideContent={guideContent}
      {...rest}
    />
  );
}
