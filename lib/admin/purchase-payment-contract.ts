import { parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { parseD1UserIdentity, type D1UserIdentity } from "./d1-user-identity";
import { depositPolicyUnits } from "./cregis-deposit-policy";

export const purchasePaymentMethods = ["HDPAY_BANK", "CREGIS_USDT_BSC", "CREGIS_USDT_ERC20", "CREGIS_USDT_TRC20"] as const;
export type PurchasePaymentMethod = typeof purchasePaymentMethods[number];
export const purchasePaymentStates = ["CREATING", "SUBMIT_UNKNOWN", "AWAITING_PAYMENT", "FUNDS_CONFIRMED", "DELIVERED", "MANUAL_REVIEW", "EXPIRED"] as const;
export type PurchasePaymentState = typeof purchasePaymentStates[number];
export type PurchasePaymentChannelInput = { paymentMethod: PurchasePaymentMethod; channelFeeRatePct: string; channelFeeFixed: string; networkConfirmFeeUsdt: string; minTopupPrincipal: string };
export type PurchasePaymentChannel = { paymentMethod: PurchasePaymentMethod; configured: boolean; channelFeeRatePct: string | null; channelFeeFixed: string | null; networkConfirmFeeUsdt: string | null; minTopupPrincipal: string };
export type PurchasePaymentConstraints = { ratePct: { min: string; max: string; scale: 2 }; feeUsdt: { min: string; max: string; scale: 2 }; minTopupPrincipal: { min: string; max: string; integer: true } };
export type PurchasePaymentPolicy = { version: number; channels: PurchasePaymentChannel[]; constraints?: PurchasePaymentConstraints };
export type PurchasePaymentArrival = { txid: string; log_index: number; amount: string; block_number: number; block_hash: string; confirmations: number; status: string };
type PurchasePaymentUsdtMethod = Exclude<PurchasePaymentMethod, "HDPAY_BANK">;
const refundChainIds = { CREGIS_USDT_BSC: "2510", CREGIS_USDT_ERC20: "60", CREGIS_USDT_TRC20: "195" } as const;
export type PurchasePaymentRefundCloseoutInput =
  // D1-E: B240 — keep the confirmed amount locally for receipt verification.
  | { paymentMethod: "HDPAY_BANK"; refundMethod: "WALLET"; totalUsdt: string }
  | { paymentMethod: "HDPAY_BANK"; refundMethod?: never; refundTxid?: never; refundLogIndex?: never }
  | { paymentMethod: PurchasePaymentUsdtMethod; refundMethod?: never; refundTxid: string; refundLogIndex: number };

type RefundReceiptDetails = { amount: string; closedAt: string; reason: string; adminId: string; adminIdentity?: AdminIdentity | null };
export type PurchasePaymentRefundReceipt = RefundReceiptDetails & (
  | { channel: "HDPAY"; currency: "VND"; providerOrderId: string; providerStatus: 4 }
  | { channel: "CREGIS"; currency: "USDT"; chainId: typeof refundChainIds[PurchasePaymentUsdtMethod];
    txid: string; logIndex: number; blockNumber: number; blockHash: string;
    fromAddress: string; toAddress: string; arrivalTxid: string; arrivalLogIndex: number }
  // D1-E: B240：AllPay 银行卡单退到用户 App 余额的回执，billNo 是这笔退回在用户钱包里的账单号。
  | { channel: "WALLET"; currency: "USDT"; billNo: string }
);
export type PurchasePaymentRecord = D1UserIdentity & {
  intentNo: string; userId: string; kind: string; paymentMethod: PurchasePaymentMethod; status: PurchasePaymentState;
  subtotalUsdt: string; channelFeeUsdt: string; networkConfirmFeeUsdt: string; totalUsdt: string;
  feePolicyVersion?: number | null; version?: number | null; reason: string | null; createdAt: string; updatedAt: string;
  providerReference?: string | null; providerActualFeeUsdt?: string | null; receipt?: Record<string, unknown> | null;
  bankProvider?: "ALLPAY";
  bankCallback?: unknown; // D1-E: B240 — old AllPay responses include the signed payment evidence.
  businessAmountUsdt?: string; roundingAdjustmentUsdt?: string; amountVnd?: string | null; fxRateVndPerUsdt?: string | null;
  fulfilmentStatus?: "NOT_DELIVERED" | "DELIVERED"; arrivals?: PurchasePaymentArrival[];
  refundStatus?: "REFUNDED" | null; refundReceipt?: PurchasePaymentRefundReceipt | null;
  refundCloseoutEligible?: boolean;
  /** B240：可结案时怎么结。WALLET 退到用户 App 余额，EXTERNAL_PROOF 登记外部退款凭证，不可结案为 null。 */
  refundMethod?: "WALLET" | "EXTERNAL_PROOF" | null;
  /** B240 补充：本来能退到余额的 AllPay 单，因付款用户或其余额账户不可用而不能结案时的原因码。 */
  refundCloseoutBlockedReason?: PurchasePaymentWalletBlock | null;
};
export const purchasePaymentWalletBlocks = ["PURCHASE_PAYMENT_REFUND_OWNER_UNAVAILABLE", "PURCHASE_PAYMENT_REFUND_WALLET_UNAVAILABLE"] as const;
export type PurchasePaymentWalletBlock = typeof purchasePaymentWalletBlocks[number];
export type PurchasePaymentRefundCloseoutRecord = PurchasePaymentRecord & {
  status: "MANUAL_REVIEW"; reason: "PAYMENT_REFUNDED_REVIEW"; version: number;
  fulfilmentStatus: "NOT_DELIVERED"; receipt?: null;
  refundStatus: "REFUNDED"; refundReceipt: PurchasePaymentRefundReceipt;
};
export type PurchasePaymentPage = { items: PurchasePaymentRecord[]; total: number; pageNum: number; pageSize: number };
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const integer = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const optionalText = (value: unknown) => value === null || typeof value === "string";
export const purchasePaymentDecimal = (value: unknown): value is string => typeof value === "string" && /^(0|[1-9]\d*)(\.\d{1,2})?$/.test(value);
export const purchaseTopupMinimum = (value: unknown): value is string => typeof value === "string" && /^[1-9]\d*$/.test(value);
const exactAmount = (value: unknown): value is string => typeof value === "string" && /^(0|[1-9]\d*)(\.\d{1,18})?$/.test(value);
const trimAmount = (value: string) => value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value;
export function normalizePurchasePaymentRefundTxid(value: unknown, paymentMethod: PurchasePaymentUsdtMethod): string | undefined {
  const txid = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (paymentMethod === "CREGIS_USDT_TRC20") return /^[0-9a-f]{64}$/.test(txid) ? txid : undefined;
  return /^(0x)?[0-9a-f]{64}$/.test(txid) ? `0x${txid.replace(/^0x/, "")}` : undefined;
}
// Jackson 接口只接受非负 Java Integer，0 是合法日志索引。
export const validPurchasePaymentRefundLogIndex = (value: unknown): value is number => integer(value) && value <= 2_147_483_647;

function validRefundReceipt(raw: unknown, paymentMethod: PurchasePaymentMethod, bankProvider: unknown, totalUsdt: string): raw is PurchasePaymentRefundReceipt {
  if (!object(raw) || !text(raw.closedAt) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/.test(raw.closedAt)
    || !Number.isFinite(Date.parse(raw.closedAt))
    || !text(raw.reason) || raw.reason.length < 10 || raw.reason.length > 300
    || !text(raw.adminId) || !/^[1-9]\d*$/.test(raw.adminId)) return false;
  // D1-E: B240：金额是付款时锁定的 USDT，只有 AllPay 银行卡付款会退到 App 余额。
  if (raw.channel === "WALLET") return paymentMethod === "HDPAY_BANK" && bankProvider === "ALLPAY"
    && raw.currency === "USDT" && exactAmount(raw.amount) && /[1-9]/.test(raw.amount)
    && trimAmount(raw.amount) === trimAmount(totalUsdt) && text(raw.billNo) && !!raw.billNo.trim();
  if (paymentMethod === "HDPAY_BANK") {
    // HDPAY 的金额和整数 VND 报价一致时，仍可能保留小数尾零。
    return raw.channel === "HDPAY" && raw.currency === "VND" && raw.providerStatus === 4
      && text(raw.providerOrderId) && !!raw.providerOrderId.trim()
      && text(raw.amount) && /^[1-9]\d*(\.0+)?$/.test(raw.amount);
  }
  const address = paymentMethod === "CREGIS_USDT_TRC20" ? /^T[1-9A-HJ-NP-Za-km-z]{33}$/ : /^0x[0-9a-f]{40}$/i;
  return raw.channel === "CREGIS" && raw.currency === "USDT" && raw.chainId === refundChainIds[paymentMethod]
    && exactAmount(raw.amount) && /[1-9]/.test(raw.amount)
    && !!normalizePurchasePaymentRefundTxid(raw.txid, paymentMethod) && validPurchasePaymentRefundLogIndex(raw.logIndex)
    && integer(raw.blockNumber) && !!normalizePurchasePaymentRefundTxid(raw.blockHash, paymentMethod)
    && text(raw.fromAddress) && address.test(raw.fromAddress) && text(raw.toAddress) && address.test(raw.toAddress)
    && !!normalizePurchasePaymentRefundTxid(raw.arrivalTxid, paymentMethod) && validPurchasePaymentRefundLogIndex(raw.arrivalLogIndex);
}

export const purchaseWasDelivered = (record: PurchasePaymentRecord) => record.fulfilmentStatus === "DELIVERED" || record.status === "DELIVERED";
// D1-E: B240 — MANUAL_REVIEW alone does not establish that the old AllPay order was paid in full.
export function purchasePaymentHasConfirmedBankFunds(record: PurchasePaymentRecord): boolean {
  if (record.status === "FUNDS_CONFIRMED") return true;
  const { bankCallback, amountVnd } = record;
  return record.status === "MANUAL_REVIEW" && purchaseTopupMinimum(amountVnd) && object(bankCallback)
    && exactAmount(bankCallback.originalAmount) && trimAmount(bankCallback.originalAmount) === amountVnd
    && exactAmount(bankCallback.paidAmount) && trimAmount(bankCallback.paidAmount) === amountVnd;
}
export function purchaseMoney(value: string) { const [whole, fraction = ""] = value.split("."); return `${whole}.${fraction.padEnd(2, "0")}`; }
const cents = (value: string) => { const [whole, fraction = ""] = value.split("."); return BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0")); };
const within = (value: string, range: { min: string; max: string }) => cents(value) >= cents(range.min) && cents(value) <= cents(range.max);
// minTopupPrincipal 的整数范围只管银行卡。三条 USDT 通道都镜像共同充值规则，包括尚未配置费用的通道。
function validChannelMinimum(method: unknown, value: unknown): boolean {
  if (method === "HDPAY_BANK") return purchaseTopupMinimum(value);
  const units = typeof value === "string" ? depositPolicyUnits(value) : null;
  return units !== null && units > BigInt(0);
}
export function validPurchaseChannel(row: PurchasePaymentChannel | PurchasePaymentChannelInput, constraints?: PurchasePaymentConstraints): row is PurchasePaymentChannelInput {
  if (!purchasePaymentMethods.includes(row.paymentMethod) || !purchasePaymentDecimal(row.channelFeeRatePct)
    || Number(row.channelFeeRatePct) > 100 || !purchasePaymentDecimal(row.channelFeeFixed)
    || !purchasePaymentDecimal(row.networkConfirmFeeUsdt) || !validChannelMinimum(row.paymentMethod, row.minTopupPrincipal)
    || row.paymentMethod === "HDPAY_BANK" && Number(row.networkConfirmFeeUsdt) !== 0) return false;
  return !constraints || within(row.channelFeeRatePct, constraints.ratePct) && within(row.channelFeeFixed, constraints.feeUsdt)
    && within(row.networkConfirmFeeUsdt, constraints.feeUsdt)
    && (row.paymentMethod !== "HDPAY_BANK" || within(row.minTopupPrincipal, constraints.minTopupPrincipal));
}
export function parsePurchasePaymentPolicy(raw: unknown): PurchasePaymentPolicy {
  if (!object(raw) || !integer(raw.version) || !Array.isArray(raw.channels)) throw new Error("手续费数据不完整，请刷新后再试，暂时不能修改。");
  const channels = raw.channels;
  if (raw.constraints !== undefined) {
    const c = raw.constraints;
    if (!object(c) || !object(c.ratePct) || !object(c.feeUsdt) || !object(c.minTopupPrincipal)
      || ![c.ratePct, c.feeUsdt].every(range => purchasePaymentDecimal(range.min) && purchasePaymentDecimal(range.max) && range.scale === 2 && cents(range.min) <= cents(range.max))
      || !purchaseTopupMinimum(c.minTopupPrincipal.min) || !purchaseTopupMinimum(c.minTopupPrincipal.max) || c.minTopupPrincipal.integer !== true
      || cents(c.minTopupPrincipal.min) > cents(c.minTopupPrincipal.max)) throw new Error("可填范围不完整，请刷新后再试，暂时不能修改。");
  }
  if (![2, 3, 4].includes(channels.length) || !purchasePaymentMethods.slice(0, 2).every(method => channels.filter(row => object(row) && row.paymentMethod === method).length === 1)
    || channels.some((row, index) => !object(row) || !purchasePaymentMethods.includes(row.paymentMethod as PurchasePaymentMethod) || channels.findIndex(item => object(item) && item.paymentMethod === row.paymentMethod) !== index || typeof row.configured !== "boolean"
      || (row.configured ? !validPurchaseChannel(row as PurchasePaymentChannel, raw.constraints as PurchasePaymentConstraints | undefined)
        : !validChannelMinimum(row.paymentMethod, row.minTopupPrincipal) || row.channelFeeRatePct !== null || row.channelFeeFixed !== null || row.networkConfirmFeeUsdt !== null))) throw new Error("手续费数据不完整，请刷新后再试，暂时不能修改。");
  return raw as PurchasePaymentPolicy;
}
export function parsePurchasePaymentRecord(raw: unknown, intentNo?: string): PurchasePaymentRecord {
  const invalid = () => { throw new Error("收到的数据不完整，已停止显示。"); };
  if (!object(raw) || !text(raw.intentNo) || !/^[A-Za-z0-9_-]{1,100}$/.test(raw.intentNo) || intentNo !== undefined && raw.intentNo !== intentNo
    || !text(raw.userId) || !text(raw.kind) || !purchasePaymentMethods.includes(raw.paymentMethod as PurchasePaymentMethod)
    || !purchasePaymentStates.includes(raw.status as PurchasePaymentState)
    || raw.version != null && !integer(raw.version) || raw.feePolicyVersion != null && !integer(raw.feePolicyVersion)
    || ![raw.subtotalUsdt, raw.channelFeeUsdt, raw.networkConfirmFeeUsdt].every(purchasePaymentDecimal) || !purchasePaymentDecimal(raw.totalUsdt)
    || !optionalText(raw.reason) || !text(raw.createdAt) || !text(raw.updatedAt)
    || raw.providerReference !== undefined && !optionalText(raw.providerReference)
    || raw.bankProvider !== undefined && raw.bankProvider !== "ALLPAY"
    || raw.providerActualFeeUsdt !== undefined && raw.providerActualFeeUsdt !== null && !exactAmount(raw.providerActualFeeUsdt)
    || raw.businessAmountUsdt !== undefined && (typeof raw.businessAmountUsdt !== "string" || !/^(0|[1-9]\d*)(\.\d{1,6})?$/.test(raw.businessAmountUsdt))
    || raw.roundingAdjustmentUsdt !== undefined && (typeof raw.roundingAdjustmentUsdt !== "string" || !/^-?(0|[1-9]\d*)(\.\d{1,6})?$/.test(raw.roundingAdjustmentUsdt))
    || raw.amountVnd !== undefined && raw.amountVnd !== null && !purchaseTopupMinimum(raw.amountVnd)
    || raw.fxRateVndPerUsdt !== undefined && raw.fxRateVndPerUsdt !== null && (!exactAmount(raw.fxRateVndPerUsdt) || Number(raw.fxRateVndPerUsdt) <= 0)
    || raw.receipt !== undefined && raw.receipt !== null && !object(raw.receipt)
    || raw.fulfilmentStatus !== undefined && !["NOT_DELIVERED", "DELIVERED"].includes(String(raw.fulfilmentStatus))
    || raw.refundStatus != null && raw.refundStatus !== "REFUNDED"
    // D1-E: B240 — an AllPay closeout must carry the wallet receipt even on reads.
    || raw.refundStatus === "REFUNDED" && raw.paymentMethod === "HDPAY_BANK" && raw.bankProvider === "ALLPAY"
      && (!object(raw.refundReceipt) || raw.refundReceipt.channel !== "WALLET")
    || raw.refundReceipt != null && !validRefundReceipt(raw.refundReceipt, raw.paymentMethod as PurchasePaymentMethod, raw.bankProvider, raw.totalUsdt)
    || raw.refundCloseoutEligible !== undefined && typeof raw.refundCloseoutEligible !== "boolean"
    || raw.refundMethod != null && raw.refundMethod !== "WALLET" && raw.refundMethod !== "EXTERNAL_PROOF"
    || raw.refundMethod === "WALLET" && (raw.paymentMethod !== "HDPAY_BANK" || raw.bankProvider !== "ALLPAY")
    || raw.refundCloseoutBlockedReason != null && (!purchasePaymentWalletBlocks.includes(raw.refundCloseoutBlockedReason as PurchasePaymentWalletBlock)
      || raw.refundCloseoutEligible !== false || raw.refundMethod != null || raw.bankProvider !== "ALLPAY")
    || raw.arrivals !== undefined && (!Array.isArray(raw.arrivals) || raw.arrivals.some(row => !object(row) || !text(row.txid) || !integer(row.log_index)
      || !exactAmount(row.amount) || !integer(row.block_number) || !text(row.block_hash) || !integer(row.confirmations) || !text(row.status)))) return invalid();
  const record = { ...(raw as PurchasePaymentRecord), ...parseD1UserIdentity(raw, raw.userId, invalid) };
  if (record.refundReceipt) {
    record.refundReceipt = { ...record.refundReceipt, adminIdentity: parseAdminIdentity(record.refundReceipt.adminIdentity) };
  }
  return record;
}
export function parsePurchasePaymentPage(raw: unknown): PurchasePaymentPage {
  if (!object(raw) || !Array.isArray(raw.items) || !integer(raw.total) || !integer(raw.pageNum) || raw.pageNum < 1
    || !integer(raw.pageSize) || raw.pageSize < 1 || raw.items.length > raw.pageSize || raw.items.length > raw.total) throw new Error("收到的数据不完整，已停止显示。");
  return { items: raw.items.map(row => parsePurchasePaymentRecord(row)), total: raw.total, pageNum: raw.pageNum, pageSize: raw.pageSize };
}
