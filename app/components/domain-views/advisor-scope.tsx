"use client";

/**
 * 客服只看自己客户的单（B215）和时间、专属客服两个筛选（B216），D1、D2、E4 共用的界面件。
 *
 * 带 LOGIC-PLACEHOLDER(advscope) 的是占位：接线 worker 换成真实的范围判断和读取，界面不用再改。
 * 占位的默认值让现有角色（财务、超管）看到的页面和改动前一样：不是客服视图；客服名单按后端交付前的样子写读取失败。
 * 筛选的值只记在页面和网址里，还没有带进列表请求（见各列表的 LOGIC-PLACEHOLDER）。
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Explain, FilterField, InlineRetry, Input, Select, type SelectOption } from "@/app/components/rd";
import { businessOffsetMinutes, businessZone } from "@/lib/admin/business-time";

/** personal：普通客服，只看本人名下的客户；managed：主管，看负责分组的客户和本人名下的客户（B215 第 2 条）。 */
export type SupportScope = "personal" | "managed";

/**
 * LOGIC-PLACEHOLDER(advscope): 接 B215 第 1、2 条的客服范围判断（同 B183 currentSupportReader：有 SUPPORT、没有超管角色），
 * 普通客服回 "personal"，负责分组的主管回 "managed"，其他账号回 null。现在一律 null，页面照财务、超管的样子显示。
 */
export function useSupportScope(): SupportScope | null {
  return null;
}

/** 页头只读那一句：沿用「你只能查看；…」（OP-125、PG-18），后半句写列表的范围（ST-07）。 */
export function scopeReadOnlyText(scope: SupportScope) {
  return scope === "personal" ? "你只能查看；只显示你名下客户的单" : "你只能查看；只显示你负责分组的客户和你名下客户的单";
}

/** 地址查询的结果只算范围内的客户（B217 第 5 条）。 */
export function scopeCountText(scope: SupportScope) {
  return scope === "personal" ? "只算你名下的客户" : "只算你负责分组的客户和你名下的客户";
}

/** 专属客服候选的一项，形状照 B216 第 4 条。 */
export interface AdvisorOption { adminId: number; name: string; account: string; active: boolean }
export type AdvisorOptions =
  | { state: "loading" }
  | { state: "failed"; reason: string }
  | { state: "ready"; items: readonly AdvisorOption[]; allowUnbound: boolean };

/** 「暂无专属客服」的值，原样传给后端 supportAdminId（B216 第 2 条）。名字和列表格里的 AdvisorNone 一致（DT-14）。 */
export const ADVISOR_NONE = "NONE";

/**
 * LOGIC-PLACEHOLDER(advscope): 接 B216 第 4 条 GET /api/admin/support-advisor-options（有 D1、D2、E4 任一读权即可读），
 * 回包 { items: [{ adminId, name, account, active }], allowUnbound } 按名字排好。读取中回 loading，失败回 failed 和原因，
 * retry 重读。现在后端还没有这个接口，固定写读取失败（B216「前端状态」）；retry 只走一遍读取中再回到失败。
 */
export function useAdvisorOptions(enabled: boolean): { options: AdvisorOptions; retry: () => void } {
  const [options, setOptions] = useState<AdvisorOptions>({ state: "failed", reason: "客服名单暂时读不到" });
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const retry = () => {
    if (!enabled) return;
    setOptions({ state: "loading" });
    timer.current = window.setTimeout(() => setOptions({ state: "failed", reason: "客服名单暂时读不到" }), 400);
  };
  return { options, retry };
}

/** 越南日历的一天 YYYY-MM-DD（和 D2 提交日期同一个校验）。 */
export function isBusinessDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const reversed = (from: string, to: string) => from !== "" && to !== "" && from > to;
const advisorValid = (value: string) => value === ADVISOR_NONE || /^[1-9]\d{0,18}$/.test(value);

