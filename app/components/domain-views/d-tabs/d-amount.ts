/**
 * D 域金额统一小数位与全精度悬停工具（M-04、DESIGN-CORE 红线 3）：
 * - 同一列金额小数位统一（默认 USDT/UVT 两位小数，₫ 整数），纯十进制字符串 + BigInt 舍入，不经过浮点；
 * - 极小非零（0 < |x| < 10^-decimals）写「小于 0.01」/「大于 -0.01」，绝不显示成 0.00；
 * - 完整未舍入原值（含千分位与真实币种）放在 title 与 aria-label。
 */

export interface FixedAmountResult {
  /** 列表展示值（不含币种；极小非零如「小于 0.01」或「+小于 0.01」）。 */
  display: string;
  /** 完整原值（含千分位和可选币种，用于 title / aria-label）。 */
  full?: string;
  /** 是否精确为 0 或空值。 */
  isZero: boolean;
  /** 是否发生了舍入或极小值折叠。 */
  rounded: boolean;
  /** 是否为无法解析的占位文本（如「—」）。 */
  empty: boolean;
}

function expandDecimal(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) return trimmed;
  const sci = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(trimmed);
  if (!sci) return null;
  const [, sign, intPart, fracPart = "", expStr] = sci;
  const exp = Number(expStr);
  if (!Number.isSafeInteger(exp) || Math.abs(exp) > 100) return null;
  const digits = intPart + fracPart;
  const pos = intPart.length + exp;
  if (pos <= 0) return `${sign}0.${"0".repeat(-pos)}${digits}`;
  if (pos >= digits.length) return `${sign}${digits}${"0".repeat(pos - digits.length)}`;
  return `${sign}${digits.slice(0, pos)}.${digits.slice(pos)}`;
}

function addCommas(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function sumDecimalAmounts(amounts: readonly string[]): string | undefined {
  let total = BigInt(0);
  let scale = 0;
  for (const amount of amounts) {
    const expanded = expandDecimal(amount);
    if (expanded === null) return undefined;
    const [whole, fraction = ""] = expanded.split(".");
    if (fraction.length > scale) {
      total *= BigInt(10) ** BigInt(fraction.length - scale);
      scale = fraction.length;
    }
    total += BigInt(whole + fraction.padEnd(scale, "0"));
  }
  const negative = total < BigInt(0);
  const digits = (negative ? -total : total).toString().padStart(scale + 1, "0");
  const decimal = scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  return negative ? `-${decimal}` : decimal;
}

export function formatFixedAmount(
  raw: string | number | null | undefined,
  options: {
    decimals?: number;
    currency?: string;
    signed?: boolean;
  } = {},
): FixedAmountResult {
  const { decimals = 2, currency, signed = false } = options;
  if (raw === null || raw === undefined || raw === "") {
    return { display: "—", isZero: true, rounded: false, empty: true };
  }
  if (typeof raw === "number" && !Number.isFinite(raw)) {
    return { display: "—", isZero: true, rounded: false, empty: true };
  }
  const expanded = expandDecimal(typeof raw === "number" ? String(raw) : raw);
  if (!expanded) {
    return { display: String(raw), isZero: false, rounded: false, empty: false };
  }

  const neg = expanded.startsWith("-");
  const unsigned = expanded.replace(/^[+-]/, "");
  const [rawInt = "0", rawDec = ""] = unsigned.split(".");
  const cleanInt = rawInt.replace(/^0+(?=\d)/, "") || "0";
  const cleanDec = rawDec.replace(/0+$/, "");
  const isZero = cleanInt === "0" && cleanDec === "";

  const signPrefix = isZero ? "" : neg ? "-" : signed ? "+" : "";
  const fullNumber = `${signPrefix}${addCommas(cleanInt)}${cleanDec ? `.${cleanDec}` : ""}`;
  const full = currency ? `${fullNumber} ${currency}` : fullNumber;

  if (isZero) {
    const zeroDisplay = decimals > 0 ? `0.${"0".repeat(decimals)}` : "0";
    return { display: zeroDisplay, full, isZero: true, rounded: false, empty: false };
  }

  if (decimals <= 0) {
    // 整数档（如越南盾）：直接四舍五入到整数
    const roundUp = cleanDec.length > 0 && Number(cleanDec[0]) >= 5;
    let intBig = BigInt(cleanInt);
    if (roundUp) intBig += BigInt(1);
    if (intBig === BigInt(0)) {
      return {
        display: neg ? "大于 -1" : signed ? "+小于 1" : "小于 1",
        full,
        isZero: false,
        rounded: true,
        empty: false,
      };
    }
    return {
      display: `${signPrefix}${addCommas(intBig.toString())}`,
      full,
      isZero: false,
      rounded: cleanDec.length > 0,
      empty: false,
    };
  }

  // 极小非零保护：abs(val) < 10^-decimals 时严禁四舍五入成 0.00
  const paddedHead = (cleanDec + "0".repeat(decimals)).slice(0, decimals);
  const unitThreshold = `0.${"0".repeat(decimals - 1)}1`;
  if (cleanInt === "0" && /^0+$/.test(paddedHead)) {
    return {
      display: neg ? `大于 -${unitThreshold}` : signed ? `+小于 ${unitThreshold}` : `小于 ${unitThreshold}`,
      full,
      isZero: false,
      rounded: true,
      empty: false,
    };
  }

  // 精确十进制四舍五入到固定 decimals 位
  const roundDigit = cleanDec.length > decimals ? Number(cleanDec[decimals]) : 0;
  let intBig = BigInt(cleanInt);
  let decNum = BigInt(paddedHead);
  const scale = BigInt(10) ** BigInt(decimals);
  if (roundDigit >= 5) {
    decNum += BigInt(1);
    if (decNum >= scale) {
      decNum = BigInt(0);
      intBig += BigInt(1);
    }
  }
  const dispInt = addCommas(intBig.toString());
  const dispDec = decNum.toString().padStart(decimals, "0");
  return {
    display: `${signPrefix}${dispInt}.${dispDec}`,
    full,
    isZero: false,
    rounded: cleanDec.length > decimals,
    empty: false,
  };
}

/** 将未舍入的原始金额拼成全精度悬停文本（不做小数截断，适合保留原展示的金额格，如 D2）。 */
export function fullAmountTitle(raw: string | number | null | undefined, currency?: string, signed = false): string | undefined {
  if (raw === null || raw === undefined || raw === "") return undefined;
  const result = formatFixedAmount(raw, { decimals: 2, currency, signed });
  return result.empty ? undefined : result.full;
}
