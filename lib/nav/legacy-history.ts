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
  history.replaceState = (state, unused, url) =>
    write(replace, cursor ? { ...state, [indexKey]: cursor.index } : state, unused, url);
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
