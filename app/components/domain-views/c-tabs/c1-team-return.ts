import { INVITEE_PAGE_SIZES } from "@/lib/admin/invitees-client";
import { TEAM_SORTS, type TeamRelation } from "@/lib/admin/team-statistics";
import type { TeamMembersViewState } from "@/app/components/invitation/invitees-drawer";

export type TeamResume = {
  root: string;
  trigger: TeamRelation;
  view: TeamMembersViewState;
  focus?: { member: string; column: "member" | "inviter" };
};

// 列表返回只核对版本，只有从名单出发才恢复抽屉。
export type TeamReturn = { version?: string; resume?: TeamResume };

const KEY = "nexion-admin-c1-team-return-v1";
const relation = (value: unknown) => value === "DIRECT" || value === "INDIRECT" || value === "ALL";
const userCode = (value: unknown) => typeof value === "string" && /^U?\d+$/i.test(value);

// 只为这次资料往返保存入口和已应用条件。姓名、汇总、行数据都由新请求提供。
export function rememberTeamReturn(adminId: number, returnTo: string, { version, resume }: TeamReturn, scopedKeyword?: string) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ adminId, returnTo, version, resume, scopedKeyword }));
  } catch {
    // 会话存储不可用时仍可按 returnTo 回到列表。
  }
}

export function clearTeamReturn() {
  try { sessionStorage.removeItem(KEY); } catch { /* 会话存储不可用 */ }
}

export function readTeamReturn(adminId: number, returnTo: string) {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved?.adminId !== adminId || saved.returnTo !== returnTo) return;
    const { version, resume }: TeamReturn = saved;
    const scopedKeyword = typeof saved.scopedKeyword === "string" ? saved.scopedKeyword as string : "";
    if (version !== undefined && (typeof version !== "string" || !version.trim())) return;
    if (resume === undefined) return { version, scopedKeyword, resume };
    if (!version || !userCode(resume?.root) || !relation(resume.trigger)) return;
    const { view, focus } = resume;
    if (!relation(view?.relation) || !["ALL", "PAID", "UNPAID"].includes(view.paymentStatus)
        || typeof view.keyword !== "string" || typeof view.vRank !== "string" || (view.vRank && !/^V[0-8]$/.test(view.vRank))
        || !TEAM_SORTS.includes(view.sortBy) || !["ASC", "DESC"].includes(view.sortDirection)
        || !Number.isInteger(view.page) || view.page < 1 || view.page > 2147483647 || !INVITEE_PAGE_SIZES.includes(view.pageSize)
        || (view.layer !== undefined && (!Number.isInteger(view.layer) || view.layer > 2147483647
          || view.relation === "DIRECT" || view.layer < (view.relation === "INDIRECT" ? 2 : 1)))) return;
    if (!userCode(focus?.member) || (focus?.column !== "member" && focus?.column !== "inviter")) return;
    return { version, scopedKeyword, resume };
  } catch {
    return;
  }
}
