import { isH6RewardAmount } from "./h6-contract.ts";
import {
  parseSupportCount, parseSupportId, parseSupportPage, parseSupportTime, supportObject,
} from "./m-support-client.ts";
import { supportContractMalformed as invalid } from "./m-support-read-contract.ts";

export const GIFT_CLAIMS_PAGE_SIZE = 20;

export function readGiftPage(params: Pick<URLSearchParams, "getAll">) {
  const owners = params.getAll("giftCustomerId");
  const pages = params.getAll("giftPage");
  if (owners.length !== 1 || pages.length !== 1 ||
      ![owners[0], pages[0]].every(value => /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)))) return null;
  return { customerId: owners[0], page: Number(pages[0]) };
}

export function setGiftPage(params: URLSearchParams, customerId: string, page: number) {
  if (page === 1) {
    params.delete("giftCustomerId");
    params.delete("giftPage");
    params.delete("giftPageSize");
  } else {
    params.set("giftCustomerId", customerId);
    params.set("giftPage", String(page));
    params.set("giftPageSize", String(GIFT_CLAIMS_PAGE_SIZE));
  }
}

const attemptCategories = {
  ALREADY_REDEEMED_BY_SELF: "SELF_ALREADY_CLAIMED",
  CLAIMED_BY_OTHER: "ALREADY_CLAIMED_BY_OTHER",
  CODE_NOT_FOUND: "CODE_NOT_FOUND",
  CODE_VOIDED: "CODE_VOIDED",
  CODE_EXPIRED: "CODE_EXPIRED",
  CODE_NOT_ACTIVE: "CODE_NOT_YET_ACTIVE",
  LIMIT_REACHED: "USER_BATCH_LIMIT_EXCEEDED",
  LOCKED: "RATE_LIMITED",
  PAUSED: "FEATURE_PAUSED",
  SLOT_FULL: "DEVICE_SLOT_FULL",
  TRIAL_UNAVAILABLE: "TRIAL_DEVICE_UNAVAILABLE",
  ACCOUNT_RESTRICTED: "ACCOUNT_INELIGIBLE",
  OTHER: "OTHER",
} as const;

function text(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) invalid(field);
  return value;
}

function instant(value: unknown, field: string) {
  const time = parseSupportTime(value, field);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:\d\d)$/.test(time)) invalid(field);
  return time;
}

function readMetadata(row: Record<string, unknown>, customerId: string) {
  if (row.userId !== undefined && parseSupportId(row.userId, "userId") !== customerId) invalid("userId");
  return instant(row.evaluatedAt, "evaluatedAt");
}

function currency(amount: unknown, status: unknown) {
  if (amount === null) {
    if (status !== null) invalid("status");
    return null;
  }
  if (typeof amount !== "string" || !isH6RewardAmount(amount)) invalid("amount");
  if (status !== null && status !== "AVAILABLE" && status !== "PENDING_REVIEW" && status !== "RELEASED") invalid("status");
  return { amount, status: status === "AVAILABLE" ? "CREDITED" : status };
}

function spinTickets(tickets: unknown, usedTickets: unknown) {
  const granted = parseSupportCount(tickets, "tickets");
  const used = parseSupportCount(usedTickets, "usedTickets");
  if (used > granted) invalid("usedTickets");
  return granted === 0 ? null : { granted, used };
}

