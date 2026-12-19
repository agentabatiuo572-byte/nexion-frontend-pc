"use client";

import { useMemo } from "react";
import { adminIdentityFullText, adminIdentityToastText, useTableColumns, type TableColumn, type TableColumns } from "@/app/components/rd";
import { amountDisplay, fmtNum } from "@/lib/format";
import type { AdminIdentity } from "@/lib/admin/admin-identity";
import type {
  M1AgentDataCapabilities,
  M1AgentIdentity,
  M1AgentSortField,
  M1DataSegment,
  M1DeviceRow,
  M1DeviceSortField,
  M1DeviceStatusFilter,
  M1FinanceEventKind,
  M1FinanceSortField,
  M1MeasuredCount,
  M1MeasuredDecimal,
  M1MeasuredMoney,
  M1SortDirection,
} from "./types";

/** 面板的 nickname 只对应后台账号花名 alias，不是客户或客服的显示名。 */
export function agentIdentity(agent: M1AgentIdentity): AdminIdentity {
  return { displayName: agent.name, alias: agent.nickname ?? null, account: agent.username ?? "" };
}

export function agentText(agent: M1AgentIdentity, full = false) {
  const identity = agentIdentity(agent);
  return !full && identity.alias ? adminIdentityToastText(identity) : adminIdentityFullText(identity);
}

/** 负责组色槽 1..6：按组 ID 稳定取模，未分组或无法解析返回 null（走中性灰）。 */
export function groupColorSlot(
  groupId: string | number | null | undefined,
  explicit?: 1 | 2 | 3 | 4 | 5 | 6,
): 1 | 2 | 3 | 4 | 5 | 6 | null {
  if (explicit) return explicit;
  if (groupId === null || groupId === undefined) return null;
  const raw = String(groupId).trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) {
    let mod6 = 0;
    let nonZero = false;
    for (let i = 0; i < raw.length; i += 1) {
      const digit = raw.charCodeAt(i) - 48;
      if (digit !== 0) nonZero = true;
      mod6 = (mod6 * 10 + digit) % 6;
    }
    if (nonZero) {
      return (mod6 === 0 ? 6 : mod6) as 1 | 2 | 3 | 4 | 5 | 6;
    }
  }
  let hash = 0;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  return ((hash % 6) + 1) as 1 | 2 | 3 | 4 | 5 | 6;
}

/** 提取头像首字：中文取首字，拉丁/越南文取首字母大写。 */
export function avatarInitial(name: string | null | undefined, fallback = "客"): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return fallback;
  const first = Array.from(trimmed)[0] ?? fallback;
  return /[a-z]/i.test(first) ? first.toUpperCase() : first;
}

/** 金额格式化：不走浮点舍入，保留真实符号，负号用排版减号 "−"。 */
export function formatMoneyValue(raw: string | null | undefined): {
  text: string;
  isZero: boolean;
  isNegative: boolean;
} {
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    return { text: "—", isZero: false, isNegative: false };
  }
  const formatted = amountDisplay(String(raw).trim());
  const isZero = formatted === "0";
  const isNegative = !isZero && formatted.startsWith("-");
  return {
    text: isNegative ? `−${formatted.slice(1)}` : formatted,
    isZero,
    isNegative,
  };
}

/** 十进制指标格式化（如算力）。 */
export function formatDecimalValue(raw: string | number | null | undefined): {
  text: string;
  isZero: boolean;
} {
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    return { text: "—", isZero: false };
  }
  const formatted = amountDisplay(typeof raw === "number" ? raw : String(raw).trim());
  return { text: formatted, isZero: formatted === "0" };
}

