import { permName } from "@/lib/admin/rbac-labels";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { eCommandClosureOffer } from "@/lib/admin/e-command-investigation";
import Link from "next/link";
import { CustomerCell, CustomerFilterField, useCustomerIdentity, withCustomerNotice } from "../customer-cell";
import { customerFilterChip } from "@/lib/admin/use-customer-filter";
import { CUSTOMER_FILTER_NOT_RETAINED } from "@/lib/admin/customer-phone";
import { getCustomerFilterPageGuide } from "@/lib/admin/page-guides";
import { AlertTriangle, CheckCircle2, CircleDashed, CircleDot, ClipboardList, Coins, Copy, History, Package, Receipt, RefreshCw, Route, SearchCheck, Server, User, Workflow, XCircle, type LucideIcon } from "lucide-react";
import {
  AdminIdentityCell, AdminIdentityInline, Button, Cell, Change, Check, ColumnPicker, Conclusion, Decision, Drawer, Explain, Fact, Facts, KeepText, FilterBar, FilterField, Fold, IconButton, Input, IrreversibleTag,
  JudgmentPoints, ListBand, ListTime, Notice, PageHeader, Pager, Panel, RecordList, ReleaseModal, Segments, Select, StatusTag, Steps, Table, TableLoading, TableMessage, Td, Th, Timeline, Tr,
  useTableColumns, type JudgmentRow, type SegmentItem, type StateTone, type TableColumn,
} from "@/app/components/rd";
import { AutoGloss } from "@/app/components/kit/gloss";
import { AdvisorCell, AdvisorName, AdvisorNone } from "@/app/components/support-advisor-view";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { maskAuditActor } from "@/lib/admin/audit-actor";
import { businessListTime, businessZone, formatBusinessTimeCompact, formatBusinessTimeFull } from "@/lib/admin/business-time";
import { E4_CLOSE_REASONS, E4_CLOSE_REASON_LABELS, E4_REFUND_REASONS, E4_REFUND_REASON_LABELS, e4FundingLedgerHref, type E4PendingApproval, type E4RefundImpact } from "@/lib/admin/e4-client";
import { operatorDeviceStatus, operatorOrderFact, operatorOrderHistoryActor, operatorOrderHistoryReason } from "@/lib/admin/e-operator-display";
import { fmtConfigPct, fmtPct } from "@/lib/format";
import { e4RefundAmountError } from "@/lib/admin/e4-refund-amount";
import { useReach } from "@/lib/nav/use-reach";
import { PromotionRefundImpact } from "../promotion-refund-impact";
import { RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { FundClosureModal, FundRecoveryPanel, type FundRecoveryRow } from "../fund-command-check";
import type { E4PendingCommand, EOrder, EViewCtx } from "./types";
import { ROBOT_WRITE_BLOCKED, RobotAdminLink, RobotNamed } from "../c7/robot-badge";
import { ScopeAdvisorField, ScopeDateField, scopeChips, scopeDateProblem, scopeReadOnlyText, useAdvisorScope } from "../advisor-scope";
import { E4_PAGE_SIZES, ORDER_FINAL_STATES, ORDER_FLOW, ORDER_STATE_GROUPS, ORDER_STATE_TONE, ORDER_STATES, orderAmount, stateLabel, type E4Query } from "./data";

/** 显示用金额：按全站金额写法（orderAmount），不舍入；请求和校验用原值。 */
const e4Amount = (value: number | string | null) => orderAmount(value);
const e4Money = (value: number | string | null) => `${e4Amount(value)} USDT`;
/** 订单列表里的往来金额（订单金额、实退）用角色二青，0 淡一档（VS-17）；「—」用弱文字色，和真 0 分开（TX-31）。 */
const e4Flow = (value: number | string | null) => value === null ? <span className="rd-weak">{e4Amount(value)}</span> : <span className={Number(value) === 0 ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow"}>{e4Amount(value)}</span>;
/** 筛成一种状态时它就是这张表的默认状态：灰字，图标仍是这个状态原来的图标（同 StatusTag 按状态色给的默认图标），颜色留给例外行（VS-21，同 D4）。 */
const SINGLE_STATE_ICON: Partial<Record<StateTone, LucideIcon>> = { ok: CheckCircle2, danger: XCircle, progress: CircleDashed, done: CircleDot };
/** 「26天6小时」写成「26 天 6 小时」（TX-27）：只在数字和单位之间加空格，后端给的时长不变。 */
const ageText = (age: string) => age.replace(/(\d)(?=[^\d\s.,])/g, "$1 ").replace(/([^\d\s.,])(?=\d)/g, "$1 ");
/** 「下单至今」悬停看下单时间（TX-27），读不出下单时间时不给悬停。 */
const orderedAtHover = (orderedAt: string | undefined) => { const time = businessListTime(orderedAt); return time.iso ? `下单于 ${time.full}（${businessZone().label}）` : undefined; };
const FLOW_STATES = ["placed", "paid", "provisioning"];
const FAILED_STATES = ["payment_failed", "provisioning_failed", "chargeback"];

// 状态的白话：这个状态意味着什么、下一步谁来做（DP-35）。流程示意和抽屉共用。
const STATE_TEXT: Record<string, string> = {
  placed: "用户已下单，还没付款。付款记录确认到账后才算已支付，后台不能手动标记。",
  paid: "用户已付款。先确认款项已结算，并在「设备管理」核对设备和托管机房标签，条件齐全后才能推进到开通中。",
  provisioning: "设备放在平台机房托管，不发实物。先在「设备管理」核对设备和托管机房标签并激活设备，才能推进到已激活。",
  activated: "设备已激活，订单已交付。",
  inventory: "设备已进用户的设备仓库，还没激活。这也算已交付。",
  payment_failed: "下单后未成功扣款",
  expired: "订单超时未支付",
  provisioning_failed: "开通没有完成，订单已终止。已付款的单可以退款",
  refunded: "钱已退回，付款记录标为已退款；普通订单的已完成任务收益仍按原规则结算。",
  chargeback: "支付渠道拒付 / 争议",
  cancelled: "仅未支付订单可取消。用户未付款，订单已终止",
};
// 列表第二行：只写状态本身确定的下一步，事实够不够要进详情才知道。
const STATE_NEXT: Record<string, string> = { placed: "等用户付款", paid: "待开通设备", provisioning: "待激活设备" };

const REFUND_CHANNEL_LABELS: Record<string, string> = { WALLET: "用户的 USDT 钱包", ORIGINAL_PAYMENT: "原支付渠道" };
// 标记失败的真实后果（后端 ORDER_TRANSITIONS、ORDER_STOCK_RELEASE_STATES）：拒付之后没有任何可走的状态，开通失败后还能退。
const TERMINAL_IMPACT: Record<string, string> = {
  placed: "订单终止，占用的库存放回",
  paid: "订单标为拒付，到此结束",
  provisioning: "订单标为开通失败，到此不再开通",
};
const TERMINAL_REFUND: Record<string, string> = {
  placed: "不涉及，用户还没付款",
  paid: "拒付后不能再退款，要退钱先退款，不要标记",
  provisioning: "这一步不退款，之后可以走退款",
};
// 每个审批框都一样的话，收进生效标签的提示图标，不和金额、用户同档（N09）。发起人不能批自己的单（后端 A2_MAKER_CHECKER_REQUIRED）。
const APPROVAL_NOTE = "超级管理员批准后才执行，批准前这单不变。发起人不能批自己提交的单。";
const REFUND_APPROVAL_NOTE = "要另一位有退款权和批准权的超级管理员批准，发起人不能批自己的单。";

// 决定钱的规则一条一句，不写成一段（DT-02）。
const REFUND_RULES = [
  { title: "能退哪些", rules: ["只有已支付、开通中、已激活、已入库或已付款的开通失败订单能退款", "有退款权的财务主管或超级管理员发起，另一位超级管理员批准；提交时系统核实退款权限来源", "批准执行时会检查平台资金是否够退"] },
  { title: "退了以后", rules: ["批准后钱退回用户钱包，退款不可撤销", "仍属于原购买者且未退款、未回收的购买设备停用并标为已退款", "普通订单已完成任务按原规则结算一次，未完成任务随退款停止，已到账收益不扣回", "已发放的赠品设备收回并停止任务，已到账的赠品收益不扣回，由平台承担", "试用转购奖励可能追回", "促销奖励另按售后规则追回，追不回的部分由平台承担"] },
];

/** 仅这页两处使用，保留在页内；任务投影和促销奖励分别展示。 */
function OrdinaryRefundImpact({ impact, compact = false }: { impact: E4RefundImpact | null; compact?: boolean }) {
  const pending = impact?.runtimeComplete ? impact.completedPending : null;
  const reason = impact?.runtimeUnavailableReason;
  const runtimeText = reason === "SIMULATED_TASK_RUNTIME_UNRESOLVED" ? "任务的运行关联暂无法核实"
    : reason === "COMPUTE_V2_COMPLETION_OUTCOME_UNKNOWN" ? "任务完成结果暂无法核实" : "任务运行状态暂无法核实";
  return <section aria-label="普通订单退款影响" className={compact ? "e4-refund-impact e4-refund-impact-compact" : "e4-refund-impact"}>
    <h3 className="rd-form-group-title">退款影响 · {compact ? "普通购买设备" : "购买设备"}{compact && <Explain label="普通订单任务如何处理" content="已完成任务按原规则结算一次，未完成任务随退款停止，已到账收益不扣回。只含普通购买设备，不含促销赠品；这是读取时的任务影响，不代表收益已到账，也不改变应退金额。" />}</h3>
    {!compact && <p className="rd-note"><KeepText text="已完成任务按原规则结算一次，未完成任务随退款停止，已到账收益不扣回。" /></p>}
    {!impact ? <Notice tone="warn">暂未读到普通订单的任务影响，不能按没有任务处理。</Notice> : <>
      {!impact.runtimeComplete && <Notice tone="warn"><KeepText text={`${runtimeText}，部分任务统计未知。`} /><Explain label="任务状态技术信息" content={reason ?? "运行状态未提供"} /></Notice>}
      {compact ? <Table label="普通订单退款任务与收益">
        <thead><tr><Th>任务</Th><Th align="right">项数</Th><Th align="right">USDT</Th><Th align="right">UVT</Th></tr></thead>
        <tbody>
          <tr><Td>完成待结算</Td><Td align="right">{pending ? pending.taskCount.toLocaleString("en-US") : "未知"}</Td><Td align="right">{pending ? e4Amount(pending.usdtAmount) : "未知"}</Td><Td align="right">{pending ? e4Amount(pending.uvtAmount) : "未知"}</Td></tr>
          <tr><Td>未完成待停止</Td><Td align="right">{impact.runtimeComplete && impact.unfinishedTaskCount !== null ? impact.unfinishedTaskCount.toLocaleString("en-US") : "未知"}</Td><Td align="right">—</Td><Td align="right">—</Td></tr>
          <tr><Td>已停止</Td><Td align="right">{impact.stoppedTaskCount.toLocaleString("en-US")}</Td><Td align="right">—</Td><Td align="right">—</Td></tr>
          <tr><Td>已到账保留</Td><Td align="right">{impact.creditedRetained.taskCount.toLocaleString("en-US")}</Td><Td align="right">{e4Amount(impact.creditedRetained.usdtAmount)}</Td><Td align="right">{e4Amount(impact.creditedRetained.uvtAmount)}</Td></tr>
        </tbody>
      </Table> : <Facts>
        <Fact k="完成待结算" unit={pending ? "项" : undefined}>{pending ? pending.taskCount.toLocaleString("en-US") : "未知"}</Fact>
        <Fact k="待结算 USDT">{pending ? e4Amount(pending.usdtAmount) : "未知"}</Fact>
        <Fact k="待结算 UVT">{pending ? e4Amount(pending.uvtAmount) : "未知"}</Fact>
        <Fact k="未完成任务">{impact.runtimeComplete && impact.unfinishedTaskCount !== null ? `${impact.unfinishedTaskCount.toLocaleString("en-US")} 项，退款后停止` : "未知"}</Fact>
        <Fact k="已停止任务">{impact.stoppedTaskCount.toLocaleString("en-US")} 项</Fact>
        <Fact k="已到账保留" unit="项">{impact.creditedRetained.taskCount.toLocaleString("en-US")}</Fact>
        <Fact k="保留 USDT">{e4Amount(impact.creditedRetained.usdtAmount)}</Fact>
        <Fact k="保留 UVT">{e4Amount(impact.creditedRetained.uvtAmount)}</Fact>
      </Facts>}
      <p className="rd-note"><KeepText text={`${compact ? "" : "普通购买设备 · "}截至 ${formatBusinessTimeCompact(impact.asOf, "—")}（${businessZone().label}）`} phrases={[businessZone().label]} /><Explain label="退款影响范围" content="只含普通购买设备，不含促销赠品；这是读取时的任务影响，不代表收益已到账，也不改变应退金额。" /></p>
    </>}
  </section>;
}

const ORDER_COLUMNS: readonly TableColumn[] = [
  { key: "order", label: "订单号", locked: "第一列不能关" },
  { key: "state", label: "状态", locked: "状态要一直看得到" },
  { key: "user", label: "用户", locked: "用户列不能关" },
  { key: "advisor", label: "专属客服" },
  { key: "sku", label: "商品" },
  { key: "amount", label: "金额" },
  { key: "dc", label: "托管机房", extra: true },
  // 按下单日期筛时能对着列表核对（ST-18）；默认收在「显示更多列」。
  { key: "orderedAt", label: "下单时间", extra: true },
  { key: "age", label: "下单至今" },
];

/** 列表里中间省略，状态才不被挤走；全值在悬停、读屏和抽屉里（ST-04）。 */
const shortNo = (value: string) => value.length > 24 ? `${value.slice(0, 12)}…${value.slice(-6)}` : value;
const statusOption = (state: string) => ({ value: state, label: stateLabel(state) });
/** 用户写「昵称 用户编码」（同 D1、D2），编码等宽（TX-28）；没有昵称或旧后端没有昵称键时只写编码。 */
const nickOf = (order: Pick<EOrder, "nickname">) => order.nickname?.trim() ? operatorNicknameText(order.nickname.trim()) : undefined;
/** 抽屉和确认框：昵称 手机号 · 用户编码（PRD 第 5 条）。 */
function E4UserText({ order }: { order: Pick<EOrder, "user" | "nickname" | "phoneFull" | "phoneMasked"> }) {
  const nick = nickOf(order);
  const identity = useCustomerIdentity({ nickname: order.nickname, userNo: order.user, phoneFull: order.phoneFull, phoneMasked: order.phoneMasked });
  const number = (identity.kind === "full" || identity.kind === "masked") ? identity.value : undefined;
  return <>{nick ? `${nick} ` : ""}{number && <><span className="cust-num" data-mono>{number}</span>{" · "}</>}<span className="cust-num" data-mono>{order.user}</span></>;
}

/** 列表格里只留「待审批」，动作、提交人和时间写在详情的提示条里（PG-43 每格最多两行）。 */
export function E4PendingApprovalDetails({ approval }: { approval: E4PendingApproval }) {
  if (!approval.action && !approval.submittedBy && !approval.submittedAt) return null;
  return (
    <span className="rd-approval-meta">
      {approval.action && <span>{approval.action}</span>}
      {(approval.submittedBy || approval.submittedByIdentity) && <span> · <AdminIdentityInline identity={approval.submittedByIdentity} fallback={approval.submittedBy} /></span>}
      {approval.submittedAt && <span> · <time dateTime={`${approval.submittedAt}+08:00`}>{formatBusinessTimeCompact(approval.submittedAt, "—")}（{businessZone().label}）</time></span>}
    </span>
  );
}

/** 完成的事用完成的样子，钟表只给还在等的（VS-23、DT-13）。 */
const fundingTone = (status: string): StateTone => {
  const value = status.toUpperCase();
  return value === "FAILED" ? "danger" : value === "PENDING" ? "neutral" : ["PAID", "POSTED", "COMPLETED", "SUCCESS"].includes(value) ? "ok" : "done";
};
const deviceTone = (status: string | null | undefined, ownership: string | null | undefined): StateTone => {
  const value = (status ?? "").toUpperCase();
  return ownership !== "OWNED" ? "done" : ["ACTIVE", "ONLINE", "BUSY", "RUNNING"].includes(value) ? "ok" : value === "INVENTORY" ? "neutral" : "done";
};

export function E4Orders({ ctx, keywordLost }: { ctx: EViewCtx; keywordLost: boolean }) {
  const customerFilter = ctx.e4CustomerFilter;
  const customerFilterOn = customerFilter.mode !== "none";
  const { orders, e4Query: query, e4Counts: counts, e4Loading: loading, e4Error: error } = ctx;
  const reach = useReach();
  const canOpenRobotAdmin = reach("/users/robots");
  const includeRobots = query.includeRobots;
  const setIncludeRobots = (next: boolean) => ctx.updateE4Query({ includeRobots: next });
  const isRobotOrder = (order: EOrder) => order.robot === true;
  const robotAdminHref = (order: Pick<EOrder, "user">) => canOpenRobotAdmin && order.user ? `/users/robots/${encodeURIComponent(order.user)}` : null;
  void robotAdminHref;
  const [releasing, setReleasing] = useState<E4PendingCommand | null>(null);
  const [closing, setClosing] = useState<E4PendingCommand | null>(null);
  useLayoutEffect(() => () => { setReleasing(null); setClosing(null); }, []);
  const columns = useTableColumns("e4-orders", ORDER_COLUMNS);
  const { scope } = useAdvisorScope();
  // 下单日期和专属客服（B216）：放「更多筛选」，点「查询」才生效；普通客服不显示专属客服（B215）。
  const { e4Scope: orderScope, e4Advisors } = ctx;
  const { showAdvisor, delivered, options: advisorOptions, retry: retryAdvisorOptions } = e4Advisors;
  const currentGroup = ORDER_STATE_GROUPS.find((group) => group.value === query.group);
  // 数量只写在汇总和流程表里，分段不再带数（DP-61）。
  const segments: SegmentItem<E4Query["group"]>[] = [
    { value: "all", label: "全部" },
    ...ORDER_STATE_GROUPS.map((group) => ({ value: group.value, label: group.label, tone: group.tone })),
  ];
  const countOf = (states: readonly string[]) => counts ? states.reduce((sum, state) => sum + (counts[state] ?? 0), 0) : undefined;
  const flowCount = countOf(FLOW_STATES);
  // 全量状态数量不区分待审批，只描述进度；能否处理到单条详情判断。
  const flowWait = countOf(["paid", "provisioning"]);
  const refundWait = counts?.provisioning_failed ?? 0;
  const waitCount = flowWait === undefined ? undefined : flowWait + refundWait;
  const customerTerm = customerFilter.mode === "phone-or-user-code" ? "手机号 / 用户编码" : "用户编码";
  const searchNote = query.keyword || customerFilter.value ? `按当前${[query.keyword && "搜索词", customerFilter.value && customerTerm].filter(Boolean).join("和")}算。` : "";
  const waitTitle = flowWait && refundWait ? <>有 <b>{waitCount}</b> 单等待交付或退款核对</>
    : refundWait ? <>有 <b>{refundWait}</b> 单开通失败待核对</> : <>有 <b>{flowWait}</b> 单等开通或激活</>;
  const waitHint = "点一行看下一步；有待审批标记的订单先等审批结束。";
  // 怎么算、去哪做收进结论旁的提示图标（DP-06）。
  const waitExplain = `${flowWait ? "设备分配和激活在「设备管理」做。" : ""}${searchNote}` || undefined;
  const failedCount = countOf(FAILED_STATES);
  const countState = ctx.e4CountsFailed ? "数量暂时读不到" : counts ? undefined : "读取中";
  const activated = orders.filter((order) => !isRobotOrder(order) && ctx.orderState(order) === "activated");
  const hasConditions = query.group !== "all" || query.state !== "" || query.keyword !== "" || query.includeRobots || orderScope.narrows || !!customerFilter.value;
  /** 搜索框和日期、专属客服一样点「查询」或回车才生效（ST-17 第 3 行）：输了没查的算没应用。 */
  const keywordChanged = ctx.e4KeywordInput.trim() !== query.keyword;
  const clearFilters = () => { orderScope.clear(); customerFilter.clear(); ctx.clearE4Filters(); };
  // 小数相加有浮点尾巴（0.1 + 0.2），收回到原始金额的位数再显示。toFixed 最多 100 位。
  const activeMicro = activated.some(order => order.amt === null) ? null : activated.reduce((sum, order) => {
    const [whole, fraction = ""] = order.amt!.split(".");
    return sum + BigInt(whole) * BigInt(1000000) + BigInt(fraction.padEnd(6, "0"));
  }, BigInt(0));
  const activeAmount = activeMicro === null ? null : `${activeMicro / BigInt(1000000)}.${String(activeMicro % BigInt(1000000)).padStart(6, "0")}`;
  // 当前页有一行带专属客服的键就是新后端（B182），整列出现，列选择里才有这一项；旧后端整列不出（同 D2）。
  // 读取失败时行会清空：沿用上一次有行时的结论，表头不忽多忽少（同 D1）。
  // 本人范围的客服，列表里都是自己的客户，不出专属客服列，列选择里也不列（F10，同 D2）；主管照出。
  const advisorSeen = useRef(false);
  if (orders.length) advisorSeen.current = orders.some((order) => order.supportAdvisorName !== undefined);
  const advisorData = scope !== "personal" && advisorSeen.current;
  const advisorVisible = advisorData && columns.isVisible("advisor");
  const pickerColumns = { ...columns, all: columns.all.filter((column) => column.key !== "advisor" || advisorData) };
  const tableColumns = ORDER_COLUMNS.filter((column) => columns.isVisible(column.key) && (column.key !== "advisor" || advisorData)).length;
  const countText = (state: string) => `${counts?.[state] ?? "—"} 单`;

  return <>
    <PageHeader pageId="E4" align="summary" title="订单进度" guideContent={getCustomerFilterPageGuide("E4", customerFilter.mode === "phone-or-user-code")} summary={<AutoGloss>查设备订单到哪一步，处理交付、失败和退款。</AutoGloss>}
      guideExtra={<section className="rd-guide-section"><h3>退款规则</h3><ol>{REFUND_RULES.map((group) => <li key={group.title}><b>{group.title}</b><ol>{group.rules.map((rule) => <li key={rule}>{rule}</li>)}</ol></li>)}</ol></section>}
      meta={<span className="rd-toolbar">
        {ctx.e4ReadAt && <span>{`${ctx.e4ReadAt} 加载（${businessZone().label}）`}<Explain label="数据时间说明" content="打开、切回这页和点「刷新」时加载，不自动刷新。" /></span>}
        <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={loading || ctx.e4Refreshing} onClick={() => void ctx.refreshE4()}>刷新</Button>
      </span>}
      readOnly={ctx.canWriteE4 || ctx.canRefundE4 ? undefined : scope ? scopeReadOnlyText(scope) : `你只能查看；修改需要「${permName("device_e4_write")}」或「${permName("device_e4_order_refund")}」权限`} />

    <FundRecoveryPanel
      link={reach("/platform/audit", "platform_a2_read") ? <Link className="rd-link" href="/platform/audit?domain=E">到操作记录与审批核对</Link> : undefined}
      rows={[...ctx.e4ReceiptAttempts.map((record): FundRecoveryRow => ({ key: record.commandKey, title: record.orderNo, createdAt: record.createdAt, expired: false, canRetry: false,
        status: { tone: "warn", label: "结果未知", line: ctx.canQueryE4 ? "可能已经建了审批单，查到之前不要重复处理。" : "可能已经建了审批单，请有操作记录读取权限的同事核对。" },
        actions: ctx.canQueryE4 && <Button size="sm" icon={<SearchCheck size={14} aria-hidden />} loading={ctx.e4Retrying === record.fingerprint} disabled={!!ctx.e4Retrying} onClick={() => void ctx.checkE4Receipt(record)}>查询原操作</Button>,
        tech: `操作编号 ${record.commandKey}` })),
      ...ctx.e4Pending.map((record): FundRecoveryRow => {
        const recovery = ctx.e4RecoveryState(record);
        const expired = recovery.expired;
        // 能查原提案就先查，明确查不到才重试；重试要当前还有这项写权（OP-93）。
        const writeBlock = ctx.e4OrderWriteBlock(record.spec.command.op, record);
        const canRetry = !writeBlock;
        const created = !!record.receivedTicketId || record.creationConfirmed === true;
        const needQuery = !!recovery.replayBlock;
        const retryBlock = expired ? undefined : writeBlock ?? (needQuery ? "先查询原操作，明确查不到才能重试" : undefined);
        const waiting = record.proposalStatus === "pending";
        const outcome = ctx.e4InvestigationResults[record.commandKey];
        const access = ctx.e4InvestigationAccess(record);
        const ticket = record.receivedTicketId ? `审批单 ${record.receivedTicketId}` : "审批单";
        const replayRejected = !!recovery.replayRejection;
        return { key: record.fingerprint, title: record.label, record: created ? undefined : record, outcome, createdAt: record.createdAt, expired, canRetry: !recovery.replayBlock && canRetry,
          canQuery: ctx.canQueryE4, copy: { missingOrigin: expired ? "这条记录早于执行核查，查询原操作只查审批单。超过 24 小时不能再重试。" : "这条记录早于执行核查，查询原操作只查审批单。" },
          status: waiting ? { tone: "warn", label: "待审批", line: `${ticket}已建好，在等另一位超级管理员批准。` }
            : created ? { tone: "warn", label: "进度没读到", line: `${ticket}已建好，审批进度没读到，再查一次，不要重新提交。` }
              : replayRejected ? { tone: "warn", label: "重试被拒绝", line: "核实原操作的结果后可以解除这条记录。" }
                : expired ? { tone: "neutral", label: "已过期", line: RETRY_EXPIRED_TEXT } : undefined,
          actions: <>
            {ctx.canQueryE4 && <Button size="sm" icon={<SearchCheck size={14} aria-hidden />} loading={ctx.e4Retrying === record.fingerprint && created} disabled={!!ctx.e4Retrying} onClick={() => void ctx.checkE4Pending(record)}>{waiting ? "刷新审批进度" : "查询原操作"}</Button>}
            {!created && access.canSubmit && eCommandClosureOffer(outcome, expired).conclusions.length > 0 && <Button size="sm" variant="danger-outline" disabled={!!ctx.e4Retrying} disabledReason={ctx.e4ReadBlock} onClick={() => setClosing(record)}>核查结案</Button>}
            {!expired && !created && <Button size="sm" loading={ctx.e4Retrying === record.fingerprint} disabled={!!ctx.e4Retrying} disabledReason={retryBlock} onClick={() => void ctx.retryE4Pending(record)}>按原操作重试</Button>}
            {replayRejected && !created && <Button size="sm" disabled={!!ctx.e4Retrying} onClick={() => setReleasing(record)}>核实后解除</Button>}
          </>,
          detail: <>
            <p>{waiting ? "批准前这单不能再操作。" : created ? "点「查询原操作」再读一次审批进度。"
              : expired ? RETRY_EXPIRED_TEXT
              : `可能已经提交，有结果前这单不能再操作。${!expired && writeBlock ? writeBlock : ""}`}</p>
            {ctx.e4PendingNotes[record.fingerprint] && <p><KeepText text={ctx.e4PendingNotes[record.fingerprint]} phrases={["本次没有发送", "结果仍未知", "记录继续保留"]} /></p>}
          </>,
          tech: `${created ? `操作编号 ${record.commandKey} ｜ ` : ""}${record.receivedTicketId ? `审批单 ${record.receivedTicketId} ｜ ` : ""}订单 ${record.orderNo} ｜ 理由 ${record.spec.reason}` };
      })]} />

    {ctx.e4CountsFailed
      ? <Conclusion state="unknown" action={<Button size="sm" onClick={() => void ctx.refreshE4()}>重试</Button>}>订单数量读不到，还不知道有没有要处理的</Conclusion>
      : waitCount === undefined ? <Conclusion state="unknown">正在加载有没有要处理的订单…</Conclusion>
        : waitCount > 0
          ? <Conclusion state="warn" lead hint={waitHint} explain={waitExplain}
              action={<>
                {!!flowWait && <Button size="sm" onClick={() => ctx.updateE4Query({ group: "flow", state: "" })}>看进行中的订单</Button>}
                {refundWait > 0 && <Button size="sm" onClick={() => ctx.updateE4Query({ group: "failed", state: "provisioning_failed" })}>看开通失败的订单</Button>}
              </>}>{waitTitle}</Conclusion>
          : error ? <Conclusion state="unknown" action={<Button size="sm" onClick={() => void ctx.refreshE4()}>重试</Button>}>订单列表没读到，还不能确认有没有要处理的订单</Conclusion>
          // 结果未知和待审批只在上方的恢复面板说（OP-93 第 1 项），结论句照常说订单（DT-12）。
          : <Conclusion state="ok" hint={counts?.placed ? `${counts.placed} 单在等用户付款，不用操作。` : undefined} explain={searchNote || undefined}>没有要处理的订单</Conclusion>}

    <ListBand label="订单汇总" mode="summary" items={[
      {
        key: "flow",
        label: "进行中订单",
        dot: "neutral",
        tone: "neutral",
        value: flowCount ?? "—",
        unit: flowCount === undefined ? undefined : "单",
        sub: countState ?? (includeRobots ? "不含机器人" : undefined),
        explain: { label: "进行中订单说明", content: `已下单 / 已支付 / 开通中三个状态的单数，跟着搜索词、${customerTerm}、下单日期${scope === "personal" ? "" : "和专属客服"}变，不随下方状态筛选变。` },
      },
      {
        key: "failed",
        label: "失败订单",
        dot: failedCount ? "danger" : "neutral",
        tone: failedCount ? "danger" : "neutral",
        value: failedCount ?? "—",
        unit: failedCount === undefined ? undefined : "单",
        sub: countState,
        explain: { label: "失败订单说明", content: `支付失败 / 开通失败 / 拒付三个状态的单数，跟着搜索词、${customerTerm}、下单日期${scope === "personal" ? "" : "和专属客服"}变，不随下方状态筛选变。` },
      },
    ]} />

    <Panel flush icon={ClipboardList} tone="role-2" title={currentGroup ? `${currentGroup.label}的订单` : "全部订单"} explain="点一行看到哪一步、下一步做什么" actions={<ColumnPicker columns={pickerColumns} />}>
      <div className="e4-panel-filter">
        <FilterBar
          // 含机器人、分组和细分状态是范围，选了就生效（ST-16 第 1 行，同 D2 的状态下拉）；搜索词、下单日期和专属客服是条件，点「查询」或回车才生效。
          // 主条露出含机器人、分组和搜索框三个（ST-15、01-附录 E4 第一层「搜索和状态分段」）；细分状态、日期和专属客服收进「更多筛选」，细分状态选了照样立即生效。
          scope={<>
            {/* 「含机器人」是范围控件：勾上立即重查、回第 1 页（ST-16），放查询区最左、算进露出的 3 个（ST-15）；默认不含，清除筛选回到不含（ST-21、ST-22）。四页同一个写法。 */}
            <FilterField><Check label="含机器人" checked={includeRobots} onChange={(event) => setIncludeRobots(event.target.checked)} /></FilterField>
            <Segments label="订单状态分组" value={query.group} items={segments} onChange={(group) => ctx.updateE4Query({ group, state: "" })} />
          </>}
          more={<>
            <FilterField label="订单状态">
              {currentGroup
                ? <Select aria-label="订单状态筛选" value={query.state} onChange={(state) => ctx.updateE4Query({ state })} options={[{ value: "", label: currentGroup.allLabel }, ...currentGroup.states.map(statusOption)]} />
                : <Select aria-label="订单状态筛选" value={query.state} onChange={(state) => ctx.updateE4Query({ state })} options={[{ value: "", label: "全部状态" }]} groups={ORDER_STATE_GROUPS.map((group) => ({ label: group.label, options: group.states.map(statusOption) }))} />}
            </FilterField>
            {(customerFilterOn || delivered || showAdvisor) && <CustomerFilterField inMore list="E4_ORDERS" reveal={customerFilter.lostOnEntry} invalid={customerFilter.refused} value={customerFilter.draft} onChange={customerFilter.setDraft} />}
            {delivered && <ScopeDateField filter={orderScope} dateLabel="下单日期"
              listHint="在「显示更多列」打开「下单时间」可以对照。" />}
            {showAdvisor && <ScopeAdvisorField filter={orderScope} options={advisorOptions} onRetry={retryAdvisorOptions} />}
          </>}
          moreCount={orderScope.count + Number(!!customerFilter.value) + Number(query.state !== "")}
          // 搜索框里可能是还没查的草稿，已生效的搜索词在条件条上写出来，可以单独移除（ST-15、ST-18，同 D2）。
          applied={[
            ...(query.keyword ? [{ key: "keyword", label: `订单号 / 商品：${query.keyword}`, onRemove: () => { ctx.setE4KeywordInput(""); ctx.updateE4Query({ keyword: "", page: 1 }); } }] : []),
            // 细分状态收在「更多筛选」里，收起时靠条件条看得见、能单独移除（ST-15）。
            ...(query.state ? [{ key: "state", label: stateLabel(query.state), onRemove: () => ctx.updateE4Query({ state: "" }) }] : []),
            ...customerFilterChip(customerFilter, () => ctx.updateE4Query({ page: 1 })),
            ...scopeChips(orderScope, "下单日期", advisorOptions).map((chip) => ({
              ...chip, onRemove: () => { chip.onRemove(); ctx.updateE4Query({ page: 1 }); },
            })),
            ...(includeRobots ? [{ key: "includeRobots", label: "含机器人", onRemove: () => setIncludeRobots(false) }] : []),
          ]}
          onSubmit={() => {
            const next = customerFilter.validate();
            if (!next || (delivered && !orderScope.submit())) return;
            customerFilter.apply(next);
            const keyword = ctx.e4KeywordInput.trim();
            if (keywordLost || keyword !== query.keyword || orderScope.changed || customerFilter.changed || query.page !== 1) ctx.updateE4Query({ keyword, page: 1 });
            else void ctx.refreshE4();
          }}
          querying={loading}
          onClear={clearFilters}
          canClear={hasConditions || orderScope.changed || keywordChanged || customerFilter.changed}
          result={orderScope.changed || keywordChanged || customerFilter.changed ? "条件未应用" : undefined}
          notice={withCustomerNotice(orderScope.dateError ? `${scopeDateProblem(orderScope, "下单日期")}这次没有查询${error ? "。" : "，下面仍是上次的结果。"}` : orderScope.urlNotice,
            customerFilter.refused ? customerFilter.notice : keywordLost ? CUSTOMER_FILTER_NOT_RETAINED : customerFilter.notice)}
        >
          <FilterField grow><Input aria-label="搜索订单" placeholder="订单号 / 商品" value={ctx.e4KeywordInput} onChange={(event) => ctx.setE4KeywordInput(event.target.value)} /></FilterField>
        </FilterBar>
      </div>
      <Table label="订单列表" aria-busy={loading}>
        <thead><tr>
          <Th sticky="start"><Explain label="订单号开头是什么意思" content="ORD 是普通购买，BND 是组合购买，TRC 是试用转购买。其他开头看详情里的订单类型。">订单号</Explain></Th>
          <Th><Explain label="状态怎么分组" content="进行中：已下单、已支付、开通中。已交付：已激活、已入库，已入库是设备进了用户的设备仓库但还没激活。失败：支付失败、开通失败、拒付。已结束：已过期、已退款、已取消。">状态</Explain></Th>
          {columns.isVisible("user") && <Th icon={User} tone="users">用户</Th>}
          {advisorVisible && <Th>专属客服<Explain label="专属客服的说明" content="现在负责这位用户的专属客服，名字后面是客服账号；没有写「无」。" /></Th>}
          {columns.isVisible("sku") && <Th icon={Package} tone="devices">商品</Th>}
          {columns.isVisible("amount") && <Th align="right" icon={Coins} tone="money">金额（USDT）</Th>}
          {columns.isVisible("dc") && <Th icon={Server} tone="devices">托管机房</Th>}
          {columns.isVisible("orderedAt") && <Th>下单时间（{businessZone().label}）</Th>}
          {columns.isVisible("age") && <Th align="right">下单至今</Th>}
        </tr></thead>
        <tbody>
          {loading ? <TableLoading columns={tableColumns} rows={Math.min(query.pageSize, 10)} />
            : error ? <TableMessage columns={tableColumns} role="alert" title="订单加载失败">{error} <Button size="sm" onClick={() => void ctx.refreshE4()}>重试</Button></TableMessage>
              : orders.length === 0 ? <TableMessage columns={tableColumns} role="status">
                {hasConditions ? <>{query.keyword || orderScope.narrows || customerFilter.value ? "没有符合条件的订单" : "这个状态下没有订单"} <Button size="sm" onClick={clearFilters}>清除筛选</Button></> : "暂无订单"}
              </TableMessage>
                : orders.map((order) => {
                  const state = ctx.orderState(order);
                  const single = query.state !== "" && state === query.state;
                  return (
                    <Tr key={order.id} selected={ctx.selOrder?.id === order.id} onOpen={() => ctx.openOrder(order)}>
                      <Td sticky="start"><Cell mono full main={<button type="button" className="rd-cell-link" data-e4-order-trigger title={order.id} aria-label={`查看订单 ${order.id}`} aria-haspopup="dialog" onClick={() => ctx.openOrder(order)}>{shortNo(order.id)}</button>} /></Td>
                      <Td><Cell main={<StatusTag tone={single ? "neutral" : ORDER_STATE_TONE[state] ?? "neutral"} icon={single ? SINGLE_STATE_ICON[ORDER_STATE_TONE[state]] : undefined}>{ORDER_STATES.includes(state) ? stateLabel(state) : "未知"}</StatusTag>} sub={order.pendingApproval ? <StatusTag tone="warn">待审批</StatusTag> : STATE_NEXT[state]} /></Td>
                      {columns.isVisible("user") && <Td><RobotNamed robot={isRobotOrder(order)}>{order.nickname === undefined ? <Cell mono main={order.user} />
                        : <CustomerCell row={{ nickname: order.nickname, userNo: order.user, ...(Object.hasOwn(order, "phoneFull") ? { phoneFull: order.phoneFull } : {}), ...(Object.hasOwn(order, "phoneMasked") ? { phoneMasked: order.phoneMasked } : {}) }} />}</RobotNamed></Td>}
                      {advisorVisible && <Td className="e4-advisor-cell">{order.supportAdvisorName || order.supportAdvisorAccount || order.supportAdvisorIdentity
                        ? <AdminIdentityCell identity={order.supportAdvisorIdentity} fallback={<AdvisorCell name={order.supportAdvisorName ?? ""} account={order.supportAdvisorAccount} />} />
                        : <Cell main={<AdvisorNone />} />}</Td>}
                      {columns.isVisible("sku") && <Td className="e4-sku"><Cell main={order.sku} title={order.sku} /></Td>}
                      {columns.isVisible("amount") && <Td align="right"><Cell num main={e4Flow(order.amt)} sub={order.state === "refunded" && order.refundAmountUsdt !== null && Number(order.refundAmountUsdt) !== Number(order.amt) ? <>实退 {e4Flow(order.refundAmountUsdt)}</> : undefined} /></Td>}
                      {columns.isVisible("dc") && <Td><Cell main={order.dc} title={order.dc} /></Td>}
                      {columns.isVisible("orderedAt") && <Td><ListTime value={order.orderedAt} /></Td>}
                      {columns.isVisible("age") && <Td align="right"><Cell num main={ORDER_FINAL_STATES.includes(state) ? "—" : ageText(order.age)} title={ORDER_FINAL_STATES.includes(state) ? undefined : orderedAtHover(order.orderedAt)} /></Td>}
                    </Tr>
                  );
                })}
        </tbody>
      </Table>
      {!error && ctx.e4Total > 0 && <Pager label="订单列表" total={ctx.e4Total} page={query.page} pageSize={query.pageSize} sizes={E4_PAGE_SIZES} loading={loading}
        note={!loading && activated.length > 0 ? `本页已激活 ${activated.length} 笔，合计 ${e4Money(activeAmount)}，只算这一页${includeRobots ? "，不含机器人" : ""}` : undefined}
        onPage={(page) => ctx.updateE4Query({ page })} onPageSize={(pageSize) => ctx.updateE4Query({ pageSize })} />}
    </Panel>

    <Fold title="订单状态怎么流转" summary={`主流程 4 步，另有 ${ORDER_FINAL_STATES.length} 种异常或结束`} icon={Route}
      explain="设备放在平台机房托管，不发实物。开通前先确认款项已结算，并在「设备管理」核对设备和托管机房标签；设备激活后才能推进到已激活。只有已支付、开通中、已激活、已入库或已付款的开通失败订单能退款，批准执行时会检查平台资金是否够退。「标记失败结果」不会退款。">
      <Steps label="订单处理流程" items={[
        { label: "已下单", state: "todo", sub: countText("placed") },
        { label: "已支付", state: "todo", sub: countText("paid") },
        { label: "开通中", state: "todo", sub: countText("provisioning") },
        { label: "已交付", state: "todo", sub: `${counts?.activated ?? "—"} 单已激活 · ${counts?.inventory ?? "—"} 单已入库` },
      ]} />
      <Table label="异常或结束的订单">
        <thead><tr><Th>异常或结束的订单 · {ORDER_FINAL_STATES.length} 种</Th><Th align="right">单数</Th><Th>说明</Th></tr></thead>
        <tbody>
          {ORDER_FINAL_STATES.map((state) => (
            <Tr key={state}>
              <Td><StatusTag tone={counts?.[state] === 0 ? "done" : ORDER_STATE_TONE[state]}>{stateLabel(state)}</StatusTag></Td>
              <Td align="right"><Cell num main={counts?.[state] ?? "—"} /></Td>
              <Td>{STATE_TEXT[state]}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </Fold>

    <E4OrderDrawer ctx={ctx} />

    {releasing && <ReleaseModal label={releasing.label} onCancel={() => setReleasing(null)} onConfirm={() => { ctx.releaseE4Pending(releasing); setReleasing(null); }}
      />}
    {closing && <FundClosureModal label={closing.label} createdAt={closing.createdAt} facts={<Fact k="订单">{closing.orderNo}</Fact>}
      offer={eCommandClosureOffer(ctx.e4InvestigationResults[closing.commandKey], closing.expiresAt <= Date.now())}
      onClose={() => setClosing(null)} onSubmit={async evidence => { await ctx.checkE4Investigation(closing, evidence); setClosing(null); }} />}
  </>;
}

function E4OrderDrawer({ ctx }: { ctx: EViewCtx }) {
  const reach = useReach();
  const { scope } = useAdvisorScope();
  const [infoOpen, setInfoOpen] = useState(false);
  const { orders, selOrder, e4Detail, e4DetailLoading, e4DetailError, canWriteE4, canRefundE4, openActionConfirm, toast } = ctx;
  const o = selOrder && (orders.find((order) => order.id === selOrder.id)
    ?? (e4Detail?.order.id === selOrder.id ? e4Detail.order : ctx.e4Error || e4DetailError ? null : selOrder));
  if (!o) return <Drawer open={false} onClose={ctx.closeOrder} title="订单详情">{null}</Drawer>;

  const detailOrder = e4Detail?.order;
  const isRobot = Boolean((detailOrder?.id === o.id && (e4Detail?.robot || detailOrder.robot)) || o.robot);
  const canOpenRobotAdmin = reach("/users/robots");
  const orderIdentity = detailOrder?.id === o.id ? {
    user: detailOrder.user,
    nickname: detailOrder.nickname === undefined ? o.nickname : detailOrder.nickname,
    phoneFull: detailOrder.phoneFull === undefined ? o.phoneFull : detailOrder.phoneFull,
    phoneMasked: detailOrder.phoneMasked === undefined ? o.phoneMasked : detailOrder.phoneMasked,
  } : o;
  const robotAdminHref = canOpenRobotAdmin && orderIdentity.user ? `/users/robots/${encodeURIComponent(orderIdentity.user)}` : null;
  const eff = ctx.orderState(o);
  const pendingApproval = e4Detail?.order.id === o.id && e4Detail.pendingApproval !== undefined
    ? e4Detail.pendingApproval : e4Detail?.order.pendingApproval ?? o.pendingApproval;
  const finalized = ORDER_FINAL_STATES.includes(eff);
  const canCancel = canWriteE4 && eff === "placed";
  const terminalOptions = eff === "placed" ? ["payment_failed", "expired"]
    : eff === "paid" ? ["chargeback"]
      : eff === "provisioning" ? ["provisioning_failed"] : [];
  const orderFlow = eff === "inventory" ? ["placed", "paid", "provisioning", "inventory"] : ORDER_FLOW;
  const idx = orderFlow.indexOf(eff);
  const hasSettledFunding = e4Detail?.funding.some((item) => {
    const source = item.source.toUpperCase();
    const status = item.status.toUpperCase();
    return ["PAID", "SUCCESS", "POSTED", "COMPLETED"].includes(status)
      && (source === "D1_PAYMENT"
        || ((source === "D4_LEDGER" || source === "D4_BILL") && item.direction.toUpperCase() === "OUT"));
  }) === true;
  const hasAllocatedDevice = !!e4Detail?.deviceId
    && !!e4Detail.deviceInstanceNo
    && !!o.dc && o.dc !== "—";
  const nextStep = !finalized
    ? eff === "paid" && hasSettledFunding && hasAllocatedDevice
      ? "provisioning"
      : eff === "provisioning" && !!e4Detail?.deviceActivatedAt
        ? "activated"
        : undefined
    : undefined;
  const nextState = canWriteE4 ? nextStep : undefined;
  const progressBlock = eff === "placed"
    ? { code: "ORDER_PAYMENT_CONFIRMATION_REQUIRED", title: "等用户付款", text: "要等付款记录确认用户真的付了款，后台不能手动标记已付款。" }
    : eff === "paid" && (!hasSettledFunding || !hasAllocatedDevice)
      ? { code: "ORDER_PROVISIONING_EVIDENCE_REQUIRED", title: "等款项结算和设备事实", text: "要先确认款项已结算，并在「设备管理」核对设备和托管机房标签。" }
      : eff === "provisioning" && !e4Detail?.deviceActivatedAt
        ? { code: "ORDER_DEVICE_ACTIVATION_REQUIRED", title: "等设备激活", text: "要先在「设备管理」激活设备，订单才能完成。" }
        : null;
  // 开通失败要读完详情才知道付没付款，没读完时先当能退，动作由读取锁挡着。
  const refundableState = ["paid", "provisioning", "activated", "inventory"].includes(eff)
    || (eff === "provisioning_failed" && (!e4Detail || e4Detail.paymentStatus.toUpperCase() === "PAID"));
  // 三个数缺一个就算不出能不能退，和资金不足是两回事，阻断相同（后端 refundCoverageBlocked）。
  const coverageKnown = e4Detail?.coverageCurrent != null && e4Detail.coverageProjected != null && e4Detail.coverageRedline != null;
  // The full-refund projection cannot veto a smaller amount. Execution checks that amount.
  const refundAvailable = o.amt !== null && coverageKnown && e4Detail!.coverageCurrent! >= e4Detail!.coverageRedline!;

  // 覆盖率一位小数，红线是配置值，按原值写（TX-23）。
  const coverageText = coverageKnown
    ? `当前 ${fmtPct(e4Detail.coverageCurrent!)} → 执行后 ${fmtPct(e4Detail.coverageProjected!)} · 红线 ${fmtConfigPct(e4Detail.coverageRedline!)}`
    : "—";
  const refundBlockText = coverageKnown ? "平台资金低于安全线，暂不能退款" : "兑付覆盖率暂时读不到，暂不能退款";

  const index = orders.findIndex((order) => order.id === o.id);
  const prev = index > 0 ? orders[index - 1] : undefined;
  const next = index >= 0 ? orders[index + 1] : undefined;
  const pendingFact = e4DetailError ? { value: "读取失败", state: "danger" as const } : { value: "正在加载…" };
  // 读完详情才能做决定（OP-150）：下一步、退款条件都靠详情里的事实。
  const orderPending = ctx.e4Pending.some((record) => record.orderNo === o.id) || ctx.e4ReceiptAttempts.some((record) => record.orderNo === o.id);
  const refundReady = canRefundE4 && refundableState && refundAvailable && !pendingApproval && !orderPending;
  const waitReason = pendingApproval ? "这单已有待审批操作，审批结束后才能再次处理" : orderPending ? "这单有结果未知的操作，先到页面上方处理" : e4DetailError ? "订单详情读取失败，重试成功后才能操作" : e4DetailLoading || !e4Detail ? "正在加载订单事实" : ctx.e4ReadBlock;
  const approvalTag = <StatusTag tone="progress" filled explain={APPROVAL_NOTE}>批准后生效</StatusTag>;
  // 批准后收不回来的操作：不能撤销，红按钮（VS-25、VS-106）。
  const irreversibleApproval = <>{approvalTag}<IrreversibleTag /></>;
  // 对象、金额、审批人常显在框里（OP-48）。lead 是第一行：退款写退款金额，其余框写订单状态，金额是普通事实（VS-102）。
  const orderFacts = (lead: ReactNode, rows?: ReactNode) => <Facts>
    {lead}
    <Fact k="订单"><span data-mono>{o.id}</span></Fact>
    <Fact k="金额">{e4Money(o.amt)}</Fact>
    <Fact k="用户"><E4UserText order={orderIdentity} /></Fact>
    <Fact k="商品">{o.sku}</Fact>
    {rows}
  </Facts>;
  const reasonHint = "写清依据或工单号。只记在操作记录里，用户看不到";
  // 购买设备和促销赠品走不同的退款路径；数组存在时不再用旧标量推断设备是否生成。
  const purchaseDevices = e4Detail?.devices?.filter((device) => device.kind === "PURCHASE");
  // 赠品的后果只在这单真有赠品设备时写；明细没给时不下结论。
  const giftDevices = e4Detail?.devices?.filter((device) => device.kind === "PROMOTION_GIFT");
  const giftClause = giftDevices == null ? "，赠品按促销规则处理" : giftDevices.length ? "，赠品收回，赠品已到账收益由平台承担" : "";
  const refundDeviceLine = purchaseDevices == null ? "明细未提供；仍归原购买者且未退款、未回收的设备会停用"
    : purchaseDevices.length ? "仍归原购买者且未退款、未回收的设备停用，已到账收益不扣回" : "尚未生成，退款后不再开通";
  const refundDeviceDetail = `退款后用户钱包多这笔钱，平台的应付款跟着增加。购买设备只处理仍属于原购买者、且未退款或回收的设备：标为已退款并停用。普通订单已完成任务按原规则结算一次，未完成任务随退款停止，已到账收益不扣回。已发放的赠品设备收回并停止任务；已到账的赠品收益不扣回，由平台承担。${e4Detail?.orderType === "TRIAL_CONVERT" ? "转购买时发的试用奖励按当时的规则处理，最多收回钱包里没花掉的部分。" : ""}活动奖励按活动规则处理。`;

  // 具体原因只从状态轨迹取，状态本身证明不了原因。
  const closeRecord = e4Detail?.history.findLast((item) => item.toState === eff);
  // 状态已在头部标签上，这里只写这个状态意味着什么；待审批的来由写在上面的提示条（VS-105）。
  const nextRow: JudgmentRow = pendingApproval
    ? { label: "下一步", value: "等待超级管理员审批", state: "warn" }
    : finalized
    ? { label: "结果", value: STATE_TEXT[eff] }
    : !e4Detail ? { label: "下一步", ...pendingFact }
      : nextStep ? { label: "下一步", value: `可以推进到「${stateLabel(nextStep)}」`, reason: isRobot ? undefined : canWriteE4 ? "条件都满足了，点下面「推进到下一步」提交审批。" : "条件都满足了，要有修改权限的账号提交。", state: "progress" }
        : progressBlock ? { label: "下一步", value: progressBlock.title, reason: <span title={progressBlock.code}>{progressBlock.text}</span>, state: eff === "placed" ? undefined : "warn" }
          : { label: "下一步", value: "无", reason: "订单已交付，不用处理。" };
  const coverageReason = <><Explain label="兑付覆盖率是什么" content="平台储备除以应付款，越高越安全。退款后低于红线时不能退款。">兑付覆盖率</Explain> {coverageText}</>;
  const refundRow: JudgmentRow | null = finalized && !refundableState ? null
    // 机器人的单不在这页退，也不按平台储备判断（PRD §4、§6.5）：不写「符合退款条件」和覆盖率。
    : isRobot ? { label: "退款", value: "不能在这里退款", reason: "到机器人管理处理" }
    : !refundableState ? { label: "退款", value: "不能退款", reason: "用户还没付款。只有已支付、开通中、已激活、已入库或已付款的开通失败订单能退款。" }
      : !e4Detail ? { label: "退款", ...pendingFact }
        : pendingApproval ? { label: "退款", value: "等待审批结束" }
          : orderPending ? { label: "退款", value: "暂不能退款", state: "warn" }
          : refundAvailable ? { label: "退款", value: canRefundE4 ? "可申请退款审批" : "符合退款条件，需有退款权的财务主管或超级管理员发起", reason: coverageReason }
          : { label: "退款", value: refundBlockText, reason: coverageKnown ? coverageReason : "要先读到兑付覆盖率才能退款。过一会儿重新打开这单。", state: coverageKnown ? "danger" : "warn" };
  const rows: JudgmentRow[] = [
    nextRow,
    ...(finalized && closeRecord && e4Detail ? [{ label: FAILED_STATES.includes(eff) ? "失败原因" : eff === "refunded" ? "退款原因" : "原因", value: operatorOrderHistoryReason(closeRecord.reason, e4Detail.paymentMethod) }] : []),
    ...(eff === "refunded" ? [o.refundAmountUsdt === null
      ? { label: "实退金额", value: "—", reason: `没有记录实退金额；原订单金额 ${e4Money(o.amt)}` }
      : { label: "实退金额", value: e4Money(o.refundAmountUsdt), reason: `原订单金额 ${e4Money(o.amt)}` }] : []),
    { label: "对象", icon: User, tone: "users", value: <RobotNamed robot={isRobot}><E4UserText order={orderIdentity} /></RobotNamed>, reason: o.sku },
    { label: "金额", icon: Coins, tone: "money", value: e4Money(o.amt), reason: e4Detail ? `${e4Detail.quantity} 台 · ${operatorOrderFact("type", e4Detail.orderType)}` : undefined },
    e4Detail
      ? { label: "付款来源", value: `${operatorOrderFact("payment", e4Detail.paymentMethod)} · ${operatorOrderFact("paymentStatus", e4Detail.paymentStatus)}`, reason: e4Detail.paymentNo ? <span data-mono>{e4Detail.paymentNo}</span> : undefined }
      : { label: "付款来源", ...pendingFact },
    ...(refundRow ? [refundRow] : []),
  ];

  const refundBlocked = canRefundE4 && refundableState && !!e4Detail && !refundAvailable;
  const hasAction = !!nextState || canCancel || (canWriteE4 && terminalOptions.length > 0) || (canRefundE4 && refundableState);
  // 常显的只有现在能不能做；按下去会怎样收进按钮旁的提示图标（DP-06）。
  // 机器人的单：底部只写一次原因，旁边给去机器人管理的入口；按钮灰掉（OP-126、DT-12，同 F5 抽屉）。
  const note = isRobot ? ROBOT_WRITE_BLOCKED : !canWriteE4 && !canRefundE4 ? "你只能查看这单。"
    : !hasAction ? "这单现在没有人工操作。"
    : waitReason && (!orderPending || pendingApproval) ? `${waitReason}。` : undefined;
  const consequence = isRobot || (!canWriteE4 && !canRefundE4) || !hasAction ? undefined
    : refundBlocked ? `${coverageKnown ? "退款后平台资金会低于安全线，补足后才能退款。" : "要先读到兑付覆盖率才能退款。"}${terminalOptions.length > 0 ? "「标记失败结果」不会退款。" : ""}`
    : canRefundE4 && refundableState ? `退款不可撤销。批准后钱退回用户钱包；符合条件的购买设备停用${giftClause}。${terminalOptions.includes("chargeback") ? "标记拒付不会退款，标记后也不能再退。" : terminalOptions.length > 0 ? "「标记失败结果」不会退款。" : ""}`
      : canCancel ? "提交后要批准才生效。用户还没付款，取消和标记失败都不涉及退款。"
        : "提交后要批准才生效。";
  const copyNo = () => {
    void navigator.clipboard?.writeText(o.id).then(() => toast("已复制订单号", "success"), () => toast("复制失败，请手动选择订单号", "error"));
  };

  return (
    <Drawer open onClose={ctx.closeOrder} title="订单详情" icon={ClipboardList} tone="role-2"
      sub={<>{o.id} <IconButton aria-label="复制订单号" data-size="sm" onClick={copyNo}><Copy size={13} aria-hidden /></IconButton><StatusTag tone={ORDER_STATE_TONE[eff] ?? "neutral"} explain={STATE_TEXT[eff]}>{stateLabel(eff)}</StatusTag></>}
      nav={{ hasPrev: Boolean(prev), hasNext: Boolean(next), onPrev: () => { if (prev) ctx.openOrder(prev); }, onNext: () => { if (next) ctx.openOrder(next); } }}
      footer={<Decision note={note} explain={consequence}
        danger={canRefundE4 && refundableState && <Button variant="danger-outline" disabledReason={isRobot ? ROBOT_WRITE_BLOCKED : waitReason ?? (refundReady ? undefined : refundBlockText)} onClick={() => {
          if (isRobot || !e4Detail || !refundReady) return;
          const channels = e4Detail.refundChannels.length ? e4Detail.refundChannels : ["WALLET"];
          // 只有一个去向时没得选，写成事实，不给下拉（OP-126）。
          const channel = channels.length === 1 ? channels[0] : undefined;
          const reasonField = { key: "refundReasonCode", label: "退款原因（用户可见）", current: "", inputKind: "select" as const, options: ["", ...E4_REFUND_REASONS], optionLabels: { "": "请选择退款原因", ...E4_REFUND_REASON_LABELS }, required: true };
          const amountField = { key: "refundAmountUsdt", label: "退款金额（USDT）", current: o.amt ?? "", inputKind: "text" as const, required: true };
          const amountFeedback = (value: Record<string, string>) => {
            const message = e4RefundAmountError(value.refundAmountUsdt ?? "", o.amt);
            return message ? { message, invalid: true, field: "refundAmountUsdt" } : { message: "", invalid: false };
          };
          openActionConfirm({
            // 标题只写动作，单号进事实区；name 照旧记进操作记录（VS-101）。
            // amplify 只管框里的覆盖率提示：那句写「提交时检查」，后端实际在批准执行时才查，所以覆盖率写进事实区。提案里的 amplifies 照旧是 true。
            briefKind: "funds", name: "退款 · " + o.id, title: "退款订单", op: "order-refund", orderId: o.id, amplify: false, fixedVal: channel,
            refundFacts: { originalAmountUsdt: o.amt, wholeOrderTerminal: true, promotionRecovery: "WHOLE_ORDER", coveragePreview: "FULL_REFUND" },
            effect: <><StatusTag tone="progress" filled explain={REFUND_APPROVAL_NOTE}>批准后生效</StatusTag><IrreversibleTag /></>, confirmLabel: "提交审批", confirmTone: "danger", reasonPlaceholder: reasonHint,
            statedBrief: { impact: `另一位超级管理员批准后，退款金额退回用户钱包；符合条件的购买设备停用${giftClause}`, check: "核对用户、金额和退款原因，理由写清依据或工单号。" },
            facts: <div className="rd-stack">
              <div className={e4Detail.orderType !== "TRIAL_CONVERT" ? "e4-refund-grid" : undefined}>
                <div className="rd-stack">
                  <Facts>
                    <Fact k="原订单金额" lead tone="role-1" unit="USDT">{e4Amount(o.amt)}</Fact>
                    <Fact k="订单"><span data-mono>{o.id}</span></Fact>
                    <Fact k="用户"><E4UserText order={orderIdentity} /></Fact>
                    {channel && <Fact k="退款去向">{REFUND_CHANNEL_LABELS[channel] ?? channel}</Fact>}
                    {/* 退款入口只在读到覆盖率时开。 */}
                    <Fact k="兑付覆盖率"><Change from={fmtPct(e4Detail.coverageCurrent!)} to={fmtPct(e4Detail.coverageProjected!)} /><span className="rd-fact-unit">{" "}全额估算 · 红线 {fmtConfigPct(e4Detail.coverageRedline!)}</span><Explain label="兑付覆盖率什么时候检查" content="这里按整单全额退款估算，少退时实际影响更小。批准执行时系统再查一次，当前或执行后低于红线就不退款。" /></Fact>
                    {e4Detail.orderType === "TRIAL_CONVERT" && <Fact k="试用奖励">这单发给购买者的试用奖励可能追回，金额以执行结果为准<Explain label="试用奖励追回规则" content="按整期结算转购发出的试用奖励，退款后最多收回未花掉的部分；未追回部分转人工核查。" /></Fact>}
                  </Facts>
                  <Fold title="商品与购买设备" summary={purchaseDevices == null ? "明细未提供" : purchaseDevices.length ? `${purchaseDevices.length} 台` : "尚未生成"} inset>
                    <div className="rd-fold-flush rd-stack">
                      <Facts>
                        <Fact k="商品">{o.sku}</Fact>
                        <Fact k="购买设备"><KeepText text={refundDeviceLine} phrases={["已到账收益不扣回"]} /><Explain label="退款后设备和收益怎么处理" content={refundDeviceDetail} /></Fact>
                        <Fact k="审批身份"><KeepText text="有退款权的财务主管或超级管理员发起，另一位有退款权和批准权的超级管理员批准" phrases={["另一位有退款权和批准权的超级管理员批准"]} /><Explain label="发起身份如何核实" content="会话不提供每项权限的角色来源，主角色不能证明退款权来源。这里仅开放申请入口，提交时由系统核实退款权来自财务主管，或发起人是超级管理员。" /></Fact>
                      </Facts>
                    </div>
                  </Fold>
                </div>
              {e4Detail.orderType !== "TRIAL_CONVERT" && <OrdinaryRefundImpact impact={e4Detail.refundImpact} compact />}
              </div>
              <section>
                <h3 className="rd-form-group-title">促销奖励</h3>
                <PromotionRefundImpact orderNo={o.id} compact />
              </section>
            </div>,
            businessForm: channel
              ? { kind: "multi-field", fields: [amountField, reasonField], feedback: amountFeedback }
              : { kind: "multi-field", title: "退款渠道与原因", feedback: amountFeedback, fields: [
                amountField,
                { key: "refundChannel", label: "退款渠道", current: channels[0], inputKind: "select", options: channels, optionLabels: REFUND_CHANNEL_LABELS, required: true, showDiff: true },
                reasonField,
              ] },
            detail: "付款记录标为已退款，补一条退款账单，用户的累计充值减去这笔金额。",
          });
        }}>退款</Button>}
        others={<>
          {isRobot && <RobotAdminLink href={robotAdminHref} />}
          {canCancel && <Button disabledReason={isRobot ? ROBOT_WRITE_BLOCKED : waitReason} onClick={() => { if (isRobot) return; openActionConfirm({ briefKind: "record", name: "取消订单 · " + o.id, title: "取消订单", op: "order-cancel", orderId: o.id, amplify: false, effect: irreversibleApproval, confirmLabel: "提交审批", confirmTone: "danger", reasonPlaceholder: reasonHint,
            statedBrief: { impact: "订单终止，占用的库存放回。用户没付款，不涉及退款", check: "核对订单和取消原因，理由写清依据或工单号。" },
            facts: orderFacts(<Fact k="当前状态">{stateLabel(eff)}</Fact>),
            detail: `取消 ${o.id}（${stateLabel(eff)}）。用户还没付款，取消后订单终止。`,
            businessForm: { kind: "multi-field", fields: [
              { key: "closeReasonCode", label: "取消原因（用户可见）", current: "", inputKind: "select", options: ["", ...E4_CLOSE_REASONS.cancelled], optionLabels: { "": "请选择取消原因", ...E4_CLOSE_REASON_LABELS }, required: true, wide: true },
            ] } }); }}>取消订单</Button>}
          {canWriteE4 && terminalOptions.length > 0 && <Button disabledReason={isRobot ? ROBOT_WRITE_BLOCKED : waitReason} onClick={() => {
            if (isRobot) return;
            // 已支付只能拒付，开通中只能开通失败：只有一个结果时写成事实，不给下拉（OP-126）。
            const only = terminalOptions.length === 1 ? terminalOptions[0] : undefined;
            const reasonFields = terminalOptions.filter((s) => E4_CLOSE_REASONS[s]).map((s) => (
              { key: "closeReasonCode", label: only ? "失败原因（用户可见）" : "原因（用户可见）", current: "", inputKind: "select" as const, options: ["", ...E4_CLOSE_REASONS[s]], optionLabels: { "": "请选择原因", ...E4_CLOSE_REASON_LABELS }, required: true, wide: !!only, visibleWhen: only ? undefined : { key: "terminalState", equals: s } }));
            openActionConfirm({ briefKind: "record", name: "标记失败结果 · " + o.id, title: "标记失败结果", op: "order-terminal", orderId: o.id, amplify: false, fixedVal: only, effect: irreversibleApproval, confirmLabel: "提交审批", confirmTone: "danger", reasonPlaceholder: reasonHint,
              statedBrief: { impact: TERMINAL_IMPACT[eff], check: "核对失败结果和原因，理由写清依据或工单号。" },
              facts: orderFacts(only ? <Fact k="状态变化"><Change from={stateLabel(eff)} to={stateLabel(only)} /></Fact> : <Fact k="当前状态">{stateLabel(eff)}</Fact>,
                <Fact k="退款" tone={eff === "paid" ? "warn" : undefined}>{TERMINAL_REFUND[eff]}</Fact>),
              detail: `当前状态：${stateLabel(eff)}。这一步不退款。`,
              businessForm: !only
                ? { kind: "multi-field", title: "失败结果与原因", hint: "过期的原因会自动记录，支付失败要选择原因。", fields: [
                  { key: "terminalState", label: "失败结果", current: "", inputKind: "select", options: ["", ...terminalOptions], optionLabels: { "": "请选择失败结果", ...Object.fromEntries(terminalOptions.map((s) => [s, stateLabel(s)])) }, required: true },
                  ...reasonFields,
                ] }
                : reasonFields.length > 0 ? { kind: "multi-field", fields: reasonFields } : undefined });
          }}>标记失败结果</Button>}
        </>}
        primary={nextState && <Button variant="primary" disabledReason={isRobot ? ROBOT_WRITE_BLOCKED : waitReason} onClick={() => { if (isRobot) return; openActionConfirm({ briefKind: "record", name: `推进订单 · ${o.id} → ${stateLabel(nextState)}`, title: "推进订单", op: "order-state", orderId: o.id, fixedVal: nextState, amplify: false, effect: approvalTag, confirmLabel: "提交审批", reasonPlaceholder: reasonHint,
          statedBrief: { impact: nextState === "provisioning" ? "订单进入开通中，接着到「设备管理」激活设备" : "订单完成交付，不用再处理", check: "核对状态变化，理由写清依据或工单号。" },
          facts: orderFacts(<Fact k="状态变化"><Change from={stateLabel(eff)} to={stateLabel(nextState)} /></Fact>),
          detail: `手动推进 ${o.id}：${stateLabel(eff)} → ${stateLabel(nextState)}` }); }}>推进到下一步</Button>}
      />}>
      {!finalized && <Steps label="订单进度" items={orderFlow.map((state, position) => ({ label: stateLabel(state), state: position < idx ? "done" as const : position === idx ? "current" as const : "todo" as const }))} />}
      {orderPending && <Notice tone="warn">{ctx.canQueryE4 ? "这单有结果未知的操作，先到页面上方查询原操作，不要重复处理。状态变了也不算确认。" : "这单有结果未知的操作，不要重复处理，状态变了也不算确认。请有操作记录读取权限的同事核对。"}</Notice>}
      {pendingApproval && <Notice tone="warn" title="这单已有待审批操作">批准后才执行原操作。审批结束后才能发起新操作。<E4PendingApprovalDetails approval={pendingApproval} /></Notice>}
      {e4DetailError && <Notice tone="danger" title="详情加载失败" actionBelow action={<Button size="sm" onClick={() => ctx.openOrder(o)}>重试</Button>}>
        {e4DetailError} · 为避免按旧数据操作，已暂停处理。
      </Notice>}
      <JudgmentPoints rows={rows} />
      {e4Detail && !isRobot && e4Detail.orderType !== "TRIAL_CONVERT" && <OrdinaryRefundImpact impact={e4Detail.refundImpact} />}
      <Fold inset title="订单信息" icon={Package} tone="devices" open={infoOpen} onOpenChange={setInfoOpen} summary={infoOpen ? undefined : `${o.dc === "—" ? "托管机房标签未提供" : o.dc} · 下单 ${ageText(o.age)}前`}>
        <Facts>
          <Fact k="托管机房标签">{o.dc}</Fact>
          <Fact k="下单时间">{o.orderedAt ? <span title={formatBusinessTimeFull(o.orderedAt, "") || undefined}>{formatBusinessTimeCompact(o.orderedAt, "—")}（{businessZone().label}）</span> : "—"}</Fact>
          {e4Detail && !isRobot && !finalized && !refundableState && <Fact k="兑付覆盖率">{coverageText}</Fact>}
          {/* 专属客服（B182）不回答「这单下一步做什么」，不进判断要点（DP-16）；旧后端没有这两个键时不写；本人范围的客服不写（同列表）。 */}
          {scope !== "personal" && o.supportAdvisorName !== undefined && <Fact k="专属客服">{o.supportAdvisorName || o.supportAdvisorAccount || (detailOrder?.id === o.id ? detailOrder.supportAdvisorIdentity : o.supportAdvisorIdentity)
            ? <AdminIdentityInline
                identity={detailOrder?.id === o.id && detailOrder.supportAdvisorIdentity !== undefined ? detailOrder.supportAdvisorIdentity : o.supportAdvisorIdentity}
                fallback={<AdvisorName name={o.supportAdvisorName ?? ""} account={o.supportAdvisorAccount} />}
              />
            : <span className="rd-weak">无</span>}</Fact>}
        </Facts>
      </Fold>
      {e4Detail && <>
        <Fold inset title="关联设备" icon={Server} tone="devices" summary={e4Detail.devices == null ? "设备明细未提供" : `${e4Detail.devices.length} 台 · 购买 ${purchaseDevices?.length ?? 0} 台 · 赠品 ${e4Detail.devices.length - (purchaseDevices?.length ?? 0)} 台`}>
          {e4Detail.devices == null
            ? <Facts><Fact k="设备实例"><span data-mono>{e4Detail.deviceInstanceNo ?? "尚未生成"}</span></Fact></Facts>
            : e4Detail.devices.length === 0 ? <p className="rd-note">尚未生成</p> : <RecordList label="订单关联设备" records={e4Detail.devices.map((device) => ({
              id: String(device.deviceId),
              value: device.kind === "PROMOTION_GIFT" ? "赠品设备" : "购买设备",
              status: <StatusTag tone={deviceTone(device.status, device.ownershipStatus)}>{operatorDeviceStatus(device.status)} · {({ OWNED: "持有中", REFUNDED: "已退款", REVOKED: "已收回", RECYCLED: "已回收", UNBOUND: "已解绑" } as Record<string, string>)[device.ownershipStatus ?? ""] ?? device.ownershipStatus ?? "持有状态未提供"}</StatusTag>,
              object: <>设备编号 {device.deviceId} · 托管机房 {device.dcLocation?.trim() || "—"} <Explain label="设备原始信息" rows={[{ k: "设备编号", v: String(device.deviceId) }, { k: "托管机房", v: device.dcLocation?.trim() || "—" }, { k: "来源", v: device.sourceChannel ?? "—" }, { k: "设备状态", v: device.status ?? "—" }, { k: "持有状态", v: device.ownershipStatus ?? "—" }]} /></>,
              reference: device.deviceInstanceNo ?? undefined,
            }))} />}
        </Fold>
        <Fold inset title="状态轨迹" icon={History} summary={e4Detail.history.length ? `${e4Detail.history.length} 条记录` : "暂无记录"}>
          {/* 已发生的事不用待生效的蓝（VS-103）；只有一条时是一条事实，不画时间线（VS-109）。 */}
          {e4Detail.history.length === 1
            ? e4Detail.history.map((item) => <Facts key={item.createdAt}>
              <Fact k="状态变化">{stateLabel(item.fromState)} → {stateLabel(item.toState)}</Fact>
              <Fact k="时间"><span title={formatBusinessTimeFull(item.createdAt, "") || undefined}>{formatBusinessTimeCompact(item.createdAt, "—")}（{businessZone().label}）</span></Fact>
              <Fact k="操作者"><AdminIdentityInline identity={item.operatorIdentity} fallback={maskAuditActor(operatorOrderHistoryActor(item.operator))} /></Fact>
              {item.reason && <Fact k="原因">{operatorOrderHistoryReason(item.reason, e4Detail.paymentMethod)}</Fact>}
            </Facts>)
            : <Timeline label="订单状态轨迹" entries={e4Detail.history.map((item, position) => ({
              id: `${item.createdAt}-${position}`,
              action: `${stateLabel(item.fromState)} → ${stateLabel(item.toState)}`,
              actor: operatorOrderHistoryActor(item.operator),
              actorIdentity: item.operatorIdentity,
              at: item.createdAt,
              detail: operatorOrderHistoryReason(item.reason, e4Detail.paymentMethod),
              tone: FAILED_STATES.includes(item.toState) ? "danger" : undefined,
            }))} />}
        </Fold>
        <Fold inset title="资金记录" icon={Receipt} tone="money" summary={e4Detail.funding.length ? `${e4Detail.funding.length} 条记录` : "暂无付款或账单记录"}>
          <RecordList label="付款与账单记录" records={e4Detail.funding.map((item, position) => {
            const ledgerHref = e4FundingLedgerHref(item);
            return {
              id: `${item.source}-${item.bizNo}-${position}`,
              value: e4Amount(item.amount),
              unit: "USDT",
              at: item.occurredAt,
              object: <>{operatorOrderFact("source", item.source)} · {operatorOrderFact("direction", item.direction)} <Explain label="资金原始信息" rows={[{ k: "来源", v: item.source }, { k: "收支", v: item.direction }, { k: "状态", v: item.status }]} />{ledgerHref && !isRobot && reach(ledgerHref, "finance_d4_read") && <> · <Link className="rd-link" href={ledgerHref}>到账本与账单核对查看</Link></>}</>,
              status: <StatusTag tone={fundingTone(item.status)}>{operatorOrderFact("fundingStatus", item.status)}</StatusTag>,
              reference: item.bizNo,
            };
          })} />
        </Fold>
      </>}

      <nav className="rd-links" aria-label="相关页面">
        <span>相关页面</span>
        {reach("/platform/audit", "platform_a2_read") && <Link className="rd-link" href={`/platform/audit?domain=E&object=${encodeURIComponent(o.id)}`}>操作记录与审批</Link>}
        {reach("/platform/events") && <Link className="rd-link" href="/platform/events">用户行为事件</Link>}
        {/* 账本与账单核对永远不含机器人（PRD §6.5），机器人的单不给这个入口（ST-62）。 */}
        {!isRobot && !e4Detail?.funding.some((item) => e4FundingLedgerHref(item)) && reach("/finance/ledger", "finance_d4_read") && <Link className="rd-link" href={`/finance/ledger?bizNo=${encodeURIComponent(o.id)}`}>按订单号查账单</Link>}
      </nav>
    </Drawer>
  );
}
