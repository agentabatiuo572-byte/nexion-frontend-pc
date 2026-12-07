import { formatB3RefOption, isBlankRef } from "@/lib/admin/b3-ref-display";
import type { L2FunnelQuery } from "@/lib/admin/l-client";
import { INTERFACE_LANGUAGES } from "@/lib/admin/platform-experience-client";

const LANGUAGE_NAME = new Map<string, string>(INTERFACE_LANGUAGES.map((item) => [item.code, item.zhName]));

/** 没有推荐码：按后端原值认（空占位和 direct），不按显示文字比较（05 TX-34）。 */
const naturalRef = (value: unknown) => typeof value === "string" && (isBlankRef(value) || value.trim().toLowerCase() === "direct");

/**
 * 渠道的显示名：没有推荐码的（空占位和 direct）都叫「自然渠道」，其余按「用户转化概览」的叫法；
 * 不是文字的原值写「未知」（L2 只在「渠道」列和「渠道 …」里用，05 TX-40）。提交的值不变。
 */
export function l2RefLabel(value: unknown) {
  if (typeof value !== "string") return "未知";
  return naturalRef(value) ? "自然渠道" : formatB3RefOption(value);
}

/** 现在看的是哪一批人（L2 页传已应用的条件，不是输入框里还没提交的）。L5 任务表写转化与留存导出的范围也用它，两页同一个说法。 */
export function l2ScopeText(query: L2FunnelQuery) {
  const ref = query.ref ? naturalRef(query.ref) ? "自然渠道" : `渠道 ${l2RefLabel(query.ref)}` : null;
  const parts = [
    query.cohort ? `注册批次 ${query.cohort}` : null,
    query.phase ? `阶段 ${query.phase}` : null,
    query.locale ? `语言 ${LANGUAGE_NAME.get(query.locale.toLowerCase().split("-")[0]) ?? query.locale}（${query.locale}）` : null,
    ref,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "全部注册用户";
}
