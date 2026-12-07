"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ConsoleShell } from "./console-shell";

/** 开发预览（/dev-preview/…）自带样本和外壳，不走登录；只在 next dev 下放行，生产照常挂外壳。 */
export const DEV_PREVIEW_PREFIX = "/dev-preview/";

export function ShellSwitch({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  if (process.env.NODE_ENV === "development" && pathname.startsWith(DEV_PREVIEW_PREFIX)) return <>{children}</>;
  return <ConsoleShell>{children}</ConsoleShell>;
}