function urlParam(name: string | undefined) {
  if (!name || typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get(name)?.trim() ?? "";
}

/** 替换写入，不加浏览器历史（ST-23）；默认值不写，别的参数原样留着。 */
function writeUrl(values: Record<string, string>) {
  const url = new URL(window.location.href);
  Object.entries(values).forEach(([name, value]) => { if (value) url.searchParams.set(name, value); else url.searchParams.delete(name); });
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
}

export interface ScopeFilterValue { from: string; to: string; advisor: string }
const EMPTY: ScopeFilterValue = { from: "", to: "", advisor: "" };

/**
 * 一张表的时间范围和专属客服：草稿和已应用分开（ST-18），点「查询」才生效（ST-16），写进网址（ST-23）。
 * names.from / names.to 不传时只管专属客服（D2 已有自己的提交日期）。advisorShown 为 false（普通客服）时专属客服不生效、不写网址。
 */
export function useScopeFilter(names: { from?: string; to?: string; advisor: string }, advisorShown: boolean) {
  const [applied, setApplied] = useState<ScopeFilterValue>(() => {
    const from = isBusinessDay(urlParam(names.from)) ? urlParam(names.from) : "";
    const to = isBusinessDay(urlParam(names.to)) ? urlParam(names.to) : "";
    const advisor = advisorShown && advisorValid(urlParam(names.advisor)) ? urlParam(names.advisor) : "";
    // 网址参数不合法时回默认值，不筛空页面（ST-26）。
    return reversed(from, to) ? { from: "", to: "", advisor } : { from, to, advisor };
  });
  const [draft, setDraft] = useState<ScopeFilterValue>(applied);
  const [dateError, setDateError] = useState<"invalid" | "incomplete" | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    writeUrl({ ...(names.from ? { [names.from]: applied.from } : {}), ...(names.to ? { [names.to]: applied.to } : {}), [names.advisor]: applied.advisor });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied]);
  const resetDates = () => { setDateError(null); setRevision((value) => value + 1); };
  // 去掉一个条件只动这一项：已应用的其余条件不变，另一项没点「查询」的草稿也不顺带生效（ST-18）。
  const remove = (patch: Partial<ScopeFilterValue>) => { setDraft((current) => ({ ...current, ...patch })); setApplied((current) => ({ ...current, ...patch })); };
  return {
    applied, draft, dateError, revision, hasDates: !!names.from,
    /** 应用过的条件，翻页、统计都只用它（ST-18）；变了就回第 1 页、从头读。 */
    key: `${applied.from}|${applied.to}|${applied.advisor}`,
    changed: draft.from !== applied.from || draft.to !== applied.to || draft.advisor !== applied.advisor,
    count: (applied.from || applied.to ? 1 : 0) + (applied.advisor ? 1 : 0),
    narrows: !!(applied.from || applied.to || applied.advisor),
    setDraft: (patch: Partial<ScopeFilterValue>) => { setDraft((current) => ({ ...current, ...patch })); if ("from" in patch || "to" in patch) setDateError(null); },
    onInvalidDate: (event: FormEvent<HTMLInputElement>) => {
      if (!event.currentTarget.validity.badInput) return;
      event.preventDefault();
      setDateError("incomplete");
    },
    /** 点「查询」：日期不合法时不应用，返回 false，页面保留上次结果（ST-19）。 */
    submit: () => {
      const bad = [draft.from, draft.to].some((value) => value !== "" && !isBusinessDay(value)) || reversed(draft.from, draft.to);
      if (dateError === "incomplete") return false;
      setDateError(bad ? "invalid" : null);
      if (bad) return false;
      setApplied(draft);
      return true;
    },
    clear: () => { resetDates(); setDraft(EMPTY); setApplied(EMPTY); },
    clearDates: () => { resetDates(); remove({ from: "", to: "" }); },
    clearAdvisor: () => remove({ advisor: "" }),
  };
}
export type ScopeFilter = ReturnType<typeof useScopeFilter>;

/** 列表时间和越南时间差几小时：越南时间的一天在列表上会跨到前一天或第二天，写进日期的问号（同 D2）。 */
function listDayHint() {
  const shift = businessOffsetMinutes() - 7 * 60;
  const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  return shift > 0 ? `列表时间是${businessZone().label}：越南时间 ${clock(24 * 60 - shift)} 起的单，列表里显示为第二天。`
    : shift < 0 ? `列表时间是${businessZone().label}：越南时间 ${clock(-shift)} 前的单，列表里显示为前一天。` : "";
}

