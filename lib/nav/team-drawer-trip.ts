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

// 只存这次往返的条件和历史条目，不存「正在返回」：刷新来源页本身不能打开抽屉。
const STORAGE_KEY = "nexion-team-drawer-trips";
type Trip = { key: string; adminId: number; returnTo: string; raw: string; entries: ReturnType<typeof entryKey>[] };
let owner: string | undefined;
let trips: Trip[] = [];
let active: Trip | undefined;
let returning: Trip | undefined;

// 文档刷新后登录计数会重置。外壳确认账号及权限后才读同一标签的记录，退出或换人就清掉。
export function selectDrawerTripSession(sessionKey?: string) {
  owner = sessionKey;
  active = returning = undefined;
  trips = [];
  try {
    const saved = sessionKey && JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");
    if (sessionKey && saved?.owner === sessionKey && Array.isArray(saved.trips)) {
      trips = saved.trips.filter((trip: Trip) => typeof trip?.key === "string" && typeof trip.raw === "string"
        && typeof trip.returnTo === "string" && Array.isArray(trip.entries));
    } else sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* 存储不可用时仍支持当前文档内的往返。 */ }
}

function currentTrip() {
  const entry = entryKey();
  return trips.find(trip => trip.entries.includes(entry));
}

function bindEntry(trip: Trip) {
  const entry = entryKey();
  if (trip.entries.includes(entry)) return;
  trip.entries.push(entry);
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ owner, trips })); }
  catch { /* 存储不可用时仍支持当前文档内的往返。 */ }
}

export function startDrawerTrip(key: string, adminId: number, returnTo: string, raw: string) {
  active = { key, adminId, returnTo, raw, entries: [] };
  trips.unshift(active);
  bindEntry(active);
}

// 分析页换人时沿用最初来源；历史前进、后退则按当时那次进入恢复，不能只看网址。
export function enterDrawerAnalysis(adminId: number, returnTo: string) {
  const trip = currentTrip() ?? active;
  if (trip?.adminId !== adminId || trip.returnTo !== returnTo) return;
  active = trip;
  bindEntry(trip);
  // 路由可能在 popstate 前已卸载分析页，优先在浏览器切换历史条目时交接。
  const { navigation } = window as HistoryWindow;
  const target = navigation ?? window;
  const event = navigation ? "currententrychange" : "popstate";
  const traverse = (e: Event) => {
    if ("navigationType" in e && e.navigationType !== "traverse") return;
    if (location.pathname + location.search === returnTo && currentTrip() === trip) returning = trip;
  };
  target.addEventListener(event, traverse, true);
  return () => target.removeEventListener(event, traverse, true);
}

export function returnToDrawer(adminId: number, returnTo: string) {
  const trip = currentTrip();
  if (trip?.adminId === adminId && trip.returnTo === returnTo) returning = trip;
}

export function drawerReturn(key: string) {
  return returning?.key === key ? returning.raw : undefined;
}

// 页头返回新建了一条来源历史。初始化可重复读，挂载后才结束本次交接。
export function finishDrawerReturn(key: string) {
  if (returning?.key !== key) return;
  bindEntry(returning);
  returning = undefined;
}
