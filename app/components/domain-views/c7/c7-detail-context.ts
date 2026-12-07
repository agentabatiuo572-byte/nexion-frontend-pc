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
import type { Device, RobotBackfillResult, RobotDetail, RobotOrder, Withdrawal } from "@/lib/admin/robots-api";
import type { C7Reopen } from "./c7-command";
import type { C7OpenCreate } from "./c7-create-entry";

export type C7DetailTab = "overview" | "funds" | "rank" | "devices" | "team" | "orders" | "withdrawals" | "support" | "applications" | "logs";

export interface C7DetailReloadOptions {
  /** 写操作成功或被拒后重读失败时，写操作附带的说明；普通刷新失败不传。 */
  staleLine?: string;
}

export interface C7RecoveryTarget<Row> {
  row: Row;
  pageNum: number;
}

export interface C7DetailContextValue {
  detail: RobotDetail;
  /** 最近一次成功读到详情的时间戳（ms）。 */
  loadedAt: number;
  /** 点刷新或写成功后重读失败：保留上次读到的 detail，标为旧数据（ST-36、OP-128）。 */
  stale: boolean;
  /** 重读失败的附加说明（普通刷新失败为 undefined；写操作后重读失败可传入）。 */
  staleLine?: string;
  canWrite: boolean;
  writeBlocked?: string;
  reload: (options?: C7DetailReloadOptions) => Promise<boolean>;
  reloading: boolean;
  /** Independent read guard for retrying an original that owns the result-unknown lock. */
  readBlocked?: string;
  recovery?: C7Reopen;
  recoveryDevice?: Device;
  recoveryOrder?: C7RecoveryTarget<RobotOrder>;
  recoveryWithdrawal?: C7RecoveryTarget<Withdrawal>;
  clearRecovery: () => void;
  backfillReplay?: RobotBackfillResult;
  clearBackfillReplay: () => void;
  deviceRefreshKey: number;
  openTab: (tab: C7DetailTab) => void;
  openCreate: C7OpenCreate;
}

export const C7DetailContext = createContext<C7DetailContextValue | null>(null);

export function useC7Detail(): C7DetailContextValue {
  const value = useContext(C7DetailContext);
  if (!value) throw new Error("useC7Detail must be used inside the C7 detail shell");
  return value;
}
