"use client";
/**
 * 「我的客户」客户资料抽屉的资金视图（boards 03a、03b、03c、10）。
 * 上面一排币种和数据时间，统计带四格（可用余额、提现中金额、累计充值、累计提现），下面一张记录表，用分段「提现中 / 提现 / 充值」筛。
 * 本地选择状态（币种、分段、日期、勾选、页码、展开行）在这里；回包在 m-support-enhancements 按 B153 校验。换客户时整块重挂，旧请求随之作废；
 * 记录表的结果记着是哪次请求的，切分段、币种、日期、勾选、翻页后旧结果不会落到新条件上（ST-27）；日期倒序时只留同币种、同分段、同页的上次结果（ST-19）。
 */
import { usePagerSnapshot } from "@/app/components/rd/use-list-size";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, CircleHelp, RefreshCw, TriangleAlert } from "lucide-react";
import { ListTime, BlockState, Button, Check, Explain, IconButton, Input, Pager, Segments, Stat, StatBand, StatusTag, Table, TableMessage, Td, Th, Tr } from "@/app/components/rd";
import { amountDisplay, fmtNum } from "@/lib/format";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { supportEnhancements } from "@/lib/admin/m-support-enhancements";
import { WITHDRAWAL_STAGE_LABEL, fundReasonText, withdrawalStageTone, type SupportFlowGroup, type SupportFlowKind, type SupportFundCurrencySummary, type SupportFundFlowRow, type SupportFundSummary, type WithdrawalStage } from "@/lib/admin/support-funds";
import { CREDITED_CODES, OrderNo, STAGE_ICON, depositTone, flowStatusLabel, sumEquals } from "./support-fund-parts";
import { gapped, useEvenGaps } from "../even-gaps";
import "./m1-personal-workbench.css";

export type FundsSegment = "UNFINISHED" | "WITHDRAWAL" | "DEPOSIT";
/** 币种按 fund-summary 给的列（USDT、UVT 之外的照列，显示原代码，ST-21）。 */
type Currency = string;
const time = (value: string | null | undefined) => value ? formatBusinessTimeCompact(value, "—") : "—";
const payout = (method: "CHAIN" | "BANK" | null | undefined) => method === "CHAIN" ? "链上" : method === "BANK" ? "银行" : "—";

type SummaryState = { kind: "loading" } | { kind: "error"; message: string } | { kind: "absent" } | { kind: "ready"; data: SupportFundSummary };
/** denied：分组本身 FORBIDDEN，没有重试（ST-39）；idle：日期倒序没有发请求，也没有同币种、同分段、同页的上次结果可留。 */
type FlowsState = { kind: "loading" } | { kind: "idle" } | { kind: "denied" } | { kind: "error"; message: string } | { kind: "ready"; rows: SupportFundFlowRow[]; total: number };

/**
 * absent：名单已经确认是旧后端（带 includeFunds 读回来的行都没有 funds），不请求 fund-summary，直接写看不到资金（B153 旧后端降级）。
 * onDenied：读取被拒时交给抽屉判断是不是整位客户的范围被收回（只有 SUPPORT_CUSTOMER_NOT_FOUND、403），是就清名单行和明细，这里不再显示什么。
 */
/** 读取器：M1 不传，照旧读 support-workbench；C1 资金明细传自己的（按 userKey 读 B164 §2 的两个接口），回包形状相同。 */
export type FundsReader = Pick<typeof supportEnhancements, "fundSummary" | "fundFlows">;

