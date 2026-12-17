"use client";

import { businessListTime, businessZone } from "@/lib/admin/business-time";
import { ADMIN_ERROR_MESSAGES } from "@/lib/admin/error-messages";
import { capabilityStatus } from "@/lib/admin/support-home-capabilities";
import { missingHomeData, readBindingSources, readDailyBindings } from "@/lib/admin/support-home-client";
import { supportHomeM1Href } from "@/lib/nav/support-home";
import type { SupportHomeContext } from "./home-context";
import type { SupportBindingsChartProps } from "./types";
import { readHomeFirstPage, useHomeAsOf, useSupportRead, type SupportHomeScope } from "./use-support-read";

// 只有兼任本人设备依赖 B314。入口共享能力读取，业务数据和重试各自独立。
export function useHomeFeatureRead<T>(scope: SupportHomeScope, feature: "B310" | "B314" | "B315" | undefined,
  key: string | null, load: (signal: AbortSignal) => Promise<T>) {
  const { capabilities } = scope;
  const capability = feature ? capabilities.data && capabilityStatus(feature, capabilities.data) : "supported";
  const read = useSupportRead(capability === "supported" ? key : null, scope.refreshKey,
    signal => readHomeFirstPage(() => load(signal), signal));
  if (!feature || capability === "supported") return read;
  return { ...read, status: !capability ? "loading" : missingHomeData(feature, capabilities.data),
    errorDetail: capability === "failed" ? ADMIN_ERROR_MESSAGES.SUPPORT_CONTRACT_MALFORMED : undefined,
    onRetry: capabilities.onRetry, retrying: capabilities.retrying } as const;
}

export function useSupportBindings(scope: SupportHomeScope, replace: SupportHomeContext["replace"]) {
  const { key, state, customers, m1, reach } = scope;
  const target = customers ?? (state.mode === "ALL" ? { mode: "ALL" as const } : null);
  const days = state.days === "30" ? 30 : 7;
  const current = useHomeFeatureRead(scope, "B310", target && key, signal => readBindingSources(target!, signal));
  const daily = useHomeFeatureRead(scope, "B310", target && key && `${key}|${days}`, signal => readDailyBindings(target!, days, signal));
  const asOf = useHomeAsOf(current.data?.asOf);
  const items = current.data?.items.map(item => ({ ...item, href: customers && m1
    ? supportHomeM1Href(state, reach, { view: "customers", assignmentSource: item.key }) ?? undefined : undefined })) ?? [];
  const data = daily.data;
  const period = state.mode === "ALL" ? "期间" : state.mode === "MANAGED"
    ? "期间 · 客户第一次绑到组员那天算一次" : "期间 · 客户第一次绑到你那天算一次";
  const delay = data?.refreshFailed ? "最新一版没有发布成功" : data?.stale ? "最新一版发布延迟" : undefined;
  const bindings: SupportBindingsChartProps = {
    range: days === 30 ? "30d" : "7d", onRangeChange: range => replace({ days: range === "30d" ? "30" : "7" }),
    status: daily.status, days: data?.days ?? [], rangeFrom: data?.from.slice(5), rangeTo: data?.to.slice(5),
    timeZoneLabel: data && (data.businessZone === businessZone().zoneId ? businessZone().label : data.businessZone),
    subtitle: data ? [period, `截至 ${businessListTime(data.asOf, data.businessZone).short}`, delay].filter(Boolean).join(" · ")
      : state.mode === "ALL" ? undefined : period,
    publishedAt: data && businessListTime(data.publishedAt, data.businessZone).full,
    explainNote: state.mode === "MANAGED" ? "按绑定时客服所在的组算" : undefined,
    errorDetail: daily.errorDetail, onRetry: daily.onRetry, retrying: daily.retrying,
  };
  return { current, daily, asOf, items, bindings };
}
