"use client";

import { useRouter } from "next/navigation";
import { findByPath } from "@/lib/nav/console-nav";
import { useReach } from "@/lib/nav/use-reach";
import { home, preloadPage } from "../domain-views/page-modules";
import { useCanSeeHome } from "./console-menu";

export function usePagePrefetch() {
  const router = useRouter();
  const reach = useReach();
  const canSeeHome = useCanSeeHome();
  return (href: string) => {
    const path = href.split(/[?#]/, 1)[0];
    if (path === location.pathname || !(path === "/" ? canSeeHome : reach(path))) return;
    if (path === "/") void home.preload().catch(() => {});
    const entry = findByPath(path);
    if (entry) preloadPage(entry.l2.id);
    router.prefetch(href);
  };
}
