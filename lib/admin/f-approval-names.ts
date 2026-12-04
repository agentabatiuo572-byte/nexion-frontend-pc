import { permName, type PermCode } from "@/lib/admin/rbac-labels";

export const A2_APPROVE_PERMISSION = permName("platform_a2_operation_approve");
export const H8_SETTLEMENT_APPROVAL_PERMISSION = permName("growth_h8_settle");

export const F_APPROVAL_PERMISSION_NAMES: Readonly<Record<string, string>> = Object.fromEntries(([
  "network_f2_royalty_rate", "network_f2_policy_amplify", "network_f2_write",
  "network_f3_match_rate", "network_f3_engine_pause", "network_f3_write",
  "network_f4_pool_fund", "network_f4_write", "network_f4_leaderboard_control", "network_f4_ambassador_approve",
] satisfies PermCode[]).map(code => [code, permName(code)]));

/** 「「名字」权限和「名字」权限」；末尾几个字用不可见的连接符粘住，折行时最后一行不会只剩「权限」两个字（TL-01）。 */
export function approvalPermissionText(names: string[]) {
  const text = names.map(name => `「${name}」权限`).join("和");
  return text.slice(0, -6) + text.slice(-6).split("").join("\u2060");
}

export function fApprovalPermissionText(...names: string[]) {
  return approvalPermissionText([A2_APPROVE_PERMISSION, ...names]);
}
