/**
 * C1「修改邀请人」（B166）的界面数据层：类型、占位读取、占位提交、后端码的中文。
 * 界面先按 B166 的目标契约搭好；后端未交付，预览靠任务夹具回答这些请求。
 *
 * TODO(hd-impl): 这一文件里的读取和提交都是占位，不校验回包、不存原操作：
 * - 找人、预览两条 GET 要在读取处按 B166 校验（各确数 INCOMPLETE 时为 null），用户代理 app/api/admin/users/[...path]/route.ts 白名单加这两条；
 * - 提交要照 f1-approval.sendF1Proposal：发送前按操作者存原幂等键和完整请求（存不下不发），结果未知按原号查票、24 小时内原样重试、过期后核实解除；
 * - A2 回包里快照的字段名契约没写，这里先读 sponsorChangeSnapshot（a2-client fromTicket 原样带过来）。
 */
import { createA2CommandKey, fetchA2ProposalByKey, type A2OperationRow } from "./a2-client";
import { findHighOp } from "./high-ops-registry";

export const SPONSOR_OP = "c1_user_sponsor_change";

export type SponsorFindBy = "REFERRAL_CODE" | "USER_NO" | "PHONE";

export interface SponsorParty {
  userNo: string;
  nickname: string;
  phoneMasked?: string | null;
  referralCode?: string | null;
  status: string;
  vRank?: string | null;
  sandbox?: boolean;
  supportAdvisorName?: string | null;
  /** 只有本人带：本人现在的专属客服是怎么分到的。 */
  supportBindingSource?: string | null;
}

export interface SponsorAdvisorChange {
  fromAgentAdminId: number | null;
  fromAgentName: string | null;
  count: number;
  bySource: Partial<Record<"MANUAL" | "ADVISOR_CODE" | "INHERITED" | "RANDOM" | "MIGRATED", number>>;
}

export interface SponsorAdvisorPlan {
  targetState: "AVAILABLE" | "NONE" | "UNAVAILABLE";
  target: { agentAdminId: number; name: string; paused: boolean; boundCount: number; unavailableReason: "AGENT_DISABLED" | "QUALIFICATION_REVOKED" | null } | null;
  rebindTotal: number | null;
  changes: SponsorAdvisorChange[];
  keptSameAdvisor: number | null;
  keptAll: number | null;
  fromPool: number | null;
  skipped: { deleted: number | null; deregistered: number | null };
}

export interface SponsorPreview {
  subject: SponsorParty;
  oldSponsor: SponsorParty | null;
  newSponsor: SponsorParty;
  affected: { total: number | null; descendants: number | null };
  /** 非超管读者拿到的快照里没有这一块（B166 权限）：界面按有没有这一块画，不按角色判断。 */
  advisor?: SponsorAdvisorPlan;
  /** 已删除的遍历节点：契约放在 advisor.skipped.deleted；裁剪后的快照没有 advisor 时读这里。 */
  deletedTraversed?: number | null;
  completeness: "COMPLETE" | "INCOMPLETE";
  incompleteReasons: string[];
  previewVersion: string;
}

export interface SponsorResult {
  actualTotal: number;
  actualRebound?: number | null;
  actualKeptSameAdvisor?: number | null;
  actualKeptAll?: number | null;
  actualFromPool?: number | null;
  actualSkipped?: { deregistered: number | null } | null;
  actualDeletedTraversed?: number | null;
  newMembersSinceSnapshot: number;
  vRankEvaluationQueued?: boolean;
}

export interface SponsorTicketSnapshot {
  preview: SponsorPreview;
  result?: SponsorResult | null;
  staleReasons?: string[] | null;
}

/** 查找被拒的中文（05c）。 */
export const SPONSOR_FIND_REJECT: Record<string, string> = {
  SPONSOR_CANDIDATE_NOT_FOUND: "没有找到这个用户，核对后再查。",
  SPONSOR_CS_CODE_NOT_ALLOWED: "这是客服邀请码，请填用户的邀请码；换专属客服去「客服工作台」转绑。",
  SPONSOR_SELF: "不能设为这位用户自己，请换一个人。",
  SPONSOR_DESCENDANT_CYCLE: "这个人是这位用户的团队成员，不能当邀请人，请换一个人。",
  SPONSOR_CROSS_ENVIRONMENT: "测试账户和正式账户不能互为邀请人，请换一个人。",
  SPONSOR_TARGET_NOT_ACTIVE: "这个人的账户不是正常状态，不能当邀请人，请换一个人。",
  SPONSOR_SAME_AS_CURRENT: "这个人已经是现在的邀请人，不用改。",
  SPONSOR_PHONE_AMBIGUOUS: "这个手机号对应多位用户，请改用邀请码或用户编码查。",
  SPONSOR_SUBJECT_NOT_CHANGEABLE: "这位用户已删除或已注销，不能修改邀请人。",
};

