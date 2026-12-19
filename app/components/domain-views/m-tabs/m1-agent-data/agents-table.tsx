"use client";

import { useMemo } from "react";
import { ArrowDown, ArrowUp, ChevronRight, MessageSquare } from "lucide-react";
import { AdminIdentityInline, Button, Table, Td, Th, Tr, type TableColumns } from "@/app/components/rd";
import { fmtNum } from "@/lib/format";
import {
  agentIdentity,
  agentText,
  avatarInitial,
  formatCountText,
  formatMoneyDisplay,
  groupColorSlot,
  useM1TableColumns,
  type M1TableColumnDef,
} from "./format";
import type {
  M1AgentDataCapabilities,
  M1AgentRow,
  M1AgentSortField,
  M1MeasuredCount,
  M1MeasuredMoney,
  M1SortDirection,
} from "./types";

const AGENT_COL_WEIGHTS: Readonly<Record<string, number>> = {
  agent: 236,
  group: 118,
  bound: 72,
  active: 160,
  todo: 87,
  firstConfirmed: 70,
  devices: 52,
  balance: 106,
  cumulativeDeposit: 92,
  cumulativeDevicePurchase: 92,
  completedWithdraw: 92,
  dedicatedQualified: 84,
  action: 118,
};

const AGENT_MIN_WIDTH_PX = 288;
const AGENT_BASE_TOTAL = 932;
const AGENT_SINGLE_EXTRA_TOTAL = 1024;
const AGENT_BASE_TABLE_PX = 1138;

export function useAgentsTableColumns(
  tableId: string,
  capabilities?: M1AgentDataCapabilities,
  temporaryVisible?: readonly string[],
): TableColumns {
  const todoOn = Boolean(capabilities?.agentTodo);

  const defs = useMemo<readonly M1TableColumnDef[]>(() => {
    const list: M1TableColumnDef[] = [
      { key: "agent", label: "客服", locked: "第一列不能关" },
      { key: "group", label: "组", locked: "组列不能关" },
      { key: "bound", label: "当前客户", locked: "当前客户列不能关" },
      { key: "active", label: "30 天活跃", locked: "活跃列不能关" },
    ];
    if (todoOn) {
      list.push({ key: "todo", label: "待回复", locked: "待回复列不能关" });
    }
    list.push(
      { key: "firstConfirmed", label: "已首充、未首充", group: "客户", defaultVisible: true },
      { key: "devices", label: "客户设备", group: "客户", defaultVisible: true },
    );
    if (!todoOn) {
      list.push({ key: "todo", label: "待回复、待维护", group: "客户", unavailable: "暂未开放" });
    }
    list.push(
      { key: "balance", label: "客户余额", locked: "客户余额列不能关" },
      { key: "cumulativeDeposit", label: "客户累计充值", group: "资金", defaultVisible: false },
      { key: "cumulativeDevicePurchase", label: "客户累计购机", group: "资金", defaultVisible: false },
      { key: "completedWithdraw", label: "成功提现金额", group: "资金", defaultVisible: false },
      { key: "dedicatedQualified", label: "专属客服资格", group: "账号", defaultVisible: false },
      { key: "action", label: "操作", locked: "操作列不能关" },
    );
    return list;
  }, [todoOn]);

  return useM1TableColumns(tableId, defs, temporaryVisible);
}

export const AGENTS_COLUMN_GROUP_HINTS: Readonly<Record<string, string>> = {
  资金: "按余额币种",
};

function SortBadge({ direction, label }: { direction: M1SortDirection; label: string }) {
  return (
    <span className="m1d-sort-dir" title="当前按这一列排序" aria-label={label}>
      {direction === "ASC" ? (
        <ArrowUp size={11} strokeWidth={2.2} aria-hidden />
      ) : (
        <ArrowDown size={11} strokeWidth={2.2} aria-hidden />
      )}
    </span>
  );
}

