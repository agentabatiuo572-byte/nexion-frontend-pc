"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { CUSTOMER_FILTER_URL_MARKER, customerFilterLostFromUrl, customerFilterUrlValue } from "@/lib/admin/customer-phone";
import { useReach } from "./use-reach";

export function useD1UserDetailHref(): (user: { userId: string | number; userNo?: string }) => string | undefined {
  const reach = useReach();
  const canRead = reach("/users/search", "user_c1hub_read");
  const pathname = usePathname();
  const params = new URLSearchParams(useSearchParams()?.toString());
  for (const key of ["paymentCustomer", "bankCustomer", "usdtCustomer", "flowUser"]) {
    const value = params.get(key);
    if (value === null) continue;
    const safe = customerFilterUrlValue(value);
    if (safe) params.set(key, safe);
    else if (customerFilterLostFromUrl(value)) params.set(key, CUSTOMER_FILTER_URL_MARKER);
    else params.delete(key);
  }
  const search = params.toString();
  const returnTo = search ? `${pathname}?${search}` : pathname;

  // 有用户编码就用编码打开（用户详情页的面包屑显示它）；旧后端没有编码时用系统编号。
  return (user) => canRead
    ? `/users/search/${encodeURIComponent(user.userNo ?? user.userId)}?returnTo=${encodeURIComponent(returnTo)}`
    : undefined;
}
