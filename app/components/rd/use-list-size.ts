"use client";

import { useState } from "react";

export function useListSize(initial: number, reset?: (size: number) => void, sizes: readonly number[] = initial < 20 ? [initial, 20, 50, 100] : [20, 50, 100]) {
  const [pageSize, setPageSize] = useState(initial);
  function onPageSize(size: number) {
    if (size === pageSize || !sizes.includes(size)) return;
    setPageSize(size);
    reset?.(size);
  }
  return { pageSize, sizes, onPageSize };
}
