import { adminAccountIdentity, parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { ASSIGNMENT_SOURCE_LABELS } from "./support-advisor-contract.ts";

export const SPONSOR_OP = "c1_user_sponsor_change";

export type SponsorFindBy = "REFERRAL_CODE" | "USER_NO" | "PHONE";

export interface SponsorParty {
  userNo: string;
  nickname: string;
  phoneMasked: string | null;
  referralCode: string | null;
  status: string;
  vRank: string | null;
  sandbox: boolean;
  supportAdvisorName?: string | null;
  supportAdvisorIdentity?: AdminIdentity | null;
  /** 只有本人带：本人现在的专属客服是怎么分到的。 */
  supportBindingSource?: string | null;
}

export interface SponsorAdvisorChange {
  fromAgentAdminId: number | null;
  fromAgentName: string | null;
  fromAgentIdentity?: AdminIdentity | null;
  count: number | null;
  bySource: Partial<Record<"MANUAL" | "ADVISOR_CODE" | "INHERITED" | "RANDOM" | "MIGRATED", number | null>>;
}

export interface SponsorAdvisorPlan {
  targetState: "AVAILABLE" | "NONE" | "UNAVAILABLE";
  target: { agentAdminId: number; name: string; nameIdentity?: AdminIdentity | null; paused: boolean; boundCount: number | null; unavailableReason: "AGENT_DISABLED" | "QUALIFICATION_REVOKED" | null } | null;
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
  previewVersion: string | null;
}

export interface SponsorResult {
  actualTotal: number;
  actualRebound?: number | null;
  actualKeptSameAdvisor?: number | null;
  actualKeptAll?: number | null;
  actualFromPool?: number | null;
  actualSkipped?: { deregistered: number | null } | null;
  actualDeletedTraversed: number;
  newMembersSinceSnapshot: number;
  vRankEvaluationQueued: boolean;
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

function invalid(field: string): never {
  throw new Error(`C1_SPONSOR_RESPONSE_INVALID:${field}`);
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) invalid(field);
  return value;
}

function nullableText(value: unknown, field: string): string | null {
  return value === null ? null : text(value, field);
}

function flag(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") invalid(field);
  return value;
}

function count(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) invalid(field);
  return value;
}

function agentId(value: unknown, field: string): number {
  const id = count(value, field);
  if (id === 0) invalid(field);
  return id;
}

function list(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) invalid(field);
  return value;
}

function choice<T extends string>(value: unknown, choices: readonly T[], field: string): T {
  const member = choices.find(item => item === value);
  if (member === undefined) invalid(field);
  return member;
}

function reasons(value: unknown, known: Record<string, string>, field: string) {
  return list(value, field).map(item => choice(item, Object.keys(known), field));
}

function party(value: unknown, field: string, includeAdvisor: boolean, subject = false): SponsorParty {
  const row = object(value, field);
  const nickname = row.nickname;
  if (typeof nickname !== "string") invalid(`${field}.nickname`);
  return {
    userNo: text(row.userNo, `${field}.userNo`),
    nickname,
    phoneMasked: nullableText(row.phoneMasked, `${field}.phoneMasked`),
    referralCode: nullableText(row.referralCode, `${field}.referralCode`),
    status: text(row.status, `${field}.status`),
    vRank: nullableText(row.vRank, `${field}.vRank`),
    sandbox: flag(row.sandbox, `${field}.sandbox`),
    ...(includeAdvisor ? {
      supportAdvisorName: nullableText(row.supportAdvisorName, `${field}.supportAdvisorName`),
      supportAdvisorIdentity: parseAdminIdentity(row.supportAdvisorIdentity),
    } : {}),
    ...(includeAdvisor && subject ? { supportBindingSource: row.supportBindingSource === null
      ? null : choice(row.supportBindingSource, Object.keys(ASSIGNMENT_SOURCE_LABELS), `${field}.supportBindingSource`) } : {}),
  };
}

export function parseSponsorCandidate(value: unknown, subjectUserNo: string) {
  const candidate = party(object(value, "candidate envelope").candidate, "candidate", true);
  if (candidate.userNo === subjectUserNo || candidate.status !== "ACTIVE") invalid("candidate eligibility");
  return candidate;
}

