/**
 * 用户列表和用户详情里的专属客服（B158）：谁在负责、怎么分到的。
 * 只有超级管理员和范围内的客服主管拿到这个字段；回包没有这个字段时调用方整项不显示，和「暂无专属客服」分开。
 */
import { Cell } from "@/app/components/rd";
import "./support-advisor-view.css";
import { ASSIGNMENT_SOURCE_LABELS, type SupportAdvisor } from "@/lib/admin/support-advisor-contract";

/** 表格一格两行：客服在上，绑定来源在下。 */
export function SupportAdvisorCell({ advisor }: { advisor: SupportAdvisor }) {
  if (advisor.state === "UNBOUND") return <Cell main={<span className="rd-weak">暂无专属客服</span>} />;
  return <Cell title={advisor.agentName} main={advisor.agentName} sub={advisor.source ? ASSIGNMENT_SOURCE_LABELS[advisor.source] : undefined} />;
}

/** 页头事实一行：「客服 · 绑定来源」。 */
export function SupportAdvisorValue({ advisor }: { advisor: SupportAdvisor }) {
  if (advisor.state === "UNBOUND") return <span className="rd-weak">暂无专属客服</span>;
  return <>{advisor.agentName}{advisor.source && <span className="rd-weak"> · {ASSIGNMENT_SOURCE_LABELS[advisor.source]}</span>}</>;
}
