"use client";

import { useEffect, useState } from "react";
import type { TableColumn, TableColumns } from "@/app/components/rd";
import { M1_DEVICE_COLUMNS as deviceKeys, useTeamTableColumns } from "@/app/components/invitation/team-columns";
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

/** 同一张表的偏好不随能力加载、团队权限变化而重置。首页入口只覆盖本次初始选择。 */
export function useM1CustomerColumns(tableId: "m1-personal-customers-v3" | "m1-analytics-customers-v3", definitions: readonly TableColumn[],
  showTeam: boolean, devices: CapabilityStatus | undefined, disabled: boolean, entryPreset?: string | null) {
  const [entry] = useState(entryPreset);
  const temporary = entry === "team" && showTeam ? teamColumns : entry === "devices" && devices === "supported" ? deviceKeys : undefined;
  // 用完整键集读写偏好，避免未开放列在恢复时被当成新选中的列；只给选择器和表格当前可用的投影。
  const choices = useTeamTableColumns(tableId, definitions.map(column => column.unavailable ? { ...column, unavailable: undefined } : column), temporary);
  const [initialized, setInitialized] = useState(false);
  useEffect(() => setInitialized(true), []);
  // 能力未返回时展示层会隐藏设备列，首读要看隐藏前的选列，且只看本表有的列。
  const waitingForDevices = devices === undefined && definitions.some(column =>
    deviceKeys.some(key => key === column.key) && choices.isVisible(column.key));
  const all = definitions.flatMap(column => {
    if (deviceKeys.some(key => key === column.key)) return [{ ...column, unavailable: deviceColumnUnavailable(devices) }];
    return showTeam || !column.extra ? [column] : [];
  });
  const available = all.filter(column => column.extra && !column.locked && !column.unavailable).map(column => column.key);
  const isVisible = (key: string) => all.some(column => column.key === key && !column.unavailable) && choices.isVisible(key);
  const visible = available.filter(isVisible);
  const columns = { ...choices, all, isVisible, extraSelected: visible.length };
  const presets = [
    { key: "team", label: CUSTOMER_PRESET_LABELS.fission, columns: teamColumns },
    devicePreset(devices),
  ];
  const active = columns.custom ? "custom" : matchCustomerPreset(visible, distinctCustomerPresets(presets, available));
  return {
    columns, columnsReady: initialized && !waitingForDevices,
    controls: <CustomerPresets showLabel presets={presets} availableOptionalColumns={available} active={active}
      disabled={disabled} onApply={preset => columns.setVisible(preset.columns)} />,
  };
}
