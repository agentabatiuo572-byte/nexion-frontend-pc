import { isInvitationCount } from "./invitation-read-contract";
import { compareDecimal } from "./f1-rank-benefit";
import { parseSupportId, supportObject, supportQuery, supportRequest } from "./m-support-client";
import { teamReadFailure, type TeamMembersPage, type TeamMembersQuery } from "./team-members-client";
import {
  invalidTeamResponse as invalid, parseTeamGrowth, parseTeamNewMembers, parseTeamPublication,
  recentProjection, TEAM_WINDOWS, type TeamGrowth, type TeamNewMembers, type TeamPublication, type TeamStats, type TeamWindow,
} from "./team-statistics";
import { usersRequest } from "./user360-client";

// 分析没有组单数、本人付款或固定七层的 levels。
export type AnalysisScope = "c1" | "support";
export type AnalysisTarget = { scope: AnalysisScope; targetId: string; scoped: boolean };
export type AnalysisGroup = { count: number } & (
  | { paidCount: number; amountUsdt: string; reason?: never }
  | { paidCount: number; reason: "REFUND_AMOUNT_UNKNOWN"; amountUsdt?: never }
  | { reason: "MEMBER_PAYMENT_UNKNOWN"; paidCount?: never; amountUsdt?: never }
);
// B316 目标契约：分层和两个小计只给新增人数，不重复下发合计或逐层付款。
export type AnalysisBreakdown = AnalysisGroup & { newMembers?: Record<TeamWindow, TeamNewMembers> };
export type AnalysisLayer = AnalysisBreakdown & { layer: number };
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
    total: AnalysisGroup; firstSeven: AnalysisBreakdown; beyondSeven: AnalysisBreakdown; maxDepth: number | null; growth?: TeamGrowth | null;
  } }
);

function userCode(value: unknown) {
  return typeof value === "string" && /^U\d+$/.test(value) ? value : invalid();
}

function group(row: Record<string, unknown>): AnalysisGroup {
  const { count, paidCount, amountUsdt, reason } = row;
  if (!isInvitationCount(count)) invalid();
  if (reason === "MEMBER_PAYMENT_UNKNOWN" && count > 0 && paidCount === undefined && amountUsdt === undefined) return { count, reason };
  if (!isInvitationCount(paidCount) || paidCount > count) invalid();
  if (reason === "REFUND_AMOUNT_UNKNOWN" && paidCount > 0 && amountUsdt === undefined) return { count, paidCount, reason };
  if (reason !== undefined || typeof amountUsdt !== "string" || !/^\d+(?:\.\d+)?$/.test(amountUsdt)
    || /[1-9]/.test(amountUsdt) !== (paidCount > 0)) invalid();
  return { count, paidCount, amountUsdt };
}

/** 各组各自传播未知。先按最长小数位补齐，再以整数核原额，不用舍入后的显示值。 */
function checkedSum(sum: AnalysisBreakdown, layers: AnalysisLayer[]) {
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

function breakdown(row: Record<string, unknown>): AnalysisBreakdown {
  const base = group(row);
  const newMembers = recentProjection(() => {
    const counts = row.newMembers;
    if (!counts || typeof counts !== "object" || Object.keys(counts).length !== 2 || !("7d" in counts) || !("30d" in counts)) invalid();
    const week = parseTeamNewMembers(counts["7d"], base.count);
    const month = parseTeamNewMembers(counts["30d"], base.count);
    if ((week.value === null) !== (month.value === null) || (week.value !== null && week.value > month.value!)) invalid();
    return { "7d": week, "30d": month };
  });
  return newMembers ? { ...base, newMembers } : base;
}

function checkNewMembers(window: TeamWindow, expected: TeamNewMembers, layers: AnalysisLayer[]) {
  let sum = 0;
  for (const layer of layers) {
    const count = layer.newMembers![window].value;
    if (count === null) {
      if (expected.value !== null) invalid();
      return;
    }
    sum += count;
  }
  if (sum !== expected.value) invalid();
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

export function parseAnalysis(value: unknown, target: AnalysisTarget, expectedTeamVersion?: string, showGrowth = true): TeamAnalysis {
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
    const row = supportObject(item, "analysis.layer");
    if (row.layer !== index + 1) invalid();
    return { layer: row.layer, ...breakdown(row) };
  });
  if (levels.at(-1)?.count === 0) invalid();
  const first = levels.slice(0, 7), rest = levels.slice(7);
  const total = checkedSum(group(supportObject(summary.total, "analysis.group")), levels);
  const firstSeven = checkedSum(breakdown(supportObject(summary.firstSeven, "analysis.group")), first);
  const beyondSeven = checkedSum(breakdown(supportObject(summary.beyondSeven, "analysis.group")), rest);
  const growth = !showGrowth ? null : recentProjection(() => {
    if (!firstSeven.newMembers || !beyondSeven.newMembers || levels.some(layer => !layer.newMembers)) invalid();
    const growth = parseTeamGrowth(summary.growth, total, levels[0] ?? { count: 0, paidCount: 0, amountUsdt: "0" });
    for (const window of TEAM_WINDOWS) {
      checkNewMembers(window, growth[window].total.count, levels);
      checkNewMembers(window, growth[window].direct.count, levels.slice(0, 1));
      checkNewMembers(window, firstSeven.newMembers![window], first);
      checkNewMembers(window, beyondSeven.newMembers![window], rest);
    }
    return growth;
  });
  if (!growth) {
    for (const row of [...levels, firstSeven, beyondSeven]) delete row.newMembers;
  }
  return { root, team, rootStatus, chain: lineage, layers: levels, summary: { maxDepth, total, firstSeven, beyondSeven, growth } };
}

