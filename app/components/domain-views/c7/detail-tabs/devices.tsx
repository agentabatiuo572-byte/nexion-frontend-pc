"use client";

/**
 * 机器人详情 ·「设备」页签：画板 07（发设备、改单台日收益、补历史收益）。
 * TODO(ui-c7team)：只改这个文件和 devices.css。数据和动作从 useC7Detail() 取（见 ../c7-detail-context.ts），
 * 写操作的确认框用 ../c7-confirm.tsx 的 C7Confirm。
 */
import { useC7Detail } from "../c7-detail-context";
import { C7TabPlaceholder } from "./placeholder";
import "./devices.css";

export function C7DevicesTab() {
  useC7Detail();
  return <C7TabPlaceholder title="设备" />;
}
