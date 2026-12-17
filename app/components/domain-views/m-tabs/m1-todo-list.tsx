"use client";

/**
 * 客服工作台「待跟进」名单的界面（超管、主管；design-plan 板 4，画板 4-sa、4-sv、4-ix）。
 * 只管样子：数据、筛选条件、翻页和动作都由挂载处（m1-todo-tab.tsx）传进来，这里不发请求。
 */
import type { AdminIdentity } from "@/lib/admin/admin-identity";
import type { ReactNode } from "react";
import { Clock3, Hourglass, Info, MessageSquare, UserRound, Users } from "lucide-react";
import { AdminIdentityCell, AdminIdentityInline, adminIdentityFullText, ListTime, BlockState, Button, Cell, Drawer, Explain, FilterBar, FilterField, Input, Notice, Pager, Panel, Segments, Select, StatusTag, Table, TableLoading, Td, Th, Tr } from "@/app/components/rd";
import { businessZone, parseBusinessTime } from "@/lib/admin/business-time";
import { durationText } from "./m1-live-service";
import { SupportAvatar } from "./support-avatar";
import { gapped, useEvenGaps } from "../even-gaps";
import { AdvisorCell } from "@/app/components/support-advisor-view";
import { InviterCell, type InviterView } from "@/app/components/invitation/invitation-view";

/** 管理待办原因筛选，取值就是接口的 filter；严重超时是待回复的子集。 */
import { TODO_PAGE_SIZES, type TodoFilter } from "@/lib/admin/support-todo-route";
/** 名单一行。三种原因按后端判断给（首次待联系、待维护已含「维护开启」），起点和判断时刻是 B116 的四个时间，没有时传 null。 */
export type TodoRow = {
  customerId: string;
  customerCode: string;
  name: string;
  avatarPath?: string;
  agentName: string | null;
  agentIdentity?: AdminIdentity | null;
  /** 专属客服的登录账号（B200），接在名字后面弱化写；后端没给时 null，只写名字。 */
  agentAccount: string | null;
  /** 邀请人：名单每行都带，没读到时 undefined，格子写「—」。 */
  inviter: InviterView | undefined;
  waitingReply: boolean;
  pendingReplyCount: number;
  waitingReplySinceAt: string | null;
  firstContact: boolean;
  firstContactSinceAt: string | null;
  due: boolean;
  maintenanceDueAt: string | null;
  /** 这一行的判断时刻（B116 行 evaluatedAt），时长都算到它。 */
  evaluatedAt: string;
  /** 客户上次交互式登录（lastEffectiveAt，后端只记登录）。 */
  lastLoginAt: string | null;
};
/** 名单读取的结果。unconfigured：选了「待维护」而主动维护间隔天数没配置（接口回 available=false），不是 0。 */
export type TodoListRead =
  | { state: "loading" }
  | { state: "error" | "denied" | "missing"; detail: string }
  | { state: "unconfigured" }
  | { state: "ready"; rows: TodoRow[]; total: number; evaluatedAt: string };
/** 副标题里的范围：超管全部客服、主管负责组 N 个，或已选的组、客服。 */
export type TodoScope = { kind: "all" } | { kind: "managed"; groups: number | null } | { kind: "group"; name: string } | { kind: "agent"; name: string; nameIdentity?: AdminIdentity | null };
type TodoOption = { value: string; label: string; nameIdentity?: AdminIdentity | null };
export type TodoOptions = TodoOption[] | { unavailable: string };
/** 行和抽屉里的动作。reply：有回复权（发起会话）；read：只有会话页查看权（查看会话记录）；none：只给查看资料。 */
export type TodoAccess = "reply" | "read" | "none";
/** 「服务规则与话术」的入口：能改写「配置」，只能看写「查看」，不可达不传。 */
export type TodoConfigLink = { href: string; verb: "配置" | "查看" };

const REASON_ICON = { WAITING_REPLY: MessageSquare, FIRST_CONTACT: UserRound, DUE: Clock3 } as const;
const FILTER_ITEMS: { value: TodoFilter; label: string }[] = [
  { value: "TODO", label: "全部待办" },
  { value: "WAITING_REPLY", label: "待回复" },
  { value: "SEVERE_OVERDUE", label: "严重超时" },
  { value: "FIRST_CONTACT", label: "首次待联系" },
  { value: "DUE", label: "待维护" },
];

