import {
  isH6RewardAmount,
  type H6BatchState,
  type H6CreateValues,
  type H6TrialProduct,
} from "@/lib/admin/h6-contract";
import { fmtNum } from "@/lib/format";
import { H6_STATE_META, formatH6Decimal } from "./h6-display";

/** 后端 Java Integer 最大值；张数、转盘票、限领、天数均需落在正整数范围内。 */
const MAX_SAFE_INT32 = 2_147_483_647;
const POSITIVE_INT_RE = /^[1-9]\d*$/;
const DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;

export type H6PerUserMode = "limit" | "unlimited";

export interface H6CreateDraft {
  useUsdt: boolean;
  usdt: string;
  useUvt: boolean;
  uvt: string;
  useTickets: boolean;
  tickets: string;
  useTrial: boolean;
  productNo: string;
  trialDays: string;
  total: string;
  perUserMode: H6PerUserMode;
  perUser: string;
  validDays: string;
}

export type H6CreateFieldKey =
  | "rewards"
  | "usdt"
  | "uvt"
  | "tickets"
  | "trialDays"
  | "productNo"
  | "total"
  | "validDays"
  | "perUser";

export type H6CreateErrors = Partial<Record<H6CreateFieldKey, string>>;

export interface H6CreateValuation {
  /** 每张码内容摘要（如「2 USDT + 10 UVT + 试用设备 S9 Pro 7 天」）。 */
  perCodeSummary: string;
  /** 张数（正整数）。 */
  total: number;
  /** 每位用户最多领文案（如「1 张」或「不限」）。 */
  perUserText: string;
  /** 有效天数（正整数）。 */
  validDays: number;
  /** 选中直发 USDT 时的合计字符串（已去末尾 0，未加千分位），未选为 null。 */
  usdtTotal: string | null;
  /** 选中直发 UVT 时的合计字符串（已去末尾 0，未加千分位），未选为 null。 */
  uvtTotal: string | null;
  /** 选中转盘票时的合计张数（精确整数字符串），未选为 null。 */
  ticketsTotal: string | null;
  /** 选中试用设备时的预估收益合计 USDT；商品缺少日收益估值时为 null，未选为 undefined。 */
  trialEstimateUsdt: string | null | undefined;
  /** 计入兑付覆盖率估值（USDT）；若选中试用设备且日收益估值缺失则为 null（不伪造 0）。 */
  coverageIncrementUsdt: string | null;
  /** 所选试用商品名称（缺名称退回商品编号），未选为 null。 */
  trialProductLabel: string | null;
}

export const EMPTY_H6_CREATE_DRAFT: H6CreateDraft = {
  useUsdt: false,
  usdt: "",
  useUvt: false,
  uvt: "",
  useTickets: false,
  tickets: "",
  useTrial: false,
  productNo: "",
  trialDays: "",
  total: "",
  perUserMode: "limit",
  perUser: "1",
  validDays: "",
};

/** 精确十进制乘法（BigInt，零浮点误差）：rawDecimal × intMultiplier。 */
export function multiplyDecimalExact(rawDecimal: string, intMultiplier: bigint): string | null {
  const match = DECIMAL_RE.exec(rawDecimal.trim());
  if (!match) return null;
  const whole = match[1];
  const frac = match[2] ?? "";
  const scale = frac.length;
  const scaled = BigInt(`${whole}${frac}`) * intMultiplier;
  return formatScaledBigInt(scaled, scale);
}

/** 精确十进制加法（BigInt，零浮点误差）。 */
export function addDecimalsExact(aRaw: string, bRaw: string): string | null {
  const aMatch = DECIMAL_RE.exec(aRaw.trim());
  const bMatch = DECIMAL_RE.exec(bRaw.trim());
  if (!aMatch || !bMatch) return null;
  const aFrac = aMatch[2] ?? "";
  const bFrac = bMatch[2] ?? "";
  const scale = Math.max(aFrac.length, bFrac.length);
  const aInt = BigInt(`${aMatch[1]}${aFrac.padEnd(scale, "0")}`);
  const bInt = BigInt(`${bMatch[1]}${bFrac.padEnd(scale, "0")}`);
  return formatScaledBigInt(aInt + bInt, scale);
}

