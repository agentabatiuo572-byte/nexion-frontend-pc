import { parseProfilePeople, type ProfilePeople } from "./m-support-read-contract";
import { GIFT_CLAIMS_PAGE_SIZE, parseGiftAttempts, parseGiftClaims } from "./m-support-gift-codes.ts";
import { PERFORMANCE_VERSION, legacyPerformanceSelectorError, profilePerformance, type ProfilePerformance } from "./support-performance-contract";
import { supportClient, supportRequest, SupportClientError, parseSupportFundLeaves, parseOptionalDepositSplit, type SupportCustomerDetail, supportObject as obj, parseSupportId as id, parseSupportCount as count, parseSupportPage as page, supportJson as json, supportQuery as query, parseSupportTime as time, supportWireId } from "./m-support-client.ts";
import { parseSupportCustomerStatistics, type SupportCustomerStatistics } from "./support-analytics-client.ts";
import { parseSupportInvitationInviterDetail, type SupportInvitationInviterDetail } from "./invitation-read-contract.ts";
import { SUMMARY_FUND_LEAVES, UNFINISHED_STAGES, WITHDRAWAL_STAGES, type SupportFlowGroup, type SupportFlowKind, type SupportFundCurrencySummary, type SupportFundFlowRow, type SupportFundFlowsGroup, type SupportFundSummary } from "./support-funds.ts";
import { businessOffsetMinutes } from "./business-time.ts";
import { parseCustomerPhoneFields, type CustomerPhoneFields } from "./customer-phone.ts";
export type SupportGroup = { status: "READY" | "UNKNOWN" | "FORBIDDEN" | "ERROR"; data: Record<string, unknown> | null; evaluatedAt: string };
export type SupportFinanceFieldStatus = SupportGroup["status"] | "PARTIAL";
export type SupportProfile = Record<"finance" | "devices" | "risk" | "annotations" | "service", SupportGroup> & Pick<ProfilePeople, "annotations" | "service"> & {
  identity: Omit<SupportGroup, "data"> & { data: (Record<string, unknown> & CustomerPhoneFields & { inviter?: SupportInvitationInviterDetail; robot?: boolean }) | null };
  statistics: Omit<SupportGroup, "data"> & { data: SupportCustomerStatistics | null };
  actions: Record<string, { allowed: boolean }>;
  performance?: ProfilePerformance;
};
export type SupportCustomerDetailWithProfile = Omit<SupportCustomerDetail, "profile"> & { profile?: SupportProfile };
export type SupportKind = "TEXT" | "IMAGE" | "SKU" | "LINK";
export type SupportLink = { type: "HOME" | "WALLET" | "SUPPORT"; params: Record<string, never> };
export type BulkFilters = { accountState?: string; maintenanceState?: string; level?: string; tagIds?: string[]; registeredFrom?: string; registeredTo?: string; activityFrom?: string; activityTo?: string; depositMin?: string; depositMax?: string; withdrawalMin?: string; withdrawalMax?: string; currency?: string; includeUnknown?: boolean; keyword?: string };
export type BulkPreview = { selectionId: string; actorId: number; customers: Array<{ id: string; expectedAssignmentId: string; nickname?: string; userNo?: string }>; excluded: Array<{ id: string; reason: string }>; count: number; evaluatedAt: string; expiresAt: string };
export const bulkCandidateSizes: readonly number[] = [10, 20, 50, 100];
export type BulkCandidatePage = { actorId: number; pageNum: number; pageSize: number; total: number; selectableCount: number; records: Array<{ id: string; expectedAssignmentId: string; nickname: string; userNo: string; reason: string | null }>; evaluatedAt: string };
export type BulkContent = { selectionId: string; intent: "SERVICE" | "MAINTENANCE"; kind: SupportKind; content: string; skuId?: string; linkTarget?: SupportLink; assetId?: string; reason: string; strongReminder?: true };
export type BulkJob = { batchId: string; actorId: number; state: string; version: number; counts: Record<"total" | "pending" | "sent" | "failed" | "skipped" | "cancelled" | "unknown", number>; frozenCount: number; visibleCount: number; contentRestricted: boolean; key: string; intent?: string; kind?: string; content?: string; skuId?: string; assetId?: string; strongReminder?: boolean };
export type BulkRecipient = { customerId: string; state: "PENDING" | "SENT" | "FAILED" | "SKIPPED" | "CANCELLED"; resultCertainty: "KNOWN" | "UNKNOWN"; retryable: boolean; conversationNo?: string; failureCode?: string };
export type RandomPreview = { id: string; count: number; rulesVersion: number; expiresAt: string; customers: Array<{ id: string; poolVersion: number }>; excluded: Array<{ customerId: string; reason: string }> };
export type RandomResult = { operationId: string; customers: Array<{ customerId: string; status: string; agentAdminId: number | null }> };
export type PrivateMessageRecovery = { readOnlyRecovery: true; key: string; clientMessageId: string; customerId?: string; conversationId?: string };
export function privateMessageRecovery(value: unknown): PrivateMessageRecovery | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>, message = row.message as Record<string, unknown> | undefined;
  const clientMessageId = row.clientMessageId ?? message?.clientMessageId;
  if (typeof row.key !== "string" || !row.key || typeof clientMessageId !== "string" || !clientMessageId) return null;
  return { readOnlyRecovery: true, key: row.key, clientMessageId, ...(typeof row.customerId === "string" ? { customerId: row.customerId } : {}), ...(typeof row.conversationId === "string" ? { conversationId: row.conversationId } : {}) };
}
export function legacySupportDestination(content: string): string | undefined {
  const path=/(?:^|\s)(\/store|\/staking|\/genesis)\s*$/.exec(content)?.[1];
  return path ? {"/store":"/devices/pricing","/staking":"/finance-products/staking","/genesis":"/finance-products/genesis"}[path] : undefined;
}
function text(v: unknown): string { if (typeof v !== "string" || !v.trim()) throw new Error("SUPPORT_ENHANCEMENT_STRING_INVALID"); return v; }
function enumOf<T extends string>(v: unknown, values: readonly T[]): T { if (!values.includes(v as T)) throw new Error("SUPPORT_ENHANCEMENT_ENUM_INVALID"); return v as T; }
function rows(v: unknown): unknown[] { if (!Array.isArray(v)) throw new Error("SUPPORT_ENHANCEMENT_LIST_INVALID"); return v; }
function bool(v: unknown): boolean { if (typeof v !== "boolean") throw new Error("SUPPORT_ENHANCEMENT_BOOLEAN_INVALID"); return v; }
export function parseSupportGroup(v: unknown): SupportGroup {
  const r = obj(v, "group"); const status = enumOf(r.status, ["READY", "UNKNOWN", "FORBIDDEN", "ERROR"] as const);
  return { status, data: status === "READY" ? obj(r.data, "group.data") : null, evaluatedAt: time(r.evaluatedAt, "group.evaluatedAt") };
}
export function parseSupportProfile(v: unknown, projection?: ProfilePerformance): SupportProfile {
  const root = obj(v, "detail");
  return supportProfile(root, parseProfilePeople(obj(root.profile, "profile")), projection);
}
function supportProfile(root: Record<string, unknown>, r: ProfilePeople, projection?: ProfilePerformance): SupportProfile {
  const customerRecord = root.customer && typeof root.customer === "object" && !Array.isArray(root.customer)
    ? (root.customer as Record<string, unknown>)
    : null;
  const groups = Object.fromEntries(["finance", "devices", "risk", "annotations", "service"].map(k => [k, parseSupportGroup(r[k])])) as Record<"finance" | "devices" | "risk" | "annotations" | "service", SupportGroup>;
  const identity = parseSupportGroup(r.identity);
  const inviter = identity.data?.inviter === undefined ? undefined : parseSupportInvitationInviterDetail(obj(identity.data.inviter, "identity.inviter"));
  const statistics = r.statistics === undefined ? { status: "UNKNOWN" as const, data: null, evaluatedAt: identity.evaluatedAt } : parseSupportGroup(r.statistics);
  const actions = Object.fromEntries(Object.entries(obj(r.actions, "actions")).map(([k, v]) => [k, { allowed: bool(obj(v, "action").allowed) }]));
  const financeData = groups.finance.data;
  if (financeData) for (const value of rows(financeData.byCurrency)) {
    const currency = obj(value, "currency"); text(currency.currency); const statuses = obj(currency.fieldStatuses, "fieldStatuses");
    for (const field of ["creditedDepositTotal", "depositRefundTotal", "successfulWithdrawalPrincipalTotal", "successfulWithdrawalFeeTotal", "successfulWithdrawalNetTotal", "processingWithdrawalPrincipalTotal", "balance", "availableBalance"]) {
      const status = statuses[field];
      enumOf(status, ["READY", "PARTIAL", "UNKNOWN", "FORBIDDEN", "ERROR"] as const);
      const readable = status === "READY" || status === "PARTIAL";
      if (readable && (typeof currency[field] !== "string" || !/^-?\d+(\.\d+)?$/.test(currency[field] as string))) throw new Error("SUPPORT_DECIMAL_INVALID");
      if (!readable) currency[field] = null;
    }
    if (currency.netContributionTotal === undefined && statuses.netContributionTotal === undefined) {
      currency.netContributionTotal = null; statuses.netContributionTotal = "UNKNOWN";
    }
    const netStatus = enumOf(statuses.netContributionTotal, ["READY", "UNKNOWN", "FORBIDDEN", "ERROR"] as const);
    if (netStatus === "READY" && (typeof currency.netContributionTotal !== "string" || !/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(currency.netContributionTotal))) throw new Error("SUPPORT_DECIMAL_INVALID");
    if (netStatus !== "READY" && currency.netContributionTotal !== null) throw new Error("SUPPORT_NET_COVERAGE_INVALID");
  }
  // Finance otherwise passes through its data record. Drop the B80 key before returning it.
  if (financeData && Object.hasOwn(financeData, "performance")) {
    groups.finance.data = Object.fromEntries(Object.keys(financeData)
      .filter(key => key !== "performance")
      .map(key => [key, financeData[key]]));
  }
  const robot = identity.data?.robot === true || root.robot === true || customerRecord?.robot === true;
  return {
    ...groups,
    identity: { ...identity, data: identity.data && {
      ...identity.data, ...parseCustomerPhoneFields(identity.data), ...(inviter === undefined ? {} : { inviter }), robot,
    } },
    statistics: { ...statistics, data: statistics.data === null ? null : parseSupportCustomerStatistics(statistics.data, "profile") },
    actions, performance: projection,
  };
}
export function parseBulkCandidatePage(v: unknown): BulkCandidatePage {
  const r = obj(v, "bulk.candidates"), pageNum = count(r.pageNum, "pageNum"), pageSize = count(r.pageSize, "pageSize"), total = count(r.total, "total"), selectableCount = count(r.selectableCount, "selectableCount");
  const records = rows(r.records).map(v => { const c = obj(v, "candidate"); return { id: id(c.id, "customer.id"), expectedAssignmentId: id(c.expectedAssignmentId, "assignment"), nickname: typeof c.nickname === "string" ? c.nickname : "", userNo: text(c.userNo), reason: c.reason === null ? null : text(c.reason) }; });
  if (pageNum < 1 || !bulkCandidateSizes.includes(pageSize) || selectableCount > total || records.length !== Math.min(pageSize, Math.max(0, total - (pageNum - 1) * pageSize)) || new Set(records.map(c => c.id)).size !== records.length) throw new Error("SUPPORT_CANDIDATE_PAGE_INVALID");
  return { actorId: supportWireId(r.actorId, "actor"), pageNum, pageSize, total, selectableCount, records, evaluatedAt: time(r.evaluatedAt, "evaluatedAt") };
}
export function parseBulkPreview(v: unknown): BulkPreview {
  const r = obj(v, "bulk.preview");
  const customers = rows(r.customers).map(v => { const c = obj(v, "customer"); return { id: id(c.id, "customer.id"), expectedAssignmentId: id(c.expectedAssignmentId, "assignment"), ...(c.nickname === undefined ? {} : { nickname: typeof c.nickname === "string" ? c.nickname : text(c.nickname) }), ...(c.userNo === undefined ? {} : { userNo: text(c.userNo) }) }; });
  const total = count(r.count, "count");
  if (total !== customers.length || new Set(customers.map(c => c.id)).size !== total) throw new Error("SUPPORT_SELECTION_COUNT_INVALID");
  return { selectionId: text(r.selectionId), actorId: supportWireId(r.actorId, "actor"), customers, excluded: rows(r.excluded).map(v => { const e = obj(v, "excluded"); return { id: id(e.id, "excluded.id"), reason: text(e.reason) }; }), count: total, evaluatedAt: time(r.evaluatedAt, "evaluatedAt"), expiresAt: time(r.expiresAt, "expiresAt") };
}
export function parseRandomPreview(v: unknown): RandomPreview {
  const r = obj(v, "random.preview"), selected = rows(r.customers).map(v => { const c = obj(v, "customer"); return { id: id(c.id, "id"), poolVersion: count(c.poolVersion, "version") }; });
  const total = count(r.count, "count");
  if (total !== selected.length) throw new Error("SUPPORT_RANDOM_COUNT_INVALID");
  // This endpoint computes its LocalDateTime expiry in UTC, unlike the ordinary business clock.
  const rawExpiry = time(r.expiresAt, "expiresAt"), unzoned = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?)$/.exec(rawExpiry);
  const expiresAt = new Date(unzoned ? `${unzoned[1]}T${unzoned[2]}Z` : rawExpiry).toISOString();
  return { id: text(r.id), count: total, rulesVersion: count(r.rulesVersion, "version"), expiresAt, customers: selected, excluded: rows(r.excluded).map(v => { const e = obj(v, "excluded"); return { customerId: id(e.customerId, "id"), reason: text(e.reason) }; }) };
}
// 只在群发批次的响应边界换成批次错误，不改变共用校验器在其他页面的含义。
function bulkResponse<T>(parse: (value: unknown) => T) {
  return (value: unknown): T => {
    try { return parse(value); }
    catch (cause) {
      // 群发自己的一致性校验（计数、范围、状态）已有专门说明，原样交出。
      if (cause instanceof Error && cause.message.startsWith("SUPPORT_BULK_")) throw cause;
      throw new Error("SUPPORT_BULK_RESPONSE_INVALID");
    }
  };
}
export const parseBulkJob = bulkResponse(readBulkJob);
function readBulkJob(v: unknown): BulkJob {
  const r = obj(v, "bulk.job"); const raw = obj(r.counts, "counts");
  const counts = Object.fromEntries(["total", "pending", "sent", "failed", "skipped", "cancelled", "unknown"].map(k => [k, count(raw[k], k)])) as BulkJob["counts"];
  if (counts.total !== counts.pending + counts.sent + counts.failed + counts.skipped + counts.cancelled || counts.unknown > counts.pending) throw new Error("SUPPORT_BULK_COUNT_INVALID");
  const frozenCount = count(r.frozenCount, "frozenCount"), visibleCount = count(r.visibleCount, "visibleCount");
  if (frozenCount !== counts.total || visibleCount > frozenCount) throw new Error("SUPPORT_BULK_SCOPE_INVALID");
  const restricted = bool(r.contentRestricted);
  const state = enumOf(r.state, ["QUEUED", "RUNNING", "COMPLETED", "CANCELLED"] as const);
  if (["COMPLETED", "CANCELLED"].includes(state) && counts.pending) throw new Error("SUPPORT_BULK_STATE_INVALID");
  return { batchId: text(r.batchId), actorId: supportWireId(r.actorId, "actor"), version: count(r.version, "version"), state, counts, frozenCount, visibleCount, contentRestricted: restricted, key: text(r.key),
    ...("strongReminder" in r && { strongReminder: bool(r.strongReminder) }),
    ...(!restricted ? { content: typeof r.content === "string" ? r.content : undefined, intent: enumOf(r.intent, ["SERVICE", "MAINTENANCE"] as const), kind: enumOf(r.kind, ["TEXT", "IMAGE", "SKU", "LINK"] as const), skuId: typeof r.skuId === "string" ? r.skuId : undefined, assetId: typeof r.assetId === "string" ? r.assetId : undefined } : {}) };
}
function parseRecipient(v: unknown): BulkRecipient { const r = obj(v, "recipient"); return { customerId: id(r.customerId, "customer"), state: enumOf(r.state, ["PENDING", "SENT", "FAILED", "SKIPPED", "CANCELLED"] as const), resultCertainty: enumOf(r.resultCertainty, ["KNOWN", "UNKNOWN"] as const), retryable: bool(r.retryable), conversationNo: typeof r.conversationNo === "string" ? r.conversationNo : undefined, failureCode: typeof r.failureCode === "string" ? r.failureCode : undefined }; }
export function parseRandomResult(v: unknown): RandomResult { const r = obj(v, "random"); return { operationId: text(r.operationId), customers: rows(r.customers).map(v => { const c = obj(v, "customer"); return { customerId: id(c.customerId, "id"), status: enumOf(c.status, ["ASSIGNED", "NO_CANDIDATE", "CONFLICT", "SKIPPED"] as const), agentAdminId: c.agentAdminId == null ? null : supportWireId(c.agentAdminId, "agent") }; }) }; }
/**
 * B153 单客户资金概要：按币种的数组，每个币种自带 fieldStatuses、reasons（键是该币种对象里的叶字段路径）。币种不限 USDT、UVT（后端按账上有的资产给），不重复。
 * evaluatedAt 为 null 是整份读取失败：这时每个币种的每个叶字段都必须是 ERROR，页面按字段写原因；不是全 ERROR 却没有时间按收到的数据不完整处理。
 */
