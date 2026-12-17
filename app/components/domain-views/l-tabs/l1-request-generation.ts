export type L1ReadController = {
  run<T>(
    read: (signal: AbortSignal) => Promise<T>,
    commit: (value: T) => void,
    reject?: (error: unknown) => void,
    finish?: () => void,
  ): number;
  invalidate(): void;
};

export function createL1ReadController(): L1ReadController {
  let current = 0;
  let active: AbortController | undefined;
  return {
    run: (read, commit, reject, finish) => {
      const generation = ++current;
      active?.abort();
      active = new AbortController();
      const { signal } = active;
      void Promise.resolve()
        .then(() => { signal.throwIfAborted(); return read(signal); })
        .then((value) => {
          if (generation === current) commit(value);
        })
        .catch((error) => {
          if (generation === current) reject?.(error);
        })
        .finally(() => {
          if (generation === current) finish?.();
        });
      return generation;
    },
    invalidate: () => { ++current; active?.abort(); },
  };
}
