"use client";

/**
 * 详情页签拿到的东西（页签 worker 只读它，不自己读详情）：
 *
 * const { detail, canWrite, writeBlocked, reload, openTab, openCreate } = useC7Detail();
 * - detail：GET /robots/{userKey} 的读回（robots-api RobotDetail），页头、汇总带和页签共用这一份。
 * - canWrite：有没有「机器人管理 · 操作」。没有时写按钮整个不显示（OP-124），不是灰掉。
 * - writeBlocked：有值时这个机器人的修改按钮都停用，按钮旁写这句（OP-93 第 2 条）；undefined 时照常。
 * - reload()：写成功后重读详情（OP-86），页头、汇总带一起更新。
 * - openTab(id)：切到别的页签（比如待确认条「去操作记录 →」、概览里的跳转）。
 * - openCreate({ sponsor })：打开新建抽屉，团队页签「给它建下级」传当前机器人。
 */
import { createContext, useContext } from "react";
import type { RobotDetail } from "@/lib/admin/robots-api";
import type { C7OpenCreate } from "./c7-create-entry";

export type C7DetailTab = "overview" | "funds" | "rank" | "devices" | "team" | "orders" | "withdrawals" | "support" | "applications" | "logs";

export interface C7DetailContextValue {
  detail: RobotDetail;
  canWrite: boolean;
  writeBlocked?: string;
  reload: () => void;
  reloading: boolean;
  openTab: (tab: C7DetailTab) => void;
  openCreate: C7OpenCreate;
}

export const C7DetailContext = createContext<C7DetailContextValue | null>(null);

export function useC7Detail(): C7DetailContextValue {
  const value = useContext(C7DetailContext);
  if (!value) throw new Error("useC7Detail must be used inside the C7 detail shell");
  return value;
}
