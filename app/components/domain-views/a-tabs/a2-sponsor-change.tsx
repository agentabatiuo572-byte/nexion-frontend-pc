"use client";

/**
 * 「操作记录与审批」里修改邀请人审批单的详情（board 06）：按提交时的快照画，和发起人在 C1 弹窗第 2 步看到的是同一份（OP-69）。
 * 快照里有专属客服那一块就画（超管），没有就不画（非超管，B166 权限裁剪）；不按角色判断。
 * 已批准画执行结果；批准时情况变了被系统驳回，写驳回原因（staleReasons）。
 */
import { Fact, Facts, Fold, Notice } from "@/app/components/rd";
import type { A2OperationRow } from "@/lib/admin/a2-client";
import { SPONSOR_OP, SPONSOR_STALE, type SponsorTicketSnapshot } from "@/lib/admin/c1-sponsor-contract";
import {
  advisorSummary, partiesSummary, SponsorAdvisorSplit, SponsorConsequences, SponsorCountNote, SponsorParties, SponsorResultBlock, Who,
} from "../c-tabs/c1-sponsor-review";
import { Change } from "@/app/components/rd";

export const isSponsorTicket = (ticket: { operationCode?: string | null }) => ticket.operationCode === SPONSOR_OP;

/** 判断要点里加的两行：邀请人前后、专属客服前后（06 ①）。快照读不到时不加。 */
export function sponsorJudgmentRows(ticket: A2OperationRow) {
  const snapshot = ticket.sponsorChangeSnapshot;
  if (!snapshot) return [];
  const { preview } = snapshot;
  const plan = preview.advisor;
  const rebind = plan?.targetState === "AVAILABLE" && plan.target && (plan.rebindTotal ?? 0) > 0;
  const from = plan ? [...new Set(plan.changes.map((change) => change.fromAgentName ?? "待分配"))].join("、") : "";
  return [
    { label: "前后值", value: <Change from={preview.oldSponsor ? <Who party={preview.oldSponsor} /> : "无邀请人"} to={<Who party={preview.newSponsor} />} /> },
    ...(rebind ? [{ label: "专属客服", value: <><Change from={from} to={plan!.target!.name} /> 换 {plan!.rebindTotal} 人</> }] : []),
  ];
}

/** 驳回原因一句（06 ⑤）。 */
export function sponsorStaleText(snapshot: SponsorTicketSnapshot | undefined) {
  const reasons = (snapshot?.staleReasons ?? []).map((code) => SPONSOR_STALE[code] ?? "情况变了");
  return reasons.length ? `邀请人没有改。原因：${reasons.join("；")}。要改请重新发起。` : undefined;
}

/** 审批单详情的变更块。待审批：完整变更内容 + 两个折叠 + 批准后会怎样；已批准：执行结果 + 生效后的影响；驳回：原因。 */
export function A2SponsorChangeReview({ ticket, idPrefix, compact }: { ticket: { status: string; sponsorChangeSnapshot?: SponsorTicketSnapshot }; idPrefix: string; compact?: boolean }) {
  const snapshot = ticket.sponsorChangeSnapshot;
  if (!snapshot) return <Notice tone="warn">这张审批单的变更内容加载失败，请刷新后再看；批准前不要只凭摘要判断。</Notice>;
  const { preview, result } = snapshot;
  const showAdvisor = !!preview.advisor;
  const stale = sponsorStaleText(snapshot);
  if (ticket.status === "rejected" && stale) {
    return <Notice tone="warn" title="批准时核对发现情况变了，系统已驳回">{stale}</Notice>;
  }
  if (ticket.status === "approved" && result) {
    return <section className="a2-change-review" aria-label="完整变更内容">
      <div className="a2-change-title">完整变更内容</div>
      <SponsorResultBlock preview={preview} result={result} />
      <SponsorParties id={`${idPrefix}-parties`} preview={preview} title="三方在提交时的情况" oldLabel="原邀请人" advisor={showAdvisor} />
      <SponsorConsequences preview={preview} title="生效后的影响" showAdvisor={showAdvisor} />
      {result.vRankEvaluationQueued && <p className="c1sp-note">团队等级已登记重新评估，稍后到用户详情查看。</p>}
    </section>;
  }
  return <section className="a2-change-review" aria-label="完整变更内容">
    <div className="a2-change-title">完整变更内容</div>
    <Facts><Fact k="影响人数（提交时预览）" lead unit="人">{preview.affected.total ?? "—"}</Fact></Facts>
    <SponsorCountNote preview={preview} approval={!compact} brief={compact} />
    {showAdvisor ? <>
      <Fold inset title="三方在提交时的情况" summary={partiesSummary(preview)} alert={partiesSummary(preview) !== "都正常"}>
        <SponsorParties id={`${idPrefix}-parties`} preview={preview} title="" advisor />
      </Fold>
      <Fold inset title="专属客服怎么变" summary={advisorSummary(preview.advisor!)}>
        <SponsorAdvisorSplit id={`${idPrefix}-advisor`} preview={preview} />
      </Fold>
    </> : <SponsorParties id={`${idPrefix}-parties`} preview={preview} title="三方在提交时的情况" advisor={false} />}
    {compact
      // 批准框里理由框要一打开就看得到（D8）：「批准后会怎样」收进折叠，详情抽屉里常显的是同一份。
      ? <Fold inset title="批准后会怎样" summary="历史不动，之后按新关系算">
        <SponsorConsequences preview={preview} title="" showAdvisor={showAdvisor} />
      </Fold>
      : <SponsorConsequences preview={preview} title="批准后会怎样" showAdvisor={showAdvisor} />}
  </section>;
}
