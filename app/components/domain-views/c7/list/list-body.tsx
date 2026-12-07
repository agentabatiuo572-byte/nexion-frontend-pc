"use client";

/**
 * 机器人管理列表的主体（画板 01、02a、02b，13 的勾选和停用恢复挂在这里）。TODO(ui-c7list)：只改这个文件和 list-body.css。
 * 外框给的东西：
 * - reloadKey：页头「刷新」后加 1，按它重读列表和待处理数量。
 * - onLoaded(at, loading)：读取开始和读到时告诉外框，页头的「10:30 加载（北京时间）」跟着变。
 * - pendingSlot：结果未知待确认条，放在结论下面、列表面板上面（画板 13 ①）。
 * - canWrite、openCreate：没有修改权限时勾选框、新建和停用入口都不显示（画板 02b）。
 */
import type { ReactNode } from "react";
import type { C7OpenCreate } from "../c7-create-entry";
import { C7TabPlaceholder } from "../detail-tabs/placeholder";
import "./list-body.css";

export interface C7ListBodyProps {
  reloadKey: number;
  onLoaded: (at: number | null, loading: boolean) => void;
  pendingSlot: ReactNode;
  canWrite: boolean;
  openCreate: C7OpenCreate;
}

export function C7ListBody({ pendingSlot }: C7ListBodyProps) {
  return <>{pendingSlot}<C7TabPlaceholder title="机器人" /></>;
}
