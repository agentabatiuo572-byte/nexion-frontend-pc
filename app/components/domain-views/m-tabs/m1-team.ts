import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useAdminAuth } from "@/lib/store/admin-auth";
import type { InviteesSubject, TeamMembersViewState } from "@/app/components/invitation/invitees-drawer";
import { INVITEE_PAGE_SIZES } from "@/lib/admin/invitees-client";
import type { SupportTeamOrder } from "@/lib/admin/m-support-client";
import { teamReadFailure } from "@/lib/admin/team-members-client";
import { TEAM_SORTS, type TeamContext, type TeamRelation } from "@/lib/admin/team-statistics";
import { businessStamp } from "@/lib/admin/business-time";
import { CUSTOMER_FILTER_NOT_RETAINED, CUSTOMER_FILTER_URL_MARKER } from "@/lib/admin/customer-phone";
import { listKeyword } from "../c-tabs/c1-team-return";
import type { MCtx } from "./types";
import { m1CustomerCode } from "./m1-customer-code";

type Source = "personal" | "analytics";
// 范围复核会让外壳卸载工作台。只把越界提示交回同一会话的来源表，不保留客户数据。
let pendingMissing: { source: Source; epoch: number } | undefined;

export function useMissingCustomerNotice(source: Source, active: boolean, text: string,
  setNotice: (text: string) => void, setFocusTick: Dispatch<SetStateAction<number>>) {
  const epoch = useAdminAuth(state => state.authEpoch);
  useEffect(() => {
    if (!active || pendingMissing?.source !== source || pendingMissing.epoch !== epoch) return;
    pendingMissing = undefined;
    setNotice(text);
    setFocusTick(n => n + 1);
  }, [active, source, epoch, text, setNotice, setFocusTick]);
  return () => { pendingMissing = { source, epoch }; };
}

type Resume = {
  root: string;
  trigger: TeamRelation;
  view: TeamMembersViewState;
  qPhone?: true;
  focus?: { member: string; column: "member" | "inviter" };
};
type ReturnState = { version: string; queryVersion?: string; resume?: Resume };
export type M1Invitees = { subject: InviteesSubject; relation: TeamRelation; resume?: Resume };

export function readTeamOrder(params: URLSearchParams, source: Source): SupportTeamOrder {
  const teamSort = TEAM_SORTS.find(sort => sort === params.get("teamSort"));
  const teamDirection = params.get("teamDirection");
  if (!teamSort || teamSort === "DEFAULT" || source === "analytics" && teamSort === "TEAM_COUNT"
    || params.getAll("teamSort").length !== 1 || params.getAll("teamDirection").length > 1
    || teamDirection !== null && teamDirection !== "ASC" && teamDirection !== "DESC") return {};
  return { teamSort, teamDirection: teamDirection ?? "ASC" };
}

const relation = (value: unknown) => value === "DIRECT" || value === "INDIRECT" || value === "ALL";
function validResume({ root, trigger, view, focus }: Resume) {
  return /^[1-9]\d*$/.test(root) && Number.isSafeInteger(Number(root)) && relation(trigger)
    && relation(view?.relation) && ["ALL", "PAID", "UNPAID"].includes(view.paymentStatus)
    && typeof view.keyword === "string" && typeof view.vRank === "string" && (!view.vRank || /^V[0-8]$/.test(view.vRank))
    && TEAM_SORTS.includes(view.sortBy) && ["ASC", "DESC"].includes(view.sortDirection)
    && Number.isInteger(view.page) && view.page > 0 && view.page <= 2147483647 && INVITEE_PAGE_SIZES.includes(view.pageSize)
    && (view.layer === undefined || Number.isInteger(view.layer) && view.layer <= 2147483647
      && view.relation !== "DIRECT" && view.layer >= (view.relation === "INDIRECT" ? 2 : 1))
    && focus && /^U?\d+$/i.test(focus.member) && (focus.column === "member" || focus.column === "inviter");
}

function safeResume(resume: Resume): Resume {
  const { view } = resume;
  const phone = view.keyword !== CUSTOMER_FILTER_URL_MARKER && listKeyword(view.keyword, false) === CUSTOMER_FILTER_URL_MARKER;
  if (resume.qPhone !== true && !phone) return resume;
  return { ...resume, qPhone: true, view: { ...view, keyword: "", page: 1 } };
}

function readReturn(key: string, adminId: number): ReturnState | undefined {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (!adminId || saved?.adminId !== adminId || saved.returnTo !== location.pathname + location.search
      || typeof saved.version !== "string" || !saved.version.trim()
      || saved.queryVersion !== undefined && !/^saq-v1:[0-9a-f]{64}$/.test(saved.queryVersion)
      || saved.resume !== undefined && !validResume(saved.resume)) return;
    return { version: saved.version, queryVersion: saved.queryVersion, resume: saved.resume && safeResume(saved.resume) };
  } catch { return; }
}

