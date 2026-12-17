import { supportContractMalformed } from "./m-support-read-contract";
import { parseSupportCount, parseSupportPage, supportClient, supportObject, supportQuery, supportRequest, supportWireId, type SupportOverview } from "./m-support-client";
import { payableVersion } from "./support-opportunities";
import { performanceInstant } from "./support-performance-contract";
import { supportPerformanceAnalyticsClient, type parseSupportDevices, type SupportAnalyticsResponse } from "./support-analytics-client";
import { parseBindingSources, parseDailyBindings, type BindingDays, type BindingScope } from "./support-binding-sources";
import type { TeamGrowth, TeamStats } from "./team-statistics";
import { teamStatsView } from "./team-display";
import { businessListTime } from "./business-time";
import { capabilityStatus, type Capabilities, type SupportHomeCapability } from "./support-home-capabilities";

/** 没拿到该能力的数据时，只有明确不支持才能显示「暂未开放」。 */
export function missingHomeData(feature: SupportHomeCapability, signals?: Capabilities) {
  return capabilityStatus(feature, signals) === "unsupported" ? "unavailable" : "error";
}

/** B316 目标契约：固定查询由服务端按近 7 天新付费、新增成员、编码排序后分页。只投影原统计，不筛本页。 */
export function homeGrowth7d(growth: TeamGrowth) {
  const { count, paidCount } = growth["7d"].total;
  if (paidCount.value === null || paidCount.value <= 0) supportContractMalformed("home.growth7d");
  return { newPaid7d: paidCount.value, newMembers7d: count.value, ...(count.reason ? { newMembersReason: count.reason } : {}) };
}

export function homeOpportunityStats(stats: TeamStats) {
  const { direct, indirect, total, payment } = teamStatsView(stats);
  return { teamDirect: direct.count.value, teamIndirect: indirect.count.value, teamTotalCount: total.count.value,
    teamPaidCount: total.paidCount.value, teamPaidReason: total.paidCount.reason,
    teamOrderAmountUsdt: total.amountUsdt.value, teamAmountReason: total.amountUsdt.reason,
    teamUnavailableReason: total.paidCount.reason ?? total.amountUsdt.reason,
    selfPaid: payment?.status === "UNKNOWN" ? null : payment?.status === "PAID", selfPaidUnavailableReason: payment?.reason ?? undefined };
}

export type HomeCustomerScope = { mode: "PERSONAL" | "MANAGED"; groupId?: number; adminId: number };

function payableObject(value: unknown, fields: string) {
  const row = supportObject(value, "payable");
  const allowed = fields.split(" ");
  if (Object.keys(row).some(key => !allowed.includes(key))) supportContractMalformed("payable.fields");
  return row;
}

// 名单版本只属于此独立首屏。进 M1 时两张表各取自己的 payableVersion。
export function parseHomePayableOrders(value: unknown, scope: HomeCustomerScope) {
  const root = payableObject(value, "mode evaluatedAt queryVersion pageNum pageSize total records");
  if (root.mode !== scope.mode) throw new Error("SUPPORT_READ_SCOPE_INVALID");
  const evaluatedAt = performanceInstant(root.evaluatedAt);
  const queryVersion = payableVersion(root.queryVersion);
  const page = parseSupportPage(root, input => {
    const row = payableObject(input, "customerId customerNo nickname agentAdminId agentName orderNo productName amountUsdt createdAt deadlineAt otherCount");
    const { customerId, customerNo, nickname, agentAdminId, agentName, orderNo, productName, amountUsdt } = row;
    const createdAt = performanceInstant(row.createdAt), deadlineAt = performanceInstant(row.deadlineAt);
    if (typeof customerId !== "number" || !Number.isSafeInteger(customerId) || customerId <= 0
      || typeof customerNo !== "string" || customerNo !== `U${String(customerId).padStart(8, "0")}` || nickname != null && typeof nickname !== "string"
      || typeof agentAdminId !== "number" || !Number.isSafeInteger(agentAdminId) || agentAdminId <= 0
      || agentName != null && typeof agentName !== "string" || typeof orderNo !== "string" || !orderNo.trim()
      || typeof productName !== "string" || !productName.trim() || typeof amountUsdt !== "string" || !/^\d+(?:\.\d+)?$/.test(amountUsdt)
      // 下单时间入库按秒取整，可能比读取时刻晚不到 1 秒。
      || Date.parse(createdAt) > Date.parse(evaluatedAt) + 1000 || Date.parse(deadlineAt) <= Date.parse(evaluatedAt)) supportContractMalformed("payable.row");
    if (scope.mode === "PERSONAL" && agentAdminId !== scope.adminId) throw new Error("SUPPORT_READ_SCOPE_INVALID");
    return { customerId: String(customerId), customerNo, nickname, agentAdminId, agentName, orderNo, productName, amountUsdt,
      createdAt, deadlineAt, otherCount: parseSupportCount(row.otherCount, "payable.otherCount") };
  });
  if (page.pageNum !== 1 || page.pageSize !== 5 || page.records.length !== Math.min(5, page.total)
    || new Set(page.records.map(row => row.customerId)).size !== page.records.length) supportContractMalformed("payable.page");
  return { ...page, evaluatedAt, queryVersion };
}

