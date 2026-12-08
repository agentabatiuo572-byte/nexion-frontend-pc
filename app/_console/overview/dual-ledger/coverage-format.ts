/** TX-23：覆盖率和百分点用一位小数与千分位，只用于显示。 */
const coverageNumberFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const formatCoverageNumber = (value: number) => coverageNumberFormat.format(value);

export function smallCoverageDistance(value: number): string | null {
  return value !== 0 && formatCoverageNumber(Math.abs(value)) === "0.0" ? "不足 0.1 个百分点" : null;
}
