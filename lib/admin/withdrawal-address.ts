import type { AdminIdentity } from "./admin-identity.ts";
import type { CustomerPhoneFields } from "./customer-phone.ts";

export type WithdrawalAddressInput =
  | { ok: true; network: "EVM" | "TRC20"; address: string }
  | { ok: false; reason: "ADDRESS_REQUIRED" | "WITHDRAWAL_ADDRESS_INVALID" };

export function validateWithdrawalAddress(input: string): WithdrawalAddressInput {
  const address = input.trim();
  if (!address) return { ok: false, reason: "ADDRESS_REQUIRED" };
  if (/^0x[0-9a-f]{40}$/i.test(address)) return { ok: true, network: "EVM", address: address.toLowerCase() };
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) return { ok: true, network: "TRC20", address };
  return { ok: false, reason: "WITHDRAWAL_ADDRESS_INVALID" };
}

type Chain = "BEP20" | "ERC20" | "TRC20";
export type WithdrawalAddressNetwork = Chain | `USDT-${Chain}`;

export interface WithdrawalAddressRelation {
  type: "CURRENT" | "PREVIOUS" | "WITHDRAWN";
  network: WithdrawalAddressNetwork;
  at: string;
  effectiveAt?: string | null;
}

export interface WithdrawalAddressUser extends CustomerPhoneFields {
  userId: string;
  userNo: string | null;
  nickname: string | null;
  avatarRef: string | null;
  supportAdvisorName: string | null;
  supportAdvisorAccount: string | null;
  supportAdvisorIdentity?: AdminIdentity | null;
  relations: WithdrawalAddressRelation[];
  withdrawalCount: number;
  paidWithdrawalCount: number;
  lastWithdrawalAt: string | null;
}

export interface WithdrawalAddressUsersPage {
  address: string;
  networks: WithdrawalAddressNetwork[];
  userCount: number;
  counts: { current: number; previous: number; withdrawn: number };
  records: WithdrawalAddressUser[];
  total: number;
  pageNum: number;
  pageSize: number;
}
