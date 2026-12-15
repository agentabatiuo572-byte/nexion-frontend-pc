import { isInvitationCount } from "./invitation-read-contract";
import { parseSupportId, supportObject, supportQuery, supportRequest } from "./m-support-client";
import { teamReadFailure, type TeamMembersPage, type TeamMembersQuery } from "./team-members-client";
import { invalidTeamResponse as invalid, parseTeamPublication, type TeamPublication, type TeamStats } from "./team-statistics";
import { usersRequest } from "./user360-client";

// 临时契约，待 B307 定稿后对齐。分析没有组单数、本人付款或固定七层的 levels。
export type AnalysisScope = "c1" | "support";
export type AnalysisTarget = { scope: AnalysisScope; targetId: string; scoped: boolean };
export type AnalysisGroup = { count: number } & (
  | { paidCount: number; amountUsdt: string; reason?: never }
  | { paidCount: number; reason: "REFUND_AMOUNT_UNKNOWN"; amountUsdt?: never }
  | { reason: "MEMBER_PAYMENT_UNKNOWN"; paidCount?: never; amountUsdt?: never }
);
export type AnalysisLayer = AnalysisGroup & { layer: number };
export type AnalysisAncestor = { userNo: string } & (
  | { state: "DELETED"; navigable: false; nickname?: never; targetId?: never }
  | ({ state: "PRESENT"; nickname: string | null } & (
    | { navigable: false; targetId?: never } | { navigable: true; targetId: string }))
);
export type AnalysisChain = { state: "NONE" } | { state: "UNKNOWN"; reason: string }
  | { state: "READY"; ancestors: AnalysisAncestor[] };
export type TeamAnalysis = { root: { userNo: string; sandbox: boolean }; team: TeamPublication } & (
  | { rootStatus: "NO_STATS" | "PENDING" }
  | { rootStatus: "RELATION_ERROR"; reason: NonNullable<TeamStats["reason"]>; chain: AnalysisChain }
  | { rootStatus: "READY"; chain: AnalysisChain; layers: AnalysisLayer[]; summary: {
    total: AnalysisGroup; firstSeven: AnalysisGroup; beyondSeven: AnalysisGroup; maxDepth: number | null;
  } }
);

function userCode(value: unknown) {
  return typeof value === "string" && /^U\d+$/.test(value) ? value : invalid();
}

function group(value: unknown): AnalysisGroup {
  const { count, paidCount, amountUsdt, reason } = supportObject(value, "analysis.group");
  if (!isInvitationCount(count)) invalid();
  if (reason === "MEMBER_PAYMENT_UNKNOWN" && count > 0 && paidCount === undefined && amountUsdt === undefined) return { count, reason };
  if (!isInvitationCount(paidCount) || paidCount > count) invalid();
  if (reason === "REFUND_AMOUNT_UNKNOWN" && paidCount > 0 && amountUsdt === undefined) return { count, paidCount, reason };
  if (reason !== undefined || typeof amountUsdt !== "string" || !/^\d+(?:\.\d+)?$/.test(amountUsdt)
    || /[1-9]/.test(amountUsdt) !== (paidCount > 0)) invalid();
  return { count, paidCount, amountUsdt };
}

/** 各组各自传播未知。先按最长小数位补齐，再以整数核原额，不用舍入后的显示值。 */
function checkedSum(value: unknown, layers: AnalysisLayer[]) {
  const sum = group(value);
  const reason = layers.some(row => row.reason === "MEMBER_PAYMENT_UNKNOWN") ? "MEMBER_PAYMENT_UNKNOWN"
    : layers.some(row => row.reason === "REFUND_AMOUNT_UNKNOWN") ? "REFUND_AMOUNT_UNKNOWN" : undefined;
  if (sum.count !== layers.reduce((n, row) => n + row.count, 0) || sum.reason !== reason) invalid();
  if (sum.reason === "MEMBER_PAYMENT_UNKNOWN") return sum;
  if (sum.paidCount !== layers.reduce((n, row) => n + row.paidCount!, 0)) invalid();
  if (sum.reason === "REFUND_AMOUNT_UNKNOWN") return sum;
  const places = (s: string) => s.split(".")[1]?.length ?? 0;
  const scale = layers.reduce((max, row) => Math.max(max, places(row.amountUsdt!)), places(sum.amountUsdt));
  const units = (s: string) => {
    const [whole, fraction = ""] = s.split(".");
    return BigInt(whole + fraction.padEnd(scale, "0"));
  };
  if (units(sum.amountUsdt) !== layers.reduce((n, row) => n + units(row.amountUsdt!), BigInt(0))) invalid();
  return sum;
}

