"use client";

import type { AdminIdentity } from "@/lib/admin/admin-identity";
import { useListSize } from "@/app/components/rd/use-list-size";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AdminIdentityCell, ListTime, Drawer, Button, BlockState, Cell, Explain, Fact, Facts, Fold, Notice, Select, Table, TableMessage, Th, Tr, Td } from "@/app/components/rd";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { nexGridBrandText, operatorNicknameText } from "@/lib/admin/brand-copy";
import { supportClient, SupportClientError, type PerformanceMetric, type SupportOverview } from "@/lib/admin/m-support-client";
import { supportAnalyticsClient, supportPerformanceAnalyticsClient, type SupportAnalyticsDetailView, type SupportAnalyticsCustomer, type SupportAnalyticsQuery, type SupportAnalyticsResponse } from "@/lib/admin/support-analytics-client";
import type { performanceMeasured } from "@/lib/admin/support-performance-contract";
import "./m1-statistic-details.css";
import { amountDisplay, fmtNum } from "@/lib/format";

export const maintenanceLabels = { EXECUTION: "已执行维护", SUCCESSFUL_CYCLE: "成功周期", SUCCESSFUL_CUSTOMER: "成功客户", STOPPED: "暂停主动维护" } as const;
export const fundLabels = { balance: "当前余额", successPrincipal: "成功提现金额", successNet: "成功提现实到", processingPrincipal: "处理中提现金额", net: "有效净额" } as const;
export type MaintenanceChoice = { metric: keyof typeof maintenanceLabels; day?: string };
export type FundMetric = keyof typeof fundLabels;
export type StatisticSource =
  | { kind: "maintenance"; overview: SupportOverview; choice: MaintenanceChoice }
  | { kind: "fund"; origin: SupportAnalyticsResponse; query: SupportAnalyticsQuery; metric: FundMetric; detailView?: SupportAnalyticsDetailView };
