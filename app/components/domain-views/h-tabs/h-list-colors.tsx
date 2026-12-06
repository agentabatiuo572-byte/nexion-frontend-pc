import type { ReactNode } from "react";

/** 列表格子里往来的钱（发放、奖励、收益、实付、退款）上青，值是 0 再淡一档（06 VS-17）。单位、「—」不加。 */
export const flowClass = (value: unknown) => /^[-+]?[0,.]+$/.test(String(value ?? "").trim()) ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow";

/** 拼好的金额文字（「12.5 USDT + 3 UVT」）只给数字上色，单位、「+」「；」照旧。 */
export function flowAmounts(text: string): ReactNode[] {
  return text.split(/(\d[\d,]*(?:\.\d+)?)/).map((part, index) => index % 2 ? <span key={index} className={flowClass(part)}>{part}</span> : part);
}
