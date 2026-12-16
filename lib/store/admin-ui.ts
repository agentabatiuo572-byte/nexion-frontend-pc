// 后台 UI 状态 — 侧栏折叠 / 分组展开 / 表格密度 / 过滤。
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

export type Density = "normal" | "dense";
export const DEFAULT_EXPANDED_GROUPS: string[] = [];

/** 侧栏采用手风琴语义：同一时刻最多展开一个域，再次点击该域时全部折叠。 */
export function nextExpandedGroups(current: string[], code: string): string[] {
  return current.includes(code) ? [] : [code];
}

// 展开组只属于当前会话。独立于 persist，登录和权限变化时重置不触发偏好写入。
export const useSidebarGroups = create<{
  expandedGroups: string[];
  toggleGroup: (code: string) => void;
  setExpanded: (codes: string[]) => void;
}>()((set) => ({
  expandedGroups: [...DEFAULT_EXPANDED_GROUPS],
  toggleGroup: (code) => set(s => ({ expandedGroups: nextExpandedGroups(s.expandedGroups, code) })),
  setExpanded: (codes) => set({ expandedGroups: codes.slice(-1) }),
}));

interface AdminUiState {
  sidebarCollapsed: boolean;
  density: Density;
  toggleSidebar: () => void;
  setSidebar: (collapsed: boolean) => void;
  setDensity: (d: Density) => void;
}

export const useAdminUi = create<AdminUiState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      density: "normal",
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setSidebar: (collapsed) => set({ sidebarCollapsed: collapsed }),
      setDensity: (density) => set({ density }),
    }),
    {
      name: "nexion-admin-ui-v1",
      storage: createJSONStorage(() => localStorage),
      version: 3,
      migrate: (persistedState) => {
        const { expandedGroups: _legacy, ...preferences } = (persistedState ?? {}) as Partial<AdminUiState> & { expandedGroups?: string[] };
        return preferences;
      },
    },
  ),
);
