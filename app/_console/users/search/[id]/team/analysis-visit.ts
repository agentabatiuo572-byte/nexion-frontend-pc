import { listKeyword } from "@/app/components/domain-views/c-tabs/c1-team-return";
import type { TeamMembersViewState } from "@/app/components/invitation/invitees-drawer";
import { CUSTOMER_FILTER_URL_MARKER } from "@/lib/admin/customer-phone";
import { readView, writeView } from "../detail-team-visit";

/** 两种入口都只允许用户编码随网址流转。号码和昵称分开标记，只有昵称可在明确的资料往返中恢复。 */
export function readAnalysisVisit(search: string) {
  const params = new URLSearchParams(search);
  const view = readView(params, true);
  const lostPhone = params.has("qPhone") || view.keyword === CUSTOMER_FILTER_URL_MARKER;
  const lostPrivate = params.has("qPrivate") || Boolean(params.get("q")?.trim() && !view.keyword);
  if (lostPhone || lostPrivate) {
    view.keyword = "";
    view.page = 1;
  }
  return { view, lostPhone, lostPrivate };
}

export function analysisAddress(pathname: string, view: TeamMembersViewState, returnTo?: string | null) {
  const url = new URL(pathname, "https://console.invalid");
  if (returnTo) url.searchParams.set("returnTo", returnTo);
  if (view.keyword && !listKeyword(view.keyword, true)) url.searchParams.set("qPrivate", "1");
  return writeView(url, view, true);
}
