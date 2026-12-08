/**
 * 机器人详情「资金」页签的文字（画板 05，copy.md「## 05」原样）。
 * 带「（加）」的是 copy 里没有、这次补的（增加和设为两种方式、空状态、本地校验），报告里列出。
 * 下面几个函数给 impl-c7cmd 用：拒绝时的框内错误、成功提示、待确认条的对象和被拒原因。
 */
import { amountDisplay } from "@/lib/format";
import type { RobotAsset } from "@/lib/admin/robots-api";

export type BalanceDirection = "INCREASE" | "DECREASE" | "SET";
export interface BalanceDraft { asset: RobotAsset; direction: BalanceDirection; amount: string }

/** 金额带币种：有几位写几位、千分位（TX-20）。 */
export const money = (value: string, asset: RobotAsset) => `${amountDisplay(value)} ${asset}`;

const VERB: Record<BalanceDirection, string> = { INCREASE: "增加", DECREASE: "扣减", SET: "设为" };
/** 作主语、接「没有」时的说法：设为要接值，这里写「设定」（05 TX-12）。 */
const ACT: Record<BalanceDirection, string> = { INCREASE: "增加", DECREASE: "扣减", SET: "设定" };

export const FUNDS_TEXT = {
  title: "资金流水",
  adjust: "调余额",
  allAssets: "全部币种",
  colTime: "时间",
  colType: "类型",
  colAsset: "币种",
  colAmount: "变动",
  colAfter: "变动后余额",
  emptyTitle: "还没有资金流水", // （加）ST-33 本来没有
  emptyDetail: "有收益、购买、提现或调余额后，会显示在这里。", // （加）
  emptyFilteredTitle: "没有符合条件的流水", // （加）ST-33 筛选后没有
  failTitle: "资金流水加载失败",
  failDetail: "最新流水暂时没读到，重试只重读流水。",
  retry: "重试",
  /** 余额没读到，下面是旧数据（ST-36）：标题和三种第二句（写成功、这次被拒、查到原操作被拒）。 */
  staleTitle: (clock: string) => `以下是 ${clock} 的数据，刷新失败`,
  staleAfterWrite: (direction: BalanceDirection) => `${ACT[direction]}已经生效，最新余额没读到。`,
  staleAfterReject: (direction: BalanceDirection) => `这次${ACT[direction]}没有生效，最新余额没读到。`,
  staleAfterReceipt: "原操作没有生效，最新余额没读到。",
  blockedStale: "最新余额没读到，在上方重试成功后才能调余额",
  blockedFailed: "余额加载失败，重试成功后才能调余额",
  drawerExplain: "确认后立即生效，不用别人审批；机器人的余额不计入兑付覆盖率，也不能充值。",
  asset: "币种",
  direction: "方式",
  amount: "金额",
  verb: VERB,
  needAmount: "先填金额", // （加）金额空着时「调余额」按钮的提示（OP-126 表单条件放按钮提示）
  helpDecrease: (balance: string) => `请输入大于 0 的数，不能超过现在的余额 ${balance}`,
  helpPositive: "请输入大于 0 的数", // （加）增加；扣减时余额没读到
  helpSet: (balance: string) => `请输入 0 或更大的数，现在的余额 ${balance}`, // （加）设为（PRD 第 7 节：非负）
  errorPositive: "要填大于 0 的数", // （加）
  errorNonNegative: "要填 0 或更大的数", // （加）
  errorOver: (balance: string) => `超过现在的余额 ${balance}，请改小金额`,
  drawerNoticeTitle: "最新余额没读到",
  drawerNoticeText: "核对不了当前余额；重试成功后才能调余额。",
  drawerBlocked: "余额没读到，重试成功后才能调余额",
  impact: "App 账单里记为其他类，不显示操作备注；不计入兑付覆盖率。",
  robot: "机器人",
  balanceOf: (asset: RobotAsset) => `${asset} 余额`,
  confirmTitle: (direction: BalanceDirection, nickname: string, asset: RobotAsset) => direction === "DECREASE"
    ? `扣减「${nickname}」的 ${asset}`
    : direction === "INCREASE" ? `给「${nickname}」增加 ${asset}` /* （加） */ : `设定「${nickname}」的 ${asset} 余额` /* （加） */,
  /** 被拒时确认框里的红色标题（写结果）。 */
  rejectedTitle: (direction: BalanceDirection) => `没有${ACT[direction]}`,
  confirmLabel: { DECREASE: "确认扣减", INCREASE: "确认增加", SET: "确认设定" } as Record<BalanceDirection, string>, // 增加、设为（加）
} as const;

