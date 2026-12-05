/**
 * B153 专属客服资金：列表资金块、单客户资金概要、明细流水的类型，以及三处页面共用的显示映射（阶段词、阶段颜色、原因码中文）。
 * 契约见 uvel-docs handoffs/2026-10-28/backend/20-backend-pending-20261031.md「B153」。这里只有类型和纯映射；回包在读取它的客户端边界校验一次（m-support-client 名单 funds，m-support-enhancements 概要和记录）。
 */

/** 叶字段的状态。PARTIAL 只用于提现中（有状态未知的单）；累计字段只有 READY、UNKNOWN、ERROR、FORBIDDEN。 */
export type FundFieldStatus = "READY" | "PARTIAL" | "UNKNOWN" | "ERROR" | "FORBIDDEN";

/** 原因码。后端新增的码照常收下，显示「暂时无法确认。」。 */
export type FundReasonCode =
  | "HISTORY_SCOPE_UNVERIFIED"
  | "DEPOSIT_CREDIT_ANOMALY"
  | "WITHDRAWAL_PRINCIPAL_ANOMALY"
  | "WITHDRAWAL_STAGE_UNKNOWN"
  | "WITHDRAWAL_SOURCE_UNMATCHED"
  | "WALLET_SOURCE_MISSING"
  | "READ_FAILED"
  | (string & {});

/** 提现逐单阶段。提现中是 REVIEW、WAITING、APPROVED、PAYING、FROZEN、RECONCILING、FAILED_UNREFUNDED 七个。 */
export type WithdrawalStage = "REVIEW" | "WAITING" | "APPROVED" | "PAYING" | "FROZEN" | "RECONCILING" | "FAILED_UNREFUNDED" | "SUCCEEDED" | "RETURNED" | "UNKNOWN";

/** 列表资金块和概要里的叶字段路径，fieldStatuses、reasons 的键。 */
export type ListFundPath =
  | "usdtAvailable"
  | "uvtAvailable"
  | "deposit.totalUsdt"
  | "deposit.count"
  | "withdrawal.principalTotalUsdt"
  | "withdrawal.count"
  | "unfinished.count"
  | "unfinished.principalTotalUsdt"
  | "unfinished.unknownCount"
  | "unfinished.earliest";

export type FundEarliestWithdrawal = { withdrawalNo: string; stage: WithdrawalStage; submittedAt: string };

/** 「我的客户」每一行的 funds（GET support-workbench/customers?includeFunds=true，只在 PERSONAL）。金额是十进制字符串，原精度。 */
export type SupportListFunds = {
  /** ERROR：整块没读出来，其余字段全为 null；名单照常返回。 */
  status: "READY" | "ERROR";
  evaluatedAt: string | null;
  usdtAvailable: string | null;
  uvtAvailable: string | null;
  deposit: {
    totalUsdt: string | null;
    count: number | null;
    walletTotalUsdt?: string | null;
    walletCount?: number | null;
    directPurchaseTotalUsdt?: string | null;
    directPurchaseCount?: number | null;
  } | null;
  withdrawal: { principalTotalUsdt: string | null; count: number | null } | null;
  unfinished: { count: number | null; principalTotalUsdt: string | null; unknownCount: number | null; earliest: FundEarliestWithdrawal | null } | null;
  fieldStatuses: Partial<Record<string, FundFieldStatus>>;
  reasons: Partial<Record<string, FundReasonCode>>;
};

