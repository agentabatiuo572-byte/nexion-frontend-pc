import { useEffect, useMemo, useRef } from "react";

/** One independent list/count/detail read. Write verification outlives the page. */
export function usePageRead() {
  const active = useRef<AbortController | null>(null);
  const read = useMemo(() => {
    const cancel = () => active.current?.abort();
    return {
      cancel,
      start(readback = false) {
        cancel();
        active.current = readback ? null : new AbortController();
        return active.current?.signal;
      },
    };
  }, []);
  useEffect(() => read.cancel, [read]);
  return read;
}
