"use client";
/**
 * 「我的客户」客户资料抽屉的资金视图（boards 03a、03b、03c、10）。
 * 上面一排币种和数据时间，统计带四格（可用余额、提现中金额、累计充值、累计提现），下面一张记录表，用分段「提现中 / 提现 / 充值」筛。
 * 本地选择状态（币种、分段、日期、勾选、页码、展开行）在这里；读取是 TODO(hd-impl) 的占位（不校验回包），换客户时整块重挂，旧请求随之作废。
 */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { ChevronDown, CircleCheck, CircleHelp, CircleX, Clock3, Hourglass, RefreshCw, ScanSearch, Send, Snowflake, TriangleAlert, Undo2, LoaderCircle, type LucideIcon } from "lucide-react";
import { BlockState, Button, Check, Explain, IconButton, Input, Pager, Segments, Stat, StatBand, StatusTag, Table, TableMessage, Td, Th, Tr, type StateTone } from "@/app/components/rd";
import { amountDisplay, fmtNum } from "@/lib/format";
import { formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { SupportClientError } from "@/lib/admin/m-support-client";
import { supportEnhancements } from "@/lib/admin/m-support-enhancements";
import { WITHDRAWAL_STAGE_LABEL, fundReasonText, withdrawalStageTone, type SupportFlowGroup, type SupportFlowKind, type SupportFundCurrencySummary, type SupportFundFlowRow, type SupportFundSummary, type WithdrawalStage } from "@/lib/admin/support-funds";
import { flowStatusLabel } from "./m3-customer-profile";
import "./m1-customer-funds.css";

export type FundsSegment = "UNFINISHED" | "WITHDRAWAL" | "DEPOSIT";
type Currency = "USDT" | "UVT";
const PAGE_SIZE = 10;
export const STAGE_ICON: Record<WithdrawalStage, LucideIcon> = { REVIEW: Clock3, WAITING: Hourglass, APPROVED: Send, PAYING: LoaderCircle, FROZEN: Snowflake, RECONCILING: ScanSearch, FAILED_UNREFUNDED: CircleX, RETURNED: Undo2, SUCCEEDED: CircleCheck, UNKNOWN: CircleHelp };
const CREDITED_CODES = new Set(["CREDITED", "CONFIRMED", "SUCCESS", "POSTED", "PAID", "COMPLETED"]);
/** 充值行的颜色：已入账绿（筛成只看已入账时灰字加图标，VS-21），拒付要人注意，失败红，进行中蓝，取消、过期、已退款灰。 */
export function depositTone(status: string, onlyCredited: boolean): StateTone {
  if (CREDITED_CODES.has(status)) return onlyCredited ? "neutral" : "ok";
  if (/^(CHARGEBACK|DISPUTED)/.test(status)) return "warn";
  if (["FAILED", "DECLINED", "ABNORMAL"].includes(status)) return "danger";
  if (["CREATED", "PENDING", "CONFIRMING", "WAITING_CONFIRMATION", "PROCESSING"].includes(status)) return "progress";
  if (["EXPIRED", "CANCELLED", "REFUNDED", "RETURNED"].includes(status)) return "done";
  return "neutral";
}
const time = (value: string | null | undefined) => value ? formatBusinessTimeCompact(value, "—") : "—";
const payout = (method: "CHAIN" | "BANK" | null | undefined) => method === "CHAIN" ? "链上" : method === "BANK" ? "银行" : "—";
/** 十进制字符串按位对齐后比较 a + b 是否等于 c，不转浮点。 */
export function sumEquals(a: string, b: string, c: string): boolean {
  const scale = Math.max(...[a, b, c].map(v => (v.split(".")[1] ?? "").length));
  const big = (v: string) => { const [i, f = ""] = v.split("."); return BigInt(i + f.padEnd(scale, "0")); };
  try { return big(a) + big(b) === big(c); } catch { return false; }
}
/** 单号中间省略：留前 16 位和后 16 位（boards 03a）；悬停看原生 title，键盘聚焦时出气泡写全文（ST-04、TX-28）。 */
export function OrderNo({ value }: { value: string }) {
  const [focused, setFocused] = useState(false);
  const cut = value.length > 33;
  const text = cut ? value.slice(0, 16) + "…" + value.slice(-16) : value;
  if (!cut) return <span className="m1-funds-no">{value}</span>;
  return <Tooltip.Provider delayDuration={100}><Tooltip.Root open={focused}>
    <Tooltip.Trigger asChild><span className="m1-funds-no" tabIndex={0} title={value} aria-label={"单号 " + value} onFocus={event => setFocused(event.currentTarget.matches(":focus-visible"))} onBlur={() => setFocused(false)}>{text}</span></Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Content className="rd-tip rd-cell-tip m1-funds-no-tip" sideOffset={6}>{value}</Tooltip.Content></Tooltip.Portal>
  </Tooltip.Root></Tooltip.Provider>;
}

type SummaryState = { kind: "loading" } | { kind: "error"; message: string } | { kind: "absent" } | { kind: "ready"; data: SupportFundSummary };
type FlowsState = { kind: "loading" } | { kind: "error"; message: string } | { kind: "mismatch" } | { kind: "ready"; rows: SupportFundFlowRow[]; total: number };

export function M1CustomerFunds({ customerId }: { customerId: string }) {
  const [currency, setCurrency] = useState<Currency>("USDT");
  const [summary, setSummary] = useState<SummaryState>({ kind: "loading" });
  const [summaryRead, setSummaryRead] = useState(0);
  const [reloading, setReloading] = useState(false);
  const [segment, setSegment] = useState<FundsSegment | null>(null);
  const [onlySucceeded, setOnlySucceeded] = useState(false);
  const [onlyCredited, setOnlyCredited] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [flows, setFlows] = useState<FlowsState>({ kind: "loading" });
  const [flowsRead, setFlowsRead] = useState(0);
  const hasSummary = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    if (!hasSummary.current) setSummary({ kind: "loading" });
    setReloading(true);
    supportEnhancements.fundSummary(customerId, controller.signal)
      .then(data => { if (controller.signal.aborted) return; hasSummary.current = true; setSummary({ kind: "ready", data }); })
      .catch(error => {
        if (controller.signal.aborted) return;
        hasSummary.current = false;
        // TODO(hd-impl): 旧后端（fund-summary 路由不存在，404 RESOURCE_NOT_FOUND）判成「还没有资金概要」；客户范围拒绝（SUPPORT_CUSTOMER_NOT_FOUND 等）走 invalidateCustomerOnDenied。
        if (error instanceof SupportClientError && error.status === 404 && error.backendMessage === "RESOURCE_NOT_FOUND") setSummary({ kind: "absent" });
        else setSummary({ kind: "error", message: displayAdminReadError(error) });
      })
      .finally(() => { if (!controller.signal.aborted) setReloading(false); });
    return () => controller.abort();
  }, [customerId, summaryRead]);

  const ready = summary.kind === "ready" ? summary.data : null;
  const currencies = useMemo(() => (ready?.currencies ?? []).map(row => row.currency).filter((code): code is Currency => code === "USDT" || code === "UVT"), [ready]);
  const current: SupportFundCurrencySummary | undefined = ready?.currencies.find(row => row.currency === currency);
  const status = (path: string) => current?.fieldStatuses[path];
  const known = (path: string) => status(path) === "READY" || status(path) === "PARTIAL";
  const hidden = (path: string) => status(path) === "FORBIDDEN";
  const reason = (...paths: string[]) => fundReasonText(paths.map(path => current?.reasons[path]).find(Boolean));
  const unfinishedCount = current && known("unfinished.count") ? current.unfinished.count : null;
  const unknownCount = current?.unfinished.unknownCount ?? 0;

  // 默认分段：有提现中停「提现中」，为 0 或读不准时停「充值」（boards README 实现说明 2）。只在第一次读到概要时定，之后跟操作走。
  useEffect(() => { if (ready && segment === null) setSegment(unfinishedCount && unfinishedCount > 0 ? "UNFINISHED" : "DEPOSIT"); }, [ready, segment, unfinishedCount]);

  const datesInvalid = Boolean(from && to && from > to);
  const filterActive = segment === "WITHDRAWAL" ? Boolean(from || to || onlySucceeded) : segment === "DEPOSIT" ? Boolean(from || to || onlyCredited) : false;
  const kind: SupportFlowKind = segment === "DEPOSIT" ? "DEPOSIT" : "WITHDRAWAL";
  const group: SupportFlowGroup | undefined = segment === "UNFINISHED" ? "UNFINISHED" : segment === "WITHDRAWAL" ? (onlySucceeded ? "SUCCEEDED" : undefined) : onlyCredited ? "CREDITED" : undefined;
  const range = segment === "UNFINISHED" ? { from: "", to: "" } : { from, to };

  useEffect(() => {
    if (!ready || !segment || datesInvalid) return;
    const controller = new AbortController();
    setFlows({ kind: "loading" }); setExpanded(new Set());
    const asked = { pageNum: page, currency, kind, group, from: range.from || undefined, to: range.to || undefined };
    supportEnhancements.fundFlows(customerId, asked, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        const data = result.data;
        if (result.status !== "READY" || !data) { setFlows({ kind: "error", message: result.status === "FORBIDDEN" ? "当前账号看不到这位客户的资金记录。" : "资金记录暂时无法加载，请稍后重试。" }); return; }
        // TODO(hd-impl): 回显核对按 B153 接（kind、group、currency、日期）；现在只比这几项，对不上就停止显示。
        const echoOk = data.kind === kind && (data.group ?? undefined) === group && data.currency === currency && (data.from ?? "") === range.from && (data.to ?? "") === range.to;
        if (!echoOk) { setFlows({ kind: "mismatch" }); return; }
        setFlows({ kind: "ready", rows: data.records, total: data.total });
      })
      .catch(error => { if (!controller.signal.aborted) setFlows({ kind: "error", message: displayAdminReadError(error) }); });
    return () => controller.abort();
    // range 由 segment、from、to 算出，不单独列。
  }, [customerId, ready, segment, currency, kind, group, from, to, page, flowsRead, datesInvalid]);

  const pickSegment = (next: FundsSegment) => { setSegment(next); setPage(1); };
  const pickCurrency = (next: Currency) => { setCurrency(next); setPage(1); };
  const clearFilters = () => { setFrom(""); setTo(""); setOnlySucceeded(false); setOnlyCredited(false); setPage(1); };
  const refresh = () => { setSummaryRead(n => n + 1); setFlowsRead(n => n + 1); };
  const toggle = (id: string) => setExpanded(old => { const next = new Set(old); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  if (summary.kind === "absent") return <div className="m1-funds"><BlockState state="empty" title="这里暂时看不到资金" detail="资料视图照常可用。" /></div>;

  const unit = currency;
  const other = ready?.currencies.find(row => row.currency !== currency);
  const otherAvailable = other && (other.fieldStatuses.available === "READY") && other.available !== null ? other.currency + " 可用 " + amountDisplay(other.available) : undefined;
  const dash = "—";
  const balance = !current || hidden("available") ? null : known("available") && current.available !== null
    ? <Stat label="可用余额" value={amountDisplay(current.available)} unit={unit} sub={otherAvailable} />
    : <Stat label="可用余额" value={dash} sub={otherAvailable} explain={reason("available")} />;
  const unfinishedStat = !current || hidden("unfinished.count") ? null : unfinishedCount !== null && known("unfinished.principal") && current.unfinished.principal !== null
    ? <Stat label="提现中金额" value={amountDisplay(current.unfinished.principal)} unit={unfinishedCount > 0 ? unit : undefined} sub={fmtNum(unfinishedCount) + " 笔" + (unknownCount > 0 ? " · 另 " + fmtNum(unknownCount) + " 笔状态未知" : "")} explain="钱已从余额扣出，还没到账也没退回。状态暂时无法确认的单不算在里面。" />
    : <Stat label="提现中金额" value={dash} sub={unknownCount > 0 ? fmtNum(unknownCount) + " 笔状态未知" : undefined} explain={reason("unfinished.count", "unfinished.principal")} />;
  const depositStat = !current || hidden("deposit.total") ? null : known("deposit.total") && known("deposit.count") && current.deposit.total !== null && current.deposit.count !== null
    ? <Stat label="累计充值" value={amountDisplay(current.deposit.total)} unit={current.deposit.count > 0 ? unit : undefined} sub={fmtNum(current.deposit.count) + " 笔"} explain="已入账的充值。在「充值」里勾「只看已入账」可以逐条核对。" />
    : <Stat label="累计充值" value={dash} explain={reason("deposit.total", "deposit.count")} />;
  const w = current?.withdrawal;
  const withdrawalKnown = Boolean(w && known("withdrawal.principal") && known("withdrawal.count") && w.principal !== null && w.count !== null);
  const withdrawalSub = w && withdrawalKnown ? [fmtNum(w.count!) + " 笔", known("withdrawal.fee") && w.fee !== null ? "手续费 " + amountDisplay(w.fee) : null, known("withdrawal.net") && w.net !== null ? "实际到账 " + amountDisplay(w.net) : null].filter(Boolean).join(" · ") : undefined;
  const withdrawalReason = current?.reasons["withdrawal.principal"] ?? current?.reasons["withdrawal.count"];
  const withdrawalStat = !current || hidden("withdrawal.principal") ? null : withdrawalKnown
    ? <Stat label="累计提现" value={amountDisplay(w!.principal!)} unit={w!.count! > 0 ? unit : undefined} sub={withdrawalSub} explain="已到账的提现本金，手续费和实际到账另列。在「提现」里勾「只看已到账」可以逐条核对。" />
    : <Stat label="累计提现" value={dash} explain={withdrawalReason === "WITHDRAWAL_STAGE_UNKNOWN" ? "有提现单的状态暂时无法确认，确认后显示累计提现和笔数。" : fundReasonText(withdrawalReason)} />;

  const noun = segment === "DEPOSIT" ? "充值" : "提现";
  const sortNote = segment === "UNFINISHED" ? "按提交时间从早到晚" + (unknownCount > 0 ? " · 状态未知的" + (unknownCount > 1 ? " " + fmtNum(unknownCount) + " 笔" : "那笔") + "在「提现」里" : "") : "按提交时间从新到旧";
  const onlyDone = segment === "DEPOSIT" ? onlyCredited : onlySucceeded;

  const row = (r: SupportFundFlowRow) => {
    const open = expanded.has(r.id);
    const stage = r.withdrawalStage;
    const isWithdrawal = r.kind === "WITHDRAWAL";
    const tag = isWithdrawal && stage
      ? <StatusTag tone={withdrawalStageTone(stage, onlySucceeded && segment === "WITHDRAWAL")} icon={STAGE_ICON[stage]}>{WITHDRAWAL_STAGE_LABEL[stage]}</StatusTag>
      : isWithdrawal ? <StatusTag tone="done" icon={CircleHelp}>状态未知</StatusTag>
      : <StatusTag tone={depositTone(r.status, onlyCredited)} icon={/^(CHARGEBACK|DISPUTED)/.test(r.status) ? TriangleAlert : undefined}>{flowStatusLabel(r.status)}</StatusTag>;
    const creditedNote = !isWithdrawal && onlyCredited && !CREDITED_CODES.has(r.status) ? <span className="m1-funds-row-note">已计入累计充值</span> : null;
    const fee = r.fee !== null ? <>{amountDisplay(r.fee)} <small>{r.currency}</small></> : dash;
    const unfinished = stage && !["SUCCEEDED", "RETURNED", "UNKNOWN"].includes(stage);
    const settled = stage === "SUCCEEDED" && r.fee !== null && r.net !== null && sumEquals(r.fee, r.net, r.principal);
    const facts: Array<[string, ReactNode, boolean?]> = isWithdrawal ? [
      ["手续费", fee],
      ...(unfinished && r.payoutMethod === "BANK" ? [] : unfinished ? [["预计到账", r.net !== null ? <>{amountDisplay(r.net)} <small>{r.currency}</small></> : dash] as [string, ReactNode]]
        : stage === "SUCCEEDED" ? [["实际到账", settled ? <>{amountDisplay(r.net!)} <small>{r.currency}</small>{r.payoutMethod === "BANK" && r.settledPaymentAmount ? <> · {amountDisplay(r.settledPaymentAmount)} <small>₫ 银行实付</small></> : null}</> : dash] as [string, ReactNode]] : []),
      ["到账方式", payout(r.payoutMethod)],
      ...(unfinished && r.payoutMethod === "BANK" ? [["预计到账", r.paymentAmount ? <>{amountDisplay(r.paymentAmount)} <small>₫ · 按提交时的银行报价</small></> : dash, true] as [string, ReactNode, boolean]] : []),
      ["完成时间", time(r.completedAt)],
    ] : [["入账时间", time(r.creditedAt)], ["充值方式", payout(r.channel)]];
    const note = stage === "UNKNOWN" ? "暂时无法确认是否到账。" : stage === "RETURNED" ? "已退回余额，不会到账。" : null;
    return <Fragment key={r.id}>
      <Tr onOpen={() => toggle(r.id)} aria-expanded={open} data-expanded={open ? "" : undefined} className="m1-funds-row">
        <Td><span className="m1-funds-main">{time(r.createdAt)}</span><OrderNo value={r.bizNo} /></Td>
        <Td><span className="m1-funds-status">{tag}{creditedNote}</span></Td>
        <Td align="right"><span className="m1-funds-amount">{amountDisplay(r.principal)}<ChevronDown className="m1-funds-caret" size={14} aria-hidden /></span></Td>
      </Tr>
      {open && <tr className="m1-funds-detail"><td colSpan={3}>
        <dl className="m1-funds-facts">{facts.map(([k, v, wide]) => <div key={k} data-wide={wide ? "" : undefined}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {note && <p className="m1-funds-detail-note">{note}</p>}
      </td></tr>}
    </Fragment>;
  };

  const table = flows.kind === "error" || flows.kind === "mismatch"
    ? <BlockState state="error" title="资金记录加载失败" detail={flows.kind === "mismatch" ? "收到的数据不完整，已停止显示。" : flows.message} onRetry={() => setFlowsRead(n => n + 1)} />
    : <Table label="资金记录" className="m1-funds-table">
      <colgroup><col className="m1-funds-col-main" /><col className="m1-funds-col-status" /><col className="m1-funds-col-amount" /></colgroup>
      <thead><Tr><Th>提交时间 · 单号</Th><Th>状态</Th><Th align="right">金额（{unit}）</Th></Tr></thead>
      <tbody>
        {flows.kind === "loading" ? <TableMessage columns={3} role="status">正在加载资金记录…</TableMessage>
          : flows.rows.length === 0 ? (filterActive
            ? <TableMessage columns={3}>没有符合条件的{noun}记录。<Button size="sm" variant="ghost" onClick={clearFilters}>清除筛选</Button></TableMessage>
            : <TableMessage columns={3}>{segment === "UNFINISHED" ? "暂无提现中的单。" : "暂无" + noun + "记录。"}</TableMessage>)
          : flows.rows.map(row)}
      </tbody>
    </Table>;

  return <div className="m1-funds">
    <div className="m1-funds-top">
      <Segments label="币种" value={currency} onChange={pickCurrency} items={(currencies.length ? currencies : ["USDT", "UVT"] as Currency[]).map(code => ({ value: code, label: code }))} />
      <span className="m1-funds-time">{ready ? "数据时间 " + time(ready.evaluatedAt) + "（北京时间）" : null}</span>
      <IconButton aria-label="刷新资金" disabledReason={reloading || flows.kind === "loading" && Boolean(ready) ? "正在加载" : undefined} onClick={refresh}><RefreshCw size={16} aria-hidden /></IconButton>
    </div>
    {summary.kind === "loading" ? <BlockState state="loading" title="正在加载资金…" />
      : summary.kind === "error" ? <BlockState state="error" title="资金加载失败" detail={summary.message} onRetry={() => setSummaryRead(n => n + 1)} />
      : !current ? <BlockState state="empty" title={"暂无 " + currency + " 资金"} />
      : <>
        <StatBand label={currency + " 资金"}>{balance}{unfinishedStat}{depositStat}{withdrawalStat}</StatBand>
        <Segments label="资金记录分段" value={segment ?? "DEPOSIT"} onChange={pickSegment} items={[
          { value: "UNFINISHED", label: "提现中", count: unfinishedCount ?? undefined },
          { value: "WITHDRAWAL", label: "提现" },
          { value: "DEPOSIT", label: "充值" },
        ]} />
        {segment !== "UNFINISHED" && <div className="m1-funds-filter">
          <span className="m1-funds-filter-label" id={"m1-funds-date-" + customerId}>提交日期（北京时间）<Explain label="提交日期的说明" content="按北京时间算，开始和结束当天都算在内。只填一头也可以。" /></span>
          <div className="m1-funds-filter-row">
            <span className="rd-filter-range m1-funds-dates" role="group" aria-labelledby={"m1-funds-date-" + customerId}>
              <Input type="date" aria-label="开始日期" value={from} max={to || undefined} aria-invalid={datesInvalid || undefined} onChange={event => { setFrom(event.target.value); setPage(1); }} />
              <span aria-hidden>至</span>
              <Input type="date" aria-label="结束日期" value={to} min={from || undefined} aria-invalid={datesInvalid || undefined} onChange={event => { setTo(event.target.value); setPage(1); }} />
            </span>
            <Check label={segment === "DEPOSIT" ? "只看已入账" : "只看已到账"} checked={onlyDone} onChange={event => { if (segment === "DEPOSIT") setOnlyCredited(event.target.checked); else setOnlySucceeded(event.target.checked); setPage(1); }} />
            <Button size="sm" variant="ghost" className="m1-funds-clear" disabledReason={filterActive ? undefined : "没有筛选条件"} onClick={clearFilters}>清除筛选</Button>
          </div>
          {datesInvalid && <p className="rd-toolbar-note m1-funds-invalid" data-tone="warn" role="alert">开始日期不能晚于结束日期，这次没有查询。</p>}
        </div>}
        <p className="m1-funds-sort">{sortNote}</p>
        {table}
        {flows.kind === "ready" && flows.total > 0 && <Pager label="资金记录" total={flows.total} page={page} pageSize={PAGE_SIZE} sizes={[PAGE_SIZE]} onPage={setPage} onPageSize={() => undefined} />}
      </>}
  </div>;
}
