import { guardedFetch, formatAdminApiError } from "@/lib/admin/error-messages";
import { adminAuthLifecycleEpoch, AdminAuthEpochChangedError } from "@/lib/admin/auth-lifecycle";
import { isAdminAuthFailure } from "@/lib/admin/auth-session";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { isIdempotencyOutcomeOpen, outcomeStaysUnknown } from "@/lib/admin/outcome-classification";
import { createA2CommandKey } from "@/lib/admin/a2-client";
import { createPendingMutationStore } from "@/lib/admin/pending-mutation-store";
import {
  normalizePurchasePaymentRefundTxid, parsePurchasePaymentPolicy, parsePurchasePaymentPage,
  parsePurchasePaymentRecord, purchaseMoney, purchasePaymentMethods, validPurchasePaymentRefundLogIndex,
  type PurchasePaymentChannelInput, type PurchasePaymentMethod, type PurchasePaymentRefundCloseoutInput,
  type PurchasePaymentRefundCloseoutRecord,
} from "@/lib/admin/purchase-payment-contract";
import { d1RetryQueryBlock, fundCommandOrigin, type FundCommandRecord } from "@/lib/admin/fund-command-investigation";
import { purchasePaymentChangesTrc20, TRC20_CLOSED } from "./trc20-closed";
import { appendAdvisorOrderFilters, type AdvisorOrderFilters } from "./advisor-order-filters";
import type { CustomerListQuery } from "./customer-phone";

