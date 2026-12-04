/** Normal refreshes can share a read. Readback after a business result must start a new one. */
export function joinRead<T>(inFlight: { current: Promise<T> | null }, read: (isCurrent: () => boolean) => Promise<T>, fresh = false): Promise<T> {
  if (!fresh && inFlight.current) return inFlight.current;
  const isCurrent = () => inFlight.current === request;
  const request = Promise.resolve().then(() => read(isCurrent)).finally(() => {
    if (inFlight.current === request) inFlight.current = null;
  });
  inFlight.current = request;
  return request;
}
