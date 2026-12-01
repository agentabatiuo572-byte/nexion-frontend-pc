export type D1UserIdentity = {
  userNo?: string;
  nickname?: string | null;
  avatarRef?: string | null;
  supportAdvisorName?: string | null;
};

export const D1_USER_AVATAR_PATH = /^\/api\/admin\/finance\/users\/[1-9]\d*\/avatar$/;

export function parseD1UserIdentity(
  row: Record<string, unknown>,
  userId: string | number,
  invalid: (field: keyof D1UserIdentity) => never,
): D1UserIdentity {
  const identity: D1UserIdentity = {};
  if (Object.hasOwn(row, "userNo")) {
    if (typeof row.userNo !== "string" || !/^U\d{8,}$/.test(row.userNo)) invalid("userNo");
    identity.userNo = row.userNo;
  }
  for (const field of ["nickname", "supportAdvisorName", "avatarRef"] as const) {
    if (!Object.hasOwn(row, field)) continue;
    const value = row[field];
    if (value !== null && typeof value !== "string") invalid(field);
    identity[field] = value;
  }
  const { avatarRef } = identity;
  if (typeof avatarRef === "string" && (!D1_USER_AVATAR_PATH.test(avatarRef)
      || avatarRef !== `/api/admin/finance/users/${userId}/avatar`)) {
    identity.avatarRef = null;
  }
  return identity;
}
