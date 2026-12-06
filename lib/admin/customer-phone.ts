export const CUSTOMER_PHONE_LISTS = [
  "C1_PROFILES", "C1_EXPORT", "C1_ACCOUNT_DELETIONS", "C2_ACCOUNTS", "C3_ACCOUNTS",
  "D1_PAYMENTS", "D1_BANK_ORDERS", "D1_USDT_DEPOSITS", "D1_TOPUP_FLOWS",
  "D2_WITHDRAWALS", "E4_ORDERS", "E5_DEVICES", "K1_PROTECTED_EARNINGS",
] as const;

export type CustomerPhoneList = (typeof CUSTOMER_PHONE_LISTS)[number];
export type CustomerPhoneAccess =
  | { status: "unavailable" }
  | { status: "session-expired" }
  | { status: "failed"; error: string }
  | { status: "ready"; full: boolean; search: ReadonlySet<CustomerPhoneList> };

export type CustomerPhoneFields = { phoneFull?: string | null; phoneMasked?: string | null };
type CustomerIdentity = CustomerPhoneFields & {
  userId?: string | number | null;
  userNo?: string | null;
  nickname?: string | null;
};

const FULL_PHONE = /^\+[0-9]+ [0-9]+$/;
const MASKED_PHONE = /^[0-9]{3}\*{4}[0-9]{4}$/;
const USER_CODE = /^U[0-9]+$/i;
const DIGITS = /^[0-9]+$/;
const FORMATTED_PHONE = /^\+?[0-9][0-9 -]*[0-9]$/;

export function readMaskedCustomerPhone(value: unknown): string | null {
  return typeof value === "string" && MASKED_PHONE.test(value) ? value : null;
}

function readFullCustomerPhone(value: unknown): string | null {
  return typeof value === "string" && FULL_PHONE.test(value) ? value : null;
}

/** Keep absent keys absent for older responses. Delivered keys may be null. */
export function parseCustomerPhoneFields(row: { phoneFull?: unknown; phoneMasked?: unknown } | null | undefined): CustomerPhoneFields {
  if (!row) return {};
  return {
    ...(Object.hasOwn(row, "phoneFull") ? { phoneFull: readFullCustomerPhone(row.phoneFull) } : {}),
    ...(Object.hasOwn(row, "phoneMasked") ? { phoneMasked: readMaskedCustomerPhone(row.phoneMasked) } : {}),
  };
}

/** The caller supplies the existing per-row reach check for the user detail page. */
export function customerIdentityDisplay(row: CustomerIdentity, access: CustomerPhoneAccess | null, canOpenDetail = false) {
  const id = row.userId == null ? "" : String(row.userId);
  const validId = /^[1-9][0-9]*$/.test(id) ? id : undefined;
  const userNo = row.userNo || (validId ? `U${validId.padStart(8, "0")}` : undefined);
  const detailKey = canOpenDetail ? (row.userNo && USER_CODE.test(row.userNo) ? row.userNo : validId) : undefined;
  const full = access?.status === "ready" && access.full ? readFullCustomerPhone(row.phoneFull) : null;
  const masked = readMaskedCustomerPhone(row.phoneMasked);
  return {
    nickname: row.nickname,
    userId: validId,
    userNo,
    detailKey,
    kind: full ? "full" as const : masked ? "masked" as const : userNo ? "user-code" as const : "none" as const,
    value: full ?? masked ?? userNo,
    hasPhoneFields: Object.hasOwn(row, "phoneFull") && Object.hasOwn(row, "phoneMasked"),
  };
}

const listsWithoutLegacyFilter: ReadonlySet<CustomerPhoneList> = new Set(["C1_ACCOUNT_DELETIONS", "C2_ACCOUNTS"]);
export type CustomerFilterMode = "none" | "user-code" | "phone-or-user-code";
export type CustomerListQuery = { userId?: string; customer?: string };
type CustomerFilterQuery = CustomerListQuery & { keyword?: string };
type CustomerFilterResult =
  | { ok: true; params: CustomerFilterQuery; urlValue?: string }
  | { ok: false; reason: string };

export function canSearchCustomerPhone(access: CustomerPhoneAccess | null, list: CustomerPhoneList): boolean {
  return access?.status === "ready" && access.full && access.search.has(list);
}

export function customerFilterMode(access: CustomerPhoneAccess | null, list?: CustomerPhoneList): CustomerFilterMode {
  if (!list || access?.status === "session-expired") return "none";
  if (canSearchCustomerPhone(access, list)) return "phone-or-user-code";
  return (access?.status === "ready" && access.search.has(list)) || !listsWithoutLegacyFilter.has(list)
    ? "user-code" : "none";
}

