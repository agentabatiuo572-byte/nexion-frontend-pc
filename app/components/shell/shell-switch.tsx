"use client";

import { useEffect, type ReactNode } from "react";
import { findByPath } from "@/lib/nav/console-nav";
import { detailTabType } from "@/lib/nav/page-tab-record";
import { home, preloadPage, userDetail } from "../domain-views/page-modules";
import { usePathname } from "next/navigation";
import { ConsoleShell } from "./console-shell";

/** 开发预览（/dev-preview/…）自带样本和外壳，不走登录；只在 next dev 下放行，生产照常挂外壳。 */
export const DEV_PREVIEW_PREFIX = "/dev-preview/";

export function ShellSwitch({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  // Direct navigation: start both chunks while the shell verifies the session.
  useEffect(() => {
    if (pathname === "/") return void home.preload().catch(() => {});
    if (detailTabType(pathname) === "user") return void userDetail.preload().catch(() => {});
    const entry = findByPath(pathname);
    if (entry) preloadPage(entry.l2.id);
  }, [pathname]);
  if (process.env.NODE_ENV === "development" && pathname.startsWith(DEV_PREVIEW_PREFIX)) return <>{children}</>;
  return <ConsoleShell>{children}</ConsoleShell>;
}
