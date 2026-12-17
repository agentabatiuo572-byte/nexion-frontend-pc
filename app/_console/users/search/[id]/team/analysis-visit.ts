import { listKeyword } from "@/app/components/domain-views/c-tabs/c1-team-return";
import type { TeamMembersViewState } from "@/app/components/invitation/invitees-drawer";
import type { TeamMembersFocus } from "@/app/components/invitation/team-members-content";
import { CUSTOMER_FILTER_URL_MARKER } from "@/lib/admin/customer-phone";
import { readView, writeView } from "../detail-team-visit";

// 只在当前文档中交接一次。浏览器刷新、复制和其他账号不能接走关键字或统计版本。
type ProfileTrip = {
  adminId: number; address: string; profile: string; focus: TeamMembersFocus;
  version?: string; keyword?: string; returning?: boolean;
};
let trip: ProfileTrip | undefined;

export function rememberProfileTrip(adminId: number, address: string, profile: string, focus: TeamMembersFocus, keyword: string, version?: string) {
  trip = { adminId, address, profile: profile.split("?")[0], focus, version,
    keyword: keyword && !listKeyword(keyword, true) ? keyword : undefined };
}

export function returnFromProfile(adminId: number, profile: string, address: string) {
  if (trip?.adminId === adminId && trip.address === address && trip.profile === profile) trip.returning = true;
}

export function clearProfileTrip() {
  trip = undefined;
}

/** 只有资料页「返回团队分析」才续读。初始化只读，挂载后清除，避免开发模式重复初始化提前消费。 */
export function readAnalysisVisit(adminId: number, pathname: string, search: string) {
  const address = search ? `${pathname}?${search}` : pathname;
  const resume = trip?.returning && trip.adminId === adminId && trip.address === address ? trip : undefined;
  const params = new URLSearchParams(search);
  const view = readView(params, true);
  const lostPhone = params.has("qPhone") || view.keyword === CUSTOMER_FILTER_URL_MARKER;
  if (params.has("qPrivate") && resume?.keyword) view.keyword = resume.keyword;
  const lostPrivate = !view.keyword && (params.has("qPrivate") || Boolean(params.get("q")?.trim()));
  if (lostPhone || lostPrivate) {
    view.keyword = "";
    view.page = 1;
  }
  const expected = params.getAll("expectedTeamVersion");
  const version = resume?.version ?? (expected.length === 1 ? expected[0].trim() || undefined : undefined);
  return { view, lostPhone, lostPrivate, focus: resume?.focus, version };
}

export function analysisAddress(pathname: string, view: TeamMembersViewState, returnTo?: string | null, tripId?: string) {
  const url = new URL(pathname, "https://console.invalid");
  if (returnTo) url.searchParams.set("returnTo", returnTo);
  if (tripId) url.searchParams.set("teamTrip", tripId);
  if (view.keyword && !listKeyword(view.keyword, true)) url.searchParams.set("qPrivate", "1");
  return writeView(url, view, true);
}
