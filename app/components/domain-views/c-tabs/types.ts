/**
 * C 域视图层契约 —— 复用 K 域三类弹窗原语 + D 域 logAudit 扩展(语义同 DCtx):
 *  - ActionConfirmReq = 操作确认(调参传 edit 显示「目标新值」,处置不传 —— 操作确认 显式 edit 契约同全域;
 *    凭据铁律:密码重置 / 关 2FA 绝不传 edit,杜绝任何可输密码的字段);
 *  - ConfirmReq = 普通确认(强制登出 / 踢线 / 触发复审 / 短锁解锁 / 挂起撤销 / 导出 —— 仍需操作确认但强制留痕,可带必填原因);
 *  - C 域处置统一走后端 user360/admin-users 接口,A2 留痕由接口链路负责。
 */
import type { DCtx } from "../d-tabs/types";

export type { ActionConfirmReq, ConfirmReq, ConfirmChip } from "../k-tabs/types";

export type CCtx = DCtx & { closeConfirms: () => void };

/** 「状态」列和「状态」字段里写「未知」，不写「状态未知」（05 TX-40）；前面没有「状态」二字的地方照旧写全。 */
export const statusCell = (label: string) => (label === "状态未知" ? "未知" : label);

/** 列表格子的类别色（06 VS-17）：hold 持有的钱（金）、flow 往来的钱（青）、level 等级（紫），值是 0 再淡一档。只加在数字或短词上，单位、笔数、「—」「无」不加。 */
export const catClass = (kind: "hold" | "flow" | "level", value: string) => `rd-cat-${kind}${/^[+-]?0(\.0+)?$/.test(value) ? " rd-cat-zero" : ""}`;
