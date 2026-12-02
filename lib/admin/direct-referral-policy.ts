import { parseStrictFiniteNumber } from "./strict-number.ts";
import { compareDecimal } from "./f1-rank-benefit";
import { f4Decimal } from "./f4-money";

export interface DirectReferralRule {
  enabled: boolean;
  totalRatePct: number;
  level2RatePct?: string;
  usdtSharePct: number;
  coolingDays: number;
}

export type PurchaseBaseRateSource = "F2" | "BENEFICIARY_RANK";

export interface DirectReferralPolicy {
  schemaVersion: 2;
  policySchemaVersion: 1 | 2;
  purchaseSplitConfigured: boolean;
  legacyPurchase: DirectReferralRule | null;
  settlementMode: "DIRECT_ONLY_V1" | "SEVEN_V2";
  sevenLayerEnabled: boolean;
  sevenLayerPaused: boolean;
  sevenLayerActivationContractVersion: 1 | null;
  cutoverAt: string | null;
  source: "server";
  serverCanonical: true;
  sourceEnvironment: string;
  runId: string;
  configured: boolean;
  policyVersion: number;
  effectiveAt: string | null;
  nexUsdtPrice: number | null;
  sevenLayerRevision: number;
  sevenLayerReference: { revision: number; baseRatePct: number | null; coolingDays: number | null; legacyNexPerUsd: number | null; purchaseBaseRateSource?: PurchaseBaseRateSource };
  purchaseSplit: { enabled: boolean; usdtSharePct: number };
  deviceEarning: DirectReferralRule;
}

export interface DirectReferralUpdate {
  schemaVersion: 2;
  expectedVersion: number;
  expectedSevenLayerRevision: number;
  purchaseSplit: { enabled: boolean; usdtSharePct: number };
  deviceEarning: DirectReferralRule;
}

type DirectReferralFields = Pick<DirectReferralUpdate, "purchaseSplit" | "deviceEarning">;

export const directReferralVersionMatches = (policy: DirectReferralPolicy, draft: DirectReferralUpdate) =>
  policy.policyVersion === draft.expectedVersion && policy.sevenLayerRevision === draft.expectedSevenLayerRevision;

export class F2DirectPolicyReadRequired extends Error {
  constructor(readonly conflict: "DIRECT_REFERRAL_VERSION_CONFLICT" | "SEVEN_LAYER_REVISION_CONFLICT" | null, message: string) {
    super(message);
  }
}

export function directReferralDraftOf(policy: DirectReferralPolicy): DirectReferralUpdate {
  return {
    schemaVersion: 2, expectedVersion: policy.policyVersion, expectedSevenLayerRevision: policy.sevenLayerRevision,
    purchaseSplit: { ...policy.purchaseSplit }, deviceEarning: { ...policy.deviceEarning },
  };
}

function equalRuleValue(left: unknown, right: unknown) {
  if (left === right) return true;
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = f4Decimal(left), b = f4Decimal(right);
  return a !== null && b !== null && compareDecimal(a, b) === 0;
}

function changedRuleKeys<T extends object>(before: T, after: T) {
  return (Object.keys(after) as (keyof T)[]).filter(key => after[key] !== undefined && !equalRuleValue(before[key], after[key]));
}

export function directReferralHasChanges(before: DirectReferralFields, after: DirectReferralFields) {
  return changedRuleKeys(before.purchaseSplit, after.purchaseSplit).length > 0
    || changedRuleKeys(before.deviceEarning, after.deviceEarning).length > 0;
}

export function rebaseDirectReferralDraft(before: DirectReferralFields, draft: DirectReferralUpdate, latest: DirectReferralPolicy) {
  const rebuilt = directReferralDraftOf(latest);
  const deviceEdits = changedRuleKeys(before.deviceEarning, draft.deviceEarning);
  if (deviceEdits.includes("level2RatePct") && latest.deviceEarning.level2RatePct === undefined) return null;
  const apply = <T extends object>(target: T, source: T, keys: (keyof T)[]) => {
    for (const key of keys) target[key] = source[key];
  };
  apply(rebuilt.purchaseSplit, draft.purchaseSplit, changedRuleKeys(before.purchaseSplit, draft.purchaseSplit));
  apply(rebuilt.deviceEarning, draft.deviceEarning, deviceEdits);
  return rebuilt;
}