function advisorPlan(value: unknown, exact: (value: unknown, field: string) => number | null): SponsorAdvisorPlan {
  const row = object(value, "advisor");
  const targetState = choice(row.targetState, ["AVAILABLE", "NONE", "UNAVAILABLE"] as const, "advisor.targetState");
  const rawTarget = row.target === null ? null : object(row.target, "advisor.target");
  const targetName = rawTarget ? text(rawTarget.name, "target.name") : "";
  const target = rawTarget && {
    agentAdminId: agentId(rawTarget.agentAdminId, "target.agentAdminId"),
    name: targetName,
    nameIdentity: adminAccountIdentity(targetName, rawTarget.username, rawTarget.alias),
    paused: flag(rawTarget.paused, "target.paused"),
    boundCount: exact(rawTarget.boundCount, "target.boundCount"),
    unavailableReason: rawTarget.unavailableReason === null ? null
      : choice(rawTarget.unavailableReason, ["AGENT_DISABLED", "QUALIFICATION_REVOKED"] as const, "target.unavailableReason"),
  };
  if ((targetState === "NONE") !== (target === null)
    || target && (targetState === "UNAVAILABLE") !== (target.unavailableReason !== null)) invalid("advisor.target");
  const changes = list(row.changes, "advisor.changes").map(value => {
    const item = object(value, "advisor.change");
    const fromAgentAdminId = item.fromAgentAdminId === null ? null : agentId(item.fromAgentAdminId, "change.fromAgentAdminId");
    const fromAgentName = nullableText(item.fromAgentName, "change.fromAgentName");
    if ((fromAgentAdminId === null) !== (fromAgentName === null)) invalid("advisor.change origin");
    const members = exact(item.count, "change.count");
    const bySource = Object.fromEntries(Object.entries(object(item.bySource, "change.bySource")).map(([source, quantity]) => [
      choice(source, Object.keys(ASSIGNMENT_SOURCE_LABELS), "change.bySource"), exact(quantity, "change.bySource count"),
    ]));
    if (members !== null && fromAgentAdminId !== null && Object.values(bySource).reduce<number>((sum, quantity) => sum + (quantity ?? 0), 0) !== members) invalid("advisor.change source total");
    return { fromAgentAdminId, fromAgentName, fromAgentIdentity: parseAdminIdentity(item.fromAgentIdentity), count: members, bySource };
  });
  const skipped = object(row.skipped, "advisor.skipped");
  return {
    targetState, target, changes,
    rebindTotal: exact(row.rebindTotal, "advisor.rebindTotal"),
    keptSameAdvisor: exact(row.keptSameAdvisor, "advisor.keptSameAdvisor"),
    keptAll: exact(row.keptAll, "advisor.keptAll"),
    fromPool: exact(row.fromPool, "advisor.fromPool"),
    skipped: { deleted: exact(skipped.deleted, "skipped.deleted"), deregistered: exact(skipped.deregistered, "skipped.deregistered") },
  };
}