const base = "/api/admin/finance";
/** reasonCode 是后端给的拒绝原因码；只有带原因码的 4xx 才算后端明确拒绝（OP-153）。 */
export class PurchasePaymentApiError extends Error { constructor(message: string, readonly status: number, readonly unknownOutcome = false, readonly reasonCode?: string) { super(message); this.name = "PurchasePaymentApiError"; } }
export class PurchasePaymentOutcomeUnknownError extends PurchasePaymentApiError { constructor(message: string, status: number, reasonCode?: string) { super(message, status, true, reasonCode); this.name = "PurchasePaymentOutcomeUnknownError"; } }
async function request(path: string, method = "GET", body?: unknown, key?: string, refundCloseout = false, signal?: AbortSignal): Promise<unknown> {
  const epoch = adminAuthLifecycleEpoch();
  let response: Response;
  const timeout = AbortSignal.timeout(25_000);
  try { response = await guardedFetch(`${base}${path}`, { method, cache: "no-store", signal: signal ? AbortSignal.any([signal, timeout]) : timeout, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json", "Idempotency-Key": key! }, body: JSON.stringify(body) }) }); }
  catch { throw body === undefined ? new PurchasePaymentApiError("订单付款服务暂时无法连接，请重新加载。", 0) : new PurchasePaymentOutcomeUnknownError("操作结果未知，请保留原请求并核对，不能重新提交。", 0); }
  if (epoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
  const raw = await response.json().catch(() => null);
  if (epoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
  if (method !== "GET" && response.status !== 401 && isAdminAuthFailure(response.status, raw?.message)) useAdminAuth.getState().signOut();
  const reportedUnknown = response.headers.get("X-Nexion-Upstream-Outcome") === "unknown";
  if (!response.ok || raw?.code !== 0 || raw?.data == null || refundCloseout && reportedUnknown) {
    const reasonCode = typeof raw?.message === "string" ? raw.message : undefined;
    const undecidedRefund = refundCloseout && (
      !Number.isInteger(raw?.code) || raw.code < 400 || raw.code >= 500 || !response.ok && raw.code !== response.status
      || !reasonCode || !/^[A-Z][A-Z0-9_]+$/.test(reasonCode)
      || isIdempotencyOutcomeOpen(reasonCode) || reasonCode === "IDEMPOTENCY_KEY_PAYLOAD_MISMATCH"
    );
    const unknown = body !== undefined && (reportedUnknown || outcomeStaysUnknown(response.status, raw?.code)
      || reasonCode === "IDEMPOTENCY_REQUEST_IN_PROGRESS" || reasonCode === "IDEMPOTENCY_RESULT_UNKNOWN" || undecidedRefund);
    if (unknown) {
      const detail = refundCloseout && reasonCode === "PURCHASE_PAYMENT_REFUND_PROOF_UNAVAILABLE" ? formatAdminApiError(reasonCode, "") : "";
      throw new PurchasePaymentOutcomeUnknownError(`${detail}操作结果未知，请保留原请求并核对，不能重新提交。`, response.status, refundCloseout ? reasonCode : undefined);
    }
    throw new PurchasePaymentApiError(formatAdminApiError(raw?.message, "订单付款请求未完成，请重新加载后核对。"), response.status, false, reasonCode);
  }
  return raw.data;
}
const readPayment = (path: string, signal?: AbortSignal) => request(path, "GET", undefined, undefined, false, signal);
export const fetchPurchasePaymentPolicy = async (signal?: AbortSignal) => parsePurchasePaymentPolicy(await readPayment("/purchase-payment-policy", signal));
export const fetchPurchasePaymentRecord = async (intentNo: string, signal?: AbortSignal) => parsePurchasePaymentRecord(await readPayment(`/purchase-payment-records/${encodeURIComponent(intentNo)}`, signal), intentNo);
export async function fetchPurchasePaymentRecords(
  query: { status: string; paymentMethod: string; pageNum: number; pageSize: number } & AdvisorOrderFilters & CustomerListQuery,
  signal?: AbortSignal,
) {
  const { createdFrom, createdTo, supportAdminId, customer, userId, ...legacyQuery } = query;
  const params = new URLSearchParams(Object.entries(legacyQuery).map(([key, value]) => [key, String(value)]));
  if (customer) params.set("customer", customer);
  if (userId) params.set("userId", userId);
  appendAdvisorOrderFilters(params, { createdFrom, createdTo, supportAdminId });
  return parsePurchasePaymentPage(await readPayment(`/purchase-payment-records?${params}`, signal));
}
export type PendingPurchasePayment = FundCommandRecord & {
  owner: number; scope: string; path: string; method: "PATCH" | "POST"; body: Record<string, unknown>;
  refundPaymentMethod?: PurchasePaymentMethod;
  walletRefundAmount?: string;
};
const commands = createPendingMutationStore<PendingPurchasePayment>({ storageKey: "nexion-admin-purchase-payment-commands-v1", retainExpiredRecords: true,
  isValidRecord: row => Number.isSafeInteger(row.owner) && typeof row.scope === "string" && typeof row.path === "string" && ["PATCH", "POST"].includes(row.method) && !!row.body });
export const pendingPurchasePayments = (owner: number) => commands.list().filter(row => row.owner === owner);
export const purchasePaymentRetryDeadline = (row: PendingPurchasePayment) => Math.min(row.expiresAt, row.createdAt + 600_000);
export function canRetryPurchasePayment(row: PendingPurchasePayment) { return Date.now() >= row.createdAt && Date.now() < purchasePaymentRetryDeadline(row); }

const refundCloseoutPath = (intentNo: string) => `/purchase-payment-records/${encodeURIComponent(intentNo)}/refund-closeout`;
const isRefundCloseout = (row: PendingPurchasePayment) => row.path === refundCloseoutPath(row.scope);

function parseRefundCloseoutResult(raw: unknown, row: PendingPurchasePayment): PurchasePaymentRefundCloseoutRecord {
  const record = parsePurchasePaymentRecord(raw, row.scope);
  const receipt = record.refundReceipt;
  const { expectedVersion, reason, refundTxid, refundLogIndex } = row.body;
  if (record.refundStatus !== "REFUNDED" || !receipt || record.fulfilmentStatus !== "NOT_DELIVERED" || record.receipt != null
    || record.status !== "MANUAL_REVIEW" || record.reason !== "PAYMENT_REFUNDED_REVIEW"
    || record.paymentMethod !== row.refundPaymentMethod || typeof expectedVersion !== "number"
    || record.version !== expectedVersion + 1 || receipt.adminId !== String(row.owner) || receipt.reason !== reason) {
    throw new Error("退款结案回执与原请求不一致。");
  }
  // D1-E: B240 — the receipt parser verifies the wallet amount against the returned quote.
  // Match that quote to the amount confirmed before the original POST, including on replay.
  if (row.walletRefundAmount !== undefined) {
    if (receipt.channel !== "WALLET" || purchaseMoney(record.totalUsdt) !== purchaseMoney(row.walletRefundAmount)) {
      throw new Error("退款结案回执与原请求不一致。");
    }
  } else if (record.paymentMethod === "HDPAY_BANK"
    ? receipt.channel !== "HDPAY" || receipt.providerOrderId !== record.providerReference || receipt.amount.split(".")[0] !== record.amountVnd
    : receipt.channel !== "CREGIS" || receipt.txid !== refundTxid || receipt.logIndex !== refundLogIndex) {
    throw new Error("退款结案回执与原付款渠道的凭据不一致。");
  }
  return record as PurchasePaymentRefundCloseoutRecord;
}

async function execute(row: PendingPurchasePayment, retry: boolean) {
  const session = useAdminAuth.getState().session;
  const authority = row.scope === "policy" ? "finance_d1_fx_manage" : "finance_d1_bank_reconcile";
  if (session?.adminId !== row.owner || !session.authorities.includes(authority) && !["superadmin", "super"].includes(session.role)) throw new Error("登录身份或权限已变化，请重新打开页面。");
  if (retry && !canRetryPurchasePayment(row)) throw new Error("已超过可重试时间，请到「操作记录」核对，不能再次提交。");
  if (retry && row.scope === "policy" && purchasePaymentChangesTrc20(row.body)) throw new Error(TRC20_CLOSED);
  const refundCloseout = isRefundCloseout(row);
  try {
    const raw = await request(row.path, row.method, row.body, row.commandKey, refundCloseout);
    let result;
    // 写成功了但响应读不懂：可能已经执行，按结果未确认保留原命令（OP-91）。
    try {
      if (row.scope === "policy") result = parsePurchasePaymentPolicy(raw);
      else if (refundCloseout) result = parseRefundCloseoutResult(raw, row);
      else result = parsePurchasePaymentRecord(raw, row.scope);
    }
    catch { throw new PurchasePaymentOutcomeUnknownError("已提交，但返回的结果读不懂，结果未知；请保留原请求并核对。", 200); }
    commands.forget(row.fingerprint, row.commandKey);
    return result;
  } catch (failure) {
    if (!retry && failure instanceof PurchasePaymentApiError && !failure.unknownOutcome) commands.forget(row.fingerprint, row.commandKey);
    throw failure;
  }
}
async function submit(owner: number, scope: string, path: string, method: "PATCH" | "POST", body: Record<string, unknown>, refundPaymentMethod?: PurchasePaymentMethod, walletRefundAmount?: string) {
  const session = useAdminAuth.getState().session, authority = scope === "policy" ? "finance_d1_fx_manage" : "finance_d1_bank_reconcile";
  if (session?.adminId !== owner || !session.authorities.includes(authority) && !["superadmin", "super"].includes(session.role)) throw new Error("登录身份或权限已变化，请重新打开页面。");
  if (pendingPurchasePayments(owner).some(row => row.scope === scope)) throw new Error("上一次操作还没确认结果，请先查看最新结果，确认后再提交。");
  const key = createA2CommandKey("purchase-payment"), fingerprint = `${owner}|${scope}`;
  commands.remember(fingerprint, key, { owner, scope, path, method, body,
    ...(refundPaymentMethod ? { refundPaymentMethod } : {}),
    ...(walletRefundAmount === undefined ? {} : { walletRefundAmount }),
    commandOrigin: scope === "policy" ? fundCommandOrigin(method, `${base}${path}`, "finance_d1_read") : undefined });
  if (!commands.isDurablyStored(fingerprint, key)) { commands.forget(fingerprint, key); throw new Error("浏览器无法保存这次操作的记录，未提交。请允许浏览器存储后重试。"); }
  return execute(commands.list().find(row => row.commandKey === key)!, false);
}
export const updatePurchasePaymentPolicy = (owner: number, expectedVersion: number, channels: PurchasePaymentChannelInput[], reason: string) => submit(owner, "policy", "/purchase-payment-policy", "PATCH", { expectedVersion, channels, reason });
export const revalidatePurchasePayment = (owner: number, intentNo: string, expectedVersion: number, reason: string) => submit(owner, intentNo, `/purchase-payment-records/${encodeURIComponent(intentNo)}/revalidate-deliver`, "POST", { expectedVersion, reason });

export async function closeoutPurchasePaymentRefund(owner: number, intentNo: string, expectedVersion: number, reason: string,
  input: PurchasePaymentRefundCloseoutInput): Promise<PurchasePaymentRefundCloseoutRecord> {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(intentNo) || intentNo === "policy") throw new Error("付款单号无效，请刷新详情后再试。");
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) throw new Error(formatAdminApiError("PURCHASE_PAYMENT_REFUND_VERSION_REQUIRED", ""));
  const trimmedReason = reason.trim();
  if (trimmedReason.length < 10 || trimmedReason.length > 300) throw new Error("退款结案理由须为 10–300 个字符。");
  const { paymentMethod } = input;
  if (!purchasePaymentMethods.includes(paymentMethod)) throw new Error("付款渠道无效，请刷新详情后再试。");
  const body: Record<string, unknown> = { expectedVersion, reason: trimmedReason };
  if (input.refundMethod === "WALLET") {
    return submit(owner, intentNo, refundCloseoutPath(intentNo), "POST", body, paymentMethod, input.totalUsdt) as Promise<PurchasePaymentRefundCloseoutRecord>;
  }
  if (paymentMethod !== "HDPAY_BANK") {
    const refundTxid = normalizePurchasePaymentRefundTxid(input.refundTxid, paymentMethod);
    if (!refundTxid || !validPurchasePaymentRefundLogIndex(input.refundLogIndex)) {
      throw new Error(formatAdminApiError("PURCHASE_PAYMENT_REFUND_TRANSFER_REQUIRED", ""));
    }
    body.refundTxid = refundTxid;
    body.refundLogIndex = input.refundLogIndex;
  }
  return submit(owner, intentNo, refundCloseoutPath(intentNo), "POST", body, paymentMethod) as Promise<PurchasePaymentRefundCloseoutRecord>;
}

export async function retryPurchasePayment(row: PendingPurchasePayment, missingCommandKey?: string) {
  const queryBlock = d1RetryQueryBlock(row, missingCommandKey);
  if (queryBlock) throw new Error(queryBlock);
  if (!isRefundCloseout(row)) return execute(row, true);
  const original = pendingPurchasePayments(row.owner).find(saved => saved.fingerprint === row.fingerprint && saved.commandKey === row.commandKey && isRefundCloseout(saved));
  if (!original) throw new Error("没有找到原退款结案请求，请刷新后核对。");
  return execute(original, true);
}
/** 重试被明确拒绝、人核实过原操作后，只放开本页的锁，不发请求（OP-153）。 */
export const releasePurchasePayment = (row: PendingPurchasePayment) => commands.forget(row.fingerprint, row.commandKey);
