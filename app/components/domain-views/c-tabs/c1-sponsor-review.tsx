"use client";

/**
 * 修改邀请人的影响块（boards 05b、06）：三方情况、专属客服怎么变、批准后会怎样、执行结果。
 * C1 弹窗第 2 步和 A2 审批单详情共用，同一份数据同一种写法（OP-69）。只管显示：快照里有什么画什么，
 * 非超管读者的快照没有专属客服那一块（B166），这里按有没有这一块画，不判断角色。
 */
import { Fragment, type ReactNode } from "react";
import { AdminIdentityCell, AdminIdentityInline, adminIdentityFullText, Change, Fact, Facts, KeepText, StatusTag, Table, Td, Th } from "@/app/components/rd";
import { CircleCheck, PauseCircle } from "lucide-react";
import { ASSIGNMENT_SOURCE_LABELS, type SupportAssignmentSource } from "@/lib/admin/support-advisor-contract";
import { fmtNum } from "@/lib/format";
import { statusView } from "./c1-user-cells";
import { statusCell } from "./types";
import { gapped, useEvenGaps } from "../even-gaps";
import type { SponsorAdvisorPlan, SponsorParty, SponsorPreview, SponsorResult } from "@/lib/admin/c1-sponsor-change";
// A2 审批单详情也用这些影响块：样式在 C 域样式表里，这里带上，A2 页面才有。
import "../c-domain.css";

const n = (value: number | null | undefined) => value === null || value === undefined ? "—" : fmtNum(value);
const sourceText = (source: string | null | undefined) => source ? ASSIGNMENT_SOURCE_LABELS[source as SupportAssignmentSource] ?? source : undefined;

/** 「何静 U00000015」：名字在前，编号等宽。 */
export function Who({ party }: { party: Pick<SponsorParty, "nickname" | "userNo"> }) {
  return <span className="c1sp-who">{party.nickname} <span data-mono>{party.userNo}</span></span>;
}

/** 三方现在的情况（05b 4a）：谁 · 用户 · 状态 · 团队等级 · 专属客服。专属客服一列只在快照里有客服时出现。 */
export function SponsorParties({ id, preview, title, oldLabel = "现在的邀请人", advisor = true }: { id: string; preview: SponsorPreview; title: ReactNode; oldLabel?: string; advisor?: boolean }) {
  const rows: { who: string; party: SponsorParty; self?: boolean }[] = [
    { who: "本人", party: preview.subject, self: true },
    ...(preview.oldSponsor ? [{ who: oldLabel, party: preview.oldSponsor }] : []),
    { who: "新邀请人", party: preview.newSponsor },
  ];
  useEvenGaps(id, [preview, advisor]);
  return (
    <section className="c1sp-block" aria-label={typeof title === "string" ? title : undefined}>
      <div className="c1sp-sub">{title}</div>
      <Table id={id} label="三方情况" className="c1sp-table">
        <thead><tr>{gapped("th", [
          <Th key="who">谁</Th>, <Th key="user">用户</Th>, <Th key="status">状态</Th>, <Th key="rank">团队等级</Th>,
          advisor && <Th key="advisor">专属客服</Th>,
        ])}</tr></thead>
        <tbody>{rows.map(({ who, party, self }) => {
          const view = statusView(party.status);
          const Icon = view.icon;
          return <tr key={who}>{gapped("td", [
            <Td key="who" className="c1sp-weak">{who}</Td>,
            <Td key="user" className="c1sp-user"><span className="c1sp-name" title={party.nickname}>{party.nickname}</span><span className="c1sp-code" data-mono>{party.userNo}</span></Td>,
            <Td key="status"><span className="c1sp-status" data-tone={view.tone}><Icon size={14} strokeWidth={1.9} aria-hidden />{statusCell(view.label)}</span></Td>,
            <Td key="rank">{party.vRank || <span className="rd-weak">—</span>}</Td>,
            advisor && <Td key="advisor">{party.supportAdvisorName
              ? <AdminIdentityCell
                  identity={party.supportAdvisorIdentity}
                  sub={self ? sourceText(party.supportBindingSource) : undefined}
                  fallback={<><span className="c1sp-line1">{party.supportAdvisorName}</span>{self && sourceText(party.supportBindingSource) && <span className="c1sp-weak c1sp-line2">{sourceText(party.supportBindingSource)}</span>}</>}
                />
              : <span className="c1sp-weak">无</span>}</Td>,
          ])}</tr>;
        })}</tbody>
      </Table>
    </section>
  );
}

