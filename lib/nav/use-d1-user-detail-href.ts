"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useReach } from "./use-reach";

export function useD1UserDetailHref(): (userId: string | number) => string | undefined {
  const reach = useReach();
  const canRead = reach("/users/search", "user_c1hub_read");
  const pathname = usePathname();
  const search = useSearchParams()?.toString();
  const returnTo = search ? `${pathname}?${search}` : pathname;

  return (userId) => canRead
    ? `/users/search/${encodeURIComponent(userId)}?returnTo=${encodeURIComponent(returnTo)}`
    : undefined;
}
