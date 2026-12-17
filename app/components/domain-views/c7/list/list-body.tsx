"use client";

/**
 * 机器人管理列表的主体（画板 01、02a、02b；13 的停用、恢复从这里的勾选和行菜单进）。
 * 从上到下：待处理结论（有待处理才显示）、待确认条（外框给）、「机器人」面板：号码提醒、查询区、批量条、表格、分页。
 * 读取和筛选按 ST-16 / ST-23 / ST-24 / ST-27 / ST-60：状态与用途标签立即生效，关键字与更多筛选点「查询」生效，已应用条件与页码写网址（手机号不写网址）。
 * 停用、恢复：勾选和行菜单交给 useC7StatusFlow（batch-status.tsx，画板 13 的预览确认框、结果面板和重试）。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CircleCheck, Inbox, PhoneOff, Plus, RefreshCw, TriangleAlert } from "lucide-react";
import { businessZone } from "@/lib/admin/business-time";
import {
  AdminIdentityCell, adminIdentityFullText,
  BatchBar, BlockState, Button, Cell, Checkbox, Conclusion, FilterBar, FilterField, Input, ListTime, MoreMenu, Notice, Pager, Panel,
  Select, StatusTag, Table, TableLoading, Td, Th, Tr, type MoreMenuItem,
} from "@/app/components/rd";
import { isPossibleCustomerPhone } from "@/lib/admin/customer-phone";
import { permName } from "@/lib/admin/rbac-labels";
import {
  fetchRobotOptions, fetchRobotPendingCounts, fetchRobots, type RobotListResult, type RobotOptions, type RobotPendingCounts, type RobotRank,
  type RobotRow, type RobotStatus, type RobotTag,
} from "@/lib/admin/robots-api";
import { UsersRequestError, usersErrorStatus } from "@/lib/admin/user360-client";
import { amountDisplay, fmtNum } from "@/lib/format";
import type { C7OpenCreate } from "../c7-create-entry";
import { C7StateCard } from "../c7-shell-parts";
import { C7_LIST_PATH, C7_PENDING_PATH, C7_TEXT, c7Count, c7DetailHref } from "../c7-text";
import { c7RowLock, type C7Original, type C7Reopen } from "../c7-command";
import { useC7StatusFlow, type C7StatusReplay } from "./batch-status";
import "./list-body.css";

export interface C7ListBodyProps {
  reloadKey: number;
  onLoaded: (at: number | null, loading: boolean) => void;
  /** 列表接口单独返回 403：外框整页换成画板 17（C7NoAccess）。 */
  onDenied: () => void;
  onReturnTo?: (returnTo: string) => void;
  pendingSlot: ReactNode;
  originals: readonly C7Original[];
  recovery?: C7Reopen<"STATUS">;
  replayed?: C7StatusReplay;
  canWrite: boolean;
  openCreate: C7OpenCreate;
}

/** 这页自己的文字（copy.md 01、02a、02b；没有进 C7_TEXT，报告里列出）。 */
const TEXT = {
  panel: "机器人",
  panelSub: () => `新建的在前 · ${businessZone().label}`,
  pending: (n: number) => <>机器人有 <b>{c7Count(n)}</b> 件待处理</>,
  pendingParts: (counts: RobotPendingCounts) => [
    counts.withdrawals > 0 ? `提现 ${fmtNum(counts.withdrawals)} 笔` : "",
    counts.ambassadorApplications > 0 ? `区域大使申请 ${fmtNum(counts.ambassadorApplications)} 份` : "",
  ].filter(Boolean).join(" · "),
  goPending: "去处理",
  viewPending: "查看",
  pendingUnknown: "待处理数量：暂时无法判断",
  retry: "重试",
  phoneTitle: (n: number) => `${fmtNum(n)} 个机器人的号码让给了真人用户`,
  phoneText: "已换号的，演示设备下次要用新号码登录；号码池用完、没分到新号码的暂时不能登录，有可用号码后可以在详情里换号。",
  phoneOnly: "只看这些",
  phoneChip: "号码有变动",
  search: "用户编码 / 昵称 / 手机号 / 邀请码",
  allStatus: "全部状态",
  allTags: "全部用途标签",
  allRanks: "全部团队等级",
  allAgents: "全部专属客服",
  rank: "团队等级",
  agent: "专属客服",
  agentUnknown: "名字没读到",
  total: (n: number) => `共 ${fmtNum(n)} 个`,
  batch: (all: number, disable: number, enable: number) => `已勾选 ${fmtNum(all)} 个 · 可停用 ${fmtNum(disable)} 个 · 可恢复 ${fmtNum(enable)} 个`,
  batchLimit: "一次最多 100 个，请减少勾选",
  clearChecked: "取消勾选",
  disableN: (n: number) => `停用 ${fmtNum(n)} 个`,
  enableN: (n: number) => `恢复 ${fmtNum(n)} 个`,
  disable: "停用",
  enable: "恢复",
  treeDisable: "按团队树停用",
  treeEnable: "按团队树恢复",
  view: "查看",
  emptyTitle: "还没有机器人",
  emptyText: "新建后会显示在这里，用来测试、演示或培训。",
  emptyReadOnly: `有「${permName("user_c7_write")}」权限的同事新建后，会显示在这里。`,
  noMatchTitle: "没有符合条件的机器人",
  noMatchText: "换个关键词，或清除筛选看全部。",
  clearFilters: "清除筛选",
  errorTitle: "机器人列表加载失败",
  errorText: "服务暂时不可用，请稍后重试。",
  manualRank: "手动设定",
  noSponsor: "无上级",
  noNumber: "没有号码",
  phoneChanged: "号码已更换",
  pendingRow: (n: number) => `待处理 ${fmtNum(n)}`,
} as const;