function chain(value: unknown, root: string, target: AnalysisTarget): AnalysisChain {
  const { state, reason, ancestors } = supportObject(value, "analysis.chain");
  if (state === "NONE" && ancestors === undefined && reason === undefined) return { state };
  if (state === "UNKNOWN" && ancestors === undefined && typeof reason === "string" && reason.trim()) return { state, reason };
  if (state !== "READY" || reason !== undefined || !Array.isArray(ancestors) || !ancestors.length) invalid();
  const seen = new Set([root]);
  const targets = new Set([target.targetId]);
  return { state, ancestors: ancestors.map((item): AnalysisAncestor => {
    const row = supportObject(item, "analysis.ancestor");
    const { state, nickname, navigable, targetId } = row;
    const userNo = userCode(row.userNo);
    if (seen.has(userNo) || row.customerId !== undefined || row.userId !== undefined) invalid();
    seen.add(userNo);
    if (state === "DELETED" && navigable === false && nickname === undefined && targetId === undefined) return { state, userNo, navigable };
    if (state !== "PRESENT" || (nickname !== null && typeof nickname !== "string")) invalid();
    if (navigable === false && target.scoped && targetId === undefined) return { state, userNo, nickname, navigable };
    if (navigable !== true || typeof targetId !== "string" || targets.has(targetId)) invalid();
    if (target.scope === "c1" ? targetId !== userNo : !/^[1-9]\d*$/.test(targetId) || !Number.isSafeInteger(Number(targetId))) invalid();
    targets.add(targetId);
    return { state, userNo, nickname, navigable, targetId };
  }) };
}

function parseAnalysis(value: unknown, target: AnalysisTarget, expectedTeamVersion?: string): TeamAnalysis {
  const row = supportObject(value, "analysis");
  const { rootStatus, reason, layers } = row;
  const team = parseTeamPublication(row, expectedTeamVersion, true);
  const raw = supportObject(row.root, "analysis.root");
  const userNo = userCode(raw.userNo);
  if (typeof raw.sandbox !== "boolean" || (target.scope === "support" ? raw.sandbox : userNo !== target.targetId)) invalid();
  const root = { userNo, sandbox: raw.sandbox };
  if (rootStatus !== "READY" && (layers !== undefined || row.summary !== undefined)) invalid();
  if (rootStatus !== "RELATION_ERROR" && reason !== undefined) invalid();
  if (team.mode === "NO_STATS" || team.teamStatus === "PENDING") {
    if (row.chain !== undefined || rootStatus !== (team.mode === "NO_STATS" ? "NO_STATS" : "PENDING")) invalid();
    return { root, team, rootStatus: team.mode === "NO_STATS" ? "NO_STATS" : "PENDING" };
  }
  const lineage = chain(row.chain, userNo, target);
  if (rootStatus === "RELATION_ERROR") {
    if (reason !== "CYCLE" && reason !== "ENVIRONMENT_CONFLICT" && reason !== "UNKNOWN_ENVIRONMENT") invalid();
    return { root, team, rootStatus, reason, chain: lineage };
  }
  const summary = supportObject(row.summary, "analysis.summary");
  const { maxDepth } = summary;
  if (rootStatus !== "READY" || !Array.isArray(layers) || (maxDepth !== null && (!isInvitationCount(maxDepth) || maxDepth === 0))
    || layers.length !== (maxDepth ?? 0)) invalid();
  const levels = layers.map((item, index) => {
    const { layer } = supportObject(item, "analysis.layer");
    if (layer !== index + 1) invalid();
    return { layer, ...group(item) };
  });
  if (levels.at(-1)?.count === 0) invalid();
  return { root, team, rootStatus, chain: lineage, layers: levels, summary: {
    maxDepth, total: checkedSum(summary.total, levels), firstSeven: checkedSum(summary.firstSeven, levels.slice(0, 7)),
    beyondSeven: checkedSum(summary.beyondSeven, levels.slice(7)),
  } };
}