function trial(value: unknown, claimedAt: string) {
  if (value === null) return null;
  const row = supportObject(value, "device");
  parseSupportId(row.deviceId, "deviceId");
  const productName = row.productName === null ? null : text(row.productName, "productName");
  const instanceNo = row.instanceNo === null ? null : text(row.instanceNo, "instanceNo");
  const plannedEndAt = instant(row.trialEndsAt, "trialEndsAt");
  const start = Date.parse(claimedAt);
  if (Date.parse(instant(row.startedAt, "startedAt")) !== start || Date.parse(plannedEndAt) <= start) invalid("device.period");
  if (typeof row.active !== "boolean") invalid("device.active");
  if (row.active) {
    if (row.endedAt !== null || row.endReason !== null) invalid("device.active");
    return { productName, instanceNo, plannedEndAt, state: "ACTIVE" } as const;
  }
  const endedAt = instant(row.endedAt, "endedAt");
  const end = Date.parse(endedAt);
  const endReason = row.endReason === "EXPIRED" || row.endReason === "USER_STOPPED" ? row.endReason : null;
  if (end < start || (endReason && (endReason === "EXPIRED") !== (end >= Date.parse(plannedEndAt)))) invalid("device.endedAt");
  return { productName, instanceNo, plannedEndAt, state: "ENDED", endReason, endedAt } as const;
}

function claim(value: unknown) {
  const row = supportObject(value, "claim");
  const claimNo = text(row.claimNo, "claimNo");
  const batchId = text(row.batchNo, "batchNo");
  const claimedAt = instant(row.claimedAt, "claimedAt");
  const maskedCode = text(row.maskedCode, "maskedCode");
  if (!/^[A-HJKMNP-Z2-9]{4}\*{16}[A-HJKMNP-Z2-9]{4}$/.test(maskedCode)) invalid("maskedCode");
  const held = row.heldAtClaim;
  if (held !== null && typeof held !== "boolean") invalid("heldAtClaim");
  const usdt = currency(row.usdt, row.usdtStatus);
  const uvt = currency(row.uvt, row.uvtStatus);
  const tickets = spinTickets(row.tickets, row.usedTickets);
  const trialDevice = trial(row.device, claimedAt);
  if (!usdt && !uvt && !tickets && !trialDevice) invalid("rewards");
  return { claimNo, batchId, claimedAt, maskedCode, enteredReviewAtClaim: held, rewards: { usdt, uvt, tickets, trialDevice } };
}

export function parseGiftClaims(value: unknown, customerId: string, requestedPage: number) {
  const row = supportObject(value, "claims");
  const evaluatedAt = readMetadata(row, customerId);
  const { records, total, pageNum, pageSize } = parseSupportPage(row, claim);
  if (pageNum !== requestedPage || pageSize !== GIFT_CLAIMS_PAGE_SIZE ||
      records.length !== Math.min(pageSize, Math.max(0, total - (pageNum - 1) * pageSize))) invalid("claims.page");
  return { records, total, page: pageNum, pageSize, evaluatedAt };
}

export function parseGiftAttempts(value: unknown, customerId: string) {
  const row = supportObject(value, "attempts");
  const evaluatedAt = readMetadata(row, customerId);
  const lockedUntil = row.lockedUntil === null ? null : instant(row.lockedUntil, "lockedUntil");
  if (lockedUntil && Date.parse(lockedUntil) <= Date.parse(evaluatedAt)) invalid("lockedUntil");
  if (!Array.isArray(row.items) || row.items.length > 20) invalid("attempts.items");
  const records = row.items.map((item, index) => {
    const attempt = supportObject(item, "attempt");
    const attemptedAt = instant(attempt.attemptedAt, "attemptedAt");
    const category = text(attempt.category, "category");
    if (typeof attempt.countsAsError !== "boolean") invalid("countsAsError");
    // 触发锁定的计错行也可带截止时间，当前锁只由顶层字段决定。
    if (attempt.lockedUntil != null || category === "LOCKED") instant(attempt.lockedUntil, "attempt.lockedUntil");
    return {
      id: `${attemptedAt}:${index}`, attemptedAt,
      category: Object.hasOwn(attemptCategories, category) ? attemptCategories[category as keyof typeof attemptCategories] : "OTHER",
    };
  });
  return { records, lockedUntil, evaluatedAt };
}

export type GiftClaimsPage = ReturnType<typeof parseGiftClaims>;
export type GiftAttempts = ReturnType<typeof parseGiftAttempts>;
