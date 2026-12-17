// Only pace the independent blocks launched by the same overview render.
// A slow or failed read must never block the next one or a manual retry.
const BATCH_SIZE = 2;
const BATCH_INTERVAL_MS = 80;
// The tab switch can spend a network round trip resolving the C1 route.
// Defer each outstanding batch only once, so a failed switch cannot strand it.
const C1_DEPARTURE_GRACE_MS = 500;
let leavingForC1: (() => boolean) | undefined;
let issued = 0;
const blocks = new WeakSet<() => Promise<unknown>>();

export function registerOverviewBlocks(loaders: Array<() => Promise<unknown>>) {
  for (const load of loaders) blocks.add(load);
}

export function limitOverviewReads(isLeaving: () => boolean) {
  leavingForC1 = isLeaving;
  return () => { leavingForC1 = undefined; };
}

export function runOverviewRead(load: () => Promise<unknown>, read: () => void) {
  if (!leavingForC1 || !blocks.has(load)) return read();
  if (issued === 0) queueMicrotask(() => { issued = 0; });
  const batch = Math.floor(issued++ / BATCH_SIZE);
  if (batch === 0) return read();
  // Only yield if the departure began after this batch was scheduled.
  const alreadyLeaving = leavingForC1();
  window.setTimeout(() => {
    if (!alreadyLeaving && leavingForC1?.()) window.setTimeout(read, C1_DEPARTURE_GRACE_MS);
    else read();
  }, batch * BATCH_INTERVAL_MS);
}