export async function fetchTeamAnalysis(target: AnalysisTarget, expectedTeamVersion?: string, signal?: AbortSignal) {
  const { targetId, scope } = target;
  if (expectedTeamVersion !== undefined && !expectedTeamVersion.trim()) invalid();
  const search = supportQuery({ expectedTeamVersion });
  const timeout = AbortSignal.timeout(30_000);
  const init = { signal: signal ? AbortSignal.any([signal, timeout]) : timeout };
  const data = scope === "support"
    ? await supportRequest(`/support-workbench/customers/${parseSupportId(targetId, "customerId")}/team-analysis${search}`, value => value, init)
    : await usersRequest<unknown>(`/profiles/${userCode(targetId)}/team-analysis${search}`, init);
  return parseAnalysis(data, target, expectedTeamVersion);
}

/** 只对照同一根、同版和同范围。PARTIAL 的 total 是已读数，不能拿来改汇总。 */
export function checkAnalysisMembers(analysis: TeamAnalysis, page: TeamMembersPage, query: TeamMembersQuery) {
  if (analysis.root.userNo !== page.userNo || analysis.team.teamVersion !== page.team.teamVersion
    || analysis.team.teamAsOf !== page.team.teamAsOf) invalid();
  const state = page.team.mode === "NO_STATS" ? "NO_STATS" : page.team.teamStatus === "PENDING" ? "PENDING"
    : page.teamStats?.reason ? "RELATION_ERROR" : "READY";
  if (state !== analysis.rootStatus || (analysis.rootStatus === "RELATION_ERROR" && analysis.reason !== page.teamStats?.reason)) invalid();
  if (analysis.rootStatus !== "READY") return;
  const { summary, layers } = analysis;
  if (summary.maxDepth !== (page.teamStats?.maxDepth ?? null) || summary.total.count !== page.teamStats?.total.count) invalid();
  if (page.status !== "AVAILABLE" || query.keyword || query.vRank || (query.paymentStatus && query.paymentStatus !== "ALL")) return;
  const direct = layers[0]?.count ?? 0;
  const count = query.layer ? layers[query.layer - 1]?.count ?? 0 : query.relation === "ALL" ? summary.total.count
    : query.relation === "DIRECT" ? direct : summary.total.count - direct;
  if (page.total !== count) invalid();
}

export const analysisTerminalText = {
  deleted: "这位用户已删除，没有团队分析", robot: "机器人没有邀请团队", notfound: "没有找到这位用户", outscope: "客户不在你的范围",
};
export type AnalysisTerminal = keyof typeof analysisTerminalText | "denied" | "session";
export function analysisFailure(failure: ReturnType<typeof teamReadFailure>, scoped: boolean, analysisRoute: boolean) {
  const { status, apiCode, code, kind } = failure;
  const effective = status === 200 ? apiCode : status;
  if (effective === 401) return "session";
  if (effective === 403) return "denied";
  if (kind === "out-of-scope") return "outscope";
  if (kind === "user-missing") return scoped ? "outscope" : "notfound";
  if (effective === 404 && code === "USER_DELETED") return scoped ? "outscope" : "deleted";
  if (effective === 422 && code === "ROBOT_NOT_SUPPORTED") return scoped ? "outscope" : "robot";
  if (analysisRoute && kind === "route-missing") return "not-open";
  return kind === "changed" ? "changed" : "failed";
}
