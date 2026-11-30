/**
 * BUG-845: while an approved calibration version waits for its time, the hardware directory compares the version in
 * use with the scheduled one (02 OP-27). Rows follow 04 CP-48 `DiffList`: only items that changed, current → scheduled.
 * Display only; the draft, the published baseline and the proposal are not touched.
 */
import type { DiffRow } from "@/app/components/rd";
import type { AndroidSocChip, AndroidSocRule } from "@/lib/admin/android-soc-rules";
import { IOS_CATALOG_LABELS, formatFacts, formatRange, normalizeModel, type IosModelRule } from "@/lib/admin/ios-model-rules";

export type HardwareComparison = { changed: DiffRow[]; same: number };
type Aspect = { name: string; before: string; after: string; same?: boolean };

/** The first aspect that changed is the row's value pair; DiffList keeps a row only when the two strings differ. */
function changedRow(key: string, label: string, aspects: Aspect[]): DiffRow | null {
  const [first, ...rest] = aspects.filter(aspect => !(aspect.same ?? aspect.before === aspect.after));
  if (!first) return null;
  const named = (value: string) => first.name ? `${first.name} ${value}` : value;
  return { key, label, before: named(first.before), after: named(first.after),
    sub: rest.length ? <>{rest.map(aspect => <span key={aspect.name}>{aspect.name}：{aspect.before} → {aspect.after}</span>)}</> : undefined };
}
const added = (key: string, label: string, after: string): DiffRow => ({ key, label, before: "未收录", after, sub: "新增" });
const removed = (key: string, label: string, before: string): DiffRow => ({ key, label, before, after: "移除" });

/** One row per chip: its tier (name, range, state), identifiers and name. */
export function compareAndroidChips(current: AndroidSocRule[], scheduled: AndroidSocRule[]): HardwareComparison {
  const place = (rules: AndroidSocRule[]) => new Map(rules.flatMap(tier => tier.chips.map(chip => [chip.socKey, { tier, chip }] as const)));
  const tier = (rule: AndroidSocRule) => `${rule.name} · ${formatRange(rule)}${rule.enabled ? "" : " · 已停用"}`;
  const ids = (chip: AndroidSocChip) => chip.aliases.join("、");
  const idSet = (chip: AndroidSocChip) => [...new Set(chip.aliases.map(normalizeModel))].sort().join("\n");
  const before = place(current), after = place(scheduled);
  const changed: DiffRow[] = [];
  let same = 0;
  for (const [key, next] of after) {
    const prior = before.get(key);
    if (!prior) { changed.push(added(key, next.chip.name, tier(next.tier))); continue; }
    const row = changedRow(key, next.chip.name, [
      { name: "", before: tier(prior.tier), after: tier(next.tier) },
      { name: "标识", before: ids(prior.chip), after: ids(next.chip), same: idSet(prior.chip) === idSet(next.chip) },
      { name: "名称", before: `${prior.chip.name} · ${prior.chip.manufacturer}`, after: `${next.chip.name} · ${next.chip.manufacturer}` },
    ]);
    if (row) changed.push(row); else same++;
  }
  for (const [key, prior] of before) if (!after.has(key)) changed.push(removed(key, prior.chip.name, tier(prior.tier)));
  return { changed, same };
}

/** One row per model rule: its range and state first, then the other fields the directory shows. */
export function compareIosModels(current: IosModelRule[], scheduled: IosModelRule[]): HardwareComparison {
  const range = (rule: IosModelRule) => `${formatRange(rule)}${rule.enabled ? "" : " · 已停用"}`;
  const before = new Map(current.map(rule => [rule.id, rule]));
  const ids = new Set(scheduled.map(rule => rule.id));
  const changed: DiffRow[] = [];
  let same = 0;
  for (const next of scheduled) {
    const prior = before.get(next.id);
    if (!prior) { changed.push(added(next.id, next.model, range(next))); continue; }
    const row = changedRow(next.id, next.model, [
      { name: "", before: range(prior), after: range(next) },
      { name: "机型名", before: prior.model, after: next.model },
      { name: "别名", before: prior.aliases.join("、") || "无", after: next.aliases.join("、") || "无" },
      { name: "设备信息", before: formatFacts(prior), after: formatFacts(next) },
      { name: "目录分类", before: prior.catalogClass ? IOS_CATALOG_LABELS[prior.catalogClass] : "—", after: next.catalogClass ? IOS_CATALOG_LABELS[next.catalogClass] : "—" },
      { name: "运营说明", before: prior.note || "无", after: next.note || "无" },
    ]);
    if (row) changed.push(row); else same++;
  }
  for (const prior of current) if (!ids.has(prior.id)) changed.push(removed(prior.id, prior.model, range(prior)));
  return { changed, same };
}
