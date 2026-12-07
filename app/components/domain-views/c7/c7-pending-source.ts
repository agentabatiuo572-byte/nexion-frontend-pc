"use client";

/**
 * 待确认条的数据入口（三处插槽共用）。TODO(impl-c7cmd)：接共用命令引擎（pending-mutation-store）后，
 * 按 scope 返回这一页该显示的结果未知记录，并处理按钮动作（查询原操作、解除、重新确认、按原操作重试、去操作记录）。
 * 现在返回空数组，三处插槽都不显示。
 */
import type { C7PendingAction, C7PendingItem } from "./c7-pending-bar";

export type C7PendingScope = { page: "list" } | { page: "pending" } | { page: "detail"; userId: number };

const NONE: readonly C7PendingItem[] = [];

export function useC7PendingItems(scope: C7PendingScope): {
  items: readonly C7PendingItem[];
  onAction: (item: C7PendingItem, action: C7PendingAction) => void;
} {
  void scope;
  return { items: NONE, onAction: () => { /* TODO(impl-c7cmd) */ } };
}
