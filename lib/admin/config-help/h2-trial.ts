/**
 * 免费试用设置的配置项说明（CP-87、CP-88，TX-36）。按参数键取，内容来自 PRD 和后端、App 代码，
 * 写不准的不写，列在重构说明的「待确认」里（DP-33）。后端多返回的键没有这里的说明时，页面用接口的名字和说明兜底。
 */

export interface TrialParamHelp {
  /** 页面上的名字，不写时用接口的名字。 */
  label?: string;
  /** 这是什么，不超过 25 字。 */
  what: string;
  /** 什么时候生效。 */
  when: string;
  /** 谁按它算：有按设备优惠时，默认值管哪些设备（写在说明气泡的「备注」一行）。 */
  who?: string;
  /** 这项改了影响谁，写在修改框的标题行（OP-48）。生效时间已在标签上，不写第二遍。 */
  impact?: string;
  /** 怎么填，放修改框：单位和范围。 */
  how?: string;
  /** 怎么填的其余说明，收进修改框里的提示图标（DP-06）。 */
  howMore?: string;
  /** 显示位置，只写核对过的。 */
  where?: string;
  /** 修改框的输入类型和范围，范围和后端一致。 */
  input?: { unit: string; min: number; max: number; step?: number };
  /** 页面单位和接口单位的倍数：页面写秒、接口存毫秒时是 1000。 */
  scale?: number;
  /** 改了会怎样，随输入变化。 */
  whatIf?: (value: string) => string;
  /** 这个值不能用时的原因：写在输入框下面，提交也拦下。 */
  reject?: (value: string) => string | undefined;
}

const NEW_TRIAL = "立即生效，只影响新试用";
const AT_PURCHASE = "立即生效，购买时按新值算";
const USDT_RANGE = { unit: "USDT", min: 0, max: 1_000_000 };

