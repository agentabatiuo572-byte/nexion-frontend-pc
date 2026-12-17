import type { AnalysisScope } from "@/lib/admin/team-analysis-client";
import type { useReach } from "./use-reach";
import { supportHomeReturnHref } from "./support-home";

export const TEAM_TITLES = { userTeam: "团队分析", customerTeam: "客户团队分析" } as const;
export const teamTitle = (scope: AnalysisScope) => TEAM_TITLES[scope === "support" ? "customerTeam" : "userTeam"];

export function teamTabType(path: string) {
  if (/^\/users\/search\/[^/]+\/team$/.test(path)) return "userTeam";
  if (/^\/service\/customers\/[^/]+\/team$/.test(path)) return "customerTeam";
}

export function teamPageName(path: string) {
  const kind = teamTabType(path);
  return kind && TEAM_TITLES[kind];
}

type Reach = ReturnType<typeof useReach>;

/** 目标编号来自已授权的根、成员或上级。换人只转交最初来源，不传当前名单条件。 */
export function teamHref(scope: AnalysisScope, target: string, reach: Reach, source?: string, tripId?: string) {
  if (!target || /[/?#]/.test(target)) return null;
  const path = scope === "support" ? `/service/customers/${target}/team` : `/users/search/${target}/team`;
  if (!reach(path)) return null;
  if (!source) return path;
  const params = new URLSearchParams({ returnTo: source });
  if (tripId) params.set("teamTrip", tripId);
  return `${path}?${params}`;
}

/** PG-17：仅接受同域档案、来源表和客服首页，不接受上一个分析页。 */
export function teamSource(scope: AnalysisScope, href: string | null, reach: Reach) {
  if (!href || !href.startsWith("/") || href.startsWith("//") || href.includes("\\")) return;
  const url = new URL(href, "https://console.invalid");
  const path = href.split(/[?#]/, 1)[0];
  if (url.pathname !== path) return;
  if (scope === "c1") {
    if (path === "/users/search" && reach(path, "user_c1_read")) return { href, name: "用户列表" };
    if (/^\/users\/search\/U?\d+$/.test(path) && reach(path, "user_c1hub_read")) return { href, name: "用户详情", detail: true };
  } else {
    const home = supportHomeReturnHref(href);
    if (home && reach("/", ["service_m1_read", "service_m3_read"])) return { href: home, name: "今日概览" };
    if (/^\/service\/customers\/[1-9]\d*$/.test(path) && reach(path, ["service_m1_read", "service_m3_read"])) {
      return { href, name: "完整客户档案", detail: true };
    }
    if (path !== "/service/overview" || !reach(path, "service_m1_read")) return;
    const view = url.searchParams.get("view");
    if (view === "mine" || view === "my-customers") return { href, name: "我的客户" };
    if (view === "customers" || (view === "my-data" || view === "data") && url.searchParams.get("dataset") === "CUSTOMERS") {
      return { href, name: "客户统计" };
    }
  }
}