export function formatCountText(count: M1MeasuredCount): {
  text: string;
  isExact: boolean;
  isPartial: boolean;
  isZero: boolean;
  reason?: string;
} {
  if (count.status === "DENIED") {
    return { text: "无权限", isExact: false, isPartial: false, isZero: false, reason: count.reason ?? "无查看权限" };
  }
  if (count.status === "EXACT" && typeof count.value === "number" && Number.isFinite(count.value)) {
    return { text: fmtNum(count.value), isExact: true, isPartial: false, isZero: count.value === 0 };
  }
  if (count.status === "PARTIAL" && typeof count.value === "number" && Number.isFinite(count.value)) {
    return {
      text: fmtNum(count.value),
      isExact: false,
      isPartial: true,
      isZero: count.value === 0,
      reason: count.reason ?? "完整数还在统计",
    };
  }
  const observed = typeof count.value === "number" && Number.isFinite(count.value)
    ? `已数到 ${fmtNum(count.value)}，${count.reason ?? "完整数还在统计"}`
    : (count.reason ?? "完整数还在统计");
  return { text: "—", isExact: false, isPartial: false, isZero: false, reason: observed };
}

export function formatMoneyDisplay(money: M1MeasuredMoney): {
  text: string;
  isExact: boolean;
  isPartial: boolean;
  isZero: boolean;
  isNegative: boolean;
  reason?: string;
} {
  if (money.status === "DENIED") {
    return {
      text: "无权限",
      isExact: false,
      isPartial: false,
      isZero: false,
      isNegative: false,
      reason: money.reason ?? "无查看权限",
    };
  }
  if ((money.status === "EXACT" || money.status === "PARTIAL") && money.value !== null && money.value !== undefined && String(money.value).trim() !== "") {
    const parsed = formatMoneyValue(money.value);
    return {
      ...parsed,
      isExact: money.status === "EXACT",
      isPartial: money.status === "PARTIAL",
      reason: money.status === "PARTIAL" ? (money.reason ?? "还有没核完的，这是已经核完的部分") : undefined,
    };
  }
  return {
    text: "—",
    isExact: false,
    isPartial: false,
    isZero: false,
    isNegative: false,
    reason: money.reason ?? "金额还没核完",
  };
}

export function formatDecimalDisplay(dec: M1MeasuredDecimal): {
  text: string;
  isExact: boolean;
  isPartial: boolean;
  isZero: boolean;
  reason?: string;
} {
  if (dec.status === "DENIED") {
    return { text: "无权限", isExact: false, isPartial: false, isZero: false, reason: dec.reason ?? "无查看权限" };
  }
  if ((dec.status === "EXACT" || dec.status === "PARTIAL") && dec.value !== null && dec.value !== undefined && String(dec.value).trim() !== "") {
    const parsed = formatDecimalValue(dec.value);
    return {
      ...parsed,
      isExact: dec.status === "EXACT",
      isPartial: dec.status === "PARTIAL",
      reason: dec.status === "PARTIAL" ? (dec.reason ?? "完整数还在统计") : undefined,
    };
  }
  return {
    text: "—",
    isExact: false,
    isPartial: false,
    isZero: false,
    reason: dec.reason ?? "暂时无法确认",
  };
}

/** 资金事件类型元数据（标签、色系、图标槽位）。 */
export interface M1FinanceKindMeta {
  label: string;
  iconKind: "in" | "out" | "buy" | "back" | "use";
  negative: boolean;
}

export const FINANCE_KIND_META: Record<M1FinanceEventKind, M1FinanceKindMeta> = {
  DEPOSIT: { label: "充值", iconKind: "in", negative: false },
  WITHDRAW: { label: "提现", iconKind: "out", negative: true },
  DEVICE_PURCHASE: { label: "购机", iconKind: "buy", negative: false },
  DEVICE_REFUND: { label: "购机退款", iconKind: "back", negative: true },
  PAID_CONSUME: { label: "付费消费", iconKind: "use", negative: false },
};

export const FINANCE_KIND_OPTIONS: readonly { value: M1FinanceEventKind | ""; label: string }[] = [
  { value: "", label: "全部类型" },
  { value: "DEPOSIT", label: "充值" },
  { value: "WITHDRAW", label: "提现" },
  { value: "DEVICE_PURCHASE", label: "购机" },
  { value: "DEVICE_REFUND", label: "购机退款" },
  { value: "PAID_CONSUME", label: "付费消费" },
];

