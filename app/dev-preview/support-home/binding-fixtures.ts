import type { SupportBindingsDay } from "@/app/_console/command-center/support";
import { businessClock } from "@/lib/admin/business-time";
import { parseBindingSources, parseDailyBindings, type BindingDays, type BindingScope, type BindingSource } from "@/lib/admin/support-binding-sources";
import { parseSupportDevices } from "@/lib/admin/support-analytics-client";
import { homeDeviceCounts } from "@/lib/admin/support-home-client";

function header({ mode, groupId }: BindingScope, version: string) {
  return { mode, groupId: groupId?.toString(), queryVersion: `sbs-v1:${version.repeat(64)}` };
}

export function previewSources(scope: BindingScope, boundTotal: number, sources: Record<BindingSource, number>, hasM1: boolean) {
  const current = parseBindingSources({ ...header(scope, "a"), asOf: "2026-12-16T06:18:00Z", boundTotal, sources }, scope);
  const links = scope.mode === "PERSONAL"
    ? { INHERITED: "#src-inherited", ADVISOR_CODE: "#src-advisor", ASSIGNED: "#src-assigned", MIGRATED: "#src-mig" }
    : { INHERITED: "#src-inh", ADVISOR_CODE: "#src-inv", ASSIGNED: "#src-oth", MIGRATED: "#src-mig" };
  return { currentAsOf: `截至 ${businessClock(Date.parse(current.asOf), "Asia/Shanghai")}`, boundTotal: current.boundTotal,
    sources: current.items.map(item => ({ ...item, href: hasM1 ? links[item.key] : undefined })) };
}

export function previewDays(scope: BindingScope, window: BindingDays, series: readonly SupportBindingsDay[]) {
  const days = series.map(({ fullDate, advisorCode, inherited, other }) => ({
    date: fullDate, newlyBound: advisorCode + inherited + other,
    sources: { ADVISOR_CODE: advisorCode, INHERITED: inherited, ASSIGNED: Math.ceil(other / 2), MIGRATED: Math.floor(other / 2) },
  }));
  return parseDailyBindings({ ...header(scope, window === 7 ? "b" : "c"), days,
    newlyBound: days.reduce((sum, day) => sum + day.newlyBound, 0), metricVersion: "NET_INFLOW_V1", sourceVersion: "f".repeat(64),
    businessZone: "Asia/Shanghai", from: days[0].date, to: "2026-12-16", stale: false, refreshFailed: false,
    effectiveFrom: window === 7 ? "2026-12-09T16:00:00Z" : "2026-11-20T14:57:06.829277Z",
    effectiveTo: "2026-12-16T06:09:00Z", asOf: "2026-12-16T06:09:00Z", publishedAt: "2026-12-16T06:10:00Z",
  }, scope, window).days;
}

export function previewPersonalDevices(empty: boolean) {
  const count = (n: number) => ({ status: "AVAILABLE", observed: empty ? 0 : n, confirmed: empty ? 0 : n });
  return homeDeviceCounts(parseSupportDevices({ status: empty ? "AVAILABLE" : "PARTIAL", unknownHolding: count(2),
    held: empty ? count(0) : { status: "PARTIAL", observed: 212, confirmed: null },
    partitions: Object.entries({ ONLINE: 176, OFFLINE: 27, UNKNOWN: 5, NOT_APPLICABLE: 4 })
      .map(([value, n]) => ({ dimension: "CONNECTION", value, devices: count(n) })),
  }));
}