function readPreview(value: unknown, allowRedacted: boolean): SponsorPreview {
  const row = object(value, "preview");
  const completeness = choice(row.completeness, ["COMPLETE", "INCOMPLETE"] as const, "completeness");
  const incompleteReasons = reasons(row.incompleteReasons, SPONSOR_INCOMPLETE, "incompleteReasons");
  const complete = completeness === "COMPLETE";
  if (complete !== (incompleteReasons.length === 0)) invalid("completeness");
  const exact = (value: unknown, field: string) => complete ? count(value, field) : value === null ? null : invalid(field);
  const affectedRow = object(row.affected, "affected");
  const affected = { total: exact(affectedRow.total, "affected.total"), descendants: exact(affectedRow.descendants, "affected.descendants") };
  if (affected.total !== null && affected.total !== affected.descendants! + 1) invalid("affected total");

  const advisor = allowRedacted && !Object.hasOwn(row, "advisor") ? undefined : advisorPlan(row.advisor, exact);
  const subject = party(row.subject, "subject", !!advisor, true);
  const oldSponsor = row.oldSponsor === null ? null : party(row.oldSponsor, "oldSponsor", !!advisor);
  const newSponsor = party(row.newSponsor, "newSponsor", !!advisor);
  if (newSponsor.status !== "ACTIVE" || newSponsor.userNo === subject.userNo || newSponsor.userNo === oldSponsor?.userNo
    || subject.sandbox !== newSponsor.sandbox || ["DISABLED", "DELETED"].includes(subject.status)) invalid("preview eligibility");

  if (advisor && affected.total !== null) {
    const { targetState, rebindTotal, keptSameAdvisor, keptAll, changes, skipped, fromPool } = advisor;
    if (rebindTotal! + keptSameAdvisor! + keptAll! + skipped.deregistered! !== affected.total
      || (targetState === "AVAILABLE" ? keptAll !== 0 : rebindTotal !== 0 || keptSameAdvisor !== 0)
      || changes.reduce((sum, change) => sum + change.count!, 0) !== rebindTotal
      || new Set(changes.map(change => change.fromAgentAdminId)).size !== changes.length
      || (changes.find(change => change.fromAgentAdminId === null)?.count ?? 0) !== fromPool) invalid("advisor member totals");
  }
  return {
    subject, oldSponsor, newSponsor, affected, advisor, completeness, incompleteReasons,
    ...(!advisor || Object.hasOwn(row, "deletedTraversed") ? { deletedTraversed: exact(row.deletedTraversed, "deletedTraversed") } : {}),
    previewVersion: complete ? text(row.previewVersion, "previewVersion") : row.previewVersion === null ? null : invalid("previewVersion"),
  };
}

export function parseSponsorPreview(value: unknown, subjectUserNo: string, sponsorUserNo: string) {
  const preview = readPreview(value, false);
  if (preview.subject.userNo !== subjectUserNo || preview.newSponsor.userNo !== sponsorUserNo) invalid("preview identity");
  return preview;
}

function readResult(value: unknown, preview: SponsorPreview): SponsorResult {
  const row = object(value, "result");
  const actualTotal = count(row.actualTotal, "actualTotal");
  const newMembersSinceSnapshot = count(row.newMembersSinceSnapshot, "newMembersSinceSnapshot");
  const actualDeletedTraversed = count(row.actualDeletedTraversed, "actualDeletedTraversed");
  const vRankEvaluationQueued = flag(row.vRankEvaluationQueued, "vRankEvaluationQueued");
  const result = { actualTotal, newMembersSinceSnapshot, actualDeletedTraversed, vRankEvaluationQueued };
  if (!preview.advisor) return result;

  const actualRebound = count(row.actualRebound, "actualRebound");
  const actualKeptSameAdvisor = count(row.actualKeptSameAdvisor, "actualKeptSameAdvisor");
  const actualKeptAll = count(row.actualKeptAll, "actualKeptAll");
  const actualFromPool = count(row.actualFromPool, "actualFromPool");
  const deregistered = count(object(row.actualSkipped, "actualSkipped").deregistered, "actualSkipped.deregistered");
  if (actualRebound + actualKeptSameAdvisor + actualKeptAll + deregistered !== actualTotal || actualFromPool > actualRebound
    || (preview.advisor.targetState === "AVAILABLE" ? actualKeptAll !== 0 : actualRebound !== 0 || actualKeptSameAdvisor !== 0)) invalid("actual member totals");
  return { ...result, actualRebound, actualKeptSameAdvisor, actualKeptAll, actualFromPool, actualSkipped: { deregistered } };
}

export function parseSponsorTicketSnapshot(value: unknown, status: string): SponsorTicketSnapshot {
  const row = object(value, "snapshot");
  const preview = readPreview(row.preview, true);
  if (preview.completeness !== "COMPLETE") invalid("snapshot completeness");
  const result = row.result == null ? row.result : readResult(row.result, preview);
  const staleReasons = row.staleReasons == null ? row.staleReasons : reasons(row.staleReasons, SPONSOR_STALE, "staleReasons");
  if ((status === "approved") !== !!result || staleReasons?.length && status !== "rejected") invalid("snapshot status");
  return { preview, result, staleReasons };
}
