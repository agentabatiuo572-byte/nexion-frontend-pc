"use client";

/**
 * 机器人在别的页面上的样子（画板 15a–15d，PRD §6.5）：名字旁的「机器人」标签、写入口不可用的原因、去机器人管理的入口。
 * C1、用户详情、M3、F5 先用，E4、E5、M1 跟着用。只用 rd 组件和 --rd-* 令牌，不另加样式文件。
 */
import Link from "next/link";
import type { ReactNode } from "react";

export const ROBOT_LABEL = "机器人";
/** 写入口对机器人不可用时的原因，按钮的禁用原因和提示条标题都用这一句（OP-126、OP-127）。 */
export const ROBOT_WRITE_BLOCKED = "机器人请在机器人管理中操作";
export const ROBOT_ADMIN_LINK = "去机器人管理 →";
/** 列表的导出只给真实用户（PRD §6.5）。 */
export const ROBOT_EXPORT_NOTE = "导出不含机器人";
/** 奖励补发不发给机器人（PRD §10、OP-100）。 */
export const ROBOT_REISSUE_BLOCKED = "机器人不能补发";

/** 「机器人」标签：账户类别，不是状态（VS-84 文字放带底标签），所以用 rd 标签的中性灰底、不带状态图标和状态色，字重和正文一样（画板 15a–15d）。 */
export function RobotBadge() {
  return <span className="rd-tag" data-tone="neutral" data-filled="" style={{ fontWeight: 400, paddingInline: "var(--rd-space-1)" }}>{ROBOT_LABEL}</span>;
}

/** 名字和「机器人」标签排一行：标签对齐名字那一行，名字下面的第二行不动。 */
export function RobotNamed({ robot, children }: { robot: boolean; children: ReactNode }) {
  if (!robot) return <>{children}</>;
  return (
    <span style={{ display: "inline-flex", alignItems: "flex-start", gap: "var(--rd-space-1)", maxWidth: "100%" }}>
      {children}
      <RobotBadge />
    </span>
  );
}

/** 去机器人管理：按次按钮的样子跳页（TX-07「去{页面名} →」）。没有入口权限时调用方不传 href，这里什么都不画（OP-133）。 */
export function RobotAdminLink({ href, variant = "secondary" }: { href: string | null | undefined; variant?: "secondary" | "ghost" }) {
  if (!href) return null;
  return <Link className="rd-btn" data-variant={variant} data-size="sm" href={href} prefetch={false}><span className="rd-btn-face">{ROBOT_ADMIN_LINK}</span></Link>;
}
