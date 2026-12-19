"use client";

import { useEffect, useState } from "react";
import type { TableColumn, TableColumns } from "@/app/components/rd";
import { M1_ACTIVITY_COLUMNS as activityKeys, M1_DEVICE_COLUMNS as deviceKeys, useTeamTableColumns } from "@/app/components/invitation/team-columns";
import { TeamDash } from "@/app/components/invitation/team-cells";
import { customerDeviceValues, type SupportCustomer } from "@/lib/admin/m-support-client";
import { deviceColumnUnavailable, type CapabilityStatus } from "@/lib/admin/support-home-capabilities";
import { fmtNum } from "@/lib/format";
import { CUSTOMER_PRESET_LABELS, CustomerPresets, distinctCustomerPresets, matchCustomerPreset, type CustomerPresetOption } from "./customer-presets";

const teamColumns = ["teamAmount", "directTeam", "indirectTeam", "firstSevenTeam", "selfPayment"];
export const deviceColumns = [
  { key: deviceKeys[0], label: "持有设备", extra: true, group: "设备" },
  { key: deviceKeys[1], label: "在网", extra: true, group: "设备" },
] as const;

/**
 * B352 能力开关（30 天活跃天数、在线状态、最近登录、沉睡标黄）。
 * 后端 B352 上线后由接线 worker 接真实能力探测结果并填充 readCustomerActivityB352。
 */
export const M1_ACTIVITY_B352_ENABLED = false;

export interface CustomerActivityB352Fields {
  /** 近 N 天活跃天数（含今天，业务日去重）。 */
  activeDays?: number | null;
  /** 活跃天数窗口（默认 30 天）。 */
  activeWindowDays?: number | null;
  /** 采集覆盖状态；PARTIAL 表示覆盖不全，悬停标明原因。 */
  activeDaysCoverage?: "COMPLETE" | "PARTIAL" | "UNKNOWN" | "FAILED" | null;
  /** 实时在线状态。 */
  onlineState?: "ONLINE" | "OFFLINE" | "UNKNOWN" | "FAILED" | null;
  /** 最近登录时间（ISO 或业务时间字符串）。 */
  lastLoginAt?: string | null;
  /** false 表示从未登录；null/undefined 表示未区分。 */
  everLoggedIn?: boolean | null;
  /** 是否沉睡（由后端按 M5 规则判定，前端不拿 30 天猜测）。 */
  dormant?: boolean | null;
  /** 后端下发的沉睡天数阈值（仅用于顶部说明条，不硬编码）。 */
  dormantDays?: number | null;
}

/** B352 字段读取占位：未开启时恒返回 null；接线时在此映射到后端字段。 */
export function readCustomerActivityB352(_row: unknown): CustomerActivityB352Fields | null {
  if (!M1_ACTIVITY_B352_ENABLED) return null;
  return null;
}

export function activityColumns(b352Enabled = M1_ACTIVITY_B352_ENABLED): readonly TableColumn[] {
  const days30: TableColumn = {
    key: "activityDays30",
    label: "30 天活跃天数",
    extra: true,
    group: "活跃",
    ...(b352Enabled ? {} : { unavailable: "暂未开放" }),
  };
  const online: TableColumn = {
    key: "activityOnline",
    label: "在线、最近登录",
    extra: true,
    group: "活跃",
    ...(b352Enabled ? {} : { unavailable: "暂未开放" }),
  };
  const core: readonly TableColumn[] = [
    { key: "activityLast", label: "最近活动、距今几天", extra: true, group: "活跃" },
    { key: "activityService", label: "服务状态、下次维护", extra: true, group: "活跃" },
    { key: "activityBalance", label: "余额", extra: true, group: "活跃" },
    { key: "activityTimes", label: "注册、绑定时间", extra: true, group: "活跃" },
  ];
  return b352Enabled ? [core[0], days30, online, core[1], core[2], core[3]] : [...core, days30, online];
}

const ACTIVITY_PRESET_BASE = ["activityLast", "activityService", "activityBalance", "activityTimes"] as const;
const ACTIVITY_PRESET_BASE_WITH_DEVICE = ["activityLast", "activityService", "activityBalance", "activityTimes", "heldDevices"] as const;
const ACTIVITY_PRESET_B352 = ["activityLast", "activityDays30", "activityOnline", "activityService", "activityBalance", "activityTimes"] as const;
const ACTIVITY_PRESET_B352_WITH_DEVICE = ["activityLast", "activityDays30", "activityOnline", "activityService", "activityBalance", "activityTimes", "heldDevices"] as const;

const ACTIVITY_LOCKED_COLUMNS: readonly TableColumn[] = [
  { key: "customer", label: "客户", locked: "第一列不能关" },
  { key: "advisor", label: "专属客服", locked: "专属客服列不能关" },
  { key: "actions", label: "操作", locked: "操作列不能关" },
];

export function hasVisibleActivityColumn(columns: TableColumns): boolean {
  return activityKeys.some(key => columns.isVisible(key));
}

export function activityPreset(devices?: CapabilityStatus, b352Enabled = M1_ACTIVITY_B352_ENABLED): CustomerPresetOption {
  const columns = b352Enabled
    ? (devices === "supported" ? ACTIVITY_PRESET_B352_WITH_DEVICE : ACTIVITY_PRESET_B352)
    : (devices === "supported" ? ACTIVITY_PRESET_BASE_WITH_DEVICE : ACTIVITY_PRESET_BASE);
  return { key: "activity", label: CUSTOMER_PRESET_LABELS.activity, columns };
}