/** 条件有误时写在筛选条下面的那句（ST-19），后面跟「这次没有查询。」由页面拼。 */
export function scopeDateProblem(filter: ScopeFilter, dateLabel: string) {
  if (!filter.dateError) return "";
  return filter.dateError === "incomplete" ? `${dateLabel}没填完整。` : `${dateLabel}有误：开始日期不能晚于结束日期。`;
}

function advisorLabel(item: AdvisorOption) {
  return `${item.name} · ${item.account}${item.active ? "" : "（已停用）"}`;
}

/** 已应用条件的条件条：日期写完整日期并标越南时间（TX-26），客服写名字和账号；名单没读到时不露编号。 */
export function scopeChips(filter: ScopeFilter, dateLabel: string, options: AdvisorOptions) {
  const { from, to, advisor } = filter.applied;
  const range = from && to ? (from === to ? ` ${from}` : ` ${from} 至 ${to}`) : from ? ` ${from} 起` : to ? ` 截至 ${to}` : "";
  const picked = options.state === "ready" ? options.items.find((item) => String(item.adminId) === advisor) : undefined;
  return [
    ...(filter.hasDates && range ? [{ key: "scope-date", label: `${dateLabel}${range}（越南时间）`, onRemove: filter.clearDates }] : []),
    ...(advisor ? [{ key: "scope-advisor", label: advisor === ADVISOR_NONE ? "暂无专属客服" : picked ? `专属客服：${advisorLabel(picked)}` : "已按专属客服筛选", onRemove: filter.clearAdvisor }] : []),
  ];
}

/** 时间范围：两个原生日期框成对放一格（CP-60、ST-20），标越南时间、含起止当天，写法和 D2 提交日期一样。 */
export function ScopeDateField({ filter, dateLabel }: { filter: ScopeFilter; dateLabel: string }) {
  return <FilterField wide label={<span>{dateLabel}（越南时间，含起止当天）<Explain label={`${dateLabel}的说明`}
    content={`按越南时间（UTC+7）算日期。只填开始日期，查这天起的单；只填结束日期，查到这天为止。${listDayHint()}`} /></span>}>
    <span key={filter.revision} className="rd-filter-range">
      <Input aria-label={`${dateLabel}起`} aria-invalid={!!filter.dateError || undefined} type="date" value={filter.draft.from} onInvalid={filter.onInvalidDate}
        onChange={(event) => filter.setDraft({ from: event.target.value })} />
      <span aria-hidden>–</span>
      <Input aria-label={`${dateLabel}止`} aria-invalid={!!filter.dateError || undefined} type="date" value={filter.draft.to} onInvalid={filter.onInvalidDate}
        onChange={(event) => filter.setDraft({ to: event.target.value })} />
    </span>
  </FilterField>;
}

/**
 * 专属客服：默认「全部客服」（ST-21）；只给非客服账号「暂无专属客服」；资格已停用、还有客户的写「已停用」。
 * 名单读取中下拉不可用；读不到时这个筛选不可用并写原因，别的筛选照常（ST-40）。普通客服不渲染它。
 */
export function ScopeAdvisorField({ filter, options, onRetry }: { filter: ScopeFilter; options: AdvisorOptions; onRetry: () => void }) {
  const items: SelectOption[] = [{ value: "", label: "全部客服" },
    ...(options.state === "ready" && options.allowUnbound ? [{ value: ADVISOR_NONE, label: "暂无专属客服" }] : []),
    ...(options.state === "ready" ? options.items.map((item) => ({ value: String(item.adminId), label: advisorLabel(item) })) : [])];
  const note: ReactNode = options.state === "loading" ? <span className="rd-note">正在加载客服名单…</span>
    : options.state === "failed" ? <span className="rd-note" role="status">{options.reason}，暂时不能按客服筛选 <InlineRetry onRetry={onRetry} /></span> : null;
  return <FilterField label={<span>专属客服<Explain label="专属客服筛选的说明" content="按客户现在的专属客服筛，客户换过客服的，以前的单也跟着现在的客服走。" /></span>}>
    <Select aria-label="专属客服" value={options.state === "ready" ? filter.draft.advisor : ""} disabled={options.state !== "ready"}
      onChange={(advisor) => filter.setDraft({ advisor })} options={items} />
    {note}
  </FilterField>;
}
