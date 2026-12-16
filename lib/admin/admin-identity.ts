/**
 * 后台账号身份（PRD《A1 后台账号花名》4.1、7.1）：登录名、显示名、花名。
 * - 回包没有这个键：undefined。旧后端，或读者无权看这个人；页面照现在的写法显示。
 * - 有引用但认不出人：null，保留原来的文字。
 * - 认出了但没设花名：alias 为 null。
 */
export interface AdminIdentity {
  account: string;
  displayName: string;
  alias: string | null;
}

function invalid(): never {
  throw new Error("ADMIN_IDENTITY_INVALID");
}

function text(value: unknown): string {
  if (typeof value !== "string" || !value) invalid();
  return value;
}

/** 花名键（`alias`、`…Alias`）的值：null 是没设花名，其余必须是非空文字。缺键由调用方先按 undefined 处理。 */
export function adminAlias(value: unknown): string | null {
  return value === null ? null : text(value);
}

/** `…Identity` 键：缺键 undefined，认不出 null，其余必须是完整的 {account, displayName, alias}，否则按读取失败抛出。 */
export function parseAdminIdentity(value: unknown): AdminIdentity | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) invalid();
  const row = value as Record<string, unknown>;
  return { account: text(row.account), displayName: text(row.displayName), alias: adminAlias(row.alias) };
}

/** 对象本身是后台账号（`alias` 写法）或引用已有名字和登录名两个字段（`…Alias` 写法）：花名键缺失时返回 undefined。 */
export function adminIdentityFromParts(displayName: string, account: string, alias: unknown): AdminIdentity | undefined {
  if (alias === undefined) return undefined;
  return { account, displayName, alias: adminAlias(alias) };
}

/** 旧回包只有名字，新增 username 和 alias 的账号对象。 */
export function adminAccountIdentity(displayName: string, username: unknown, alias: unknown): AdminIdentity | undefined {
  if (username === undefined && alias === undefined) return undefined;
  return adminIdentityFromParts(displayName, text(username), alias);
}

/** 无绑定客服或没有人工处理人时，名字、登录名和花名可同时为空。 */
export function adminIdentityFromOptionalParts(displayName: unknown, account: unknown, alias: unknown): AdminIdentity | null | undefined {
  if (alias === undefined) return undefined;
  if (alias === null && displayName == null && account == null) return null;
  return adminIdentityFromParts(text(displayName), text(account), alias);
}
