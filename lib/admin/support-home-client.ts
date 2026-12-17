import { supportContractMalformed } from "./m-support-read-contract";
import { supportClient, type SupportOverview } from "./m-support-client";
import { supportPerformanceAnalyticsClient, type SupportAnalyticsResponse } from "./support-analytics-client";

export type SupportHomeCapability = "B310" | "B311" | "B312" | "B313" | "B314" | "B315" | "B316" | "B317";

// 当前 TEST 契约。能力协商交付后在这里换成明确的服务端信号；不探测旧接口，不按 HTTP 错误推断。
export const supportHomeCapabilities: Readonly<Record<SupportHomeCapability, "supported" | "unsupported">> = {
  B310: "unsupported", // 绑定来源和逐日新增
  B311: "unsupported", // 三个团队名单和设备列
  B312: "unsupported", // 可付款订单
  B313: "unsupported", // 业绩榜首充来源
  B314: "unsupported", // 兼任的本人统计
  B315: "unsupported", // 平台覆盖
  B316: "unsupported", // 近期团队统计和增长名单
  B317: "unsupported", // 无人接待路由组和严重超时筛选
};

/** 没拿到该能力的数据时，只有明确不支持才能显示「暂未开放」。 */
export function missingHomeData(feature: SupportHomeCapability) {
  return supportHomeCapabilities[feature] === "unsupported" ? "unavailable" : "error";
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