export const DEVICE_STATUS_OPTIONS: readonly { value: M1DeviceStatusFilter | ""; label: string }[] = [
  { value: "", label: "全部状态" },
  { value: "ONLINE", label: "在网" },
  { value: "OFFLINE", label: "离线" },
  { value: "NO_HEARTBEAT", label: "暂无心跳" },
  { value: "DEACTIVATED", label: "已停用" },
  { value: "NOT_APPLICABLE", label: "不适用" },
  { value: "UNKNOWN", label: "未知" },
];

export function deviceTypeMeta(rawType: string): { label: string; kind: "box" | "phone" | "cloud" } {
  const norm = rawType.trim().toUpperCase();
  if (norm === "CLOUD" || norm === "CLOUD_SHARE" || norm === "云份额") {
    return { label: "云份额", kind: "cloud" };
  }
  if (norm === "MOBILE" || norm === "PHONE" || norm === "手机") {
    return { label: "手机", kind: "phone" };
  }
  if (norm === "HARDWARE" || norm === "PHYSICAL" || norm === "BOX" || norm === "实体设备") {
    return { label: "实体设备", kind: "box" };
  }
  return { label: rawType || "实体设备", kind: "box" };
}

export function deviceSourceLabel(rawSource: string | null | undefined): string {
  if (!rawSource) return "—";
  const norm = rawSource.trim().toUpperCase();
  const map: Record<string, string> = {
    PAID_PURCHASE: "付费购买",
    PURCHASE: "付费购买",
    TRADE_IN: "以旧换新",
    TRIAL_CONVERTED: "试用转正",
    TRIAL_TO_PAID: "试用转正",
    TRIAL: "免费试用",
    MOBILE_JOIN: "手机接入",
    APP_JOIN: "手机接入",
    GIFT: "赠送",
    GRANT: "赠送",
  };
  return map[norm] ?? rawSource;
}

export interface ResolvedDeviceStatus {
  kind: "online" | "offline" | "no_heartbeat" | "deactivated" | "not_applicable" | "unknown";
  label: string;
  tip?: string;
  holdingUnknown: boolean;
}

/**
 * 设备状态判定顺序（遵循 probe-m1data.md §4 与设计稿）：
 * 1. 生命周期为 DEACTIVATED / INACTIVE 且有 deactivatedAt → 已停用（优先于 connectionStatus）
 * 2. connectionStatus === NOT_APPLICABLE → 不适用
 * 3. ONLINE → 在网；OFFLINE → 离线
 * 4. NO_HEARTBEAT：B351 开放时显示「暂无心跳」，未开放时退回「未知」
 * 5. 其他 → 未知；若 holdingStatus === UNKNOWN 附带「持有未知」提示。
 */
export function resolveDeviceStatus(row: M1DeviceRow, deviceEnriched: boolean): ResolvedDeviceStatus {
  const holding = (row.holdingStatus ?? "").toUpperCase();
  const conn = (row.connectionStatus ?? "").toUpperCase();
  const holdingUnknown = holding === "UNKNOWN";

  const lifecycle = row.lifecycleStatus ?? holding;
  if ((lifecycle === "DEACTIVATED" || lifecycle === "INACTIVE") && Boolean(row.deactivatedAt)) {
    return { kind: "deactivated", label: "已停用", holdingUnknown };
  }
  if (conn === "NOT_APPLICABLE") {
    return {
      kind: "not_applicable",
      label: "不适用",
      tip: deviceTypeMeta(row.deviceType).kind === "cloud" ? "云份额不上报心跳" : undefined,
      holdingUnknown,
    };
  }
  if (conn === "ONLINE") {
    return { kind: "online", label: "在网", holdingUnknown };
  }
  if (conn === "OFFLINE") {
    return { kind: "offline", label: "离线", holdingUnknown };
  }
  if (conn === "NO_HEARTBEAT") {
    if (deviceEnriched) {
      return {
        kind: "no_heartbeat",
        label: "暂无心跳",
        tip: "已启用，还没收到过心跳",
        holdingUnknown,
      };
    }
    return {
      kind: "unknown",
      label: "未知",
      tip: "状态暂时无法确认",
      holdingUnknown,
    };
  }
  return {
    kind: "unknown",
    label: "未知",
    tip: holdingUnknown ? "持有状态与连接状态暂时无法确认" : "状态暂时无法确认",
    holdingUnknown,
  };
}

