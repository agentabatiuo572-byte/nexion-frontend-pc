"use client";

/**
 * 机器人待处理 ·「提现」页签：画板 12 ①～⑤（审核中的提现、处理抽屉、标已到账和退回）。
 * TODO(ui-c7pend)：只改这个文件和 withdrawals.css。外框传 reloadKey（页头「刷新」后加 1，页签按它重读）、
 * canWrite（没有修改权限时处理按钮整个不显示）和 onDecided（处理完后外框重读两个页签的数量）。
 */
import { C7TabPlaceholder } from "../detail-tabs/placeholder";
import "./withdrawals.css";

export interface C7PendingTabProps {
  reloadKey: number;
  canWrite: boolean;
  onDecided: () => void;
}

export function C7PendingWithdrawalsTab(props: C7PendingTabProps) {
  void props;
  return <C7TabPlaceholder title="提现" />;
}
