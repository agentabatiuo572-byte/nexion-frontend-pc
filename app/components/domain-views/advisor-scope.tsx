"use client";

/**
 * 客服只看自己客户的单（B215）和时间、专属客服两个筛选（B216），D1、D2、E4 共用的界面件。
 */
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { adminIdentityFullText, Explain, FilterField, InlineRetry, Input, Select, type SelectOption } from "@/app/components/rd";
import { advisorScopeCapabilities } from "@/lib/admin/advisor-scope-access";
import type { AdvisorOrderFilters, SupportAdminIdFilter } from "@/lib/admin/advisor-order-filters";
import { businessOffsetMinutes, businessZone } from "@/lib/admin/business-time";
import { fetchSupportAdvisorOptions, type SupportAdvisorOption } from "@/lib/admin/support-advisor-options-client";
import { useAdminAuth } from "@/lib/store/admin-auth";
import "./advisor-scope.css";

/** personal：普通客服，只看本人名下的客户；managed：主管，看负责分组的客户和本人名下的客户（B215 第 2 条）。 */
export type SupportScope = "personal" | "managed";

export function useAdvisorScope() {
  const session = useAdminAuth((state) => state.session);
  const capabilities = advisorScopeCapabilities(session);
  const scope: SupportScope | null = capabilities.scope === "MANAGED" ? "managed"
    : capabilities.scope === "PERSONAL" ? "personal" : null;
  return { ...capabilities, scope };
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
export type AdvisorOptions =
  | { state: "loading" }
  | { state: "unavailable" }
  | { state: "failed"; reason: string }
  | { state: "ready"; items: readonly SupportAdvisorOption[]; allowUnbound: boolean };

/** 「无专属客服」的值，原样传给后端 supportAdminId（B216 第 2 条）。名字和列表格里的 AdvisorNone 一致（DT-14）。 */
export const ADVISOR_NONE = "NONE";

const LOADING_OPTIONS: AdvisorOptions = { state: "loading" };
const UNAVAILABLE_OPTIONS: AdvisorOptions = { state: "unavailable" };

export function useAdvisorOptions(canReadOptions: boolean, canFilter: boolean, allowUnbound: boolean) {
  const [options, setOptions] = useState<AdvisorOptions>(LOADING_OPTIONS);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!canReadOptions) return;
    let active = true;
    void fetchSupportAdvisorOptions().then(
      (response) => {
        if (active) setOptions(response
          ? { state: "ready", items: response.items, allowUnbound: allowUnbound && response.allowUnbound }
          : UNAVAILABLE_OPTIONS);
      },
      () => {
        if (active) setOptions({ state: "failed", reason: "客服名单读不到" });
      },
    );
    return () => { active = false; };
  }, [canReadOptions, allowUnbound, attempt]);
  const retry = () => {
    setOptions(LOADING_OPTIONS);
    setAttempt((value) => value + 1);
  };
  const current = canReadOptions ? options : UNAVAILABLE_OPTIONS;
  // 名单读取失败不等于未提供筛选：日期和已应用的客服条件仍可用（ST-40）。
  const delivered = current.state === "ready" || current.state === "failed";
  const showAdvisor = canFilter && (delivered || (current.state === "loading" && attempt > 0));
  return { options: current, retry, delivered, canFilter, showAdvisor };
}
export type AdvisorOptionsState = ReturnType<typeof useAdvisorOptions>;

/** 越南日历的一天 YYYY-MM-DD（和 D2 提交日期同一个校验）。 */
export function isBusinessDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const reversed = (from: string, to: string) => from !== "" && to !== "" && from > to;
const advisorId = (value: string): SupportAdminIdFilter | undefined => value === ADVISOR_NONE ? value : value ? Number(value) : undefined;
const advisorValid = (value: string) => value === ADVISOR_NONE || (/^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)));

/** 替换写入，不加浏览器历史（ST-23）；默认值不写，别的参数原样留着。 */
function writeUrl(values: Record<string, string>) {
  const url = new URL(window.location.href);
  Object.entries(values).forEach(([name, value]) => { if (value) url.searchParams.set(name, value); else url.searchParams.delete(name); });
  // 传 null，让 Next 同步 useSearchParams（外壳按网址认保留的页面）。
  if (url.href !== window.location.href) window.history.replaceState(null, "", url);
}

export interface ScopeFilterValue { from: string; to: string; advisor: string }
const EMPTY: ScopeFilterValue = { from: "", to: "", advisor: "" };

/**
 * 一张表的时间范围和专属客服：草稿和已应用分开（ST-18），点「查询」才生效（ST-16），写进网址（ST-23）。
 * names.from / names.to 不传时只管专属客服（D2 已有自己的提交日期）。
 */
