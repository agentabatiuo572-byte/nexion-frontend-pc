import { listKeyword, readTeamReturn } from "@/app/components/domain-views/c-tabs/c1-team-return";
import type { TeamMembersViewState } from "@/app/components/invitation/invitees-drawer";
import { CUSTOMER_FILTER_URL_MARKER } from "@/lib/admin/customer-phone";
import { INVITEE_PAGE_SIZES } from "@/lib/admin/invitees-client";
import { DEFAULT_TEAM_WINDOW, teamSorts } from "@/lib/admin/team-statistics";
import { readTeamWindow } from "@/lib/admin/team-filter-url";
import { teamTabType } from "@/lib/nav/team-analysis";

type Focus = { member: string; column: "member" | "inviter" };
type Saved = {
  returnTo: string;
  version?: string;
  relation: TeamMembersViewState["relation"];
  keyword?: string;
  focus: Focus | "analysis";
};

const storageKey = (adminId: number, path: string) => `nexion-admin-detail-team-return-v1:${adminId}:${path}`;

function savedVisit(adminId: number, path: string): Saved | undefined {
  try {
    const data = JSON.parse(sessionStorage.getItem(storageKey(adminId, path.split(/[?#]/)[0])) ?? "null");
    if (data?.returnTo === path && (typeof data.version === "string" && data.version.trim()
        || data.version === undefined && data.focus === "analysis")
        && ["DIRECT", "INDIRECT", "ALL"].includes(data.relation)
        && (data.keyword === undefined || typeof data.keyword === "string")
        && (data.focus === "analysis" || /^U\d+$/.test(data.focus?.member) && ["member", "inviter"].includes(data.focus.column))) return data;
  } catch { /* 会话存储不可用仍按网址查询。 */ }
}

function positive(value: string | null) {
  if (value && /^[1-9]\d*$/.test(value) && Number(value) <= 2147483647) return Number(value);
}

export function readView(params: URLSearchParams, scoped: boolean, saved?: Saved): TeamMembersViewState {
  const relation = (["DIRECT", "INDIRECT"] as const).find(key => key === params.get("relation")) ?? saved?.relation ?? "ALL";
  const payment = params.get("paymentStatus");
  const layer = positive(params.get("layer"));
  const rank = params.get("vRank") ?? "";
  const sortBy = teamSorts(true).find(key => key === params.get("sort")) ?? "DEFAULT";
  const keyword = listKeyword(params.get("q")?.trim() ?? "", scoped);
  return {
    relation,
    paymentStatus: payment === "PAID" || payment === "UNPAID" ? payment : "ALL",
    keyword: keyword || saved?.keyword || "",
    layer: relation === "DIRECT" || (relation === "INDIRECT" && layer === 1) ? undefined : layer,
    vRank: /^V[0-8]$/.test(rank) ? rank : "",
    teamWindow: readTeamWindow(params), registeredWithin: readTeamWindow(params, "registeredWithin"),
    sortBy, sortDirection: sortBy === "DEFAULT" || params.get("dir") === "ASC" ? "ASC" : "DESC",
    page: positive(params.get("page")) ?? 1,
    pageSize: INVITEE_PAGE_SIZES.find(size => String(size) === params.get("pageSize")) ?? 20,
  };
}

export function writeView(url: URL, view: TeamMembersViewState, scoped: boolean) {
  const params = url.searchParams;
  const keyword = listKeyword(view.keyword, scoped);
  const values = {
    relation: view.relation !== "ALL" && view.relation,
    q: keyword !== CUSTOMER_FILTER_URL_MARKER && keyword, qPhone: keyword === CUSTOMER_FILTER_URL_MARKER && "1",
    paymentStatus: view.paymentStatus !== "ALL" && view.paymentStatus, vRank: view.vRank, layer: view.layer,
    teamWindow: view.teamWindow !== DEFAULT_TEAM_WINDOW && view.teamWindow, registeredWithin: view.registeredWithin,
    sort: view.sortBy !== "DEFAULT" && view.sortBy, dir: view.sortBy !== "DEFAULT" && view.sortDirection,
    page: view.page !== 1 && view.page, pageSize: view.pageSize !== 20 && view.pageSize,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value) params.set(key, String(value));
    else params.delete(key);
  }
  return url.pathname + url.search + url.hash;
}

// 每次进入档案取一次。名单页签和条件写网址（ST-23），客服昵称只在同一账号的本次资料往返中保留。
export function createTeamVisit(adminId: number, scoped: boolean, path: string) {
  const url = new URL(path, "https://console.invalid");
  const parent = url.searchParams.get("returnTo") ?? "";
  const saved = savedVisit(adminId, path);
  const parentVersion = parent.startsWith("/users/search?") || parent === "/users/search"
    ? readTeamReturn(adminId, parent)?.version : savedVisit(adminId, parent)?.version;
  const initial = readView(url.searchParams, scoped, saved);
  const key = storageKey(adminId, url.pathname);
  // 旧记录可能直接保存过号码。和网址中的标记一样，不能回填或重发。
  const lostPhone = url.searchParams.has("qPhone") || listKeyword(initial.keyword.trim(), false) === CUSTOMER_FILTER_URL_MARKER;
  if (lostPhone) {
    initial.keyword = "";
    initial.page = 1;
  }
  function forget() {
    try { sessionStorage.removeItem(key); } catch { /* 按网址恢复 */ }
  }
  const visit = {
    version: saved?.version ?? parentVersion, view: initial, focus: saved?.focus, lostPhone,
    changing: false, updated: false, revoked: false,
    resetPage() {
      visit.version = undefined;
      visit.changing = true;
      visit.updated = false;
      if (visit.focus !== "analysis") visit.focus = undefined;
      visit.apply({ ...visit.view, page: 1 });
    },
    clear() {
      visit.version = undefined;
      visit.changing = visit.updated = visit.lostPhone = false;
      visit.focus = undefined;
      visit.apply(readView(new URLSearchParams(), scoped));
    },
    apply(view: TeamMembersViewState) {
      visit.view = view;
      if (view.keyword) visit.lostPhone = false;
      const current = new URL(window.location.href);
      if (current.pathname !== url.pathname) return;
      const before = current.href;
      writeView(current, view, scoped);
      if (before !== current.href) window.history.replaceState(null, "", current);
      if (saved) forget();
    },
    returnTo(view: TeamMembersViewState, route: string) {
      const current = new URL(route, url);
      current.searchParams.set("tab", "team");
      return writeView(current, view, scoped);
    },
    analysisSource(view: TeamMembersViewState, route: string) {
      const current = new URL(visit.returnTo(view, route), url);
      // 从分析进资料后再点标题入口，是以这份资料为新来源，并非「返回团队分析」。
      if (teamTabType(parent.split(/[?#]/)[0])) current.searchParams.delete("returnTo");
      return current.pathname + current.search;
    },
    remember(view: TeamMembersViewState, focus: Saved["focus"], returnTo: string) {
      const { version } = visit;
      if (!version && focus !== "analysis") return;
      const data: Saved = {
        returnTo, version, relation: view.relation, focus,
        keyword: scoped && view.keyword && !listKeyword(view.keyword, true) ? view.keyword : undefined,
      };
      try { sessionStorage.setItem(key, JSON.stringify(data)); } catch { /* 保留网址中的非敏感条件 */ }
    },
  };
  return visit;
}