export const TRIAL_PARAM_HELP: Record<string, TrialParamHelp> = {
  trialProductId: {
    what: "用户免费试用的是哪台设备",
    when: NEW_TRIAL,
    impact: "之后开始的试用用新商品，进行中的不变",
    howMore: "只能选「商品管理与上架条件」里勾选了「免费试用设置可选」的在售实物商品；试用价格就是该商品的当前售价。",
    where: "App 首页「我的福利」的试用卡、领取弹窗「试用设备」",
  },
  trialDays: {
    what: "一次免费试用持续几天",
    when: NEW_TRIAL,
    impact: "之后开始的试用按新天数，进行中的不变",
    how: "整数，1–90 天。",
    where: "App 用户主动领取时，确认面板的「N 天免费试用」",
    input: { unit: "天", min: 1, max: 90, step: 1 },
    whatIf: (value) => `改成 ${value}：之后开始的试用持续 ${value} 天。`,
  },
  seatsLeftToday: {
    what: "每天最多多少人能开始试用",
    when: "立即生效，今天已领的算在内",
    impact: "今天和之后每天的名额都按新上限，今天已领的算在内",
    how: "整数，0–1,000,000 人。",
    howMore: "这是每天可领取试用的人数上限，不是实际剩余。",
    where: "App 首页「我的福利」的新领取入口；名额用完后，已有试用进度或抵扣卡仍显示",
    input: { unit: "人", min: 0, max: 1_000_000, step: 1 },
    whatIf: (value) => (value === "0" ? "改成 0：不能开始新试用，App 已有试用进度或抵扣卡仍显示。" : `改成 ${value}：今天最多 ${value} 人开始试用，已领的算在内。`),
  },
  discountRate: {
    label: "购买减价比例",
    what: "试用转购买时，售价减掉的比例",
    when: AT_PURCHASE,
    impact: "用户购买时按新比例算，进行中的试用也一样",
    how: "0–100 的百分比，0.5 就是减 0.5%，15 就是减 15%。",
    howMore: "实际减的钱不超过「购买减价上限」，和试用抵扣金、提前购买立减叠加。",
    where: "App 结算页「试用折扣」这一行",
    input: { unit: "%", min: 0, max: 100 },
    whatIf: (value) => (Number(value) === 0 ? "改成 0：用户购买时没有购买减价。" : `改成 ${value}：用户购买时售价减 ${value}%，不超过购买减价上限。`),
  },
  discountCapUSD: {
    label: "购买减价上限",
    what: "购买减价最多减多少钱",
    when: AT_PURCHASE,
    impact: "用户购买时按新上限算，进行中的试用也一样",
    how: "0–1,000,000 USDT。",
    howMore: "只管购买减价这一项，不管试用抵扣金和提前购买立减。",
    where: "App 运行并检查试用状态时，剩余 24 小时内提示「现在购买最高抵」；试用详情也展示折扣上限",
    input: USDT_RANGE,
    whatIf: (value) => `改成 ${value}：购买减价最多减 ${value} USDT。`,
  },
  trialOffsetCapUSD: {
    label: "试用抵扣金上限",
    what: "试用收益最多能抵多少购机款",
    when: "立即生效，按领取时的设置算",
    impact: "之后领取的试用按新上限，已领取的不变",
    how: "0–1,000,000 USDT，填 0 不抵扣。",
    howMore: "只管试用收益能抵多少，和购买减价、提前购买立减叠加。",
    where: "App 领取弹窗「最高」金额、我的 › 试用页规则",
    input: USDT_RANGE,
    whatIf: (value) => (value.trim() === "" ? "不设上限：之后领取的试用，试用抵扣金不封顶。" : `改成 ${value}：之后领取的试用，试用收益最多抵 ${value} USDT。`),
  },
  graceDays: {
    what: "试用到期后还能用试用抵扣金购买的天数",
    when: "立即生效，只影响之后新领取或重新领取的试用",
    impact: "之后新领取或重新领取的试用，宽限期按新天数；已有试用按领取时的天数",
    how: "整数，0–30 天。",
    where: "App 试用详情宽限期的「收益保留」倒计时与到期时间",
    input: { unit: "天", min: 0, max: 30, step: 1 },
    whatIf: (value) => (Number(value) === 0 ? "改成 0：之后新领取或重新领取的试用，到期后不能再用试用抵扣金购买。" : `改成 ${value}：之后新领取或重新领取的试用，到期后 ${value} 天内还能用试用抵扣金购买。`),
  },
  cooldownDays: {
    what: "试用取消或到期结束后多少天内不能再领",
    when: "立即生效，只影响之后结束的试用",
    impact: "之后结束的试用按新天数，已在等待的不变",
    how: "整数，1–365 天。",
    where: "App 试用页在冷却期内展示结束说明，不显示冷却倒计时",
    // 0 按 1 天算（positiveInt）。
    input: { unit: "天", min: 1, max: 365, step: 1 },
    whatIf: (value) => `改成 ${value}：之后结束的试用要等 ${value} 天才能再领。`,
  },
  earlyPurchaseDiscountUSD: {
    what: "试用期内购买再减的固定金额",
    when: AT_PURCHASE,
    impact: "符合提前购机条件时减少本单应付金额",
    how: "0–100 USDT，最多两位小数，填 0 取消购机立减。",
    howMore: "符合条件的用户在原试用期内购机，按原试用天数结算收益。立减在其他优惠之后扣，应付最低为 0。抵扣只用已累计 USDT，结余购后进钱包。",
    where: "App 和 H5 Lite 的试用详情与结算页，按本单实际立减显示",
    input: { unit: "USDT", min: 0, max: 100, step: 0.01 },
    whatIf: (value) => (Number(value) === 0 ? "填 0 取消购机立减。符合条件的提前购机仍按整期结算试用收益。" : `符合提前购买条件时，应付再减 ${value} USDT，最多减到 0。`),
  },
  shadowDailyUSD: {
    what: "商品没配日收益时，试用每天按这个算",
    when: NEW_TRIAL,
    impact: "只影响商品没配日收益时之后开始的试用，进行中的不变",
    how: "0–1,000,000 USDT。",
    where: "App 领取弹窗「按每日」金额",
    input: USDT_RANGE,
    whatIf: (value) => `改成 ${value}：商品没配日收益时，之后开始的试用每天按 ${value} USDT 累积。`,
  },
  shadowDailyNEX: {
    what: "商品没配日收益时，试用每天的 UVT",
    when: NEW_TRIAL,
    impact: "只影响商品没配日收益时之后开始的试用，进行中的不变",
    how: "0–1,000,000 UVT。",
    input: { unit: "UVT", min: 0, max: 1_000_000 },
    whatIf: (value) => `改成 ${value}：商品没配日收益时，之后开始的试用每天按 ${value} UVT 累积。`,
  },
  phaseOpen: { what: "这个运营阶段开不开放试用", when: "跟随「运营阶段设置」" },
  trialPriceUSD: { what: "试用设备的购买价", when: "跟随所选商品的售价" },
  chargeFailRate: { what: "系统内部参数，页面不显示真实值", when: "只由系统判定，这里不能修改" },
};

const LEGACY_TRIAL_PARAM_COPY: Record<string, Partial<TrialParamHelp>> = {
  discountRate: { howMore: "实际减的钱不超过「购买减价上限」，和试用收益抵扣、提前购买立减叠加。" },
  discountCapUSD: { howMore: "只管购买减价这一项，不管试用收益抵扣和提前购买立减。" },
  trialOffsetCapUSD: {
    whatIf: (value) => (value.trim() === "" ? "不设上限：之后领取的试用，试用收益抵扣不封顶。" : `改成 ${value}：之后领取的试用，试用收益最多抵 ${value} USDT。`),
  },
  graceDays: {
    what: "试用到期后还能用抵扣金购买的天数",
    whatIf: (value) => (Number(value) === 0 ? "改成 0：之后新领取或重新领取的试用，到期后不能再用抵扣金购买。" : `改成 ${value}：之后新领取或重新领取的试用，到期后 ${value} 天内还能用抵扣金购买。`),
  },
};

