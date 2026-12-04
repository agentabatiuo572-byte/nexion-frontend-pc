/** Overlapping callers of one source await the same read, including its state update. */
export function joinRead<T>(inFlight: { current: Promise<T> | null }, read: () => Promise<T>): Promise<T> {
  if (inFlight.current) return inFlight.current;
  const request = Promise.resolve().then(read).finally(() => {
    if (inFlight.current === request) inFlight.current = null;
  });
  inFlight.current = request;
  return request;
}