export function useScopeFilter(
  names: { from?: string; to?: string; advisor: string },
  advisors: AdvisorOptionsState,
  active = true,
  url?: { readParam: (name: string) => string | null; writeParams: (values: Record<string, string>) => void },
) {
  // 从目标路由读：这一页和导航同一次渲染时，window.location 还是上一页的。
  const searchParams = useSearchParams();
  const { readParam, writeParams } = url ?? { readParam: (name: string) => searchParams.get(name), writeParams: writeUrl };
  const [saved, setApplied] = useState<ScopeFilterValue>(() => {
    const read = (name?: string) => name ? readParam(name)?.trim() ?? "" : "";
    const rawFrom = read(names.from);
    const rawTo = read(names.to);
    const from = isBusinessDay(rawFrom) ? rawFrom : "";
    const to = isBusinessDay(rawTo) ? rawTo : "";
    const advisor = read(names.advisor);
    // 网址参数不合法时回默认值，不筛空页面（ST-26）。
    return reversed(from, to) ? { from: "", to: "", advisor } : { from, to, advisor };
  });
  const [draft, setDraft] = useState<ScopeFilterValue>(saved);
  const [dateError, setDateError] = useState<"invalid" | "incomplete" | null>(null);
  const [revision, setRevision] = useState(0);
  const [advisorReset, setAdvisorReset] = useState(false);
  const { options, delivered, canFilter } = advisors;
  const pendingAdvisor = canFilter && advisorValid(saved.advisor);
  const waitingForDelivery = options.state === "loading" && !!(saved.from || saved.to || pendingAdvisor);
  // 名单失败时只校验格式，由服务端校验账号范围；重试成功后再核对名单。
  const allowsAdvisor = (value: string) => canFilter && (options.state === "failed" ? advisorValid(value)
    : options.state === "ready" && (value === ADVISOR_NONE ? options.allowUnbound : options.items.some((item) => String(item.adminId) === value)));
  const advisor = allowsAdvisor(saved.advisor) ? saved.advisor : "";
  const from = delivered ? saved.from : "";
  const to = delivered ? saved.to : "";
  const keepDates = options.state !== "unavailable";
  const keepAdvisor = delivered ? !!advisor : options.state !== "unavailable" && pendingAdvisor;
  const urlFrom = keepDates ? saved.from : "";
  const urlTo = keepDates ? saved.to : "";
  const urlAdvisor = keepAdvisor ? saved.advisor : "";
  const dropDates = !keepDates && !!(saved.from || saved.to);
  const dropAdvisor = !keepAdvisor && !!saved.advisor;
  const applied = { from, to, advisor };
  const params = useMemo<AdvisorOrderFilters>(() => ({
    createdFrom: from || undefined,
    createdTo: to || undefined,
    supportAdminId: advisorId(advisor),
  }), [from, to, advisor]);
  useEffect(() => {
    if (!active) return;
    if (dropDates || dropAdvisor) {
      if (options.state === "ready" && dropAdvisor) setAdvisorReset(true);
      const patch = { ...(dropDates ? { from: "", to: "" } : {}), ...(dropAdvisor ? { advisor: "" } : {}) };
      setApplied((current) => ({ ...current, ...patch }));
      setDraft((current) => ({ ...current, ...patch }));
    }
    writeParams({ ...(names.from ? { [names.from]: urlFrom } : {}), ...(names.to ? { [names.to]: urlTo } : {}), [names.advisor]: urlAdvisor });
  }, [active, writeParams, options.state, names.from, names.to, names.advisor, urlFrom, urlTo, urlAdvisor, dropDates, dropAdvisor]);
  const resetDates = () => { setDateError(null); setRevision((value) => value + 1); };
  // 去掉一个条件只动这一项：已应用的其余条件不变，另一项没点「查询」的草稿也不顺带生效（ST-18）。
  const remove = (patch: Partial<ScopeFilterValue>) => { setDraft((current) => ({ ...current, ...patch })); setApplied((current) => ({ ...current, ...patch })); };
  return {
    applied, params, draft, draftAdvisorId: allowsAdvisor(draft.advisor) ? advisorId(draft.advisor) : undefined,
    dateError, revision, waitingForDelivery, hasDates: !!names.from,
    urlNotice: advisorReset ? "网址里的专属客服已不存在，已改回全部客服" : undefined,
    changed: delivered && (draft.from !== from || draft.to !== to || draft.advisor !== advisor),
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
      setAdvisorReset(false);
      setApplied(draft);
      return true;
    },
    clear: () => { resetDates(); setAdvisorReset(false); setDraft(EMPTY); setApplied(EMPTY); },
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

function advisorLabel(item: SupportAdvisorOption) {
  return `${adminIdentityFullText(item.nameIdentity, `${item.name} · ${item.account}`)}${item.active ? "" : "（已停用）"}`;
}

/** 已应用条件的条件条：日期写完整日期并标越南时间（TX-26），客服写名字和账号；名单没读到时不露编号。 */
export function scopeChips(filter: ScopeFilter, dateLabel: string, options: AdvisorOptions) {
  const { from, to, advisor } = filter.applied;
  const range = from && to ? (from === to ? ` ${from}` : ` ${from} 至 ${to}`) : from ? ` ${from} 起` : to ? ` 截至 ${to}` : "";
  const picked = options.state === "ready" ? options.items.find((item) => String(item.adminId) === advisor) : undefined;
  return [
    ...(filter.hasDates && range ? [{ key: "scope-date", label: `${dateLabel}${range}（越南时间）`, onRemove: filter.clearDates }] : []),
    ...(advisor ? [{ key: "scope-advisor", label: advisor === ADVISOR_NONE ? "专属客服：无" : picked ? `专属客服：${advisorLabel(picked)}` : "已按专属客服筛选", onRemove: filter.clearAdvisor }] : []),
  ];
}

/** 时间范围：两个原生日期框成对放一格（CP-60、ST-20），标越南时间、含起止当天，写法和 D2 提交日期一样。
 *  inline：放在筛选主条上，日期名和时区写在框前，不加上方标签。listHint：列表里在哪对照日期，写在列表时间和越南时间的差前面。 */
export function ScopeDateField({ filter, dateLabel, inline, listHint }: { filter: ScopeFilter; dateLabel: string; inline?: boolean; listHint?: string }) {
  const explain = <Explain label={`${dateLabel}的说明`}
    content={`按越南时间（UTC+7）算日期${inline ? "，含起止当天" : ""}。只填开始日期，查这天起的单；只填结束日期，查到这天为止。${listHint ?? ""}${listDayHint()}`} />;
  const range = <span key={filter.revision} className="rd-filter-range" role={inline ? "group" : undefined} aria-label={inline ? `${dateLabel}（越南时间，含起止当天）` : undefined}>
      <Input aria-label={`${dateLabel}起`} aria-invalid={!!filter.dateError || undefined} type="date" value={filter.draft.from} onInvalid={filter.onInvalidDate}
        onChange={(event) => filter.setDraft({ from: event.target.value })} />
      <span aria-hidden>–</span>
      <Input aria-label={`${dateLabel}止`} aria-invalid={!!filter.dateError || undefined} type="date" value={filter.draft.to} onInvalid={filter.onInvalidDate}
        onChange={(event) => filter.setDraft({ to: event.target.value })} />
    </span>;
  if (inline) return <FilterField><span className="scope-inline"><span className="scope-inline-name" aria-hidden>{dateLabel}（越南时间）</span>{range}{explain}</span></FilterField>;
  return <FilterField wide label={<span>{dateLabel}（越南时间，含起止当天）{explain}</span>}>{range}</FilterField>;
}

/**
 * 专属客服：默认「全部客服」（ST-21）；只给非客服账号「无」，主条上没有上方标签时写「无专属客服」（TX-40）；资格已停用、还有客户的写「已停用」。
 * 名单读取中下拉不可用；读不到时这个筛选不可用并写原因，别的筛选照常（ST-40）。普通客服不渲染它。
 */
export function ScopeAdvisorField({ filter, options, onRetry, inline }: { filter: ScopeFilter; options: AdvisorOptions; onRetry: () => void; inline?: boolean }) {
  const items: SelectOption[] = [{ value: "", label: "全部客服" },
    ...(options.state === "ready" && options.allowUnbound ? [{ value: ADVISOR_NONE, label: inline ? "无专属客服" : "无" }] : []),
    ...(options.state === "ready" ? options.items.map((item) => ({ value: String(item.adminId), label: advisorLabel(item) })) : [])];
  const note: ReactNode = options.state === "loading" ? <span className="rd-note">正在加载客服名单…</span>
    : options.state === "failed" ? <span className="rd-note" role="status">{options.reason}，暂时不能选 <InlineRetry onRetry={onRetry} /></span> : null;
  const explain = <Explain label="专属客服筛选的说明" content="按客户现在的专属客服筛，客户换过客服的，以前的单也跟着现在的客服走。" />;
  const select = <Select aria-label="专属客服" value={options.state === "ready" ? filter.draft.advisor : ""} disabled={options.state !== "ready"}
    onChange={(advisor) => filter.setDraft({ advisor })} options={items} />;
  // 主条上不加上方标签，第一项「全部客服」说明这是什么，问号跟在后面。
  if (inline) return <FilterField><span className="scope-inline">{select}{explain}{note}</span></FilterField>;
  return <FilterField label={<span>专属客服{explain}</span>}>
    {select}
    {note}
  </FilterField>;
}