const STATUS_LABEL: Record<RobotStatus, string> = { ENABLED: "已启用", DISABLED: "已停用" };
const TAG_LABEL: Record<RobotTag, string> = { DEMO: "演示", TRAINING: "培训", TEST: "测试" };
const RANKS: readonly RobotRank[] = ["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8"];
const PAGE_SIZES = [20, 50, 100] as const;
/** 停用、恢复一次最多 100 个（PRD 第 7 节、OP-103）。 */
const BATCH_MAX = 100;

interface Filters {
  keyword: string;
  status: "" | RobotStatus;
  tag: "" | RobotTag;
  rank: "" | RobotRank;
  supportAgentId: string;
  phoneNotice: boolean;
}
const NO_FILTERS: Filters = { keyword: "", status: "", tag: "", rank: "", supportAgentId: "", phoneNotice: false };
const sameFilters = (a: Filters, b: Filters) => (Object.keys(a) as (keyof Filters)[]).every((key) => a[key] === b[key]);

function readListUrl(search: string): { filters: Filters; page: number; pageSize: number } {
  const params = new URLSearchParams(search);
  const rawQ = (params.get("q") ?? "").trim();
  const keyword = rawQ && !isPossibleCustomerPhone(rawQ) ? rawQ : "";
  const rawStatus = params.get("status") ?? "";
  const status: Filters["status"] = rawStatus === "ENABLED" || rawStatus === "DISABLED" ? rawStatus : "";
  const rawTag = params.get("tag") ?? "";
  const tag: Filters["tag"] = rawTag === "DEMO" || rawTag === "TRAINING" || rawTag === "TEST" ? rawTag : "";
  const rawRank = params.get("rank") ?? "";
  const rank: Filters["rank"] = (RANKS as readonly string[]).includes(rawRank) ? (rawRank as RobotRank) : "";
  const rawAgent = (params.get("supportAgentId") ?? "").trim();
  const supportAgentId = /^[1-9]\d*$/.test(rawAgent) ? rawAgent : "";
  const phoneNotice = params.get("phoneNotice") === "true";
  const rawPage = Number(params.get("page") ?? "");
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const rawPageSize = Number(params.get("pageSize") ?? "");
  const pageSize = (PAGE_SIZES as readonly number[]).includes(rawPageSize) ? rawPageSize : PAGE_SIZES[0];
  return { filters: { keyword, status, tag, rank, supportAgentId, phoneNotice }, page, pageSize };
}

/** 写已应用条件和页码（ST-23）：默认值不写，手机号不写进网址（ST-24、PRD §6.1）。 */
function applyListParams(params: URLSearchParams, applied: Filters, page: number, pageSize: number) {
  const keyword = applied.keyword.trim();
  if (keyword && !isPossibleCustomerPhone(keyword)) params.set("q", keyword); else params.delete("q");
  if (applied.status) params.set("status", applied.status); else params.delete("status");
  if (applied.tag) params.set("tag", applied.tag); else params.delete("tag");
  if (applied.rank) params.set("rank", applied.rank); else params.delete("rank");
  if (applied.supportAgentId) params.set("supportAgentId", applied.supportAgentId); else params.delete("supportAgentId");
  if (applied.phoneNotice) params.set("phoneNotice", "true"); else params.delete("phoneNotice");
  if (page > 1) params.set("page", String(page)); else params.delete("page");
  if (pageSize !== PAGE_SIZES[0]) params.set("pageSize", String(pageSize)); else params.delete("pageSize");
}

