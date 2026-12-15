/**
 * H 域视图层契约 —— 复用 K 域三类弹窗原语:
 *  - ActionConfirmReq = 操作确认(H1 dial / Phase 切换 / 沙盒 / H2 敏感参数 🔥 / 强制取消/扣款 /
 *    H3 任务清单/奖励/倍率 / H4 活动 / 转盘 / geo / H5 幸运概率 / 里程碑 / Power-Ups);
 *    显式 edit 契约:调参传 edit:{kind:"text",current};纯处置(下架/急停/上下架)不传 edit。
 *  - ConfirmReq = 普通确认(H1 沙盒预览 / H2 非敏感参数直改+原因必填 / H2 取消);
 *  - H 域真写统一走后端 /api/admin/growth/*,不再以 platform-config/localStorage 作为有效数据源。
 * H 域 amplifies 多处:H1 放松方向 dial(降冷却 cooldown / 降惩罚费率 nexGate / 升封顶 binaryCap)/
 *   H3 升任务奖励 / H4 活动升奖励 / H4 转盘真实奖 / H5 幸运升概率 / H5 升里程碑奖励 / H5 收益里程碑升 NEX 奖励 / 降门槛 / H5 Power-Ups。
 * H2 amplifies 不挂(SPEC §0 注:试用收益是折扣不是负债,Model A 拆分;失败概率为内部参数)。
 * 四道前置闸(H2):资格统一裁决 / 30 天冷却 / K2 循环阻断 / 扣款幂等。
 * 三道护栏(H4 转盘):概率合计 = 100、档位 ∈ [2,12]、真实奖过 B1 红线 → 422。
 */
import type { ConfirmReq } from "../k-tabs/types";
import type { DCtx } from "../d-tabs/types";
import type { ActionConfirmReq as BaseActionConfirmReq } from "../k-tabs/types";
import type { BusinessFormValue, IconName, InlineOperationApproval } from "../design-kit";
import type { ToastKind } from "@/lib/store/ui";
import type { H6Access } from "@/lib/admin/h6-contract";

export type { ConfirmReq, ConfirmChip } from "../k-tabs/types";

export type ActionConfirmReq = BaseActionConfirmReq & { rebaseValue?: string; inlineApproval?: InlineOperationApproval; reasonPolicyOptional?: boolean;
  /** 标题前的图标：不传时改值框用滑杆、其余用盾牌（VS-101）。 */
  icon?: IconName;
  /** 确认按钮随填的值变：走审批的写「提交审批」（OP-43）。第二个参数是多字段表单现在填的值。 */
  confirmLabelForValue?: (value?: string, businessValue?: BusinessFormValue) => string };

export type HCtx = Omit<DCtx, "openActionConfirm" | "toast"> & {
  closeConfirm?: (req?: ConfirmReq) => void;
  toast: (message: string, kind?: ToastKind) => void;
  openActionConfirm: (req: ActionConfirmReq | null) => void;
  /** Read-only: the shell's action confirm is open, so its error is already shown inside the dialog. */
  confirmOpen?: boolean;
  currentActionConfirm: () => ActionConfirmReq | null;
  /** UI convenience only; the backend remains the final authority boundary. */
  can: (authority: string) => boolean;
};

/** H6 不提供通用 can，敏感操作统一按 access.action 和当前对象判断。 */
export type H6Ctx = Pick<HCtx, "toast" | "openActionConfirm" | "confirmOpen" | "currentActionConfirm"> & {
  access: H6Access;
};
