import { isBindingSource, type BindingSource } from "@/lib/admin/support-binding-sources";
import type { SupportCustomerFilter } from "@/lib/admin/m-support-client";
import type { TodoFilter } from "@/lib/admin/support-todo-route";
import type { SupportReadMode } from "@/lib/admin/session-role";
import type { useReach } from "./use-reach";

type Reach = ReturnType<typeof useReach>;
type Access = { authorities: readonly string[]; supportReadModes?: readonly string[] };
const WORKBENCH_READ = ["service_m1_read", "service_m3_read"];

/** 只选本次登录的首页版本，不授予数据范围。兼任切换只改变请求视角。 */
export function supportHomeVersion(session: Access | null | undefined, view?: string | null): SupportReadMode | "DEFAULT" {
  const modes = session?.supportReadModes;
  if (modes?.includes("ALL")) return "ALL";
  if (!session || !modes?.length || !WORKBENCH_READ.some(code => session.authorities.includes(code))) return "DEFAULT";
  if (modes.includes("MANAGED")) return view === "self" && modes.includes("PERSONAL") ? "PERSONAL" : "MANAGED";
  return modes.length === 1 && modes[0] === "PERSONAL" ? "PERSONAL" : "DEFAULT";
}

export const SUPPORT_OPPORTUNITIES = ["teamPaid", "paidNoInvites", "teamUnpaid", "pendingPayment", "growth7d"] as const;
export type SupportOpportunity = typeof SUPPORT_OPPORTUNITIES[number];
const PERFORMANCE_PERIODS = ["today", "week", "thisMonth", "lastMonth"] as const;
const PERSONAL_FILTERS = ["all", "reply", "first", "due"] as const;
export type SupportHomeState = {
  mode: ReturnType<typeof supportHomeVersion>;
  view?: "self";
  groupId?: string;
  opportunity?: SupportOpportunity;
  days?: "7" | "30";
  performancePeriod?: typeof PERFORMANCE_PERIODS[number];
  todoFilter?: typeof PERSONAL_FILTERS[number];
};

type Params = Pick<URLSearchParams, "getAll">;
function single(params: Params, key: string) {
  const values = params.getAll(key);
  return values.length === 1 ? values[0] : undefined;
}
function validId(id: string) {
  return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id));
}
function homeParams(params: Params) {
  const view = single(params, "view");
  const groupId = single(params, "groupId");
  const opportunity = single(params, "opportunity");
  const days = single(params, "days");
  return {
    days: days === "7" || days === "30" ? days : undefined,
    view: view === "self" ? view : undefined,
    groupId: groupId && validId(groupId) ? groupId : undefined,
    opportunity: SUPPORT_OPPORTUNITIES.find(value => value === opportunity),
    performancePeriod: PERFORMANCE_PERIODS.find(value => value === single(params, "performancePeriod")),
    todoFilter: PERSONAL_FILTERS.find(value => value === single(params, "todoFilter")),
  } as const;
}

/** 单组还要由首页对照当次服务端组目录核验，网址不是授权。 */
export function readSupportHomeState(session: Access | null | undefined, params: Params): SupportHomeState {
  const { view, groupId, opportunity, performancePeriod, todoFilter, days } = homeParams(params);
  const mode = supportHomeVersion(session, view);
  if (mode === "DEFAULT") return { mode };
  if (mode === "ALL") return { mode, days };
  return {
    mode, days,
    view: mode === "PERSONAL" && session?.supportReadModes?.includes("MANAGED") ? view : undefined,
    groupId: mode === "MANAGED" ? groupId : undefined,
    ...(mode === "PERSONAL" && { performancePeriod, todoFilter }),
    opportunity: opportunity === "pendingPayment" || session?.authorities.includes("service_customer_team_read") ? opportunity : undefined,
  };
}

export function supportHomeHref({ view, groupId, opportunity, performancePeriod, todoFilter, days }: Omit<SupportHomeState, "mode">) {
  const params = new URLSearchParams();
  if (view) params.set("view", view);
  if (groupId) params.set("groupId", groupId);
  if (opportunity) params.set("opportunity", opportunity);
  if (days) params.set("days", days);
  if (performancePeriod) params.set("performancePeriod", performancePeriod);
  if (todoFilter) params.set("todoFilter", todoFilter);
  return params.size ? `/?${params}` : "/";
}

/** ST-60：只从根路径的白名单状态重建地址，不转交原始 returnTo。 */
export function supportHomeReturnHref(value: string | null) {
  if (value === "/") return value;
  if (!value?.startsWith("/?") || value.includes("#")) return;
  const params = new URLSearchParams(value.slice(2));
  const state = homeParams(params);
  if (params.size !== Object.values(state).filter(Boolean).length) return;
  return supportHomeHref(state);
}

export function replacePersonalFilter(patch: Pick<SupportHomeState, "performancePeriod" | "todoFilter">) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(patch)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState(null, "", url);
}

