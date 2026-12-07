"use client";

/**
 * 机器人详情 ·「订单」页签：画板 09（订单、退款）。
 * TODO(ui-c7pay)：只改这个文件和 orders.css。数据和动作从 useC7Detail() 取（见 ../c7-detail-context.ts），
 * 写操作的确认框用 ../c7-confirm.tsx 的 C7Confirm。
 */
import { useC7Detail } from "../c7-detail-context";
import { C7TabPlaceholder } from "./placeholder";
import "./orders.css";

export function C7OrdersTab() {
  useC7Detail();
  return <C7TabPlaceholder title="订单" />;
}