export function devicePreset(status?: CapabilityStatus): CustomerPresetOption {
  return { key: "devices", label: CUSTOMER_PRESET_LABELS.devices, columns: deviceKeys,
    unavailable: status !== "supported", unavailableLabel: deviceColumnUnavailable(status) };
}

export function visibleDeviceColumns(columns: TableColumns) {
  return deviceColumns.filter(column => columns.isVisible(column.key));
}

export function deviceCell(key: typeof deviceKeys[number], counts: SupportCustomer["deviceCounts"]) {
  if (!counts) return <TeamDash />;
  const values = customerDeviceValues(counts);
  const held = key === "heldDevices";
  const value = held ? values.deviceHeldCount : values.deviceOnlineCount;
  return value === null ? <TeamDash reason={held ? values.deviceHeldReason : values.deviceOnlineReason} /> : `${fmtNum(value)} 台`;
}

/** 同一张表的偏好不随能力加载、团队权限变化而重置。首页入口或 preset=activity 只覆盖本次初始选择。 */
export function useM1CustomerColumns(
  tableId: "m1-personal-customers-v3" | "m1-analytics-customers-v4",
  definitions: readonly TableColumn[],
  showTeam: boolean,
  devices: CapabilityStatus | undefined,
  disabled: boolean,
  entryPreset?: string | null,
  b352Enabled = M1_ACTIVITY_B352_ENABLED,
) {
  const [entry, setEntry] = useState(entryPreset);
  const hasActivity = tableId === "m1-analytics-customers-v4" && definitions.some(column => activityKeys.some(key => key === column.key));
  const activityEntryCols = b352Enabled
    ? (devices === "supported" ? ACTIVITY_PRESET_B352_WITH_DEVICE : ACTIVITY_PRESET_B352)
    : (devices === "supported" ? ACTIVITY_PRESET_BASE_WITH_DEVICE : ACTIVITY_PRESET_BASE);
  const temporary = entry === "team" && showTeam
    ? teamColumns
    : entry === "devices" && devices === "supported"
      ? deviceKeys
      : entry === "activity" && hasActivity
        ? activityEntryCols
        : undefined;
  // 用完整键集读写偏好，避免未开放列在恢复时被当成新选中的列；只给选择器和表格当前可用的投影。
  const choices = useTeamTableColumns(tableId, definitions.map(column => column.unavailable ? { ...column, unavailable: undefined } : column), temporary);
  // 与 useTableColumns 同一轮 effect 应用入口组合，避免先按旧设备列查一遍。
  const [applied, setApplied] = useState<{ temporary?: readonly string[] }>();
  useEffect(() => setApplied({ temporary }), [temporary]);
  // 能力未返回时展示层会隐藏设备列，首读要看隐藏前的选列，且只看本表有的列。
  const waitingForDevices = devices === undefined && definitions.some(column =>
    deviceKeys.some(key => key === column.key) && (choices.isVisible(column.key) || (entry === "activity" && hasActivity)));
  const projected = definitions.flatMap(column => {
    if (deviceKeys.some(key => key === column.key)) return [{ ...column, unavailable: deviceColumnUnavailable(devices) }];
    if (activityKeys.some(key => key === column.key)) return [column];
    return showTeam || !column.extra ? [column] : [];
  });
  const available = projected.filter(column => column.extra && !column.locked && !column.unavailable).map(column => column.key);
  const isVisible = (key: string) => projected.some(column => column.key === key && !column.unavailable) && choices.isVisible(key);
  const visible = available.filter(isVisible);
  const isActivityMode = hasActivity && activityKeys.some(isVisible);
  const all = isActivityMode
    ? [
        ...ACTIVITY_LOCKED_COLUMNS,
        ...projected.filter(column => !column.locked && column.group === "活跃"),
        ...projected.filter(column => !column.locked && column.group === "设备"),
        ...projected.filter(column => !column.locked && column.group !== "活跃" && column.group !== "设备"),
      ]
    : projected;
  // 用户自己改了列，入口组合就到此为止：刚存下的选择接着生效，刷新和返回都不再套用入口组合。
  const columns = { ...choices, all, isVisible, extraSelected: visible.length,
    setVisible: (keys: readonly string[]) => { choices.setVisible(keys); setEntry(null); },
    toggle: (key: string) => { choices.toggle(key); setEntry(null); },
    reset: () => { choices.reset(); setEntry(null); } };
  const presets = [
    { key: "team", label: CUSTOMER_PRESET_LABELS.fission, columns: teamColumns },
    devicePreset(devices),
    ...(hasActivity ? [activityPreset(devices, b352Enabled)] : []),
  ];
  const active = columns.custom ? "custom" : matchCustomerPreset(visible, distinctCustomerPresets(presets, available));
  return {
    columns,
    columnsReady: !!applied && applied.temporary === temporary && !waitingForDevices,
    isActivityMode,
    entry,
    setEntry,
    controls: <CustomerPresets showLabel presets={presets} availableOptionalColumns={available} active={active}
      disabled={disabled} onApply={preset => columns.setVisible(preset.columns)} />,
  };
}
