"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { Coins, Inbox, RefreshCw } from "lucide-react";
import {
  Button,
  Explain,
  Cell,
  Drawer,
  FilterBar,
  FilterField,
  Fold,
  Input,
  JudgmentPoints,
  KeyValues,
  ListTime,
  Panel,
  Select,
  StatusTag,
  Table,
  TableLoading,
  TableMessage,
  Td,
  Th,
  Tr,
  type SelectOption,
} from "@/app/components/rd";
import { formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { fetchD1CregisDustRecords, FUNDS_NETWORKS, type FundsNetwork } from "@/lib/admin/cregis-exceptions";
import { DRequestError } from "@/lib/admin/d-client";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { useD1UserDetailHref } from "@/lib/nav/use-d1-user-detail-href";
import { isBusinessDay } from "../advisor-scope";
import "../advisor-scope.css";
import { usePageRead } from "../use-page-read";
import { catAmount, LongValue, useD1Params, writeParams, zoneLabel } from "./d1-shared";
import { D1UserText, type D1UserRow } from "./d1-user";

export type DustRecordNetwork = FundsNetwork;
export type DustRecordResult = "AUTO_CLOSED" | "MANUAL_CLOSED";

/** 链上粉尘记录单行契约（B295：GET /api/admin/finance/cregis/dust-records）。 */
export interface CregisDustRecord {
  observationId: string;
  network: DustRecordNetwork;
  txid: string;
  logIndex: number;
  address: string;
  userId: string | null;
  fromAddress: string | null;
  rawAmount: string;
  observedAt: string;
  result: DustRecordResult;
  closedAt: string;
  /** 可选：后端或聚合层补充的用户展示字段，缺省时按 userId 显示并跳转用户详情。 */
  d1User?: D1UserRow | null;
}

export interface DustRecordsFilter {
  network: DustRecordNetwork | "";
  from: string;
  to: string;
}

export const EMPTY_DUST_FILTER: DustRecordsFilter = { network: "", from: "", to: "" };

export type DustRecordsReloadMode = "refresh" | "filter" | null;

export interface CregisDustRecordsViewProps {
  /** 列表主状态：loading=首次加载；unavailable=接口还没开通；error=首页读取失败；ready=已有结果（含空态与保留旧数据刷新态）。 */
  status: "loading" | "unavailable" | "error" | "ready";
  items: readonly CregisDustRecord[];
  /** 筛选草稿与已应用条件（ST-18 分离）。 */
  draft: DustRecordsFilter;
  applied: DustRecordsFilter;
  /** 条件校验或网址提示（ST-19）。 */
  filterNotice?: string;
  dateInvalid?: boolean;
  /** 首页读取失败原因（status="error" 时显示）。 */
  error?: string;
  /** 刷新或换条件时保留旧数据的加载态（ST-32）。 */
  reloading?: DustRecordsReloadMode;
  /** 游标翻页状态（ST-10）。 */
  hasMore?: boolean;
  loadingMore?: boolean;
  loadMoreError?: string;
  /** 当前打开详情的 observationId（null 表示抽屉关闭）。 */
  selectedId: string | null;
  /** 可选：用户详情跳转链接；真实容器传入 useD1UserDetailHref()。 */
  resolveUserHref?: (user: { userId: string | number; userNo?: string }) => string | undefined;
  onDraftChange: (patch: Partial<DustRecordsFilter>) => void;
  onInvalidDate?: (event: FormEvent<HTMLInputElement>) => void;
  onApply: () => void;
  onClear: () => void;
  onRemoveFilter: (key: "network" | "date") => void;
  onLoadMore: () => void;
  onRetry: () => void;
  onRetryMore?: () => void;
  onRefresh: () => void;
  onSelect: (observationId: string | null) => void;
  onOpenExceptions?: () => void;
}

const COLUMNS = 7;

const NETWORK_OPTIONS: readonly SelectOption[] = [
  { value: "", label: "全部网络" },
  { value: "BEP20", label: "BEP20" },
  { value: "ERC20", label: "ERC20" },
  { value: "TRC20", label: "TRC20" },
];

export const DUST_RESULT_LABEL: Record<DustRecordResult, string> = {
  AUTO_CLOSED: "自动结案 · 未入账",
  MANUAL_CLOSED: "人工结案 · 未入账",
};

export const DUST_RESULT_EXPLANATION: Record<DustRecordResult, string> = {
  AUTO_CLOSED: "这笔转入低于 0.01 USDT，系统已自动结案，没有入账，也没有关闭充提。常见于地址投毒的粉尘转账。",
  MANUAL_CLOSED: "这笔粉尘由管理员人工结案，没有入账。",
};

/** 粉尘金额按返回原样保留完整精度（对 DESIGN-CORE 红线 3、03 ST-02 / 05 TX-20 同列同位数的有意例外，不补零对齐：金额多为极小值，人工结案的旧记录也可能超过 0.01，都要按原值核对链上浏览器）；0 写「0」。 */
export function formatDustAmount(rawAmount: string): string {
  const trimmed = rawAmount.trim();
  if (!trimmed) return "—";
  if (/^0(?:\.0+)?$/.test(trimmed)) return "0";
  return trimmed;
}

/** 校验到账日期起止范围（ST-19）：非法日期或起止倒序返回原因句。 */
export function validateDustFilter(draft: DustRecordsFilter, hasExistingRows: boolean): string | null {
  const invalidDay = (draft.from !== "" && !isBusinessDay(draft.from))
    || (draft.to !== "" && !isBusinessDay(draft.to));
  const reversed = draft.from !== "" && draft.to !== "" && draft.from > draft.to;
  if (!invalidDay && !reversed) return null;
  const tail = hasExistingRows ? "这次没有查询，下面仍是上次的结果。" : "这次没有查询。";
  return reversed
    ? `到账日期有误：开始日期不能晚于结束日期。${tail}`
    : `到账日期格式有误。${tail}`;
}

function dateRangeLabel(from: string, to: string, zone: string): string {
  const range = from && to
    ? (from === to ? ` ${from}` : ` ${from} 至 ${to}`)
    : from
      ? ` ${from} 起`
      : ` 截至 ${to}`;
  return `到账日期${range}（${zone}）`;
}

function dustUserNode(
  item: CregisDustRecord,
  resolveUserHref?: (user: { userId: string | number; userNo?: string }) => string | undefined,
): ReactNode {
  if (item.userId == null) return "未分配给用户";
  const userRow: D1UserRow = item.d1User ?? { userId: item.userId };
  const href = resolveUserHref?.(userRow);
  return href
    ? <Link className="rd-link" href={href} prefetch={false}><D1UserText row={userRow} /></Link>
    : <D1UserText row={userRow} />;
}

/**
 * D1「粉尘记录」纯展示视图：所有状态与数据通过 props 传入，事件通过回调传出。
 * 布局、表头分组、单元格与详情抽屉沿用同页 CregisDepositHistory（DT-22）。
 */
export function CregisDustRecordsView({
  status,
  items,
  draft,
  applied,
  filterNotice,
  dateInvalid = false,
  error,
  reloading = null,
  hasMore = false,
  loadingMore = false,
  loadMoreError,
  selectedId,
  resolveUserHref,
  onDraftChange,
  onInvalidDate,
  onApply,
  onClear,
  onRemoveFilter,
  onLoadMore,
  onRetry,
  onRetryMore,
  onRefresh,
  onSelect,
  onOpenExceptions,
}: CregisDustRecordsViewProps) {
  const zone = zoneLabel();
  const busy = status === "loading" || reloading !== null;
  const hasApplied = Boolean(applied.network || applied.from || applied.to);
  const draftChanged = draft.network !== applied.network || draft.from !== applied.from || draft.to !== applied.to;

  const appliedChips = [
    ...(applied.network ? [{ key: "network", label: `网络：${applied.network}`, onRemove: () => onRemoveFilter("network") }] : []),
    ...(applied.from || applied.to ? [{ key: "date", label: dateRangeLabel(applied.from, applied.to, "越南时间"), onRemove: () => onRemoveFilter("date") }] : []),
  ];

  const selectedIndex = selectedId == null ? -1 : items.findIndex((row) => row.observationId === selectedId);
  const selectedRow = selectedIndex >= 0 ? items[selectedIndex] : null;
  const showFooter = status === "ready" && items.length > 0 && (hasMore || Boolean(loadMoreError));

  return (
    <>
      <Panel
        flush
        title="链上粉尘记录"
        sub="按到账先后，新的在前"
        explain="低于 0.01 USDT 的转入自动结案，不入账；也含人工结案。"
        actions={
          <Button
            size="sm"
            variant="ghost"
            icon={<RefreshCw size={14} aria-hidden />}
            loading={reloading === "refresh" || status === "loading"}
            disabled={reloading === "filter"}
            onClick={onRefresh}
          >
            刷新
          </Button>
        }
      >
        <div className="d-panel-filter">
          <FilterBar
            onSubmit={onApply}
            querying={busy}
            onClear={onClear}
            canClear={hasApplied || draftChanged}
            applied={appliedChips}
            result={draftChanged ? "条件未应用" : undefined}
            end={status !== "ready" ? undefined : reloading === "refresh"
              ? `正在刷新，暂显示上次的 ${items.length.toLocaleString("en-US")} 条`
              : `已读 ${items.length.toLocaleString("en-US")} 条`}
            notice={filterNotice}
          >
            <FilterField>
              <Select
                aria-label="网络"
                value={draft.network}
                onChange={(value) => onDraftChange({ network: value as DustRecordNetwork | "" })}
                options={NETWORK_OPTIONS}
              />
            </FilterField>
            <FilterField>
              <span className="scope-inline">
                <span className="scope-inline-name" aria-hidden>到账日期（越南时间）</span>
                <span className="rd-filter-range" role="group" aria-label="到账日期（越南时间，含起止当天）">
                  <Input
                    aria-label="到账日期起"
                    aria-invalid={dateInvalid || undefined}
                    type="date"
                    value={draft.from}
                    onInvalid={onInvalidDate}
                    onChange={(event) => onDraftChange({ from: event.target.value })}
                  />
                  <span aria-hidden>–</span>
                  <Input
                    aria-label="到账日期止"
                    aria-invalid={dateInvalid || undefined}
                    type="date"
                    value={draft.to}
                    onInvalid={onInvalidDate}
                    onChange={(event) => onDraftChange({ to: event.target.value })}
                  />
                </span>
                <Explain label="到账日期的说明" content="按越南时间（UTC+7）算日期，含起止当天。只填开始日期，查这天起的记录；只填结束日期，查到这天为止。" />
              </span>
            </FilterField>
          </FilterBar>
        </div>

        <Table label="链上粉尘记录" aria-busy={busy}>
          <thead>
            <tr>
              <th colSpan={2}>记录与归属</th>
              <th colSpan={2}>网络与金额</th>
              <th colSpan={2} className="d-judge">结果与时间</th>
              <th data-sticky="end" aria-hidden />
            </tr>
            <tr>
              <Th sticky="start">链上记录</Th>
              <Th>收款地址 · 用户</Th>
              <Th>网络</Th>
              <Th align="right">金额（USDT）</Th>
              <Th className="d-judge">结果</Th>
              <Th className="d-judge">到账 · 结案（{zone}）</Th>
              <Th sticky="end" align="right">操作</Th>
            </tr>
          </thead>
          <tbody>
            {status === "loading" ? (
              <TableLoading columns={COLUMNS} rows={4} />
            ) : status === "unavailable" ? (
              <TableMessage columns={COLUMNS} role="status">
                粉尘记录还没开通，暂时查不了（不代表没有粉尘）。还没结案的粉尘在「
                {onOpenExceptions
                  ? <button type="button" className="rd-link rd-link-button" onClick={onOpenExceptions}>异常处理</button>
                  : "异常处理"}
                」。
              </TableMessage>
            ) : status === "error" ? (
              <TableMessage columns={COLUMNS} role="alert" title="粉尘记录加载失败">
                {error || "读取失败，请稍后重试。"} <Button size="sm" onClick={onRetry}>重试</Button>
              </TableMessage>
            ) : items.length === 0 ? (
              <TableMessage columns={COLUMNS} role="status">
                {hasApplied
                  ? <>没有符合条件的粉尘记录。 <Button size="sm" onClick={onClear}>清除筛选</Button></>
                  : "暂无链上粉尘记录。低于 0.01 USDT 的转入结案后会显示在这里。"}
              </TableMessage>
            ) : (
              items.map((item) => {
                const amountText = formatDustAmount(item.rawAmount);
                return (
                  <Tr
                    key={item.observationId}
                    selected={item.observationId === selectedId}
                    onOpen={reloading ? undefined : () => onSelect(item.observationId)}
                  >
                    <Td sticky="start">
                      <Cell
                        mono
                        main={`#${item.observationId}`}
                        sub={<LongValue value={item.txid} kind="hash" label="交易哈希" tip />}
                      />
                    </Td>
                    <Td>
                      <Cell
                        main={<LongValue value={item.address} kind="address" label="收款地址" tip />}
                        sub={dustUserNode(item, resolveUserHref)}
                      />
                    </Td>
                    <Td>
                      <Cell main={item.network} />
                    </Td>
                    <Td align="right">
                      <Cell num full main={catAmount(amountText, "flow")} />
                    </Td>
                    <Td className="d-judge">
                      <Cell main={<StatusTag filled tone="done">{DUST_RESULT_LABEL[item.result]}</StatusTag>} />
                    </Td>
                    <Td className="d-judge">
                      <Cell
                        num
                        main={<ListTime value={item.observedAt} />}
                        sub={<ListTime value={item.closedAt} />}
                      />
                    </Td>
                    <Td sticky="end" align="right">
                      <Button size="sm" variant="ghost" disabled={Boolean(reloading)} onClick={() => onSelect(item.observationId)}>查看详情</Button>
                    </Td>
                  </Tr>
                );
              })
            )}
          </tbody>
        </Table>

        {showFooter && (
          <div className="rd-panel-foot">
            <div className="d1-load-more">
              <Button
                size="sm"
                loading={loadingMore}
                disabled={busy}
                onClick={loadMoreError ? (onRetryMore ?? onLoadMore) : onLoadMore}
              >
                {loadMoreError ? "重试" : "加载更早记录"}
              </Button>
              {loadMoreError && (
                <span className="d1-load-more-error" role="alert">
                  更早的记录加载失败：{loadMoreError}
                </span>
              )}
            </div>
          </div>
        )}
      </Panel>

      <Drawer
        open={Boolean(selectedRow)}
        onClose={() => onSelect(null)}
        title="粉尘记录"
        sub={selectedRow ? `链上记录 #${selectedRow.observationId}` : undefined}
        icon={Inbox}
        tone="role-other"
        nav={selectedRow ? {
          hasPrev: selectedIndex > 0,
          hasNext: selectedIndex >= 0 && selectedIndex < items.length - 1,
          onPrev: () => {
            const prev = items[selectedIndex - 1];
            if (prev) onSelect(prev.observationId);
          },
          onNext: () => {
            const next = items[selectedIndex + 1];
            if (next) onSelect(next.observationId);
          },
          unavailable: reloading ? "正在更新列表" : undefined,
        } : undefined}
      >
        {selectedRow && (
          <>
            <JudgmentPoints
              rows={[
                {
                  label: "下一步",
                  value: "不用处理",
                  reason: DUST_RESULT_EXPLANATION[selectedRow.result],
                },
                {
                  label: "结果",
                  state: "done",
                  value: DUST_RESULT_LABEL[selectedRow.result],
                },
                {
                  label: "金额",
                  icon: Coins,
                  tone: "money",
                  value: `${formatDustAmount(selectedRow.rawAmount)} USDT`,
                },
                {
                  label: "网络",
                  value: selectedRow.network,
                },
              ]}
            />

            <Fold
              inset
              title="归属与地址"
              summary={selectedRow.userId ? "已分配给用户" : "未分配给用户"}
            >
              <KeyValues
                rows={[
                  {
                    key: "user",
                    label: "所属用户",
                    value: dustUserNode(selectedRow, resolveUserHref),
                  },
                  {
                    key: "address",
                    label: "收款地址",
                    value: <LongValue value={selectedRow.address} kind="whole" label="收款地址" />,
                    mono: true,
                  },
                  {
                    key: "fromAddress",
                    label: "发送方地址",
                    value: selectedRow.fromAddress
                      ? <LongValue value={selectedRow.fromAddress} kind="whole" label="发送方地址" />
                      : "没读到",
                    mono: Boolean(selectedRow.fromAddress),
                  },
                ]}
              />
            </Fold>

            <Fold
              inset
              title="链上交易与时间"
              summary={`日志 ${selectedRow.logIndex}`}
            >
              <KeyValues
                rows={[
                  {
                    key: "txid",
                    label: "交易哈希",
                    value: <LongValue value={selectedRow.txid} kind="whole" label="交易哈希" />,
                    mono: true,
                  },
                  {
                    key: "logIndex",
                    label: "日志序号",
                    value: selectedRow.logIndex,
                  },
                  {
                    key: "observedAt",
                    label: `到账（${zone}）`,
                    value: formatBusinessTimeCompact(selectedRow.observedAt, "—"),
                  },
                  {
                    key: "closedAt",
                    label: `结案（${zone}）`,
                    value: formatBusinessTimeCompact(selectedRow.closedAt, "—"),
                  },
                ]}
              />
            </Fold>
          </>
        )}
      </Drawer>
    </>
  );
}

function readDustFilter(readParam: (name: string) => string | null): DustRecordsFilter {
  const savedNetwork = readParam("dustNetwork");
  const network = FUNDS_NETWORKS.find(value => value === savedNetwork) ?? "";
  const from = readParam("dustFrom") ?? "";
  const to = readParam("dustTo") ?? "";
  const filter: DustRecordsFilter = { network, from: isBusinessDay(from) ? from : "", to: isBusinessDay(to) ? to : "" };
  return filter.from && filter.to && filter.from > filter.to ? { ...EMPTY_DUST_FILTER, network } : filter;
}

type DustReadState = {
  status: CregisDustRecordsViewProps["status"] | "denied";
  items: CregisDustRecord[];
  nextCursor?: string | null;
  refreshing?: boolean;
  loadingMore?: boolean;
  error?: string;
  loadMoreError?: string;
};

const INITIAL_READ: DustReadState = { status: "loading", items: [] };

export function CregisDustRecords({
  reloadKey,
  writeKey,
  onOpenExceptions,
}: {
  reloadKey?: number;
  writeKey: number;
  onOpenExceptions: () => void;
}) {
  const userHref = useD1UserDetailHref();
  const { readParam } = useD1Params();
  const [applied, setApplied] = useState(() => readDustFilter(readParam));
  const [draft, setDraft] = useState(applied);
  const [filterNotice, setFilterNotice] = useState<string>();
  const [dateInvalid, setDateInvalid] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [read, setRead] = useState(INITIAL_READ);
  const requestId = useRef(0);
  const dustRead = usePageRead();

  const load = useCallback(async (cursor: string | null = null, readback = false) => {
    const current = ++requestId.current;
    setRead(previous => {
      if (previous.status !== "ready") return INITIAL_READ;
      return { ...previous, refreshing: cursor === null, loadingMore: cursor !== null, loadMoreError: undefined };
    });
    try {
      const page = await fetchD1CregisDustRecords(applied, cursor, dustRead.start(readback));
      if (current !== requestId.current) return;
      setRead(previous => {
        const items = new Map((cursor === null ? [] : previous.items).map(row => [row.observationId, row]));
        for (const row of page.items) {
          if (!items.has(row.observationId)) items.set(row.observationId, row);
        }
        return { status: "ready", items: [...items.values()], nextCursor: page.nextCursor };
      });
      if (cursor === null) setSelectedId(id => page.items.some(row => row.observationId === id) ? id : null);
    } catch (failure) {
      if (current !== requestId.current) return;
      if (failure instanceof DRequestError && (failure.status === 401 || failure.status === 403)) {
        setSelectedId(null);
        setRead({ status: "denied", items: [] });
        if (failure.status === 403) announcePermissionDenied();
        return;
      }
      const error = displayAdminReadError(failure);
      if (cursor !== null) {
        setRead(previous => ({ ...previous, loadingMore: false, loadMoreError: error }));
        return;
      }
      setSelectedId(null);
      const unavailable = failure instanceof DRequestError && failure.status === 404 && failure.code === 404
        && (failure.reasonCode === "FINANCE_ROUTE_NOT_FOUND" || failure.reasonCode === "RESOURCE_NOT_FOUND");
      setRead(unavailable ? { status: "unavailable", items: [] } : { status: "error", items: [], error });
    }
  }, [applied, dustRead]);

  useEffect(() => {
    writeParams({ dustNetwork: applied.network, dustFrom: applied.from, dustTo: applied.to });
  }, [applied]);

  const lastWrite = useRef(writeKey);
  useEffect(() => {
    void load(null, lastWrite.current !== writeKey);
    lastWrite.current = writeKey;
    return () => { requestId.current++; dustRead.cancel(); };
  }, [load, reloadKey, writeKey, dustRead]);

  function apply(next: DustRecordsFilter) {
    if (next.network === applied.network && next.from === applied.from && next.to === applied.to) {
      void load();
      return;
    }
    // ST-32 换条件先清旧行，同条件刷新才保留。
    requestId.current++;
    setRead(INITIAL_READ);
    setSelectedId(null);
    setApplied(next);
  }

  const handleDraftChange = useCallback((patch: Partial<DustRecordsFilter>) => {
    setDraft((current) => ({ ...current, ...patch }));
    if ("from" in patch || "to" in patch) {
      setDateInvalid(false);
      setFilterNotice(undefined);
    }
  }, []);

  const handleInvalidDate = useCallback((event: FormEvent<HTMLInputElement>) => {
    if (!event.currentTarget.validity.badInput) return;
    event.preventDefault();
    setDateInvalid(true);
    setFilterNotice("到账日期没填完整。这次没有查询。");
  }, []);

  function handleApply() {
    const problem = validateDustFilter(draft, read.items.length > 0);
    if (problem) {
      setDateInvalid(true);
      setFilterNotice(problem);
      return;
    }
    setDateInvalid(false);
    setFilterNotice(undefined);
    apply(draft);
  }

  function handleClear() {
    setDateInvalid(false);
    setFilterNotice(undefined);
    setDraft(EMPTY_DUST_FILTER);
    apply(EMPTY_DUST_FILTER);
  }

  function handleRemoveFilter(key: "network" | "date") {
    const patch: Partial<DustRecordsFilter> = key === "network" ? { network: "" } : { from: "", to: "" };
    setDraft((current) => ({ ...current, ...patch }));
    apply({ ...applied, ...patch });
    if (key === "date") {
      setDateInvalid(false);
      setFilterNotice(undefined);
    }
  }

  // ST-39 无权时收起整个区块，外壳负责权限重读和会话失效。
  if (read.status === "denied") return null;
  const refresh = () => void load();
  const loadMore = () => {
    if (read.nextCursor && !read.loadingMore && !read.refreshing) void load(read.nextCursor);
  };
  return (
    <CregisDustRecordsView
      status={read.status}
      items={read.items}
      error={read.error}
      reloading={read.refreshing ? "refresh" : null}
      hasMore={Boolean(read.nextCursor)}
      loadingMore={read.loadingMore}
      loadMoreError={read.loadMoreError}
      draft={draft}
      applied={applied}
      filterNotice={filterNotice}
      dateInvalid={dateInvalid}
      selectedId={selectedId}
      resolveUserHref={userHref}
      onDraftChange={handleDraftChange}
      onInvalidDate={handleInvalidDate}
      onApply={handleApply}
      onClear={handleClear}
      onRemoveFilter={handleRemoveFilter}
      onLoadMore={loadMore}
      onRetryMore={loadMore}
      onRetry={refresh}
      onRefresh={refresh}
      onSelect={setSelectedId}
      onOpenExceptions={onOpenExceptions}
    />
  );
}
