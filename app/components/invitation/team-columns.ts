import { useEffect } from "react";
import { useTableColumns, type TableColumn } from "@/app/components/rd";
import { useAdminAuth } from "@/lib/store/admin-auth";
import type { CapabilityStatus } from "@/lib/admin/support-home-capabilities";
import { DEFAULT_TEAM_WINDOW, type TeamContext, type TeamWindow } from "@/lib/admin/team-statistics";

export const TEAM_GROWTH_COLUMNS = ["recentTeamAmount", "recentDirectAmount", "recentDirectPaidCount"] as const;
export const M1_DEVICE_COLUMNS = ["heldDevices", "onlineDevices"] as const;
export const M1_ACTIVITY_COLUMNS = ["activityLast", "activityDays30", "activityOnline", "activityService", "activityBalance", "activityTimes"] as const;

// 列键不随窗口变化。未开放的列保留在选择器里，不参与选择和记忆；未开放时不带具体窗口名（F2 / ST-20）。
export function teamGrowthColumns(window: TeamWindow = DEFAULT_TEAM_WINDOW, capability?: CapabilityStatus, team?: TeamContext): TableColumn[] {
  // 二期行已显示、同版增长尚在补读时，不能把未请求的值当作「暂未开放」。
  const supported = capability === "supported" && (team?.mode !== "PUBLISHED" || team.growthCapability === "supported");
  const unavailable = capability === "unsupported" ? "暂未开放" : capability === "failed" ? "读取失败" : "正在加载…";
  const prefix = window === "7d" ? "近 7 天" : "近 30 天";
  const labels = ["新增订单额", "直接新增订单额", "直接新付费人数"];
  return TEAM_GROWTH_COLUMNS.map((key, index) => ({
    key,
    label: supported ? `${prefix} ${labels[index]}` : `近期${labels[index]}`,
    extra: true,
    group: "团队",
    ...(supported ? {} : { unavailable }),
  }));
}

const previous = {
  "c1-users-v4": ["c1-users-v3", "c1-users-v2", "c1-users"],
  "m1-personal-customers-v3": ["m1-personal-customers-v2", "m1-personal-customers-v1"],
  "m1-analytics-customers-v4": ["m1-analytics-customers-v3", "m1-analytics-customers-v2", "m1-analytics-customers-v1"],
  "invitees-members-v2": ["invitees-members-v1", "invitees-members"],
  "detail-team-members-v2": [],
  "analysis-team-members-v1": [],
};

// 旧偏好记录的是隐藏列。先迁移再由 useTableColumns 按当前列定义读取和校验。
export function useTeamTableColumns(table: keyof typeof previous, columns: readonly TableColumn[], temporaryVisible?: readonly string[]) {
  const adminId = useAdminAuth(state => state.session?.adminId);
  const key = (id: string) => `nexion-admin-table-columns-v1:${adminId}:${id}`;
  // C1 四期未开放时沿用原表的偏好键。M1 的设备列不依赖团队权限，两种权限共用同一个新版偏好。
  const growth = columns.some(column => column.key === TEAM_GROWTH_COLUMNS[0] && !column.unavailable);
  const [storageId, ...older] = !growth && table === "c1-users-v4"
    ? previous[table] : [table, ...previous[table]];
  const defaultHidden = columns.filter(c => c.extra && !c.unavailable).map(c => c.key);
  useEffect(() => {
    if (!adminId) return;
    try {
      if (localStorage.getItem(key(storageId)) !== null) return;
      for (const old of older) {
        const saved: unknown = JSON.parse(localStorage.getItem(key(old)) ?? "null");
        if (table.startsWith("m1-") && saved && typeof saved === "object" && "preset" in saved && Array.isArray(saved.preset)) {
          // 组合存可见键，旧组合原样保留就不会选中新列；键的校验仍由 useTableColumns 做。
          localStorage.setItem(key(storageId), JSON.stringify({ preset: saved.preset }));
          break;
        }
        if (!Array.isArray(saved) || !saved.every(item => typeof item === "string")) continue;
        const added = table === "m1-analytics-customers-v4"
          ? [...(old.endsWith("-v1") ? TEAM_GROWTH_COLUMNS : []), ...(old.endsWith("-v1") || old.endsWith("-v2") ? M1_DEVICE_COLUMNS : []), ...M1_ACTIVITY_COLUMNS]
          : table.startsWith("m1-")
          ? [...(old.endsWith("-v1") ? TEAM_GROWTH_COLUMNS : []), ...M1_DEVICE_COLUMNS]
          : old === "c1-users-v3" ? TEAM_GROWTH_COLUMNS
          : table === "c1-users-v4" ? defaultHidden.filter(id => id !== "device" && (id !== "registered" || old === "c1-users"))
          : defaultHidden.filter(id => id !== "funds" && id !== "login");
        const hidden = old === "c1-users" ? saved.filter(id => id === "device" || id === "advisor") : saved;
        localStorage.setItem(key(storageId), JSON.stringify([...new Set([...hidden, ...added])]));
        break;
      }
    } catch {
      // 存储不可用时沿用默认列。
    }
    // 每账号、每张表只在读取偏好前迁移，权限变化不重写选择。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminId, storageId]);
  const choices = useTableColumns(storageId, columns, temporaryVisible);
  return {
    ...choices,
    reset: () => {
      choices.reset();
      // 通用重置会移除键。明确记下新版默认值，避免下次打开又从旧版恢复。
      try { if (adminId) localStorage.setItem(key(storageId), JSON.stringify(table.startsWith("m1-") ? { preset: [] } : defaultHidden)); } catch { /* 仅在本次生效 */ }
    },
  };
}