/** 预览不完整的原因（05c）。 */
export const SPONSOR_INCOMPLETE: Record<string, string> = {
  CYCLE: "团队关系里有循环",
  READ_FAILED: "有一部分团队成员加载失败",
  ENVIRONMENT_CONFLICT: "团队里同时有测试账户和正式账户",
  ADVISOR_CHAIN_UNTRUSTED: "新邀请人的专属客服关系有问题，换完后新注册的人可能分不到客服",
};

/** 批准时驳回的原因（06）。 */
export const SPONSOR_STALE: Record<string, string> = {
  SUBJECT_NOT_CHANGEABLE: "这位用户已删除或已注销",
  OLD_SPONSOR_CHANGED: "原邀请人已经变了",
  NEW_SPONSOR_NOT_ELIGIBLE: "新邀请人的账户已不是正常状态",
  CYCLE: "修改后会形成循环邀请",
  ENVIRONMENT_CHANGED: "团队里的测试账户、正式账户情况变了",
  TARGET_ADVISOR_CHANGED: "新邀请人的专属客服或专属客服资格变了",
  MEMBER_PARENT_CHANGED: "有团队成员换了邀请人",
  MEMBER_DISPOSITION_CHANGED: "有团队成员是否需要换专属客服发生了变化",
  INCOMPLETE: "影响范围不完整",
};

export class SponsorRequestError extends Error {
  constructor(readonly status: number, readonly code: string, readonly data?: unknown) { super(code); }
}

