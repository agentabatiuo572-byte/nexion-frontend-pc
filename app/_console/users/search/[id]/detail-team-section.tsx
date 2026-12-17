"use client";

/**
 * 用户详情 / 客服完整资料「团队与互动」页签内的第二期「推荐团队」块与内嵌完整团队名单。
 * 视觉严格对齐已拍板原型 fission-detail.html（双主题 --rd-* 令牌，第 2 层内舱 border: 0），
 * 冲突项按 probe §6、PRD §4.3 与 DESIGN-CORE 处理；旧版后端（LEGACY）由 page.tsx 原样保留。
 */
import type { ReactNode } from "react";
import Link from "next/link";
import { AlertCircle, Clock3, Info, Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import { Button, Explain, Notice, StatusTag } from "@/app/components/rd";
import { TeamAmountText, TeamDash, TeamGrowthSummaryStrip } from "@/app/components/invitation/team-cells";
import { TeamMembersContent } from "@/app/components/invitation/team-members-content";
import { CountsNotice, type CountsView } from "@/app/components/invitation/invitation-view";
import { businessStamp, businessZone } from "@/lib/admin/business-time";
import type { DetailTeam } from "@/lib/admin/user360-team";
import { fmtNum } from "@/lib/format";
import type { useDetailTeam } from "./use-detail-team";

type DetailTeamState = ReturnType<typeof useDetailTeam>;

const LAYER_EIGHT_EXPLAIN = "第 7 层以下超出 1–7 层统计范围；团队等级、七层奖励、对碰各按原规则计算，这里的数只用于观察。";
const RULE_NOTE = "按当前邀请关系统计，和奖励结算记录不一定一致";

const RELATION_ERROR_DETAIL: Record<"CYCLE" | "ENVIRONMENT_CONFLICT" | "UNKNOWN_ENVIRONMENT", string> = {
  CYCLE: "这位用户的邀请关系存在成环异常，团队汇总和团队名单暂不显示；请联系值班人员核对。",
  ENVIRONMENT_CONFLICT: "这位用户的邀请关系存在跨测试与正式数据串链异常，团队汇总和团队名单暂不显示；请联系值班人员核对。",
  UNKNOWN_ENVIRONMENT: "这位用户的邀请关系数据有异常，团队汇总和团队名单暂不显示；请联系值班人员核对。",
};

function CountMetric({
  value,
  reason,
  lg = false,
}: {
  value: number | null;
  reason?: string;
  lg?: boolean;
}) {
  if (value === null) {
    return (
      <span className={lg ? "ud-team-v is-lg" : "ud-team-v"}>
        <TeamDash reason={reason} />
      </span>
    );
  }
  const zero = value === 0;
  return (
    <span className={`ud-team-v${lg ? " is-lg" : ""}${zero ? " is-zero" : ""}`}>
      {fmtNum(value)}
      <small>人</small>
    </span>
  );
}

export function DetailTeamSection({
  projection,
  team,
  counts,
  supportScope,
  active,
  readAt,
  referralError,
  referralRetry,
  analysisHref,
  onOpenAnalysis,
  live,
}: {
  projection: DetailTeam;
  team: DetailTeamState;
  counts: CountsView;
  supportScope: boolean;
  active: boolean;
  readAt: number | null;
  referralError: string | null;
  referralRetry: { onRetry: () => void; retrying: boolean; rereading: boolean };
  /** 推荐团队块标题行右侧「打开团队分析」链接（显示条件与返回由父页传入）。 */
  analysisHref?: string | null;
  onOpenAnalysis?: () => void;
  live?: ReactNode;
}) {
  if (projection.mode === "NO_ACCESS" || projection.mode === "LEGACY") return null;

  const { mode } = projection;
  const fresh = team.members.fresh;
  const showRuleNote = mode === "READY" || mode === "NO_STATS" || mode === "PENDING" || mode === "RELATION_ERROR" || mode === "UPDATING";

  const renderHeaderBadge = () => {
    if (mode === "READY" && fresh) {
      if (fresh.state === "delayed") {
        return (
          <span className="ud-team-asof" data-tone="warn">
            <TriangleAlert size={13} strokeWidth={2} aria-hidden />
            统计延迟
          </span>
        );
      }
      if (fresh.state === "failed") {
        return (
          <span className="ud-team-asof" data-tone="warn">
            <TriangleAlert size={13} strokeWidth={2} aria-hidden />
            更新失败
          </span>
        );
      }
      return (
        <span className="ud-team-asof">
          <Clock3 size={13} strokeWidth={1.9} aria-hidden />
          {fresh.text}
        </span>
      );
    }
    if (mode === "NO_STATS") return <StatusTag tone="warn" filled>团队统计暂不可用</StatusTag>;
    if (mode === "PENDING") {
      return (
        <span className="ud-team-asof">
          <Clock3 size={13} strokeWidth={1.9} aria-hidden />
          待统计
        </span>
      );
    }
    if (mode === "RELATION_ERROR") {
      return (
        <span className="ud-team-asof" data-tone="warn">
          <TriangleAlert size={13} strokeWidth={2} aria-hidden />
          关系异常
        </span>
      );
    }
    if (mode === "ERROR") return <StatusTag tone="danger" filled>加载失败</StatusTag>;
    if (mode === "UPDATING") {
      return (
        <span className="ud-team-asof">
          <Loader2 size={13} className="rd-spin" aria-hidden />
          正在更新统计…
        </span>
      );
    }
    return null;
  };

  const renderReady = () => {
    const stats = team.stats;
    if (!stats) return null;
    const totalCount = stats.total.count.value;
    const firstSevenCount = stats.firstSeven.count.value;
    const beyondSevenCount = stats.beyondSeven.count.value;
    const allInFirstSeven = totalCount !== null && totalCount > 0 && beyondSevenCount === 0 && firstSevenCount === totalCount;

    const totalAmt = stats.total.amountUsdt;
    const firstSevenAmt = stats.firstSeven.amountUsdt;
    const paidCount = stats.total.paidCount;
    const amountAllInFirstSeven = allInFirstSeven && (
      (totalAmt.value !== null && firstSevenAmt.value === totalAmt.value)
      || (totalAmt.value === null && firstSevenAmt.value === null && totalAmt.reason === firstSevenAmt.reason)
    );

    const paymentIncomplete = paidCount.value === null || totalAmt.value === null || firstSevenAmt.value === null;
    const paymentWhyText = paidCount.value === null && totalAmt.value === null
      ? "团队里有成员的付款暂时无法确认，付费人数和订单额暂不显示；人数照常。"
      : paidCount.value !== null && totalAmt.value === null
        ? "团队里有成员的订单退款金额暂时无法确认，订单额暂不显示；人数和付费人数照常。"
        : firstSevenAmt.value === null
          ? "第 1–7 层里有成员的付款暂时无法确认，该组订单额暂不显示；人数照常。"
          : (totalAmt.reason ?? paidCount.reason ?? firstSevenAmt.reason ?? "");

    const paidDashReason = paidCount.value === null ? paymentWhyText : undefined;
    const amtDashReason = totalAmt.value === null ? paymentWhyText : undefined;
    const firstSevenAmtDashReason = firstSevenAmt.value === null
      ? (totalAmt.value === null ? paymentWhyText : "第 1–7 层里有成员的付款暂时无法确认，该组订单额暂不显示；人数照常。")
      : undefined;

    return (
      <>
        {referralError && !referralRetry.rereading ? (
          <Notice
            tone="warn"
            action={
              <Button
                size="sm"
                icon={<RefreshCw size={13} aria-hidden />}
                loading={referralRetry.rereading}
                disabled={referralRetry.retrying}
                onClick={referralRetry.onRetry}
              >
                重试
              </Button>
            }
          >
            <b>以下是 {readAt !== null ? businessStamp(readAt) : ""}（{businessZone().label}）的数据，刷新失败。</b>
            {referralError}
          </Notice>
        ) : fresh?.state === "delayed" ? (
          <Notice
            tone="warn"
            action={
              <Button
                size="sm"
                icon={<RefreshCw size={13} aria-hidden />}
                loading={referralRetry.rereading}
                disabled={referralRetry.retrying}
                onClick={referralRetry.onRetry}
              >
                刷新
              </Button>
            }
          >
            <b>{fresh.text}。</b>团队人数、付费人数、订单额和名单排序停在这一刻，资金、在线和查看权限按当次读取时点显示；刷新只重读，不会触发重算。
          </Notice>
        ) : fresh?.state === "failed" ? (
          <Notice
            tone="warn"
            action={
              <Button
                size="sm"
                icon={<RefreshCw size={13} aria-hidden />}
                loading={referralRetry.rereading}
                disabled={referralRetry.retrying}
                onClick={referralRetry.onRetry}
              >
                刷新
              </Button>
            }
          >
            <b>{fresh.text}。</b>最近一次团队统计没有算完，下一份算好后刷新就能看到。
          </Notice>
        ) : null}

        <div className="ud-team-led">
          <div className="ud-team-tile ud-team-cnt3">
            <div className="ud-team-cc">
              <div className="ud-team-cap">按邀请关系</div>
              <div className="ud-team-kv">
                <span className="k">直接邀请</span>
                <CountMetric value={stats.direct.count.value} reason={stats.direct.count.reason} />
              </div>
              <div className="ud-team-kv">
                <span className="k">间接邀请</span>
                <CountMetric value={stats.indirect.count.value} reason={stats.indirect.count.reason} />
              </div>
            </div>

            <div className="ud-team-cc">
              <div className="ud-team-cap">按层级</div>
              {allInFirstSeven ? (
                <div className="ud-team-kv is-one">
                  <span className="k">全部在第 1–7 层内</span>
                </div>
              ) : (
                <div className="ud-team-kv">
                  <span className="k">第 1–7 层</span>
                  <CountMetric value={stats.firstSeven.count.value} reason={stats.firstSeven.count.reason} />
                </div>
              )}
              <div className="ud-team-kv">
                <span className="k">
                  第 8 层及以后
                  <Explain label="第 8 层及以后说明" side="top" align="start" content={LAYER_EIGHT_EXPLAIN} />
                </span>
                <CountMetric value={stats.beyondSeven.count.value} reason={stats.beyondSeven.count.reason} />
              </div>
            </div>

            <div className="ud-team-cc is-tot">
              <div className="ud-team-cap">合计</div>
              <div className="ud-team-kv">
                <span className="k">全部团队成员</span>
                <CountMetric value={stats.total.count.value} reason={stats.total.count.reason} lg />
              </div>
              <div className="ud-team-kv">
                <span className="k">付费成员</span>
                <CountMetric value={paidCount.value} reason={paidDashReason} lg />
              </div>
            </div>
          </div>

          <div className="ud-team-tile ud-team-focal">
            <div className="ud-team-cap">团队订单额 · 全部层级</div>
            <div className="ud-team-big">
              {totalAmt.value !== null ? (
                <>
                  <TeamAmountText raw={totalAmt.value} lead />
                  <small>USDT</small>
                </>
              ) : (
                <TeamDash reason={amtDashReason} />
              )}
            </div>
            {amountAllInFirstSeven ? (
              <div className="ud-team-kv">
                <span className="k">全部在第 1–7 层内</span>
              </div>
            ) : (
              <div className="ud-team-kv">
                <span className="k">第 1–7 层</span>
                <span className="ud-team-v">
                  {firstSevenAmt.value !== null ? (
                    <>
                      <TeamAmountText raw={firstSevenAmt.value} />
                      <small>USDT</small>
                    </>
                  ) : (
                    <TeamDash reason={firstSevenAmtDashReason} />
                  )}
                </span>
              </div>
            )}
            {paymentIncomplete && paymentWhyText && (
              <p className="ud-team-why">
                <Info size={13} strokeWidth={1.9} aria-hidden />
                <span>{paymentWhyText}</span>
              </p>
            )}
          </div>
        </div>

        {team.growth && (
          <TeamGrowthSummaryStrip
            className="ud-team-growth"
            growth={team.growth}
            teamWindow={team.members.teamWindow}
            onWindowChange={team.members.growthEnabled ? team.members.changeTeamWindow : undefined}
            subjectLabel={supportScope ? "这位客户" : "这位用户"}
            onOpenTotal={(count) => team.members.showRecentMembers("total", count)}
            onOpenDirect={(count) => team.members.showRecentMembers("direct", count)}
          />
        )}
      </>
    );
  };

  const renderNoStats = () => {
    const c = projection.mode === "NO_STATS" ? projection.counts : null;
    const available = c?.status === "AVAILABLE" && c.direct !== null && c.indirect !== null;
    const countReason = !available
      ? (c?.status === "PARTIAL" ? "人数没有读全，点右侧「重读」再试一次。" : "直接、间接人数暂时没读出来，点右侧「重读」再试一次。")
      : undefined;
    return (
      <>
        <div className="ud-team-led is-nostats">
          <div className="ud-team-tile ud-team-cnt2">
            <div className="ud-team-cc">
              <div className="ud-team-cap">直接邀请 · 第 1 层</div>
              <div className={`ud-team-big-cnt${available && c.direct === 0 ? " is-zero" : ""}`}>
                {available ? (
                  <>
                    {fmtNum(c.direct!)}
                    <small>人</small>
                  </>
                ) : (
                  <TeamDash reason={countReason} />
                )}
              </div>
            </div>
            <div className="ud-team-cc">
              <div className="ud-team-cap">间接邀请 · 第 2 层及以下</div>
              <div className={`ud-team-big-cnt${available && c.indirect === 0 ? " is-zero" : ""}`}>
                {available ? (
                  <>
                    {fmtNum(c.indirect!)}
                    <small>人</small>
                  </>
                ) : (
                  <TeamDash reason={countReason} />
                )}
              </div>
            </div>
          </div>

          <div className="ud-team-tile ud-team-nsbox" role="status">
            <span className="ud-team-ns-ico" aria-hidden>
              <Info size={16} strokeWidth={1.9} />
            </span>
            <div className="ud-team-ns-body">
              <b>团队统计暂不可用</b>
              <p>
                {available
                  ? "首份团队统计还没算出来，现在只显示直接、间接人数。付费人数、订单额、层级人数和完整团队名单等统计出来后才有；重读只重新加载，不会触发重算。"
                  : "首份团队统计还没算出来，且当前直接、间接人数暂未读全。付费人数、订单额、层级人数和完整团队名单等统计出来后才有；重读只重新加载，不会触发重算。"}
              </p>
            </div>
            <Button
              size="sm"
              icon={<RefreshCw size={13} aria-hidden />}
              loading={referralRetry.rereading}
              loadingText="重读中…"
              disabled={referralRetry.retrying}
              onClick={referralRetry.onRetry}
            >
              重读
            </Button>
          </div>
        </div>
        {!available && counts.kind === "partial" && <CountsNotice view={counts} />}
      </>
    );
  };

  const renderPending = () => (
    <div className="ud-team-bstate is-neutral" role="status">
      <span className="ud-team-bstate-ico" aria-hidden>
        <Clock3 size={16} strokeWidth={1.9} />
      </span>
      <div className="ud-team-bstate-body">
        <b>团队统计待生成</b>
        <p>这位用户刚注册，尚未进入已发布的团队统计。人数、付费人数、订单额和完整团队名单将在下一份统计发布后显示；刷新只拿最新数据，不会触发重算。</p>
      </div>
      <Button
        size="sm"
        icon={<RefreshCw size={13} aria-hidden />}
        loading={referralRetry.rereading}
        disabled={referralRetry.retrying}
        onClick={referralRetry.onRetry}
      >
        刷新
      </Button>
    </div>
  );

  const renderRelationError = () => {
    const detail = projection.mode === "RELATION_ERROR" ? RELATION_ERROR_DETAIL[projection.reason] : RELATION_ERROR_DETAIL.UNKNOWN_ENVIRONMENT;
    return (
      <div className="ud-team-bstate is-warn" role="status">
        <span className="ud-team-bstate-ico" aria-hidden>
          <TriangleAlert size={16} strokeWidth={1.9} />
        </span>
        <div className="ud-team-bstate-body">
          <b>邀请关系数据异常</b>
          <p>{detail}</p>
        </div>
        <Button
          size="sm"
          icon={<RefreshCw size={13} aria-hidden />}
          loading={referralRetry.rereading}
          disabled={referralRetry.retrying}
          onClick={referralRetry.onRetry}
        >
          刷新
        </Button>
      </div>
    );
  };

  const renderError = () => (
    <div className="ud-team-bstate is-error" role="alert" data-module-health-state="error">
      <span className="ud-team-bstate-ico" aria-hidden>
        <AlertCircle size={16} strokeWidth={1.9} />
      </span>
      <div className="ud-team-bstate-body">
        <b>推荐团队加载失败</b>
        <p>
          {referralError
            ? `这次没读出团队汇总和团队名单（${referralError.replace(/[。．.]+$/, "")}），页面其他区块照常。点「重试」再加载这一块。`
            : "这次没读出团队汇总和团队名单，页面其他区块照常。点「重试」再加载这一块。"}
        </p>
      </div>
      <Button
        size="sm"
        icon={<RefreshCw size={13} aria-hidden />}
        loading={referralRetry.rereading}
        loadingText="重试中…"
        disabled={referralRetry.retrying}
        onClick={referralRetry.onRetry}
      >
        重试
      </Button>
    </div>
  );

  const renderOutOfScope = () => (
    <div className="ud-team-bstate is-neutral" role="status">
      <span className="ud-team-bstate-ico" aria-hidden>
        <Info size={16} strokeWidth={1.9} />
      </span>
      <div className="ud-team-bstate-body">
        <b>客户不在你的范围</b>
        <p>这位客户已转出你的查看范围，团队汇总和团队名单已关闭，之前读到的内容不再显示。</p>
      </div>
    </div>
  );

  const renderUpdating = () => (
    <div className="ud-team-led" aria-busy="true">
      <div className="ud-team-tile ud-team-cnt3">
        <div className="ud-team-cc">
          <div className="ud-team-cap">按邀请关系</div>
          <div className="ud-team-kv"><span className="k">直接邀请</span><span className="tm-sum-sk" /></div>
          <div className="ud-team-kv"><span className="k">间接邀请</span><span className="tm-sum-sk" /></div>
        </div>
        <div className="ud-team-cc">
          <div className="ud-team-cap">按层级</div>
          <div className="ud-team-kv"><span className="k">第 1–7 层</span><span className="tm-sum-sk" /></div>
          <div className="ud-team-kv"><span className="k">第 8 层及以后</span><span className="tm-sum-sk" /></div>
        </div>
        <div className="ud-team-cc is-tot">
          <div className="ud-team-cap">合计</div>
          <div className="ud-team-kv"><span className="k">全部团队成员</span><span className="tm-sum-sk" /></div>
          <div className="ud-team-kv"><span className="k">付费成员</span><span className="tm-sum-sk" /></div>
        </div>
      </div>
      <div className="ud-team-tile ud-team-focal">
        <div className="ud-team-cap">团队订单额 · 全部层级</div>
        <div className="ud-team-big"><span className="tm-sum-sk is-wide" /></div>
        <div className="ud-team-kv"><span className="k">第 1–7 层</span><span className="tm-sum-sk" /></div>
      </div>
    </div>
  );

  const showEmbeddedList = (mode === "READY" && Boolean(team.stats)) || mode === "UPDATING";

  return (
    <section
      id="hub-referral"
      className="ud-blk ud-span2 ud-team-blk"
      data-counts-scope=""
      tabIndex={-1}
      aria-busy={referralRetry.rereading || mode === "UPDATING" || undefined}
    >
      <div className="ud-blk-hd ud-team-hd">
        <h3>推荐团队</h3>
        {renderHeaderBadge()}
        {(showRuleNote || analysisHref) && (
          <span className="ud-blk-end">
            {showRuleNote && <span className="ud-team-rule">{RULE_NOTE}</span>}
            {analysisHref && (
              <Link
                href={analysisHref}
                prefetch={false}
                className="rd-btn ud-team-analysis-btn"
                data-variant="secondary"
                data-size="sm"
                onNavigate={onOpenAnalysis}
              >
                打开团队分析
              </Link>
            )}
          </span>
        )}
      </div>

      {mode === "READY" && renderReady()}
      {mode === "NO_STATS" && renderNoStats()}
      {mode === "PENDING" && renderPending()}
      {mode === "RELATION_ERROR" && renderRelationError()}
      {mode === "ERROR" && renderError()}
      {mode === "OUT_OF_SCOPE" && renderOutOfScope()}
      {mode === "UPDATING" && renderUpdating()}

      {showEmbeddedList && (
        <TeamMembersContent
          variant="embedded"
          open={active}
          updating={mode === "UPDATING"}
          members={team.members}
          scope={supportScope ? "support" : "c1"}
          title="团队名单"
          memberLink={team.memberLink}
          inviterLink={team.inviterLink}
          onProfileNavigate={team.onProfileNavigate}
          teamUpdatedNotice={mode === "READY" && team.updatedAt ? { asOfText: team.updatedAt } : null}
          lostPhoneNotice={team.lostPhone}
          focusTarget={team.focus}
        />
      )}

      {live}
    </section>
  );
}