/** 「换成林佳 214 人 · 本来就是林佳 20 人 · 不换 3 人（已注销）」这一行，各状态的写法（05b、05c）。 */
export function advisorTotals(plan: SponsorAdvisorPlan): ReactNode {
  const gone = plan.skipped.deregistered ? ` · 不换 ${n(plan.skipped.deregistered)} 人（已注销）` : "";
  const target = plan.target;
  const nameNode = <AdminIdentityInline identity={target?.nameIdentity} fallback={target?.name ?? ""} />;
  if (plan.targetState !== "AVAILABLE") return `全部保留原专属客服 ${n(plan.keptAll)} 人${gone}`;
  if (plan.rebindTotal === 0) return <>不用换，保留现在的绑定：本来就是{nameNode} {n(plan.keptSameAdvisor)} 人{gone}</>;
  return <>换成{nameNode} {n(plan.rebindTotal)} 人 · 本来就是{nameNode} {n(plan.keptSameAdvisor)} 人{gone}</>;
}

/** 新邀请人没有可用客服时那一句（05c）。 */
function keepAllText(plan: SponsorAdvisorPlan, newSponsor: string): ReactNode {
  if (plan.targetState === "NONE" || !plan.target) return `${newSponsor}没有专属客服，本人和团队成员都保留原专属客服。`;
  const targetNode = <AdminIdentityInline identity={plan.target.nameIdentity} fallback={plan.target.name} />;
  return plan.target.unavailableReason === "QUALIFICATION_REVOKED"
    ? <>{targetNode}已没有专属客服资格，本人和团队成员都保留原专属客服。</>
    : <>{targetNode}的客服账号已停用，本人和团队成员都保留原专属客服。</>;
}

/** 专属客服怎么变（05b 4b）：目标客服一行、按原客服拆的小表、合计。 */
export function SponsorAdvisorSplit({ id, preview, title }: { id: string; preview: SponsorPreview; title?: ReactNode }) {
  const plan = preview.advisor!;
  const target = plan.target;
  const rebind = plan.targetState === "AVAILABLE" && (plan.rebindTotal ?? 0) > 0;
  useEvenGaps(id, [preview]);
  return (
    <section className="c1sp-block">
      {title !== undefined && <div className="c1sp-sub">{title}</div>}
      {plan.targetState !== "AVAILABLE" || !target ? <>
        <p className="c1sp-line">{keepAllText(plan, preview.newSponsor.nickname)}</p>
        <p className="c1sp-line">{advisorTotals(plan)}</p>
      </> : <>
        <p className="c1sp-target">{rebind ? "换成" : "目标客服"} <b><AdminIdentityInline identity={target.nameIdentity} fallback={target.name} /></b>
          {target.paused
            ? <StatusTag tone="neutral" icon={PauseCircle}>暂停接单</StatusTag>
            : <StatusTag tone="neutral" icon={CircleCheck}>接单中</StatusTag>}
          <span className="c1sp-weak">名下 {n(target.boundCount)} 人</span></p>
        {target.paused && <p className="c1sp-note">暂停接单只影响新分配，这次照样换。</p>}
        {rebind && plan.changes.length > 0 && <Table id={id} label="原来的专属客服" className="c1sp-table">
          <thead><tr>{gapped("th", [<Th key="from">原来的专属客服</Th>, <Th key="count" align="right">人数</Th>, <Th key="how">怎么分到的</Th>])}</tr></thead>
          <tbody>{plan.changes.map((change, index) => <tr key={change.fromAgentAdminId ?? `pool-${index}`}>{gapped("td", [
            <Td key="from">{change.fromAgentName ? <AdminIdentityCell identity={change.fromAgentIdentity} fallback={change.fromAgentName} /> : "待分配"}</Td>,
            <Td key="count" align="right" className="c1sp-count">{n(change.count)}</Td>,
            <Td key="how" className={target.nameIdentity || plan.changes.some((item) => item.fromAgentIdentity) ? "c1sp-weak c1sp-how" : "c1sp-weak"}>{change.fromAgentName === null ? `还没分配，批准后直接分给${adminIdentityFullText(target.nameIdentity, target.name)}`
              : Object.entries(change.bySource).filter(([, count]) => count).map(([source, count]) => `${sourceText(source)} ${n(count)}`).join(" · ")}</Td>,
          ])}</tr>)}</tbody>
        </Table>}
        <p className="c1sp-line">{advisorTotals(plan)}</p>
        {rebind && <p className="c1sp-note">审批期间，要换的成员原客服可能变化，批准时按最新的换。</p>}
      </>}
    </section>
  );
}