/** TODO(hd-impl): 占位读取，不校验回包。 */
async function readJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/admin/users/profiles/${path}`, { credentials: "same-origin", signal });
  const body = await response.json().catch(() => null) as { code?: number; message?: string; data?: unknown } | null;
  if (!response.ok || !body || body.code !== 0) throw new SponsorRequestError(response.status, String(body?.message ?? ""), body?.data);
  return body.data as T;
}

export function findSponsorCandidate(userKey: string, by: SponsorFindBy, value: string, countryCode: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ type: by, value, ...(by === "PHONE" ? { countryCode } : {}) });
  return readJson<{ candidate: SponsorParty }>(`${encodeURIComponent(userKey)}/sponsor-change/candidate?${query}`, signal).then(data => data.candidate);
}

export function fetchSponsorPreview(userKey: string, newSponsorUserNo: string, signal?: AbortSignal) {
  return readJson<SponsorPreview>(`${encodeURIComponent(userKey)}/sponsor-change/preview?${new URLSearchParams({ newSponsor: newSponsorUserNo })}`, signal);
}

/** 结果未知时页面上那条待确认记录（占位：只在本页内存里，刷新就没了）。TODO(hd-impl): 改成按操作者持久保存（pending-mutation-store），OP-92。 */
export interface SponsorPendingRecord {
  commandKey: string;
  createdAt: number;
  subject: { userNo: string; nickname: string };
  newSponsor: { userNo: string; nickname: string };
  reason: string;
  request: Record<string, unknown>;
}

export type SponsorSubmitOutcome =
  | { kind: "ok"; ticketId: string }
  | { kind: "stale" }
  | { kind: "pending"; role: "SUBJECT" | "NEW_SPONSOR"; operationId?: string }
  | { kind: "unknown"; record: SponsorPendingRecord };

function sponsorRequest(preview: SponsorPreview, reason: string, operator: string, operatorRole: string) {
  const def = findHighOp(SPONSOR_OP);
  if (!def) throw new Error(`C1_OP_NOT_FOUND:${SPONSOR_OP}`);
  const ctx = { subjectUserNo: preview.subject.userNo, newSponsorUserNo: preview.newSponsor.userNo, previewVersion: preview.previewVersion };
  return {
    action: def.action, obj: preview.subject.userNo,
    beforeValue: preview.oldSponsor ? `${preview.oldSponsor.nickname} ${preview.oldSponsor.userNo}` : "无邀请人", afterValue: `${preview.newSponsor.nickname} ${preview.newSponsor.userNo}`,
    operator, operatorRole, type: def.type, amplifies: false, sos: false, roleGate: def.gateLabel,
    reason, sourceDomain: "C1", command: def.buildCommand(ctx), target: def.buildTarget(ctx),
  };
}

/**
 * TODO(hd-impl): 占位提交。只把这次请求发出去并按回包分出界面状态；没有先存原操作，结果未知的记录只留在内存。
 * 接逻辑时照 f1-approval.sendF1Proposal 写（发送前存、按原号查、原样重试），409 的 data 按 B166 校验。
 */
export async function submitSponsorChange(preview: SponsorPreview, reason: string, operator: string, operatorRole: string): Promise<SponsorSubmitOutcome> {
  const request = sponsorRequest(preview, reason, operator, operatorRole);
  const commandKey = createA2CommandKey("c1-sponsor");
  const record: SponsorPendingRecord = {
    commandKey, createdAt: Date.now(), reason, request,
    subject: { userNo: preview.subject.userNo, nickname: preview.subject.nickname },
    newSponsor: { userNo: preview.newSponsor.userNo, nickname: preview.newSponsor.nickname },
  };
  let response: Response;
  try {
    response = await fetch("/api/admin/platform/audit/operations", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "Idempotency-Key": commandKey },
      body: JSON.stringify(request),
    });
  } catch {
    return { kind: "unknown", record };
  }
  const body = await response.json().catch(() => null) as { code?: number; message?: string; data?: Record<string, unknown> | null } | null;
  if (response.ok && body?.code === 0 && typeof body.data?.id === "string") return { kind: "ok", ticketId: body.data.id };
  if (response.status >= 500 || !body) return { kind: "unknown", record };
  if (response.status === 409 && body.message === "SPONSOR_PREVIEW_STALE") return { kind: "stale" };
  if (response.status === 409 && body.message === "OBJECT_ALREADY_PENDING") {
    return { kind: "pending", role: body.data?.lockedRole === "NEW_SPONSOR" ? "NEW_SPONSOR" : "SUBJECT", operationId: typeof body.data?.pendingOperationId === "string" ? body.data.pendingOperationId : undefined };
  }
  throw new SponsorRequestError(response.status, String(body.message ?? ""), body.data);
}

/** TODO(hd-impl): 占位的原样重试：同一命令号、同一请求体再发一次（OP-94）；回包分法同 submitSponsorChange。 */
export async function retrySponsorChange(record: SponsorPendingRecord): Promise<SponsorSubmitOutcome> {
  try {
    const response = await fetch("/api/admin/platform/audit/operations", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "Idempotency-Key": record.commandKey },
      body: JSON.stringify(record.request),
    });
    const body = await response.json().catch(() => null) as { code?: number; message?: string; data?: Record<string, unknown> | null } | null;
    if (response.ok && body?.code === 0 && typeof body.data?.id === "string") return { kind: "ok", ticketId: body.data.id };
    if (response.status >= 500 || !body) return { kind: "unknown", record };
    throw new SponsorRequestError(response.status, String(body.message ?? ""), body.data);
  } catch (error) {
    if (error instanceof SponsorRequestError) throw error;
    return { kind: "unknown", record };
  }
}

/** 查到的原操作，界面按这几种写（05d）。 */
export type SponsorQueryState = "pending" | "approved" | "rejected" | "withdrawn" | "stale" | "expired" | "absent" | "error";

/** TODO(hd-impl): 占位查询，不核对票和原操作是否对得上；查无按 A2_PROPOSAL_NOT_FOUND 判定、本地 24 小时时限都由接逻辑时补。 */
export async function querySponsorProposal(record: SponsorPendingRecord): Promise<{ state: SponsorQueryState; ticket?: A2OperationRow }> {
  try {
    const ticket = await fetchA2ProposalByKey(record.commandKey, true);
    if (!ticket) return { state: "absent" };
    const snapshot = sponsorSnapshotOf(ticket);
    const state = ticket.status === "rejected" && snapshot?.staleReasons?.length ? "stale" : ticket.status as SponsorQueryState;
    return { state, ticket };
  } catch {
    return { state: "error" };
  }
}

/** TODO(hd-impl): 占位读取，不校验快照。 */
export function sponsorSnapshotOf(ticket: Pick<A2OperationRow, "operationCode"> & { sponsorChangeSnapshot?: unknown }): SponsorTicketSnapshot | undefined {
  if (ticket.operationCode !== SPONSOR_OP) return undefined;
  const snapshot = ticket.sponsorChangeSnapshot as SponsorTicketSnapshot | undefined;
  return snapshot && typeof snapshot === "object" && snapshot.preview ? snapshot : undefined;
}
