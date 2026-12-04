import { financeAdminRequest } from "./d-client";

export type ChannelField<T> = { state: "KNOWN"; value: T; version?: number }
  | { state: "NO_ACCESS" | "READ_FAILED" | "NOT_PROVIDED" };
export type ChannelConclusion = { state: "AVAILABLE" | "UNAVAILABLE" | "READ_FAILED" | "NO_ACCESS" | "NOT_PROVIDED"; reason?: string };
type ChannelProposal = { state: "PENDING"; id: string; value: boolean; source: "A2" | "CREGIS" }
  | { state: "NONE" | "NO_ACCESS" | "READ_FAILED" | "NOT_PROVIDED" };
type ChannelOperatorSwitch = ChannelField<boolean> & { emergencyReason?: string };
export type FinanceChannelCell = {
  operatorSwitch: ChannelOperatorSwitch;
  readiness: ChannelField<boolean> | ChannelConclusion;
  conclusion: ChannelConclusion;
  pendingProposal: ChannelProposal;
};
type ChannelName = "BANK" | "BEP20" | "ERC20" | "TRC20";
type ChannelRow = Record<"deposit" | "withdrawal" | "orderPayment", FinanceChannelCell>;
type CregisProvisionGate = {
  assignEnabled: boolean;
  creditEnabled: boolean;
  payoutEnabled: boolean;
  assignEmergencyReason?: string;
  creditEmergencyReason?: string;
  payoutEmergencyReason?: string;
  riskPauseReason?: string;
};
type ChannelOverview = {
  rows: Partial<Record<ChannelName, ChannelRow>>;
  j1: ChannelField<boolean>;
  publicPayout: FinanceChannelCell;
  cregisProvisionGate: ChannelField<CregisProvisionGate>;
  deployment: {
    cregisMode: ChannelField<string>;
    hdPayMode: ChannelField<string>;
    orderUsdtTopupEnabled: ChannelField<boolean>;
    purchaseUsdtTopupEnabled: ChannelField<boolean>;
    publicPayoutEnabled: ChannelField<boolean>;
    receivingProvider: ChannelField<"HDPAY" | "ALLPAY">;
  };
};

const failed = { state: "READ_FAILED" } as const;
const missing = { state: "NOT_PROVIDED" } as const;
const object = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";
const isString = (value: unknown): value is string => typeof value === "string" && !!value;
const isProvider = (value: unknown): value is "HDPAY" | "ALLPAY" => value === "HDPAY" || value === "ALLPAY";
const isSwitchBit = (value: unknown): value is boolean | 0 | 1 => isBoolean(value) || value === 0 || value === 1;

function field<T>(input: unknown, valid: (value: unknown) => value is T): ChannelField<T> {
  const { state, value, version } = object(input);
  if (state === "NO_ACCESS" || state === "NOT_PROVIDED") return { state };
  if (state !== "KNOWN" || !valid(value) || version !== undefined && (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0)) return failed;
  return { state, value, ...(typeof version === "number" ? { version } : {}) };
}

function conclusion(input: unknown): ChannelConclusion {
  const { state, reason } = object(input);
  if (state !== "AVAILABLE" && state !== "UNAVAILABLE" && state !== "READ_FAILED" && state !== "NO_ACCESS" && state !== "NOT_PROVIDED") return failed;
  return { state, ...(typeof reason === "string" && reason ? { reason } : {}) };
}

function proposal(input: unknown): ChannelProposal {
  const { state, id, value, source } = object(input);
  if (state === "NONE" || state === "NO_ACCESS" || state === "NOT_PROVIDED") return { state };
  if (state !== "PENDING" || typeof id !== "string" || !id || typeof value !== "boolean" || source !== "A2" && source !== "CREGIS") return failed;
  return { state, id, value, source };
}

function cregisProvisionGate(input: unknown): ChannelField<CregisProvisionGate> {
  if (input === undefined) return missing;
  const { state, assignEnabled, creditEnabled, payoutEnabled,
    assignEmergencyReason, creditEmergencyReason, payoutEmergencyReason, riskPauseReason } = object(input);
  if (state === "NO_ACCESS" || state === "NOT_PROVIDED") return { state };
  if (state !== "IDLE" && state !== "BUSY" && state !== "BLOCKED") return failed;
  if (!isSwitchBit(assignEnabled) || !isSwitchBit(creditEnabled) || !isSwitchBit(payoutEnabled)) return failed;
  return { state: "KNOWN", value: {
    assignEnabled: Boolean(assignEnabled), creditEnabled: Boolean(creditEnabled), payoutEnabled: Boolean(payoutEnabled),
    assignEmergencyReason: isString(assignEmergencyReason) ? assignEmergencyReason : undefined,
    creditEmergencyReason: isString(creditEmergencyReason) ? creditEmergencyReason : undefined,
    payoutEmergencyReason: isString(payoutEmergencyReason) ? payoutEmergencyReason : undefined,
    riskPauseReason: isString(riskPauseReason) ? riskPauseReason : undefined,
  } };
}

function cell(input: unknown, readEmergencyReason = false): FinanceChannelCell {
  const row = object(input);
  const readiness = object(row.readiness);
  const operatorSwitch = field(row.operatorSwitch, isBoolean);
  const { emergencyReason } = readEmergencyReason ? object(row.operatorSwitch) : {};
  return { operatorSwitch: operatorSwitch.state === "KNOWN" && isString(emergencyReason) ? { ...operatorSwitch, emergencyReason } : operatorSwitch,
    readiness: readiness.state === "KNOWN" ? field(readiness, isBoolean) : conclusion(readiness),
    conclusion: conclusion(row.conclusion), pendingProposal: proposal(row.pendingProposal) };
}

export async function readFinanceChannelOverview(): Promise<ChannelOverview> {
  const raw = object(await financeAdminRequest<unknown>("/channels/overview"));
  if (!Array.isArray(raw.rows)) throw new Error("收到的数据不完整，已停止显示");
  const rows: ChannelOverview["rows"] = {};
  for (const entry of raw.rows) {
    const row = object(entry), name = row.channel;
    if (name !== "BANK" && name !== "BEP20" && name !== "ERC20" && name !== "TRC20") continue;
    if (rows[name]) throw new Error("收到的数据不完整，已停止显示");
    rows[name] = { deposit: cell(row.deposit, name !== "BANK"), withdrawal: cell(row.withdrawal), orderPayment: cell(row.orderPayment) };
  }
  const deployment = object(raw.deployment);
  return {
    rows, j1: field(raw.j1, isBoolean), publicPayout: cell(raw.publicPayout),
    cregisProvisionGate: cregisProvisionGate(raw.cregisProvisionGate),
    deployment: {
      cregisMode: field(deployment.cregisMode, isString), hdPayMode: field(deployment.hdPayMode, isString),
      orderUsdtTopupEnabled: field(deployment.orderUsdtTopupEnabled, isBoolean),
      purchaseUsdtTopupEnabled: field(deployment.purchaseUsdtTopupEnabled, isBoolean),
      publicPayoutEnabled: field(deployment.publicPayoutEnabled, isBoolean),
      // B222 is absent on older deployments.
      receivingProvider: deployment.receivingProvider === undefined ? missing : field(deployment.receivingProvider, isProvider),
    },
  };
}
