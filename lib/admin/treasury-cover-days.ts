import { formatAdminApiError } from "./error-messages";

export const NO_DUE_COVERAGE_COPY = "当前窗口无到期兑付，不计算覆盖天数";
export const COVER_UNCOMPUTABLE_COPY = "覆盖天数不可计算";

export interface TreasuryWaterLevelContract {
  dueUsdt7d?: string;
  coverDaysComputable?: boolean;
}

/** B279 的七天原累计保留十进制原文，缺省表示旧回包。 */
export function isOptionalTreasuryDueUsdt7d(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value));
}

/** B279 新字段可缺省，旧后端仍用原来的水位判断。 */
export function parseTreasuryWaterLevelContract(water: Record<string, unknown>): TreasuryWaterLevelContract {
  const { dueUsdt7d, coverDaysComputable } = water;
  if (!isOptionalTreasuryDueUsdt7d(dueUsdt7d)
    || (coverDaysComputable !== undefined && typeof coverDaysComputable !== "boolean")) {
    const code = "TREASURY_WATER_LEVEL_RESPONSE_INVALID";
    throw new Error(formatAdminApiError(code, code, "read"));
  }
  return { dueUsdt7d, coverDaysComputable };
}

/** 够付一年以上时天数没有判断价值，写「1 年以上」；精确值放在口径说明里。 */
export function coverDaysText(reserveCoverDays: number) {
  return reserveCoverDays >= 365 ? "1 年以上" : `${Math.floor(reserveCoverDays).toLocaleString("en-US")} 天`;
}

export function formatReserveCoverDays(cumulativeDueUsdt: number, reserveCoverDays: number) {
  return cumulativeDueUsdt === 0
    ? NO_DUE_COVERAGE_COPY
    : `可覆盖 ${coverDaysText(reserveCoverDays)}`;
}