/**
 * 批准后会怎样（10 条常显）。没有原邀请人时不写降级那条；没有人换客服、或读者看不到客服信息时不写原客服那条（那句话就不成立）。
 */
export function SponsorConsequences({ preview, title, showAdvisor }: { preview: SponsorPreview; title: string; showAdvisor: boolean }) {
  const rebind = preview.advisor?.targetState === "AVAILABLE" && (preview.advisor.rebindTotal ?? 0) > 0;
  const lines = [
    // 名字在关键信息区已经写过；这里不重复长昵称，窄框（批准框 520）里也不折出孤字。
    "整条团队随这位用户转到新邀请人下面，团队里每个人的直接邀请人不变。",
    "已发的奖励、已准备结算的购买奖励、促销已定的受益人不变。",
    "改之前已付款的订单，团队平衡奖励仍按原关系记。",
    "改之前下单、改之后才付款的，团队平衡奖励按新关系记。",
    "之后的购买奖励、团队等级、月薪和邀请榜按新关系算。",
    "团队算力榜（含已结束还没结算的周期）和领导奖池，都按新关系算。",
    "还没结算的邀请奖励，按结算时的邀请人和现有条件发。",
    "「活动中心」邀请活动里已经达标的，不撤销。",
    ...(preview.oldSponsor ? [`${preview.oldSponsor.nickname}和他的上级可能因此降级。`] : []),
    ...(showAdvisor && rebind ? ["换了专属客服的用户，原客服之后看不到，历史业绩不变；旧会话由新客服和管这些用户的主管只读查看。"] : []),
  ];
  return (
    <section className="c1sp-block">
      <div className="c1sp-sub">{title}</div>
      <ul className="c1sp-list">{lines.map((line) => <li key={line}><KeepText text={line} /></li>)}</ul>
    </section>
  );
}

/** 影响人数下面的两句（05b）。审批详情给超管的版本把批准时会怎样核对写进来（06）。 */
export function SponsorCountNote({ preview, approval, brief }: { preview: SponsorPreview; approval?: boolean; brief?: boolean }) {
  const deleted = preview.advisor?.skipped.deleted ?? preview.deletedTraversed;
  return (
    <div className="c1sp-notes">
      <p><KeepText text={`本人 1 人，团队成员 ${n(preview.affected.descendants)} 人。${approval
        ? `批准时系统重新核对：新注册的成员一起改${preview.advisor ? "，要换的成员原客服变了按最新的换" : ""}；其他情况变了，系统自动驳回。`
        : "审批期间新注册的团队成员也会一起改。"}`} /></p>
      {!!deleted && !brief && <p><KeepText text={`另有 ${n(deleted)} 位已删除的团队成员，不计入、不改动。`} /></p>}
    </div>
  );
}

/** 关键信息区的几行：影响人数、（对象）、邀请人前后、专属客服前后（05b）。C1 第 2 步和 A2 批准框同一份（OP-69）；专属客服只在快照里有客服那一块时出现（B166）。 */
export function SponsorKeyRows({ preview, label = "影响人数（预览时）", before, object }: { preview: SponsorPreview; label?: string; before?: SponsorPreview; object?: ReactNode }) {
  const plan = preview.advisor;
  const fromEntries = plan ? [...new Map(plan.changes.map((change) => {
    const fallback = change.fromAgentName ?? "待分配";
    const key = change.fromAgentIdentity ? adminIdentityFullText(change.fromAgentIdentity, fallback) : fallback;
    return [key, { key, identity: change.fromAgentIdentity, fallback }] as const;
  })).values()] : [];
  const fromNode = fromEntries.length > 0
    ? fromEntries.map((entry, index) => (
        <Fragment key={entry.key}>
          {index > 0 && "、"}
          <AdminIdentityInline identity={entry.identity} fallback={entry.fallback} />
        </Fragment>
      ))
    : "—";
  const rebind = plan?.targetState === "AVAILABLE" && (plan.rebindTotal ?? 0) > 0 && plan.target;
  const lastRebind = before?.advisor?.rebindTotal;
  return <>
    <Fact k={label} lead unit={preview.affected.total === null ? undefined : <>人{before && <span className="c1sp-was">上次 {n(before.affected.total)} 人</span>}</>}>{n(preview.affected.total)}</Fact>
    {object !== undefined && <Fact k="对象">{object}</Fact>}
    <Fact k="邀请人"><Change from={preview.oldSponsor ? <Who party={preview.oldSponsor} /> : <span className="rd-weak">无</span>} to={<Who party={preview.newSponsor} />} /></Fact>
    {rebind && <Fact k="专属客服"><Change from={fromNode} to={<AdminIdentityInline identity={plan!.target!.nameIdentity} fallback={plan!.target!.name} />} /> 换 {n(plan!.rebindTotal)} 人{before && lastRebind !== undefined && ` · 上次 ${n(lastRebind)} 人`}</Fact>}
  </>;
}

