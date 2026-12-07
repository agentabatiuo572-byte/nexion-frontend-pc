"use client";

/**
 * 机器人详情 ·「申请」页签：画板 11 ④～⑦（区域大使申请）。
 * TODO(ui-c7apply)：只改这个文件和 applications.css。数据和动作从 useC7Detail() 取（见 ../c7-detail-context.ts），
 * 写操作的确认框用 ../c7-confirm.tsx 的 C7Confirm。
 */
import { useC7Detail } from "../c7-detail-context";
import { C7TabPlaceholder } from "./placeholder";
import "./applications.css";

export function C7ApplicationsTab() {
  useC7Detail();
  return <C7TabPlaceholder title="申请" />;
}
