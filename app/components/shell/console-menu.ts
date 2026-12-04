"use client";

import { createContext, useContext } from "react";
import type { NavL2 } from "@/lib/nav/console-nav";

export const ConsoleMenuContext = createContext<{
  current?: NavL2;
  rememberedHrefs?: ReadonlyMap<string, string>;
}>({});

export function useConsoleMenuTitle(pageId: string | undefined) {
  const { current } = useContext(ConsoleMenuContext);
  return current?.id === pageId ? current?.name : undefined;
}

export function useRememberedMenuHref() {
  const { rememberedHrefs } = useContext(ConsoleMenuContext);
  return (path: string) => rememberedHrefs?.get(path) ?? path;
}