export async function fetchTeamAnalysis(target: AnalysisTarget, capability: "supported" | "failed", expectedTeamVersion?: string, signal?: AbortSignal) {
  const { targetId, scope } = target;
  if (expectedTeamVersion !== undefined && !expectedTeamVersion.trim()) invalid();
  // 两个分析端点都要求显式选用此路由，否则连累计、分层和上级链也只返回 404。
  // 信号失败时仍按原团队读权取分析，但剔除汇总和各层近期数，不据此推断能力。
  const search = supportQuery({ expectedTeamVersion, includeTeamGrowth: "true" });
  const timeout = AbortSignal.timeout(30_000);
  const init = { signal: signal ? AbortSignal.any([signal, timeout]) : timeout };
  const data = scope === "support"
    ? await supportRequest(`/support-workbench/customers/${parseSupportId(targetId, "customerId")}/team-analysis${search}`, value => value, init)
    : await usersRequest<unknown>(`/profiles/${userCode(targetId)}/team-analysis${search}`, init);
  return parseAnalysis(data, target, expectedTeamVersion, capability === "supported");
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
  if (summary.growth && page.teamStats?.growth) {
    for (const window of TEAM_WINDOWS) {
      for (const group of ["direct", "total"] as const) {
        const expected = summary.growth[window][group], actual = page.teamStats?.growth?.[window][group];
        if (!actual || expected.count.value !== actual.count.value || expected.paidCount.value !== actual.paidCount.value
          || expected.paidCount.reason !== actual.paidCount.reason || expected.amountUsdt.reason !== actual.amountUsdt.reason) invalid();
        const a = expected.amountUsdt.value, b = actual.amountUsdt.value;
        if (a !== b && (a === null || b === null || compareDecimal(a, b) !== 0)) invalid();
      }
    }
  }
  if (query.keyword || query.vRank || (query.paymentStatus && query.paymentStatus !== "ALL")) return;
  if (query.registeredWithin) {
    // 全部和直接已在名单客户端核过；层级可能是旧网址保留的超界值。
    if (query.layer && page.total !== null) {
      const layer = layers[query.layer - 1];
      const count = layer ? layer.newMembers?.[query.registeredWithin].value : 0;
      if (count != null && (page.total > count || (page.status === "AVAILABLE" && page.total !== count))) invalid();
    }
    return;
  }
  if (page.status !== "AVAILABLE") return;
  const direct = layers[0]?.count ?? 0;
  const count = query.layer ? layers[query.layer - 1]?.count ?? 0 : query.relation === "ALL" ? summary.total.count
    : query.relation === "DIRECT" ? direct : summary.total.count - direct;
  if (page.total !== count) invalid();
}

export const analysisTerminalText = {
  deleted: "这位用户已删除，没有团队分析", robot: "机器人没有邀请团队", notfound: "没有找到这位用户", outscope: "客户不在你的范围",
};
export type AnalysisTerminal = keyof typeof analysisTerminalText | "denied" | "session";
export function analysisFailure(failure: ReturnType<typeof teamReadFailure>, scoped: boolean) {
  const { status, apiCode, code, kind } = failure;
  const effective = status === 200 ? apiCode : status;
  if (effective === 401) return "session";
  if (kind === "out-of-scope") return "outscope";
  if (effective === 403) return "denied";
  if (kind === "user-missing") return scoped ? "outscope" : "notfound";
  if (effective === 404 && code === "USER_DELETED") return scoped ? "outscope" : "deleted";
  if (effective === 422 && code === "ROBOT_NOT_SUPPORTED") return scoped ? "outscope" : "robot";
  return kind === "changed" ? "changed" : "failed";
}
