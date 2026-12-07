"use client";

/**
 * 机器人详情 ·「专属客服」页签：画板 11 ①～③（专属客服、会话）。
 * TODO(ui-c7apply)：只改这个文件和 support.css。数据和动作从 useC7Detail() 取（见 ../c7-detail-context.ts），
 * 写操作的确认框用 ../c7-confirm.tsx 的 C7Confirm。
 */
import { useC7Detail } from "../c7-detail-context";
import { C7TabPlaceholder } from "./placeholder";
import "./support.css";

export function C7SupportTab() {
  useC7Detail();
  return <C7TabPlaceholder title="专属客服" />;
}
