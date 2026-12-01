"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useReach } from "./use-reach";

export function useD1UserDetailHref(): (user: { userId: string | number; userNo?: string }) => string | undefined {
  const reach = useReach();
  const canRead = reach("/users/search", "user_c1hub_read");
  const pathname = usePathname();
  const search = useSearchParams()?.toString();
  const returnTo = search ? `${pathname}?${search}` : pathname;

  // 有用户编码就用编码打开（用户详情页的面包屑显示它）；旧后端没有编码时用系统编号。
  return (user) => canRead
    ? `/users/search/${encodeURIComponent(user.userNo ?? user.userId)}?returnTo=${encodeURIComponent(returnTo)}`
    : undefined;
}