export function validateDirectReferralUpdate(value: DirectReferralUpdate): string | null {
  if (value.schemaVersion !== 2 || "purchase" in value) return "页面版本已更新，请刷新后重试。";
  if (!Number.isSafeInteger(value.expectedVersion) || value.expectedVersion < 0) return "设置版本有误，请刷新后重试。";
  if (!Number.isSafeInteger(value.expectedSevenLayerRevision) || value.expectedSevenLayerRevision < 0) return "团队购买奖励设置版本有误，请刷新后重试。";
  if (!value.purchaseSplit || Object.keys(value.purchaseSplit).some(key => !["enabled", "usdtSharePct"].includes(key))) return "好友购买奖励只能设置开关和 USDT 占比。";
  for (const [key, label] of [["purchaseSplit", "好友购买奖励拆分"], ["deviceEarning", "好友设备收益奖励"]] as const) {
    const rule = value[key];
    if (!rule || typeof rule.enabled !== "boolean") return `${label}：请选择启用状态。`;
    if (!Number.isFinite(rule.usdtSharePct) || rule.usdtSharePct < 0 || rule.usdtSharePct > 100 || (rule.enabled && (rule.usdtSharePct === 0 || rule.usdtSharePct === 100))) return `${label}：开启时 USDT 占比要大于 0% 且小于 100%。`;
  }
  const device = value.deviceEarning;
  if (!Number.isFinite(device.totalRatePct) || device.totalRatePct < 0 || device.totalRatePct > 100 || (device.enabled && device.totalRatePct === 0)) return "好友设备收益奖励：总比例填 0–100%，开启时要大于 0。";
  const second = device.level2RatePct;
  if (second !== undefined) {
    const decimal = /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(second) ? f4Decimal(second) : null;
    const fraction = decimal?.split(".")[1] ?? "";
    if (decimal === null || fraction.replace(/0+$/, "").length > 6 || compareDecimal(decimal, "100") === 1) return "好友设备收益奖励：二级比例填 0–100%，最多 6 位小数。";
  }
  if (!Number.isInteger(device.coolingDays) || device.coolingDays < 0 || device.coolingDays > 365) return "好友设备收益奖励：冷却天数填 0–365 的整数。";
  return null;
}

