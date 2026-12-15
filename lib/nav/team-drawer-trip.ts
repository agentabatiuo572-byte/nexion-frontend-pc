import { adminAuthLifecycleEpoch } from "@/lib/admin/auth-lifecycle";
import type { LegacyHistoryCursor } from "./legacy-history";

// 同一个网址也能从侧栏、标签打开。用历史条目区分这些访问和真正的名单往返，
// replaceState 改查询时条目不变。旧浏览器沿用外壳的历史游标。
type HistoryWindow = Window & {
  navigation?: EventTarget & { currentEntry: { key: string } | null };
  nexionHistoryCursor?: LegacyHistoryCursor;
};

function entryKey() {
  const { navigation, nexionHistoryCursor } = window as HistoryWindow;
  return navigation?.currentEntry?.key ?? nexionHistoryCursor?.index;
}

// 名单条件（含允许恢复的昵称）只属于当前文档、当前登录周期，不写进网址或历史状态。
type Trip = { key: string; adminId: number; epoch: number; returnTo: string; raw: string };
const entries = new Map<ReturnType<typeof entryKey>, Trip>();
let active: Trip | undefined;
let returning: Trip | undefined;

export function startDrawerTrip(key: string, adminId: number, returnTo: string, raw: string) {
  active = { key, adminId, epoch: adminAuthLifecycleEpoch(), returnTo, raw };
  entries.set(entryKey(), active);
}

// 分析页换人时沿用最初来源；历史前进、后退则按当时那次进入恢复，不能只看网址。
export function enterDrawerAnalysis(adminId: number, returnTo: string) {
  const entry = entryKey();
  const trip = entries.get(entry) ?? active;
  if (trip?.adminId !== adminId || trip.epoch !== adminAuthLifecycleEpoch() || trip.returnTo !== returnTo) return;
  active = trip;
  entries.set(entry, trip);
  // 路由可能在 popstate 前已卸载分析页，优先在浏览器切换历史条目时交接。
  const { navigation } = window as HistoryWindow;
  const target = navigation ?? window;
  const event = navigation ? "currententrychange" : "popstate";
  const traverse = (e: Event) => {
    if ("navigationType" in e && e.navigationType !== "traverse") return;
    if (location.pathname + location.search === returnTo && entries.get(entryKey()) === trip) returning = trip;
  };
  target.addEventListener(event, traverse, true);
  return () => target.removeEventListener(event, traverse, true);
}

export function returnToDrawer(adminId: number, returnTo: string) {
  const trip = entries.get(entryKey());
  if (trip?.adminId === adminId && trip.returnTo === returnTo) returning = trip;
}

export function drawerReturn(key: string) {
  return returning?.key === key && returning.epoch === adminAuthLifecycleEpoch() ? returning.raw : undefined;
}

// 页头返回新建了一条来源历史。初始化可重复读，挂载后才结束本次交接。
export function finishDrawerReturn(key: string) {
  if (returning?.key !== key) return;
  entries.set(entryKey(), returning);
  returning = undefined;
}