/** 一格两行：第一行名字，第二行编号或所属组（ST-04）；code 时第二行等宽。 */
type PairCell = { main: string; sub?: string; code?: boolean; agentIdentity?: AdminIdentity | null };
/** facts 有值时代替一行「核对摘要」；tech 放进折叠的技术信息。 */
type Result = { headings: string[]; agentIdentities?: (AdminIdentity | null | undefined)[]; firstColumnIsTime?: true; rows: (string | PairCell)[][]; total: number | null; next: boolean; summary: string; note?: string; version?: string; facts?: readonly { k: string; v: ReactNode }[]; tech?: string; historyIncomplete?: boolean };
type SuccessList = { version: string; rows: string[][]; restricted: number };
const beijingTime = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Shanghai", hourCycle: "h23" });
/** TX-26 full time in Beijing time, 2026-11-05 14:30:00; callers state the zone once. */
export const beijing = (time: string) => { const parts = Object.fromEntries(beijingTime.formatToParts(new Date(time)).map(part => [part.type, part.value])); return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`; };
const changed = () => new SupportClientError(409, undefined, "SUPPORT_STATISTIC_CHANGED");
/** 统计、能看到、看不到各是一条事实，分三行写，不拼进一个值（VS-109）。 */
const countFacts = (total: number, visible: number, restricted: number, unit: string) => [{ k: "统计总数", v: total + unit }, { k: "你能看到", v: visible + unit }, { k: "看不到的", v: restricted ? restricted + unit : <span className="rd-weak">无</span> }];

async function maintenancePage(source: Extract<StatisticSource, { kind: "maintenance" }>, page: number, size: number, version: string | undefined, cache: { current: SuccessList | null }, signal: AbortSignal, origin: string): Promise<Result> {
  const { overview, choice: { metric, day } } = source;
  const { scope, performance } = overview;
  if (metric === "STOPPED") {
    const current = await supportClient.snapshot({ mode: scope.mode, groupId: scope.groupId ?? undefined, agentId: scope.agentAdminId ?? undefined, filter: "STOPPED", pageNum: page, pageSize: size, signal });
    const list = current.customers;
    if (!list.available || list.filter !== "STOPPED" || list.records.some(row => row.maintenanceEnabled)) throw new Error("STOPPED_LIST_UNAVAILABLE");
    if (current.overview.scope.actorId !== scope.actorId || list.total !== current.overview.counts.stoppedMaintenanceCustomers) throw changed();
    return { headings: ["客户编号", "客户名称", "当前归属客服编号"], agentIdentities: list.records.map(row => row.agentIdentity), rows: list.records.map(row => [row.customerNo ?? row.customerId, operatorNicknameText(row.displayName ?? "") || "—", String(row.agentAdminId ?? "—")]), total: list.total, next: page * size < list.total, summary: "当前暂停主动维护 " + list.total + " 人", note: `按当前归属逐页核对 · 本页核对时间（${businessZone().label}） ${formatBusinessTimeCompact(current.overview.evaluatedAt, "—")}` };
  }
  const byCustomer = metric === "SUCCESSFUL_CUSTOMER";
  if (!performance.scopeVersion) return { headings: [], rows: [], total: null, next: false, summary: "明细还在同步", note: `这项维护统计还在同步，暂时核对不了明细，稍后刷新${origin}再看。` };
  const rawMetric: PerformanceMetric = byCustomer ? "SUCCESSFUL_CYCLE" : metric;
  const pageSize = byCustomer ? 100 : size;
  const first = await supportClient.performanceDetails(overview, rawMetric, day, { pageNum: byCustomer ? 1 : page, pageSize, expectedQueryVersion: version, signal });
  const period = (day ? "业务日 " + day + " · " : "") + `业务时区 ${first.timeZone} · 统计区间（${businessZone().label}）${formatBusinessTimeCompact(first.windowFrom, "—")} 至 ${formatBusinessTimeCompact(first.windowTo, "—")}，不含结束时刻。`;
  if (byCustomer) {
    if (cache.current?.version !== first.queryVersion) {
      const customers = new Map<string, { lastAt: string; cycles: number }>();
      let part = first;
      for (;;) {
        for (const row of part.records) {
          const prior = customers.get(row.customerId);
          if (prior) prior.cycles += 1;
          else customers.set(row.customerId, { lastAt: row.eventAt, cycles: 1 });
        }
        if (part.pageNum * pageSize >= first.visibleCount) break;
        part = await supportClient.performanceDetails(overview, rawMetric, day, { pageNum: part.pageNum + 1, pageSize, expectedQueryVersion: first.queryVersion, signal });
      }
      const restricted = performance.successfulCustomerCount - customers.size;
      if (restricted < 0 || restricted > first.restrictedCount) throw changed();
      cache.current = { version: first.queryVersion, restricted, rows: Array.from(customers, ([customer, row]) => [row.lastAt, customer, String(row.cycles)]) };
    }
    const list = cache.current;
    return { headings: ["最近成功时间", "客户编号", "成功周期数"], firstColumnIsTime: true, rows: list.rows.slice((page - 1) * size, page * size), total: list.rows.length, next: page * size < list.rows.length, summary: "", facts: countFacts(performance.successfulCustomerCount, list.rows.length, list.restricted, " 人"), note: period, version: first.queryVersion };
  }
  return { headings: ["事件时间", "客户编号", "原客服编号", "关联记录编号"], firstColumnIsTime: true,
    agentIdentities: first.records.map(row => row.agentIdentity),
    rows: first.records.map(row => [row.eventAt, row.customerId, row.agentId, (metric === "EXECUTION" ? "执行 " + row.id + " · 周期 " + row.cycleId + " · 消息 " : "周期 " + row.id + " · 成功事件 ") + (row.sourceId ?? "—") + " · 归属 " + row.assignmentId]), total: first.visibleCount, next: page * size < first.visibleCount,
    summary: "", facts: countFacts(first.total, first.visibleCount, first.restrictedCount, " 条"), note: period, version: first.queryVersion };
}

type Amount = { confirmed: string | null; observed: string | null };
export function fundAmount(funds: SupportAnalyticsCustomer["funds"] | null, metric: Exclude<FundMetric, "net">, currency: string): Amount {
  if (!funds) return { confirmed: null, observed: null };
  // READY means the read finished, so no row for this currency is a real 0. Any other status stays unknown.
  if (metric !== "balance" && funds.withdrawalStatus === "READY" && !funds.withdrawals?.some(row => row.currency === currency)) return { confirmed: "0", observed: "0" };
  const amount = metric === "balance" ? funds.balances?.find(row => row.currency === currency) : funds.withdrawals?.find(row => row.currency === currency)?.[metric];
  return { confirmed: amount?.confirmedAmount ?? null, observed: amount?.observedAmount ?? null };
}
// Display only: thousands separators, backend-padded zeros dropped, one column shares the decimals it really needs (min 2).
function amountPlaces(values: ReadonlyArray<string | null | undefined>): number {
  return values.reduce<number>((max, value) => Math.max(max, (/^-?\d+(?:\.(\d+))?$/.exec(value ?? "")?.[1] ?? "").replace(/0+$/, "").length), 2);
}
/** 金额按全站写法（amountDisplay）：千分位、去掉末尾 0、整数不写小数点，不补零对齐；places 不再使用。认不出的原样写。 */
function groupedAmount(value: string, _places?: number): string {
  return amountDisplay(value);
}
function amountText(amount?: Amount, places?: number) {
  return amount?.confirmed != null ? groupedAmount(amount.confirmed, places) : amount?.observed == null ? "未知" : groupedAmount(amount.observed, places) + "（未核实完）";
}
function exactGroupSum(values: string[], total: string) {
  const digits = Math.max(...[total, ...values].map(value => (value.split(".")[1] ?? "").length));
  const units = (value: string) => {
    const [integer, decimal = ""] = value.split(".");
    return BigInt(integer + decimal.padEnd(digits, "0"));
  };
  return values.reduce((sum, value) => sum + units(value), BigInt(0)) === units(total);
}

function measuredText<T>(metric: ReturnType<typeof performanceMeasured<T>>, display: (value: T) => ReactNode): ReactNode {
  if (metric.value !== null) return display(metric.value);
  return metric.observed === null ? "—" : <>{display(metric.observed)}（已核小计）</>;
}

async function fundPage(source: Extract<StatisticSource, { kind: "fund" }>, page: number, size: number, version: string | undefined, signal: AbortSignal): Promise<Result> {
  const { origin, metric, query } = source;
  const currency = query.currency ?? "USDT";
  const amountOf = (receipt: SupportAnalyticsResponse) => metric === "net" ? receipt.scopeSummary.financial.currencies.find(row => row.currency === currency)?.net : fundAmount(receipt.funds, metric, currency);
  const original = amountOf(origin);
  const summary = "统计 " + amountText(original) + " " + nexGridBrandText(currency);
  const scopeGroups = origin.scopeSummary.groups.map(group => group.groupId).sort().join(",");
  const checkSummary = (receipt: SupportAnalyticsResponse) => {
    const amount = amountOf(receipt);
    if (receipt.scopeSummary.mode !== origin.scopeSummary.mode || receipt.scopeSummary.total !== origin.scopeSummary.total || receipt.scopeSummary.groups.map(group => group.groupId).sort().join(",") !== scopeGroups || amount?.confirmed !== original?.confirmed || amount?.observed !== original?.observed || (metric !== "net" && receipt.selectedCustomerCount !== origin.selectedCustomerCount)) throw changed();
  };
  // The original projection and the customer list have independent versions. An unversioned read supports a live first page only.
  const confirmOrigin = async () => {
    const fresh = await supportPerformanceAnalyticsClient.query({ ...query, pageNum: 1, expectedVersion: origin.queryVersion ?? undefined, signal }, origin.generation);
    if (origin.performance && fresh.performance?.window.sourceVersion !== origin.performance.window.sourceVersion) throw changed();
    checkSummary(fresh);
    return fresh;
  };
  if (source.detailView || metric === "net" && query.basis === "PERIOD_EVENT") {
    const view = source.detailView ?? "NET_CONTRIBUTIONS";
    const options = { mode: query.mode, basis: "PERIOD_EVENT", from: query.from, to: query.to, groupId: query.groupId, agentId: query.agentId,
      currency: query.currency, sortKey: "SUCCEEDED_AT", direction: "DESC", pageNum: page, pageSize: size, expectedVersion: version, signal } as const;
    const list = origin.performance && view !== "NET_CONTRIBUTIONS"
      ? await supportPerformanceAnalyticsClient.firstDetails({ ...options, view }, origin.performance.window)
      : await supportAnalyticsClient.details({ ...options, view });
    const expected = view === "NET_CONTRIBUTIONS" ? origin.scopeSummary.financial.currencies.find(row => row.currency === currency)?.net
      : origin.scopeSummary.financial.firstSources.find(row => row.currency === currency)?.[view === "FIRST_DEPOSITS" ? "deposits" : "purchases"];
    const unit = nexGridBrandText(currency);
    // 抽屉里的统计事实和明细表都按内容色（VS-14），不按列表上色。
    const money = (value: string) => <>{groupedAmount(value)} {unit}</>;
    const headings = ["成功时间", "客户", "原归属", `金额（${unit}）`];
    if ("measuredSummary" in list) {
      const { total, visible, restricted } = list.measuredSummary;
      const subtotal = (part: typeof total) => <>{measuredText(part.amount, money)}<span className="m1-stat-count">（{measuredText(part.count, value => value + " 条")}，{measuredText(part.customers, value => value + " 位客户")}）</span></>;
      return { headings, firstColumnIsTime: true, rows: [], total: null, next: false, summary: "首充历史还在同步",
        historyIncomplete: true, note: "当前只能核对已确认的小计。",
        facts: [{ k: "统计总额", v: subtotal(total) }, { k: "核实情况", v: "首充历史还在同步" },
          { k: "你能看到", v: subtotal(visible) }, { k: "看不到的", v: subtotal(restricted) }] };
    }
    const detail = list.detailSummary;
    if (origin.performance && view !== "NET_CONTRIBUTIONS") {
      if (detail.totalAmount === null || detail.visibleAmount === null || detail.restrictedAmount === null
        || !exactGroupSum([detail.visibleAmount, detail.restrictedAmount], detail.totalAmount)) throw changed();
    } else if (expected?.confirmed == null || !exactGroupSum([detail.totalAmount!], expected.confirmed)) throw changed();
    const title = view === "NET_CONTRIBUTIONS" ? fundLabels.net : view === "FIRST_DEPOSITS" ? "充值首充" : "付费购机首充";
    const groupName = (groupId: string | null) => groupId == null ? null : origin.scopeSummary.groups.find(row => row.groupId === groupId)?.name ?? "组编号 " + groupId;
    // 原归属是这笔钱成功那一刻算给的客服和小组，不是客户现在的归属；没有有效归属写「无」（TX-40）。
    const owner = (row: (typeof list.records)[number]): string | PairCell => {
      if (row.agentId == null && row.groupId == null) return "无";
      const agent = row.agentId == null ? null : row.agentDisplayName ?? "客服 " + row.agentId, group = groupName(row.groupId);
      return { main: agent ?? group ?? "", sub: agent ? group ?? undefined : undefined, agentIdentity: row.agentIdentity };
    };
    const facts = [
      { k: "统计总额", v: <>{money(detail.totalAmount!)}<span className="m1-stat-count">（{detail.totalCount} 条，{detail.customerCount} 位客户）</span></> },
      { k: "核实情况", v: detail.status === "AVAILABLE" ? "全部已核实"
        : <>部分已核实{detail.observedAmount != null && <> · 含未核实的共 {money(detail.observedAmount)}</>}<Explain label="部分已核实是什么意思" content="有的资金记录还没核实完。统计总额只算已核实的，「含未核实的共」把还没核实的也算进去。" /></> },
      { k: "你能看到", v: <>{money(detail.visibleAmount!)}<span className="m1-stat-count">（{detail.visibleCount} 条，{detail.visibleCustomerCount} 位客户）</span></> },
      { k: "看不到的", v: detail.restrictedCount === 0 ? <span className="rd-weak">无</span>
        : <>{money(detail.restrictedAmount!)}<span className="m1-stat-count">（{detail.restrictedCount} 条，{detail.restrictedCustomerCount} 位客户）</span><Explain label="看不到的是什么" content="这些客户不在你的查看范围里，金额计入统计总额，不列明细。" /></> },
    ];
    return { headings, firstColumnIsTime: true,
      rows: list.records.map(row => [row.succeededAt, { main: operatorNicknameText(row.nickname ?? "") || "—", sub: row.customerNo ?? row.customerId, code: true }, owner(row), groupedAmount(row.amount)]),
      total: list.total, next: list.canContinue, facts,
      summary: "统计 " + detail.totalAmount + " " + unit + " · 你能看到 " + detail.visibleAmount + " " + unit + " · 看不到 " + detail.restrictedAmount + " " + unit,
      note: view === "NET_CONTRIBUTIONS" ? "列出成功时间在这段时间里的每一笔，按成功那一刻的归属算给客服和小组；金额是原币种原值，负数是退款或提现扣回。"
        : "每位客户只有一笔" + title + "，成功时间在这段时间里的才列出，按成功那一刻的归属算给客服和小组。",
      tech: list.records.length ? "本页记录编号：" + list.records.map(row => row.id).join("、") : undefined,
      version: list.queryVersion ?? undefined };
  }
  // Net uses the entire authorized scope. Wallet and withdrawal totals use the selected current customers.
  // Without a query version there is no next page, so this one read takes everything the backend allows instead of cutting the list at size.
  const projection: SupportAnalyticsQuery = { ...query, view: "CUSTOMERS", sortKey: undefined, direction: undefined, pageNum: page, pageSize: origin.queryVersion ? size : 100, expectedVersion: version, signal };
  if (metric === "net") Object.assign(projection, { keyword: undefined, firstState: "ALL", category: "ALL", filter: "ALL" });
  const list = await supportPerformanceAnalyticsClient.query(projection, origin.generation);
  if (origin.performance && list.performance?.window.sourceVersion !== origin.performance.window.sourceVersion) throw changed();
  if (list.view !== "CUSTOMERS") throw new Error("CUSTOMER_PROJECTION_UNAVAILABLE");
  await confirmOrigin();
  checkSummary(list);
  const amountFor = (row: (typeof list.records)[number]) => metric === "net" ? row.lifetime.find(item => item.currency === currency)?.net : fundAmount(row.funds, metric, currency);
  const places = amountPlaces(list.records.map(row => { const amount = amountFor(row); return amount?.confirmed ?? amount?.observed; }));
  const rows = list.records.map(row => [row.customerNo ?? row.customerId, operatorNicknameText(row.nickname ?? "") || "—", amountText(amountFor(row), places)]);
  const stable = Boolean(origin.queryVersion && list.queryVersion);
  return { headings: ["客户编号", "客户名称", `${fundLabels[metric]}（${nexGridBrandText(currency)}）`], rows, total: stable ? list.total : null, next: stable && list.canContinue, summary, note: (metric === "net" ? "按原范围当前客户的累计净额核对。" : "按原筛选的当前客户逐人核对，不受月份筛选。未知表示缺少可核实金额。") + (stable ? "" : " 这次只列出 " + rows.length + " 位客户；统计还在同步，暂时不能翻页。"), version: stable ? list.queryVersion ?? undefined : undefined };
}

export function M1StatisticDetails({ source, onClose, onInvalid, returnLabel }: { source: StatisticSource; onClose: () => void; onInvalid: (status: number) => void; returnLabel?: "返回今日概览" }) {
  const origin = returnLabel ? "今日概览" : "工作台";
  const detailSize = useListSize(10, () => {
    version.current = undefined;
    setResult(null);
    setPage(1);
  });
  const [pager, setPager] = useState<{ page: number; pageSize: number; total: number; next: boolean } | null>(null);
  const [page, setPage] = useState(1), [retry, setRetry] = useState(0);
  const [result, setResult] = useState<Result | null>(null), [error, setError] = useState<"" | "read" | "unreconciled" | "historyIncomplete">("");
  const version = useRef<string | undefined>(undefined), successList = useRef<SuccessList | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null); setError("");
    const task = source.kind === "maintenance" ? maintenancePage(source, page, detailSize.pageSize, version.current, successList, controller.signal, origin) : fundPage(source, page, detailSize.pageSize, version.current, controller.signal);
    void task.then(next => { if (!controller.signal.aborted) { version.current = next.version;
      setPager(next.total !== null && (next.total > 0 || next.rows.length > 0) ? { page, pageSize: detailSize.pageSize, total: next.total, next: next.next } : null);
      setResult(next); } }).catch(cause => {
      if (controller.signal.aborted) return;
      if (cause instanceof SupportClientError && [401, 403, 404, 409].includes(cause.status)) {
        if (cause.status === 409) { version.current = undefined; successList.current = null; setPage(1); }
        onInvalid(cause.status);
      }
      else { setPager(null); setError(cause instanceof SupportClientError && cause.backendMessage === "SUPPORT_ANALYTICS_DETAIL_MISMATCH" ? "unreconciled"
        : cause instanceof SupportClientError && cause.backendMessage === "SUPPORT_ANALYTICS_HISTORY_INCOMPLETE" ? "historyIncomplete" : "read"); }
    });
    return () => controller.abort();
  }, [source, page, detailSize.pageSize, retry, onInvalid, origin]);
  const title = source.kind === "maintenance" ? maintenanceLabels[source.choice.metric] : source.detailView === "FIRST_DEPOSITS" ? "充值首充" : source.detailView === "FIRST_PURCHASES" ? "付费购机首充" : fundLabels[source.metric];
  const zoneLabel = businessZone().label;
  const cutoff = source.kind === "maintenance" ? source.overview.evaluatedAt : source.origin.asOf;
  const move = (next: number) => { setResult(null); setPage(next); };
  const group = source.kind === "fund" && source.query.groupId != null ? source.origin.scopeSummary.groups.find(row => row.groupId === String(source.query.groupId)) : null;
  // 没有可见行时表内写空状态和下一步；总数没数完时也不写 0（ST-33、ST-12，BUG-657）。
  // 期间明细（首充、期间净额）按月份列，空了引导换月份；当前客户的余额、提现和累计净额按当前筛选的客户列，和月份无关，空了引导回去改筛选（复审 F05）。
  const periodEvent = source.kind === "fund" && (!!source.detailView || source.metric === "net" && source.query.basis === "PERIOD_EVENT");
  const empty = result?.historyIncomplete ? "暂时不能列出明细。"
    : source.kind !== "fund" ? "没有你能看到的记录"
    : periodEvent ? <>所选月份没有你能看到的{title}记录。<button type="button" className="rd-link" onClick={onClose}>{returnLabel ?? "返回工作台换个月份"}</button></>
    : <>{source.metric === "net" ? "当前范围" : "当前筛选"}里没有你能看到的客户。<button type="button" className="rd-link" onClick={onClose}>{returnLabel ?? (source.metric === "net" ? "返回工作台" : "返回工作台改筛选")}</button></>;
  return <Drawer open title={title + "明细"} sub={`统计截至 ${formatBusinessTimeCompact(cutoff, "—")}（${zoneLabel}）`} onClose={onClose} footer={<div className="m1-stat-footer"><Button type="button" onClick={onClose}>{returnLabel ?? "返回工作台"}</Button>{!error && pager && <div className="rd-pager m1-stat-pager"><span className="rd-pager-range">第 {pager.page} / {Math.max(1, Math.ceil(pager.total / Math.max(1, pager.pageSize)))} 页 · 共 {fmtNum(pager.total)} 条</span><div className="rd-pager-tools"><span className="rd-pager-size"><Select aria-label={`${title}明细每页条数`} value={String(pager.pageSize)} disabled={!result} onChange={value => detailSize.onPageSize(Number(value))} options={detailSize.sizes.map(size => ({ value: String(size), label: `${size} 条/页` }))} /></span><Button type="button" size="sm" aria-label={`${title}明细 上一页`} disabled={!result} disabledReason={pager.page === 1 ? "已经是第一页" : undefined} onClick={() => move(page - 1)}>上一页</Button><Button type="button" size="sm" aria-label={`${title}明细 下一页`} disabled={!result} disabledReason={pager.next ? undefined : "已经是最后一页"} onClick={() => move(page + 1)}>下一页</Button></div></div>}</div>}>
    <section className="m1-stat-detail" data-kind={source.kind} aria-label={title + "核对"}>
      {source.kind === "fund" && <p className="rd-note">{source.query.groupId != null ? group?.name ?? "组编号 " + source.query.groupId : "当前获准范围"}{source.query.agentId != null && " · 客服编号 " + source.query.agentId} · {nexGridBrandText(source.query.currency ?? "USDT")}{source.metric === "net" && source.query.from && source.query.to && ` · 统计区间（${zoneLabel}）${formatBusinessTimeCompact(source.query.from, "—")} 至 ${formatBusinessTimeCompact(source.query.to, "—")}，不含结束时刻。`}</p>}
      {!result && !error && <BlockState state="loading" title="正在加载明细…" />}
      {error === "read" && <BlockState state="error" title="明细加载失败" detail="这一块没加载出来，其他统计照常。" onRetry={() => setRetry(n => n + 1)} />}
      {error === "historyIncomplete" && <Notice tone="progress" title="业绩历史还在同步" action={<Button size="sm" onClick={() => setRetry(n => n + 1)}>重试</Button>}>同步完再看明细，不用处理。</Notice>}
      {error === "unreconciled" && <Notice tone="warn" title="明细和已确认的金额或笔数对不上，先不显示" action={<Button size="sm" onClick={() => setRetry(n => n + 1)}>重试</Button>}>一直这样请联系值班人员。</Notice>}
      {result && <><Facts>{result.facts ? result.facts.map(row => <Fact key={row.k} k={row.k}>{row.v}</Fact>) : <Fact k="核对摘要">{result.summary}</Fact>}</Facts><Fold title="统计口径" summary={result.version ? `和${origin}是同一份统计` : "只能看这一页"}><p>{result.note}</p></Fold>{result.headings.length > 0 && <div className="m1-stat-table"><Table label={title + "明细"}><thead><Tr>{result.headings.map((header, i) => <Th key={header} scope="col">{result.firstColumnIsTime && i === 0 ? <span className="m1-stat-th">{header}<small>{zoneLabel}</small></span> : header}</Th>)}</Tr></thead><tbody>{!result.rows.length && <TableMessage columns={result.headings.length}>{empty}</TableMessage>}{result.rows.map((row, index) => <Tr key={index}>{row.map((cell, i) => { const time = result.firstColumnIsTime && i === 0; return <Td key={i} data-col={typeof cell !== "string" ? "pair" : result.headings[i] === "客户编号" ? "code" : source.kind === "fund" && i === row.length - 1 ? "amount" : undefined}>{typeof cell !== "string" ? <AdminIdentityCell identity={cell.agentIdentity} sub={cell.sub} fallback={<Cell main={cell.main} sub={cell.sub === undefined ? undefined : cell.code ? <span data-mono>{cell.sub}</span> : cell.sub} title={cell.sub === undefined ? cell.main : cell.main + "\n" + cell.sub} />} /> : time ? <Cell num main={<ListTime value={cell} />} /> : i === 3 && source.kind === "maintenance" ? <Fold inset title="关联记录" summary="查看完整编号"><span data-mono>{cell}</span></Fold> : <span title={cell} tabIndex={0}>{cell}</span>}</Td>; })}</Tr>)}</tbody></Table></div>}{!result.rows.length && !result.headings.length && <BlockState state="empty" title={source.kind === "fund" ? `所选月份没有你能看到的${title}记录` : "没有你能看到的记录"} />}{result.tech && <Fold title="技术信息" summary="记录编号"><p data-mono>{result.tech}</p></Fold>}</>}
    </section>
  </Drawer>;
}
