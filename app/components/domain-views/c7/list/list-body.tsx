"use client";

/**
 * 机器人管理列表的主体（画板 01、02a、02b；13 的停用、恢复从这里的勾选和行菜单进）。
 * 从上到下：待处理结论（有待处理才显示）、待确认条（外框给）、「机器人」面板：号码提醒、查询区、批量条、表格、分页。
 * 读取只做最简单的一次：打开时、点「查询」、翻页、页头「刷新」各读一次。筛选写网址、防抖、迟到响应由 impl-c7read 接（TODO(impl-c7read)）。
 * 停用、恢复：勾选和行菜单交给 useC7StatusFlow（batch-status.tsx，画板 13 的预览确认框、结果面板和重试）。
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, Inbox, PhoneOff, Plus, RefreshCw, TriangleAlert } from "lucide-react";
import {
  BatchBar, BlockState, Button, Cell, Checkbox, Conclusion, FilterBar, FilterField, Input, ListTime, MoreMenu, Notice, Pager, Panel,
  Select, StatusTag, Table, TableLoading, Td, Th, Tr, type MoreMenuItem,
} from "@/app/components/rd";
import {
  fetchRobotOptions, fetchRobotPendingCounts, fetchRobots, type RobotListResult, type RobotOptions, type RobotPendingCounts, type RobotRank,
  type RobotRow, type RobotStatus, type RobotTag,
} from "@/lib/admin/robots-api";
import { UsersRequestError, usersErrorStatus } from "@/lib/admin/user360-client";
import { amountDisplay, fmtNum } from "@/lib/format";
import type { C7OpenCreate } from "../c7-create-entry";
import { C7StateCard } from "../c7-shell-parts";
import { C7_PENDING_PATH, C7_TEXT, c7DetailPath } from "../c7-text";
import { useC7StatusFlow } from "./batch-status";
import "./list-body.css";

export interface C7ListBodyProps {
  reloadKey: number;
  onLoaded: (at: number | null, loading: boolean) => void;
  /** 列表接口单独返回 403：外框整页换成画板 17（C7NoAccess）。 */
  onDenied: () => void;
  pendingSlot: ReactNode;
  canWrite: boolean;
  openCreate: C7OpenCreate;
}

