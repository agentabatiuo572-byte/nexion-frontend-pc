import { adminIdentityFromOptionalParts, parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import { parseE4OrderPage, validateE4OrderIdentity, type E4OrderIdentity } from "@/lib/admin/e456-overview-contract";
import { operatorSkuLabel } from "@/lib/admin/e-operator-display";
import { parseE4MoneyJson, readE4Money } from "./e4-refund-amount";
import { appendAdvisorOrderFilters, type AdvisorOrderFilters } from "./advisor-order-filters";
import { parseCustomerPhoneFields, type CustomerListQuery, type CustomerPhoneFields } from "./customer-phone";

export interface E4PendingApproval {
  action: string | null;
  submittedBy: string | null;
  submittedByIdentity?: AdminIdentity | null;
  submittedAt: string | null;
}

export interface E4Order extends E4OrderIdentity, CustomerPhoneFields {
  supportAdvisorIdentity?: AdminIdentity | null;
  id: string;
  user: string;
  sku: string;
  amt: string | null;
  refundAmountUsdt: string | null;
  state: string;
  dc: string;
  age: string;
  orderedAt: string;
  pendingApproval?: E4PendingApproval | null;
  robot?: boolean;
}

interface ApiResult<T> {
  code: number;
  message?: string;
  data?: T;
}

interface PageResult<T> {
  total?: number | string | null;
  pageNum?: number | string | null;
  pageSize?: number | string | null;
  records?: T[] | null;
}

interface BackendOrder extends E4OrderIdentity, CustomerPhoneFields {
  supportAdvisorAlias?: unknown;
  orderNo: string;
  userNo: string;
  skuId?: string | null;
  skuName?: string | null;
  skuSource?: "ORDER_ITEM" | "PRODUCT_CATALOG" | "UNAVAILABLE" | string | null;
  amount?: number | string | null;
  refundAmountUsdt?: string | null;
  state?: string | null;
  dcLocation?: string | null;
  ageText?: string | null;
  orderedAt?: string | null;
  updatedAt?: string | null;
  pendingApproval?: E4PendingApproval | null;
  robot?: boolean | null;
}

export interface E4OrderQuery extends AdvisorOrderFilters, CustomerListQuery {
  state?: string;
  keyword?: string;
  includeRobots?: boolean;
  pageNum?: number;
  pageSize?: number;
}

export interface E4OrderPage {
  total: number;
  pageNum: number;
  pageSize: number;
  records: E4Order[];
}

export interface E4OrderHistory {
  fromState: string;
  toState: string;
  reason: string;
  operator: string;
  operatorIdentity?: AdminIdentity | null;
  createdAt: string;
}

export interface E4OrderFunding {
  source: string;
  bizNo: string;
  status: string;
  direction: string;
  amount: number;
  occurredAt: string;
}

export interface E4OrderDevice {
  deviceId: number;
  deviceInstanceNo: string | null;
  dcLocation?: string | null;
  kind: "PURCHASE" | "PROMOTION_GIFT";
  sourceChannel: string | null;
  status: string | null;
  ownershipStatus: string | null;
}

export interface E4TaskEarnings {
  taskCount: number;
  usdtAmount: number;
  uvtAmount: number;
}

export interface E4RefundImpact {
  scope: "ORDINARY_PURCHASE";
  asOf: string;
  completedPending: E4TaskEarnings | null;
  unfinishedTaskCount: number | null;
  stoppedTaskCount: number;
  creditedRetained: E4TaskEarnings;
  runtimeComplete: boolean;
  runtimeUnavailableReason: string | null;
}

/** Ledger references may be claim-based (trial conversion), not the order number. */
export function e4FundingLedgerHref(item: E4OrderFunding): string | null {
  return item.source === "D4_LEDGER" && item.bizNo.trim()
    ? `/finance/ledger?bizNo=${encodeURIComponent(item.bizNo)}` : null;
}

export interface E4OrderDetail {
  robot?: boolean;
  order: E4Order;
  refundReason: string | null;
  pendingApproval?: E4PendingApproval | null;
  userId: number;
  quantity: number;
  orderType: string;
  subtotalUsdt: number;
  discountUsdt: number;
  paymentNo?: string | null;
  paymentMethod: string;
  paymentStatus: string;
  orderStatus: string;
  activationStatus: string;
  deviceId?: number | null;
  deviceInstanceNo?: string | null;
  deviceActivatedAt?: string | null;
  devices?: E4OrderDevice[] | null;
  history: E4OrderHistory[];
  funding: E4OrderFunding[];
  coverageCurrent?: number | null;
  coverageRedline?: number | null;
  coverageProjected?: number | null;
  refundAllowed: boolean;
  refundChannels: string[];
  refundImpact: E4RefundImpact | null;
}

interface BackendOrderDetail extends Omit<E4OrderDetail, "order" | "funding" | "refundImpact" | "refundReason"> {
  order: BackendOrder;
  funding?: Array<Omit<E4OrderFunding, "amount"> & { amount?: number | string | null }>;
  refundImpact?: unknown;
}

/** User-visible refund reasons (backend OrderRefundReason); the App shows the matching localized label. */
export const E4_REFUND_REASONS = ["USER_REQUEST", "DUPLICATE_PAYMENT", "DELIVERY_UNAVAILABLE", "ORDER_EXCEPTION", "OTHER"] as const;
export const E4_REFUND_REASON_LABELS: Record<(typeof E4_REFUND_REASONS)[number], string> = {
  USER_REQUEST: "用户申请退款",
  DUPLICATE_PAYMENT: "重复支付",
  DELIVERY_UNAVAILABLE: "设备无法交付",
  ORDER_EXCEPTION: "订单异常",
  OTHER: "其他原因",
};

/**
 * User-visible close reasons an operator chooses per target state (backend OrderCloseReason).
 * Expired and chargeback have a single reason the backend records on its own.
 */
export const E4_CLOSE_REASONS: Record<string, readonly string[]> = {
  cancelled: ["ORDER_EXCEPTION", "DELIVERY_UNAVAILABLE", "OTHER"],
  payment_failed: ["PAYMENT_NOT_RECEIVED", "PAYMENT_AMOUNT_MISMATCH", "ORDER_EXCEPTION", "OTHER"],
  provisioning_failed: ["DELIVERY_UNAVAILABLE", "ORDER_EXCEPTION", "OTHER"],
};
export const E4_CLOSE_REASON_LABELS: Record<string, string> = {
  PAYMENT_NOT_RECEIVED: "未收到付款",
  PAYMENT_AMOUNT_MISMATCH: "付款金额不符",
  DELIVERY_UNAVAILABLE: "设备无法交付",
  ORDER_EXCEPTION: "订单异常",
  OTHER: "其他原因",
};

let requestSeq = 0;

function idempotencyKey(prefix: string) {
  requestSeq = (requestSeq + 1) % 1_000_000;
  return `${prefix}-${Date.now()}-${requestSeq}`;
}

function toNumber(value: number | string | null | undefined, fallback = 0) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function normalizeState(value: string | null | undefined) {
  return value?.trim().toLowerCase() || "placed";
}

async function e4Request<T>(path: string, init?: RequestInit & { idempotencyPrefix?: string }) {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (init?.idempotencyPrefix) {
    headers.set("Idempotency-Key", idempotencyKey(init.idempotencyPrefix));
  }

  const response = await guardedFetch(`/api/admin/devices${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  const result = (await response.text().then(parseE4MoneyJson).catch(() => null)) as ApiResult<T> | null;

  if (!response.ok || !result || result.code !== 0) {
    throw new Error(formatAdminApiError(result?.message, `E4_REQUEST_FAILED_${response.status}`, init?.method && init.method !== "GET" ? "write" : "read"));
  }

  return result.data as T;
}

function queryString(query: E4OrderQuery) {
  const params = new URLSearchParams();
  if (query.state && query.state !== "all") params.set("state", query.state);
  if (query.keyword?.trim()) params.set("keyword", query.keyword.trim());
  if (query.customer) params.set("customer", query.customer);
  if (query.userId) params.set("userId", query.userId);
  if (query.includeRobots !== undefined) params.set("includeRobots", String(query.includeRobots));
  params.set("pageNum", String(query.pageNum ?? 1));
  params.set("pageSize", String(query.pageSize ?? 10));
  appendAdvisorOrderFilters(params, query);
  const raw = params.toString();
  return raw ? `?${raw}` : "";
}

function fromApproval(approval: E4PendingApproval | null | undefined) {
  return approval == null ? approval : { ...approval, submittedByIdentity: parseAdminIdentity(approval.submittedByIdentity) };
}

function fromOrder(order: BackendOrder): E4Order {
  return {
    id: order.orderNo,
    user: order.userNo,
    ...parseCustomerPhoneFields(order),
    nickname: order.nickname,
    supportAdvisorName: order.supportAdvisorName,
    supportAdvisorAccount: order.supportAdvisorAccount,
    supportAdvisorIdentity: adminIdentityFromOptionalParts(order.supportAdvisorName, order.supportAdvisorAccount, order.supportAdvisorAlias),
    sku: operatorSkuLabel(order).replace(/×(\d+)/gu, " × $1"),
    amt: readE4Money(order.amount),
    refundAmountUsdt: readE4Money(order.refundAmountUsdt),
    state: normalizeState(order.state),
    dc: order.dcLocation?.trim() || "—",
    age: order.ageText?.trim() || "—",
    orderedAt: order.orderedAt ?? "",
    pendingApproval: fromApproval(order.pendingApproval),
    robot: order.robot === true,
  };
}

export async function fetchE4OrderPage(query: E4OrderQuery = {}, signal?: AbortSignal): Promise<E4OrderPage> {
  const page = parseE4OrderPage<PageResult<BackendOrder>>(
    await e4Request<unknown>(`/orders${queryString(query)}`, { signal }),
  );
  return {
    total: toNumber(page.total),
    pageNum: toNumber(page.pageNum, query.pageNum ?? 1),
    pageSize: toNumber(page.pageSize, query.pageSize ?? 10),
    records: (page.records ?? []).map(fromOrder),
  };
}

/** 接口的 state 只收一个值。看整组时按状态分别取到当前页为止，按下单时间合并后切出这一页，总数相加（ST-68）。 */
export async function fetchE4OrderGroupPage(
  states: readonly string[],
  query: Required<Pick<E4OrderQuery, "pageNum" | "pageSize" | "keyword">> & Pick<E4OrderQuery, "includeRobots"> & AdvisorOrderFilters & CustomerListQuery,
  signal?: AbortSignal,
): Promise<E4OrderPage> {
  const needed = query.pageNum * query.pageSize;
  const parts = await Promise.all(states.map(async (state) => {
    const records: E4Order[] = [];
    for (let pageNum = 1; ; pageNum += 1) {
      signal?.throwIfAborted();
      const result = await fetchE4OrderPage({ ...query, state, pageNum, pageSize: Math.min(needed, 100) }, signal);
      records.push(...result.records);
      if (result.records.length === 0 || records.length >= Math.min(needed, result.total)) return { total: result.total, records };
    }
  }));
  const merged = parts.flatMap((part) => part.records).sort((left, right) => right.orderedAt.localeCompare(left.orderedAt));
  return {
    total: parts.reduce((sum, part) => sum + part.total, 0),
    pageNum: query.pageNum,
    pageSize: query.pageSize,
    records: merged.slice(needed - query.pageSize, needed),
  };
}

export async function fetchE4Orders(query: E4OrderQuery = {}) {
  const page = await fetchE4OrderPage(query);
  return page.records;
}

export async function fetchE4OrderDetail(orderId: string, signal?: AbortSignal): Promise<E4OrderDetail> {
  const detail = await e4Request<BackendOrderDetail>(`/orders/${encodeURIComponent(orderId)}`, { signal });
  validateE4OrderIdentity(detail.order, "E4_ORDER_DETAIL_CONTRACT_INVALID");
  // 成功响应中的运行态也可能未知，不能用金额解析的旧默认值 0 掩盖它。
  let refundImpact: E4RefundImpact | null = null;
  if (detail.refundImpact != null) {
    const invalid = () => { throw new Error("退款任务影响数据不完整，请重试。"); };
    const object = (value: unknown): Record<string, unknown> => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
      return value as Record<string, unknown>;
    };
    const number = (value: unknown, integer = false): number => {
      const result = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
      if (!Number.isFinite(result) || result < 0 || integer && !Number.isSafeInteger(result)) return invalid();
      return result;
    };
    const earnings = (value: unknown): E4TaskEarnings => {
      const row = object(value);
      return { taskCount: number(row.taskCount, true), usdtAmount: number(row.usdtAmount), uvtAmount: number(row.uvtAmount) };
    };
    const row = object(detail.refundImpact);
    if (row.scope !== "ORDINARY_PURCHASE" || typeof row.asOf !== "string" || !row.asOf
      || typeof row.runtimeComplete !== "boolean" || row.runtimeUnavailableReason != null && typeof row.runtimeUnavailableReason !== "string") invalid();
    refundImpact = {
      scope: "ORDINARY_PURCHASE", asOf: row.asOf as string, runtimeComplete: row.runtimeComplete as boolean,
      runtimeUnavailableReason: row.runtimeUnavailableReason as string | null ?? null,
      completedPending: row.completedPending == null ? null : earnings(row.completedPending),
      unfinishedTaskCount: row.unfinishedTaskCount == null ? null : number(row.unfinishedTaskCount, true),
      stoppedTaskCount: number(row.stoppedTaskCount, true), creditedRetained: earnings(row.creditedRetained),
    };
  }
  const isRobot = detail.robot === true || detail.order?.robot === true;
  return {
    ...detail,
    robot: isRobot,
    order: { ...fromOrder(detail.order), robot: isRobot },
    refundReason: detail.history?.findLast(row => row.toState.toLowerCase() === "refunded")?.reason ?? null,
    userId: toNumber(detail.userId),
    quantity: toNumber(detail.quantity, 1),
    subtotalUsdt: toNumber(detail.subtotalUsdt),
    discountUsdt: toNumber(detail.discountUsdt),
    coverageCurrent: detail.coverageCurrent == null ? null : toNumber(detail.coverageCurrent),
    coverageRedline: detail.coverageRedline == null ? null : toNumber(detail.coverageRedline),
    coverageProjected: detail.coverageProjected == null ? null : toNumber(detail.coverageProjected),
    pendingApproval: fromApproval(detail.pendingApproval),
    history: (detail.history ?? []).map(row => ({ ...row, operatorIdentity: parseAdminIdentity(row.operatorIdentity) })),
    funding: (detail.funding ?? []).map((row) => ({ ...row, amount: toNumber(row.amount) })),
    refundChannels: detail.refundChannels ?? [],
    refundImpact,
  };
}

export async function cancelE4Order(orderId: string, reason: string, operator: string) {
  const saved = await e4Request<BackendOrder>(`/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: "PATCH",
    body: JSON.stringify({ reason, operator }),
    idempotencyPrefix: "e4-order-cancel",
  });
  return fromOrder(saved);
}

export async function terminalE4Order(orderId: string, terminalState: string, reason: string, operator: string) {
  const saved = await e4Request<BackendOrder>(`/orders/${encodeURIComponent(orderId)}/terminal`, {
    method: "PATCH",
    body: JSON.stringify({ terminalState, reason, operator }),
    idempotencyPrefix: "e4-order-terminal",
  });
  return fromOrder(saved);
}

export async function updateE4OrderState(orderId: string, state: string, reason: string, operator: string) {
  const saved = await e4Request<BackendOrder>(`/orders/${encodeURIComponent(orderId)}/state`, {
    method: "PATCH",
    body: JSON.stringify({ state, reason, operator }),
    idempotencyPrefix: "e4-order-state",
  });
  return fromOrder(saved);
}
