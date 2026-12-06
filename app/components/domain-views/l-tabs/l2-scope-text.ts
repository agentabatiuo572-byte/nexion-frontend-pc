import { formatB3RefOption } from "@/lib/admin/b3-ref-display";
import type { L2FunnelQuery } from "@/lib/admin/l-client";
import { INTERFACE_LANGUAGES } from "@/lib/admin/platform-experience-client";

const LANGUAGE_NAME = new Map<string, string>(INTERFACE_LANGUAGES.map((item) => [item.code, item.zhName]));

/**
 * 渠道的显示名：没有推荐码的（空值和 direct）都叫「自然渠道」（05 TX-40：格子里只写区分的那个词，不堆两个说法）；其余按「用户转化概览」的叫法。
 * 共用的 formatB3RefOption 现在写「无推荐码 / 自然渠道」「自然渠道（无推荐码）」两种，B3 页还没改，这里只换 L2 的显示，提交的值不变。
 */
export function l2RefLabel(value: unknown) {
  const label = formatB3RefOption(value);
  return label === "无推荐码 / 自然渠道" || label === "自然渠道（无推荐码）" ? "自然渠道" : label === "未知渠道" ? "未知" : label;
}

/** 现在看的是哪一批人（L2 页传已应用的条件，不是输入框里还没提交的）。L5 任务表写转化与留存导出的范围也用它，两页同一个说法。 */
export function l2ScopeText(query: L2FunnelQuery) {
  const ref = query.ref ? l2RefLabel(query.ref) : null;
  const parts = [
    query.cohort ? `注册批次 ${query.cohort}` : null,
    query.phase ? `阶段 ${query.phase}` : null,
    query.locale ? `语言 ${LANGUAGE_NAME.get(query.locale.toLowerCase().split("-")[0]) ?? query.locale}（${query.locale}）` : null,
    ref ? (ref === "自然渠道" ? ref : `渠道 ${ref}`) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "全部注册用户";
}
