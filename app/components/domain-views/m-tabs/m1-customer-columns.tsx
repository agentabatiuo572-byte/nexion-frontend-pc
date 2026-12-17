"use client";

import type { TableColumn } from "@/app/components/rd";
import { useTeamTableColumns } from "@/app/components/invitation/team-columns";
import { CUSTOMER_PRESET_LABELS, CustomerPresets, distinctCustomerPresets, matchCustomerPreset, type CustomerPresetOption } from "./customer-presets";

const teamColumns = ["teamAmount", "directTeam", "indirectTeam", "firstSevenTeam", "selfPayment"];
const presets: readonly CustomerPresetOption[] = [
  { key: "service", label: CUSTOMER_PRESET_LABELS.service, columns: [] },
  { key: "funds", label: CUSTOMER_PRESET_LABELS.funds, columns: [] },
  { key: "team", label: CUSTOMER_PRESET_LABELS.fission, columns: teamColumns },
  { key: "devices", label: CUSTOMER_PRESET_LABELS.devices, columns: [], unavailable: true },
];

/** 两张表共用组合定义，按账号和表分别迁移、记忆。只有可用的首页组合能覆盖本次初始选择。 */
export function useM1CustomerColumns(tableId: "m1-personal-customers-v2" | "m1-analytics-customers-v2", definitions: readonly TableColumn[], showTeam: boolean, disabled: boolean, entryPreset?: string | null) {
  const columns = useTeamTableColumns(tableId, definitions, showTeam && entryPreset === "team" ? teamColumns : undefined);
  const available = showTeam ? columns.all.filter(column => column.extra && !column.locked && !column.unavailable).map(column => column.key) : [];
  const active = columns.custom ? "custom" : matchCustomerPreset(available.filter(columns.isVisible), distinctCustomerPresets(presets, available));
  return {
    columns,
    controls: <CustomerPresets showLabel presets={presets} availableOptionalColumns={available} active={active}
      disabled={disabled} onApply={preset => columns.setVisible(preset.columns)} />,
  };
}