function writeListUrl(applied: Filters, page: number, pageSize: number): string {
  const params = new URLSearchParams(window.location.search);
  applyListParams(params, applied, page, pageSize);
  const search = params.toString();
  const next = `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`;
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(window.history.state, "", next);
  }
  return search;
}

type ListRead = { kind: "loading" } | { kind: "ready"; page: RobotListResult } | { kind: "error"; message: string };
type Checked = Map<number, { status?: RobotStatus }>;

const isZero = (value: string) => Number(value) === 0;

function Money({ value, unit, strong }: { value: string; unit: string; strong?: boolean }) {
  const zero = isZero(value);
  return <><span className={`rd-cat-hold${zero ? " rd-cat-zero" : strong ? " c7l-strong" : ""}`}>{amountDisplay(value)}</span> <span className="c7l-unit">{unit}</span></>;
}

export function C7ListBody({ reloadKey, onLoaded, onDenied, onReturnTo, pendingSlot, canWrite, openCreate, originals, recovery, replayed }: C7ListBodyProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchStr = searchParams.toString();
  const [initial] = useState(() => readListUrl(searchStr));
  const [draft, setDraft] = useState<Filters>(initial.filters);
  const [applied, setApplied] = useState<Filters>(initial.filters);
  const [page, setPage] = useState(initial.page);
  const [pageSize, setPageSize] = useState<number>(initial.pageSize);
  const [read, setRead] = useState<ListRead>({ kind: "loading" });
  const [loading, setLoading] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [counts, setCounts] = useState<RobotPendingCounts | "error" | null>(null);
  const [countsKey, setCountsKey] = useState(0);
  const [options, setOptions] = useState<RobotOptions | null>(null);
  const [checked, setChecked] = useState<Checked>(() => new Map());
  const listRequest = useRef(0);
  const prevQueryKey = useRef("");
  const lastWrittenSearch = useRef<string | null>(null);
  const prevSearchStr = useRef(searchStr);
  const readBlocked = read.kind === "error" ? C7_TEXT.listStale : loading || read.kind === "loading" ? "正在加载…" : undefined;
  const refresh = () => setRetryKey((key) => key + 1);
  const statusFlow = useC7StatusFlow({ canWrite, readBlocked, onRefresh: refresh, onSettled: () => { setChecked(new Map()); refresh(); } });
  const openStatusFlow = statusFlow.open;
  useEffect(() => {
    if (recovery) statusFlow.reopen(recovery);
  }, [recovery]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (replayed) statusFlow.showReplay(replayed);
  }, [replayed]); // eslint-disable-line react-hooks/exhaustive-deps

  // 网址同步（ST-23、ST-24）：已应用条件和页码用 replaceState 写进网址；浏览器前进后退或外部带参跳回按网址恢复。
  useEffect(() => {
    lastWrittenSearch.current = writeListUrl(applied, page, pageSize);
  }, [applied, page, pageSize]);

  useEffect(() => {
    if (prevSearchStr.current === searchStr) return;
    prevSearchStr.current = searchStr;
    if (lastWrittenSearch.current === searchStr) return;
    lastWrittenSearch.current = searchStr;
    const next = readListUrl(searchStr);
    setDraft(next.filters);
    setApplied(next.filters);
    setPage(next.page);
    setPageSize(next.pageSize);
    setChecked(new Map());
  }, [searchStr]);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = ++listRequest.current;
    const queryKey = JSON.stringify([applied, page, pageSize]);
    const samePage = prevQueryKey.current === queryKey;
    if (prevQueryKey.current && prevQueryKey.current !== queryKey) {
      // 换条件、翻页清掉旧内容，同条件刷新保留旧内容（ST-32）。
      setRead({ kind: "loading" });
    }
    prevQueryKey.current = queryKey;
    setLoading(true);
    onLoaded(null, true);
    fetchRobots({
      pageNum: page, pageSize,
      keyword: applied.keyword.trim() || undefined,
      status: applied.status || undefined,
      tag: applied.tag || undefined,
      rank: applied.rank || undefined,
      supportAgentId: applied.supportAgentId ? Number(applied.supportAgentId) : undefined,
      phoneNotice: applied.phoneNotice || undefined,
    }, controller.signal).then((result) => {
      if (controller.signal.aborted || requestId !== listRequest.current) return;
      setRead({ kind: "ready", page: result });
      setChecked((current) => {
        if (!current.size) return current;
        const states = new Map(result.records.map((row) => [row.userId, row.status]));
        return new Map([...current].map(([id, row]) => [id, { status: states.get(id) ?? (samePage ? undefined : row.status) }]));
      });
      onLoaded(Date.now(), false);
      const maxPage = Math.max(1, Math.ceil(result.total / pageSize));
      if (page > maxPage) setPage(maxPage);
    }, (error: unknown) => {
      if (controller.signal.aborted || requestId !== listRequest.current) return;
      if (error instanceof UsersRequestError && usersErrorStatus(error) === 403) onDenied();
      setRead({ kind: "error", message: error instanceof Error ? error.message : String(error) });
      onLoaded(null, false);
    }).finally(() => {
      if (!controller.signal.aborted && requestId === listRequest.current) setLoading(false);
    });
    return () => controller.abort();
  }, [applied, page, pageSize, reloadKey, retryKey, onLoaded, onDenied]);

  useEffect(() => {
    const controller = new AbortController();
    fetchRobotPendingCounts(controller.signal).then(
      (value) => { if (!controller.signal.aborted) setCounts(value); },
      () => { if (!controller.signal.aborted) setCounts("error"); },
    );
    return () => controller.abort();
  }, [reloadKey, countsKey]);

  useEffect(() => {
    const controller = new AbortController();
    // 专属客服的选项读不到时，下拉里只有「全部专属客服」，别的条件照常能用。
    fetchRobotOptions(controller.signal).then((value) => { if (!controller.signal.aborted) setOptions(value); }, () => undefined);
    return () => controller.abort();
  }, []);

  const apply = useCallback((next: Filters) => {
    setDraft(next);
    setApplied(next);
    setPage(1);
    setChecked(new Map());
  }, []);

  /** 范围控件和条件块移除只改这一项，不把未提交的草稿带上（ST-16）。 */
  const applyField = useCallback(<K extends keyof Filters>(key: K, value: Filters[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setApplied((current) => ({ ...current, [key]: value }));
    setPage(1);
    setChecked(new Map());
  }, []);

  const submitDraft = useCallback(() => {
    const next: Filters = {
      ...applied,
      keyword: draft.keyword.trim(),
      rank: draft.rank,
      supportAgentId: draft.supportAgentId,
    };
    setDraft(next);
    setApplied(next);
    setPage(1);
    setChecked(new Map());
  }, [applied, draft.keyword, draft.rank, draft.supportAgentId]);

  const clearMore = useCallback(() => {
    setDraft((current) => ({ ...current, rank: "", supportAgentId: "" }));
    setApplied((current) => ({ ...current, rank: "", supportAgentId: "" }));
    setPage(1);
    setChecked(new Map());
  }, []);

  // 客服名单没读到时不把编号给运营看（TX-03）。
  const appliedAgent = options?.supportAgents.find((agent) => String(agent.id) === applied.supportAgentId);
  const chips = [
    applied.phoneNotice && { key: "phoneNotice", label: TEXT.phoneChip, onRemove: () => applyField("phoneNotice", false) },
    applied.keyword.trim() && { key: "keyword", label: `关键词：${applied.keyword.trim()}`, onRemove: () => applyField("keyword", "") },
    applied.status && { key: "status", label: `状态：${STATUS_LABEL[applied.status]}`, onRemove: () => applyField("status", "") },
    applied.tag && { key: "tag", label: `用途标签：${TAG_LABEL[applied.tag]}`, onRemove: () => applyField("tag", "") },
    applied.rank && { key: "rank", label: `${TEXT.rank}：${applied.rank}`, onRemove: () => applyField("rank", "") },
    applied.supportAgentId && {
      key: "agent",
      label: `${TEXT.agent}：${appliedAgent ? adminIdentityFullText(appliedAgent.nameIdentity, appliedAgent.name) : TEXT.agentUnknown}`,
      onRemove: () => applyField("supportAgentId", ""),
    },
  ].filter((chip): chip is { key: string; label: string; onRemove: () => void } => !!chip);
  const filtered = chips.length > 0;
  const unapplied = !sameFilters({ ...draft, keyword: draft.keyword.trim() }, { ...applied, keyword: applied.keyword.trim() });
  const moreCount = (applied.rank ? 1 : 0) + (applied.supportAgentId ? 1 : 0);

  const returnParams = new URLSearchParams();
  applyListParams(returnParams, applied, page, pageSize);
  const returnSearch = returnParams.toString();
  const listReturnTo = returnSearch ? `${C7_LIST_PATH}?${returnSearch}` : C7_LIST_PATH;
  const detailHref = (userNo: string) => c7DetailHref(userNo, listReturnTo);
  useEffect(() => {
    onReturnTo?.(listReturnTo);
  }, [listReturnTo, onReturnTo]);

  const data = read.kind === "ready" ? read.page : null;
  const rows = data?.records ?? [];
  const rowLock = (row: RobotRow) => c7RowLock(originals, row.userId) ?? readBlocked;
  const selectableRows = rows.filter((row) => !rowLock(row));
  const pageChecked = selectableRows.filter((row) => checked.has(row.userId)).length;
  const toggle = (row: RobotRow) => setChecked((current) => {
    const next = new Map(current);
    if (next.has(row.userId)) next.delete(row.userId); else next.set(row.userId, { status: row.status });
    return next;
  });
  const togglePage = () => setChecked((current) => {
    const next = new Map(current);
    if (pageChecked === selectableRows.length) selectableRows.forEach((row) => next.delete(row.userId));
    else selectableRows.forEach((row) => next.set(row.userId, { status: row.status }));
    return next;
  });
  const selectableChecked = [...checked].filter(([id]) => !c7RowLock(originals, id));
  const checkedIds = (status: RobotStatus) => selectableChecked.filter(([, value]) => value.status === status).map(([id]) => id);
  const canDisable = checkedIds("ENABLED");
  const canEnable = checkedIds("DISABLED");
  const overLimit = checked.size > BATCH_MAX ? TEXT.batchLimit : undefined;

  const rowMenu = (row: RobotRow): MoreMenuItem[] => [
    row.status === "ENABLED"
      ? { key: "disable", label: TEXT.disable, onSelect: () => openStatusFlow({ action: "DISABLE", userIds: [row.userId] }, row) }
      : { key: "enable", label: TEXT.enable, onSelect: () => openStatusFlow({ action: "ENABLE", userIds: [row.userId] }, row) },
    { key: "tree-disable", label: TEXT.treeDisable, onSelect: () => openStatusFlow({ action: "DISABLE", rootUserId: row.userId, scope: "TREE" }, row) },
    { key: "tree-enable", label: TEXT.treeEnable, onSelect: () => openStatusFlow({ action: "ENABLE", rootUserId: row.userId, scope: "TREE" }, row) },
  ];

  const pendingTotal = counts && counts !== "error" ? counts.withdrawals + counts.ambassadorApplications : 0;
  const pendingLink = (label: string) => <Link className="rd-btn" data-variant="secondary" data-size="md" href={C7_PENDING_PATH} prefetch={false}><span className="rd-btn-face">{label}</span></Link>;
  const columns = canWrite ? 10 : 9;

  let body: ReactNode;
  if (read.kind === "error") {
    body = <div className="c7l-state"><BlockState state="error" title={TEXT.errorTitle} detail={TEXT.errorText} onRetry={() => setRetryKey((key) => key + 1)} retrying={loading} /></div>;
  } else if (data && data.total === 0 && !filtered) {
    body = <div className="c7l-state"><C7StateCard title={TEXT.emptyTitle} detail={canWrite ? TEXT.emptyText : TEXT.emptyReadOnly}
      actions={canWrite ? <Button icon={<Plus size={14} aria-hidden />} onClick={() => openCreate()}>{C7_TEXT.create}</Button> : undefined} /></div>;
  } else if (data && data.total === 0) {
    body = <div className="c7l-state"><C7StateCard title={TEXT.noMatchTitle} detail={TEXT.noMatchText} actions={<Button onClick={() => apply(NO_FILTERS)}>{TEXT.clearFilters}</Button>} /></div>;
  } else {
    body = (
      <>
        {canWrite && checked.size > 0 && (
          <BatchBar summary={<>{TEXT.batch(checked.size, canDisable.length, canEnable.length)}{overLimit && <span className="c7l-batch-limit">{overLimit}</span>}</>}>
            <Button variant="ghost" onClick={() => setChecked(new Map())}>{TEXT.clearChecked}</Button>
            {canDisable.length > 0 && <Button disabledReason={overLimit ?? readBlocked} onClick={() => openStatusFlow({ action: "DISABLE", userIds: selectableChecked.map(([id]) => id) })}>{TEXT.disableN(canDisable.length)}</Button>}
            {canEnable.length > 0 && <Button disabledReason={overLimit ?? readBlocked} onClick={() => openStatusFlow({ action: "ENABLE", userIds: selectableChecked.map(([id]) => id) })}>{TEXT.enableN(canEnable.length)}</Button>}
          </BatchBar>
        )}
        <Table label="机器人" className="c7l-table">
          <thead>
            <tr>
              {canWrite && (
                <Th control className="c7l-check-col">
                  <Checkbox aria-label="全选本页" checked={rows.length > 0 && pageChecked === selectableRows.length} indeterminate={pageChecked > 0 && pageChecked < selectableRows.length}
                    disabled={selectableRows.length === 0} onChange={togglePage} />
                </Th>
              )}
              <Th>机器人</Th>
              <Th>状态</Th>
              <Th>团队等级</Th>
              <Th align="right">余额</Th>
              <Th align="right">设备</Th>
              <Th>团队</Th>
              <Th>专属客服</Th>
              <Th>注册时间</Th>
              <Th sticky="end">操作</Th>
            </tr>
          </thead>
          <tbody>
            {!data ? <TableLoading columns={columns} /> : rows.map((row) => {
              const lockedReason = rowLock(row);
              const isChecked = checked.has(row.userId) && !lockedReason;
              const notice = row.phoneNotice?.kind;
              return (
                <Tr key={row.userId} className={isChecked ? "c7l-row-checked" : undefined} onOpen={() => router.push(detailHref(row.userNo))}>
                  {canWrite && <Td><Checkbox aria-label={`勾选 ${row.nickname}`} checked={isChecked} disabled={!!lockedReason} title={lockedReason} onChange={() => toggle(row)} /></Td>}
                  <Td>
                    <Cell title={row.nickname}
                      main={<span className="c7l-name"><span className="c7l-nick">{row.nickname}</span>{row.tags.map((tag) => <span key={tag} className="c7l-tag">{TAG_LABEL[tag]}</span>)}</span>}
                      sub={<span className="c7l-ids">
                        <span data-mono="">{row.userNo}</span>{" · "}
                        {notice === "NO_NUMBER" || row.phoneFull === null
                          ? <StatusTag tone="danger" icon={PhoneOff}>{TEXT.noNumber}</StatusTag>
                          : <><span data-mono="">{`+84 ${row.phoneFull}`}</span>{notice === "AUTO_CHANGED" && <> <StatusTag tone="warn" icon={RefreshCw}>{TEXT.phoneChanged}</StatusTag></>}</>}
                      </span>} />
                  </Td>
                  <Td>
                    <Cell main={row.status === "ENABLED"
                      ? <StatusTag tone="neutral" icon={CircleCheck}>{STATUS_LABEL.ENABLED}</StatusTag>
                      : <StatusTag tone="warn" icon={TriangleAlert}>{STATUS_LABEL.DISABLED}</StatusTag>}
                      sub={row.pendingCount > 0 ? TEXT.pendingRow(row.pendingCount) : undefined} />
                  </Td>
                  <Td><Cell main={<span className="rd-cat-level c7l-strong">{row.rank}</span>} sub={row.rankSource === "MANUAL" ? TEXT.manualRank : undefined} /></Td>
                  <Td align="right"><Cell num main={<Money value={row.usdt} unit="USDT" strong />} sub={<Money value={row.uvt} unit="UVT" />} /></Td>
                  <Td align="right"><span className={row.deviceCount === 0 ? "c7l-zero" : undefined}>{fmtNum(row.deviceCount)}</span> <span className="c7l-unit">台</span></Td>
                  <Td><Cell main={`直推 ${fmtNum(row.directCount)}`} sub={row.sponsor ? `上级 ${row.sponsor.nickname}` : TEXT.noSponsor} title={row.sponsor ? `上级 ${row.sponsor.nickname}（${row.sponsor.userNo}）` : undefined} /></Td>
                  <Td><AdminIdentityCell identity={row.supportAgent.nameIdentity} fallback={row.supportAgent.name} /></Td>
                  <Td><ListTime value={row.registeredAt} /></Td>
                  <Td sticky="end">
                    <span className="c7l-ops" title={lockedReason}>
                      <Link className="rd-btn" data-variant="secondary" data-size="sm" href={detailHref(row.userNo)} prefetch={false} aria-label={`查看 ${row.nickname}`}><span className="rd-btn-face">{TEXT.view}</span></Link>
                      {canWrite && <MoreMenu label={`更多操作 ${row.userNo}`} items={rowMenu(row)} disabled={!!lockedReason} />}
                    </span>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
        {data && <Pager label="机器人" total={data.total} page={page} pageSize={pageSize} sizes={PAGE_SIZES} loading={loading}
          onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />}
      </>
    );
  }

  return (
    <>
      {counts === "error" ? (
        <Conclusion state="unknown" action={<Button onClick={() => { setCounts(null); setCountsKey((key) => key + 1); }}>{TEXT.retry}</Button>}>{TEXT.pendingUnknown}</Conclusion>
      ) : pendingTotal > 0 && counts && (
        <Conclusion state="warn" icon={Inbox} hint={TEXT.pendingParts(counts)} action={pendingLink(canWrite ? TEXT.goPending : TEXT.viewPending)}>{TEXT.pending(pendingTotal)}</Conclusion>
      )}
      {pendingSlot}
      <Panel title={TEXT.panel} sub={TEXT.panelSub()} flush className="c7l-panel">
        <div className="c7l-top">
        {data && data.phoneNoticeCount > 0 && (
          <Notice tone="warn" title={TEXT.phoneTitle(data.phoneNoticeCount)}
            action={applied.phoneNotice ? undefined : <Button size="sm" onClick={() => apply({ ...NO_FILTERS, phoneNotice: true })}>{TEXT.phoneOnly}</Button>}>
            <p className="c7l-notice-text">{TEXT.phoneText}</p>
          </Notice>
        )}
        <FilterBar onSubmit={submitDraft} querying={loading} onClear={() => apply(NO_FILTERS)} canClear={filtered || unapplied}
          more={<>
            <FilterField label={TEXT.rank}>
              <Select aria-label={TEXT.rank} value={draft.rank} onChange={(value) => setDraft({ ...draft, rank: value as Filters["rank"] })}
                options={[{ value: "", label: TEXT.allRanks }, ...RANKS.map((rank) => ({ value: rank, label: rank }))]} />
            </FilterField>
            <FilterField label={TEXT.agent}>
              <Select aria-label={TEXT.agent} value={draft.supportAgentId} onChange={(value) => setDraft({ ...draft, supportAgentId: value })}
                options={[{ value: "", label: TEXT.allAgents }, ...(options?.supportAgents ?? []).map((agent) => ({ value: String(agent.id), label: adminIdentityFullText(agent.nameIdentity, agent.name) }))]} />
            </FilterField>
          </>}
          moreCount={moreCount}
          onClearMore={clearMore}
          applied={chips}
          result={unapplied ? "条件未应用" : filtered && data ? TEXT.total(data.total) : undefined}>
          <FilterField grow>
            <Input aria-label="搜索机器人" placeholder={TEXT.search} value={draft.keyword} onChange={(event) => setDraft({ ...draft, keyword: event.target.value })} />
          </FilterField>
          <FilterField>
            <Select aria-label="状态" value={applied.status} onChange={(value) => applyField("status", value as Filters["status"])}
              options={[{ value: "", label: TEXT.allStatus }, { value: "ENABLED", label: STATUS_LABEL.ENABLED }, { value: "DISABLED", label: STATUS_LABEL.DISABLED }]} />
          </FilterField>
          <FilterField>
            <Select aria-label="用途标签" value={applied.tag} onChange={(value) => applyField("tag", value as Filters["tag"])}
              options={[{ value: "", label: TEXT.allTags }, ...(Object.keys(TAG_LABEL) as RobotTag[]).map((tag) => ({ value: tag, label: TAG_LABEL[tag] }))]} />
          </FilterField>
        </FilterBar>
        </div>
        {body}
      </Panel>
      {statusFlow.node}
    </>
  );
}
