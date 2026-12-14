const INVITER_STATES = ["PRESENT", "NONE", "DELETED", "UNKNOWN"] as const;
const INVITER_REASONS = ["DANGLING_SPONSOR", "ENVIRONMENT_CONFLICT", "UNKNOWN_ENVIRONMENT", "SOURCE_READ_FAILED"] as const;
const COUNT_REASONS = [
  "SOURCE_READ_FAILED", "GENERATION_UPGRADING", "CYCLE", "DUPLICATE_EDGE", "CONFLICTING_EDGE", "INVALID_ROW",
  "ENVIRONMENT_CONFLICT", "UNKNOWN_ENVIRONMENT", "MISSING_ROOT",
] as const;

export type InvitationCountReason = typeof COUNT_REASONS[number] | "UNKNOWN";
export type InvitationInviter = {
  state: typeof INVITER_STATES[number];
  userNo: string | null;
  nickname: string | null;
  reason: typeof INVITER_REASONS[number] | "UNKNOWN" | null;
};
export type InvitationInviterDetail = InvitationInviter & { navigable: boolean };
export type SupportInvitationInviterDetail = InvitationInviterDetail & { customerId: string | null };

function readReason<T extends string>(value: string, known: readonly T[]): T | "UNKNOWN" {
  return known.find(reason => reason === value) ?? "UNKNOWN";
}

export function parseInvitationCountReason(value: string): InvitationCountReason {
  return readReason(value, COUNT_REASONS);
}

function nullableText(value: unknown): string | null {
  if (value === null || typeof value === "string") return value;
  throw new Error("INVITATION_INVITER_INVALID");
}

export function parseInvitationInviter(row: Record<string, unknown>): InvitationInviter {
  const state = INVITER_STATES.find(value => value === row.state);
  if (state === undefined) throw new Error("INVITATION_INVITER_INVALID");
  const reason = nullableText(row.reason);
  return {
    state,
    userNo: nullableText(row.userNo),
    nickname: nullableText(row.nickname),
    reason: reason === null ? null : readReason(reason, INVITER_REASONS),
  };
}

export function parseInvitationInviterDetail(row: Record<string, unknown>): InvitationInviterDetail {
  if (typeof row.navigable !== "boolean") throw new Error("INVITATION_INVITER_INVALID");
  return { ...parseInvitationInviter(row), navigable: row.navigable };
}

export function parseSupportInvitationInviterDetail(row: Record<string, unknown>): SupportInvitationInviterDetail {
  return { ...parseInvitationInviterDetail(row), customerId: nullableText(row.customerId) };
}

const COUNT_STATUSES = ["AVAILABLE", "PARTIAL", "UNKNOWN", "FAILED"] as const;
export type InvitationCountsStatus = typeof COUNT_STATUSES[number];
export type InvitationCounts = {
  status: InvitationCountsStatus;
  reasons: readonly string[];
  direct: number | null;
  indirect: number | null;
};

export function parseInvitationCoverage(row: Record<string, unknown>) {
  const status = COUNT_STATUSES.find(value => value === row.status);
  if (!status || !Array.isArray(row.reasons) || !row.reasons.every(reason => typeof reason === "string" && reason.trim())) {
    throw new Error("INVITATION_RESPONSE_INVALID");
  }
  return { status, reasons: row.reasons.map(parseInvitationCountReason) };
}

export function isInvitationCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** 旧接口和未授权的投影省略整个字段。字段存在时，只有完整统计可以给人数。 */
export function parseInvitationCounts(value: unknown): InvitationCounts {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("INVITATION_RESPONSE_INVALID");
  const row = value as Record<string, unknown>;
  const coverage = parseInvitationCoverage(row);
  const { direct, indirect } = row;
  if (coverage.status === "AVAILABLE") {
    if (!isInvitationCount(direct) || !isInvitationCount(indirect)) throw new Error("INVITATION_RESPONSE_INVALID");
  } else if (direct !== null || indirect !== null) {
    throw new Error("INVITATION_RESPONSE_INVALID");
  }
  return { ...coverage, direct, indirect };
}