/** 列表里的短时长（用户 2026-12-03：沙漏加短时长，不写一段话）：不满 1 小时「N分」，不满 2 天「N小时M分」，满 2 天只写天「N天」（用户 2026-12-03 选，悬停看全文）。 */
function shortDuration(ms: number): string {
  const minutes = Math.max(1, Math.round(Math.abs(ms) / 60000));
  if (minutes < 60) return minutes + "分";
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? hours + "小时" + (minutes % 60 ? minutes % 60 + "分" : "") : Math.floor(hours / 24) + "天";
}
/** label 是名单里看得见的字；srLabel 只给读屏（待回复只写图标和条数，用户 2026-12-03）；fullLabel 是悬停和资料抽屉里的全文（ST-76）。 */
type TodoReasonPart = { key: keyof typeof REASON_ICON; label: string; fullLabel: string; srLabel?: string; time: { short: string; full: string; verb: string } | null };
/** 时长：沙漏后面的短写；悬停和读屏是全文（「等了 2 小时 18 分钟」，TX-27）。 */
function since(from: string | null, to: string, verb: string): TodoReasonPart["time"] {
  if (from === null) return null;
  const ms = parseBusinessTime(to) - parseBusinessTime(from);
  return { short: shortDuration(ms), full: verb + " " + durationText(ms), verb };
}
/** 一行的原因：待回复的时长是等了多久，首次待联系是已分配多久，待维护是超期多久；首次待联系和待维护起点相同时合写一次。 */
export function todoReasons(row: TodoRow): TodoReasonPart[] {
  const parts: TodoReasonPart[] = [];
  if (row.waitingReply) parts.push({ key: "WAITING_REPLY", label: row.pendingReplyCount + "条", fullLabel: "待回复 " + row.pendingReplyCount + " 条", srLabel: "待回复", time: since(row.waitingReplySinceAt, row.evaluatedAt, "等了") });
  const sameStart = row.firstContact && row.due && row.firstContactSinceAt !== null && row.firstContactSinceAt === row.maintenanceDueAt;
  if (row.firstContact) { const label = sameStart ? "首次待联系、待维护" : "首次待联系"; parts.push({ key: "FIRST_CONTACT", label, fullLabel: label, time: since(row.firstContactSinceAt, row.evaluatedAt, "已分配") }); }
  if (row.due && !sameStart) parts.push({ key: "DUE", label: "待维护", fullLabel: "待维护", time: since(row.maintenanceDueAt, row.evaluatedAt, "超期") });
  return parts;
}
/** 原因格：待回复是要先处理的，用橙黄；其余灰字加图标。名单只剩待回复时它也灰（VS-21）。full：资料抽屉写全文，名单写短的。 */
export function TodoReasons({ row, quietReply = false, full = false }: { row: TodoRow; quietReply?: boolean; full?: boolean }) {
  return <span className="m1-todo-reasons">{todoReasons(row).map(part => {
    const Icon = REASON_ICON[part.key];
    return <span key={part.key} className="m1-todo-reason" data-tone={part.key === "WAITING_REPLY" && !quietReply ? "warn" : undefined}>
      {full ? <span className="m1-todo-reason-label"><Icon size={14} strokeWidth={1.9} aria-hidden />{part.fullLabel}</span>
        : <span className="m1-todo-reason-label" title={part.srLabel ? part.fullLabel : undefined}><Icon size={14} strokeWidth={1.9} aria-hidden />{part.srLabel && <span className="rd-sr-only">{part.srLabel}</span>}{part.label}</span>}
      {part.time && full && <span className="m1-todo-wait"><Hourglass size={13} strokeWidth={1.9} aria-hidden />{part.time.full}</span>}
      {part.time && !full && <span className="m1-todo-wait" title={part.time.full}><Hourglass size={13} strokeWidth={1.9} aria-hidden /><span className="rd-sr-only">{part.time.verb}</span>{part.time.short}</span>}
    </span>;
  })}</span>;
}
const asOf = (value: string) => <>截至 <ListTime value={value} />（{businessZone().label}）</>;