function renderClickableCount(
  metric: M1MeasuredCount | undefined,
  ariaPrefix: string,
  options: {
    big?: boolean;
    sub?: boolean;
    onClick?: () => void;
  } = {},
) {
  if (!metric) {
    return (
      <span className="m1d-dash" title="暂时无法确认" aria-label={`${ariaPrefix} 暂时无法确认`}>
        —
      </span>
    );
  }
  const d = formatCountText(metric);
  if (!d.isExact && !d.isPartial) {
    return (
      <span className="m1d-dash" title={d.reason} aria-label={`${ariaPrefix} ${d.reason ?? "暂时无法确认"}`}>
        {d.text}
      </span>
    );
  }
  if (d.isExact && d.isZero) {
    return (
      <span className="m1d-zero" data-big={options.big ? "" : undefined}>
        0
      </span>
    );
  }
  const prefix = d.isPartial ? (
    <span className="m1d-yh" title={d.reason}>
      已数到
    </span>
  ) : null;
  if (options.onClick) {
    return (
      <span>
        {prefix}
        <button
          type="button"
          className="m1d-num-btn"
          data-big={options.big ? "" : undefined}
          data-sub={options.sub ? "" : undefined}
          aria-label={`${ariaPrefix} ${d.isPartial ? "已数到 " : ""}${d.text}，查看名单`}
          onClick={options.onClick}
        >
          {d.text}
        </button>
      </span>
    );
  }
  return (
    <span>
      {prefix}
      <span className="m1d-val">{d.text}</span>
    </span>
  );
}

function renderPlainCount(metric: M1MeasuredCount | undefined, ariaPrefix: string) {
  if (!metric) {
    return (
      <span className="m1d-dash" title="暂时无法确认" aria-label={`${ariaPrefix} 暂时无法确认`}>
        —
      </span>
    );
  }
  const d = formatCountText(metric);
  if (!d.isExact && !d.isPartial) {
    return (
      <span className="m1d-dash" title={d.reason} aria-label={`${ariaPrefix} ${d.reason ?? "暂时无法确认"}`}>
        {d.text}
      </span>
    );
  }
  if (d.isExact && d.isZero) {
    return <span className="m1d-zero">0</span>;
  }
  return (
    <span>
      {d.isPartial && (
        <span className="m1d-yh" title={d.reason}>
          已数到
        </span>
      )}
      <span className="m1d-val">{d.text}</span>
    </span>
  );
}

function renderMoneyCell(
  money: M1MeasuredMoney | undefined,
  currency: string,
  options: { tone?: "gold" | "teal"; onClick?: () => void; label: string },
) {
  if (!money) {
    return (
      <span className="m1d-dash" title="资料未同步" aria-label={`${options.label} 资料未同步`}>
        —
      </span>
    );
  }
  const d = formatMoneyDisplay(money);
  const unit = money.currency ?? currency;
  if (!d.isExact && !d.isPartial) {
    const reason = d.reason ?? "资料未同步";
    return (
      <span className="m1d-dash" title={reason} aria-label={`${options.label} ${reason}`}>
        {d.text}
      </span>
    );
  }
  const fullTip = d.isPartial
    ? `还有客户的${options.label}没核完，已核 ${d.text} ${unit}`
    : `${d.text} ${unit}`;

  if (options.onClick) {
    return (
      <span>
        {d.isPartial && (
          <span className="m1d-yh" title={fullTip}>
            已核
          </span>
        )}
        <button
          type="button"
          className="m1d-num-btn"
          data-gold={options.tone === "gold" && !d.isZero ? "" : undefined}
          data-teal={options.tone === "teal" && !d.isZero ? "" : undefined}
          data-zero={d.isZero ? "" : undefined}
          title={fullTip}
          aria-label={`${options.label} ${d.isPartial ? "已核 " : ""}${d.text} ${unit}，查看明细`}
          onClick={options.onClick}
        >
          {d.text}
        </button>
      </span>
    );
  }

  if (d.isZero) {
    return <span className="m1d-zero">0</span>;
  }
  const toneClass = options.tone === "gold" ? "m1d-val m1d-gold" : options.tone === "teal" ? "m1d-val m1d-teal" : "m1d-val";
  return (
    <span title={fullTip}>
      {d.isPartial && <span className="m1d-yh">已核</span>}
      <span className={toneClass}>{d.text}</span>
    </span>
  );
}

