"use client";

import { useEffect, useRef, useState } from "react";

export function useListSize(initial: number, reset?: (size: number) => void, sizes: readonly number[] = initial < 20 ? [initial, 20, 50, 100] : [20, 50, 100]) {
  const [pageSize, setPageSize] = useState(initial);
  function onPageSize(size: number) {
    if (size === pageSize || !sizes.includes(size)) return;
    setPageSize(size);
    reset?.(size);
  }
  return { pageSize, sizes, onPageSize };
}

// 表体换成加载占位时只沿用上次成功的分页信息。失败、空结果和切换用户都不沿用。
export function usePagerSnapshot<T>(info: T | null, loading: boolean, scope?: string | number) {
  const last = useRef<{ scope?: string | number; info: T | null } | null>(null);
  useEffect(() => {
    if (!loading || last.current?.scope !== scope) last.current = { scope, info: loading ? null : info };
  }, [info, loading, scope]);
  return loading ? (last.current?.scope === scope ? last.current?.info ?? null : null) : info;
}
