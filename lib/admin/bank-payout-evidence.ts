import { parseStrictFiniteNumber } from "./strict-number.ts";

export interface BankBeneficiaryEligibility {
  canWithdraw: boolean;
  reasonCode: string | null;
}
export interface BankSettlementEvidence {
  status: "unconfirmed" | "paid" | "refunded" | "review_required";
  evidenceRef: string | null;
  providerOrderId: string | null;
  providerStatus: number | null;
  checkedAt: string | null;
  amountUsdt: number | null;
}

function invalid(): never { throw new Error("BANK_PAYOUT_EVIDENCE_INVALID"); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function option<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) invalid();
  return value as T;
}
function nullableText(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || !value.trim()) invalid();
  return value;
}
function date(value: unknown): string | null {
  const text = nullableText(value);
  if (text === null) return null;
  const parts = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d:\d\d)(\.\d{1,9})?(Z|[+-]\d\d:\d\d)?$/.exec(text);
  if (!parts) invalid();
  const calendarDay = new Date(`${parts[1]}T00:00:00Z`);
  if (!Number.isFinite(calendarDay.getTime()) || calendarDay.toISOString().slice(0, 10) !== parts[1]) invalid();
  // DateTimeFormatConfig serializes unzoned LocalDateTime in Asia/Shanghai (+08:00).
  const normalized = `${parts[1]}T${parts[2]}${parts[3] ?? ""}${parts[4] ?? "+08:00"}`;
  if (!Number.isFinite(Date.parse(normalized)) || Number(parts[2].slice(0, 2)) > 23) invalid();
  return normalized;
}
function bool(value: unknown): boolean { if (typeof value !== "boolean") invalid(); return value; }

// Bad auxiliary evidence must block new payouts without hiding existing-order recovery or channel closure.
export function readBankEvidence<T>(parser: (value: unknown) => T | null, value: unknown): T | null {
  try { return parser(value); } catch (error) {
    if (error instanceof Error && error.message === "BANK_PAYOUT_EVIDENCE_INVALID") return null;
    throw error;
  }
}

// Older servers can omit evidence; omission keeps reads/recovery available but never authorizes a new payout.
export function parseBankEligibility(value: unknown): BankBeneficiaryEligibility | null {
  if (value == null) return null;
  const r = object(value);
  const result = { canWithdraw: bool(r.canWithdraw), reasonCode: nullableText(r.reasonCode) };
  if (result.canWithdraw && result.reasonCode !== null) invalid();
  return result;
}
export function parseBankSettlement(value: unknown): BankSettlementEvidence | null {
  if (value == null) return null;
  const r = object(value);
  const amount = r.amountUsdt === null ? null : parseStrictFiniteNumber(r.amountUsdt);
  if (r.amountUsdt !== null && (amount === null || amount <= 0 || amount > Number.MAX_SAFE_INTEGER / 1e6
      || Number(amount.toFixed(6)) !== amount || (typeof r.amountUsdt === "string" && !/^\d+(?:\.\d{1,6})?$/.test(r.amountUsdt.trim())))) invalid();
  if (r.providerStatus !== null && (typeof r.providerStatus !== "number" || !Number.isInteger(r.providerStatus))) invalid();
  const result: BankSettlementEvidence = {
    status: option(r.status, ["unconfirmed", "paid", "refunded", "review_required"]), evidenceRef: nullableText(r.evidenceRef),
    providerOrderId: nullableText(r.providerOrderId), providerStatus: r.providerStatus as number | null,
    checkedAt: date(r.checkedAt), amountUsdt: amount,
  };
  if (["paid", "refunded"].includes(result.status) && (!result.evidenceRef || !result.checkedAt || !result.amountUsdt)) invalid();
  if (result.status === "paid" && (!result.providerOrderId || result.providerStatus !== 3)) invalid();
  return result;
}
export const bankEvidenceLabels = {
  unconfirmed: "尚无结算证据", paid: "已到账", refunded: "已退回余额", review_required: "结果待核实",
} as const;
/** 银行到账时间按越南时间（UTC+7，没有夏令时）写完整时间 YYYY-MM-DD HH:mm:ss，不用浏览器语言格式（05 TX-25、TX-26）。 */
export function bankEvidenceTime(value: string | null): string {
  if (!value) return "尚无记录";
  const vietnam = new Date(Date.parse(date(value)!) + 7 * 60 * 60 * 1000).toISOString();
  return `${vietnam.slice(0, 10)} ${vietnam.slice(11, 16)}（越南时间）`;
}
