import { supportContractMalformed } from "./m-support-read-contract";
import { supportClient, type SupportOverview } from "./m-support-client";
import { supportPerformanceAnalyticsClient, type SupportAnalyticsResponse } from "./support-analytics-client";
import type { TeamGrowth } from "./team-statistics";
import { supportHomeCapabilities, type SupportHomeCapability } from "./support-home-capabilities";
export { supportHomeCapabilities, type SupportHomeCapability };

/** 没拿到该能力的数据时，只有明确不支持才能显示「暂未开放」。 */
export function missingHomeData(feature: SupportHomeCapability) {
  return supportHomeCapabilities[feature] === "unsupported" ? "unavailable" : "error";
}

/** B316 目标契约：固定查询由服务端按近 7 天新付费、新增成员、编码排序后分页。只投影原统计，不筛本页。 */
export function homeGrowth7d(growth: TeamGrowth) {
  const { count, paidCount } = growth["7d"].total;
  if (paidCount.value === null || paidCount.value <= 0) supportContractMalformed("home.growth7d");
  return { newPaid7d: paidCount.value, newMembers7d: count.value, ...(count.reason ? { newMembersReason: count.reason } : {}) };
}

export type HomeCustomerScope = { mode: "PERSONAL" | "MANAGED"; groupId?: number; adminId: number };

export function checkHomeOverview(scope: HomeCustomerScope, overview: SupportOverview) {
  const actual = overview.scope;
  if (actual.actorId !== scope.adminId || actual.mode !== scope.mode || actual.groupId !== (scope.groupId ?? null)) {
    throw new Error("SUPPORT_READ_SCOPE_INVALID");
  }
  return overview;
}

export async function readHomeOverview(scope: HomeCustomerScope, signal: AbortSignal) {
  const { mode, groupId } = scope;
  return checkHomeOverview(scope, await supportClient.overview({ mode, groupId, signal }));
}

export async function readHomeWithdrawing(scope: HomeCustomerScope, signal: AbortSignal) {
  if (scope.mode !== "PERSONAL") supportContractMalformed("home.withdrawalScope");
  const { overview, customers } = await supportClient.snapshot({ mode: "PERSONAL", filter: "WITHDRAWING", pageNum: 1, pageSize: 1, signal });
  checkHomeOverview(scope, overview);
  // 不可用时旧客户端为分页占位写入的 0 不是业务总数。
  if (!customers.available || customers.filter !== "WITHDRAWING" || customers.pageNum !== 1) supportContractMalformed("home.withdrawing");
  return { total: customers.total, asOf: customers.evaluatedAt };
}

export function checkHomeAnalytics(scope: HomeCustomerScope, result: SupportAnalyticsResponse) {
  if (result.scopeSummary.mode !== scope.mode || (scope.groupId !== undefined &&
      !result.scopeSummary.groups.some(group => group.groupId === String(scope.groupId)))) {
    throw new Error("SUPPORT_READ_SCOPE_INVALID");
  }
}

export async function readHomeDevices(scope: HomeCustomerScope, signal: AbortSignal) {
  const managed = scope.mode === "MANAGED";
  const result = await supportPerformanceAnalyticsClient.query({ view: "DEVICES", basis: "CURRENT_ASSET",
    category: managed ? "BOUND" : "ALL", groupId: scope.groupId, pageNum: 1, pageSize: 1, signal });
  checkHomeAnalytics(scope, result);
  const devices = (managed ? result.selectedCurrent : result.scopeSummary.current)?.devices;
  if (!devices || (devices.status !== "AVAILABLE" && devices.status !== "PARTIAL")) supportContractMalformed("home.devices");
  const unknownHoldingCount = devices.unknownHolding.confirmed;
  const total = devices.held.confirmed ?? devices.held.observed;
  const connection = (state: string) => {
    const part = devices.partitions.find(p => p.dimension === "CONNECTION" && p.value === state)?.devices;
    if (!part || part.status !== "AVAILABLE" || part.confirmed === null) supportContractMalformed("home.connection");
    return part.confirmed;
  };
  const online = connection("ONLINE"), offline = connection("OFFLINE"), connectionUnknown = connection("UNKNOWN"),
    notApplicable = connection("NOT_APPLICABLE");
  if (total === null || unknownHoldingCount === null || (!unknownHoldingCount && devices.held.confirmed === null)
      || online + offline + connectionUnknown + notApplicable !== total) supportContractMalformed("home.held");
  return { asOf: result.asOf, total, online, offline, connectionUnknown, notApplicable, unknownHoldingCount };
}
