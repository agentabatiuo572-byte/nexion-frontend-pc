"use client";

/**
 * 机器人待处理 ·「区域大使申请」页签：画板 12 ⑥～⑧（区域大使申请、处理抽屉、通过和拒绝）。
 * TODO(ui-c7pend)：只改这个文件和 ambassadors.css。外框传 reloadKey（页头「刷新」后加 1，页签按它重读）、
 * canWrite（没有修改权限时处理按钮整个不显示）和 onDecided（处理完后外框重读两个页签的数量）。
 */
import { C7TabPlaceholder } from "../detail-tabs/placeholder";
import "./ambassadors.css";

export interface C7PendingTabProps {
  reloadKey: number;
  canWrite: boolean;
  onDecided: () => void;
}

export function C7PendingAmbassadorsTab(props: C7PendingTabProps) {
  void props;
  return <C7TabPlaceholder title="区域大使申请" />;
}
