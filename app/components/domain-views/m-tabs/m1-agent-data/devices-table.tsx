"use client";

import { useMemo } from "react";
import { businessZone } from "@/lib/admin/business-time";
import { Activity, ArrowDown, ArrowUp, Cloud, Server, Smartphone, WifiOff } from "lucide-react";
import { AdminIdentityInline, Button, ListTime, Table, Td, Th, Tr, type TableColumns } from "@/app/components/rd";
import {
  agentIdentity,
  agentText,
  avatarInitial,
  deviceSourceLabel,
  deviceTypeMeta,
  formatDecimalDisplay,
  formatMoneyDisplay,
  groupColorSlot,
  resolveDeviceStatus,
  useM1TableColumns,
  type M1TableColumnDef,
} from "./format";
import type {
  M1AgentDataCapabilities,
  M1DeviceRow,
  M1DeviceSortField,
  M1SortDirection,
} from "./types";

const DEVICE_COL_WEIGHTS_ENRICHED: Readonly<Record<string, number>> = {
  device: 154,
  customer: 158,
  owner: 258,
  hashrate: 64,
  status: 112,
  sourceActivated: 98,
  deactivatedAt: 96,
  earnings: 82,
  action: 104,
};

const DEVICE_COL_WEIGHTS_BASIC: Readonly<Record<string, number>> = {
  device: 220,
  customer: 170,
  hashrate: 140,
  status: 160,
  sourceActivated: 180,
  deactivatedAt: 130,
  earnings: 120,
  action: 130,
};

export function useDevicesTableColumns(
  tableId: string,
  capabilities?: M1AgentDataCapabilities,
  temporaryVisible?: readonly string[],
): TableColumns {
  const enriched = Boolean(capabilities?.deviceEnriched);
  const earningsOn = capabilities?.deviceEarnings ?? enriched;

  const defs = useMemo<readonly M1TableColumnDef[]>(() => {
    if (enriched) {
      return [
        { key: "device", label: "设备", locked: "第一列不能关" },
        { key: "customer", label: "客户", locked: "客户列不能关" },
        { key: "owner", label: "专属客服", locked: "专属客服列不能关" },
        { key: "hashrate", label: "算力", locked: "算力列不能关" },
        { key: "status", label: "状态", locked: "状态列不能关" },
        { key: "sourceActivated", label: "来源、激活时间", defaultVisible: true },
        { key: "deactivatedAt", label: "停用时间", defaultVisible: false },
        earningsOn
          ? { key: "earnings", label: "累计收益", locked: "累计收益列不能关" }
          : { key: "earnings", label: "累计收益", unavailable: "暂未开放" },
        { key: "action", label: "操作", locked: "操作列不能关" },
      ];
    }
    return [
      { key: "device", label: "设备", locked: "第一列不能关" },
      { key: "customer", label: "客户编码", locked: "客户编码列不能关" },
      { key: "hashrate", label: "算力", locked: "算力列不能关" },
      { key: "status", label: "状态", locked: "状态列不能关" },
      { key: "sourceActivated", label: "来源、激活时间", defaultVisible: true },
      { key: "deactivatedAt", label: "停用时间", defaultVisible: false },
      { key: "nicknameLevel", label: "昵称、等级", unavailable: "暂未开放" },
      { key: "owner", label: "专属客服和组", unavailable: "暂未开放" },
      { key: "heartbeat", label: "最近心跳", unavailable: "暂未开放" },
      earningsOn
        ? { key: "earnings", label: "累计收益", locked: "累计收益列不能关" }
        : { key: "earnings", label: "累计收益", unavailable: "暂未开放" },
      { key: "action", label: "操作", locked: "操作列不能关" },
    ];
  }, [enriched, earningsOn]);

  return useM1TableColumns(tableId, defs, temporaryVisible);
}