/** 这页自己的文字（copy.md 01、02a、02b；没有进 C7_TEXT，报告里列出）。 */
const TEXT = {
  panel: "机器人",
  panelSub: "新建的在前 · 北京时间",
  pending: (n: number) => <>机器人有 <b>{fmtNum(n)}</b> 件待处理</>,
  pendingParts: (counts: RobotPendingCounts) => [
    counts.withdrawals > 0 ? `提现 ${fmtNum(counts.withdrawals)} 笔` : "",
    counts.ambassadorApplications > 0 ? `区域大使申请 ${fmtNum(counts.ambassadorApplications)} 份` : "",
  ].filter(Boolean).join(" · "),
  goPending: "去处理",
  viewPending: "查看",
  pendingUnknown: "待处理数量：暂时无法判断",
  retry: "重试",
  phoneTitle: (n: number) => `${fmtNum(n)} 个机器人的号码被真人用户注册`,
  phoneText: "已换号的，演示设备下次要用新号码登录；号段用完、没分到新号码的暂时不能登录。",
  phoneOnly: "只看这些",
  phoneChip: "号码有变动",
  search: "用户编码 / 昵称 / 手机号 / 邀请码",
  allStatus: "全部状态",
  allTags: "全部用途标签",
  allRanks: "全部团队等级",
  allAgents: "全部专属客服",
  rank: "团队等级",
  agent: "专属客服",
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
  emptyReadOnly: "有「机器人管理 · 操作」权限的同事新建后，会显示在这里。",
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

type ListRead = { kind: "loading" } | { kind: "ready"; page: RobotListResult } | { kind: "error"; message: string };
type Checked = Map<number, { status: RobotStatus }>;

const isZero = (value: string) => Number(value) === 0;

function Money({ value, unit, strong }: { value: string; unit: string; strong?: boolean }) {
  const zero = isZero(value);
  return <><span className={`rd-cat-hold${zero ? " rd-cat-zero" : strong ? " c7l-strong" : ""}`}>{amountDisplay(value)}</span> <span className="c7l-unit">{unit}</span></>;
}

export function C7ListBody({ reloadKey, onLoaded, onDenied, pendingSlot, canWrite, openCreate }: C7ListBodyProps) {
  const router = useRouter();
  const [draft, setDraft] = useState<Filters>(NO_FILTERS);
  const [applied, setApplied] = useState<Filters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [read, setRead] = useState<ListRead>({ kind: "loading" });
  const [loading, setLoading] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [counts, setCounts] = useState<RobotPendingCounts | "error" | null>(null);
  const [countsKey, setCountsKey] = useState(0);
  const [options, setOptions] = useState<RobotOptions | null>(null);
  const [checked, setChecked] = useState<Checked>(() => new Map());
  const statusFlow = useC7StatusFlow({ canWrite, onSettled: () => { setChecked(new Map()); setRetryKey((key) => key + 1); } });
  const openStatusFlow = statusFlow.open;

  // TODO(impl-c7read)：条件和页码写网址、防抖、丢掉迟到的响应。
  useEffect(() => {
    let alive = true;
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
    }).then((result) => {
      if (!alive) return;
      setRead({ kind: "ready", page: result });
      onLoaded(Date.now(), false);
    }, (error: unknown) => {
      if (!alive) return;
      if (error instanceof UsersRequestError && usersErrorStatus(error) === 403) onDenied();
      setRead({ kind: "error", message: error instanceof Error ? error.message : String(error) });
      onLoaded(null, false);
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [applied, page, pageSize, reloadKey, retryKey, onLoaded, onDenied]);

  useEffect(() => {
    let alive = true;
    fetchRobotPendingCounts().then((value) => { if (alive) setCounts(value); }, () => { if (alive) setCounts("error"); });
    return () => { alive = false; };
  }, [reloadKey, countsKey]);

  useEffect(() => {
    let alive = true;
    // 专属客服的选项读不到时，下拉里只有「全部专属客服」，别的条件照常能用。
    fetchRobotOptions().then((value) => { if (alive) setOptions(value); }, () => undefined);
    return () => { alive = false; };
  }, []);

  const apply = useCallback((next: Filters) => {
    setDraft(next);
    setApplied(next);
    setPage(1);
    setChecked(new Map());
  }, []);

  const agentName = (id: string) => options?.supportAgents.find((agent) => String(agent.id) === id)?.name ?? id;
  const chips = [
    applied.phoneNotice && { key: "phoneNotice", label: TEXT.phoneChip, onRemove: () => apply({ ...applied, phoneNotice: false }) },
    applied.keyword.trim() && { key: "keyword", label: `关键词：${applied.keyword.trim()}`, onRemove: () => apply({ ...applied, keyword: "" }) },
    applied.status && { key: "status", label: `状态：${STATUS_LABEL[applied.status]}`, onRemove: () => apply({ ...applied, status: "" }) },
    applied.tag && { key: "tag", label: `用途标签：${TAG_LABEL[applied.tag]}`, onRemove: () => apply({ ...applied, tag: "" }) },
    applied.rank && { key: "rank", label: `${TEXT.rank}：${applied.rank}`, onRemove: () => apply({ ...applied, rank: "" }) },
    applied.supportAgentId && { key: "agent", label: `${TEXT.agent}：${agentName(applied.supportAgentId)}`, onRemove: () => apply({ ...applied, supportAgentId: "" }) },
  ].filter((chip): chip is { key: string; label: string; onRemove: () => void } => !!chip);
  const filtered = chips.length > 0;
  const unapplied = !sameFilters(draft, applied);
  const moreCount = (applied.rank ? 1 : 0) + (applied.supportAgentId ? 1 : 0);

  const data = read.kind === "ready" ? read.page : null;
  const rows = data?.records ?? [];
  const pageChecked = rows.filter((row) => checked.has(row.userId)).length;
  const toggle = (row: RobotRow) => setChecked((current) => {
    const next = new Map(current);
    if (next.has(row.userId)) next.delete(row.userId); else next.set(row.userId, { status: row.status });
    return next;
  });
  const togglePage = () => setChecked((current) => {
    const next = new Map(current);
    if (pageChecked === rows.length) rows.forEach((row) => next.delete(row.userId));
    else rows.forEach((row) => next.set(row.userId, { status: row.status }));
    return next;
  });
  const checkedIds = (status: RobotStatus) => [...checked].filter(([, value]) => value.status === status).map(([id]) => id);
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
            {canDisable.length > 0 && <Button disabledReason={overLimit} onClick={() => openStatusFlow({ action: "DISABLE", userIds: [...checked.keys()] })}>{TEXT.disableN(canDisable.length)}</Button>}
            {canEnable.length > 0 && <Button disabledReason={overLimit} onClick={() => openStatusFlow({ action: "ENABLE", userIds: [...checked.keys()] })}>{TEXT.enableN(canEnable.length)}</Button>}
          </BatchBar>
        )}
        <Table label="机器人" className="c7l-table">
          <thead>
            <tr>
              {canWrite && (
                <Th control className="c7l-check-col">
                  <Checkbox aria-label="全选本页" checked={rows.length > 0 && pageChecked === rows.length} indeterminate={pageChecked > 0 && pageChecked < rows.length}
                    disabled={rows.length === 0} onChange={togglePage} />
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
              const isChecked = checked.has(row.userId);
              const notice = row.phoneNotice?.kind;
              return (
                <Tr key={row.userId} className={isChecked ? "c7l-row-checked" : undefined} onOpen={() => router.push(c7DetailPath(row.userNo))}>
                  {canWrite && <Td><Checkbox aria-label={`勾选 ${row.nickname}`} checked={isChecked} onChange={() => toggle(row)} /></Td>}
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
                  <Td>{row.supportAgent.name}</Td>
                  <Td><ListTime value={row.registeredAt} /></Td>
                  <Td sticky="end">
                    <span className="c7l-ops">
                      <Link className="rd-btn" data-variant="secondary" data-size="sm" href={c7DetailPath(row.userNo)} prefetch={false} aria-label={`查看 ${row.nickname}`}><span className="rd-btn-face">{TEXT.view}</span></Link>
                      {canWrite && <MoreMenu label={`更多操作 ${row.userNo}`} items={rowMenu(row)} />}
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
      <Panel title={TEXT.panel} sub={TEXT.panelSub} flush className="c7l-panel">
        <div className="c7l-top">
        {data && data.phoneNoticeCount > 0 && (
          <Notice tone="warn" title={TEXT.phoneTitle(data.phoneNoticeCount)}
            action={applied.phoneNotice ? undefined : <Button size="sm" onClick={() => apply({ ...NO_FILTERS, phoneNotice: true })}>{TEXT.phoneOnly}</Button>}>
            <p className="c7l-notice-text">{TEXT.phoneText}</p>
          </Notice>
        )}
        <FilterBar onSubmit={() => apply(draft)} querying={loading} onClear={() => apply(NO_FILTERS)} canClear={filtered || unapplied}
          more={<>
            <FilterField label={TEXT.rank}>
              <Select aria-label={TEXT.rank} value={draft.rank} onChange={(value) => setDraft({ ...draft, rank: value as Filters["rank"] })}
                options={[{ value: "", label: TEXT.allRanks }, ...RANKS.map((rank) => ({ value: rank, label: rank }))]} />
            </FilterField>
            <FilterField label={TEXT.agent}>
              <Select aria-label={TEXT.agent} value={draft.supportAgentId} onChange={(value) => setDraft({ ...draft, supportAgentId: value })}
                options={[{ value: "", label: TEXT.allAgents }, ...(options?.supportAgents ?? []).map((agent) => ({ value: String(agent.id), label: agent.name }))]} />
            </FilterField>
          </>}
          moreCount={moreCount}
          onClearMore={() => apply({ ...draft, rank: "", supportAgentId: "" })}
          applied={chips}
          result={unapplied ? "条件未应用" : filtered && data ? TEXT.total(data.total) : undefined}>
          <FilterField grow>
            <Input aria-label="搜索机器人" placeholder={TEXT.search} value={draft.keyword} onChange={(event) => setDraft({ ...draft, keyword: event.target.value })} />
          </FilterField>
          <FilterField>
            <Select aria-label="状态" value={draft.status} onChange={(value) => setDraft({ ...draft, status: value as Filters["status"] })}
              options={[{ value: "", label: TEXT.allStatus }, { value: "ENABLED", label: STATUS_LABEL.ENABLED }, { value: "DISABLED", label: STATUS_LABEL.DISABLED }]} />
          </FilterField>
          <FilterField>
            <Select aria-label="用途标签" value={draft.tag} onChange={(value) => setDraft({ ...draft, tag: value as Filters["tag"] })}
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
