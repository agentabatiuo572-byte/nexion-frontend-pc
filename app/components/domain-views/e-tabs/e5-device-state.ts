import { CirclePause, PowerOff, type LucideIcon } from "lucide-react";
import { GIFT_CODE_TRIAL_REASON, isGiftCodeTrial } from "@/lib/admin/device-source";
import { canActivateE5Device, type E5Device, type E5SimState } from "@/lib/admin/e5-client";
import type { StateTone } from "@/app/components/rd";

const TASK_REASON_TEXT: Readonly<Record<string, string>> = {
  ArithmeticException: "任务处理时发生计算错误",
  IllegalArgumentException: "任务数据不符合处理要求",
  SIMULATED_WALLET_UNAVAILABLE: "暂时无法读取钱包信息",
  SIMULATED_TASK_WALLET_CHANGED: "钱包信息已变更，暂时无法结算收益",
  SIMULATED_TASK_CREDIT_CONFLICT: "收益入账核对未通过",
  MONTHLY_TARGET_CREDIT_CONFLICT: "收益入账核对未通过",
  SIMULATED_TASK_SETTLEMENT_CONFLICT: "任务结算状态不一致",
  SIMULATED_TASK_IDENTITY_CONFLICT: "任务记录与设备状态不一致",
  SIMULATED_RUNTIME_IDENTITY_CONFLICT: "设备运行状态不一致",
  SIMULATED_TASK_CREATION_CONFLICT: "任务暂未创建成功",
  SIMULATED_LEGACY_NOT_DRAINED: "旧任务尚未结清",
  SKU_POOL_TARGET_REQUIRED: "商品任务池缺少收益目标设置",
  DEVICE_PAUSED: "设备已暂停",
  DEVICE_STOPPED: "设备已停止",
  AFTER_CURRENT: "当前任务结束后已停用",
  ORDER_REFUND: "设备订单已退款",
  PROMOTION_REFUND: "设备赠送已撤销",
  DEVICE_REPLACED: "设备已置换",
};

export function e5TaskReasonText(raw: E5Device["simLastError"]): string {
  const code = raw?.trim();
  if (!code) return "—";
  return Object.hasOwn(TASK_REASON_TEXT, code) ? TASK_REASON_TEXT[code] : "系统暂时无法处理这项任务";
}

export const E5_STATES: Record<E5SimState, { label: string; tone: StateTone; reason: string; icon?: LucideIcon }> = {
  WAITING_ACTIVATION: { label: "待激活", tone: "neutral", reason: "点「激活」或申请强制激活，以行上的操作为准；每人最多 6 台，包含手机。" },
  WAITING_INIT: { label: "等待初始化", tone: "progress", reason: "系统会自动开始，无需操作。" },
  LEGACY_PENDING: { label: "旧任务未结清", tone: "warn", reason: "先核对旧任务；结清前不接新单，改任务池配置不能解决。" },
  RUNNING: { label: "运行中", tone: "ok", reason: "当前任务为空不代表设备没有运行。" },
  WAITING_CONFIG: { label: "等待配置", tone: "warn", reason: "没有可用任务，请去任务池核对。停跑期间不计收益、不补发。" },
  PAUSED: { icon: CirclePause, label: "已暂停", tone: "neutral", reason: "按暂停原因核对；停跑期间不计收益，之后也不补发。" },
  CLOSING: { label: "停用中", tone: "progress", reason: "当前单结束后停用，仍占设备名额，不再接新任务。" },
  STOPPED: { label: "已停用", tone: "done", reason: "设备已停止。仍归原用户的可以申请强制激活，运营用「设备回收」回收的可以申请撤销回收；记录了置换、退役、退款或赠送撤销的不能。" },
  UNBOUND: { label: "已解绑", tone: "done", reason: "已不归原用户，不能再激活。" },
  ERROR: { label: "出错重试中", tone: "danger", reason: "系统每 30 秒自动重试，错误原因和下次重试时间见设备详情。" },
  SIM_OFF: { icon: PowerOff, label: "任务已关闭", tone: "neutral", reason: "任务已关闭，本页只读。" },
};

/**
 * 停用、解绑这类设备：按归属说清还能不能再激活（和行上的入口用同一个判断）；读不到归属时保留旧说法。
 * 早期解绑、但仍归原用户的设备后端允许强制激活，所以不叫「已解绑」。
 * 审批申请里的原状态和页面显示的用同一个 label。
 */
