import { useEffect } from "react";
import { useTableColumns, type TableColumn } from "@/app/components/rd";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { DEFAULT_TEAM_WINDOW, TEAM_GROWTH_SUPPORTED, type TeamWindow } from "@/lib/admin/team-statistics";

export const TEAM_GROWTH_COLUMNS = ["recentTeamAmount", "recentDirectAmount", "recentDirectPaidCount"] as const;

// 列键不随窗口、权限和能力变化。完整定义用于读取旧偏好，筛掉不可选列后再交给选择器。
export function teamGrowthColumns(window: TeamWindow = DEFAULT_TEAM_WINDOW, supported = TEAM_GROWTH_SUPPORTED): TableColumn[] {
  const prefix = window === "7d" ? "近 7 天" : "近 30 天";
  const labels = ["新增订单额", "直接新增订单额", "直接新付费人数"];
  return TEAM_GROWTH_COLUMNS.map((key, index) => ({
    key,
    label: `${prefix} ${labels[index]}`,
    extra: true,
    group: "团队",
    ...(supported ? {} : { unavailable: "暂未开放" }),
  }));
}

const previous = {
  "c1-users-v4": ["c1-users-v3", "c1-users-v2", "c1-users"],
  "m1-personal-customers-v2": ["m1-personal-customers-v1"],
  "m1-analytics-customers-v2": ["m1-analytics-customers-v1"],
  "invitees-members-v2": ["invitees-members-v1", "invitees-members"],
  "detail-team-members-v2": [],
  "analysis-team-members-v1": [],
};

// 旧偏好记录的是隐藏列。先迁移再由 useTableColumns 按当前列定义读取和校验。
export function useTeamTableColumns(table: keyof typeof previous, columns: readonly TableColumn[], temporaryVisible?: readonly string[]) {
  const adminId = useAdminAuth(state => state.session?.adminId);
  const key = (id: string) => `nexion-admin-table-columns-v1:${adminId}:${id}`;
  const defaultHidden = columns.filter(c => c.extra).map(c => c.key);
  useEffect(() => {
    if (!adminId) return;
    try {
      if (localStorage.getItem(key(table)) !== null) return;
      for (const old of previous[table]) {
        const saved: unknown = JSON.parse(localStorage.getItem(key(old)) ?? "null");
        if (table.startsWith("m1-") && saved && typeof saved === "object" && "preset" in saved && Array.isArray(saved.preset)) {
          // 组合存可见键，旧组合原样保留就不会选中新列；键的校验仍由 useTableColumns 做。
          localStorage.setItem(key(table), JSON.stringify({ preset: saved.preset }));
          break;
        }
        if (!Array.isArray(saved) || !saved.every(item => typeof item === "string")) continue;
        const added = table.startsWith("m1-") || old === "c1-users-v3" ? TEAM_GROWTH_COLUMNS
          : table === "c1-users-v4" ? defaultHidden.filter(id => id !== "device" && (id !== "registered" || old === "c1-users"))
          : defaultHidden.filter(id => id !== "funds" && id !== "login");
        const hidden = old === "c1-users" ? saved.filter(id => id === "device" || id === "advisor") : saved;
        localStorage.setItem(key(table), JSON.stringify([...new Set([...hidden, ...added])]));
        break;
      }
    } catch {
      // 存储不可用时沿用默认列。
    }
    // 每账号、每张表只在读取偏好前迁移，权限变化不重写选择。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminId, table]);
  const choices = useTableColumns(table, columns, temporaryVisible);
  const available = (id: string) => TEAM_GROWTH_SUPPORTED || !TEAM_GROWTH_COLUMNS.some(key => key === id);
  const all = choices.all.map(column => available(column.key) ? column : { ...column, unavailable: column.unavailable ?? "暂未开放" });
  return {
    ...choices, all, isVisible: (id: string) => available(id) && choices.isVisible(id),
    extraSelected: all.filter(column => column.extra && available(column.key) && choices.isVisible(column.key)).length,
    reset: () => {
      choices.reset();
      // 通用重置会移除键。明确记下新版默认值，避免下次打开又从旧版恢复。
      try { if (adminId) localStorage.setItem(key(table), JSON.stringify(table.startsWith("m1-") ? { preset: [] } : defaultHidden)); } catch { /* 仅在本次生效 */ }
    },
  };
}
