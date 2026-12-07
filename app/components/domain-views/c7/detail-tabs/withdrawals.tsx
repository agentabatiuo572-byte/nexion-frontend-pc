"use client";

/**
 * 机器人详情 ·「提现」页签：画板 10 和 16（提现记录、预绑地址和银行卡）。
 * TODO(ui-c7pay)：只改这个文件和 withdrawals.css。数据和动作从 useC7Detail() 取（见 ../c7-detail-context.ts），
 * 写操作的确认框用 ../c7-confirm.tsx 的 C7Confirm。
 */
import { useC7Detail } from "../c7-detail-context";
import { C7TabPlaceholder } from "./placeholder";
import "./withdrawals.css";

export function C7WithdrawalsTab() {
  useC7Detail();
  return <C7TabPlaceholder title="提现" />;
}
