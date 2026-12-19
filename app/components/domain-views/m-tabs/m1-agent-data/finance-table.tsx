"use client";

import { useMemo } from "react";
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowUp,
  ArrowUpRight,
  Receipt,
  RotateCcw,
  ShoppingCart,
} from "lucide-react";
import { AdminIdentityInline, Button, ListTime, Table, Td, Th, Tr, type TableColumns } from "@/app/components/rd";
import {
  agentIdentity,
  agentText,
  avatarInitial,
  FINANCE_KIND_META,
  formatMoneyDisplay,
  groupColorSlot,
  useM1TableColumns,
  type M1TableColumnDef,
} from "./format";
import type {
  M1AgentDataCapabilities,
  M1FinanceBasis,
  M1FinanceRow,
  M1FinanceSortField,
  M1SortDirection,
} from "./types";

const FINANCE_COL_WEIGHTS_ENRICHED: Readonly<Record<string, number>> = {
  customer: 164,
  owner: 260,
  kind: 143,
  amount: 105,
  productOrder: 158,
  time: 95,
  action: 100,
};

const FINANCE_COL_WEIGHTS_BASIC: Readonly<Record<string, number>> = {
  customer: 210,
  kind: 152,
  amount: 143,
  productOrder: 248,
  time: 124,
  action: 124,
};

export function useFinanceTableColumns(
  tableId: string,
  capabilities?: M1AgentDataCapabilities,
  basis: M1FinanceBasis = "PERIOD_EVENT",
  temporaryVisible?: readonly string[],
): TableColumns {
  const enriched = Boolean(capabilities?.financeEnriched);

  const defs = useMemo<readonly M1TableColumnDef[]>(() => {
    if (enriched) {
      return [
        { key: "customer", label: "客户", locked: "第一列不能关" },
        { key: "owner", label: "专属客服", locked: "专属客服列不能关" },
        { key: "kind", label: "类型", locked: "类型列不能关" },
        { key: "amount", label: "金额", locked: "金额列不能关" },
        { key: "productOrder", label: "商品、订单号", defaultVisible: true },
        { key: "firstDepositTag", label: "首充标记", defaultVisible: true },
        { key: "time", label: "时间", locked: "时间列不能关" },
        { key: "action", label: "操作", locked: "操作列不能关" },
      ];
    }
    return [
      { key: "customer", label: "客户", locked: "第一列不能关" },
      { key: "kind", label: "类型", locked: "类型列不能关" },
      { key: "amount", label: "金额", locked: "金额列不能关" },
      { key: "productOrder", label: "订单号", defaultVisible: true },
      { key: "level", label: "等级", unavailable: "暂未开放" },
      {
        key: "owner",
        label: basis === "PERIOD_EVENT" ? "发生时的专属客服和组" : "现在的专属客服和组",
        unavailable: "暂未开放",
      },
      { key: "channel", label: "渠道", unavailable: "暂未开放" },
      { key: "product", label: "商品", unavailable: "暂未开放" },
      { key: "firstDepositTag", label: "首充标记", unavailable: "暂未开放" },
      { key: "time", label: "时间", locked: "时间列不能关" },
      { key: "action", label: "操作", locked: "操作列不能关" },
    ];
  }, [enriched, basis]);

  return useM1TableColumns(tableId, defs, temporaryVisible);
}

function renderKindIcon(kind: "in" | "out" | "buy" | "back" | "use") {
  if (kind === "in") return <ArrowDownLeft size={14} strokeWidth={2} aria-hidden />;
  if (kind === "out") return <ArrowUpRight size={14} strokeWidth={2} aria-hidden />;
  if (kind === "buy") return <ShoppingCart size={14} strokeWidth={2} aria-hidden />;
  if (kind === "back") return <RotateCcw size={14} strokeWidth={2} aria-hidden />;
  return <Receipt size={14} strokeWidth={2} aria-hidden />;
}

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