export function parseDirectReferralPolicy(value: unknown): DirectReferralPolicy {
  const invalid = (): never => { throw new Error("DIRECT_REFERRAL_POLICY_INVALID"); };
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
  const row = value as Record<string, unknown>;
  if (row.sevenLayerPaused !== undefined && typeof row.sevenLayerPaused !== "boolean") return invalid();
  if (row.sevenLayerPaused === true && row.sevenLayerEnabled !== true) return invalid();
  const number = (raw: unknown): number => parseStrictFiniteNumber(raw) ?? invalid();
  const nullableNumber = (raw: unknown) => raw === null ? null : number(raw);
  const date = (raw: unknown): string | null => raw === null ? null : typeof raw === "string" && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(raw) && Number.isFinite(Date.parse(raw)) ? raw : invalid();
  const rule = (raw: unknown): DirectReferralRule => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return invalid();
    const item = raw as Record<string, unknown>;
    if (typeof item.enabled !== "boolean") return invalid();
    const rawSecond = item.level2RatePct;
    const second = rawSecond === undefined ? undefined
      : typeof rawSecond === "string" || typeof rawSecond === "number"
        ? (f4Decimal(rawSecond) ?? invalid()).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "")
        : invalid();
    return { enabled: item.enabled, totalRatePct: number(item.totalRatePct), usdtSharePct: number(item.usdtSharePct), coolingDays: number(item.coolingDays), level2RatePct: second };
  };
  if (row.source !== "server" || row.serverCanonical !== true || typeof row.sourceEnvironment !== "string" || !row.sourceEnvironment || typeof row.runId !== "string" || typeof row.configured !== "boolean") return invalid();
  if (row.schemaVersion !== 2 || (row.policySchemaVersion !== 1 && row.policySchemaVersion !== 2) || typeof row.purchaseSplitConfigured !== "boolean" || row.purchaseSplitConfigured !== (row.policySchemaVersion === 2) || !["DIRECT_ONLY_V1", "SEVEN_V2"].includes(String(row.settlementMode)) || typeof row.sevenLayerEnabled !== "boolean" || row.sevenLayerEnabled !== (row.settlementMode === "SEVEN_V2") || (row.sevenLayerEnabled && "purchase" in row)) return invalid();
  if (!row.purchaseSplit || typeof row.purchaseSplit !== "object" || Array.isArray(row.purchaseSplit) || !row.sevenLayerReference || typeof row.sevenLayerReference !== "object" || Array.isArray(row.sevenLayerReference)) return invalid();
  const split = row.purchaseSplit as Record<string, unknown>, ref = row.sevenLayerReference as Record<string, unknown>;
  if (typeof split.enabled !== "boolean" || Object.keys(split).some(key => !["enabled", "usdtSharePct"].includes(key))) return invalid();
  const source = ref.purchaseBaseRateSource;
  if (source !== undefined && source !== "F2" && source !== "BENEFICIARY_RANK") return invalid();
  const result: DirectReferralPolicy = {
    schemaVersion: 2, settlementMode: row.settlementMode as DirectReferralPolicy["settlementMode"], sevenLayerEnabled: row.sevenLayerEnabled,
    sevenLayerPaused: row.sevenLayerPaused === true, sevenLayerActivationContractVersion: row.sevenLayerActivationContractVersion === 1 ? 1 : null,
    cutoverAt: date(row.cutoverAt),
    policySchemaVersion: row.policySchemaVersion as 1 | 2, purchaseSplitConfigured: row.purchaseSplitConfigured,
    legacyPurchase: row.purchase === undefined ? null : rule(row.purchase),
    source: "server", serverCanonical: true, sourceEnvironment: row.sourceEnvironment, runId: row.runId,
    configured: row.configured, policyVersion: number(row.policyVersion),
    effectiveAt: date(row.effectiveAt),
    nexUsdtPrice: row.nexUsdtPrice === null ? null : number(row.nexUsdtPrice),
    sevenLayerRevision: number(row.sevenLayerRevision),
    sevenLayerReference: { revision: number(ref.revision), baseRatePct: nullableNumber(ref.baseRatePct), coolingDays: nullableNumber(ref.coolingDays), legacyNexPerUsd: nullableNumber(ref.legacyNexPerUsd), purchaseBaseRateSource: source },
    purchaseSplit: { enabled: split.enabled, usdtSharePct: number(split.usdtSharePct) }, deviceEarning: rule(row.deviceEarning),
  };
  if (validateDirectReferralUpdate({ ...result, expectedVersion: result.policyVersion, expectedSevenLayerRevision: result.sevenLayerRevision }) || (result.nexUsdtPrice !== null && result.nexUsdtPrice <= 0)) return invalid();
  const reference = result.sevenLayerReference;
  if (!result.purchaseSplitConfigured && (result.purchaseSplit.enabled || result.purchaseSplit.usdtSharePct !== 50)) return invalid();
  if (reference.revision !== result.sevenLayerRevision || (reference.coolingDays !== null && (!Number.isInteger(reference.coolingDays) || reference.coolingDays < 0 || reference.coolingDays > 90)) || (reference.legacyNexPerUsd !== null && reference.legacyNexPerUsd < 0) || (result.sevenLayerEnabled && result.cutoverAt === null)) return invalid();
  if (result.configured ? result.policyVersion < 1 || result.effectiveAt === null : result.policyVersion !== 0 || result.effectiveAt !== null || result.purchaseSplit.enabled || result.purchaseSplit.usdtSharePct !== 50 || result.deviceEarning.enabled || result.deviceEarning.totalRatePct !== 0 || (result.deviceEarning.level2RatePct ?? "0") !== "0" || result.deviceEarning.usdtSharePct !== 50 || result.deviceEarning.coolingDays !== 0) return invalid();
  return result;
}

