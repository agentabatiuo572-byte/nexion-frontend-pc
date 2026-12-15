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

export function customerPhoneDisplay(row: CustomerPhoneFields | undefined, access: CustomerPhoneAccess | null, legacyMasked?: unknown) {
  const full = access?.status === "ready" && access.full ? readFullCustomerPhone(row?.phoneFull) : null;
  const masked = row && Object.hasOwn(row, "phoneMasked") ? row.phoneMasked : legacyMasked;
  return full ?? readMaskedCustomerPhone(masked) ?? undefined;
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
export const CUSTOMER_CODE_FILTER_NOT_RETAINED = "用户编码条件没有保留，请重新输入";
export const CUSTOMER_PHONE_PERMISSION_REQUIRED = "你没有查看客户完整手机号的权限，请用用户编码查";
export const CUSTOMER_PHONE_ACCESS_LOADING = "正在加载手机号查询权限，请稍后再查；现在可以先用用户编码查";
export const CUSTOMER_PHONE_ACCESS_UNREAD = "没读到手机号查询权限，请重试；现在可以先用用户编码查";
/** 只能按手机号 / 用户编码新条件查的表（C1 注销、C2 账户）：权限没读到时没有输入框，不能说「先用用户编码查」。 */
export const CUSTOMER_FILTER_ACCESS_UNREAD = "按手机号或用户编码筛选暂时不能用，请重试";
export const C1_PHONE_EXPORT_UNAVAILABLE = "按手机号查的结果暂不能导出，去掉手机号条件后再导出";
export const CUSTOMER_FILTER_URL_MARKER = "~phone";

function phoneDigits(value: string): string {
  return value.replace(/[+ -]/g, "");
}

export function isPhoneKeyword(value: string): boolean {
  return FORMATTED_PHONE.test(value) && /^[0-9]{4,15}$/.test(phoneDigits(value));
}

export function isPossibleCustomerPhone(value: string): boolean {
  return /^[+0-9()\s-]+$/.test(value) && /[0-9]/.test(value);
}

/** Keep the existing general search terms and short numeric IDs in legacy keyword URLs; phone-length digits stay on the page. */
export function customerKeywordUrlValue(keyword: string): string {
  const value = keyword.trim();
  const privateValue = DIGITS.test(value) ? value.length >= 8 : isPossibleCustomerPhone(value);
  return privateValue ? CUSTOMER_FILTER_URL_MARKER : keyword;
}

export function customerKeywordLostFromUrl(value: string | null | undefined): boolean {
  return !!value && customerKeywordUrlValue(value.trim()) === CUSTOMER_FILTER_URL_MARKER;
}

/** 号码被拒时说这里现在能输什么（PRD 第 8 条）：系统没开放时不提按手机号查；每个框能输的不一样。 */
const CUSTOMER_BOX_INPUTS = {
  filter: { enter: "用户编码（如 U00001234）或系统编号", use: "用户编码" },
  C1: { enter: "用户编码、系统编号、昵称、邀请码、脱敏手机号或手机号加密编号", use: "用户编码、昵称或邀请码" },
  teamMembers: { enter: "编码或昵称", use: "编码或昵称" },
  C3: { enter: "用户编码、昵称或邀请码", use: "用户编码、昵称或邀请码" },
  C5: { enter: "用户编码、昵称、邀请码或完整手机号", use: "用户编码、昵称或邀请码" },
} as const;

export function customerPhoneUnavailableReason(access: CustomerPhoneAccess | null, box: keyof typeof CUSTOMER_BOX_INPUTS = "filter") {
  if (!access) return CUSTOMER_PHONE_ACCESS_LOADING;
  if (access.status === "failed") return CUSTOMER_PHONE_ACCESS_UNREAD;
  if (access.status === "ready" && !access.full) return CUSTOMER_PHONE_PERMISSION_REQUIRED;
  const inputs = CUSTOMER_BOX_INPUTS[box];
  return access.status === "ready" ? `这里暂不支持按手机号查，请用${inputs.use}查` : `请输入${inputs.enter}`;
}

function customerFilterProblem(reason: string) {
  return { ok: false, reason: `${reason}。这次没有查询。` } as const;
}

export function parseCustomerFilter(input: string, access: CustomerPhoneAccess | null, list?: CustomerPhoneList): CustomerFilterResult {
  const value = input.trim();
  if (!value) return { ok: true, params: {} };
  const mode = customerFilterMode(access, list);
  const urlValue = customerFilterUrlValue(value);
  const digitsOnly = DIGITS.test(value);
  const phoneLike = (FORMATTED_PHONE.test(value) && /[+ -]/.test(value)) || (digitsOnly && value.length > 12);
  if (mode !== "phone-or-user-code" && phoneLike) return customerFilterProblem(customerPhoneUnavailableReason(access, list === "C3_ACCOUNTS" ? "C3" : "filter"));
  // 只在网址带来的条件上出现（这两张表 none 时没有输入框）：条件已去掉，列表照其他条件显示，不说「这次没有查询」。
  if (mode === "none") return { ok: false, reason: access?.status === "failed" ? CUSTOMER_FILTER_ACCESS_UNREAD : "这张表暂不支持按用户筛选，已去掉用户条件" } as const;
  if (value.length > 32) return customerFilterProblem("请输入有效的手机号或用户编码");
  if (mode === "user-code") {
    const userId = (urlValue?.slice(1) ?? (digitsOnly ? value : "")).replace(/^0+(?=[0-9])/, "");
    if (!/^[1-9][0-9]*$/.test(userId)) return customerFilterProblem("请输入用户编码（如 U00001234）或系统编号");
    return { ok: true, params: list && listsWithoutLegacyFilter.has(list) ? { customer: `U${userId}` } : { userId }, urlValue };
  }

  // 纯数字最多 15 位（用户编码 12 位内、手机号 15 位内），更长的哪个都对不上，就地拦下（ST-19）。
  if (!urlValue && !(digitsOnly ? value.length <= 15 : isPhoneKeyword(value))) {
    return customerFilterProblem("请输入有效的手机号或用户编码");
  }
  const params = list === "C1_PROFILES" || list === "C1_EXPORT" ? { keyword: value } : { customer: value };
  return { ok: true, params, urlValue };
}

/** Applies to the actual keyword sent by the list, after legacy hash/mask/ID routing. */
export function c1PhoneExportBlockedReason(keyword: string | undefined, access: CustomerPhoneAccess | null, scoped = false): string | undefined {
  if (!keyword || canSearchCustomerPhone(access, "C1_EXPORT")) return;
  const scopedTail = scoped && isPossibleCustomerPhone(keyword) && /^\d{4,9}$/.test(keyword.replace(/\D/g, ""));
  if (isPhoneKeyword(keyword) || scopedTail) return C1_PHONE_EXPORT_UNAVAILABLE;
}

export function c1KeywordQuery(value: string, access: CustomerPhoneAccess | null = null, scoped = false): {
  keyword?: string; userId?: string; phoneHash?: string; phoneMasked?: string;
} {
  const keyword = value.trim();
  if (!keyword) return {};
  if (/^[0-9a-f]{64}$/i.test(keyword)) return { phoneHash: keyword.toLowerCase() };
  if (readMaskedCustomerPhone(keyword)) return { phoneMasked: keyword };
  const code = customerFilterUrlValue(keyword);
  if (code) return { userId: code.slice(1) };
  if (USER_CODE.test(keyword)) throw new Error("CUSTOMER_FILTER_INVALID");
  if (!isPossibleCustomerPhone(keyword)) return { keyword };
  if (canSearchCustomerPhone(access, "C1_PROFILES")) {
    if (keyword.length <= 32 && (isPhoneKeyword(keyword) || (DIGITS.test(keyword) && keyword.length <= 15))) return { keyword };
    throw new Error("CUSTOMER_FILTER_INVALID");
  }
  if (/^[0-9]{1,12}$/.test(keyword)) return { userId: keyword };
  // C1's existing scoped search still accepts formatted short phone fragments.
  if (scoped && keyword.replace(/\D/g, "").length < 10) return { keyword };
  throw new Error("C1_RAW_PHONE_SEARCH_FORBIDDEN");
}

export function c1KeywordUrlValue(value: string): string {
  if (!value) return "";
  if (isPossibleCustomerPhone(value) && !/^[0-9a-f]{64}$/i.test(value)) return CUSTOMER_FILTER_URL_MARKER;
  return customerFilterUrlValue(value) ?? value;
}

export function customerFilterLostFromUrl(value: string | null | undefined): boolean {
  return value === CUSTOMER_FILTER_URL_MARKER || (!!value && isPossibleCustomerPhone(value));
}

export async function c5UserLookupQuery(keyword: string, access: CustomerPhoneAccess | null = null) {
  const code = customerFilterUrlValue(keyword);
  if (code) return { userId: code.slice(1) };
  if (canSearchCustomerPhone(access, "C1_PROFILES")) return { keyword };
  const digits = keyword.replace(/[^0-9]/g, "");
  if (digits.length >= 8 && digits.length <= 15 && /^[+0-9()\s-]+$/.test(keyword)) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(digits));
    return { phoneHash: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("") };
  }
  return { keyword };
}
