import { useEffect } from "react";
import { useTableColumns, type TableColumn } from "@/app/components/rd";
import { useAdminAuth } from "@/lib/store/admin-auth";

const previous = {
  "c1-users-v3": ["c1-users-v2", "c1-users"],
  "invitees-members-v2": ["invitees-members-v1", "invitees-members"],
  "detail-team-members-v2": [],
  "analysis-team-members-v1": [],
};

// 旧偏好记录的是隐藏列。先迁移再由 useTableColumns 按当前列定义读取和校验。
export function useTeamTableColumns(table: keyof typeof previous, columns: readonly TableColumn[]) {
  const adminId = useAdminAuth(state => state.session?.adminId);
  const key = (id: string) => `nexion-admin-table-columns-v1:${adminId}:${id}`;
  const defaultHidden = columns.filter(c => c.extra).map(c => c.key);
  useEffect(() => {
    if (!adminId) return;
    try {
      if (localStorage.getItem(key(table)) !== null) return;
      for (const old of previous[table]) {
        const saved: unknown = JSON.parse(localStorage.getItem(key(old)) ?? "null");
        if (!Array.isArray(saved) || !saved.every(item => typeof item === "string")) continue;
        const added = table === "c1-users-v3"
          ? defaultHidden.filter(id => id !== "device" && (id !== "registered" || old === "c1-users"))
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
  const choices = useTableColumns(table, columns);
  return {
    ...choices,
    reset: () => {
      choices.reset();
      // 通用重置会移除键。明确记下新版默认值，避免下次打开又从旧版恢复。
      try { if (adminId) localStorage.setItem(key(table), JSON.stringify(defaultHidden)); } catch { /* 仅在本次生效 */ }
    },
  };
}