/** 关键信息区：影响人数、邀请人前后、专属客服前后、能否撤销（05b）。 */
export function SponsorKeyFacts({ preview, label = "影响人数（预览时）", before, extra }: { preview: SponsorPreview; label?: string; before?: SponsorPreview; extra?: ReactNode }) {
  return <Facts><SponsorKeyRows preview={preview} label={label} before={before} />{extra}</Facts>;
}

/** 能否撤销那一行（决定 1-3：部分能撤销，值橙黄，不加红标签）。 */
export function SponsorUndoFact({ preview }: { preview: SponsorPreview }) {
  const rebind = preview.advisor?.targetState === "AVAILABLE" && (preview.advisor.rebindTotal ?? 0) > 0;
  const again = preview.oldSponsor === null ? "改后不能再清空邀请人" : "可以再改";
  return <Fact k="能否撤销" tone="warn">{`${again}；${rebind ? "已换的专属客服和等级" : "已变的等级"}不会自动恢复`}</Fact>;
}

/** 已批准的执行结果（06 ④）：实际人数、和提交时比、专属客服变更结果。 */
export function SponsorResultBlock({ preview, result }: { preview: SponsorPreview; result: SponsorResult }) {
  const plan = preview.advisor;
  const target = <AdminIdentityInline identity={plan?.target?.nameIdentity} fallback={plan?.target?.name ?? ""} />;
  const gone = result.actualSkipped?.deregistered ? ` · 不换 ${n(result.actualSkipped.deregistered)} 人（已注销）` : "";
  const advisorLine: ReactNode = !plan ? undefined
    : plan.targetState !== "AVAILABLE" || result.actualRebound === null || result.actualRebound === undefined
      ? `全部保留原专属客服 ${n(result.actualKeptAll)} 人${gone}`
      : <>换成{target} {n(result.actualRebound)} 人{result.actualFromPool ? `（其中 ${n(result.actualFromPool)} 人从待分配移出）` : ""} · 本来就是{target} {n(result.actualKeptSameAdvisor)} 人{gone}</>;
  return <>
    <Facts>
      <Fact k="影响人数（实际）" lead unit="人">{n(result.actualTotal)}</Fact>
      <Fact k="提交时预览">{`${n(preview.affected.total)} 人 · 审批期间新注册 ${n(result.newMembersSinceSnapshot)} 人`}</Fact>
    </Facts>
    {(advisorLine || result.actualDeletedTraversed > 0) && <section className="c1sp-block">
      {advisorLine && <><div className="c1sp-sub">专属客服变更结果</div><p className="c1sp-line">{advisorLine}</p></>}
      {!!result.actualDeletedTraversed && <p className="c1sp-note">{`另有 ${n(result.actualDeletedTraversed)} 位已删除的团队成员没有改。`}</p>}
    </section>}
  </>;
}

/** A2 审批单详情的「三方在提交时的情况」「专属客服怎么变」两个折叠的摘要（06 ①）。 */
export function partiesSummary(preview: SponsorPreview) {
  const odd = [preview.subject, preview.oldSponsor, preview.newSponsor].filter((party): party is SponsorParty => !!party && String(party.status).toUpperCase() !== "ACTIVE");
  return odd.length ? `${odd.length} 方不是正常状态` : "都正常";
}
export function advisorSummary(plan: SponsorAdvisorPlan) {
  if (plan.targetState !== "AVAILABLE" || !plan.target) return "全部保留原专属客服";
  return plan.rebindTotal ? `${n(plan.rebindTotal)} 人换成${adminIdentityFullText(plan.target.nameIdentity, plan.target.name)}` : "不用换，保留现在的绑定";
}