/** 排序选项与文案：严格按任务书 §3 与能力门生成。 */
export interface M1SortOption {
  value: string;
  field: M1AgentSortField | M1FinanceSortField | M1DeviceSortField;
  direction: M1SortDirection;
  label: string;
  dirLabel: string;
}

export function sortOptionsForSegment(
  segment: M1DataSegment,
  capabilities?: M1AgentDataCapabilities,
): readonly M1SortOption[] {
  if (segment === "agents") {
    const list: M1SortOption[] = [
      { value: "BOUND_CUSTOMER_COUNT:DESC", field: "BOUND_CUSTOMER_COUNT", direction: "DESC", label: "当前客户 · 从多到少", dirLabel: "从多到少" },
      { value: "BOUND_CUSTOMER_COUNT:ASC", field: "BOUND_CUSTOMER_COUNT", direction: "ASC", label: "当前客户 · 从少到多", dirLabel: "从少到多" },
      { value: "ACTIVE_CUSTOMER_COUNT:DESC", field: "ACTIVE_CUSTOMER_COUNT", direction: "DESC", label: "30 天活跃 · 从多到少", dirLabel: "从多到少" },
      { value: "ACTIVE_CUSTOMER_COUNT:ASC", field: "ACTIVE_CUSTOMER_COUNT", direction: "ASC", label: "30 天活跃 · 从少到多", dirLabel: "从少到多" },
    ];
    if (capabilities?.agentTodo) {
      list.push(
        { value: "WAITING_REPLY_COUNT:DESC", field: "WAITING_REPLY_COUNT", direction: "DESC", label: "待回复 · 从多到少", dirLabel: "从多到少" },
        { value: "DUE_COUNT:DESC", field: "DUE_COUNT", direction: "DESC", label: "待维护 · 从多到少", dirLabel: "从多到少" },
      );
    }
    list.push(
      { value: "FIRST_CONFIRMED_CUSTOMER_COUNT:DESC", field: "FIRST_CONFIRMED_CUSTOMER_COUNT", direction: "DESC", label: "已首充 · 从多到少", dirLabel: "从多到少" },
      { value: "FIRST_CONFIRMED_CUSTOMER_COUNT:ASC", field: "FIRST_CONFIRMED_CUSTOMER_COUNT", direction: "ASC", label: "已首充 · 从少到多", dirLabel: "从少到多" },
      { value: "DEVICE_COUNT:DESC", field: "DEVICE_COUNT", direction: "DESC", label: "设备 · 从多到少", dirLabel: "从多到少" },
      { value: "DEVICE_COUNT:ASC", field: "DEVICE_COUNT", direction: "ASC", label: "设备 · 从少到多", dirLabel: "从少到多" },
      { value: "PERSONAL_DEPOSIT:DESC", field: "PERSONAL_DEPOSIT", direction: "DESC", label: "客户累计充值 · 从多到少", dirLabel: "从多到少" },
      { value: "PERSONAL_DEPOSIT:ASC", field: "PERSONAL_DEPOSIT", direction: "ASC", label: "客户累计充值 · 从少到多", dirLabel: "从少到多" },
    );
    return list;
  }
  if (segment === "finance") {
    return [
      { value: "SUCCEEDED_AT:DESC", field: "SUCCEEDED_AT", direction: "DESC", label: "成功时间 · 从近到远", dirLabel: "从近到远" },
      { value: "SUCCEEDED_AT:ASC", field: "SUCCEEDED_AT", direction: "ASC", label: "成功时间 · 从远到近", dirLabel: "从远到近" },
      { value: "AMOUNT:DESC", field: "AMOUNT", direction: "DESC", label: "金额 · 从高到低", dirLabel: "从高到低" },
      { value: "AMOUNT:ASC", field: "AMOUNT", direction: "ASC", label: "金额 · 从低到高", dirLabel: "从低到高" },
    ];
  }
  return [
    { value: "HASHRATE:DESC", field: "HASHRATE", direction: "DESC", label: "算力 · 从高到低", dirLabel: "从高到低" },
    { value: "HASHRATE:ASC", field: "HASHRATE", direction: "ASC", label: "算力 · 从低到高", dirLabel: "从低到高" },
    { value: "LAST_ACTIVE_AT:DESC", field: "LAST_ACTIVE_AT", direction: "DESC", label: "客户最近活动 · 从近到远", dirLabel: "从近到远" },
    { value: "LAST_ACTIVE_AT:ASC", field: "LAST_ACTIVE_AT", direction: "ASC", label: "客户最近活动 · 从远到近", dirLabel: "从远到近" },
    { value: "DEVICE_COUNT:DESC", field: "DEVICE_COUNT", direction: "DESC", label: "客户设备数 · 从多到少", dirLabel: "从多到少" },
    { value: "DEVICE_COUNT:ASC", field: "DEVICE_COUNT", direction: "ASC", label: "客户设备数 · 从少到多", dirLabel: "从少到多" },
  ];
}

