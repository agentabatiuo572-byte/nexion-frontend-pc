import { adminIdentityFromOptionalParts, type AdminIdentity } from "./admin-identity.ts";
import { parseCustomerPhoneFields, type CustomerPhoneFields } from "./customer-phone.ts";

export type D1UserIdentity = CustomerPhoneFields & {
  userNo?: string;
  nickname?: string | null;
  avatarRef?: string | null;
  supportAdvisorName?: string | null;
  supportAdvisorAccount?: string | null;
  supportAdvisorIdentity?: AdminIdentity | null;
};

export const D1_USER_AVATAR_PATH = /^\/api\/admin\/finance\/users\/[1-9]\d*\/avatar$/;

const SYSTEM_USER_ID = /^[1-9]\d{0,18}$/;

export function d1UserIdFromInput(value: string): string | undefined {
  if (SYSTEM_USER_ID.test(value)) return value;
  const code = /^U([\d-]+)$/i.exec(value)?.[1].replace(/-/g, "");
  if (!code) return;
  const id = code.replace(/^0+/, "");
  return SYSTEM_USER_ID.test(id) && id.padStart(8, "0") === code ? id : undefined;
}

export function parseD1UserIdentity(
  row: Record<string, unknown>,
  userId: string | number,
  invalid: (field: keyof D1UserIdentity) => never,
): D1UserIdentity {
  const identity: D1UserIdentity = parseCustomerPhoneFields(row);
  if (Object.hasOwn(row, "userNo")) {
    if (typeof row.userNo !== "string" || !/^U\d{8,}$/.test(row.userNo)) invalid("userNo");
    identity.userNo = row.userNo;
  }
  for (const field of ["nickname", "supportAdvisorName", "supportAdvisorAccount", "avatarRef"] as const) {
    if (!Object.hasOwn(row, field)) continue;
    const value = row[field];
    if (value !== null && typeof value !== "string") invalid(field);
    identity[field] = value;
  }
  if (Object.hasOwn(row, "supportAdvisorAccount")
      && (identity.supportAdvisorName === undefined
        || (identity.supportAdvisorName === null) !== (identity.supportAdvisorAccount === null))) {
    invalid("supportAdvisorAccount");
  }
  if (row.supportAdvisorAlias !== undefined) {
    identity.supportAdvisorIdentity = adminIdentityFromOptionalParts(identity.supportAdvisorName, identity.supportAdvisorAccount, row.supportAdvisorAlias);
  }
  const { avatarRef } = identity;
  if (typeof avatarRef === "string" && (!D1_USER_AVATAR_PATH.test(avatarRef)
      || avatarRef !== `/api/admin/finance/users/${userId}/avatar`)) {
    identity.avatarRef = null;
  }
  return identity;
}