function stoppedNote(d: Pick<E5Device, "simState" | "rawStatus" | "ownershipStatus" | "pausedReason" | "sourceChannel">, phone = false): { label: string; sub?: string; reason: string } {
  const raw = d.rawStatus.trim().toUpperCase();
  if (isGiftCodeTrial(d.sourceChannel)) return { label: d.simState === "UNBOUND" ? "已解绑" : "已停用", reason: GIFT_CODE_TRIAL_REASON };
  const again = "可以重新激活";
  if (canActivateE5Device(d)) return { label: "已停用", sub: again, reason: "设备已停用；要再用可以点「激活」，每人最多 6 台，包含手机。" };
  if (canActivateE5Device(d, true)) return { label: "已停用", sub: again, reason: raw === "UNBOUND" ? "早期解绑的设备，仍归原用户；可以申请强制激活，另一位超级管理员批准后生效。" : "设备已停用；要再用可以申请强制激活，另一位超级管理员批准后生效。" };
  if (d.ownershipStatus === "UNBOUND" || d.simState === "UNBOUND" || raw === "UNBOUND") return { label: "已解绑", sub: "不能再激活", reason: E5_STATES.UNBOUND.reason };
  // 后台不开放手机的撤销回收（E6 没有这项操作）。
  if (raw === "RECYCLED" && d.ownershipStatus === "OWNED" && phone) return { label: "已停用", sub: "已回收，不能再激活", reason: "运营在后台回收了这台手机，仍归原用户；后台不提供手机的撤销回收。" };
  if (raw === "RECYCLED" && d.ownershipStatus === "OWNED") return d.pausedReason.trim().toLowerCase() === "replace"
    ? { label: "已停用", sub: "已回收并记录置换，不能撤销", reason: "运营在后台回收并记录了置换，仍归原用户；这类设备撤销后也不会恢复派单，暂不支持撤销回收。" }
    : { label: "已停用", sub: "已回收，可以撤销回收", reason: "运营在后台回收了这台设备，仍归原用户；回收错了可以申请撤销回收，另一位超级管理员批准后生效。" };
  if (d.ownershipStatus === "RECYCLED" || raw === "RECYCLED") return { label: "已停用", sub: "已回收，不能再激活", reason: "设备已在置换中回收，不能再激活。" };
  if (raw === "RETIRED") return { label: "已停用", sub: "已退役，不能再激活", reason: "设备已退役，不能再激活。" };
  if (d.ownershipStatus === "REFUNDED") return { label: "已停用", sub: "订单已退款，不能再激活", reason: "这台设备的购买订单已退款，不能再激活。" };
  if (d.ownershipStatus === "REVOKED") return { label: "已停用", sub: "赠送已撤销，不能再激活", reason: "这台是活动赠送的设备，赠送已撤销，不能再激活。" };
  if (d.ownershipStatus !== null && d.ownershipStatus !== "OWNED") return { label: "已停用", sub: "不能再激活", reason: "设备已不归原用户，不能再激活。" };
  return { label: "已停用", reason: "设备已停止运行，这页不能重新激活。" };
}

/**
 * 激活说明与行上的入口共用归属和原始状态判断；缺少归属时保留旧规则。
 * label 是列表、详情、确认框里显示的状态（不传时用 E5_STATES），sub 是列表里状态下面的一行，reason 是详情里的说明。
 */
export function e5StateNote(d: Pick<E5Device, "simState" | "rawStatus" | "ownershipStatus" | "pausedReason" | "sourceChannel">): { label?: string; sub?: string; reason: string } {
  const raw = d.rawStatus.trim().toUpperCase();
  if (d.simState === "WAITING_ACTIVATION") {
    if (isGiftCodeTrial(d.sourceChannel)) return { reason: GIFT_CODE_TRIAL_REASON };
    if (canActivateE5Device(d)) return { reason: "可以点「激活」；每人最多 6 台，包含手机。" };
    if (raw === "INACTIVE" && canActivateE5Device(d, true)) return { reason: "不能直接激活，可以申请强制激活，批准后生效；每人最多 6 台，包含手机。" };
    return { reason: "这台设备不能在这页激活。" };
  }
  if (d.simState === "STOPPED" || d.simState === "UNBOUND") return stoppedNote(d);
  return { reason: d.simState ? E5_STATES[d.simState].reason : "" };
}

/** E6 的手机没有设备进度，停用、解绑的几种按同一套叫法显示。 */
export const e5StoppedNote = (d: Parameters<typeof stoppedNote>[0]) => stoppedNote(d, true);
