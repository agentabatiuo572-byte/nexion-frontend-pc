import type { A2AuditLogRow } from "./a2-client";
import { toFrontendKey, toFrontendValue } from "./e3-client";
import { APPLY_TO_KEYS, applyToKeyName, e3KeyName, e3ValueText } from "./e3-config-names";
import type { OpsSku } from "./platform-types";
import type { WithdrawalProposalChanges } from "./withdrawal-proposal-changes";

/** 审批页另读的两样：当前规则（undefined 正在读，null 没读到）和商品目录。单上只冻结了改后的值。 */
export type E3Read = { params: Record<string, string> | null | undefined; skus: OpsSku[] };

/** 对象是 E3 配置键（多项用逗号连）时，写 E3 页这一组的名字；不是 E3 的键返回 undefined。 */
export function e3SettingName(obj: string): string | undefined {
  const keys = obj.split(",");
  if (keys.some((key) => e3KeyName(key, []) === key)) return undefined;
  if (keys.every((key) => APPLY_TO_KEYS.includes(key))) return "哪些商品逐月下降";
  if (keys.length === 1) return e3KeyName(keys[0], []);
  if (keys.every((key) => key.startsWith("E.tradein.ladder.cut"))) return "分档界线";
  if (keys.every((key) => key.startsWith("E.tradein.ladder.credit"))) return "各档抵扣比例";
  if (keys.every((key) => /stageEarlyEnd$|stageMidEnd$|cycleMonths$/.test(key))) return "三段的分界月份";
  return `产能和置换规则 · ${keys.length} 项`;
}

/** 改后的值：成组的单写「键=值 / 键=值」，单项的单只写值（后端 AuditReplayBusinessPermissionGuard 的 E3 描述器）。商品按 E3 页的顺序排。 */
function e3AfterValues(obj: string, after: string): Array<[key: string, value: string]> | undefined {
  if (!e3SettingName(obj)) return undefined;
  const keys = obj.split(",");
  const values = new Map(keys.length === 1 && !after.startsWith(`${obj}=`) ? [[obj, after]]
    : after.split(" / ").map((pair): [string, string] => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]));
  if (keys.some((key) => !values.has(key))) return undefined;
  return pageOrder(keys).map((key) => [key, e3ValueText(key, toFrontendValue(key, values.get(key)!))]);
}
const pageOrder = (keys: string[]) => keys.sort((a, b) => APPLY_TO_KEYS.indexOf(a) - APPLY_TO_KEYS.indexOf(b));
const settingLabel = (key: string, skus: OpsSku[]) => APPLY_TO_KEYS.includes(key) ? applyToKeyName(key, skus) : e3KeyName(key, skus);

/** 待审批的 E3 单：只列和当前规则不同的项，没改的另写一行。当前规则没读到时全部列出。 */
export function e3ApprovalChanges(ticket: { obj: string; after: string }, read: E3Read): WithdrawalProposalChanges | undefined {
  const facts = e3AfterValues(ticket.obj, ticket.after)?.map(([key, after]) => ({
    key, label: settingLabel(key, read.skus), after,
    before: read.params === undefined ? "正在加载" : read.params?.[key] === undefined ? "未读取" : e3ValueText(key, read.params[key]),
  }));
  if (!facts) return undefined;
  const changed = facts.filter((fact) => fact.before !== fact.after);
  return changed.length ? { facts: changed, forced: false, unchanged: facts.filter((fact) => fact.before === fact.after).map((fact) => fact.label) }
    : { facts, forced: false };
}

/** 批准后的执行记录（DEVICE_E3_CONFIG）用后端键存改前、改后的值，这里换成 E3 页的键。 */
const e3ExecutedSide = (side: Record<string, unknown>) => Object.fromEntries(Object.entries(side).filter(([, value]) => value !== null).map(([key, value]) => [toFrontendKey(key), toFrontendValue(toFrontendKey(key), String(value))]));
type E3Log = Pick<A2AuditLogRow, "obj" | "resourceType" | "contentChanges">;
const e3Executed = ({ resourceType, contentChanges }: E3Log) => resourceType === "DEVICE_E3_CONFIG" && contentChanges
  ? { before: e3ExecutedSide(contentChanges.before), after: e3ExecutedSide(contentChanges.after) } : undefined;

/** 操作记录改的是 E3 的哪一项；不是 E3 的记录返回 undefined。 */
export const e3LogSetting = (log: E3Log) => {
  const executed = e3Executed(log);
  return e3SettingName(executed ? Object.keys(executed.after).join(",") : log.obj);
};

export function e3LogRows(log: E3Log, skus: OpsSku[]) {
  const executed = e3Executed(log);
  return executed && e3LogSetting(log) ? pageOrder(Object.keys(executed.after)).map((key) => (
    { key, label: settingLabel(key, skus), before: e3ValueText(key, executed.before[key]), after: e3ValueText(key, executed.after[key]) })) : undefined;
}

/** 操作记录：提交和决定的记录只有改后的值。 */
export const e3LogText = (obj: string, after: string, skus: OpsSku[]) =>
  e3AfterValues(obj, after)?.map(([key, value]) => `${settingLabel(key, skus)}：${value}`).join("，");
