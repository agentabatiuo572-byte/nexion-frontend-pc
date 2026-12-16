import { parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { parseCregisUser, type CregisUser } from "./cregis-exceptions";

export type PreparationKind = "COLLECTION" | "SUPPLIER_PAYMENT";
export const PREPARATION_NETWORKS = ["BEP20", "ERC20"] as const;
export type PreparationNetwork = typeof PREPARATION_NETWORKS[number];
export const PREPARATION_CHAIN = { BEP20: "BSC", ERC20: "ETH" } as const;
export const PREPARATION_GAS = { BEP20: "BNB", ERC20: "ETH" } as const;
export type PreparationSource = { address: string; userId: string; d1User: CregisUser | null };
export type PreparationConfig = {
  platformAddress: string; counterpartyAddress: string; network: "BSC" | "ETH"; asset: "USDT";
  preparationNetwork: PreparationNetwork;
  projectId: string; executionEnabled: false; mode: "PREPARATION_ONLY";
  makerIdentity?: AdminIdentity | null;
  sources: PreparationSource[];
};
export const isEvmAddress = (value: unknown): value is string => typeof value === "string" && /^0x[0-9a-f]{40}$/i.test(value);
export function preparationConfig(value: unknown, network: PreparationNetwork): PreparationConfig {
  const invalid = () => { throw new Error("资金准备配置读取失败，请刷新核对"); };
  const row = value as (Omit<PreparationConfig, "sources"> & { sources: unknown[] }) | null;
  if (!row || row.preparationNetwork !== network || row.network !== PREPARATION_CHAIN[network]
      || row.asset !== "USDT" || row.executionEnabled !== false
      || row.mode !== "PREPARATION_ONLY" || typeof row.projectId !== "string" || !/^[1-9][0-9]*$/.test(row.projectId)
      || !isEvmAddress(row.platformAddress) || !isEvmAddress(row.counterpartyAddress)
      || !Array.isArray(row.sources)) return invalid();
  const sources = row.sources.map(value => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
    const source = value as Record<string, unknown>;
    if (!isEvmAddress(source.address) || typeof source.userId !== "string" || !/^[1-9][0-9]*$/.test(source.userId)) return invalid();
    return { ...source, address: source.address, userId: source.userId, d1User: parseCregisUser(source, source.userId, invalid, "mark-unreadable") };
  });
  return { ...row, makerIdentity: parseAdminIdentity(row.makerIdentity), sources };
}
export function preparationAmount(value: string): string {
  if (!/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$/.test(value) || !/[1-9]/.test(value))
    throw new Error("金额须大于零，最多十二位整数和六位小数");
  return value;
}
export const PREPARATION_STATE: Record<string,string> = { DRAFT: "待复核 · 未转账", REVIEWED: "准备已复核 · 未转账", CANCELLED: "准备已取消" };
export const PREPARATION_BLOCKER: Record<string,string> = {
  PROVIDER_NOT_CONFIGURED: "收款服务还没接入", PROJECT_ASSET_UNAVAILABLE: "项目暂不支持该币种操作",
  SOURCE_OWNERSHIP_UNVERIFIED: "无法确认来源地址归属", PROVIDER_READ_UNAVAILABLE: "暂时读不到收款服务状态",
  USDT_BALANCE_INSUFFICIENT: "来源 USDT 余额不足", BNB_BALANCE_ZERO: "来源 BNB 余额为零，须核对手续费安排",
  ETH_BALANCE_ZERO: "来源 ETH 余额为零，须核对手续费安排",
  CHAIN_BALANCE_UNAVAILABLE: "暂时无法核实链上余额", EXISTING_PAYOUT_NOT_READY: "当前出款资格、风险或对账条件未满足",
  RISK_STATUS_UNAVAILABLE: "暂时无法核实资金风险状态",
};
