"use client";

/**
 * 「操作记录与审批」里修改邀请人审批单的详情（board 06）：按提交时的快照画，和发起人在 C1 弹窗第 2 步看到的是同一份（OP-69）。
 * 快照里有专属客服那一块就画（超管），没有就不画（非超管，B166 权限裁剪）；不按角色判断。
 * 已批准画执行结果；批准时情况变了被系统驳回，写驳回原因（staleReasons）。
 */
import { Fragment, type ReactNode } from "react";
import { AdminIdentityInline, Change, Fact, Facts, Fold, Notice } from "@/app/components/rd";
import type { A2OperationRow } from "@/lib/admin/a2-client";
import { SPONSOR_OP, SPONSOR_STALE, type SponsorTicketSnapshot } from "@/lib/admin/c1-sponsor-contract";
import {
  advisorSummary, partiesSummary, SponsorAdvisorSplit, SponsorConsequences, SponsorCountNote, SponsorKeyRows, SponsorParties, SponsorResultBlock, SponsorUndoFact, Who,
} from "../c-tabs/c1-sponsor-review";

export const isSponsorTicket = (ticket: { operationCode?: string | null }) => ticket.operationCode === SPONSOR_OP;

/** 判断要点里加的两行：邀请人前后、专属客服前后（06 ①）。快照读不到时不加。 */
export function sponsorJudgmentRows(ticket: A2OperationRow) {
  const snapshot = ticket.sponsorChangeSnapshot;
  if (!snapshot) return [];
  const { preview } = snapshot;
  const plan = preview.advisor;
  const rebind = plan?.targetState === "AVAILABLE" && plan.target && (plan.rebindTotal ?? 0) > 0;
  const from: ReactNode = (() => {
    if (!plan) return "";
    if (!plan.changes.some((change) => change.fromAgentIdentity)) {
      return [...new Set(plan.changes.map((change) => change.fromAgentName ?? "待分配"))].join("、");
    }
    const seen = new Set<string>();
    const items: ReactNode[] = [];
    for (const change of plan.changes) {
      const fallback = change.fromAgentName ?? "待分配";
      const key = change.fromAgentAdminId !== null ? `id:${change.fromAgentAdminId}` : `name:${fallback}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(
        <Fragment key={key}>
          {items.length > 0 && "、"}
          <AdminIdentityInline identity={change.fromAgentIdentity} fallback={fallback} />
        </Fragment>,
      );
    }
    return items;
  })();
  return [
    { label: "前后值", value: <Change from={preview.oldSponsor ? <Who party={preview.oldSponsor} /> : "无邀请人"} to={<Who party={preview.newSponsor} />} /> },
    ...(rebind ? [{ label: "专属客服", value: <><Change from={from} to={<AdminIdentityInline identity={plan!.target!.nameIdentity} fallback={plan!.target!.name} />} /> 换 {plan!.rebindTotal} 人</> }] : []),
  ];
}

/** 驳回原因一句（06 ⑤）。 */
export function sponsorStaleText(snapshot: SponsorTicketSnapshot | undefined) {
  const reasons = (snapshot?.staleReasons ?? []).map((code) => SPONSOR_STALE[code] ?? "情况变了");
  return reasons.length ? `邀请人没有改。原因：${reasons.join("；")}。要改请重新发起。` : undefined;
}

/**
 * 批准框的关键信息（OP-47、OP-69、VS-102）：影响人数、对象、邀请人前后、专属客服前后（只在快照里有客服时）、能否撤销，和发起时第 2 步同一份。
 * 发起理由和审批单号由调用方接在后面。
 */
export function SponsorApprovalRows({ snapshot, object }: { snapshot: SponsorTicketSnapshot; object: ReactNode }) {
  return <>
    <SponsorKeyRows preview={snapshot.preview} label="影响人数（提交时预览）" object={object} />
    <SponsorUndoFact preview={snapshot.preview} />
  </>;
}

/**
 * 审批单详情的变更块。待审批：完整变更内容 + 两个折叠 + 批准后会怎样；已批准：执行结果 + 生效后的影响；
 * 驳回、撤回、过期：结论 + 原来要改的内容（对象、发起理由、前后值、三方情况）。
 * compact 是批准框：前后值已在关键信息区，这里只放明细折叠，理由框打开就看得到（量尺 D8-reason）。
 */
export function A2SponsorChangeReview({ ticket, idPrefix, compact, reason }: { ticket: { status: string; sponsorChangeSnapshot?: SponsorTicketSnapshot }; idPrefix: string; compact?: boolean; reason?: string }) {
  const snapshot = ticket.sponsorChangeSnapshot;
  if (!snapshot) return <Notice tone="warn">这张审批单的变更内容加载失败，请刷新后再看；批准前不要只凭摘要判断。</Notice>;
  const { preview, result } = snapshot;
  const showAdvisor = !!preview.advisor;
  const stale = sponsorStaleText(snapshot);
  if (ticket.status !== "pending" && !(ticket.status === "approved" && result)) {
    // 驳回说明是提示条，放在灰底块外面（面板最多两层，VS-72）。
    return <>{ticket.status === "rejected" && stale && <Notice tone="warn" title="批准时核对发现情况变了，系统已驳回">{stale}</Notice>}
    <section className="a2-change-review" aria-label="原来要改的内容">
      <div className="a2-change-title">原来要改的内容</div>
      <Facts>
        <SponsorKeyRows preview={preview} label="影响人数（提交时预览）" object={<Who party={preview.subject} />} />
        {reason && <Fact k="发起理由">{reason}</Fact>}
      </Facts>
      <Fold inset title="三方在提交时的情况" summary={partiesSummary(preview)}>
        <SponsorParties id={`${idPrefix}-parties`} preview={preview} title="" advisor={showAdvisor} />
      </Fold>
      {showAdvisor && <Fold inset title="专属客服怎么变" summary={advisorSummary(preview.advisor!)}>
        <SponsorAdvisorSplit id={`${idPrefix}-advisor`} preview={preview} />
      </Fold>}
    </section></>;
  }
  if (compact) {
    return <section className="a2-change-review a2sp-approve" aria-label="完整变更内容">
      <Fold inset title={showAdvisor ? "三方情况和专属客服明细" : "三方在提交时的情况"} summary={partiesSummary(preview)} alert={partiesSummary(preview) !== "都正常"}>
        <SponsorParties id={`${idPrefix}-parties`} preview={preview} title={showAdvisor ? "三方在提交时的情况" : ""} advisor={showAdvisor} />
        {showAdvisor && <SponsorAdvisorSplit id={`${idPrefix}-advisor`} preview={preview} title="专属客服怎么变" />}
      </Fold>
      <Fold inset title="批准后会怎样" summary="已发的不动，没结算的按新关系算">
        <SponsorConsequences preview={preview} title="" showAdvisor={showAdvisor} />
      </Fold>
    </section>;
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
    <SponsorCountNote preview={preview} approval />
    {showAdvisor ? <>
      <Fold inset title="三方在提交时的情况" summary={partiesSummary(preview)} alert={partiesSummary(preview) !== "都正常"}>
        <SponsorParties id={`${idPrefix}-parties`} preview={preview} title="" advisor />
      </Fold>
      <Fold inset title="专属客服怎么变" summary={advisorSummary(preview.advisor!)}>
        <SponsorAdvisorSplit id={`${idPrefix}-advisor`} preview={preview} />
      </Fold>
    </> : <SponsorParties id={`${idPrefix}-parties`} preview={preview} title="三方在提交时的情况" advisor={false} />}
    <SponsorConsequences preview={preview} title="批准后会怎样" showAdvisor={showAdvisor} />
  </section>;
}