export function parseFundSummary(v: unknown, strict = false): SupportFundSummary {
  const r = obj(v, "fundSummary");
  const currencies = rows(r.currencies).map((value): SupportFundCurrencySummary => {
    const row = obj(value, "fundSummary.currency");
    const leaves = parseSupportFundLeaves(row, SUMMARY_FUND_LEAVES, "fundSummary.currency", strict);
    const s = leaves.fieldStatuses;
    if (s["deposit.total"] !== s["deposit.count"] || s["withdrawal.principal"] !== s["withdrawal.count"] || s["unfinished.count"] !== s["unfinished.principal"]) throw new Error("SUPPORT_CONTRACT_MALFORMED:fundSummary.pairs");
    const depositObj = obj(row.deposit, "fundSummary.currency.deposit");
    const depositSplit = parseOptionalDepositSplit(depositObj, s["deposit.total"] === "READY", "walletTotal", "directPurchaseTotal", "fundSummary.currency");
    return {
      currency: typeof row.currency === "string" && row.currency.trim() ? row.currency : (() => { throw new Error("SUPPORT_CONTRACT_MALFORMED:fundSummary.currency"); })(),
      available: leaves.value("available"),
      deposit: { total: leaves.value("deposit.total"), count: leaves.value("deposit.count"), ...depositSplit },
      withdrawal: { principal: leaves.value("withdrawal.principal"), fee: leaves.value("withdrawal.fee"), net: leaves.value("withdrawal.net"), count: leaves.value("withdrawal.count") },
      unfinished: { count: leaves.value("unfinished.count"), principal: leaves.value("unfinished.principal"), unknownCount: leaves.value("unfinished.unknownCount"), earliest: leaves.value("unfinished.earliest") },
      fieldStatuses: s, reasons: leaves.reasons,
    };
  });
  if (new Set(currencies.map(row => row.currency)).size !== currencies.length) throw new Error("SUPPORT_CONTRACT_MALFORMED:fundSummary.currencies");
  if (r.evaluatedAt === null) {
    if (!currencies.every(row => Object.values(row.fieldStatuses).every(status => status === "ERROR"))) throw new Error("SUPPORT_CONTRACT_MALFORMED:fundSummary.evaluatedAt");
    return { evaluatedAt: null, currencies };
  }
  return { evaluatedAt: time(r.evaluatedAt, "fundSummary.evaluatedAt"), currencies };
}
/** 资金视图的日期是业务时区的自然日、开始和结束当天都算；接口要 [from, to) 的时刻（后端按时刻换成存储时区再比 createdAt，SupportCustomerProfileService.parseTime、FinanceSupportReadService.businessTime）。 */
const dayStart = (day: string, plusDays = 0) => new Date(Date.parse(`${day}T00:00:00Z`) + plusDays * 86_400_000 - businessOffsetMinutes() * 60_000).toISOString();
export type FundFlowsAsk = { pageNum: number; pageSize: number; currency: string; kind: SupportFlowKind; group?: SupportFlowGroup; from?: string; to?: string };
const decimalText = (v: unknown, field: string) => { if (typeof v !== "string" || !/^-?\d+(\.\d+)?$/.test(v)) throw new Error(`SUPPORT_CONTRACT_MALFORMED:${field}`); return v; };
const nullableDecimal = (v: unknown, field: string) => v === null || v === undefined ? null : decimalText(v, field);
/** 回显的 from、to 必须带时区（Z 或 ±hh:mm，B153）；按时刻比，等价偏移和毫秒位数不同都算一致。不带时区的按回显不一致处理。 */
const ZONED_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const sameInstant = (echo: unknown, sent: string | undefined) => sent === undefined ? echo === null : typeof echo === "string" && ZONED_INSTANT.test(echo) && Date.parse(echo) === Date.parse(sent);
/** M3 资金流水（不带 kind）：行上没有 withdrawalStage 是旧后端，照原状态词显示；给了就必须是 B153 的阶段，认不出按收到的数据不完整处理（ST-37）。 */
function parseLegacyFlows(v: unknown): SupportGroup {
  const g = parseSupportGroup(v);
  if (g.data && Array.isArray(g.data.records)) for (const value of g.data.records) {
    const r = obj(value, "flow");
    if (r.kind === "WITHDRAWAL" && r.withdrawalStage !== undefined && !WITHDRAWAL_STAGES.includes(r.withdrawalStage as never)) throw new Error("SUPPORT_CONTRACT_MALFORMED:flows.row.stage");
  }
  return g;
}
/**
 * B153 资金视图记录：先看分组本身的状态，READY 时核对回显（kind、group、currency、from、to 都要和这次请求一致，没有回显算不一致）和每一行
 * （类型、币种、提现阶段和分组相符、条数和页码对得上），对不上按收到的数据不完整处理（ST-37）。
 */
