import { TEAM_TRIP_STATE as STATE_KEY } from "./legacy-history";

// 分析页随网址转交往返编号。来源页只在自己的历史条目里记编号，
// 关闭名单、改查或刷新来源不能抹掉分析页的最初来源。
const STORAGE_KEY = "nexion-team-drawer-trips";
const LIMIT = 20;
type Trip = { id: string; key: string; raw: string };
let owner: string | undefined;
let trips: Trip[] = [];

// 只规范化比较用的副本，不改地址栏或分析页的 returnTo。翻页由操作入口解绑，
// 系统校正的页码和客户统计续页版本不决定是否仍是这次往返的来源。
export function drawerSourceUrl(href: string, source?: "c1" | "personal" | "analytics") {
  const split = href.indexOf("?");
  if (split < 0) return href;
  const params = new URLSearchParams(href.slice(split + 1));
  if (source) params.delete("page");
  if (source === "analytics") params.delete("expectedVersion");
  params.sort();
  return href.slice(0, split) + (params.size ? `?${params}` : "");
}

// M1 写回查询时原本会覆盖整个自定义 state。只传本页用的编号，路由状态由外壳照常合入。
export function drawerSourceState() {
  const id = history.state?.[STATE_KEY];
  return id ? { [STATE_KEY]: id } : null;
}

export function forgetDrawerSource() {
  if (!history.state?.[STATE_KEY]) return;
  const state = { ...history.state };
  delete state[STATE_KEY];
  history.replaceState(state, "");
}

// 新文档首次确认会话时区分整页刷新和浏览器历史遍历；之后的站内跳转不看文档加载类型。
export function selectDrawerTripSession(sessionKey?: string) {
  if (!owner && sessionKey && (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming)?.type === "reload") {
    forgetDrawerSource();
  }
  owner = sessionKey;
  trips = [];
  try {
    const saved = sessionKey && JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");
    if (sessionKey && saved?.owner === sessionKey && Array.isArray(saved.trips)) {
      trips = saved.trips.filter((trip: Trip) => typeof trip?.id === "string" && /^\d+(-\d+){3}$/.test(trip.id) && typeof trip.key === "string"
        && typeof trip.raw === "string").slice(0, LIMIT);
    } else sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* 存储不可用时仍支持当前文档内的往返。 */ }
}

export function startDrawerTrip(id: string, key: string, raw: string) {
  trips = [{ id, key, raw }, ...trips].slice(0, LIMIT);
  history.replaceState({ ...history.state, [STATE_KEY]: id }, "");
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ owner, trips })); }
  catch { /* 存储不可用时仍支持当前文档内的往返。 */ }
}

export function drawerTripId(id: string | null) {
  return trips.find(trip => trip.id === id)?.id;
}

// 页头返回新建来源历史。消费参数后，侧栏、命令面板和页面标签只会记住原列表网址。
export function claimDrawerSource() {
  const url = new URL(location.href);
  if (!url.searchParams.has("teamTrip")) return;
  const id = drawerTripId(url.searchParams.get("teamTrip"));
  url.searchParams.delete("teamTrip");
  history.replaceState({ ...history.state, [STATE_KEY]: id }, "", url);
}

export function drawerReturn(key: string, incoming?: string | null) {
  // C1 初始化时 location 可能仍是离开的分析页，页头交接只读目标路由参数。
  const id = incoming ?? history.state?.[STATE_KEY];
  return trips.find(trip => trip.id === id && trip.key === key)?.raw;
}