type SessionTarget = { conversationNo: string } | { customerId: string; intent?: "maintenance" } | { tab: "unassigned" | "inbox" };
export function supportHomeSessionHref(state: SupportHomeState, reach: Reach, target: SessionTarget) {
  const path = "/service/sessions";
  if (state.mode === "DEFAULT" || !reach(path, "service_m3_read")) return null;
  const params = new URLSearchParams({ from: "overview", returnTo: supportHomeHref(state) });
  if ("conversationNo" in target) {
    if (!target.conversationNo) return null;
    params.set("conversationNo", target.conversationNo);
  } else if ("customerId" in target) {
    if (!validId(target.customerId) || (target.intent && !reach(path, "service_m3_write"))) return null;
    params.set("customerId", target.customerId);
    if (target.intent) params.set("intent", target.intent);
  } else if (target.tab === "unassigned") params.set("tab", target.tab);
  return `${path}?${params}`;
}

export function supportHomeProfileHref(state: SupportHomeState, reach: Reach, customerId: string, tab?: "funds" | "devices" | "records") {
  const path = `/service/customers/${customerId}`;
  if (state.mode === "DEFAULT" || !validId(customerId) || !reach(path, WORKBENCH_READ)) return null;
  const params = new URLSearchParams({ returnTo: supportHomeHref(state) });
  if (tab) params.set("tab", tab);
  return `${path}?${params}`;
}

export function supportHomeTeamHref(state: SupportHomeState, reach: Reach, customerId: string) {
  const path = `/service/customers/${customerId}/team`;
  if (state.mode === "DEFAULT" || !validId(customerId) || !reach(path, "service_customer_team_read")) return null;
  return `${path}?${new URLSearchParams({ returnTo: supportHomeHref(state) })}`;
}

export type SupportHomeM1Entry =
  | { view: "customers"; filter?: SupportCustomerFilter; customerId?: string; assignmentSource?: BindingSource;
      opportunity?: SupportOpportunity; expectedTeamVersion?: string; preset?: "service" | "funds" | "team" | "devices" }
  | { view: "todo"; filter?: TodoFilter; agentId?: string }
  | { view: "pool" | "team" | "my-data" };

export function isSupportHomeM1Entry(params: Params) {
  return single(params, "entry") === "overview" || single(params, "from") === "overview";
}

export function readM1BindingSource(params: Params) {
  const value = single(params, isSupportHomeM1Entry(params) ? "assignmentSource" : "bindingSource");
  return isBindingSource(value) ? value : undefined;
}

/** 保留已应用的筛选和回程；入口参数只消费一次，后续由各表写回生效的查询。 */
export function consumeSupportHomeM1Entry(params: URLSearchParams) {
  if (!isSupportHomeM1Entry(params)) return;
  for (const key of ["entry", "from", "preset", "assignmentSource", "opportunity", "expectedTeamVersion"]) params.delete(key);
}

/** entry 只在这次进入时清空旧搜索、重置分页并应用临时列；returnTo 留给页头返回。 */
export function supportHomeM1Href(state: SupportHomeState, reach: Reach, entry: SupportHomeM1Entry) {
  const path = "/service/overview";
  if (state.mode === "DEFAULT" || !reach(path, "service_m1_read")) return null;
  const personal = state.mode === "PERSONAL";
  const params = new URLSearchParams({ view: entry.view, entry: "overview", returnTo: supportHomeHref(state), page: "1" });
  if (entry.view === "customers") {
    if (personal) params.set("view", state.view === "self" ? "mine" : "my-customers");
    else {
      if (entry.filter === "WITHDRAWING") return null;
      params.set("category", "BOUND");
    }
    params.set("filter", entry.filter ?? "ALL");
    if (entry.customerId) {
      if (!personal || !validId(entry.customerId)) return null;
      params.set("customerId", entry.customerId);
    }
    if (entry.assignmentSource) params.set("assignmentSource", entry.assignmentSource);
    const team = reach(path, "service_customer_team_read");
    if (entry.opportunity) {
      if (!team && entry.opportunity !== "pendingPayment") return null;
      params.set("opportunity", entry.opportunity);
      // 查询版本包含每页条数，首页摘录和完整表只能共用团队发布版本。
      if (entry.opportunity !== "pendingPayment" && entry.expectedTeamVersion) params.set("expectedTeamVersion", entry.expectedTeamVersion);
    }
    const preset = entry.opportunity ? "team" : entry.preset;
    if (preset === "devices" || (preset === "team" && team)) params.set("preset", preset);
  } else if (entry.view === "my-data") {
    if (!personal || state.view === "self") return null;
  } else {
    if (personal) return null;
    if (entry.view === "todo") {
      params.set("filter", entry.filter ?? "TODO");
      if (entry.agentId) params.set("agentId", entry.agentId);
    }
  }
  if (!personal && state.groupId) params.set("groupId", state.groupId);
  return `${path}?${params}`;
}

type BoardPeriod = { month: string } | { range: "today" | "thisMonth" | "lastMonth" } | { range: "custom"; from: string; to: string };
export function supportHomeLeaderboardHref(state: SupportHomeState, reach: Reach, period?: BoardPeriod) {
  const path = "/service/leaderboard";
  if (state.mode === "DEFAULT" || !reach(path, WORKBENCH_READ)) return null;
  // M6 的 from 是自定义日期起点，首页来源单独用 returnTo。
  const params = new URLSearchParams({ ...period, returnTo: supportHomeHref(state) });
  if (state.mode === "MANAGED") {
    params.set("scope", "managedGroups");
    if (state.groupId) params.set("groupId", state.groupId);
  }
  return `${path}?${params}`;
}