export function defaultSortForSegment(segment: M1DataSegment): {
  field: M1AgentSortField | M1FinanceSortField | M1DeviceSortField;
  direction: M1SortDirection;
} {
  if (segment === "finance") return { field: "SUCCEEDED_AT", direction: "DESC" };
  if (segment === "devices") return { field: "HASHRATE", direction: "DESC" };
  return { field: "BOUND_CUSTOMER_COUNT", direction: "DESC" };
}

/**
 * M1 列选择器包装器（不改动 app/components/rd/table.tsx）：
 * - 存储层：用 defaultVisible 决定哪些可选列默认显示（extra: !defaultVisible），不带 unavailable 以免能力门切换丢失用户记忆；
 * - 展示层：把所有非锁定列标为 extra: true 并附加当前 unavailable 态，使 ColumnPicker 的「显示更多列 · 已选 N」
 *   准确统计已勾选的可选列数，与原型完全一致。
 */
export interface M1TableColumnDef {
  key: string;
  label: string;
  locked?: string;
  defaultVisible?: boolean;
  unavailable?: boolean | string;
  group?: string;
}

export function useM1TableColumns(
  tableId: string,
  defs: readonly M1TableColumnDef[],
  temporaryVisible?: readonly string[],
): TableColumns {
  const storageDefs = useMemo<TableColumn[]>(
    () =>
      defs.map((col) => ({
        key: col.key,
        label: col.label,
        locked: col.locked,
        extra: !col.locked && !col.defaultVisible ? true : undefined,
        group: col.group,
      })),
    [defs],
  );

  const base = useTableColumns(tableId, storageDefs, temporaryVisible);

  const pickerDefs = useMemo<TableColumn[]>(
    () =>
      defs.map((col) => ({
        key: col.key,
        label: col.label,
        locked: col.locked,
        extra: !col.locked ? true : undefined,
        unavailable: col.unavailable,
        group: col.group,
      })),
    [defs],
  );

  return useMemo<TableColumns>(() => {
    const unavailableKeys = new Set(defs.filter((col) => Boolean(col.unavailable)).map((col) => col.key));
    const isVisible = (key: string) => !unavailableKeys.has(key) && base.isVisible(key);
    const extraSelected = pickerDefs.filter((col) => col.extra && !col.unavailable && isVisible(col.key)).length;
    return {
      all: pickerDefs,
      extraSelected,
      isVisible,
      custom: base.custom,
      setVisible: base.setVisible,
      toggle: (key: string) => {
        if (!unavailableKeys.has(key)) base.toggle(key);
      },
      reset: base.reset,
    };
  }, [base, defs, pickerDefs]);
}