export function customerFilterUrlValue(input: string): string | undefined {
  const value = input.trim();
  return value.length <= 32 && USER_CODE.test(value) ? value.toUpperCase() : undefined;
}

export const CUSTOMER_FILTER_NOT_RETAINED = "手机号条件没有保留，请重新输入";
export const CUSTOMER_PHONE_PERMISSION_REQUIRED = "你没有查看完整手机号的权限，请用用户编码查";
export const C1_PHONE_EXPORT_UNAVAILABLE = "按手机号查的结果暂不能导出，去掉手机号条件后再导出";

function phoneDigits(value: string): string {
  return value.replace(/[+ -]/g, "");
}

function isPhoneKeyword(value: string): boolean {
  return FORMATTED_PHONE.test(value) && /^[0-9]{4,15}$/.test(phoneDigits(value));
}

function customerFilterProblem(reason: string) {
  return { ok: false, reason: `${reason}。这次没有查询` } as const;
}

export function parseCustomerFilter(input: string, access: CustomerPhoneAccess | null, list?: CustomerPhoneList): CustomerFilterResult {
  const value = input.trim();
  if (!value) return { ok: true, params: {} };
  const mode = customerFilterMode(access, list);
  if (mode === "none") return customerFilterProblem("这张表暂不支持按客户查询");

  const urlValue = customerFilterUrlValue(value);
  const digitsOnly = DIGITS.test(value);
  const phoneLike = (FORMATTED_PHONE.test(value) && /[+ -]/.test(value)) || (digitsOnly && value.length > 12);
  if (mode === "user-code" && phoneLike) {
    return customerFilterProblem(access?.status === "ready" && access.full
      ? "这张表暂不支持按手机号查，请用用户编码查"
      : CUSTOMER_PHONE_PERMISSION_REQUIRED);
  }
  if (mode === "user-code") {
    const userId = (urlValue?.slice(1) ?? (digitsOnly ? value : "")).replace(/^0+(?=[0-9])/, "");
    if (!/^[1-9][0-9]*$/.test(userId)) return customerFilterProblem("请输入 U 加数字的用户编码，或纯数字用户编码");
    return { ok: true, params: list && listsWithoutLegacyFilter.has(list) ? { customer: `U${userId}` } : { userId }, urlValue };
  }

  if (value.length > 32 || (!urlValue && !digitsOnly && !isPhoneKeyword(value))) {
    return customerFilterProblem("请输入有效的手机号或用户编码");
  }
  const params = list === "C1_PROFILES" || list === "C1_EXPORT" ? { keyword: value } : { customer: value };
  return { ok: true, params, urlValue };
}

/** Applies to the actual keyword sent by the list, after legacy hash/mask/ID routing. */
export function c1PhoneExportBlockedReason(keyword: string | undefined, access: CustomerPhoneAccess | null): string | undefined {
  if (keyword && isPhoneKeyword(keyword) && !canSearchCustomerPhone(access, "C1_EXPORT")) return C1_PHONE_EXPORT_UNAVAILABLE;
}

export function c1KeywordQuery(value: string, access: CustomerPhoneAccess | null = null): {
  keyword?: string; userId?: string; phoneHash?: string; phoneMasked?: string;
} {
  const keyword = value.trim();
  if (!keyword) return {};
  if (/^[0-9a-f]{64}$/i.test(keyword)) return { phoneHash: keyword.toLowerCase() };
  if (readMaskedCustomerPhone(keyword)) return { phoneMasked: keyword };
  if (canSearchCustomerPhone(access, "C1_PROFILES")) return { keyword };
  if (/^[+0-9()\s-]+$/.test(keyword)) {
    const digits = keyword.replace(/\D/g, "");
    if (digits.length >= 10 && digits.length <= 15) throw new Error("C1_RAW_PHONE_SEARCH_FORBIDDEN");
  }
  if (/^[0-9]{1,9}$/.test(keyword)) return { userId: keyword };
  return { keyword };
}

export async function c5UserLookupQuery(keyword: string, access: CustomerPhoneAccess | null = null) {
  if (canSearchCustomerPhone(access, "C1_PROFILES")) return { keyword };
  const digits = keyword.replace(/[^0-9]/g, "");
  if (digits.length >= 8 && digits.length <= 15 && /^[+0-9()\s-]+$/.test(keyword)) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(digits));
    return { phoneHash: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("") };
  }
  return { keyword };
}
