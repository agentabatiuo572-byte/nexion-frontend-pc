"use client";

/**
 * 机器人详情 ·「操作记录」页签：画板 11 ⑧（机器人管理的操作记录）。
 * TODO(ui-c7apply)：只改这个文件和 logs.css。数据和动作从 useC7Detail() 取（见 ../c7-detail-context.ts），
 * 写操作的确认框用 ../c7-confirm.tsx 的 C7Confirm。
 */
import { useC7Detail } from "../c7-detail-context";
import { C7TabPlaceholder } from "./placeholder";
import "./logs.css";

export function C7LogsTab() {
  useC7Detail();
  return <C7TabPlaceholder title="操作记录" />;
}
