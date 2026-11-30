"use client";
/** M1 资金视图和 M3 资金流水共用的显示件：提现阶段图标、充值状态的词和颜色、到账核对、单号省略。两处同一套，渲染不变。 */
import { useState } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { CircleCheck, CircleHelp, CircleX, Clock3, Hourglass, LoaderCircle, ScanSearch, Send, Snowflake, Undo2, type LucideIcon } from "lucide-react";
import type { StateTone } from "@/app/components/rd";
import type { WithdrawalStage } from "@/lib/admin/support-funds";
import "./m3-customer-profile.css";

export const STAGE_ICON: Record<WithdrawalStage, LucideIcon> = { REVIEW: Clock3, WAITING: Hourglass, APPROVED: Send, PAYING: LoaderCircle, FROZEN: Snowflake, RECONCILING: ScanSearch, FAILED_UNREFUNDED: CircleX, RETURNED: Undo2, SUCCEEDED: CircleCheck, UNKNOWN: CircleHelp };
export const flowStatusLabels: Record<string, string> = {
  CREATED: "已创建", PENDING: "待处理", CONFIRMING: "确认中", WAITING_CONFIRMATION: "等待确认", OPEN: "待对账",
  SUBMITTED: "已提交", REVIEW_PENDING: "待审核", REVIEWING: "审核中", EXTENDED_HOLD: "延长等待", DELAYED: "已延迟", REVIEW_PASSED: "审核通过", PENDING_CHAIN: "等待链上处理", FROZEN: "已冻结", PROCESSING: "处理中", SENT: "已发出", CHAIN_SUBMITTED: "已广播",
  CONFIRMED: "已确认", CREDITED: "已入账", PAID: "已支付", SUCCESS: "成功", POSTED: "已记账", COMPLETED: "已完成", UNSETTLED: "未结算", MANUAL_REVIEW: "人工复核",
  FAILED: "失败", TX_FAILED: "发送失败", TX_ORPHANED: "链上交易异常", DEAD: "交易状态异常", ADDRESS_INVALID: "地址无效", REVIEW_REJECTED: "审核拒绝", REJECTED: "已拒绝", DECLINED: "支付被拒绝", EXPIRED: "已过期", ABNORMAL: "账务异常",
  CHARGEBACK: "拒付待处理", DISPUTED: "拒付争议中", CHARGEBACK_REVIEW: "拒付复核中", CHARGEBACK_REFUNDED: "拒付已退款", CHARGEBACK_RECOVERED: "拒付已追回", CHARGEBACK_PARTIAL: "拒付部分追回", REFUNDED: "已退款", RETURNED: "已退回", CANCELLED: "已取消",
};
export const flowStatusLabel = (value: unknown) => Object.hasOwn(flowStatusLabels, String(value)) ? flowStatusLabels[String(value)] : "未知";
export const CREDITED_CODES = new Set(["CREDITED", "CONFIRMED", "SUCCESS", "POSTED", "PAID", "COMPLETED"]);
/** 充值行的颜色：已入账绿（筛成只看已入账时灰字加图标，VS-21），拒付要人注意，失败红，进行中蓝，取消、过期、已退款灰。 */
export function depositTone(status: string, onlyCredited: boolean): StateTone {
  if (CREDITED_CODES.has(status)) return onlyCredited ? "neutral" : "ok";
  if (/^(CHARGEBACK|DISPUTED)/.test(status)) return "warn";
  if (["FAILED", "DECLINED", "ABNORMAL"].includes(status)) return "danger";
  if (["CREATED", "PENDING", "CONFIRMING", "WAITING_CONFIRMATION", "PROCESSING"].includes(status)) return "progress";
  if (["EXPIRED", "CANCELLED", "REFUNDED", "RETURNED"].includes(status)) return "done";
  return "neutral";
}
/** 十进制字符串按位对齐后比较 a + b 是否等于 c，不转浮点。 */
export function sumEquals(a: string, b: string, c: string): boolean {
  const scale = Math.max(...[a, b, c].map(v => (v.split(".")[1] ?? "").length));
  const big = (v: string) => { const [i, f = ""] = v.split("."); return BigInt(i + f.padEnd(scale, "0")); };
  try { return big(a) + big(b) === big(c); } catch { return false; }
}
/** 单号中间省略：留前 16 位和后 16 位（boards 03a）；悬停看原生 title，键盘聚焦时出气泡写全文（ST-04、TX-28）。 */
export function OrderNo({ value }: { value: string }) {
  const [focused, setFocused] = useState(false);
  const cut = value.length > 33;
  const text = cut ? value.slice(0, 16) + "…" + value.slice(-16) : value;
  if (!cut) return <span className="m1-funds-no">{value}</span>;
  return <Tooltip.Provider delayDuration={100}><Tooltip.Root open={focused}>
    <Tooltip.Trigger asChild><span className="m1-funds-no" tabIndex={0} title={value} aria-label={"单号 " + value} onFocus={event => setFocused(event.currentTarget.matches(":focus-visible"))} onBlur={() => setFocused(false)}>{text}</span></Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Content className="rd-tip rd-cell-tip m1-funds-no-tip" sideOffset={6}>{value}</Tooltip.Content></Tooltip.Portal>
  </Tooltip.Root></Tooltip.Provider>;
}