/**
 * 读取带「支持按设备优惠」标识时（B125）：三项改作默认值，名字和 App 票据一致（PLAN 三.5、画板 ⑥）。
 * 没有标识时不用这一层，页面文字和以前一样。
 */
const PRICING_TRIAL_PARAM_COPY: Record<string, Partial<TrialParamHelp>> = {
  discountRate: {
    label: "试用期折扣比例",
    what: "试用转购时售价减掉的比例（默认值）",
    who: "用户本人的试用设备，和折扣跟随默认的设备按它算",
    when: "立即生效，购买时按新值算，进行中的试用也一样",
    impact: "按默认算的购买改用新比例，进行中的试用也一样",
    howMore: "实际减的钱不超过「试用期折扣上限」，和试用抵扣金、专享立减叠加。",
    where: "App 票据「试用期折扣」",
    whatIf: (value) => (Number(value) === 0 ? "改成 0：按默认折扣购买时，没有试用期折扣。" : `改成 ${value}：跟随默认的设备购买时售价减 ${value}%，不超过试用期折扣上限。`),
  },
  discountCapUSD: {
    label: "试用期折扣上限",
    what: "试用期折扣最多减多少钱（默认值）",
    who: "用户本人的试用设备，和折扣跟随默认的设备按它算",
    when: "立即生效，购买时按新值算，进行中的试用也一样",
    impact: "按默认算的购买改用新上限，进行中的试用也一样",
    howMore: "只管试用期折扣这一项，不管试用抵扣金和专享立减。",
    where: "App「试用期折扣」里的「最高」；用户本人的试用设备剩 24 小时提示「现在购买最高抵」",
    whatIf: (value) => `改成 ${value}：跟随默认的设备，试用期折扣最多减 ${value} USDT。`,
  },
  earlyPurchaseDiscountUSD: {
    label: "专享立减",
    what: "试用期内购买再减的金额（默认值）",
    who: "用户本人的试用设备，和立减跟随默认的设备按它算",
    when: "立即生效，购买时按新值算，进行中的试用也一样",
    impact: "按默认算的提前购买，立减改为新金额",
    how: "0–100 USDT，最多两位小数。",
    howMore: "默认值只管用户本人的试用设备和立减跟随默认的设备。符合条件的用户在原试用期内提前购买，按原试用天数结算收益。立减在其他优惠之后扣，应付最低为 0。抵扣只用已累计 USDT，结余购后进钱包。",
    where: "App 票据「专享立减」",
    whatIf: (value) => (Number(value) === 0 ? "改成 0：取消按默认计算的专享立减，符合条件的提前购买仍按整期结算。" : `改成 ${value}：跟随默认的设备提前购买时最多再减 ${value} USDT。`),
  },
  trialOffsetCapUSD: { howMore: "只管试用收益能抵多少，和试用期折扣、专享立减叠加。" },
};

export function trialParamHelp(key: string, hasBuyList: boolean, pricing = false) {
  const help = TRIAL_PARAM_HELP[key];
  const legacy = LEGACY_TRIAL_PARAM_COPY[key];
  const priced = PRICING_TRIAL_PARAM_COPY[key];
  if (pricing && help && priced) return { ...help, ...priced };
  return !hasBuyList && help && legacy ? { ...help, ...legacy } : help;
}

/** 有按设备优惠时这三项是默认值：改它们的确认框按所改的那一组数「一起变／不变」（PLAN 三.5）。 */
export const PRICING_DEFAULT_GROUP: Record<string, "折扣" | "立减"> = { discountRate: "折扣", discountCapUSD: "折扣", earlyPurchaseDiscountUSD: "立减" };

/** 常改参数，一屏约 6 项（DP-15）；其余可写的进高级设置。 */
export const COMMON_TRIAL_PARAMS = ["trialProductId", "trialDays", "seatsLeftToday", "discountRate", "discountCapUSD", "trialOffsetCapUSD"] as const;

/** 高级设置里的两组。接口多给的键放「其他」。 */
export const ADVANCED_TRIAL_GROUPS = [
  { title: "试用周期", keys: ["graceDays", "cooldownDays"] },
  { title: "收益与立减", keys: ["earlyPurchaseDiscountUSD", "shadowDailyUSD", "shadowDailyNEX"] },
] as const;

/** 试用记录七种状态的白话解释（DP-35）。 */
export const TRIAL_STATE_HELP: Record<string, string> = {
  idle: "用户还没开始这次试用。",
  active: "试用进行中，收益在累积，用户可以提前购买或取消。",
  grace: "试用期已到，设备停止产出；宽限期内用户还能用试用抵扣金购买。这是正常状态，到期系统自动结束，不扣款，不用处理。",
  extended: "这条试用延长过，到期时间以这条记录为准，不用处理。",
  cancelled: "已结束，没有转成购买。再次试用要等冷却期过去。",
  redeemed: "已结束，用户买下了设备。",
  failed: "已结束，扣款没有成功，这条不用处理。原因看操作记录。",
};