function scopeNode(scope: TodoScope): ReactNode {
  return scope.kind === "all" ? "全部客服" : scope.kind === "managed" ? "负责组 " + (scope.groups ?? "—") + " 个" : scope.kind === "group" ? "负责组 " + scope.name : <>客服 <AdminIdentityInline identity={scope.nameIdentity} fallback={scope.name} /></>;
}

export function TodoRowActions({ row, access, checking, refreshing, onStart, onRead, onProfile }: { row: TodoRow; access: TodoAccess; checking: boolean; refreshing: boolean; onStart: () => void; onRead: () => void; onProfile?: () => void }) {
  return <span className="m1-todo-actions">
    {access === "reply" && <Button size="sm" loading={checking} disabled={refreshing} onClick={onStart}>发起会话</Button>}
    {access === "read" && <Button size="sm" onClick={onRead}>查看会话记录</Button>}
    {onProfile && <Button size="sm" variant="ghost" aria-label={"查看资料：" + row.name} onClick={onProfile}>查看资料</Button>}
  </span>;
}

/** 名单上方的接待状态提示：读不到不是提交失败，用橙黄（VS-107）；只给下一步。 */
export function TodoHoldNotice({ name, message, onRead, onDismiss }: ({ name: string; onRead?: () => void; message?: never } | { message: string; name?: never; onRead?: never }) & { onDismiss: () => void }) {
  return <Notice tone="warn" action={<>{onRead && <Button size="sm" onClick={onRead}>查看会话记录</Button>}<Button size="sm" onClick={onDismiss}>知道了</Button></>}>
    {message ?? `${name}：暂时核对不了接待状态，请稍后再点「发起会话」。`}
  </Notice>;
}

export type TodoPanelProps = {
  scope: TodoScope;
  read: TodoListRead;
  filter: TodoFilter;
  showSevere: boolean;
  onFilter: (filter: TodoFilter) => void;
  keyword: string;
  onKeyword: (keyword: string) => void;
  onSubmit: () => void;
  /** 输入框里的客户词和已应用的不一样（还没点查询）：查询旁写「条件未应用」（ST-18）。 */
  draftChanged: boolean;
  /** 已应用的客户关键词：筛空时空态写明是关键词没有匹配（ST-33）。 */
  appliedKeyword: string;
  /** 更多筛选：负责组、客服。选项读不到时传 unavailable 写原因，名单照常。 */
  groupValue: string;
  groupOptions: TodoOptions;
  onGroup: (groupId: string) => void;
  agentValue: string;
  agentOptions: TodoOptions;
  onAgent: (agentId: string) => void;
  applied: { key: string; label: string; onRemove: () => void }[];
  moreCount: number;
  canClear: boolean;
  onClear: () => void;
  querying: boolean;
  startBlocked?: boolean;
  /** 换条件或翻页读取中：上一次读到的总数。表格换成占位，分页条留着、按钮禁用；读完再按新结果校正，失败或 0 条时移除（ST-13、ST-32）。 */
  keptTotal?: number;
  noGroups: boolean;
  onRetry: () => void;
  configLink?: TodoConfigLink;
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  access: TodoAccess;
  checkingId: string | null;
  selectedId: string | null;
  onStart: (row: TodoRow) => void;
  onRead: (row: TodoRow) => void;
  onProfile: (row: TodoRow) => void;
  /** 发起会话时查不到接待状态的提示，放在筛选条下、名单上方（抽屉开着时放抽屉里，这里不传）。 */
  notice?: ReactNode;
};

function optionsOf(options: TodoOptions, all: string): { list: TodoOption[]; disabled?: boolean; reason?: string } {
  return Array.isArray(options) ? { list: [{ value: "", label: all }, ...options] } : { list: [{ value: "", label: all }], disabled: true, reason: options.unavailable };
}

