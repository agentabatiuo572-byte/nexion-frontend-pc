/**
 * 列表按信息类别分色（06 VS-17）：钱和等级的数字或短词加 rd-cat-*，钱是 0 时再加 rd-cat-zero；单位跟在后面，弱文字色。
 * 「—」和不是数的文字（「暂时无法估值」）原样返回，不上色、不带单位。只管显示，F 域各页的格子、第二行和详情字段共用。
 */
import type { ReactNode } from "react";

const NUMBER = /^[-+]?[\d,]+(?:\.\d+)?$/;

export function Cat({ kind, value, unit }: { kind: "hold" | "flow" | "level"; value: string; unit?: ReactNode }) {
  if (kind === "level" ? !value || value === "—" : !NUMBER.test(value)) return <>{value}</>;
  const zero = kind !== "level" && Number(value.replace(/,/g, "")) === 0;
  return <><span className={zero ? `rd-cat-${kind} rd-cat-zero` : `rd-cat-${kind}`}>{value}</span>{unit ? <span className="rd-weak">{" "}{unit}</span> : null}</>;
}