function renderDeviceIcon(kind: "box" | "phone" | "cloud") {
  if (kind === "cloud") return <Cloud size={14} strokeWidth={2} aria-hidden />;
  if (kind === "phone") return <Smartphone size={14} strokeWidth={2} aria-hidden />;
  return <Server size={14} strokeWidth={2} aria-hidden />;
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

export function M1DevicesTable({
  rows,
  columns,
  earningsCurrency = "USDT",
  capabilities,
  sortField,
  sortDirection,
  loading,
  onOpenCustomerDevices,
  onOpenCustomerDetail,
}: {
  rows: readonly M1DeviceRow[];
  columns: TableColumns;
  earningsCurrency?: string;
  capabilities?: M1AgentDataCapabilities;
  sortField: M1DeviceSortField;
  sortDirection: M1SortDirection;
  loading?: boolean;
  onOpenCustomerDevices?: (row: M1DeviceRow) => void;
  onOpenCustomerDetail?: (row: M1DeviceRow) => void;
}) {
  const enriched = Boolean(capabilities?.deviceEnriched);
  const earningsOn = capabilities?.deviceEarnings ?? enriched;
  const showSource = columns.isVisible("sourceActivated");
  const showDeactivated = columns.isVisible("deactivatedAt");

  const visibleKeys = useMemo(() => {
    const keys = ["device", "customer"];
    if (enriched) keys.push("owner");
    keys.push("hashrate", "status");
    if (showSource) keys.push("sourceActivated");
    if (showDeactivated) keys.push("deactivatedAt");
    if (earningsOn) keys.push("earnings");
    keys.push("action");
    return keys;
  }, [enriched, earningsOn, showSource, showDeactivated]);

  const widthMap = useMemo(() => {
    const weights = enriched ? DEVICE_COL_WEIGHTS_ENRICHED : DEVICE_COL_WEIGHTS_BASIC;
    const total = visibleKeys.reduce((acc, k) => acc + (weights[k] ?? 120), 0);
    const out: Record<string, string> = {};
    for (const k of visibleKeys) {
      out[k] = `${(((weights[k] ?? 120) / total) * 100).toFixed(2)}%`;
    }
    return out;
  }, [enriched, visibleKeys]);

  const hashDirLabel = sortDirection === "ASC" ? "从低到高" : "从高到低";

  return (
    <div className="m1d-table-wrap">
      <Table label="客户设备列表" className="m1d-table">
        <thead>
          <Tr>
            <Th sticky="start" style={{ width: widthMap.device }}>
              <div className="m1d-th2">
                <span className="m1d-th2-main">设备</span>
                <span className="m1d-th2-sub">类型</span>
              </div>
            </Th>
            <Th style={{ width: widthMap.customer }}>
              <div className="m1d-th2">
                <span className="m1d-th2-main">{enriched ? "客户" : "客户编码"}</span>
                <span className="m1d-th2-sub">{enriched ? "等级 · 用户编码" : "\u00a0"}</span>
              </div>
            </Th>
            {enriched && (
              <Th style={{ width: widthMap.owner }}>
                <div className="m1d-th2">
                  <span className="m1d-th2-main">现在的专属客服</span>
                  <span className="m1d-th2-sub">现在的组</span>
                </div>
              </Th>
            )}
            <Th align="right" style={{ width: widthMap.hashrate }}>
              <div className="m1d-th2">
                <span className="m1d-th2-main">
                  算力
                  {sortField === "HASHRATE" && (
                    <SortBadge direction={sortDirection} label={hashDirLabel} />
                  )}
                </span>
                <span className="m1d-th2-sub">&nbsp;</span>
              </div>
            </Th>
            <Th style={{ width: widthMap.status }}>
              <div className="m1d-th2">
                <span className="m1d-th2-main">状态</span>
                <span className="m1d-th2-sub">{enriched ? "最近心跳" : "\u00a0"}</span>
              </div>
            </Th>
            {showSource && (
              <Th style={{ width: widthMap.sourceActivated }}>
                <div className="m1d-th2">
                  <span className="m1d-th2-main">来源</span>
                  <span className="m1d-th2-sub">激活时间</span>
                </div>
              </Th>
            )}
            {showDeactivated && (
              <Th style={{ width: widthMap.deactivatedAt }}>
                <div className="m1d-th2">
                  <span className="m1d-th2-main">停用时间</span>
                  <span className="m1d-th2-sub">{businessZone().label}</span>
                </div>
              </Th>
            )}
            {earningsOn && (
              <Th align="right" style={{ width: widthMap.earnings }}>
                <div className="m1d-th2">
                  <span className="m1d-th2-main">累计收益</span>
                  <span className="m1d-th2-sub">{earningsCurrency}</span>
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
                      <span className="m1d-sk" style={{ width: key === "device" ? "74%" : "58%" }} />
                    </Td>
                  ))}
                </Tr>
              ))
            : rows.map((row) => {
                const typeMeta = deviceTypeMeta(row.deviceType);
                const status = resolveDeviceStatus(row, enriched);
                const hashrateInfo = formatDecimalDisplay(row.hashrate);
                const earningsInfo = row.cumulativeEarnings
                  ? formatMoneyDisplay(row.cumulativeEarnings)
                  : null;
                const displayName = row.customerName?.trim() || row.userNo;
                const openCustomer = onOpenCustomerDetail ?? onOpenCustomerDevices;

                return (
                  <Tr key={row.id}>
                    <Td sticky="start">
                      <div className="m1d-kind">
                        <span className="m1d-ki" data-kind={typeMeta.kind} aria-hidden>
                          {renderDeviceIcon(typeMeta.kind)}
                        </span>
                        <div className="m1d-two">
                          <span className="m1d-strong m1d-el" title={row.deviceName}>
                            {row.deviceName}
                          </span>
                          <span className="m1d-sub">{typeMeta.label}</span>
                        </div>
                      </div>
                    </Td>

                    <Td>
                      {enriched ? (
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
                              {row.customerLevel && (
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
                      ) : openCustomer ? (
                        <button
                          type="button"
                          className="m1d-name-btn m1d-mono"
                          title={row.userNo}
                          onClick={() => openCustomer(row)}
                        >
                          <span className="m1d-name-text">{row.userNo}</span>
                        </button>
                      ) : (
                        <span className="m1d-mono">{row.userNo}</span>
                      )}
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
                              <span className="m1d-sub">暂时无法确认</span>
                            </div>
                          </div>
                        ) : row.ownerState === "UNASSIGNED" || !row.owner ? (
                          <div className="m1d-own">
                            <span className="m1d-av" data-size="sm" data-state="unknown" aria-hidden>
                              —
                            </span>
                            <div className="m1d-two">
                              <span className="m1d-ink2 m1d-strong">未分配</span>
                              <span className="m1d-sub">当前没有专属客服</span>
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

                    {/* 设备算力不可点（已定 6） */}
                    <Td align="right">
                      {hashrateInfo.isExact || hashrateInfo.isPartial ? (
                        <span className={hashrateInfo.isZero ? "m1d-zero" : "m1d-val"}>
                          {hashrateInfo.isPartial && <span className="m1d-yh">已核</span>}
                          {hashrateInfo.text}
                        </span>
                      ) : (
                        <span
                          className="m1d-dash"
                          title={hashrateInfo.reason ?? "算力暂时无法确认"}
                          aria-label={hashrateInfo.reason ?? "算力暂时无法确认"}
                        >
                          {hashrateInfo.text}
                        </span>
                      )}
                    </Td>

                    <Td>
                      <div className="m1d-two">
                        {status.kind === "online" && (
                          <span className="m1d-ln1 m1d-st-on">
                            <i className="m1d-dot" data-state="on" aria-hidden />
                            {status.label}
                          </span>
                        )}
                        {status.kind === "offline" && (
                          <span>
                            <span className="m1d-tag" data-tone="danger">
                              <WifiOff size={12} strokeWidth={2} aria-hidden />
                              {status.label}
                            </span>
                          </span>
                        )}
                        {status.kind === "no_heartbeat" && (
                          <span>
                            <span className="m1d-tag" data-tone="warn" title={status.tip}>
                              <Activity size={12} strokeWidth={2} aria-hidden />
                              {status.label}
                            </span>
                          </span>
                        )}
                        {status.kind === "deactivated" && (
                          <span className="m1d-ln1 m1d-ink2">
                            <i className="m1d-dot" data-state="off" aria-hidden />
                            {status.label}
                          </span>
                        )}
                        {status.kind === "not_applicable" && (
                          <span className="m1d-ink3" title={status.tip}>
                            {status.label}
                          </span>
                        )}
                        {status.kind === "unknown" && (
                          <span className="m1d-ln1 m1d-ink3" title={status.tip}>
                            <i className="m1d-dot" data-state="unknown" aria-hidden />
                            {status.label}
                          </span>
                        )}

                        {status.kind === "deactivated" && row.deactivatedAt ? (
                          <span className="m1d-sub">
                            <ListTime value={row.deactivatedAt} />
                          </span>
                        ) : enriched && (status.kind === "online" || status.kind === "offline") && (row.lastHeartbeatRelative || row.lastHeartbeatAt) ? (
                          <span className="m1d-sub" title={row.lastHeartbeatAt ?? undefined}>
                            {row.lastHeartbeatRelative ?? <ListTime value={row.lastHeartbeatAt} />}
                          </span>
                        ) : null}

                        {status.holdingUnknown && (
                          <span className="m1d-sub">
                            <span className="m1d-tag" data-tone="neutral" data-size="xs">
                              持有未知
                            </span>
                          </span>
                        )}
                      </div>
                    </Td>

                    {showSource && (
                      <Td>
                        <div className="m1d-two">
                          <span>{deviceSourceLabel(row.source)}</span>
                          <span className="m1d-sub">
                            <ListTime value={row.activatedAt} />
                          </span>
                        </div>
                      </Td>
                    )}

                    {showDeactivated && (
                      <Td>
                        <span className="m1d-ink2">
                          <ListTime value={row.deactivatedAt} />
                        </span>
                      </Td>
                    )}

                    {earningsOn && (
                      <Td align="right">
                        {earningsInfo && (earningsInfo.isExact || earningsInfo.isPartial) ? (
                          <span className={earningsInfo.isZero ? "m1d-zero" : "m1d-val m1d-gold"}>
                            {earningsInfo.isPartial && <span className="m1d-yh">已核</span>}
                            {earningsInfo.text}
                          </span>
                        ) : (
                          <span
                            className="m1d-dash"
                            title={earningsInfo?.reason ?? "收益暂时无法确认"}
                            aria-label={earningsInfo?.reason ?? "收益暂时无法确认"}
                          >
                            {earningsInfo?.text ?? "—"}
                          </span>
                        )}
                      </Td>
                    )}

                    <Td sticky="end">
                      <Button size="sm" onClick={() => onOpenCustomerDevices?.(row)}>
                        客户设备详情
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
