/**
 * 状态句的取句规则（B0 重构说明 5.3）。不新增算法，只从现有结果里挑最严重的一条。
 * 从上到下取第一条命中的。没有读权限的条件传 false，不算读取失败。
 * 一屏只有一条结论横幅（VS-23）：资金告警和资金注意把可覆盖天数写进这句话，建议写在第二行，待处理件数不进横幅，待处理列表就在下面。
 */
import type { B2WaterLevel } from "@/lib/admin/b2-client";

/** 资金三档，覆盖率和水位等级取更差的一个（决定 4）。 */
export type FundLevel = "ok" | "warn" | "danger";

export function fundLevel(coverage: { ratio: number; redline: number; healthy: number; breached?: boolean } | null, tier: B2WaterLevel["tier"] | null): FundLevel {
  if ((coverage && (coverage.breached ?? coverage.ratio < coverage.redline)) || tier === "DANGER") return "danger";
  if ((coverage && coverage.ratio < coverage.healthy) || tier === "WARNING") return "warn";
  return "ok";
}

export type StatusSentence = {
  state: "ok" | "neutral" | "warn" | "danger" | "unknown";
  strong?: boolean;
  text: string;
  /** 第二行：建议、该做什么。 */
  hint?: string;
  /** 这句话怎么算、为什么：收进句尾的提示图标（DP-06）。 */
  explain?: string;
  /** 这句话说的是业务开关，页面给去开关页的入口。 */
  aboutSwitch?: boolean;
  /** 这句话说的是资金，页面给去资金总览的入口。 */
  aboutFund?: boolean;
  /** 主句或次行提到提现压力，页面给滚到「风险与开关」卡片的入口。 */
  aboutRisk?: boolean;
  aboutRiskFeed?: boolean;
  /** 这句话说的是资金数据读取失败，横幅和受影响的卡片各自显示失败和重试。 */
  fundFailed?: boolean;
};

const riskFeedUnavailableDetails = {
  aboutRiskFeed: true,
  explain: "首页的风险汇总要有「资金与应付款总览」的查看权限，你的账号没有。待处理的风险到风险提醒看。",
};

const pressureRedline = {
  text: "提现压力到红线，先看风险与开关",
  explain: "近 24 小时提现申请或待提现总额占储备的比例到了红线。",
  aboutRisk: true,
};

export function statusSentence(input: {
  belowRedline: boolean;
  tier: B2WaterLevel["tier"] | null;
  /** 「可覆盖 5 天」这种话，读到了才有。 */
  days: string | null;
  /** 资金告警和资金注意时的建议，写在第二行。 */
  advice: string | null;
  /** p0 风险条目和已逾期的紧急开关补录，这些行本身就在待处理里。 */
  urgentRows: number;
  fundFailed: boolean;
  waterMismatch?: boolean;
  /** 近 24 小时提现申请和待提现总额占储备，到黄线或红线（现有阈值）。 */
  pressure: "ok" | "warn" | "danger";
  withdrawClosed: boolean;
  withdrawUnset: boolean;
  /** 待处理里说的就是这个开关的行，「另有」不算它。 */
  withdrawRows: number;
  belowHealthy: boolean;
  /** 待处理行数，不含读取失败的行。 */
  pendingRows: number;
  /** 风险提醒可达，但首页缺少读取风控汇总所需的资金读权。 */
  riskFeedUnavailable: boolean;
  /** 资金结论读到了而且是正常，第 7 句才写「资金安全」，提现关着时才能说不是钱的问题。 */
  fundSafe: boolean;
  /** 有到期却算不出可覆盖天数：不能说一切正常（TX-38）。 */
  fundUnknown?: boolean;
  /** 其他块读取失败时的名字，不能再说「一切正常」。 */
  failed: readonly string[];
  loading: boolean;
  /** 待处理还有来源在读：不写「另有 N 件」，件数等读全再说。 */
  pendingLoading?: boolean;
}): StatusSentence {
  const { pendingRows, days, advice } = input;
  const also = (count: number) => (count > 0 && !input.pendingLoading ? `。另有 ${count} 件事要处理` : "");
  const withDays = (text: string) => (days ? `${text}，${days}` : text);
  if (input.belowRedline) return { state: "danger", strong: true, aboutFund: true, text: withDays("资金告警：覆盖率跌破红线"), hint: advice ?? undefined };
  if (input.tier === "DANGER") return { state: "danger", strong: true, aboutFund: true, text: days ? `资金告警：储备只够付${days.replace("可覆盖 ", "")}` : "资金告警：储备只够付不到 7 天", hint: advice ?? undefined };
  if (input.urgentRows > 0) return { state: "danger", text: `有紧急风险，先看待处理${also(pendingRows - input.urgentRows)}` };
  if (!input.loading && (input.fundFailed || input.waterMismatch)) {
    return {
      state: "warn",
      fundFailed: true,
      text: `${input.waterMismatch ? "资金安全：暂时无法判断" : "资金数据读取失败，状态不确定"}${also(pendingRows)}`,
      ...(input.pressure === "danger" && {
        hint: pressureRedline.text,
        explain: pressureRedline.explain,
        aboutRisk: pressureRedline.aboutRisk,
      }),
    };
  }
  if (input.pressure === "danger") return { state: "danger", ...pressureRedline };
  // 已确认的红线和紧急事项立即显示；需要其他读数的结论等待读取。
  if (input.loading) return { state: "unknown", text: "正在加载今天的状况…" };
  if (input.withdrawClosed) {
    const notMoney = input.fundSafe ? "这是业务开关没开，不是钱不够。" : "";
    const why = input.withdrawUnset ? "这个开关当前没有有效配置，系统按关闭处理。" : "";
    return { state: "warn", aboutSwitch: true, text: `提现已关停${also(pendingRows - input.withdrawRows)}`, hint: "用户现在不能提现。", explain: `${why}${notMoney}` || undefined };
  }
  if (input.belowHealthy) return { state: "warn", aboutFund: true, text: withDays("资金需要注意：覆盖率低于健康线"), hint: advice ?? undefined };
  if (input.tier === "WARNING") return { state: "warn", aboutFund: true, text: days ? `资金需要注意：储备只够付${days.replace("可覆盖 ", "")}` : "资金需要注意", hint: advice ?? undefined };
  if (input.pressure === "warn") return { state: "warn", aboutRisk: true, text: "提现压力到黄线，看一下风险与开关", explain: "近 24 小时提现申请或待提现总额占储备的比例到了黄线。" };
  if (pendingRows > 0) {
    const text = `有 ${pendingRows} 件事要处理`;
    if (input.riskFeedUnavailable) return { state: "neutral", text: `${text}，这里看不到风险待处理`, ...riskFeedUnavailableDetails };
    return { state: "neutral", text: `${text}${input.fundSafe ? "，资金安全" : ""}` };
  }
  if (input.failed.length === 1) return { state: "unknown", text: `${input.failed[0]}读取失败，状态不确定` };
  if (input.failed.length > 1) return { state: "unknown", text: "部分数据读取失败，状态不确定" };
  if (input.riskFeedUnavailable) return { state: "unknown", text: "暂无法判断：这里看不到风险待处理", ...riskFeedUnavailableDetails };
  if (input.fundUnknown) return { state: "neutral", text: "没有要你处理的事" };
  return { state: "ok", text: "一切正常，没有要你处理的事" };
}