/** 单客户资金概要（GET support-workbench/customers/{id}/fund-summary）里一个币种。字段状态规则同列表。 */
export type SupportFundCurrencySummary = {
  /** 后端按账上有的资产给，USDT、UVT 之外的币种照收，显示原代码（B153 不限币种）。 */
  currency: string;
  available: string | null;
  deposit: {
    total: string | null;
    count: number | null;
    walletTotal?: string | null;
    walletCount?: number | null;
    directPurchaseTotal?: string | null;
    directPurchaseCount?: number | null;
  };
  withdrawal: { principal: string | null; fee: string | null; net: string | null; count: number | null };
  unfinished: { count: number | null; principal: string | null; unknownCount: number | null; earliest: FundEarliestWithdrawal | null };
  fieldStatuses: Partial<Record<string, FundFieldStatus>>;
  reasons: Partial<Record<string, FundReasonCode>>;
};
/** evaluatedAt 为 null 只出现在整份读取失败：各币种叶字段全 ERROR（READ_FAILED，B153）。 */
export type SupportFundSummary = { evaluatedAt: string | null; currencies: SupportFundCurrencySummary[] };

/** 明细流水的新筛选（GET support-workbench/customers/{id}/flows）。 */
export type SupportFlowKind = "DEPOSIT" | "WITHDRAWAL";
export type SupportFlowGroup = "CREDITED" | "SUCCEEDED" | "UNFINISHED";
/** 回包回显的实际生效条件；日期是 [from, to)。 */
export type SupportFlowFilterEcho = { kind: SupportFlowKind | null; group: SupportFlowGroup | null; currency: string | null; from: string | null; to: string | null };
/** 每一行提现的附加字段（不带新参数也有）。实付越南盾只有匹配到成功结算凭证时才给。 */
export type SupportFlowWithdrawalExtras = { withdrawalStage: WithdrawalStage; payoutMethod: "CHAIN" | "BANK"; settledPaymentAmount?: string | null };

/**
 * 资金视图记录表的一行（flows 回包 data.records 里的一项）。字段名按 B153：沿用现有流水行的 sourceId、bizNo、principal、fee、net、status、
 * createdAt（源单提交时间）、completedAt（充值行是入账时间，提现行是完成时间）、paymentCurrency、paymentAmount（银行单报价）；提现行另有阶段、到账方式和实付。
 */
export type SupportFundFlowRow = {
  sourceId: string;
  bizNo: string;
  kind: SupportFlowKind;
  currency: string;
  /** 渠道原始状态码；充值行按 M3 现有的状态词显示。 */
  status: string;
  principal: string;
  fee: string | null;
  net: string | null;
  createdAt: string;
  completedAt: string | null;
  paymentCurrency: string | null;
  /** 银行提现单提交时的越南盾报价。 */
  paymentAmount: string | null;
} & Partial<SupportFlowWithdrawalExtras>;
/** flows 回包：沿用 M3 流水的分组外壳（status、data、evaluatedAt）；data 里带回显的实际生效条件，已和请求核对过。 */
export type SupportFundFlowsGroup = {
  status: "READY" | "UNKNOWN" | "FORBIDDEN" | "ERROR";
  data: ({ records: SupportFundFlowRow[]; total: number; pageNum: number } & SupportFlowFilterEcho) | null;
  evaluatedAt: string;
};

/** 提现中的七个阶段（B153 B-0 第 3 步）。 */
export const UNFINISHED_STAGES: readonly WithdrawalStage[] = ["REVIEW", "WAITING", "APPROVED", "PAYING", "FROZEN", "RECONCILING", "FAILED_UNREFUNDED"];
export const WITHDRAWAL_STAGES: readonly WithdrawalStage[] = [...UNFINISHED_STAGES, "SUCCEEDED", "RETURNED", "UNKNOWN"];
/** 叶字段值的种类：可用余额可以是负数（signedAmount），累计和提现中的金额不能为负（amount）。 */
export type FundLeafKind = "amount" | "signedAmount" | "count" | "earliest";
/** 名单资金块的叶字段和值的种类（fieldStatuses、reasons 的键只能是这些）。 */
export const LIST_FUND_LEAVES: Record<ListFundPath, FundLeafKind> = {
  usdtAvailable: "signedAmount", uvtAvailable: "signedAmount",
  "deposit.totalUsdt": "amount", "deposit.count": "count",
  "withdrawal.principalTotalUsdt": "amount", "withdrawal.count": "count",
  "unfinished.count": "count", "unfinished.principalTotalUsdt": "amount", "unfinished.unknownCount": "count", "unfinished.earliest": "earliest",
};
/** 单客户资金概要每个币种的叶字段。 */
export const SUMMARY_FUND_LEAVES = {
  available: "signedAmount",
  "deposit.total": "amount", "deposit.count": "count",
  "withdrawal.principal": "amount", "withdrawal.fee": "amount", "withdrawal.net": "amount", "withdrawal.count": "count",
  "unfinished.count": "count", "unfinished.principal": "amount", "unfinished.unknownCount": "count", "unfinished.earliest": "earliest",
} as const;

