import { readTeamReturn } from "@/app/components/domain-views/c-tabs/c1-team-return";
import type { TeamMembersViewState } from "@/app/components/invitation/invitees-drawer";
import { c1KeywordUrlValue, CUSTOMER_FILTER_URL_MARKER, readMaskedCustomerPhone } from "@/lib/admin/customer-phone";
import { INVITEE_PAGE_SIZES } from "@/lib/admin/invitees-client";
import { TEAM_SORTS } from "@/lib/admin/team-statistics";

type Focus = { member: string; column: "member" | "inviter" };
type Saved = {
  returnTo: string;
  version: string;
  relation: TeamMembersViewState["relation"];
  keyword?: string;
  focus: Focus;
};

const storageKey = (adminId: number, path: string) => `nexion-admin-detail-team-return-v1:${adminId}:${path}`;

function savedVisit(adminId: number, path: string): Saved | undefined {
  try {
    const data = JSON.parse(sessionStorage.getItem(storageKey(adminId, path.split(/[?#]/)[0])) ?? "null");
    if (data?.returnTo === path && typeof data.version === "string" && data.version.trim()
        && ["DIRECT", "INDIRECT", "ALL"].includes(data.relation)
        && (data.keyword === undefined || typeof data.keyword === "string")
        && /^U\d+$/.test(data.focus?.member) && ["member", "inviter"].includes(data.focus.column)) return data;
  } catch { /* 会话存储不可用仍按网址查询。 */ }
}

function safeKeyword(value: string, scoped: boolean) {
  if (readMaskedCustomerPhone(value) || c1KeywordUrlValue(value) === CUSTOMER_FILTER_URL_MARKER) return CUSTOMER_FILTER_URL_MARKER;
  return scoped && !/^U\d+$/i.test(value) ? "" : value;
}

function positive(value: string | null) {
  if (value && /^[1-9]\d*$/.test(value) && Number(value) <= 2147483647) return Number(value);
}

function readView(params: URLSearchParams, scoped: boolean, saved?: Saved): TeamMembersViewState {
  const relation = saved?.relation ?? "ALL";
  const payment = params.get("paymentStatus");
  const layer = positive(params.get("layer"));
  const rank = params.get("vRank") ?? "";
  const sortBy = TEAM_SORTS.find(key => key === params.get("sort")) ?? "DEFAULT";
  const keyword = safeKeyword(params.get("q")?.trim() ?? "", scoped);
  return {
    relation,
    paymentStatus: payment === "PAID" || payment === "UNPAID" ? payment : "ALL",
    keyword: keyword === CUSTOMER_FILTER_URL_MARKER ? "" : keyword || saved?.keyword || "",
    layer: relation === "DIRECT" || (relation === "INDIRECT" && layer === 1) ? undefined : layer,
    vRank: /^V[0-8]$/.test(rank) ? rank : "",
    sortBy, sortDirection: sortBy === "DEFAULT" || params.get("dir") === "ASC" ? "ASC" : "DESC",
    page: positive(params.get("page")) ?? 1,
    pageSize: INVITEE_PAGE_SIZES.find(size => String(size) === params.get("pageSize")) ?? 20,
  };
}

function writeView(url: URL, view: TeamMembersViewState, scoped: boolean) {
  const params = url.searchParams;
  const keyword = safeKeyword(view.keyword, scoped);
  const values = {
    q: keyword !== CUSTOMER_FILTER_URL_MARKER && keyword, qPhone: keyword === CUSTOMER_FILTER_URL_MARKER && "1",
    paymentStatus: view.paymentStatus !== "ALL" && view.paymentStatus, vRank: view.vRank, layer: view.layer,
    sort: view.sortBy !== "DEFAULT" && view.sortBy, dir: view.sortBy !== "DEFAULT" && view.sortDirection,
    page: view.page !== 1 && view.page, pageSize: view.pageSize !== 20 && view.pageSize,
  };
  for (const [key, value] of Object.entries(values)) {
    if (value) params.set(key, String(value));
    else params.delete(key);
  }
  return url.pathname + url.search + url.hash;
}

// 每次进入档案取一次。名单内部页签和客服昵称只在同一账号的本次资料往返中保留。
export function createTeamVisit(adminId: number, scoped: boolean, parent: string) {
  const url = new URL(typeof window === "undefined" ? "https://console.invalid/" : window.location.href);
  const path = url.pathname + url.search + url.hash;
  const saved = savedVisit(adminId, path);
  const parentVersion = parent.startsWith("/users/search?") || parent === "/users/search"
    ? readTeamReturn(adminId, parent)?.resume.version : savedVisit(adminId, parent)?.version;
  const initial = readView(url.searchParams, scoped, saved);
  const key = storageKey(adminId, url.pathname);
  const lostPhone = url.searchParams.has("qPhone") || safeKeyword(url.searchParams.get("q") ?? "", scoped) === CUSTOMER_FILTER_URL_MARKER;
  if (lostPhone) initial.page = 1;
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
      visit.focus = undefined;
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
      forget();
    },
    returnTo(view: TeamMembersViewState) {
      const current = new URL(typeof window === "undefined" ? url : window.location.href);
      current.searchParams.set("tab", "team");
      return writeView(current, view, scoped);
    },
    remember(view: TeamMembersViewState, focus: Focus) {
      const { version } = visit;
      if (!version) return;
      const returnTo = visit.returnTo(view);
      const data: Saved = {
        returnTo, version, relation: view.relation, focus,
        keyword: !safeKeyword(view.keyword, scoped) ? view.keyword : undefined,
      };
      try { sessionStorage.setItem(key, JSON.stringify(data)); } catch { /* 保留网址中的非敏感条件 */ }
    },
  };
  return visit;
}