export function M1TodoPanel(props: TodoPanelProps) {
  const { read, filter } = props;
  const filters = props.showSevere ? FILTER_ITEMS : FILTER_ITEMS.filter(item => item.value !== "SEVERE_OVERDUE");
  const repliesOnly = filter === "WAITING_REPLY" || filter === "SEVERE_OVERDUE";
  const ready = read.state === "ready" ? read : null;
  const filtered = props.canClear;
  const groups = optionsOf(props.groupOptions, "全部负责组");
  const agents = optionsOf(props.agentOptions, "全部客服");
  const kept = read.state === "loading" ? props.keptTotal : undefined;
  const list = ready && ready.rows.length > 0 ? { rows: ready.rows, total: ready.total } : kept ? { rows: null, total: kept } : null;
  // 列宽和间隙（ST-75）：各列收到内容宽，余下的宽度平分到列间隙；表出现、换行数据时重新量。
  useEvenGaps("m1-todo-table", [list?.rows, list === null]);
  const sub = <>{scopeNode(props.scope)}{ready && ready.rows.length > 0 && <>{repliesOnly ? (filter === "SEVERE_OVERDUE" ? " · 等得最久的在前" : "") : " · 待回复在前"} · {asOf(ready.evaluatedAt)}</>}</>;
  return <Panel className="m1-todo" title="待跟进客户" sub={sub} explainLabel="待跟进客户的说明"
    explain="一位客户只算一次、占一行。不带筛选时和今日概览用同一范围，各自刷新。待回复的排在前面。">
    <FilterBar onSubmit={props.onSubmit} querying={props.querying} onClear={props.onClear} canClear={props.canClear} moreCount={props.moreCount} applied={props.applied}
      // 「条件未应用」由共用筛选条放在「查询」旁（ST-18）。
      result={props.draftChanged ? "条件未应用" : undefined}
      scope={<FilterField><div className="rd-field"><span aria-hidden="true">待办原因</span><Segments label="待办原因" value={filter} items={filters} onChange={props.onFilter} /></div></FilterField>}
      more={<>
        <FilterField label="负责组"><Select aria-label="负责组" value={props.groupValue} options={groups.list} disabled={groups.disabled} onChange={props.onGroup} /></FilterField>
        <FilterField label="客服"><Select aria-label="客服" value={props.agentValue} options={agents.list.map(option => ({ value: option.value, label: adminIdentityFullText(option.nameIdentity, option.label) }))} disabled={agents.disabled} onChange={props.onAgent} /></FilterField>
        {groups.reason && <p className="m1-todo-more-note">负责组：{groups.reason}</p>}
        {agents.reason && <p className="m1-todo-more-note">客服：{agents.reason}</p>}
      </>}>
      <FilterField label="客户" grow><Input value={props.keyword} maxLength={200} onChange={event => props.onKeyword(event.target.value)} placeholder="客户名称、用户编码或手机号" aria-label="查询客户名称、用户编码或手机号" /></FilterField>
    </FilterBar>
    {props.notice}
    {read.state === "loading" && !kept && <BlockState state="loading" title="正在加载…" />}
    {read.state === "error" && <BlockState state="error" title="待跟进客户加载失败" detail={read.detail} onRetry={props.onRetry} retrying={props.querying} />}
    {read.state === "missing" && <BlockState state="error" title="待跟进客户加载失败" detail={read.detail} />}
    {read.state === "denied" && <BlockState state="denied" title="无权限访问" detail={read.detail} />}
    {read.state === "unconfigured" && <div className="m1-todo-unconfigured" role="status">
      <p className="m1-todo-unconfigured-title"><b>主动维护间隔天数</b><StatusTag tone="neutral" icon={Info}>未配置</StatusTag></p>
      <p>配好之前查不了待维护，这不代表没有要维护的客户。</p>
      {props.configLink && <a className="rd-link" href={props.configLink.href}>去「服务规则与话术」{props.configLink.verb}</a>}
    </div>}
    {ready && ready.rows.length === 0 && (filtered
      ? <BlockState state="empty" title="没有符合条件的待跟进客户" detail={<>{props.appliedKeyword ? "关键词没有匹配的客户，换个关键词再查。" : "换个待办原因或客服再看。"}<span className="m1-todo-empty-action"><Button size="sm" onClick={props.onClear}>清除筛选</Button></span></>} />
      : props.noGroups ? <TodoNoGroups /> : <BlockState state="empty" title="暂无待跟进客户" detail="客户发来消息、新分给专属客服或到了维护时间，会出现在这里。" />)}
    {list && <>
      <Table id="m1-todo-table" label="待跟进客户" className="m1-todo-table" aria-busy={list.rows === null || undefined}>
        <thead><Tr>{gapped("th", [
          <Th key="customer">客户</Th>,
          <Th key="agent">专属客服</Th>,
          <Th key="inviter">邀请人<Explain label="邀请人的说明" content="邀请这位客户注册的人。人数在客户资料里看。" /></Th>,
          <Th key="reasons" className="m1-todo-col-reasons"><span className="m1-todo-th">待办原因<Explain label="待办原因的说明" content="对话图标后面是没回的消息条数。沙漏后面是时长：待回复是等了多久，从最早一条没回的消息算；首次待联系是分给专属客服多久；待维护是超期多久。都算到「截至」的时间，悬停看全文。" /></span></Th>,
          <Th key="login">上次登录</Th>,
          <Th key="action" sticky="end">操作</Th>,
        ])}</Tr></thead>
        <tbody>{list.rows === null ? <TableLoading columns={11} rows={Math.min(props.pageSize, 10)} /> : list.rows.map(row => <Tr key={row.customerId} selected={row.customerId === props.selectedId} onOpen={() => props.onProfile(row)}>{gapped("td", [
          <Td key="customer"><span className="m1-todo-customer"><SupportAvatar name={row.name} path={row.avatarPath} size={28} /><Cell title={row.name + " · " + row.customerCode} main={row.name} sub={<span className="m-user-code">{row.customerCode}</span>} /></span></Td>,
          <Td key="agent" className="m1-todo-col-agent">{row.agentName || row.agentIdentity ? <AdminIdentityCell identity={row.agentIdentity} fallback={row.agentName ? <AdvisorCell name={row.agentName} account={row.agentAccount} /> : <span className="rd-weak">—</span>} /> : <span className="rd-weak">—</span>}</Td>,
          <Td key="inviter" className="m1-todo-col-inviter"><InviterCell view={row.inviter} /></Td>,
          <Td key="reasons" className="m1-todo-col-reasons"><TodoReasons row={row} quietReply={repliesOnly} /></Td>,
          <Td key="login"><ListTime value={row.lastLoginAt} /></Td>,
          <Td key="action" sticky="end" data-fit=""><TodoRowActions row={row} access={props.access} checking={props.checkingId === row.customerId} refreshing={props.querying || !!props.startBlocked} onStart={() => props.onStart(row)} onRead={() => props.onRead(row)} onProfile={() => props.onProfile(row)} /></Td>,
        ])}</Tr>)}</tbody>
      </Table>
      <Pager label="待跟进客户" total={list.total} page={props.page} pageSize={props.pageSize} sizes={TODO_PAGE_SIZES} loading={props.querying} onPage={props.onPage} onPageSize={props.onPageSize} />
    </>}
  </Panel>;
}

