import { amountDisplay } from "@/lib/format";

const ZERO = BigInt(0);

/** Align both decimal strings before comparing or subtracting them. */
export function decimalValues(current: string | number, previous: string | number) {
  const [currentWhole, currentFraction = ""] = amountDisplay(current).replaceAll(",", "").split(".");
  const [previousWhole, previousFraction = ""] = amountDisplay(previous).replaceAll(",", "").split(".");
  const scale = Math.max(currentFraction.length, previousFraction.length);
  const currentUnits = BigInt(currentWhole + currentFraction.padEnd(scale, "0"));
  const previousUnits = BigInt(previousWhole + previousFraction.padEnd(scale, "0"));
  return { currentUnits, previousUnits, difference: currentUnits - previousUnits, scale };
}

export function absoluteUnitsText(units: bigint, scale: number) {
  const digits = (units < ZERO ? -units : units).toString().padStart(scale + 1, "0");
  return scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

export function moneyDisplayParts(raw: string) {
  const { currentUnits, scale } = decimalValues(raw, "0");
  const [whole, fraction = ""] = absoluteUnitsText(currentUnits, scale).split(".");
  const wholeCents = BigInt(whole + fraction.slice(0, 2).padEnd(2, "0"));
  const cents = wholeCents + BigInt((fraction[2] ?? "0") >= "5" ? 1 : 0);
  const rounded = cents.toString().padStart(3, "0");
  const sign = currentUnits < ZERO ? "-" : currentUnits > ZERO ? "+" : "";
  return { sign, whole: amountDisplay(rounded.slice(0, -2)), fraction: rounded.slice(-2), small: currentUnits !== ZERO && wholeCents === ZERO };
}