export function homePayableFields(row: ReturnType<typeof parseHomePayableOrders>["records"][number], evaluatedAt: string) {
  const minutes = Math.max(0, Math.floor((Date.parse(evaluatedAt) - Date.parse(row.createdAt)) / 60_000));
  const short = minutes >= 1440 ? `${Math.floor(minutes / 1440)} 天前` : minutes >= 60 ? `${Math.floor(minutes / 60)} 小时前`
    : minutes ? `${minutes} 分钟前` : "刚刚";
  return { productName: row.productName, amountUsdt: row.amountUsdt, orderedAgo: { ...businessListTime(row.createdAt), short },
    otherOrderCount: row.otherCount };
}

export function readHomePayableOrders(scope: HomeCustomerScope, signal: AbortSignal) {
  const { mode, groupId } = scope;
  return supportRequest(`/support-workbench/customers/payable-orders${supportQuery({ mode, groupId, pageNum: 1, pageSize: 5 })}`,
    value => parseHomePayableOrders(value, scope), { signal });
}

export function parseHomePayableMarker(value: unknown, mode: HomeCustomerScope["mode"], customerId: number) {
  const row = payableObject(value, "mode customerId hasPayableOrder evaluatedAt");
  if (row.mode !== mode || row.customerId !== customerId) throw new Error("SUPPORT_READ_SCOPE_INVALID");
  if (typeof row.hasPayableOrder !== "boolean") supportContractMalformed("payable.marker");
  return { hasPayableOrder: row.hasPayableOrder, evaluatedAt: performanceInstant(row.evaluatedAt) };
}

export function readHomePayableMarker({ mode, groupId }: HomeCustomerScope, customerId: string, signal: AbortSignal) {
  const id = supportWireId(customerId, "payable.customerId");
  return supportRequest(`/support-workbench/customers/${id}/payable-orders${supportQuery({ mode, groupId })}`,
    value => parseHomePayableMarker(value, mode, id), { signal });
}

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

export function readBindingSources({ mode, groupId }: BindingScope, signal: AbortSignal) {
  return supportRequest(`/support-workbench/binding-sources${supportQuery({ mode, groupId })}`,
    value => parseBindingSources(value, { mode, groupId }), { signal });
}

export function readDailyBindings({ mode, groupId }: BindingScope, days: BindingDays, signal: AbortSignal) {
  return supportRequest(`/support-workbench/binding-sources/daily${supportQuery({ mode, groupId, days })}`,
    value => parseDailyBindings(value, { mode, groupId }, days), { signal });
}

export async function readHomeDevices(scope: HomeCustomerScope, signal: AbortSignal, explicitPersonal = false) {
  const managed = scope.mode === "MANAGED";
  const result = await supportPerformanceAnalyticsClient.query({ view: "DEVICES", basis: "CURRENT_ASSET",
    mode: explicitPersonal ? "PERSONAL" : undefined, category: managed ? "BOUND" : "ALL", groupId: scope.groupId, pageNum: 1, pageSize: 1, signal });
  checkHomeAnalytics(scope, result);
  return { asOf: result.asOf, ...homeDeviceCounts((managed ? result.selectedCurrent : result.scopeSummary.current)?.devices) };
}

export function homeDeviceCounts(devices: ReturnType<typeof parseSupportDevices> | undefined) {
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
  return { total, online, offline, connectionUnknown, notApplicable, unknownHoldingCount };
}
