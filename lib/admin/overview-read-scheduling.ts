// Only pace the independent blocks launched by the same overview render.
// A slow or failed read must never block the next one or a manual retry.
const BATCH_SIZE = 2;
const BATCH_INTERVAL_MS = 80;
let pacing = false;
let issued = 0;
const blocks = new WeakSet<() => Promise<unknown>>();

export function registerOverviewBlocks(loaders: Array<() => Promise<unknown>>) {
  for (const load of loaders) blocks.add(load);
}

export function limitOverviewReads() {
  pacing = true;
  return () => { pacing = false; };
}

export function runOverviewRead(load: () => Promise<unknown>, read: () => void) {
  if (!pacing || !blocks.has(load)) return read();
  if (issued === 0) queueMicrotask(() => { issued = 0; });
  const batch = Math.floor(issued++ / BATCH_SIZE);
  if (batch === 0) return read();
  window.setTimeout(read, batch * BATCH_INTERVAL_MS);
}