/** 名单的「提现中」筛选值。 */
export const WITHDRAWING_FILTER = "WITHDRAWING" as const;

type StageTone = "ok" | "warn" | "danger" | "progress" | "done" | "neutral";

/** 提现阶段的词（M1 资金视图、M3 流水同一套）。 */
export const WITHDRAWAL_STAGE_LABEL: Record<WithdrawalStage, string> = {
  REVIEW: "待审核",
  WAITING: "等待中",
  APPROVED: "待打款",
  PAYING: "打款中",
  FROZEN: "已冻结",
  RECONCILING: "待核对",
  FAILED_UNREFUNDED: "失败待退款",
  RETURNED: "已退回",
  SUCCEEDED: "已到账",
  UNKNOWN: "状态未知",
};

/**
 * 提现阶段的颜色（协调人决定 2）：待审核、等待中灰字加图标，客服在这里只能看，正常流程不用警示色；已冻结、待核对注意；失败待退款危险；
 * 待打款、打款中进行中；已退回、状态未知灰；已到账绿，列表被筛成只看已到账时改灰字加图标（VS-21）。
 */
export function withdrawalStageTone(stage: WithdrawalStage, onlySucceeded = false): StageTone {
  switch (stage) {
    case "REVIEW":
    case "WAITING": return "neutral";
    case "APPROVED":
    case "PAYING": return "progress";
    case "FROZEN":
    case "RECONCILING": return "warn";
    case "FAILED_UNREFUNDED": return "danger";
    case "SUCCEEDED": return onlySucceeded ? "neutral" : "ok";
    case "RETURNED":
    case "UNKNOWN": return "done";
  }
}

const REASON_TEXT: Record<string, string> = {
  HISTORY_SCOPE_UNVERIFIED: "早期资金记录还没核对完，暂时无法确认。",
  DEPOSIT_CREDIT_ANOMALY: "有充值入账待核对，暂时无法确认。",
  WITHDRAWAL_PRINCIPAL_ANOMALY: "有提现金额待核对，暂时无法确认。",
  WITHDRAWAL_STAGE_UNKNOWN: "有提现单的状态暂时无法确认。",
  WITHDRAWAL_SOURCE_UNMATCHED: "有到账记录需核对对应提现，暂时无法确认。",
  WALLET_SOURCE_MISSING: "钱包记录暂时缺失，余额无法确认。",
  READ_FAILED: "资金没有加载出来，请稍后重试。",
};

/** 资金数字显示「—」时给运营看的原因；没列出的码（后端新加的）和没给码时都写「暂时无法确认。」。 */
export function fundReasonText(code: FundReasonCode | null | undefined): string {
  return (code && REASON_TEXT[code]) || "暂时无法确认。";
}

/** 列表格子里「—」的提示写成「{字段名}：{原因}」，字段名按这张表。 */
export const LIST_FUND_FIELD_LABEL: Record<ListFundPath, string> = {
  usdtAvailable: "可用余额",
  uvtAvailable: "UVT 可用余额",
  "deposit.totalUsdt": "累计充值",
  "deposit.count": "累计充值",
  "withdrawal.principalTotalUsdt": "累计提现",
  "withdrawal.count": "累计提现",
  "unfinished.count": "提现中",
  "unfinished.principalTotalUsdt": "提现中",
  "unfinished.unknownCount": "提现中",
  "unfinished.earliest": "提现中",
};
