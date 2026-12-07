"use client";

/**
 * 机器人详情 ·「概览」页签：画板 04（资料、账户操作，换号、改资料、重置密码、踢下线）。
 * TODO(ui-c7detail)：只改这个文件和 overview.css。数据和动作从 useC7Detail() 取（见 ../c7-detail-context.ts），
 * 写操作的确认框用 ../c7-confirm.tsx 的 C7Confirm。
 */
import { useC7Detail } from "../c7-detail-context";
import { C7TabPlaceholder } from "./placeholder";
import "./overview.css";

export function C7OverviewTab() {
  useC7Detail();
  return <C7TabPlaceholder title="概览" />;
}