export function M1AgentsTable({
  rows,
  columns,
  currency,
  capabilities,
  sortField,
  sortDirection,
  loading,
  onOpenAgentCustomers,
  onOpenAgentTodo,
  onOpenAgentDevices,
  onOpenAgentFinance,
  onOpenAgentLeaderboard,
}: {
  rows: readonly M1AgentRow[];
  columns: TableColumns;
  currency: string;
  capabilities?: M1AgentDataCapabilities;
  sortField: M1AgentSortField;
  sortDirection: M1SortDirection;
  loading?: boolean;
  onOpenAgentCustomers?: (
    row: M1AgentRow,
    preset?: "all" | "active30d" | "firstConfirmed" | "unconfirmed",
  ) => void;
  onOpenAgentTodo?: (row: M1AgentRow, reason: "waitingReply" | "dueFollowup") => void;
  onOpenAgentDevices?: (row: M1AgentRow) => void;
  onOpenAgentFinance?: (row: M1AgentRow, focus?: "balance" | "deposit") => void;
  onOpenAgentLeaderboard?: (row: M1AgentRow) => void;
}) {
  const showTodo = Boolean(capabilities?.agentTodo) && columns.isVisible("todo");
  const showFirst = columns.isVisible("firstConfirmed");
  const showDevices = columns.isVisible("devices");
  const showDeposit = columns.isVisible("cumulativeDeposit");
  const showPurchase = columns.isVisible("cumulativeDevicePurchase");
  const showWithdraw = columns.isVisible("completedWithdraw");
  const showQualified = columns.isVisible("dedicatedQualified");

  const visibleKeys = useMemo(() => {
    const keys = ["agent", "group", "bound", "active"];
    if (showTodo) keys.push("todo");
    if (showFirst) keys.push("firstConfirmed");
    if (showDevices) keys.push("devices");
    keys.push("balance");
    if (showDeposit) keys.push("cumulativeDeposit");
    if (showPurchase) keys.push("cumulativeDevicePurchase");
    if (showWithdraw) keys.push("completedWithdraw");
    if (showQualified) keys.push("dedicatedQualified");
    keys.push("action");
    return keys;
  }, [showTodo, showFirst, showDevices, showDeposit, showPurchase, showWithdraw, showQualified]);

  const { widthMap, tableMinWidth } = useMemo(() => {
    const total = visibleKeys.reduce((acc, k) => acc + (AGENT_COL_WEIGHTS[k] ?? 90), 0);
    const out: Record<string, string | undefined> = {};
    const enforceAgentMin = total > AGENT_BASE_TOTAL && visibleKeys.includes("agent") && visibleKeys.includes("active");
    for (const k of visibleKeys) {
      if (enforceAgentMin && k === "agent") {
        out[k] = `${AGENT_MIN_WIDTH_PX}px`;
      } else if (enforceAgentMin && k === "active") {
        out[k] = undefined;
      } else {
        out[k] = `${(((AGENT_COL_WEIGHTS[k] ?? 90) / total) * 100).toFixed(2)}%`;
      }
    }
    const minW =
      total > AGENT_SINGLE_EXTRA_TOTAL + 6
        ? Math.round((total / AGENT_SINGLE_EXTRA_TOTAL) * AGENT_BASE_TABLE_PX)
        : undefined;
    return { widthMap: out, tableMinWidth: minW };
  }, [visibleKeys]);

  const maxBound = useMemo(() => {
    let max = 0;
    for (const row of rows) {
      if (row.boundCustomers.status === "EXACT" && typeof row.boundCustomers.value === "number") {
        if (row.boundCustomers.value > max) max = row.boundCustomers.value;
      }
    }
    return max;
  }, [rows]);

  const hasAnyUnknownActivity = useMemo(
    () =>
      rows.some(
        (row) =>
          row.unknown30d &&
          typeof row.unknown30d.value === "number" &&
          row.unknown30d.value > 0,
      ),
    [rows],
  );

  const dirLabel = sortDirection === "ASC" ? "从少到多" : "从多到少";

  return (
    <div className="m1d-table-wrap">
      <Table
        label="客服经营数据"
        className="m1d-table"
        style={tableMinWidth ? { minWidth: tableMinWidth } : undefined}
      >
        <thead>
          <Tr>
            <Th sticky="start" style={{ width: widthMap.agent }}>
              <div className="m1d-th2">
                <span className="m1d-th2-main">客服</span>
                <span className="m1d-th2-sub">登录名</span>
              </div>
            </Th>
            <Th style={{ width: widthMap.group }}>
              <div className="m1d-th2">
                <span className="m1d-th2-main">组</span>
                <span className="m1d-th2-sub">账号状态</span>
              </div>
            </Th>
            <Th align="right" style={{ width: widthMap.bound }}>
              <div className="m1d-th2">
                <span className="m1d-th2-main">
                  当前客户
                  {sortField === "BOUND_CUSTOMER_COUNT" && (
                    <SortBadge direction={sortDirection} label={dirLabel} />
                  )}
                </span>
                <span className="m1d-th2-sub">本月新增</span>
              </div>
            </Th>
            <Th style={widthMap.active ? { width: widthMap.active } : undefined} className="m1d-th-active">
              <div className="m1d-th2">
                <span className="m1d-th2-main">
                  30 天活跃
                  {sortField === "ACTIVE_CUSTOMER_COUNT" && (
                    <SortBadge direction={sortDirection} label={dirLabel} />
                  )}
                </span>
                <span className="m1d-th2-sub" title="条越长客户越多">
                  <span className="m1d-th2-legend">
                    <i className="m1d-sq" data-kind="active" aria-hidden />
                    活跃
                  </span>
                  <span className="m1d-th2-legend">
                    <i className="m1d-sq" data-kind="inactive" aria-hidden />
                    未活跃
                  </span>
                  {hasAnyUnknownActivity && (
                    <span className="m1d-th2-legend">
                      <i className="m1d-sq" data-kind="unknown" aria-hidden />
                      未知
                    </span>
                  )}
                  <span className="m1d-th2-hint">条越长客户越多</span>
                </span>
              </div>
            </Th>
            {showTodo && (
              <Th style={{ width: widthMap.todo }}>
                <div className="m1d-th2">
                  <span className="m1d-th2-main">
                    待回复
                    {sortField === "WAITING_REPLY_COUNT" && (
                      <SortBadge direction={sortDirection} label={dirLabel} />
                    )}
                  </span>
                  <span className="m1d-th2-sub">
                    待维护
                    {sortField === "DUE_COUNT" && (
                      <SortBadge direction={sortDirection} label={dirLabel} />
                    )}
                  </span>
                </div>
              </Th>
            )}
            {showFirst && (
              <Th align="right" style={{ width: widthMap.firstConfirmed }}>
                <div className="m1d-th2">
                  <span className="m1d-th2-main">
                    已首充
                    {sortField === "FIRST_CONFIRMED_CUSTOMER_COUNT" && (
                      <SortBadge direction={sortDirection} label={dirLabel} />
                    )}
                  </span>
                  <span className="m1d-th2-sub">未首充</span>
                </div>
              </Th>
            )}
            {showDevices && (
              <Th align="right" style={{ width: widthMap.devices }}>
                <div className="m1d-th2">
                  <span className="m1d-th2-main">
                    设备
                    {sortField === "DEVICE_COUNT" && (
                      <SortBadge direction={sortDirection} label={dirLabel} />
                    )}
                  </span>
                  <span className="m1d-th2-sub">台</span>
                </div>
              </Th>
            )}
            <Th align="right" style={{ width: widthMap.balance }}>
              <div className="m1d-th2">
                <span className="m1d-th2-main">客户余额</span>
                <span className="m1d-th2-sub">提现中 · {currency}</span>
              </div>
            </Th>
            {showDeposit && (
              <Th align="right" style={{ width: widthMap.cumulativeDeposit }}>
                <div className="m1d-th2">
                  <span className="m1d-th2-main">
                    累计充值
                    {sortField === "PERSONAL_DEPOSIT" && (
                      <SortBadge direction={sortDirection} label={dirLabel} />
                    )}
                  </span>
                  <span className="m1d-th2-sub">{currency}</span>
                </div>
              </Th>
            )}
            {showPurchase && (
              <Th align="right" style={{ width: widthMap.cumulativeDevicePurchase }}>
                <div className="m1d-th2">
                  <span className="m1d-th2-main">累计购机</span>
                  <span className="m1d-th2-sub">{currency}</span>
                </div>
              </Th>
            )}
            {showWithdraw && (
              <Th align="right" style={{ width: widthMap.completedWithdraw }}>
                <div className="m1d-th2">
                  <span className="m1d-th2-main">成功提现</span>
                  <span className="m1d-th2-sub">{currency}</span>
                </div>
              </Th>
            )}
            {showQualified && (
              <Th style={{ width: widthMap.dedicatedQualified }}>
                <div className="m1d-th2">
                  <span className="m1d-th2-main">专属客服资格</span>
                  <span className="m1d-th2-sub">&nbsp;</span>
                </div>
              </Th>
            )}
            <Th sticky="end" style={{ width: widthMap.action }}>
              <div className="m1d-th2">
                <span className="m1d-th2-main">操作</span>
                <span className="m1d-th2-sub">&nbsp;</span>
              </div>
            </Th>
          </Tr>
        </thead>
        <tbody>
          {loading && rows.length === 0
            ? Array.from({ length: 8 }, (_, idx) => (
                <Tr key={`sk-${idx}`} aria-hidden>
                  {visibleKeys.map((key) => (
                    <Td key={key}>
                      <span
                        className="m1d-sk"
                        style={{ width: key === "active" ? "76%" : key === "agent" ? "82%" : "56%" }}
                      />
                    </Td>
                  ))}
                </Tr>
              ))
            : rows.map((row) => {
                const slot = groupColorSlot(row.groupId);
                const isOff = row.accountStatus === "DISABLED";
                const nameTitle = agentText(row, true);
                const identity = agentIdentity(row);

                const boundInfo = formatCountText(row.boundCustomers);
                const boundExact =
                  row.boundCustomers.status === "EXACT" && typeof row.boundCustomers.value === "number"
                    ? row.boundCustomers.value
                    : null;
                const boundZero = boundExact === 0;

                // 30 天活跃条校验：仅当活跃 + 未活跃 + 未知 严格等于当前客户总数且总数 > 0 时才画条
                const actExact =
                  row.active30d.status === "EXACT" && typeof row.active30d.value === "number"
                    ? row.active30d.value
                    : null;
                const inactExact =
                  row.inactive30d.status === "EXACT" && typeof row.inactive30d.value === "number"
                    ? row.inactive30d.value
                    : null;
                const unkExact =
                  row.unknown30d === undefined
                    ? 0
                    : row.unknown30d.status === "EXACT" && typeof row.unknown30d.value === "number"
                      ? row.unknown30d.value
                      : null;
                const canDrawBar =
                  boundExact !== null &&
                  boundExact > 0 &&
                  maxBound > 0 &&
                  actExact !== null &&
                  inactExact !== null &&
                  unkExact !== null &&
                  actExact >= 0 &&
                  inactExact >= 0 &&
                  unkExact >= 0 &&
                  actExact + inactExact + unkExact === boundExact;

                const barWidthPct = canDrawBar
                  ? Math.min(100, Math.max(8, (boundExact / maxBound) * 100))
                  : 0;

                const showUnknownLegend =
                  row.unknown30d !== undefined &&
                  ((row.unknown30d.status === "EXACT" && (row.unknown30d.value ?? 0) > 0) ||
                    (row.unknown30d.status === "PARTIAL" && (row.unknown30d.value ?? 0) > 0));

                const monthInfo = formatCountText(row.monthlyNewCustomers);
                const waitInfo = row.waitingReply ? formatCountText(row.waitingReply) : null;

                return (
                  <Tr key={String(row.adminId)}>
                    <Td sticky="start">
                      <div className="m1d-who">
                        <span
                          className="m1d-av"
                          data-group-slot={!isOff && slot ? String(slot) : undefined}
                          data-state={isOff ? "off" : undefined}
                          aria-hidden
                        >
                          {avatarInitial(row.name)}
                        </span>
                        <div className="m1d-two">
                          {onOpenAgentCustomers ? (
                            <button
                              type="button"
                              className="m1d-name-btn"
                              title={nameTitle}
                              onClick={() => onOpenAgentCustomers(row, "all")}
                            >
                              <AdminIdentityInline identity={identity} fallback={row.name} clip compact showTitle={false} />
                            </button>
                          ) : (
                            <span className="m1d-strong" title={nameTitle}>
                              <AdminIdentityInline identity={identity} fallback={row.name} clip compact showTitle={false} />
                            </span>
                          )}
                          {identity.account.trim() !== row.name.trim() && (
                            // 没花名时登录名写全，放不下就换行（PRD 花名 4.1）。
                            <span className="m1d-sub m1d-mono">
                              <span className={row.nickname ? "m1d-el" : "m1d-account-full"}>{identity.account}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </Td>

                    <Td>
                      <div className="m1d-two">
                        <span className="m1d-ln1">
                          <i className="m1d-gdot" data-group-slot={slot ? String(slot) : undefined} aria-hidden />
                          <span className={row.groupName ? "m1d-el" : "m1d-ink3 m1d-el"}>
                            {row.groupName ?? "待分组"}
                          </span>
                          {row.needsHandover && (
                            <span className="m1d-tag" data-tone="warn" data-size="xs">
                              待交接
                            </span>
                          )}
                        </span>
                        <span className="m1d-sub">
                          <i
                            className="m1d-dot"
                            data-state={
                              row.accountStatus === "ACTIVE"
                                ? "on"
                                : row.accountStatus === "DISABLED"
                                  ? "off"
                                  : "unknown"
                            }
                            aria-hidden
                          />
                          <span>
                            {row.accountStatus === "ACTIVE"
                              ? row.isSupervisor
                                ? "已启用 · 兼主管"
                                : "已启用"
                              : row.accountStatus === "DISABLED"
                                ? "已停用"
                                : "状态未知"}
                          </span>
                        </span>
                      </div>
                    </Td>

                    <Td align="right">
                      <div className="m1d-two">
                        {renderClickableCount(row.boundCustomers, "当前客户", {
                          big: true,
                          onClick: onOpenAgentCustomers ? () => onOpenAgentCustomers(row, "all") : undefined,
                        })}
                        <span className="m1d-sub">
                          {monthInfo.isExact ? (
                            monthInfo.isZero ? (
                              <span className="m1d-zero">+0</span>
                            ) : (
                              <span className="m1d-up">+{monthInfo.text}</span>
                            )
                          ) : monthInfo.isPartial ? (
                            <span title={monthInfo.reason}>
                              <span className="m1d-yh">已数到</span>
                              <span className="m1d-up">+{monthInfo.text}</span>
                            </span>
                          ) : (
                            <span
                              className="m1d-dash"
                              title={monthInfo.reason ?? "本月新增暂时无法确认"}
                              aria-label={`本月新增 ${monthInfo.reason ?? "暂时无法确认"}`}
                            >
                              {monthInfo.text}
                            </span>
                          )}
                        </span>
                      </div>
                    </Td>

                    <Td>
                      {boundZero ? (
                        <div className="m1d-wb">
                          <span className="m1d-wnone">名下还没有客户</span>
                        </div>
                      ) : (
                        <div className="m1d-wb">
                          {canDrawBar && (
                            <div
                              className="m1d-wtrack"
                              role="img"
                              aria-label={
                                unkExact > 0
                                  ? `活跃 ${fmtNum(actExact)} 位，未活跃 ${fmtNum(inactExact)} 位，未知 ${fmtNum(unkExact)} 位`
                                  : `活跃 ${fmtNum(actExact)} 位，未活跃 ${fmtNum(inactExact)} 位`
                              }
                              style={{ width: `${barWidthPct.toFixed(1)}%` }}
                            >
                              {actExact > 0 && (
                                <i className="m1d-wseg" data-kind="active" style={{ flex: `${actExact} 1 0` }} />
                              )}
                              {inactExact > 0 && (
                                <i className="m1d-wseg" data-kind="inactive" style={{ flex: `${inactExact} 1 0` }} />
                              )}
                              {unkExact > 0 && (
                                <i className="m1d-wseg" data-kind="unknown" style={{ flex: `${unkExact} 1 0` }} />
                              )}
                            </div>
                          )}
                          <div className="m1d-wlegend">
                            <span>
                              活跃
                              <span className="m1d-wlegend-val">
                                {renderClickableCount(row.active30d, "30 天活跃", {
                                  onClick: onOpenAgentCustomers
                                    ? () => onOpenAgentCustomers(row, "active30d")
                                    : undefined,
                                })}
                              </span>
                            </span>
                            <span>
                              未活跃
                              <span className="m1d-wlegend-val">
                                {renderPlainCount(row.inactive30d, "未活跃")}
                              </span>
                            </span>
                            {showUnknownLegend && (
                              <span>
                                未知
                                <span className="m1d-wlegend-val">
                                  {renderPlainCount(row.unknown30d, "活跃状态未知")}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </Td>

                    {showTodo && (
                      <Td>
                        <div className="m1d-todo-cell">
                          {waitInfo && waitInfo.isExact && !waitInfo.isZero ? (
                            <button
                              type="button"
                              className="m1d-wait-btn"
                              aria-label={`待回复 ${waitInfo.text} 位，查看名单`}
                              onClick={() => onOpenAgentTodo?.(row, "waitingReply")}
                            >
                              <MessageSquare size={12} strokeWidth={2} aria-hidden />
                              {waitInfo.text}
                            </button>
                          ) : waitInfo && waitInfo.isExact && waitInfo.isZero ? (
                            <span className="m1d-zero">0</span>
                          ) : (
                            renderClickableCount(row.waitingReply, "待回复", {
                              onClick: onOpenAgentTodo ? () => onOpenAgentTodo(row, "waitingReply") : undefined,
                            })
                          )}
                          <span className="m1d-sub">
                            {renderClickableCount(row.dueFollowup, "待维护", {
                              onClick: onOpenAgentTodo ? () => onOpenAgentTodo(row, "dueFollowup") : undefined,
                            })}
                          </span>
                        </div>
                      </Td>
                    )}

                    {showFirst && (
                      <Td align="right">
                        <div className="m1d-two">
                          {renderClickableCount(row.firstConfirmed, "已首充", {
                            onClick: onOpenAgentCustomers
                              ? () => onOpenAgentCustomers(row, "firstConfirmed")
                              : undefined,
                          })}
                          <span className="m1d-sub">
                            {renderClickableCount(row.unconfirmed, "未首充", {
                              sub: true,
                              onClick: onOpenAgentCustomers
                                ? () => onOpenAgentCustomers(row, "unconfirmed")
                                : undefined,
                            })}
                          </span>
                        </div>
                      </Td>
                    )}

                    {showDevices && (
                      <Td align="right">
                        {renderClickableCount(row.deviceCount, "客户设备", {
                          onClick: onOpenAgentDevices ? () => onOpenAgentDevices(row) : undefined,
                        })}
                      </Td>
                    )}

                    <Td align="right">
                      <div className="m1d-two">
                        {renderMoneyCell(row.customerBalance, currency, {
                          tone: "gold",
                          label: "客户余额",
                          onClick: onOpenAgentFinance ? () => onOpenAgentFinance(row, "balance") : undefined,
                        })}
                        <span className="m1d-sub">
                          {renderMoneyCell(row.withdrawingAmount, currency, {
                            tone: "teal",
                            label: "提现中金额",
                          })}
                        </span>
                      </div>
                    </Td>

                    {showDeposit && (
                      <Td align="right">
                        {renderMoneyCell(row.cumulativeDeposit, currency, {
                          tone: "teal",
                          label: "客户累计充值",
                          onClick: onOpenAgentFinance ? () => onOpenAgentFinance(row, "deposit") : undefined,
                        })}
                      </Td>
                    )}

                    {showPurchase && (
                      <Td align="right">
                        {renderMoneyCell(row.cumulativeDevicePurchase, currency, {
                          tone: "teal",
                          label: "客户累计购机",
                        })}
                      </Td>
                    )}

                    {showWithdraw && (
                      <Td align="right">
                        {renderMoneyCell(row.completedWithdraw, currency, {
                          tone: "teal",
                          label: "成功提现金额",
                        })}
                      </Td>
                    )}

                    {showQualified && (
                      <Td>
                        {row.isDedicatedQualified === true ? (
                          <span className="m1d-val">有资格</span>
                        ) : row.isDedicatedQualified === false ? (
                          <span className="m1d-ink3">无资格</span>
                        ) : (
                          <span className="m1d-dash" title="暂时无法确认">
                            —
                          </span>
                        )}
                      </Td>
                    )}

                    <Td sticky="end">
                      <div className="m1d-ops">
                        {row.canOpenLeaderboard !== false && onOpenAgentLeaderboard && (
                          <button
                            type="button"
                            className="m1d-link-btn"
                            aria-label={`到业绩榜看${agentText(row)}的业绩`}
                            onClick={() => onOpenAgentLeaderboard(row)}
                          >
                            看业绩
                            <ChevronRight size={12} strokeWidth={1.9} aria-hidden />
                          </button>
                        )}
                        <Button
                          size="sm"
                          aria-label={`看${agentText(row)}的客户`}
                          stableReason
                          disabledReason={
                            boundZero
                              ? "名下还没有客户"
                              : !boundInfo.isExact && !boundInfo.isPartial && boundInfo.text === "无权限"
                                ? "无查看权限"
                                : undefined
                          }
                          onClick={() => onOpenAgentCustomers?.(row, "all")}
                        >
                          看客户
                        </Button>
                      </div>
                    </Td>
                  </Tr>
                );
              })}
        </tbody>
      </Table>
    </div>
  );
}
