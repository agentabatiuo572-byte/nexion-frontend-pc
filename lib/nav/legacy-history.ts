export const TEAM_TRIP_STATE = "__nexionTeamTrip";

// Installed before the router starts writing entries. Older browsers only report
// a traversal after it has committed, so record each same-document position.
export const LEGACY_HISTORY_SCRIPT = `
(() => {
  const history = window.history;
  const indexKey = "__nexionHistoryIndex";
  const cursor = !window.navigation ? window.nexionHistoryCursor = { index: 0 } : undefined;
  const push = history.pushState.bind(history);
  const replace = history.replaceState.bind(history);
  const write = (original, state, unused, url) => {
    const before = location.href;
    original(state, unused, url);
    if (location.href !== before) queueMicrotask(() => window.dispatchEvent(new Event("nexion-address-changed")));
  };
  history.pushState = (state, unused, url) => {
    if (cursor) {
      const index = cursor.index + 1;
      write(push, { ...state, [indexKey]: index }, unused, url);
      cursor.index = index;
    } else write(push, state, unused, url);
  };
  history.replaceState = (state, unused, url) => {
    // 整页重载后遍历到未缓存的来源页，路由可能用同一网址重写 state，早于工作台挂载。
    // 只保留本条历史的往返编号，不传给新地址；主动解绑不传 url。
    const trip = history.state?.${TEAM_TRIP_STATE};
    if (trip && url && !state?.${TEAM_TRIP_STATE} && new URL(url, location.href).href === location.href) {
      state = { ...state, ${TEAM_TRIP_STATE}: trip };
    }
    write(replace, cursor ? { ...state, [indexKey]: cursor.index } : state, unused, url);
  };
  if (!cursor) return;
  history.replaceState(history.state, "");
  window.addEventListener("popstate", (event) => {
    const destination = event.state?.[indexKey];
    if (typeof destination !== "number") return;
    const origin = cursor.index;
    cursor.index = destination;
    cursor.onTraverse?.(event, origin, destination);
  }, true);
})();
`;

export type LegacyHistoryCursor = {
  index: number;
  onTraverse?: (event: PopStateEvent, origin: number, destination: number) => void;
};