export function M1CustomerFunds({ customerId, absent = false, onDenied, reader = supportEnhancements }: { customerId: string; absent?: boolean; onDenied: (error: unknown) => boolean; reader?: FundsReader }) {
  const [currency, setCurrency] = useState<Currency>("USDT");
  const [summary, setSummary] = useState<SummaryState>({ kind: "loading" });
  const [summaryRead, setSummaryRead] = useState(0);
  const [reloading, setReloading] = useState(false);
  const [segment, setSegment] = useState<FundsSegment | null>(null);
  const [onlySucceeded, setOnlySucceeded] = useState(false);
  const [onlyCredited, setOnlyCredited] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [flowsRead_, setFlows] = useState<{ key: string; scope: string; state: FlowsState } | null>(null);
  const [flowsRead, setFlowsRead] = useState(0);
  const hasSummary = useRef(false);
  const onDeniedRef = useRef(onDenied);
  onDeniedRef.current = onDenied;

  useEffect(() => {
    if (absent) { setSummary({ kind: "absent" }); return; }
    const controller = new AbortController();
    if (!hasSummary.current) setSummary({ kind: "loading" });
    setReloading(true);
    reader.fundSummary(customerId, controller.signal)
      .then(data => { if (controller.signal.aborted) return; hasSummary.current = data !== null; setSummary(data ? { kind: "ready", data } : { kind: "absent" }); })
      .catch(error => {
        if (controller.signal.aborted || onDeniedRef.current(error)) return;
        hasSummary.current = false;
        setSummary({ kind: "error", message: supportContractReadError(error) ?? displayAdminReadError(error) });
      })
      .finally(() => { if (!controller.signal.aborted) setReloading(false); });
    return () => controller.abort();
  }, [customerId, summaryRead, absent, reader]);

  const ready = summary.kind === "ready" ? summary.data : null;
  const currencies = useMemo(() => (ready?.currencies ?? []).map(row => row.currency), [ready]);
  const current: SupportFundCurrencySummary | undefined = ready?.currencies.find(row => row.currency === currency);
  const status = (path: string) => current?.fieldStatuses[path];
  const known = (path: string) => status(path) === "READY" || status(path) === "PARTIAL";
  const hidden = (path: string) => status(path) === "FORBIDDEN";
  const reason = (...paths: string[]) => fundReasonText(paths.map(path => current?.reasons[path]).find(Boolean));
  const unfinishedCount = current && known("unfinished.count") ? current.unfinished.count : null;
  const unknownCount = current?.unfinished.unknownCount ?? 0;

  // 默认分段：有提现中停「提现中」，为 0 或读不准时停「充值」（boards README 实现说明 2）。只在第一次读到概要时定，之后跟操作走；「清除筛选」回到它（ST-21、ST-22）。
  const defaultSegment: FundsSegment = unfinishedCount && unfinishedCount > 0 ? "UNFINISHED" : "DEPOSIT";
  useEffect(() => { if (ready && segment === null) setSegment(defaultSegment); }, [ready, segment, defaultSegment]);

  // 「提现中」不读日期（分段里没有日期框），日期草稿倒着也照常查。
  const datesInvalid = segment !== "UNFINISHED" && Boolean(from && to && from > to);
  /** 日期和勾选：决定空表写「没有符合条件的…」。 */
  const conditionsActive = segment === "WITHDRAWAL" ? Boolean(from || to || onlySucceeded) : segment === "DEPOSIT" ? Boolean(from || to || onlyCredited) : false;
  /** 分段也算这张表的筛选（boards/README「例外和已定做法」）：不在默认分段时「清除筛选」可用。 */
  const filterActive = conditionsActive || segment !== null && segment !== defaultSegment;
  const kind: SupportFlowKind = segment === "DEPOSIT" ? "DEPOSIT" : "WITHDRAWAL";
  const group: SupportFlowGroup | undefined = segment === "UNFINISHED" ? "UNFINISHED" : segment === "WITHDRAWAL" ? (onlySucceeded ? "SUCCEEDED" : undefined) : onlyCredited ? "CREDITED" : undefined;
  const range = segment === "UNFINISHED" ? { from: "", to: "" } : { from, to };
  const asked = { pageNum: page, pageSize, currency, kind, group, from: range.from || undefined, to: range.to || undefined };
  const askedKey = JSON.stringify([asked, flowsRead]);
  const scopeKey = JSON.stringify([currency, segment, page, pageSize]);
  // 只显示这次条件的结果；条件一变，旧结果和展开行都不再显示，等新请求回来。
  // 日期倒序时不发请求：只有同币种、同分段、同页的上次结果留着（ST-19），别的币种、分段或页的旧记录不留。
  const flows: FlowsState = flowsRead_ && flowsRead_.key === askedKey ? flowsRead_.state
    : datesInvalid ? flowsRead_ && flowsRead_.scope === scopeKey ? flowsRead_.state : { kind: "idle" }
    : { kind: "loading" };

  useEffect(() => {
    if (!ready || !segment || datesInvalid) return;
    const controller = new AbortController();
    if (flowsRead_?.key !== askedKey) setExpanded(new Set());
    // 分组请求本身的状态先看，READY 时回显和每一行已在 fundFlows 里核对过，对不上按收到的数据不完整报错（ST-37）。
    reader.fundFlows(customerId, asked, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        const data = result.data;
        // 总数变少、这一页已超出最后一页：读取成功后退到最后一页再读（ST-13）；失败时页码不动。
        const last = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;
        if (result.status === "READY" && data && asked.pageNum > last) { setPage(last); return; }
        setFlows({ key: askedKey, scope: scopeKey, state: result.status === "FORBIDDEN" ? { kind: "denied" } : result.status !== "READY" || !data
          ? { kind: "error", message: "资金记录暂时无法加载，请稍后重试。" }
          : { kind: "ready", rows: data.records, total: data.total } });
      })
      .catch(error => { if (!controller.signal.aborted && !onDeniedRef.current(error)) setFlows({ key: askedKey, scope: scopeKey, state: { kind: "error", message: supportContractReadError(error) ?? displayAdminReadError(error) } }); });
    return () => controller.abort();
    // asked 由下面这些算出，askedKey 已含 flowsRead。
  }, [customerId, summary.kind, segment, datesInvalid, askedKey, reader]);

  // 记录表列间隙均分（层级表「通用写法」），记录或展开行变了重新量。
  useEvenGaps("m1-funds-table-" + customerId, [flows, expanded, currency]);
  const pickSegment = (next: FundsSegment) => { setSegment(next); setPage(1); };
  const pickCurrency = (next: Currency) => { setCurrency(next); setPage(1); };
  const clearFilters = () => { setSegment(defaultSegment); setFrom(""); setTo(""); setOnlySucceeded(false); setOnlyCredited(false); setPage(1); };
  /** 改日期回第 1 页；倒序时页码不动（这次没有查询），同页的上次结果才留得住。 */
  const pickDates = (nextFrom: string, nextTo: string) => { setFrom(nextFrom); setTo(nextTo); if (!(nextFrom && nextTo && nextFrom > nextTo)) setPage(1); };
  const refresh = () => { setSummaryRead(n => n + 1); setFlowsRead(n => n + 1); };
  const toggle = (id: string) => setExpanded(old => { const next = new Set(old); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const flowPager = usePagerSnapshot(flows.kind === "ready" ? { total: flows.total, page, pageSize } : null,
    flows.kind === "loading", customerId);
  if (summary.kind === "absent") return <div className="m1-funds"><BlockState state="empty" title="这里暂时看不到资金" detail="资料视图照常可用。" /></div>;

  const unit = currency;
  const other = ready?.currencies.find(row => row.currency !== currency);
  const otherAvailable = other && (other.fieldStatuses.available === "READY") && other.available !== null ? other.currency + " 可用 " + amountDisplay(other.available) : undefined;
  const dash = "—";
  const balance = !current || hidden("available") ? null : known("available") && current.available !== null
    ? <Stat label="可用余额" lead value={amountDisplay(current.available)} unit={unit} sub={otherAvailable} />
    : <Stat label="可用余额" value={dash} sub={otherAvailable} explain={reason("available")} />;
  const unfinishedStat = !current || hidden("unfinished.count") ? null : unfinishedCount !== null && known("unfinished.principal") && current.unfinished.principal !== null
    ? <Stat label="提现中金额" value={amountDisplay(current.unfinished.principal)} unit={unfinishedCount > 0 ? unit : undefined} sub={fmtNum(unfinishedCount) + " 笔" + (unknownCount > 0 ? " · 另 " + fmtNum(unknownCount) + " 笔状态未知" : "")} explain="钱已从余额扣出，还没到账也没退回。状态暂时无法确认的单不算在里面。" />
    : <Stat label="提现中金额" value={dash} sub={unknownCount > 0 ? fmtNum(unknownCount) + " 笔状态未知" : undefined} explain={reason("unfinished.count", "unfinished.principal")} />;
  const depositStat = !current || hidden("deposit.total") ? null : known("deposit.total") && known("deposit.count") && current.deposit.total !== null && current.deposit.count !== null
    ? <Stat label="累计充值" value={amountDisplay(current.deposit.total)} unit={current.deposit.count > 0 ? unit : undefined} sub={fmtNum(current.deposit.count) + " 笔"} explain="已入账的充值合计。" />
    : <Stat label="累计充值" value={dash} explain={reason("deposit.total", "deposit.count")} />;
  const w = current?.withdrawal;
  const withdrawalKnown = Boolean(w && known("withdrawal.principal") && known("withdrawal.count") && w.principal !== null && w.count !== null);
  const withdrawalSub = w && withdrawalKnown ? [fmtNum(w.count!) + " 笔", known("withdrawal.fee") && w.fee !== null ? "手续费 " + amountDisplay(w.fee) : null, known("withdrawal.net") && w.net !== null ? "实际到账 " + amountDisplay(w.net) : null].filter(Boolean).join(" · ") : undefined;
  const withdrawalReason = current?.reasons["withdrawal.principal"] ?? current?.reasons["withdrawal.count"];
  const withdrawalStat = !current || hidden("withdrawal.principal") ? null : withdrawalKnown
    ? <Stat label="累计提现" value={amountDisplay(w!.principal!)} unit={w!.count! > 0 ? unit : undefined} sub={withdrawalSub} explain="已到账的提现本金合计，手续费和实际到账另列。" />
    : <Stat label="累计提现" value={dash} explain={withdrawalReason === "WITHDRAWAL_STAGE_UNKNOWN" ? "有提现单的状态暂时无法确认，确认后显示累计提现和笔数。" : fundReasonText(withdrawalReason)} />;

  const noun = segment === "DEPOSIT" ? "充值" : "提现";
  const sortNote = segment === "UNFINISHED" ? "按提交时间从早到晚" + (unknownCount > 0 ? " · 状态未知的" + (unknownCount > 1 ? " " + fmtNum(unknownCount) + " 笔" : "那笔") + "在「提现」里" : "") : "按提交时间从新到旧";
  const onlyDone = segment === "DEPOSIT" ? onlyCredited : onlySucceeded;

  const row = (r: SupportFundFlowRow) => {
    const open = expanded.has(r.sourceId);
    const stage = r.withdrawalStage;
    const isWithdrawal = r.kind === "WITHDRAWAL";
    const tag = isWithdrawal && stage
      ? <StatusTag tone={stage === "UNKNOWN" ? "warn" : withdrawalStageTone(stage, onlySucceeded && segment === "WITHDRAWAL")} icon={STAGE_ICON[stage]}>{stage === "UNKNOWN" ? "未知" : WITHDRAWAL_STAGE_LABEL[stage]}</StatusTag>
      : isWithdrawal ? <StatusTag tone="warn" icon={CircleHelp}>未知</StatusTag>
      : <StatusTag tone={depositTone(r.status, onlyCredited)} icon={/^(CHARGEBACK|DISPUTED)/.test(r.status) ? TriangleAlert : undefined}>{flowStatusLabel(r.status)}</StatusTag>;
    const creditedNote = !isWithdrawal && onlyCredited && !CREDITED_CODES.has(r.status) ? <span className="m1-funds-row-note">已计入累计充值</span> : null;
    // 这张表只挂在抽屉里（C1 资金明细、M1 客户资料），金额用内容色，不按列表上色（VS-14）。
    const flow = (value: string) => amountDisplay(value);
    const fee = r.fee !== null ? <>{flow(r.fee)} <small>{r.currency}</small></> : dash;
    const unfinished = stage && !["SUCCEEDED", "RETURNED", "UNKNOWN"].includes(stage);
    const settled = stage === "SUCCEEDED" && r.fee !== null && r.net !== null && sumEquals(r.fee, r.net, r.principal);
    const facts: Array<[string, ReactNode, boolean?]> = isWithdrawal ? [
      ["手续费", fee],
      ...(unfinished && r.payoutMethod === "BANK" ? [] : unfinished ? [["预计到账", r.net !== null ? <>{flow(r.net)} <small>{r.currency}</small></> : dash] as [string, ReactNode]]
        : stage === "SUCCEEDED" ? [["实际到账", settled ? <>{flow(r.net!)} <small>{r.currency}</small>{r.payoutMethod === "BANK" && r.settledPaymentAmount ? <> · {flow(r.settledPaymentAmount)} <small>₫ 银行实付</small></> : null}</> : dash] as [string, ReactNode]] : []),
      ["到账方式", payout(r.payoutMethod)],
      ...(unfinished && r.payoutMethod === "BANK" ? [["预计到账", r.paymentAmount ? <>{flow(r.paymentAmount)} <small>₫ · 按提交时的银行报价</small></> : dash, true] as [string, ReactNode, boolean]] : []),
      ["完成时间", time(r.completedAt)],
    ] : [["入账时间", time(r.completedAt)]];
    const note = stage === "UNKNOWN" ? "暂时无法确认是否到账。" : stage === "RETURNED" ? "已退回余额，不会到账。" : null;
    return <Fragment key={r.sourceId}>
      <Tr onOpen={() => toggle(r.sourceId)} aria-expanded={open} data-expanded={open ? "" : undefined} className="m1-funds-row">
        {gapped("td", [
          <Td key="main"><span className="m1-funds-main"><ListTime value={r.createdAt} primary /></span><OrderNo value={r.bizNo} /></Td>,
          <Td key="status"><span className="m1-funds-status">{tag}{creditedNote}</span></Td>,
          <Td key="amount" align="right"><span className="m1-funds-amount">{flow(r.principal)}<ChevronDown className="m1-funds-caret" size={14} aria-hidden /></span></Td>,
        ])}
      </Tr>
      {open && <tr className="m1-funds-detail"><td colSpan={5}>
        <dl className="m1-funds-facts">{facts.map(([k, v, wide]) => <div key={k} data-wide={wide ? "" : undefined}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {note && <p className="m1-funds-detail-note">{note}</p>}
      </td></tr>}
    </Fragment>;
  };

  const zone = businessZone().label;
  const unfinishedEmpty = unknownCount > 0 ? "没有已确认的提现中单，另有 " + fmtNum(unknownCount) + " 笔状态未知，可在「提现」里查看。" : unfinishedCount === null ? "提现中的单暂时无法确认。" : "暂无提现中的单。";
  const table = flows.kind === "error"
    ? <BlockState state="error" title="资金记录加载失败" detail={flows.message} onRetry={() => setFlowsRead(n => n + 1)} />
    : flows.kind === "denied" ? <BlockState state="denied" compact title="无权限" />
    : <Table id={"m1-funds-table-" + customerId} label="资金记录" className="m1-funds-table">
      <thead><Tr>{gapped("th", [<Th key="main">提交时间 · 单号</Th>, <Th key="status">状态</Th>, <Th key="amount" align="right">金额（{unit}）</Th>])}</Tr></thead>
      <tbody>
        {flows.kind === "loading" ? <TableMessage columns={5} role="status">正在加载资金记录…</TableMessage>
          : flows.kind === "idle" ? <TableMessage columns={5}>改好日期后显示记录。</TableMessage>
          : flows.rows.length === 0 ? (conditionsActive
            ? <TableMessage columns={5}>没有符合条件的{noun}记录。<Button size="sm" variant="ghost" onClick={clearFilters}>清除筛选</Button></TableMessage>
            : <TableMessage columns={5}>{segment === "UNFINISHED" ? unfinishedEmpty : "暂无" + noun + "记录。"}</TableMessage>)
          : flows.rows.map(row)}
      </tbody>
    </Table>;

  return <div className="m1-funds">
    <div className="m1-funds-top">
      <Segments label="币种" value={currency} onChange={pickCurrency} items={(currencies.length ? currencies : ["USDT", "UVT"] as Currency[]).map(code => ({ value: code, label: code }))} />
      <span className="m1-funds-time">{ready?.evaluatedAt ? <>数据时间 <ListTime value={ready.evaluatedAt} />（{zone}）</> : null}</span>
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
        {/* 停在不是默认的「提现中」时只给「清除筛选」（ST-22），日期和勾选这一段用不上，不显示。 */}
        {segment === "UNFINISHED" && defaultSegment !== "UNFINISHED" && flows.kind !== "denied" && <div className="m1-funds-filter">
          <div className="m1-funds-filter-row">
            <Button size="sm" variant="ghost" className="m1-funds-clear" onClick={clearFilters}>清除筛选</Button>
          </div>
        </div>}
        {segment !== "UNFINISHED" && flows.kind !== "denied" && <div className="m1-funds-filter">
          <span className="m1-funds-filter-label" id={"m1-funds-date-" + customerId}>提交日期（{zone}）<Explain label="提交日期的说明" content={"按" + zone + "算，开始和结束当天都算在内。只填一头也可以。"} /></span>
          <div className="m1-funds-filter-row">
            <span className="rd-filter-range m1-funds-dates" role="group" aria-labelledby={"m1-funds-date-" + customerId}>
              <Input type="date" aria-label="开始日期" value={from} max={to || undefined} aria-invalid={datesInvalid || undefined} onChange={event => pickDates(event.target.value, to)} />
              <span aria-hidden>至</span>
              <Input type="date" aria-label="结束日期" value={to} min={from || undefined} aria-invalid={datesInvalid || undefined} onChange={event => pickDates(from, event.target.value)} />
            </span>
            <Check label={segment === "DEPOSIT" ? "只看已入账" : "只看已到账"} checked={onlyDone} onChange={event => { if (segment === "DEPOSIT") setOnlyCredited(event.target.checked); else setOnlySucceeded(event.target.checked); setPage(1); }} />
            <Button size="sm" variant="ghost" className="m1-funds-clear" disabledReason={filterActive ? undefined : "没有筛选条件"} onClick={clearFilters}>清除筛选</Button>
          </div>
          {datesInvalid && <p className="rd-toolbar-note m1-funds-invalid" data-tone="warn" role="alert">开始日期不能晚于结束日期，这次没有查询。</p>}
        </div>}
        {flows.kind !== "denied" && <p className="m1-funds-sort">{sortNote}</p>}
        {table}
        {flowPager && <Pager label="资金记录" {...flowPager} loading={flows.kind === "loading"} sizes={[10, 20, 50, 100]} onPage={setPage} onPageSize={size => { setPageSize(size); setPage(1); }} />}
      </>}
  </div>;
}
