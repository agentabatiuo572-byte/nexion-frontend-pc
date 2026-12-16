import { adminIdentityFromParts, type AdminIdentity } from "./admin-identity.ts";

/** 用户列表和用户资料里的专属客服（B158）。只有超级管理员和范围内的客服主管拿到这个字段；没有字段就整项不显示。 */
export const SUPPORT_ASSIGNMENT_SOURCES = ["MANUAL", "RANDOM", "INHERITED", "MIGRATED", "ADVISOR_CODE", "ROBOT_ADMIN"] as const;
export type SupportAssignmentSource = typeof SUPPORT_ASSIGNMENT_SOURCES[number];
export const ASSIGNMENT_SOURCE_LABELS: Record<SupportAssignmentSource, string> = { MANUAL: "主管指定", RANDOM: "自动分配", INHERITED: "邀请继承", MIGRATED: "历史迁移", ADVISOR_CODE: "客服邀请码", ROBOT_ADMIN: "机器人管理指定" };

/** source 为 null：后端给了认不出的来源，只显示客服，不写来源。 */
export type SupportAdvisor =
  | { state: "BOUND"; agentName: string; agentAccount?: string; agentIdentity?: AdminIdentity | null; source: SupportAssignmentSource | null }
  | { state: "UNBOUND" };

export function parseSupportAdvisor(row: Record<string, unknown>): SupportAdvisor {
  if (row.state === "UNBOUND") return { state: "UNBOUND" };
  if (row.state !== "BOUND" || typeof row.agentName !== "string" || !row.agentName.trim()) throw new Error("SUPPORT_ADVISOR_INVALID");
  const advisor: SupportAdvisor = { state: "BOUND", agentName: row.agentName, source: SUPPORT_ASSIGNMENT_SOURCES.find(value => value === row.source) ?? null };
  if (Object.hasOwn(row, "agentAccount")) {
    if (typeof row.agentAccount !== "string" || !row.agentAccount.trim()) throw new Error("SUPPORT_ADVISOR_INVALID");
    advisor.agentAccount = row.agentAccount.trim();
  }
  if (row.agentAlias !== undefined) {
    if (!advisor.agentAccount) throw new Error("SUPPORT_ADVISOR_INVALID");
    advisor.agentIdentity = adminIdentityFromParts(advisor.agentName, advisor.agentAccount, row.agentAlias);
  }
  return advisor;
}

export function advisorAccountShown(name: string | null | undefined, account: string | null | undefined): string | undefined {
  const normalizedAccount = account?.trim();
  return normalizedAccount && normalizedAccount !== name?.trim() ? normalizedAccount : undefined;
}