export function directReferralSummary(value: Pick<DirectReferralUpdate, "purchaseSplit" | "deviceEarning"> & { purchaseSplitConfigured?: boolean }): string {
  const split = value.purchaseSplit, device = value.deviceEarning;
  return `好友购买奖励：${value.purchaseSplitConfigured === false ? `未设置拆分，全额发 USDT（另加旧 UVT 奖励）；默认比例 USDT ${split.usdtSharePct}% / UVT ${100 - split.usdtSharePct}%，尚未生效` : split.enabled ? `开启拆分，USDT ${split.usdtSharePct}% / UVT ${100 - split.usdtSharePct}%` : `关闭拆分，全额发 USDT（另加旧 UVT 奖励）；已保存的比例 USDT ${split.usdtSharePct}% / UVT ${100 - split.usdtSharePct}%，关闭期间不生效`}；好友设备收益奖励：${device.enabled ? "开启" : "关闭"}，${device.level2RatePct === undefined ? `总比例 ${device.totalRatePct}%` : `一级比例 ${device.totalRatePct}%，二级比例 ${device.level2RatePct}%`}，USDT ${device.usdtSharePct}% / UVT ${100 - device.usdtSharePct}%，冷却 ${device.coolingDays} 天`;
}

export function directReferralAmplifies(before: DirectReferralPolicy, after: DirectReferralUpdate): boolean {
  const decimals = (...values: (string | number)[]) => {
    const parts = values.map(value => (f4Decimal(value) ?? "0").split("."));
    const places = Math.max(...parts.map(([, fraction = ""]) => fraction.length));
    const scale = BigInt(10) ** BigInt(places);
    return { hundred: BigInt(100) * scale, values: parts.map(([whole, fraction = ""]) => BigInt(whole + fraction.padEnd(places, "0"))) };
  };
  const oldSplit = before.purchaseSplit, nextSplit = after.purchaseSplit;
  if (oldSplit.enabled !== nextSplit.enabled || (nextSplit.enabled && oldSplit.usdtSharePct !== nextSplit.usdtSharePct)) {
    if (oldSplit.enabled) return true;
    const coefficient = before.sevenLayerReference.legacyNexPerUsd ?? 0;
    const price = before.nexUsdtPrice;
    if (price === null || coefficient === 0) return true;
    const { hundred, values: [share, legacy, tokenPrice] } = decimals(nextSplit.usdtSharePct, coefficient, price);
    if ((hundred - share) * (hundred / BigInt(100)) > BigInt(100) * legacy * tokenPrice) return true;
  }
  const old = before.deviceEarning, next = after.deviceEarning;
  const spendsMore = (rate: string | number, oldRate: string | number) => {
    const { hundred, values: [nextRate, beforeRate, nextShare, beforeShare] } = decimals(rate, oldRate, next.usdtSharePct, old.usdtSharePct);
    return nextRate * nextShare > beforeRate * beforeShare
      || nextRate * (hundred - nextShare) > beforeRate * (hundred - beforeShare);
  };
  return next.enabled && (!old.enabled || next.coolingDays < old.coolingDays
    || spendsMore(next.totalRatePct, old.totalRatePct)
    || spendsMore(next.level2RatePct ?? 0, old.level2RatePct ?? 0));
}

export function directReferralSplitIssue(before: DirectReferralPolicy, after: DirectReferralUpdate): string | null {
  if (!after.purchaseSplit.enabled) return null;
  const reference = before.sevenLayerReference;
  if (reference.purchaseBaseRateSource === "BENEFICIARY_RANK") {
    return reference.coolingDays === null ? "购买冷却还没设置，先在上面「总量和冷却」里配好。" : null;
  }
  return reference.baseRatePct === null || reference.coolingDays === null
    ? "第 1 层比例或购买冷却还没设置，先在上面「每层分多少」「总量和冷却」里配好。" : null;
}