// 每张表各自持有一次查看的版本。只在去完整档案时保存返回坐标，不保存客户行、金额或姓名。
export function useM1Team(source: Source, adminId: number | undefined, authorized: boolean, toast: MCtx["toast"]) {
  const key = "nexion-m1-team-return:" + source;
  const [inviteesView, setInviteesView] = useState<M1Invitees | null>(null);
  const [updated, setUpdated] = useState<string>();
  const [denied, setDenied] = useState(false);
  const view = useRef<TeamMembersViewState | null>(null);
  const pending = useRef<Resume | undefined>(undefined);
  const changing = useRef(false);
  const version = useRef<string | undefined>(undefined);
  const known = useRef(false);
  const returnedQuery = useRef<string | undefined>(undefined);
  const allowed = authorized && !denied;

  function clearReturn() {
    try { sessionStorage.removeItem(key); } catch { /* 无会话存储仍能按网址返回 */ }
  }

  // 可见范围读完、来源表确定后再接回原版本。首次渲染时地址或会话可能还没就绪。
  function restore() {
    if (!adminId || location.pathname !== "/service/overview") return;
    const saved = allowed ? readReturn(key, adminId) : undefined;
    clearReturn();
    if (!saved) return;
    version.current = saved.version;
    known.current = true;
    returnedQuery.current = saved.queryVersion;
    pending.current = saved.resume;
  }

  function close() {
    view.current = null;
    setInviteesView(null);
  }

  function currentResume(): Resume | undefined {
    if (!inviteesView || !view.current || inviteesView.subject.team?.mode !== "PUBLISHED") return;
    return { root: inviteesView.subject.targetId, trigger: inviteesView.relation, view: view.current };
  }

  function remember(team?: TeamContext, queryVersion?: string | null, focus?: Resume["focus"]) {
    if (!allowed || !adminId || team?.mode !== "PUBLISHED") return;
    const resume = focus && currentResume();
    try {
      sessionStorage.setItem(key, JSON.stringify({
        adminId, returnTo: location.pathname + location.search, version: team.teamVersion,
        queryVersion: queryVersion ?? undefined, resume: resume && safeResume({ ...resume, focus }),
      }));
    } catch { /* 无会话存储仍能按网址返回 */ }
  }

  function reset(revoke = false) {
    if (revoke) setDenied(true);
    clearReturn();
    version.current = returnedQuery.current = undefined;
    known.current = changing.current = false;
    pending.current = undefined;
    setUpdated(undefined);
    close();
  }

  function restart(teamChanged: boolean) {
    const resume = currentResume() ?? pending.current;
    reset();
    changing.current = teamChanged;
    if (resume) pending.current = { ...resume, view: { ...resume.view, page: 1 } };
  }

  function accept(team: TeamContext) {
    known.current = true;
    returnedQuery.current = undefined;
    const resume = pending.current;
    pending.current = undefined;
    if (team.mode === "PUBLISHED" && allowed) {
      version.current = team.teamVersion;
      if (changing.current) {
        const at = team.teamAsOf.slice(0, 16);
        setUpdated(businessStamp(Date.now()).slice(0, 10) === at.slice(0, 10) ? at.slice(11) : at);
      } else {
        setUpdated(undefined);
      }
      if (resume) {
        if (resume.qPhone) toast(CUSTOMER_FILTER_NOT_RETAINED, "info");
        setInviteesView({ relation: resume.trigger, resume,
          subject: { targetId: resume.root, userNo: m1CustomerCode(resume.root), name: "", team } });
      }
    } else {
      version.current = undefined;
      close();
    }
    changing.current = false;
  }

  const drawer = {
    initialViewState: inviteesView?.resume?.view,
    initialFocus: inviteesView?.resume?.focus,
    onViewStateChange: (state: TeamMembersViewState) => { view.current = state; },
    teamUpdatedNotice: inviteesView?.resume && updated ? { asOfText: updated, onDismiss: () => setUpdated(undefined) } : null,
    onClose: close,
  };
  const dismissUpdated = () => setUpdated(undefined);
  return { allowed, version, known, returnedQuery, changing, updated, dismissUpdated, inviteesView, setInviteesView, drawer, remember, restore, reset, restart, accept };
}

export type TeamFailure = ReturnType<typeof teamReadFailure>;
export function teamForbidden(failure: TeamFailure) {
  return failure.kind === "support-forbidden" || failure.status === 403 || failure.status === 200 && failure.apiCode === 403;
}