export function TodoNoGroups() {
  return <BlockState state="empty" title="你还没有负责的客服组" detail="请超级管理员在「客服与分组」给你设置负责组。" />;
}

/**
 * 资料抽屉（来源 M1）：开头写这位客户为什么在名单里、算到什么时候；资料本身是现有的管理版客户资料（children）。
 * 上一条、下一条只在当前页内切；发起会话的结果写在抽屉里、底部动作上方。
 */
export function TodoProfileDrawer({ row, access, checking, refreshing, nav, holdNotice, onStart, onRead, onClose, children }: {
  row: TodoRow; access: TodoAccess; checking: boolean; refreshing: boolean;
  nav: { onPrev: () => void; onNext: () => void; hasPrev: boolean; hasNext: boolean };
  holdNotice?: ReactNode; onStart: () => void; onRead: () => void; onClose: () => void; children: ReactNode;
}) {
  return <Drawer open title="客户资料" sub={row.name + " · " + row.customerCode} nav={nav} onClose={onClose}
    footer={<>{holdNotice}<div className="m1-todo-drawer-actions">
      {access === "reply" && <Button variant="primary" loading={checking} disabled={refreshing} onClick={onStart}>发起会话</Button>}
      {access === "read" && <Button onClick={onRead}>查看会话记录</Button>}
      <Button onClick={onClose}>关闭</Button>
    </div></>}>
    <p className="sa-disclosure">按你的客户资料查看权限显示；能看到统计不代表能操作资金或回复客户。</p>
    <section className="m1-todo-points" aria-label="待办">
      <h4>待办</h4>
      <TodoReasons row={row} full />
      <p className="m1-todo-points-asof">{asOf(row.evaluatedAt)}</p>
    </section>
    {children}
  </Drawer>;
}