const REQUIRED_NULLABLE_FLOW_FIELDS = ["fee", "net", "completedAt", "paymentCurrency", "paymentAmount"];
function parseFundFlows(v: unknown, ask: FundFlowsAsk, range: { from?: string; to?: string }, strict: boolean): SupportFundFlowsGroup {
  const g = parseSupportGroup(v);
  if (g.status !== "READY" || !g.data) return { status: g.status, data: null, evaluatedAt: g.evaluatedAt };
  const d = g.data;
  const malformed = (field: string): never => { throw new Error(`SUPPORT_CONTRACT_MALFORMED:flows.${field}`); };
  if (d.kind !== ask.kind || d.group !== (ask.group ?? null) || d.currency !== ask.currency || !sameInstant(d.from, range.from) || !sameInstant(d.to, range.to)) malformed("echo");
  const pageNum = count(d.pageNum, "flows.pageNum"), total = count(d.total, "flows.total");
  const records = rows(d.records).map((value): SupportFundFlowRow => {
    const r = obj(value, "flow");
    if (r.kind !== ask.kind || r.currency !== ask.currency) malformed("row.kind");
    if (strict && REQUIRED_NULLABLE_FLOW_FIELDS.some(field => !Object.hasOwn(r, field))) malformed("row");
    const withdrawal = ask.kind === "WITHDRAWAL";
    const stage = withdrawal ? enumOf(r.withdrawalStage, WITHDRAWAL_STAGES) : undefined;
    if (ask.group === "UNFINISHED" && !UNFINISHED_STAGES.includes(stage!) || ask.group === "SUCCEEDED" && stage !== "SUCCEEDED") malformed("row.stage");
    return {
      sourceId: text(r.sourceId), bizNo: text(r.bizNo), kind: ask.kind, currency: ask.currency, status: text(r.status),
      principal: decimalText(r.principal, "row.principal"), fee: nullableDecimal(r.fee, "row.fee"), net: nullableDecimal(r.net, "row.net"),
      createdAt: time(r.createdAt, "flow.createdAt"), completedAt: r.completedAt == null ? null : time(r.completedAt, "flow.completedAt"),
      paymentCurrency: r.paymentCurrency == null ? null : text(r.paymentCurrency), paymentAmount: nullableDecimal(r.paymentAmount, "row.paymentAmount"),
      ...(withdrawal ? { withdrawalStage: stage, payoutMethod: enumOf(r.payoutMethod, ["CHAIN", "BANK"] as const), ...(r.settledPaymentAmount == null ? {} : { settledPaymentAmount: decimalText(r.settledPaymentAmount, "row.settledPaymentAmount") }) } : {}),
    };
  });
  if (pageNum !== ask.pageNum || strict && d.pageSize !== ask.pageSize
    || records.length !== Math.min(ask.pageSize, Math.max(0, total - (pageNum - 1) * ask.pageSize))
    || new Set(records.map(row => row.sourceId)).size !== records.length) malformed("page");
  return { status: "READY", data: { records, total, pageNum, kind: ask.kind, group: ask.group ?? null, currency: ask.currency, from: range.from ?? null, to: range.to ?? null }, evaluatedAt: g.evaluatedAt };
}

