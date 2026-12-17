"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Coins, Landmark, RefreshCw } from "lucide-react";
import {
  BlockState, Button, Cell, Decision, Drawer, FilterBar, FilterField, Fold, Input, JudgmentPoints, KeyValues, Notice, Pager, Panel, Select, StatusTag, Table, TableLoading, TableMessage, Td, Th, Tr, ListTime,
} from "@/app/components/rd";
import type { StateTone } from "@/app/components/rd";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { adminAuthLifecycleEpoch } from "@/lib/admin/auth-lifecycle";
import { businessListTime, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { fetchD1BankOrders, type D1BankOrder, type D1BankOrdersPage } from "@/lib/admin/d-client";
import { d1UserIdFromInput } from "@/lib/admin/d1-user-identity";
import { D1Reason, d1ReasonText, fixedCatAmount, MidId, useD1Params, useD1Reading, usdt, vnd, writeParams, zoneLabel, type D1Count } from "./d1-shared";
import { D1AdvisorCell, D1AdvisorTh, D1UserBlock, D1UserCell, useAdvisorColumn } from "./d1-user";
import { usePageRead } from "../use-page-read";
import { CustomerFilterField, withCustomerNotice } from "../customer-cell";
import { customerFilterChip, useCustomerFilter } from "@/lib/admin/use-customer-filter";
import { customerFilterLostFromUrl } from "@/lib/admin/customer-phone";
import { useD1UserDetailHref } from "@/lib/nav/use-d1-user-detail-href";
import { ScopeAdvisorField, ScopeDateField, scopeChips, scopeDateProblem, useAdvisorScope, useScopeFilter, type AdvisorOptionsState } from "../advisor-scope";

const ORDER_STATUS: Record<string, string> = {
  CREATING: "创建中", AWAITING_PAYMENT: "待付款", UNKNOWN: "结果未知",
  PROCESSING: "处理中", FAILED: "失败", EXPIRED: "已过期",
  CANCELLED: "已取消", CREDITED: "已入账", RETURNED: "已退回",
  RECEIPT_REVIEW: "回单待核对", MISMATCH_REVIEW: "信息不一致待核对",
  LATE_REVIEW: "逾期回单待核对", RETURN_PENDING: "退回处理中",
  MANUAL_REVIEW: "本地待人工核对",
};
/** 原有三种展示状态与本地待人工核对取并集。 */
export const BANK_REVIEW_STATUSES = ["RECEIPT_REVIEW", "MISMATCH_REVIEW", "LATE_REVIEW"] as const;
const STATUS_GROUPS = [
  { label: "待核对", statuses: [...BANK_REVIEW_STATUSES, "MANUAL_REVIEW"] },
  { label: "处理中", statuses: ["CREATING", "AWAITING_PAYMENT", "UNKNOWN", "PROCESSING", "RETURN_PENDING"] },
  { label: "已结束", statuses: ["CREDITED", "FAILED", "EXPIRED", "CANCELLED", "RETURNED"] },
] as const;
const PAGE_SIZES = [10, 20, 50, 100] as const;
const BANK_RECEIPT_ZONE = "Asia/Ho_Chi_Minh";

/** 「状态」列和字段里不认识的状态写「未知」；句子里前面没有「状态」时传「状态未知」（TX-40、TX-32）。 */
export function orderStatusText(status: string, unknown = "未知") { return ORDER_STATUS[status] ?? unknown; }
const orderTone = (order: D1BankOrder): StateTone => order.creditedUsdt > 0 || order.status === "CREDITED" ? "ok"
  : order.settlementStatus === "MANUAL_REVIEW" || (BANK_REVIEW_STATUSES as readonly string[]).includes(order.status) || order.status === "UNKNOWN" ? "warn"
    : ["FAILED", "EXPIRED", "CANCELLED", "RETURNED"].includes(order.status) ? "done" : "progress";
const originalOrderStatusText = (value?: string | null) => value ? ({ AWAITING_PAYMENT: "待付款", EXPIRED: "已过期", CANCELLED: "已取消", RECEIPT_REVIEW: "回单待核对", MISMATCH_REVIEW: "金额或信息不符待核对", LATE_REVIEW: "逾期到账待核对", CREDITED: "已入账", RETURNED: "已登记退回", RETURN_PENDING: "退回处理中" } as Record<string,string>)[value] ?? "状态未知" : "—";
const submissionStatusText = (value?: string | null) => value ? ({ PENDING: "待提交", SUBMIT_UNKNOWN: "结果待核实", CREATED: "付款单已创建", REJECTED: "支付商拒绝创建" } as Record<string,string>)[value] ?? "状态未知" : "—";
const settlementStatusText = (value?: string | null) => value ? ({ UNSETTLED: "未入账", CREDITED: "已入账", MANUAL_REVIEW: "待人工核对" } as Record<string,string>)[value] ?? "状态未知" : "—";
const confirmationSourceText = (value?: string | null) => value ? ({ UNCONFIRMED: "尚未确认", ADMIN_MANUAL: "管理员人工确认", BANK_RECEIPT: "银行回单核实", AUTO_PROVIDER: "支付商自动确认", UNKNOWN: "未知" } as Record<string,string>)[value] ?? "未知" : "—";
/** 支付商那边的状态。「支付商」字段里只写状态；列表「状态」列第二行前面加「支付商：」，不认识的写「未知」（TX-40）。 */
const providerStatusText = (value: unknown, unknown = "状态未知") => value == null ? "—" : ({ "0": "处理中", "1": "处理中", "3": "已确认付款", "4": "结果待核对", "5": "结果待核对" } as Record<string,string>)[String(value)] ?? unknown;
/** 不能人工入账的原因，后端代码转成中文，不露原始代码（D1 第五节）。 */
const MANUAL_BLOCK_TEXT: Record<string, string> = {
  HDPAY_ORDER_ALREADY_CREDITED: "这笔已入账，不能重复入账",
  HDPAY_MANUAL_INTENT_STATE_CONFLICT: "当前状态不能人工入账",
  HDPAY_MANUAL_PROVIDER_STATE_CONFLICT: "支付商状态不允许人工入账，请先核对",
  HDPAY_MANUAL_AMOUNT_MISMATCH: "订单金额和支付商金额不一致，不能人工入账",
  HDPAY_BANK_RECEIPT_REQUIRES_REVIEW: "这笔挂着多张或不能复用的银行回单，要先核清回单才能人工入账。这页没有回单核对入口（旧入口已下线），请联系财务负责人处理",
  HDPAY_LOCAL_SETTLEMENT_CONFLICT: "这笔已有入账记录，请先核对",
  HDPAY_ORDER_NOT_FOUND: "找不到支付商订单",
  HDPAY_SETTLEMENT_TARGET_INVALID: "这笔不是钱包充值，不能人工入账",
  MANUAL_BANK_RECEIPT_FLOW: "这笔不是银行卡支付订单",
};
export const manualBlockText = (code?: string | null) => (code && MANUAL_BLOCK_TEXT[code]) || "当前状态不能人工入账，请先核对";
const time = (value?: string | null) => formatBusinessTimeCompact(value, "—");
const credited = (order: D1BankOrder) => order.creditedUsdt > 0 || order.status === "CREDITED";

type OrderActions = {
  canManage: boolean;
  /** 刷新中或提交中：依赖最新数据的写入口禁用，原因写这里。 */
  busyReason?: string;
  /** 这一行有人工入账结果未知。 */
  blocked: (order: D1BankOrder) => boolean;
  onManualCredit: (order: D1BankOrder, onSettled: () => void | Promise<void>) => void;
};

/** 人工确认入账为什么不能点，按顺序写第一条。 */
function creditBlock(order: D1BankOrder, actions: OrderActions) {
  if (actions.blocked(order)) return "结果未知，请先在上方核对";
  if (actions.busyReason) return actions.busyReason;
  if (order.paymentRail !== "HDPAY") return manualBlockText("MANUAL_BANK_RECEIPT_FLOW");
  if (!order.manualCreditAllowed) return manualBlockText(order.manualCreditBlockReason);
  if (order.providerVersion === null) return "支付商订单版本没读到，请刷新";
  return undefined;
}

export function D1BankOrders({ opened, refreshKey, writeKey, onCount, onReadBlock, allManualReviewCount, onRefreshOverview, advisors, ...actions }: OrderActions & {
  advisors: AdvisorOptionsState;
  opened: boolean;
  refreshKey: number;
  writeKey: number;
  onCount: (count: D1Count) => void;
  onReadBlock: (reason: string | undefined) => void;
  allManualReviewCount: number | "failed" | undefined;
  onRefreshOverview: () => Promise<void>;
}) {
  const url = useD1Params();
  const { readParam, readPage } = url;
  const [status, setStatus] = useState(() => readParam("bankSettlementStatus", ["MANUAL_REVIEW"]) === "MANUAL_REVIEW" ? "MANUAL_REVIEW" : readParam("bankStatus", Object.keys(ORDER_STATUS)) ?? "");
  const [keyword, setKeyword] = useState(() => readParam("bankQ") ?? "");
  const [query, setQuery] = useState(() => readParam("bankQ") ?? "");
  const [pageNum, setPageNum] = useState(() => customerFilterLostFromUrl(readParam("bankCustomer")) ? 1 : readPage("bankPage"));
  const [pageSize, setPageSize] = useState(() => Number(readParam("bankPageSize", PAGE_SIZES.map(String)) ?? 20));
  const [data, setData] = useState<D1BankOrdersPage | null>(null);
  const [reading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reviewCounts, setReviewCounts] = useState<{ byStatus: Record<string, number>; manual: number; nonManual: number } | "failed" | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const userHref = useD1UserDetailHref();
  const requestId = useRef(0), countId = useRef(0);
  const listRead = usePageRead(), countRead = usePageRead();
  // 客服视图（B215）不读待核对数量，不提示待核对。
  const { d1d2ReadOnly: scoped } = useAdvisorScope();
  // 创建日期和专属客服（B216）。
  const bankScope = useScopeFilter({ from: "bankFrom", to: "bankTo", advisor: "bankAdvisor" }, advisors, true, url);
  const { options: advisorOptions, retry: retryAdvisorOptions } = advisors;
  /** 状态、搜索框加日期、专属客服里实际出现的：一共不超过 3 个时全放主条（ST-15）。 */
  const customerFilter = useCustomerFilter("D1_BANK_ORDERS", "bankCustomer");
  const customerParams = customerFilter.params;
  const customerFilterOn = customerFilter.mode !== "none";
  const inlineScope = 2 + (customerFilterOn ? 1 : 0) + (advisors.delivered ? 1 : 0) + (advisors.showAdvisor ? 1 : 0) <= 3;
  const { params: bankFilters, waitingForDelivery: bankWaiting } = bankScope;
  const loading = reading || bankWaiting;
  const [countsLoading, setCountsLoading] = useState(false);
  useD1Reading((opened && loading) || countsLoading);
  const readBlock = !opened || loading ? "正在加载最新数据" : !data ? "银行订单加载失败" : undefined;
  useLayoutEffect(() => { onReadBlock(readBlock); }, [onReadBlock, readBlock]);
  const creditActions = { ...actions, busyReason: actions.busyReason ?? readBlock };
  const requestedKeyword = d1UserIdFromInput(query) ?? query;
  const request = useMemo(() => ({ paymentRail: "HDPAY", status: status === "MANUAL_REVIEW" ? undefined : status,
    settlementStatus: status === "MANUAL_REVIEW" ? "MANUAL_REVIEW" : undefined, keyword: requestedKeyword, pageNum, pageSize, ...bankFilters, ...customerParams }),
    [status, requestedKeyword, pageNum, pageSize, bankFilters, customerParams]);
  const lastRequest = useRef<typeof request | null>(null);
  const load = useCallback(async (readback = false) => {
    if (!opened) return;
    if (!customerParams) { setData(null); setLoading(false); return; }
    if (bankWaiting) return;
    const authEpoch = adminAuthLifecycleEpoch();
    const current = ++requestId.current;
    setLoading(true); setError("");
    if (lastRequest.current !== request) setData(null);
    lastRequest.current = request;
    try {
      const next = await fetchD1BankOrders(request, authEpoch, false, listRead.start(readback));
      if (authEpoch === adminAuthLifecycleEpoch() && current === requestId.current) {
        const lastPage = Math.max(1, Math.ceil(next.total / pageSize));
        if (pageNum > lastPage) setPageNum(lastPage);
        else setData(next);
      }
    } catch (failure) {
      if (authEpoch === adminAuthLifecycleEpoch() && current === requestId.current) { setData(null); setError(displayAdminReadError(failure)); }
    } finally { if (authEpoch === adminAuthLifecycleEpoch() && current === requestId.current) setLoading(false); }
  }, [opened, request, pageNum, pageSize, bankWaiting, customerParams, listRead]);
  // 全量待办独立于列表筛选，三种旧状态扣掉与本地待人工的交集。
  const loadCounts = useCallback(async (readback = false) => {
    if (scoped) return;
    const authEpoch = adminAuthLifecycleEpoch();
    const current = ++countId.current;
    const signal = countRead.start(readback);
    setCountsLoading(true);
    try {
      const [pages, all] = await Promise.all([
        Promise.all(BANK_REVIEW_STATUSES.map(value => fetchD1BankOrders({ paymentRail: "HDPAY", status: value, pageNum: 1, pageSize: 1 }, authEpoch, false, signal))),
        fetchD1BankOrders({ paymentRail: "HDPAY", pageNum: 1, pageSize: 1 }, authEpoch, false, signal),
      ]);
      if (authEpoch === adminAuthLifecycleEpoch() && current === countId.current) setReviewCounts({
        byStatus: Object.fromEntries(BANK_REVIEW_STATUSES.map((value, index) => [value, pages[index].total])),
        manual: all.manualReviewCount,
        nonManual: pages.reduce((sum, page) => sum + page.total - page.manualReviewCount, 0),
      });
    } catch {
      if (authEpoch === adminAuthLifecycleEpoch() && current === countId.current) setReviewCounts("failed");
    } finally { if (authEpoch === adminAuthLifecycleEpoch() && current === countId.current) setCountsLoading(false); }
  }, [scoped, countRead]);
  useLayoutEffect(() => { void load(); return () => { requestId.current++; listRead.cancel(); }; }, [load, refreshKey, listRead]);
  useLayoutEffect(() => { void loadCounts(); return () => { countId.current++; countRead.cancel(); }; }, [loadCounts, refreshKey, countRead]);
  const lastWrite = useRef(writeKey);
  useEffect(() => {
    if (writeKey === lastWrite.current) return;
    lastWrite.current = writeKey;
    void load(true); void loadCounts(true);
  }, [load, loadCounts, writeKey]);
  const afterCredit = async () => { await Promise.all([load(true), loadCounts(true)]); };
  useEffect(() => {
    onCount(reviewCounts === null || allManualReviewCount === undefined ? undefined
      : reviewCounts === "failed" || allManualReviewCount === "failed" ? "failed"
        : { n: allManualReviewCount + reviewCounts.nonManual });
  }, [onCount, reviewCounts, allManualReviewCount]);
  useEffect(() => { writeParams({ bankStatus: status === "MANUAL_REVIEW" ? null : status || null, bankSettlementStatus: status === "MANUAL_REVIEW" ? "MANUAL_REVIEW" : null, bankQ: query || null, bankPage: pageNum > 1 ? pageNum : null, bankPageSize: pageSize !== 20 ? pageSize : null }); }, [status, query, pageNum, pageSize]);

  const submit = () => {
    const next = customerFilter.validate();
    if (!next || !bankScope.submit()) return;
    customerFilter.apply(next);
    if (query === keyword.trim() && pageNum === 1 && !bankScope.changed && !customerFilter.changed) void load();
    else { setPageNum(1); setQuery(keyword.trim()); }
  };
  const clearFilters = () => { setStatus(""); setKeyword(""); setQuery(""); bankScope.clear(); customerFilter.clear(); setPageNum(1); };
  const records = data?.records ?? [];
  const index = records.findIndex(order => order.intentNo === selected);
  const current = index >= 0 ? records[index] : null;
  const reviewing = reviewCounts && reviewCounts !== "failed" ? [...BANK_REVIEW_STATUSES.filter(value => reviewCounts.byStatus[value] > 0), ...(reviewCounts.manual > 0 ? ["MANUAL_REVIEW"] : [])] : [];
  const filtered = status !== "" || query !== "" || bankScope.narrows || !!customerFilter.value;
  const advisor = useAdvisorColumn(records);
  const columns = 6 + (advisor ? 1 : 0);
  const zone = zoneLabel();
  return <>
    {reviewing.length > 0 && !(reviewing as readonly string[]).includes(status) && (
      <Notice tone="warn" title="有订单待核对"
        action={reviewing.map(value => <Button key={value} size="sm" onClick={() => { setStatus(value); setKeyword(""); setQuery(""); setPageNum(1); }}>只看{ORDER_STATUS[value]}</Button>)}>
        回单、金额或到账时间和订单对不上，要人核对后再人工入账；挂着多张回单的要先核清回单，这页没有入口，请联系财务负责人。
      </Notice>
    )}
    <Panel flush title="银行卡支付订单"
      sub={data ? <>数据时间 <ListTime value={data.asOf} />（{zone}）· 到账时间为越南时间</> : undefined}
      explain="包含所有状态的订单。订单数不等于实际收款，收到多少、入账多少看「实际收款」列。"
      actions={<Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={loading} onClick={() => { void load(); if (!scoped) { void loadCounts(); void onRefreshOverview(); } }}>刷新</Button>}>
      <div className="d-panel-filter">
        <FilterBar
          scope={<FilterField><Select aria-label="银行订单状态" value={status} onChange={value => { setStatus(value); setPageNum(1); }} options={[{ value: "", label: "全部状态" }]}
            groups={STATUS_GROUPS.map(group => ({ label: group.label, options: group.statuses.map(value => ({ value, label: ORDER_STATUS[value] })) }))} /></FilterField>}
          onSubmit={submit}
          querying={loading}
          onClear={clearFilters}
          canClear={filtered || keyword !== "" || bankScope.changed || customerFilter.changed}
          more={!inlineScope && (advisors.delivered || advisors.showAdvisor) && <>
            {advisors.delivered && <ScopeDateField filter={bankScope} dateLabel="创建日期" />}
            {advisors.showAdvisor && <ScopeAdvisorField filter={bankScope} options={advisorOptions} onRetry={retryAdvisorOptions} />}
          </>}
          moreCount={inlineScope ? undefined : bankScope.count}
          applied={[...scopeChips(bankScope, "创建日期", advisorOptions).map(chip => ({ ...chip, onRemove: () => { chip.onRemove(); setPageNum(1); } })), ...customerFilterChip(customerFilter, () => setPageNum(1))]}
          result={bankScope.changed || customerFilter.changed || keyword.trim() !== query ? "条件未应用" : data && filtered ? `当前筛选 ${data.total} 张` : undefined}
          notice={withCustomerNotice(bankScope.dateError ? `${scopeDateProblem(bankScope, "创建日期")}这次没有查询${error ? "。" : "，下面仍是上次的结果。"}` : bankScope.urlNotice, customerFilter.notice)}
        >
          <FilterField grow><Input data-search aria-label="银行订单查询：付款单或附言" placeholder="付款单 / 附言" value={keyword} onChange={event => setKeyword(event.target.value)} /></FilterField>
          <CustomerFilterField list="D1_BANK_ORDERS" invalid={customerFilter.refused} value={customerFilter.draft} onChange={customerFilter.setDraft} />
          {inlineScope && advisors.delivered && <ScopeDateField inline filter={bankScope} dateLabel="创建日期" />}
          {inlineScope && advisors.showAdvisor && <ScopeAdvisorField inline filter={bankScope} options={advisorOptions} onRetry={retryAdvisorOptions} />}
        </FilterBar>
      </div>
      <Table label="银行卡支付订单" aria-busy={loading}>
        <thead>
          <tr>
            <th colSpan={advisor ? 3 : 2}>单据与用户</th>
            <th colSpan={2}>应收与实收</th>
            <th className="d-judge">核对状态</th>
            <th data-sticky="end" aria-hidden />
          </tr>
          <tr>
            <Th sticky="start" className="d1-col-id">付款单</Th>
            <Th>用户</Th>
            {advisor && <D1AdvisorTh account={advisor === "account"} />}
            <Th align="right">应付（₫）</Th>
            <Th align="right">实际收款（₫）</Th>
            <Th className="d-judge">状态</Th>
            <Th sticky="end" align="right">操作</Th>
          </tr>
        </thead>
        <tbody>
          {loading && !data ? <TableLoading columns={columns} rows={5} />
            : error ? <TableMessage columns={columns} role="alert" title="银行订单加载失败">不能当作已对平。{error} <Button size="sm" onClick={() => void load()}>重试</Button></TableMessage>
              : records.length === 0 ? <TableMessage columns={columns} role="status">{filtered ? <>没有符合条件的订单，可以换个筛选条件或用付款单号查询。 <Button size="sm" onClick={clearFilters}>清除筛选</Button></> : "暂无银行卡支付订单。用户在 App 充值页选银行卡支付后会出现在这里。"}</TableMessage>
                : records.map(order => {
                  const done = credited(order);
                  const block = creditBlock(order, creditActions);
                  return <Tr key={order.intentNo} selected={order.intentNo === selected} onOpen={() => setSelected(order.intentNo)}>
                    <Td sticky="start" className="d1-col-id"><Cell mono full title={order.intentNo} main={<MidId value={order.intentNo} />} /></Td>
                    <Td><D1UserCell row={order} href={userHref(order)} /></Td>
                    {advisor && <Td className="d1-col-advisor"><D1AdvisorCell name={order.supportAdvisorName} account={order.supportAdvisorAccount} identity={order.supportAdvisorIdentity} /></Td>}
                    <Td align="right"><Cell num main={fixedCatAmount(order.payableVnd, "flow", { decimals: 0, currency: "₫" })} sub={<>申请 {fixedCatAmount(order.requestedUsdt, "flow")} USDT</>} /></Td>
                    <Td align="right"><Cell num main={order.receivedVnd === null ? "—" : fixedCatAmount(order.receivedVnd, "flow", { decimals: 0, currency: "₫" })} sub={done ? <>入账 {fixedCatAmount(order.creditedUsdt, "flow")} USDT</> : order.receivedVnd === null ? undefined : <ListTime value={order.receivedAt} timeZone={BANK_RECEIPT_ZONE} />} /></Td>
                    <Td className="d-judge"><Cell main={<StatusTag filled tone={orderTone(order)}>{orderStatusText(order.status)}</StatusTag>} sub={actions.blocked(order) ? "有入账结果未知" : order.settlementStatus === "MANUAL_REVIEW" ? "本地待人工核对" : order.providerStatus == null ? "—" : `支付商：${providerStatusText(order.providerStatus, "未知")}`} /></Td>
                    <Td sticky="end" align="right"><span className="rd-row-actions">
                      {actions.canManage && !done
                        ? <Button size="sm" disabledReason={block} onClick={() => actions.onManualCredit(order, afterCredit)}>人工确认入账</Button>
                        : <Button size="sm" variant="ghost" onClick={() => setSelected(order.intentNo)}>查看详情</Button>}
                    </span></Td>
                  </Tr>;
                })}
        </tbody>
      </Table>
      {data && data.total > 0 && <Pager label="银行卡支付订单" sizeLabel="银行订单" total={data.total} page={data.pageNum} pageSize={pageSize} sizes={PAGE_SIZES} loading={loading}
        onPage={setPageNum} onPageSize={size => { setPageSize(size); setPageNum(1); }} />}
    </Panel>

    <Drawer open={!!current} onClose={() => setSelected(null)} title="银行卡订单" sub={current?.intentNo} icon={Landmark} tone="role-other"
      nav={{ hasPrev: index > 0, hasNext: index >= 0 && index < records.length - 1, onPrev: () => setSelected(records[index - 1]?.intentNo ?? selected), onNext: () => setSelected(records[index + 1]?.intentNo ?? selected) }}
      footer={current && actions.canManage && !credited(current) ? <Decision note={creditBlock(current, creditActions)}
        explain="确认后立即入账到用户钱包，不能撤销。实际到账金额必须等于应付金额。"
        primary={<Button variant="primary" disabledReason={creditBlock(current, creditActions)} onClick={() => actions.onManualCredit(current, afterCredit)}>人工确认入账</Button>} /> : undefined}>
      {!current ? <BlockState state="loading" title="正在加载订单…" /> : <>
        <JudgmentPoints rows={[
          { label: "应付", icon: Coins, tone: "money", value: `${vnd(current.payableVnd)} ₫`, reason: `申请 ${usdt(current.requestedUsdt)} USDT · 锁价 1 USDT = ${vnd(current.lockedFxRateVndPerUsdt)} ₫` },
          { label: "实际收款", state: current.receivedVnd !== null && current.payableVnd !== null && current.receivedVnd !== current.payableVnd ? "warn" : undefined,
            value: current.receivedVnd === null ? "—" : `${vnd(current.receivedVnd)} ₫`, reason: current.receivedVnd === null ? undefined : `到账 ${businessListTime(current.receivedAt, BANK_RECEIPT_ZONE).full}（越南时间）` },
          { label: "附言", value: current.memoCode || "—" },
          { label: "状态", state: orderTone(current) === "progress" ? undefined : orderTone(current), value: orderStatusText(current.status), reason: `原订单 ${originalOrderStatusText(current.intentStatus)} · 本地 ${settlementStatusText(current.settlementStatus)}` },
          ...(credited(current) ? [{ label: "入账", state: "ok" as const, value: `${usdt(current.creditedUsdt)} USDT`, reason: confirmationSourceText(current.confirmationSource) }]
            // 客服视图只读，不提示做不了的事（ST-39）。
            : actions.canManage || scoped ? [] : [{ label: "人工入账", value: current.manualCreditAllowed ? "可以，需财务主管操作" : manualBlockText(current.manualCreditBlockReason) }]),
        ]} />
        <D1UserBlock row={current} href={userHref(current)} />
        <Fold inset title="支付商与确认" summary={current.providerStatus == null ? "—" : `支付商：${providerStatusText(current.providerStatus, "未知")}`}>
          <KeyValues rows={[
            { key: "submit", label: "提交", value: submissionStatusText(current.submissionStatus) },
            { key: "provider", label: "支付商", value: providerStatusText(current.providerStatus) },
            ...(current.paymentRail === "HDPAY" && current.submissionStatus === "REJECTED" ? [{ key: "reject", label: "支付商拒绝原因", value: current.providerReason.trim()
              ? <D1Reason reason={current.providerReason} message={d1ReasonText(current.providerReason, "支付商拒绝原因待核实")} /> : "—" }] : []),
            { key: "settle", label: "本地结算", value: settlementStatusText(current.settlementStatus) },
            { key: "source", label: "确认来源", value: confirmationSourceText(current.confirmationSource) },
            { key: "confirm", label: "人工确认单号", value: current.manualConfirmationNo || "—", mono: !!current.manualConfirmationNo },
          ]} />
        </Fold>
        <Fold inset title="时间与付款页" summary={`截止 ${time(current.expiresAt)}`}>
          <KeyValues rows={[
            { key: "created", label: `创建（${zone}）`, value: time(current.createdAt) },
            { key: "expires", label: `截止（${zone}）`, value: time(current.expiresAt) },
            { key: "url", label: "付款页", value: current.paymentUrl
              ? (actions.blocked(current) ? "正在核对，暂不能打开" : <a className="rd-link" href={current.paymentUrl} target="_blank" rel="noopener noreferrer">打开（新窗口）</a>)
              : "无" },
          ]} />
        </Fold>
      </>}
    </Drawer>
  </>;
}
