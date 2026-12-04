import { approvalPermissionText } from "@/lib/admin/f-approval-names";
import { operatorCopyText } from "@/lib/admin/operator-copy";
import { permName } from "@/lib/admin/rbac-labels";

/** A1、A6 审批要的权限，名字和「权限清单」一样从显示名表取；哪几项由 AuditReplayBusinessPermissionGuard 检查。 */
const A2_APPROVE = permName("platform_a2_operation_approve");
export const A_APPROVAL_PERMISSION_NAMES = {
  platform_a1_write: permName("platform_a1_write"),
  platform_a1_account_role_change: permName("platform_a1_account_role_change"),
  platform_a1_account_2fa_reset: permName("platform_a1_account_2fa_reset"),
  platform_a1_account_disable: permName("platform_a1_account_disable"),
  platform_a6_write: permName("platform_a6_write"),
  platform_a6_role_grants_update: permName("platform_a6_role_grants_update"),
} as const;

/** 「需有权限」一行：批准权限加业务权限，写法和「权限清单」一样（operatorCopyText）。 */
export const aApprovalPermissionText = (...names: string[]) => approvalPermissionText([A2_APPROVE, ...names].map(operatorCopyText));

/** A1、A6 审批单各自要的业务权限；批准人在「操作记录与审批」看到的和发起时一样。 */
const A_TICKET_PERMISSIONS: Readonly<Record<string, readonly (keyof typeof A_APPROVAL_PERMISSION_NAMES)[]>> = {
  a1_account_change_role: ["platform_a1_account_role_change"],
  a1_account_reset_2fa: ["platform_a1_account_2fa_reset"],
  a1_account_update_profile: ["platform_a1_write"],
  a1_account_status_update: ["platform_a1_account_disable"],
  a1_account_force_logout: [],
  a1_account_create: [],
  a6_role_status_update: ["platform_a6_write"],
  a6_role_disable: ["platform_a6_write"],
  a6_role_delete: ["platform_a6_write"],
  a6_role_grants_update: ["platform_a6_role_grants_update"],
};

/** 这张 A1、A6 单的「需有权限」；别的单返回 undefined。新建账号设了头像的多一项，单子里看不出有没有头像，写成条件。 */
export function aTicketPermissionText(op: string | undefined) {
  const codes = op === undefined ? undefined : A_TICKET_PERMISSIONS[op];
  if (!codes) return undefined;
  const text = aApprovalPermissionText(...codes.map(code => A_APPROVAL_PERMISSION_NAMES[code]));
  return op === "a1_account_create" ? `${text}；设了头像的还要${approvalPermissionText([operatorCopyText(A_APPROVAL_PERMISSION_NAMES.platform_a1_write)])}` : text;
}