export function M1FinanceTable({
  rows,
  columns,
  basis,
  currency,
  timeZoneLabel = "北京时间",
  capabilities,
  sortField,
  sortDirection,
  loading,
  onOpenCustomerFinance,
  onOpenCustomerDetail,
}: {
  rows: readonly M1FinanceRow[];
  columns: TableColumns;
  basis: M1FinanceBasis;
  currency: string;
  timeZoneLabel?: string;
  capabilities?: M1AgentDataCapabilities;
  sortField: M1FinanceSortField;
  sortDirection: M1SortDirection;
  loading?: boolean;
  onOpenCustomerFinance?: (row: M1FinanceRow) => void;
  onOpenCustomerDetail?: (row: M1FinanceRow) => void;
}) {
  const enriched = Boolean(capabilities?.financeEnriched);
  const showProductOrder = columns.isVisible("productOrder");
  const showFirstDepositTag = enriched && columns.isVisible("firstDepositTag");

  const visibleKeys = useMemo(() => {
    const keys = ["customer"];
    if (enriched) keys.push("owner");
    keys.push("kind", "amount");
    if (showProductOrder) keys.push("productOrder");
    keys.push("time", "action");
    return keys;
  }, [enriched, showProductOrder]);

  const widthMap = useMemo(() => {
    const weights = enriched ? FINANCE_COL_WEIGHTS_ENRICHED : FINANCE_COL_WEIGHTS_BASIC;
    const total = visibleKeys.reduce((acc, k) => acc + (weights[k] ?? 120), 0);
    const out: Record<string, string> = {};
    for (const k of visibleKeys) {
      out[k] = `${(((weights[k] ?? 120) / total) * 100).toFixed(2)}%`;
    }
    return out;
  }, [enriched, visibleKeys]);

  const timeDirLabel = sortDirection === "ASC" ? "从远到近" : "从近到远";
  const amountDirLabel = sortDirection === "ASC" ? "从低到高" : "从高到低";

  return (
    <div className="m1d-table-wrap">
      <Table label="资金记录明细" className="m1d-table">
        <thead>
          <Tr>
            <Th sticky="start" style={{ width: widthMap.customer }}>
              <div className="m1d-th2">
                <span className="m1d-th2-main">客户</span>
                <span className="m1d-th2-sub">{enriched ? "等级 · 用户编码" : "用户编码"}</span>
              </div>
            </Th>
            {enriched && (
              <Th style={{ width: widthMap.owner }}>
                <div className="m1d-th2">
                  <span className="m1d-th2-main">
                    {basis === "PERIOD_EVENT" ? "发生时的专属客服" : "现在的专属客服"}
                  </span>
                  <span className="m1d-th2-sub">
                    {basis === "PERIOD_EVENT" ? "发生时的组" : "现在的组"}
                  </span>
                </div>
              </Th>
            )}
            <Th style={{ width: widthMap.kind }}>
              <div className="m1d-th2">
                <span className="m1d-th2-main">类型</span>
                <span className="m1d-th2-sub">{enriched ? "渠道" : "\u00a0"}</span>
              </div>
            </Th>
            <Th align="right" style={{ width: widthMap.amount }}>
              <div className="m1d-th2">
                <span className="m1d-th2-main">
                  金额
                  {sortField === "AMOUNT" && (
                    <SortBadge direction={sortDirection} label={amountDirLabel} />
                  )}
                </span>
                <span className="m1d-th2-sub">{currency}</span>
              </div>
            </Th>
            {showProductOrder && (
              <Th style={{ width: widthMap.productOrder }}>
                <div className="m1d-th2">
                  <span className="m1d-th2-main">{enriched ? "商品" : "订单号"}</span>
                  <span className="m1d-th2-sub">{enriched ? "订单号" : "\u00a0"}</span>
                </div>
              </Th>
            )}
            <Th style={{ width: widthMap.time }}>
              <div className="m1d-th2">
                <span className="m1d-th2-main">
                  时间
                  {sortField === "SUCCEEDED_AT" && (
                    <SortBadge direction={sortDirection} label={timeDirLabel} />
                  )}
                </span>
                <span className="m1d-th2-sub">{timeZoneLabel}</span>
              </div>
            </Th>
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
                      <span className="m1d-sk" style={{ width: key === "customer" ? "78%" : "60%" }} />
                    </Td>
                  ))}
                </Tr>
              ))
            : rows.map((row) => {
                const kindMeta = FINANCE_KIND_META[row.eventKind];
                const displayName = row.customerName?.trim() || row.userNo;
                const amountInfo = formatMoneyDisplay(row.amount);
                const amountUnit = row.amount.currency ?? currency;
                const isNeg = amountInfo.isNegative || (kindMeta.negative && !amountInfo.isZero);
                const amountDisplayText =
                  amountInfo.isExact || amountInfo.isPartial
                    ? isNeg && !amountInfo.text.startsWith("−") && !amountInfo.isZero
                      ? `−${amountInfo.text}`
                      : amountInfo.text
                    : amountInfo.text;
                const openCustomer = onOpenCustomerDetail ?? onOpenCustomerFinance;

                return (
                  <Tr key={row.id}>
                    <Td sticky="start">
                      <div className="m1d-who">
                        <span className="m1d-av" aria-hidden>
                          {avatarInitial(displayName)}
                        </span>
                        <div className="m1d-two">
                          <span className="m1d-ln1">
                            {openCustomer ? (
                              <button
                                type="button"
                                className="m1d-name-btn"
                                title={displayName}
                                onClick={() => openCustomer(row)}
                              >
                                <span className="m1d-name-text">{displayName}</span>
                              </button>
                            ) : (
                              <span className="m1d-strong m1d-el" title={displayName}>
                                {displayName}
                              </span>
                            )}
                            {enriched && row.customerLevel && (
                              <span
                                className="m1d-level"
                                data-zero={row.customerLevel.toUpperCase() === "V0" ? "" : undefined}
                              >
                                {row.customerLevel}
                              </span>
                            )}
                          </span>
                          <span className="m1d-sub m1d-mono">{row.userNo}</span>
                        </div>
                      </div>
                    </Td>

                    {enriched && (
                      <Td>
                        {row.ownerState === "UNKNOWN" ? (
                          <div className="m1d-own">
                            <span className="m1d-av" data-size="sm" data-state="unknown" aria-hidden>
                              ?
                            </span>
                            <div className="m1d-two">
                              <span className="m1d-ink2 m1d-strong">归属未知</span>
                              <span className="m1d-sub">查不清当时归谁</span>
                            </div>
                          </div>
                        ) : row.ownerState === "UNASSIGNED" || !row.owner ? (
                          <div className="m1d-own">
                            <span className="m1d-av" data-size="sm" data-state="unknown" aria-hidden>
                              —
                            </span>
                            <div className="m1d-two">
                              <span className="m1d-ink2 m1d-strong">未分配</span>
                              <span className="m1d-sub">
                                {basis === "PERIOD_EVENT" ? "当时没有专属客服" : "当前没有专属客服"}
                              </span>
                            </div>
                          </div>
                        ) : (
                          (() => {
                            const ownerSlot = groupColorSlot(row.owner.groupId);
                            const ownerOff = row.owner.accountStatus === "DISABLED";
                            const owner = agentIdentity(row.owner);
                            const ownerAccount = !owner.alias && owner.account !== owner.displayName ? owner.account : null;
                            const ownerTitle = `${agentText(row.owner, true)} · ${row.owner.groupName ?? "待分组"}`;
                            return (
                              <div className="m1d-own">
                                <span
                                  className="m1d-av"
                                  data-size="sm"
                                  data-group-slot={!ownerOff && ownerSlot ? String(ownerSlot) : undefined}
                                  data-state={ownerOff ? "off" : undefined}
                                  aria-hidden
                                >
                                  {avatarInitial(row.owner.name)}
                                </span>
                                <div className="m1d-two">
                                  <span className="m1d-strong" title={ownerTitle}>
                                    <AdminIdentityInline identity={owner} fallback={owner.displayName} clip wrap={false} compact={!owner.alias} showTitle={false} />
                                  </span>
                                  <span className="m1d-sub">
                                    {ownerAccount && <span className="m1d-account-full">{ownerAccount} ·</span>}
                                    <span className="m1d-el">{row.owner.groupName ?? "待分组"}</span>
                                  </span>
                                </div>
                              </div>
                            );
                          })()
                        )}
                      </Td>
                    )}

                    <Td>
                      <div className="m1d-kind">
                        <span className="m1d-ki" data-kind={kindMeta.iconKind} aria-hidden>
                          {renderKindIcon(kindMeta.iconKind)}
                        </span>
                        <div className="m1d-two">
                          <span className="m1d-ln1">
                            <span className="m1d-strong">{kindMeta.label}</span>
                            {showFirstDepositTag &&
                              (row.firstDepositStatus === "YES" ||
                                (row.firstDepositStatus === undefined && row.isFirstDeposit)) && (
                                <span className="m1d-tag" data-tone="gold" data-size="xs">
                                  首充
                                </span>
                              )}
                            {showFirstDepositTag && row.firstDepositStatus === "UNKNOWN" && (
                              <span
                                className="m1d-tag"
                                data-tone="neutral"
                                data-size="xs"
                                title="首充记录还在核对"
                              >
                                首充没查清
                              </span>
                            )}
                          </span>
                          {enriched && row.channel && (
                            <span className="m1d-sub">
                              <span className="m1d-el">{row.channel}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </Td>

                    {/* 资金金额不可点（已定 6）：同行的客户名与行尾按钮已直达客户资金详情 */}
                    <Td align="right">
                      {amountInfo.isExact || amountInfo.isPartial ? (
                        <span
                          className={`m1d-money ${
                            amountInfo.isZero ? "m1d-zero" : isNeg ? "m1d-neg" : "m1d-teal"
                          }`}
                          title={
                            amountInfo.isPartial
                              ? `金额未核完，已核 ${amountDisplayText} ${amountUnit}`
                              : `${amountDisplayText} ${amountUnit}`
                          }
                        >
                          {amountInfo.isPartial && <span className="m1d-yh">已核</span>}
                          {amountDisplayText}
                        </span>
                      ) : (
                        <span
                          className="m1d-dash"
                          title={amountInfo.reason ?? "金额还没核完"}
                          aria-label={amountInfo.reason ?? "金额还没核完"}
                        >
                          {amountInfo.text}
                        </span>
                      )}
                    </Td>

                    {showProductOrder && (
                      <Td>
                        {enriched && row.productSummary ? (
                          <div className="m1d-two">
                            <span className="m1d-el" title={row.productSummary}>
                              {row.productSummary}
                            </span>
                            {row.orderNo && (
                              <span className="m1d-sub m1d-mono">
                                <span className="m1d-el" title={row.orderNo}>
                                  {row.orderNo}
                                </span>
                              </span>
                            )}
                          </div>
                        ) : row.orderNo ? (
                          <span className="m1d-mono m1d-el m1d-ink2" title={row.orderNo}>
                            {row.orderNo}
                          </span>
                        ) : (
                          <span className="m1d-dash">—</span>
                        )}
                      </Td>
                    )}

                    <Td>
                      <span className="m1d-ink2">
                        <ListTime value={row.succeededAt} />
                      </span>
                    </Td>

                    <Td sticky="end">
                      <Button size="sm" onClick={() => onOpenCustomerFinance?.(row)}>
                        客户资金详情
                      </Button>
                    </Td>
                  </Tr>
                );
              })}
        </tbody>
      </Table>
    </div>
  );
}
