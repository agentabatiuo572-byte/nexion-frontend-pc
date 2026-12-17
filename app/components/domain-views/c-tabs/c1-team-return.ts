import { drawerReturn, drawerSourceUrl, startDrawerTrip } from "@/lib/nav/team-drawer-trip";
import { INVITEE_PAGE_SIZES } from "@/lib/admin/invitees-client";
import { c1KeywordUrlValue, CUSTOMER_FILTER_URL_MARKER, readMaskedCustomerPhone } from "@/lib/admin/customer-phone";
import { isTeamWindow, teamSorts, type TeamRelation } from "@/lib/admin/team-statistics";
import type { InviteesSubject, TeamMembersViewState } from "@/app/components/invitation/invitees-drawer";

export type TeamResume = {
  root: string;
  trigger: TeamRelation;
  recent?: true;
  view: TeamMembersViewState;
  qPhone?: true;
  analysisEntry?: true;
  focus?: { member: string; column: "member" | "inviter" };
};

export type TeamDrawerEntry = { subject: InviteesSubject; relation: TeamRelation; initialViewState?: TeamMembersViewState; resume?: TeamResume };

// 回焦认打开抽屉的入口，不随之后在名单里增删注册日期筛选而改变。
function fromRecent(entry: TeamDrawerEntry) {
  return entry.resume?.recent === true || !!entry.initialViewState?.registeredWithin;
}

export function teamResume(entry: TeamDrawerEntry, view: TeamMembersViewState): TeamResume {
  return { root: entry.subject.targetId, trigger: entry.relation, recent: fromRecent(entry) || undefined, view };
}

export function teamTriggerElement(entry: TeamDrawerEntry) {
  const find = (trigger: string) => document.querySelector<HTMLElement>(`[data-invite-trigger="${CSS.escape(`${entry.subject.targetId}:${trigger}`)}"]`);
  if (fromRecent(entry)) return find(entry.relation === "DIRECT" ? "RECENT_DIRECT" : "RECENT_TOTAL") ?? find(entry.relation);
  return find(entry.relation);
}

// 列表返回只核对版本，只有从名单出发才恢复抽屉。
export type TeamReturn = { version?: string; resume?: TeamResume };

const KEY = "nexion-admin-c1-team-return-v1";
const relation = (value: unknown) => value === "DIRECT" || value === "INDIRECT" || value === "ALL";
const userCode = (value: unknown) => typeof value === "string" && /^U?\d+$/i.test(value);

export function listKeyword(keyword: string, scoped: boolean) {
  if (readMaskedCustomerPhone(keyword)) return CUSTOMER_FILTER_URL_MARKER;
  const safe = c1KeywordUrlValue(keyword);
  // 受限客服的自由文本可能是客户昵称，只把明确的用户编码写入地址。
  return scoped && safe !== CUSTOMER_FILTER_URL_MARKER && !/^U\d+$/i.test(safe) ? "" : safe;
}

// 写入和读取共用，旧版记录里的原号也不能回填或重查。
export function safeResume(resume: TeamResume): TeamResume {
  const { view } = resume;
  const phone = view.keyword !== CUSTOMER_FILTER_URL_MARKER && listKeyword(view.keyword, false) === CUSTOMER_FILTER_URL_MARKER;
  if (resume.qPhone !== true && !phone) return resume;
  return { ...resume, qPhone: true, view: { ...view, keyword: "", page: 1 } };
}

// 资料返回用一次性记录，分析页按往返编号取原入口；姓名、汇总和行数据都重新读取。
export function rememberTeamReturn(adminId: number, returnTo: string, { version, resume }: TeamReturn, scopedKeyword?: string, tripId?: string) {
  try {
    const raw = JSON.stringify({ adminId, returnTo: tripId ? drawerSourceUrl(returnTo) : returnTo,
      version, resume: resume && safeResume(resume), scopedKeyword });
    if (tripId) startDrawerTrip(tripId, KEY, raw);
    else sessionStorage.setItem(KEY, raw);
  } catch {
    // 会话存储不可用时仍可按 returnTo 回到列表。
  }
}

export function clearTeamReturn() {
  try { sessionStorage.removeItem(KEY); } catch { /* 会话存储不可用 */ }
}

export function validResume(resume: TeamResume, version?: string) {
  if (!relation(resume?.trigger) || (resume.recent !== undefined && (resume.recent !== true || resume.trigger === "INDIRECT"))) return false;
  const { view, focus } = resume;
  if (!relation(view?.relation) || !["ALL", "PAID", "UNPAID"].includes(view.paymentStatus)
      || typeof view.keyword !== "string" || typeof view.vRank !== "string" || (view.vRank && !/^V[0-8]$/.test(view.vRank))
      || (view.teamWindow !== undefined && !isTeamWindow(view.teamWindow))
      || (view.registeredWithin !== undefined && !isTeamWindow(view.registeredWithin))
      || !teamSorts(true).includes(view.sortBy) || !["ASC", "DESC"].includes(view.sortDirection)
      || !Number.isInteger(view.page) || view.page < 1 || view.page > 2147483647 || !INVITEE_PAGE_SIZES.includes(view.pageSize)
      || (view.layer !== undefined && (!Number.isInteger(view.layer) || view.layer > 2147483647
        || view.relation === "DIRECT" || view.layer < (view.relation === "INDIRECT" ? 2 : 1)))) return false;
  if (resume.analysisEntry === true) return !focus && (!!version || view.relation !== "ALL");
  return !!version && userCode(focus?.member) && (focus?.column === "member" || focus?.column === "inviter");
}

export function readTeamReturn(adminId: number, returnTo: string, incomingTrip?: string | null) {
  try {
    const trip = incomingTrip === undefined ? undefined : drawerReturn(KEY, incomingTrip);
    const raw = trip ?? sessionStorage.getItem(KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved?.adminId !== adminId || typeof saved.returnTo !== "string") return;
    if (trip ? drawerSourceUrl(saved.returnTo, "c1") !== drawerSourceUrl(returnTo, "c1") : saved.returnTo !== returnTo) return;
    const { version, resume }: TeamReturn = saved;
    const scopedKeyword = typeof saved.scopedKeyword === "string" ? saved.scopedKeyword as string : "";
    if (version !== undefined && (typeof version !== "string" || !version.trim())) return;
    if (resume === undefined) return { version, scopedKeyword, resume };
    if (!userCode(resume?.root) || !validResume(resume, version)) return;
    return { version, scopedKeyword, resume: safeResume(resume) };
  } catch {
    return;
  }
}