function formatScaledBigInt(scaled: bigint, scale: number): string {
  if (scaled === BigInt(0)) return "0";
  const digits = scaled.toString();
  if (scale === 0) return digits;
  const padded = digits.padStart(scale + 1, "0");
  const whole = padded.slice(0, padded.length - scale);
  const frac = padded.slice(padded.length - scale).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

/** 将纯整数字符串加上千分位（不走 Number，避免大数精度丢失）。 */
export function formatExactInt(rawInt: string): string {
  const trimmed = rawInt.trim();
  if (!/^\d+$/.test(trimmed)) return trimmed;
  return trimmed.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** 日收益估值小数格式化：保留千分位，若存在小数位则至少保留 2 位有效小数（如 3.20、1.10），不截断更高精度位。 */
export function formatH6EstimateDecimal(raw: string): string {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return trimmed;
  const [wholeRaw, fracRaw = ""] = trimmed.split(".");
  const whole = wholeRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const stripped = fracRaw.replace(/0+$/, "");
  if (!stripped) return whole;
  const frac = stripped.length < 2 ? stripped.padEnd(2, "0") : stripped;
  return `${whole}.${frac}`;
}

/** 解析正整数（<= Java Integer.MAX_VALUE）。 */
export function parsePositiveInt32(raw: string): number | null {
  const trimmed = raw.trim();
  if (!POSITIVE_INT_RE.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 1 || n > MAX_SAFE_INT32) return null;
  return n;
}

function positiveIntError(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!POSITIVE_INT_RE.test(trimmed)) return "填正整数";
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n > MAX_SAFE_INT32) return `不能超过 ${fmtNum(MAX_SAFE_INT32)}`;
  return undefined;
}

/** 校验整份新建批次草稿；返回的 key 与表单字段一一对应。 */
export function validateH6CreateDraft(
  draft: H6CreateDraft,
  trialProducts: readonly H6TrialProduct[],
  trialStatus: "idle" | "loading" | "ready" | "error",
): H6CreateErrors {
  const errors: H6CreateErrors = {};
  const anyReward = draft.useUsdt || draft.useUvt || draft.useTickets || draft.useTrial;
  if (!anyReward) {
    errors.rewards = "至少选一项奖励内容";
  }

  if (draft.useUsdt && !isH6RewardAmount(draft.usdt.trim())) {
    errors.usdt = "USDT 最多 6 位小数，且大于 0";
  }
  if (draft.useUvt && !isH6RewardAmount(draft.uvt.trim())) {
    errors.uvt = "UVT 最多 6 位小数，且大于 0";
  }
  if (draft.useTickets) {
    const err = positiveIntError(draft.tickets);
    if (err) errors.tickets = err;
  }
  if (draft.useTrial) {
    const daysErr = positiveIntError(draft.trialDays);
    if (daysErr) errors.trialDays = daysErr;
    if (trialStatus === "error") {
      errors.productNo = "先重新加载试用商品";
    } else if (trialStatus === "ready") {
      if (trialProducts.length === 0) {
        errors.productNo = "当前没有可选试用商品，请取消勾选或稍后再试";
      } else if (!draft.productNo || !trialProducts.some((p) => p.productNo === draft.productNo)) {
        errors.productNo = "选一个试用商品";
      }
    }
  }

  const totalErr = positiveIntError(draft.total);
  if (totalErr) errors.total = totalErr;

  const validDaysErr = positiveIntError(draft.validDays);
  if (validDaysErr) errors.validDays = validDaysErr;

  if (draft.perUserMode === "limit") {
    const perUserErr = positiveIntError(draft.perUser);
    if (perUserErr) errors.perUser = perUserErr;
  }

  return errors;
}

/** 判断草稿是否与初始状态不同（用于 OP-29 未保存离开保护）。 */
export function isH6CreateDraftDirty(draft: H6CreateDraft, baseline: H6CreateDraft): boolean {
  return (
    draft.useUsdt !== baseline.useUsdt
    || draft.usdt !== baseline.usdt
    || draft.useUvt !== baseline.useUvt
    || draft.uvt !== baseline.uvt
    || draft.useTickets !== baseline.useTickets
    || draft.tickets !== baseline.tickets
    || draft.useTrial !== baseline.useTrial
    || draft.productNo !== baseline.productNo
    || draft.trialDays !== baseline.trialDays
    || draft.total !== baseline.total
    || draft.perUserMode !== baseline.perUserMode
    || draft.perUser !== baseline.perUser
    || draft.validDays !== baseline.validDays
  );
}

/** 试用商品显示名称（缺名称退回商品编号）。 */
export function trialProductName(product: Pick<H6TrialProduct, "productNo" | "name">): string {
  const name = product.name.trim();
  return name || product.productNo;
}

/** 试用商品类型中文名。 */
export function trialProductTypeLabel(productType: H6TrialProduct["productType"]): string {
  return productType === "SERVER" ? "服务器" : "托管设备";
}