export function fundFlowsRequest(filters: FundFlowsAsk, strict = false) {
  const range = { from: filters.from ? dayStart(filters.from) : undefined, to: filters.to ? dayStart(filters.to, 1) : undefined };
  return {
    search: query({ pageNum: filters.pageNum, pageSize: filters.pageSize, currency: filters.currency, kind: filters.kind, group: filters.group, ...range }),
    parse: (value: unknown) => parseFundFlows(value, filters, range, strict),
  };
}
const bulk = "/support-workbench/bulk";
const customer = (customerId: string) => `/support-workbench/customers/${id(customerId, "customer")}`;
export const supportEnhancements = {
  customerDetail: async (customerId: string, signal?: AbortSignal): Promise<SupportCustomerDetailWithProfile> => {
    const { profile, performance, ...detail } = await supportClient.performanceCustomerDetail(customerId, signal);
    return profile === undefined ? detail : { ...detail, profile: supportProfile({ profile }, profile, performance) };
  },
  profile: (customerId: string, signal?: AbortSignal) => supportRequest(`${customer(customerId)}/360`, value => parseSupportProfile(value), { signal }),
  async performanceProfile(customerId: string, signal?: AbortSignal) {
    const path = `${customer(customerId)}/360`;
    const legacy = () => supportRequest(path, value => parseSupportProfile(value), { signal });
    let response;
    try {
      response = await supportRequest(`${path}?metricVersion=${PERFORMANCE_VERSION}`, value => value, { signal });
    } catch (error) {
      if (!legacyPerformanceSelectorError(error, "SUPPORT_ANALYTICS_QUERY_INVALID", "SUPPORT_METRIC_VERSION_UNSUPPORTED")) throw error;
      return legacy();
    }
    const performance = profilePerformance(response);
    return performance.generation === "LEGACY" ? legacy() : parseSupportProfile(response, performance);
  },
  giftCodes: (customerId: string, pageNum: number, signal?: AbortSignal) => {
    const search = query({ pageNum: supportWireId(pageNum, "pageNum"), pageSize: GIFT_CLAIMS_PAGE_SIZE });
    return supportRequest(`${customer(customerId)}/gift-codes${search}`, value => parseGiftClaims(value, customerId, pageNum), { signal });
  },
  giftCodeAttempts: (customerId: string, signal?: AbortSignal) =>
    supportRequest(`${customer(customerId)}/gift-code-attempts`, value => parseGiftAttempts(value, customerId), { signal }),
  devices: (customerId: string, pageNum: number, signal?: AbortSignal, pageSize = 10) => supportRequest(`${customer(customerId)}/devices${query({ pageNum, pageSize })}`, parseSupportGroup, { signal }),
  flows: (customerId: string, filters: { pageNum: number; pageSize: number; currency?: string; status?: string; from?: string; to?: string }, signal?: AbortSignal) => supportRequest(`${customer(customerId)}/flows${query(filters)}`, parseLegacyFlows, { signal }),
  /** B153 单客户资金概要。null 是旧后端：路由不存在（404 RESOURCE_NOT_FOUND，GlobalExceptionHandler.handleNoResource），页面写「这里暂时看不到资金」，不当成客户范围被收回。 */
  async fundSummary(customerId: string, signal?: AbortSignal): Promise<SupportFundSummary | null> {
    try {
      return await supportRequest(`${customer(customerId)}/fund-summary`, parseFundSummary, { signal });
    } catch (error) {
      if (error instanceof SupportClientError && (error.status === 404 || error.status === 200 && error.apiCode === 404) && error.backendMessage === "RESOURCE_NOT_FOUND") return null;
      throw error;
    }
  },
  /** B153 资金视图记录表（flows 加 kind、group）。from、to 传页面上的日期（业务时区，两头都算），这里换成接口的 [from, to)。 */
  fundFlows: (customerId: string, filters: FundFlowsAsk, signal?: AbortSignal) => {
    const { search, parse } = fundFlowsRequest(filters);
    return supportRequest(`${customer(customerId)}/flows${search}`, parse, { signal });
  },
  skus: (pageNum: number, keyword: string, signal?: AbortSignal, pageSize = 10) => supportRequest(`/support-workbench/skus${query({ pageNum, pageSize, keyword })}`, v => page(v, v => { const r = obj(v, "sku"); return { id: text(r.skuId ?? r.id), name: text(r.name), price: typeof r.price === "number" ? r.price : undefined }; }), { signal }),
  bulkPreview: (input: { filters: BulkFilters; customerIds: string[]; excludedIds: string[]; selectionMode: string }, signal?: AbortSignal) => supportRequest(`${bulk}/preview`, parseBulkPreview, { method: "POST", body: JSON.stringify({ ...input, customerIds: input.customerIds.map(v => supportWireId(v, "customer")), excludedIds: input.excludedIds.map(v => supportWireId(v, "excluded")) }), signal }),
  bulkCandidates: (filters: BulkFilters, pageNum: number, signal?: AbortSignal, pageSize = 10) => supportRequest(`${bulk}/candidates`, v => {
    const result = parseBulkCandidatePage(v);
    if (result.pageNum !== pageNum || result.pageSize !== pageSize) throw new Error("SUPPORT_CANDIDATE_PAGE_INVALID");
    return result;
  }, { method: "POST", body: JSON.stringify({ filters, pageNum: count(pageNum, "pageNum"), pageSize }), signal }),
  bulkCreate: (input: BulkContent, key: string) => supportRequest(bulk, parseBulkJob, json("POST", input, key)),
  bulkJobs: (pageNum: number, signal?: AbortSignal, pageSize = 10) => supportRequest(`${bulk}${query({ pageNum, pageSize })}`, bulkResponse(v => page(v, readBulkJob)), { signal }),
  bulkJob: (batchId: string, signal?: AbortSignal) => supportRequest(`${bulk}/${encodeURIComponent(batchId)}`, parseBulkJob, { signal }),
  bulkRecipients: (batchId: string, pageNum: number, signal?: AbortSignal, pageSize = 10) => supportRequest(`${bulk}/${encodeURIComponent(batchId)}/recipients${query({ pageNum, pageSize })}`, bulkResponse(v => page(v, parseRecipient)), { signal }),
  bulkMutate: (batchId: string, action: "cancel" | "retry", input: { expectedVersion: number; reason: string }, key: string) => supportRequest(`${bulk}/${encodeURIComponent(batchId)}/${action}`, parseBulkJob, json("POST", { ...input, expectedVersion: count(input.expectedVersion, "version") }, key)),
  bulkUpload: (file: File, clientUploadId: string, key: string, signal?: AbortSignal) => { const body = new FormData(); body.set("file", file); body.set("clientUploadId", clientUploadId); return supportRequest(`${bulk}/attachments`, v => { const r = obj(v, "asset"); if (r.status !== "READY") throw new Error("SUPPORT_ASSET_NOT_READY"); return { assetId: text(r.assetId) }; }, { method: "POST", body, headers: { "Idempotency-Key": key }, signal }); },
  randomPreview: (customers: Array<{ id: string; poolVersion: number }>, reason?: string) => supportRequest("/support-agents/assignments/random-preview", parseRandomPreview, { method: "POST", body: JSON.stringify({ customers: customers.map(c => ({ id: supportWireId(c.id, "id"), poolVersion: count(c.poolVersion, "poolVersion") })), reason }) }),
  randomConfirm: (input: { previewId: string; expectedRulesVersion: number; reason: string }, key: string) => supportRequest("/support-agents/assignments/random", parseRandomResult, json("POST", input, key)),
};