/** 扣减被拒（ROBOT_BALANCE_INSUFFICIENT，画板 05 ③⑧）：impl-c7cmd 先重读详情，balanceRead 是重读成功没有。final：再点确认只会被同样拒绝（OP-126）。 */
export function insufficientError(draft: BalanceDraft, balanceRead: boolean) {
  const amount = money(draft.amount, draft.asset);
  return {
    title: "没有扣减",
    text: balanceRead
      ? `余额不够扣 ${amount}，余额已刷新。取消后改小金额再提交。`
      : `余额不够扣 ${amount}。最新余额没读到，取消后在抽屉里重试，读到再改金额提交。`,
    final: true,
  };
}

/** 成功提示（画板 05 ⑤「已扣减 500 UVT」）。 */
export function balanceDoneToast(draft: BalanceDraft) {
  return draft.direction === "SET" ? `已把 ${draft.asset} 余额设为 ${money(draft.amount, draft.asset)}` /* （加） */ : `已${VERB[draft.direction]} ${money(draft.amount, draft.asset)}`;
}

/** 待确认条一行的对象（画板 05 ⑩「扣减 500 UVT」）。 */
export function balancePendingObject(draft: BalanceDraft) {
  return `${VERB[draft.direction]} ${money(draft.amount, draft.asset)}`;
}

/** 查到原操作被拒（画板 05 ⑪⑬）：读到余额时写现在是多少，没读到就不写（P5-04）。 */
export function balanceRejectedLine(draft: BalanceDraft, balanceNow: string | null) {
  const amount = money(draft.amount, draft.asset);
  return balanceNow === null
    ? `原因：余额不够扣 ${amount}。最新余额没读到，已保留你填的内容。`
    : `原因：余额不够扣 ${amount}，现在是 ${money(balanceNow, draft.asset)}。已保留你填的内容。`;
}

/**
 * App 钱包账单的 category 中文名，兼容模拟代理保留的画板分类。
 */
const CATEGORY: Record<string, string> = {
  earn: "算力收益",
  refer: "邀请奖励",
  bonus: "奖励",
  topup: "充值",
  withdraw: "提现",
  purchase: "购买设备",
  refund: "退款",
  swap: "兑换",
  verification: "验证（历史）",
  stake: "质押",
  unstake: "解锁",
  achievement: "成就",
  clawback: "奖励扣回",
  other: "其他",
  earnings: "设备收益",
  commission: "奖励",
  promotion: "推广奖励",
  rank: "等级奖励",
  binary: "团队奖励",
  leadership: "领导奖",
  trial: "试用收益",
  DAILY_CHECK_IN: "签到奖励",
  DAILY_MILESTONE: "连签奖励",
  EARNING_MILESTONE: "收益里程碑奖励",
  QUEST_REWARD: "任务奖励",
  REFERRAL_REWARD: "新人礼和邀新奖励",
  WHEEL_REWARD: "转盘奖励",
  EVENT_REWARD: "活动奖励",
  LEARNING_REWARD: "学习奖励",
  REGISTRATION_GIFT_HOLD: "新人礼（冻结中）",
  EXCHANGE_SWAP: "兑换",
  DEVICE_EARNING: "设备收益",
  TEAM_PURCHASE_REWARD: "团队购买奖励",
  RANK_REWARD: "等级奖励",
  DEVICE_PURCHASE: "购买设备",
  WITHDRAWAL: "提现",
  WITHDRAWAL_REFUND: "提现退款",
  ORDER_REFUND: "订单退款",
  OTHER: "其他",
};
export function billCategory(code: string, amount: string) {
  // The API parser supplies a normalized signed decimal string.
  if (code === "withdrawal") return amount === "0" || amount.startsWith("-") ? "提现" : "提现退回";
  return Object.hasOwn(CATEGORY, code) ? CATEGORY[code] : CATEGORY.other;
}