/** 将合法草稿转换为接口契约载荷（不发请求，供提交确认与 Codex 接线复用）。 */
export function buildH6CreateValues(draft: H6CreateDraft): H6CreateValues | null {
  const total = parsePositiveInt32(draft.total);
  const validDays = parsePositiveInt32(draft.validDays);
  const perUser = draft.perUserMode === "unlimited" ? null : parsePositiveInt32(draft.perUser);
  if (total === null || validDays === null) return null;
  if (draft.perUserMode === "limit" && perUser === null) return null;

  const base: {
    total: number;
    perUser: number | null;
    validDays: number;
    usdt?: string;
    uvt?: string;
    tickets?: number;
  } = { total, perUser, validDays };
  if (draft.useUsdt) {
    const usdt = draft.usdt.trim();
    if (!isH6RewardAmount(usdt)) return null;
    base.usdt = usdt;
  }
  if (draft.useUvt) {
    const uvt = draft.uvt.trim();
    if (!isH6RewardAmount(uvt)) return null;
    base.uvt = uvt;
  }
  if (draft.useTickets) {
    const tickets = parsePositiveInt32(draft.tickets);
    if (tickets === null) return null;
    base.tickets = tickets;
  }
  if (draft.useTrial) {
    const trialDays = parsePositiveInt32(draft.trialDays);
    if (!draft.productNo || trialDays === null) return null;
    return { ...base, productNo: draft.productNo, trialDays };
  }
  if (!base.usdt && !base.uvt && base.tickets === undefined) return null;
  return base;
}

/** 计算「提交前核对」及「提交审批确认框」的分项估值；任何必填项不合法时返回 null。 */
export function computeH6CreateValuation(
  draft: H6CreateDraft,
  trialProducts: readonly H6TrialProduct[],
): H6CreateValuation | null {
  const values = buildH6CreateValues(draft);
  if (!values) return null;

  const totalBig = BigInt(values.total);
  const parts: string[] = [];

  let usdtTotal: string | null = null;
  if (values.usdt) {
    parts.push(`${formatH6Decimal(values.usdt)} USDT`);
    usdtTotal = multiplyDecimalExact(values.usdt, totalBig);
    if (usdtTotal === null) return null;
  }

  let uvtTotal: string | null = null;
  if (values.uvt) {
    parts.push(`${formatH6Decimal(values.uvt)} UVT`);
    uvtTotal = multiplyDecimalExact(values.uvt, totalBig);
    if (uvtTotal === null) return null;
  }

  let ticketsTotal: string | null = null;
  if (values.tickets !== undefined) {
    parts.push(`转盘票 ${fmtNum(values.tickets)} 张`);
    ticketsTotal = (BigInt(values.tickets) * totalBig).toString();
  }

  let trialEstimateUsdt: string | null | undefined = undefined;
  let trialProductLabel: string | null = null;
  if (values.productNo && values.trialDays !== undefined) {
    const product = trialProducts.find((p) => p.productNo === values.productNo);
    if (!product) return null;
    trialProductLabel = trialProductName(product);
    parts.push(`试用设备 ${trialProductLabel} ${fmtNum(values.trialDays)} 天`);
    if (product.dailyEstimateUsdt === null) {
      trialEstimateUsdt = null;
    } else {
      const est = multiplyDecimalExact(product.dailyEstimateUsdt, BigInt(values.trialDays) * totalBig);
      trialEstimateUsdt = est;
    }
  }

  let coverageIncrementUsdt: string | null;
  if (values.productNo && trialEstimateUsdt === null) {
    coverageIncrementUsdt = null;
  } else {
    const directPart = usdtTotal ?? "0";
    const devicePart = typeof trialEstimateUsdt === "string" ? trialEstimateUsdt : "0";
    coverageIncrementUsdt = addDecimalsExact(directPart, devicePart);
  }

  return {
    perCodeSummary: parts.join(" + "),
    total: values.total,
    perUserText: values.perUser === null ? "不限" : `${fmtNum(values.perUser)} 张`,
    validDays: values.validDays,
    usdtTotal,
    uvtTotal,
    ticketsTotal,
    trialEstimateUsdt,
    coverageIncrementUsdt,
    trialProductLabel,
  };
}

/** 查回已提交批次后，按真实批次状态生成下一步提示（不硬编码「待审批」）。 */
export function describeFoundBatchOutcome(state: H6BatchState): { label: string; nextStep: string } {
  const label = H6_STATE_META[state].label;
  switch (state) {
    case "PENDING":
      return { label, nextStep: "等另一位超级管理员在「操作记录与审批」批准后生成。" };
    case "APPROVED":
      return { label, nextStep: "已批准，系统正在排队生成码。" };
    case "GENERATING":
      return { label, nextStep: "正在后台生成码，整批生成完后即可领取。" };
    case "ACTIVE":
      return { label, nextStep: "整批已生成完成，现在可以领取。" };
    case "FAILED":
      return { label, nextStep: "生成中途失败，请由超级管理员在列表中重试或整批作废。" };
    case "REJECTED":
      return { label, nextStep: "这一批已被驳回，不会生成码。" };
    case "WITHDRAWN":
      return { label, nextStep: "这一批已撤回，不会生成码。" };
    case "VOIDED":
      return { label, nextStep: "这一批已作废。" };
    case "EXPIRED":
      return { label, nextStep: "这一批已过期。" };
  }
}
