import { parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { isIdempotencyOutcomeOpen, outcomeStaysUnknown } from "@/lib/admin/outcome-classification";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import { currentAdminOperator } from "@/lib/admin/current-operator";
import { isK1LocalIsoDateTime } from "@/lib/admin/k1-date-contract";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import type { A3PlatformParam } from "@/lib/admin/a3-client";
import { parseCustomerPhoneFields, type CustomerPhoneFields } from "./customer-phone";

type ApiResult<T> = {
  code?: number;
  message?: string;
  data?: T;
};

export type AdminPage<T> = {
  total: number;
  pageNum: number;
  pageSize: number;
  records: T[];
};

export type K1ClusterLayer = "all" | "ip" | "device" | "payment";
export type K1ClusterStatusFilter = "all" | ClusterStatus;
export type K1ClusterSort = "strength_desc" | "account_desc";

export type K1PaginationQuery = {
  clusterPageNum?: number;
  clusterPageSize?: number;
  clusterLayer?: K1ClusterLayer;
  clusterStatus?: K1ClusterStatusFilter;
  clusterSort?: K1ClusterSort;
  whitelistPageNum?: number;
  whitelistPageSize?: number;
};

export type K3PaginationQuery = {
  rulePageNum?: number;
  rulePageSize?: number;
  hitPageNum?: number;
  hitPageSize?: number;
  hitAction?: "all" | RuleAction;
};

export type K4PaginationQuery = {
  overridePageNum?: number;
  overridePageSize?: number;
};

export type KRiskOverviewQuery = {
  multiAccount?: K1PaginationQuery;
  withdrawRules?: K3PaginationQuery;
  scoring?: K4PaginationQuery;
};

export function newK1CommandKey() {
  return `k-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

type RiskRequestInit = RequestInit & { commandKey?: string };

export class K1OutcomeUncertainError extends Error {
  constructor(message: string, readonly commandKey: string) {
    super(message);
    this.name = "K1OutcomeUncertainError";
  }
}

/** 后端明确拒绝。409 的具体原因由 reasonCode 区分（审批、对象锁或版本冲突）。 */
export class K1RequestError extends Error {
  constructor(message: string, readonly status: number, readonly reasonCode?: string, readonly apiCode?: number) {
    super(message);
    this.name = "K1RequestError";
  }
}

async function apiRequest<T>(path: string, init?: RiskRequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const isWrite = !!init?.method && init.method !== "GET";
  const isK1ApprovalWrite = isWrite && (path.startsWith("/multi-account/params/") || path.startsWith("/multi-account/release-params/")
    || /^\/multi-account\/releases\/[^/]+\/manual$/.test(path));
  const commandKey = init?.commandKey ?? newK1CommandKey();
  if (isWrite && !headers.has("Idempotency-Key")) headers.set("Idempotency-Key", commandKey);
  let res: Response;
  try {
    res = await guardedFetch(`/api/admin/risk${path}`, { ...init, headers, cache: "no-store" });
  } catch (error) {
    if (isWrite) throw new K1OutcomeUncertainError(error instanceof Error ? error.message : "RISK_REQUEST_OUTCOME_UNKNOWN", commandKey);
    throw error;
  }
  let payload: ApiResult<T>;
  try {
    const text = await res.text();
    if (!text) throw new Error("RISK_RESPONSE_BODY_MISSING");
    // BigDecimal JSON tokens must survive before JSON.parse can round them.
    payload = JSON.parse(path === "/arbitrage/overview"
      ? text.replace(/("amountRaw"\s*:\s*)(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*[,}])/g, '$1"$2"')
      : path.startsWith("/multi-account/releases?")
        ? text.replace(/("(?:amount|grossAmount|recoveredAmount|netAmount)"\s*:\s*)(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*[,}])/g, '$1"$2"')
      : text) as ApiResult<T>;
    if (isK1ApprovalWrite && (!payload || typeof payload !== "object" || Array.isArray(payload)
      || payload.code !== undefined && !Number.isInteger(payload.code))) throw new Error("K1_WRITE_RESULT_INVALID");
  } catch (error) {
    if (isWrite) {
      throw new K1OutcomeUncertainError(
        error instanceof Error ? error.message : "RISK_RESPONSE_UNREADABLE",
        commandKey,
      );
    }
    throw error;
  }
  if (isWrite && (res.headers.get("X-Nexion-Upstream-Outcome") === "unknown" || isIdempotencyOutcomeOpen(payload.message))) {
    throw new K1OutcomeUncertainError(formatAdminApiError(payload.message, "RISK_REQUEST_OUTCOME_UNKNOWN"), commandKey);
  }
  if (!res.ok || (payload.code !== undefined && payload.code >= 400)) {
    const status = res.ok && payload.code !== undefined && payload.code >= 400 ? payload.code : res.status;
    const failure = new K1RequestError(formatAdminApiError(payload.message, `RISK_API_${res.status}`, isWrite ? "write" : "read"), status, payload.message, payload.code);
    // General 5xx remain unknown; the shared verdict recognises only K3's exact
    // write-before-mutation 503. Upstream unknown signals have already taken precedence.
    if (isWrite && outcomeStaysUnknown(status, payload.code) && !isExplicitRejection(failure)) {
      throw new K1OutcomeUncertainError(
        formatAdminApiError(payload.message, `RISK_REQUEST_OUTCOME_UNKNOWN_${res.status}`), commandKey);
    }
    throw failure;
  }
  if (isK1ApprovalWrite && payload.code !== 0) throw new K1OutcomeUncertainError("K1_WRITE_RESULT_INVALID", commandKey);
  if (isWrite && (path.startsWith("/withdraw-rules") || path.startsWith("/arbitrage/") || path.startsWith("/scoring/")) && payload.code !== 0) {
    throw new K1OutcomeUncertainError(path.startsWith("/scoring/") ? "K4_WRITE_RESULT_INVALID" : path.startsWith("/arbitrage/") ? "K2_WRITE_RESULT_INVALID" : "K3_WRITE_RESULT_INVALID", commandKey);
  }
  return payload.data as T;
}

function withReason<T extends Record<string, unknown>>(body: T, reason: string, operator = currentAdminOperator()) {
  return { ...body, operator, reason };
}

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function rows<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function str(value: unknown, fallback = "") {
  return typeof value === "string" ? value : value == null ? fallback : String(value);
}

function num(value: unknown, fallback = 0) {
  if (typeof value === "number") return value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(value: unknown, fallback = false) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value === "true" || value === "enabled" || value === "on" || value === "1";
  if (typeof value === "number") return value !== 0;
  return fallback;
}

function strArray(value: unknown) {
  return Array.isArray(value) ? value.map((item) => str(item)).filter(Boolean) : [];
}

function queryString(params: Record<string, string | number | undefined>) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== "") search.set(key, String(value));
  });
  const text = search.toString();
  return text ? `?${text}` : "";
}

function normalizePage<T>(
  value: unknown,
  normalizeRow: (row: Record<string, unknown>) => T,
  fallbackPageNum = 1,
  fallbackPageSize = 5,
): AdminPage<T> {
  if (Array.isArray(value)) {
    const records = rows<Record<string, unknown>>(value).map(normalizeRow);
    return { total: records.length, pageNum: fallbackPageNum, pageSize: fallbackPageSize, records };
  }
  const data = rec(value);
  const records = rows<Record<string, unknown>>(data.records).map(normalizeRow);
  return {
    total: num(data.total, records.length),
    pageNum: num(data.pageNum, fallbackPageNum),
    pageSize: num(data.pageSize, fallbackPageSize),
    records,
  };
}

function parseJsonRows(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export type ClusterStatus = "detected" | "flagged" | "frozen" | "released" | "cleared";
export type TicketSt = "triggered" | "in-review" | "overdue" | "passed" | "rejected";
export type RuleState = "draft" | "active" | "paused" | "archived";
export type RuleAction = "pass" | "delay" | "freeze" | "manual";

export type KRiskParam = {
  key: string;
  name: string;
  value: string;
  val: string;
  version: number;
  adjustable?: boolean;
  unit?: string;
  sub: string;
  note: string;
};

export type K1Node = [string, string, string, string, string, string];
export type K1Gift = [string, string, string];
export type K1Edge = [string, string, string, number];
export type K1Cluster = {
  id: string;
  key: string;
  layer: "ip" | "device" | "payment" | string;
  layerLabel: string;
  n: number;
  strength: number;
  span: string;
  status: ClusterStatus;
  note: string;
  gifts: K1Gift[];
  nodes: K1Node[];
  edges: K1Edge[];
  reviewNote?: string;
  pendingApproval?: { action?: string; submittedBy?: string; submittedByIdentity?: AdminIdentity | null; submittedAt?: string };
  version: number;
};
export type K1WhitelistRow = { cidr: string; note: string; operator: string; operatorIdentity?: AdminIdentity | null; expireText: string; active: boolean };
export type K1ProtectedEntry = CustomerPhoneFields & {
  entryNo: string;
  userId: number;
  userNo: string | null;
  nickname?: string | null;
  clusterId: string;
  sourceType: string;
  sourceRef: string;
  asset: "USDT" | "UVT";
  amount: string;
  /** Optional on the previous backend; preserve new BigDecimal tokens without rounding. */
  grossAmount?: string;
  recoveredAmount?: string;
  netAmount?: string;
  sourceEnvironment?: string;
  status?: string;
  bucket: "pending_review" | "bonus_locked";
  createdAt: string;
};
export type MultiAccountOverview = {
  lastSuccessfulCheckAt: string | null;
  registrationParams: A3PlatformParam[];
  serverCanonical: true;
  domain: "K1";
  stats: Record<string, unknown>;
  params: KRiskParam[];
  /** 收益释放参数(SPEC-7 搬回,合并底账 §二#5):与整簇冻结分开的放行细调,全局风控参数。
   *  形态复用 KRiskParam;缺席(老后端)→ [] 向后兼容,卡片 fail-closed;在场坏形 → 严格抛(K1 契约纪律)。 */
  releaseParams: KRiskParam[];
  clusters: AdminPage<K1Cluster>;
  whitelist: AdminPage<K1WhitelistRow>;
  sources: string[];
};

export type K2StructuredFacts = {
  amounts?: { currency: "USDT" | "UVT"; amountRaw: string | null }[];
  settledCount?: number | null;
  blockedCount?: number | null;
  blockedCountAvailable?: boolean;
  blockedCountBasis?: string;
  amountBasis?: string;
  cellMeaning?: string;
  trialStartEventCount?: number;
  /** B285：刷榜行本周新增直接邀请人数，和 amounts 同一次统计。 */
  weekDirectInviteCount?: number;
  trialCellMeaning?: string;
  trialEventBasis?: string;
};

export type K2Row = {
  rowId: string;
  rid: string;
  structured?: K2StructuredFacts;
  viewKey: string;
  clusterId?: string;
  cluster?: string;
  cells: string[];
  level: number;
  lvl: number;
  actions: string[];
  acts: string[];
  disposition?: string | null;
  version: number;
  clusterStatus?: string;
  clusterVersion?: number;
  pendingApproval?: { action: string | null; submittedBy: string | null; submittedByIdentity?: AdminIdentity | null; submittedAt: string | null } | null;
};
export type K2ViewGroup = { key: string; label: string; sub: string; head: string[]; note: string; rows: K2Row[] };
export type K2Stat = { key: string; name: string; value: string; sub: string; tone: string };
export type ArbitrageOverview = {
  serverCanonical: true;
  domain: "K2";
  stats: K2Stat[];
  params: KRiskParam[];
  welcomeGiftScopeSupported?: Record<string, boolean>;
  paramScopeStatus?: Record<string, { retired: true; requiresScopeChange: true; reason: "K2_WELCOME_GIFT_SCOPE_RETIRED" }>;
  otpInitializationRequired: Record<string, boolean>;
  views: K2ViewGroup[];
  sources?: string[];
};

export type K3Dimension = {
  ruleKey: string;
  ruleId: string;
  name: string;
  conditionText: string;
  conditionDefault: string;
  why: string;
  action: RuleAction;
  note: string;
  icon: string;
  priority?: number;
  version?: number;
};
export type K3Rule = {
  ruleId: string;
  id: string;
  dimension: string;
  dim: string;
  conditionText: string;
  cond: string;
  action: RuleAction;
  act: RuleAction;
  state: RuleState;
  builtIn: boolean;
  priority: number;
  version: number;
};
export type K3RouteCount = { key: RuleAction; label: string; count: number; n: number; color: string };
export type K3Coverage =
  | { coverageRatio: number; redlinePct: number; reliable: true; redlineBreached: boolean }
  | { coverageRatio: null; redlinePct: null; reliable: false; redlineBreached: null };

/** Legacy K3 overviews omit coverage. Keep the existing authorised B1 read for those backends. */
export async function fetchK3Coverage(signal?: AbortSignal): Promise<K3Coverage> {
  const response = await guardedFetch("/api/admin/treasury/coverage", { cache: "no-store", signal });
  const payload: ApiResult<unknown> = await response.json();
  if (!response.ok || payload.code !== 0) throw new Error(formatAdminApiError(payload.message, "COVERAGE_UNAVAILABLE"));
  const data = requiredK3Record(payload.data, "coverage");
  const decimal = (value: unknown) => (typeof value === "number" || typeof value === "string" && value.trim() !== "")
    && Number.isFinite(Number(value)) ? Number(value) : null;
  const ratio = decimal(data.valuedCoverageRatio), redline = decimal(data.redLine);
  // redlineBreached uses exact B1 amounts, rather than the rounded display ratio.
  const reliable = data.valuationReliable === true && ratio !== null && ratio >= 0 && redline !== null && redline > 0
    && typeof data.redlineBreached === "boolean";
  return reliable
    ? { coverageRatio: ratio!, redlinePct: redline!, reliable: true, redlineBreached: data.redlineBreached as boolean }
    : { coverageRatio: null, redlinePct: null, reliable: false, redlineBreached: null };
}
export type K3DryRunResult = {
  batchNo: string;
  status: "COMPLETED" | string;
  sampleWindowDays: number;
  evaluatedWithdrawals: number;
  activeRules: number;
  hitCount: number;
  hitCountsByRule: Record<string, number>;
  routeCounts: K3RouteCount[];
  completedAt: string;
  completedAtZone?: string;
  completedAtOffset?: string;
};
export type K3Hit = {
  withdrawalNo: string;
  userNo: string;
  amount: string;
  amountValue?: string | null;
  currency?: string | null;
  amountSource?: string | null;
  ruleId: string;
  dimension: string;
  action: RuleAction;
  reason: string;
  /** Current joined rule condition, not the condition captured when the hit occurred. */
  conditionText?: string | null;
  timeText: string;
};
export type WithdrawRuleOverview = {
  dimensions: K3Dimension[];
  rules: AdminPage<K3Rule>;
  routeCounts: K3RouteCount[];
  routeTotal: number;
  hits: AdminPage<K3Hit>;
  coverage?: K3Coverage;
  sources?: string[];
};

export const K4_DIMENSION_KEYS = [
  "multiAccount",
  "arbitrage",
  "withdrawVelocity",
  "accountAge",
  "anomalyBehavior",
] as const;
export type K4DimensionKey = (typeof K4_DIMENSION_KEYS)[number];
export const K4_SCORE_MAPPING_KEYS = [
  "multiAccount.mediumMin", "multiAccount.highMin", "multiAccount.mediumScore", "multiAccount.highScore", "multiAccount.fraudScore",
  "arbitrage.singleScore", "arbitrage.repeatMin", "arbitrage.repeatScore", "arbitrage.severeScore",
  "withdraw.baselineMultiplierPct", "withdraw.baselineScore", "withdraw.highFrequency24h", "withdraw.largeAmountUsd", "withdraw.highScore",
  "account.matureDays", "account.newDays", "account.middleScore", "account.newLargeScore",
  "anomaly.lowScore", "anomaly.tamperScore",
] as const;
export type K4ScoreMappingKey = (typeof K4_SCORE_MAPPING_KEYS)[number];
export type K4ScoreMappings = Record<K4ScoreMappingKey, number>;
export const K4_SCORE_MAPPING_BOUNDS: Record<K4ScoreMappingKey, readonly [number, number]> = {
  "multiAccount.mediumMin": [1, 100], "multiAccount.highMin": [1, 100],
  "multiAccount.mediumScore": [0, 100], "multiAccount.highScore": [0, 100], "multiAccount.fraudScore": [0, 100],
  "arbitrage.singleScore": [0, 100], "arbitrage.repeatMin": [2, 100],
  "arbitrage.repeatScore": [0, 100], "arbitrage.severeScore": [0, 100],
  "withdraw.baselineMultiplierPct": [100, 1000], "withdraw.baselineScore": [0, 100],
  "withdraw.highFrequency24h": [1, 100], "withdraw.largeAmountUsd": [1, 1_000_000], "withdraw.highScore": [0, 100],
  "account.matureDays": [1, 10_000], "account.newDays": [1, 10_000],
  "account.middleScore": [0, 100], "account.newLargeScore": [0, 100],
  "anomaly.lowScore": [0, 100], "anomaly.tamperScore": [0, 100],
};
export type K4ModelState = "draft" | "active" | "archived";
export type K4Dimension = { dimKey: K4DimensionKey; name: string; source: string; weightPct: number };
export type K4Config = {
  inputSources: Record<K4DimensionKey, boolean>;
  bandLowMax: number;
  bandHighMin: number;
  autoEscalateScore: number;
};
export type K4Model = K4Config & {
  version: number;
  rowVersion: number;
  state: K4ModelState;
  weights: Record<K4DimensionKey, number>;
  scoreMappings: K4ScoreMappings;
  reason: string;
  createdBy: string;
  createdByIdentity?: AdminIdentity | null;
  publishedBy: string | null;
  publishedByIdentity?: AdminIdentity | null;
  createdAt: string;
  publishedAt: string | null;
};
export type K4ModelDraftInput = {
  expectedVersion: number;
  weights: Record<K4DimensionKey, number>;
  inputSources: Record<K4DimensionKey, boolean>;
  scoreMappings: K4ScoreMappings;
  lowMax: number;
  highMin: number;
  autoEscalateScore: number;
};
export type K4Distribution = { band: string; rangeText: string; count: number; percentage: number; color: string; tone: string };
export const K4_ACCOUNT_BANDS = ["AUTO_REPORT", "HIGH_BELOW_AUTO", "MEDIUM", "STALE"] as const;
export type K4AccountBand = (typeof K4_ACCOUNT_BANDS)[number];
export type K4AccountRow = {
  userNo: string;
  scored: boolean;
  modelScore: number | null;
  effectiveScore: number | null;
  overridden: boolean;
  modelVersion: string | null;
  asOf: string | null;
};
export type K4AccountPage = AdminPage<K4AccountRow> & {
  band: K4AccountBand;
  modelVersion: string;
  bandLowMax: number;
  bandHighMin: number;
  autoEscalateScore: number;
};
type K4AccountQuery = Pick<K4AccountPage, "band" | "pageNum" | "pageSize">;

export type K4Override = {
  userNo: string;
  overrideScore: number;
  reason: string;
  operator: string;
  operatorIdentity?: AdminIdentity | null;
  timeText: string;
  active: boolean;
} & (
  { systemScoreState: "SCORED"; systemScoreBefore: number }
  | { systemScoreState: "UNSCORED" | "UNKNOWN"; systemScoreBefore: null }
);
/** B118 提现速度的结构化摘要（structured.summary）：每个窗口一种币种时才有 amount、currency；混币时两者为 null；零笔 count 为 0。 */
export type K4WithdrawalWindow = { count: number | string; amount: string | null; currency: string | null };
export type K4WithdrawalSummary = { last24h: K4WithdrawalWindow; last7d: K4WithdrawalWindow; baselineDaily: K4WithdrawalWindow };
export type K4WithdrawalEvidence = {
  source: string;
  amountBasis: string;
  capturedAt: string;
  timeZone: string;
  statusFilter: string;
  baselineDivisorDays: number;
  windows: Record<"24h" | "7d" | "baseline", { fromInclusive: string; toExclusive: string | null }>;
  summary: K4WithdrawalSummary;
  assets: Array<{
    currency: string;
    count24h: number;
    amount24h: string;
    count7d: number;
    amount7d: string;
    baselineCount: number;
    baselineAmount: string;
    baselineDailyCount: string;
    baselineDailyAmount: string;
    max24h: string | null;
  }>;
};
export type K4Contribution = {
  dimKey: K4DimensionKey;
  name: string;
  evidence: string;
  hit: boolean;
  subScore: number;
  weightPct: number;
  points: number;
  /** Captured withdrawal inputs; absent/null on old score history. Never rebuilt from evidence. */
  structured?: K4WithdrawalEvidence | null;
};
export type K4ScoreHistory = {
  modelVersion: number;
  modelScore: number;
  effectiveScore: number;
  scoreState: string;
  contributions: K4Contribution[];
  reason: string;
  operator: string;
  operatorIdentity?: AdminIdentity | null;
  createdAt: string;
};
export type K4ScoredUser = {
  scored: true;
  userNo: string;
  modelScore: number;
  effectiveScore: number;
  overridden: boolean;
  bandLabel: string;
  bandTone: string;
  modelVersion: string;
  updatedText: string;
  rowVersion: number;
  asOf: string | null;
  contributions: K4Contribution[];
  history: K4ScoreHistory[];
};
type K4UnscoredUser = {
  scored: false;
  userNo: string;
  rowVersion: number;
} & (
  { overridden: true; effectiveScore: number }
  | { overridden: false; effectiveScore: null }
);
export type K4User = K4ScoredUser | K4UnscoredUser;
export type K4RecomputableUser = K4ScoredUser | Extract<K4UnscoredUser, { overridden: true }>;
export type K4UserOption = {
  userNo: string;
  label: string;
  sub: string;
  modelScore: number;
  effectiveScore: number;
  bandLabel: string;
  bandTone: string;
  overridden: boolean;
  scored: boolean;
};
export type ScoringOverview = {
  model: K4Model | null;
  draft: K4Model | null;
  modelHistory: K4Model[];
  dimensions: K4Dimension[];
  config: K4Config | null;
  distribution: K4Distribution[];
  totalUsers: number;
  recomputePending: number;
  overrides: AdminPage<K4Override>;
  overrideActive: number;
};

export type K4WithdrawalAlert = {
  id: string;
  userNo: string | null;
  domain: "K4";
  level: "critical";
  title: string;
  hint: string;
  withdrawalNo: string;
  riskScore: number | null;
  priority: string | null;
  modelVersion: string | null;
  scoreAsOf: string | null;
  read: boolean;
  createdAt: string;
};

export type K4WithdrawalAlertOverview = {
  alerts: K4WithdrawalAlert[];
  source: string;
};

export type KRiskData = {
  multiAccount?: MultiAccountOverview;
  arbitrage?: ArbitrageOverview;
  withdrawRules?: WithdrawRuleOverview;
  scoring?: ScoringOverview;
};

export type KRiskActions = {
  reloadKRisk: (query?: KRiskOverviewQuery) => Promise<MultiAccountOverview | void>;
  updateK1Param: (key: string, value: string, reason: string, commandKey?: string, operator?: string) => Promise<void>;
  updateK1ReleaseParam: (key: string, value: string, expectedVersion: number, reason: string, commandKey?: string, operator?: string) => Promise<void>;
  fetchK1ProtectedEntries: (userId?: number | string, customer?: string) => Promise<K1ProtectedEntry[]>;
  manualReleaseK1Entry: (entryNo: string, reason: string, commandKey?: string, operator?: string) => Promise<void>;
  updateK1ClusterStatus: (clusterId: string, status: ClusterStatus, expectedVersion: number, reason: string, commandKey?: string) => Promise<void>;
  updateK1ClusterReviewNote: (clusterId: string, expectedVersion: number, reason: string, commandKey?: string, operator?: string) => Promise<void>;
  upsertK1Whitelist: (cidr: string, note: string, reason: string, expireText: string, commandKey?: string, operator?: string) => Promise<void>;
  disableK1Whitelist: (cidr: string, reason: string, commandKey?: string, operator?: string) => Promise<void>;
  updateK2Param: (key: string, value: string, expectedVersion: number, reason: string, commandKey?: string) => Promise<void>;
  executeK2Action: (rowId: string, action: string, expectedVersion: number, clusterExpectedVersion: number | undefined, reason: string, commandKey?: string) => Promise<void>;
  createK3Rule: (dimension: string, conditionText: string, action: RuleAction, priority: number, reason: string, commandKey?: string) => Promise<void>;
  updateK3RuleState: (ruleId: string, state: RuleState, expectedVersion: number, reason: string, commandKey?: string) => Promise<void>;
  updateK3Rule: (ruleId: string, conditionText: string, action: RuleAction, priority: number, expectedVersion: number, reason: string, commandKey?: string) => Promise<void>;
  archiveK3Rule: (ruleId: string, expectedVersion: number, reason: string, commandKey?: string) => Promise<void>;
  dryRunK3: (reason: string, commandKey?: string) => Promise<K3DryRunResult>;
  saveK4ModelDraft: (input: K4ModelDraftInput, reason: string, commandKey?: string) => Promise<void>;
  publishK4ModelDraft: (expectedVersion: number, reason: string, commandKey?: string) => Promise<void>;
  restoreK4ModelDraft: (modelVersion: number, expectedVersion: number, reason: string, commandKey?: string) => Promise<void>;
  searchK4Users: (keyword: string) => Promise<K4UserOption[]>;
  fetchK4User: (userNo: string) => Promise<K4User>;
  overrideK4Score: (userNo: string, score: number, expectedVersion: number, reason: string, commandKey?: string) => Promise<void>;
  recomputeK4Score: (userNo: string, expectedVersion: number, reason: string, commandKey?: string) => Promise<void>;
  recomputeK4Scores: (userNos: string[], expectedModelVersion: number, reason: string, commandKey?: string) => Promise<void>;
};

function normalizeParam(row: Record<string, unknown>): KRiskParam {
  const value = str(row.value, str(row.val));
  return {
    key: str(row.key),
    name: str(row.name),
    value,
    val: value,
    version: num(row.version),
    unit: str(row.unit),
    sub: str(row.sub),
    note: str(row.note),
  };
}

function normalizeClusterStatus(value: unknown): ClusterStatus {
  const status = str(value, "detected") as ClusterStatus;
  return ["detected", "flagged", "frozen", "released", "cleared"].includes(status) ? status : "detected";
}

function normalizeTicketStatus(value: unknown): TicketSt {
  const status = str(value, "triggered") as TicketSt;
  return ["triggered", "in-review", "overdue", "passed", "rejected"].includes(status) ? status : "triggered";
}

function normalizeRuleAction(value: unknown): RuleAction {
  const action = str(value, "manual").trim().toLowerCase() as RuleAction;
  return ["pass", "delay", "freeze", "manual"].includes(action) ? action : "manual";
}

function normalizeRuleState(value: unknown): RuleState {
  const state = str(value, "draft").trim().toLowerCase() as RuleState;
  return ["draft", "active", "paused", "archived"].includes(state) ? state : "draft";
}

const K1_RESPONSE_INVALID = "K1_RESPONSE_INVALID";
const K1_REQUIRED_PARAM_KEYS = [
  "maxSignupPerIp24h",
  "maxAccountsPerDevice",
  "maxAccountsPerPaymentInstrument",
  "linkWeight",
  "clusterFreezeSuggestThreshold",
] as const;
const K1_REQUIRED_SOURCES = [
  "nx_user_registration_otp:consumed_client_ip",
  "nx_risk_decision:device_fingerprint",
  "nx_wallet_bank_card:card_token",
  "nx_admin_risk_multi_account_cluster",
  "nx_admin_risk_ip_whitelist",
] as const;

/** 收益释放参数保留待审起点、冻结起点和仅人工放行模式。 */
export const K1_RELEASE_PARAM_KEYS = [
  "duplicateAccountPendingFrom",
  "duplicateAccountFreezeFrom",
  "releaseMode",
] as const;
export type K1ReleaseParamKey = (typeof K1_RELEASE_PARAM_KEYS)[number];
const RETIRED_K1_RELEASE_KEYS = new Set([
  "freePhoneSlotsPerCluster", "pendingReleaseHours", "freeSlotRequiresBinding", "appAttestationReleaseHours",
]);

/** 数值范围供读校验和编辑共用，跨字段关系由后端判断。 */
export const K1_RELEASE_PARAM_LIMITS: Record<string, { min: number; max: number; step: number; integer: boolean }> = {
  duplicateAccountPendingFrom: { min: 2, max: 50, step: 1, integer: true },
  duplicateAccountFreezeFrom: { min: 1, max: 50, step: 1, integer: true },
};

/** 释放模式取值全集(工程串)。运营可读中文标签由 UI 层映射,页面禁裸工程串。 */
export const K1_RELEASE_MODE_VALUES = ["manual_only"] as const;

export function validateK1ReleaseParamValue(key: string, value: string): boolean {
  const limits = K1_RELEASE_PARAM_LIMITS[key];
  if (limits) {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed >= limits.min && parsed <= limits.max;
  }
  if (key === "releaseMode") return (K1_RELEASE_MODE_VALUES as readonly string[]).includes(value);
  return false;
}

function validateK1ParamValue(key: string, value: string): boolean {
  if (key === "maxSignupPerIp24h") return Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 50;
  if (key === "maxAccountsPerDevice" || key === "maxAccountsPerPaymentInstrument") {
    return Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 5;
  }
  if (key === "clusterFreezeSuggestThreshold") {
    const threshold = Number(value);
    return Number.isFinite(threshold) && threshold >= 0 && threshold <= 1;
  }
  if (key === "linkWeight") {
    const weights = value.match(/设备\s*([0-9.]+)\s*·\s*支付\s*([0-9.]+)\s*·\s*IP\s*([0-9.]+)/i);
    if (!weights) return false;
    const values = weights.slice(1).map(Number);
    return values.every((weight) => Number.isFinite(weight) && weight >= 0 && weight <= 1)
      && Math.abs(values.reduce((sum, weight) => sum + weight, 0) - 1) <= 0.001;
  }
  return false;
}

function invalidK1Response(path: string): never {
  throw new Error(formatAdminApiError(K1_RESPONSE_INVALID, K1_RESPONSE_INVALID) + ` · ${path}`);
}

function requiredK1Record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalidK1Response(path);
  return value as Record<string, unknown>;
}

function requiredK1Array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) invalidK1Response(path);
  return value;
}

function requiredK1String(value: unknown, path: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) invalidK1Response(path);
  return value;
}

function requiredK1LocalIsoDateTime(value: unknown, path: string): string {
  if (!isK1LocalIsoDateTime(value)) invalidK1Response(path);
  return value;
}

function requiredK1Number(
  value: unknown,
  path: string,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) invalidK1Response(path);
  return value;
}

function requiredK1Integer(value: unknown, path: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const result = requiredK1Number(value, path, min, max);
  if (!Number.isInteger(result)) invalidK1Response(path);
  return result;
}

function requiredK1Boolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") invalidK1Response(path);
  return value;
}

function requiredK1StringArray(value: unknown, path: string): string[] {
  return requiredK1Array(value, path).map((item, index) => requiredK1String(item, `${path}[${index}]`));
}

function requiredK1JsonRows(value: unknown, path: string): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") invalidK1Response(path);
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) invalidK1Response(path);
    return parsed;
  } catch {
    return invalidK1Response(path);
  }
}

function requiredK1Page<T>(
  value: unknown,
  path: string,
  normalizeRow: (row: Record<string, unknown>, rowPath: string) => T,
): AdminPage<T> {
  const page = requiredK1Record(value, path);
  const records = requiredK1Array(page.records, `${path}.records`).map((item, index) =>
    normalizeRow(requiredK1Record(item, `${path}.records[${index}]`), `${path}.records[${index}]`));
  const total = requiredK1Integer(page.total, `${path}.total`);
  if (records.length > total) invalidK1Response(`${path}.records`);
  return {
    total,
    pageNum: requiredK1Integer(page.pageNum, `${path}.pageNum`, 1),
    pageSize: requiredK1Integer(page.pageSize, `${path}.pageSize`, 1, 50),
    records,
  };
}

function normalizeK1(raw: unknown): MultiAccountOverview {
  const data = requiredK1Record(raw, "multiAccount");
  if (data.serverCanonical !== true) invalidK1Response("multiAccount.serverCanonical");
  if (data.domain !== "K1") invalidK1Response("multiAccount.domain");

  const stats = requiredK1Record(data.stats, "multiAccount.stats");
  for (const key of ["activeClusters", "highClusters", "frozenClusters", "frozenAccounts", "flaggedAccounts"]) {
    requiredK1Integer(stats[key], `multiAccount.stats.${key}`);
  }

  const params = requiredK1Array(data.params, "multiAccount.params").map((item, index) => {
    const path = `multiAccount.params[${index}]`;
    const row = requiredK1Record(item, path);
    const value = requiredK1String(row.value ?? row.val, `${path}.value`);
    return {
      key: requiredK1String(row.key, `${path}.key`),
      name: requiredK1String(row.name, `${path}.name`),
      value,
      val: value,
      version: requiredK1Integer(row.version, `${path}.version`),
      adjustable: row.adjustable == null ? undefined : requiredK1Boolean(row.adjustable, `${path}.adjustable`),
      unit: row.unit == null ? undefined : requiredK1String(row.unit, `${path}.unit`, true),
      sub: requiredK1String(row.sub, `${path}.sub`, true),
      note: requiredK1String(row.note, `${path}.note`, true),
    };
  });
  const paramKeys = new Set(params.map((param) => param.key));
  if (params.length !== paramKeys.size || K1_REQUIRED_PARAM_KEYS.some((key) => !paramKeys.has(key))) {
    invalidK1Response("multiAccount.params");
  }
  params.forEach((param, index) => {
    if (!validateK1ParamValue(param.key, param.value)) invalidK1Response(`multiAccount.params[${index}].value`);
  });

  // 收益释放参数:缺席(老后端未升级)→ [] 向后兼容;在场则当前六键精确集合 + 逐键值校验,坏形严格抛。
  const releaseParams = data.releaseParams == null ? [] : requiredK1Array(data.releaseParams, "multiAccount.releaseParams").map((item, index) => {
    const path = `multiAccount.releaseParams[${index}]`;
    const row = requiredK1Record(item, path);
    const value = requiredK1String(row.value ?? row.val, `${path}.value`);
    return {
      key: requiredK1String(row.key, `${path}.key`),
      name: requiredK1String(row.name, `${path}.name`),
      value,
      val: value,
      version: requiredK1Integer(row.version, `${path}.version`),
      adjustable: row.adjustable == null ? undefined : requiredK1Boolean(row.adjustable, `${path}.adjustable`),
      unit: row.unit == null ? undefined : requiredK1String(row.unit, `${path}.unit`, true),
      sub: requiredK1String(row.sub, `${path}.sub`, true),
      note: requiredK1String(row.note, `${path}.note`, true),
    };
  });
  // Ignore only the inert historical compatibility field; no automatic release is available.
  const currentReleaseParams = releaseParams.filter(param => !RETIRED_K1_RELEASE_KEYS.has(param.key));
  for (const param of currentReleaseParams) if(param.key === "releaseMode") {
    if (!["manual_only","attest_or_manual"].includes(param.value)) invalidK1Response("multiAccount.releaseParams.releaseMode");
    param.value="manual_only"; param.val="manual_only"; param.adjustable=false;
  }
  if (currentReleaseParams.length > 0) {
    const releaseKeys = new Set(currentReleaseParams.map((param) => param.key));
    if (currentReleaseParams.length !== releaseKeys.size || currentReleaseParams.length !== K1_RELEASE_PARAM_KEYS.length
      || K1_RELEASE_PARAM_KEYS.some((key) => !releaseKeys.has(key))) {
      invalidK1Response("multiAccount.releaseParams");
    }
    currentReleaseParams.forEach((param, index) => {
      if (!validateK1ReleaseParamValue(param.key, param.value)) invalidK1Response(`multiAccount.releaseParams[${index}].value`);
    });
  }

  const clusters = requiredK1Page(data.clusters, "multiAccount.clusters", (row, path): K1Cluster => {
    const layer = requiredK1String(row.layer, `${path}.layer`);
    if (!["ip", "device", "payment"].includes(layer)) invalidK1Response(`${path}.layer`);
    const status = requiredK1String(row.status, `${path}.status`) as ClusterStatus;
    if (!["detected", "flagged", "frozen", "released", "cleared"].includes(status)) invalidK1Response(`${path}.status`);
    const gifts = requiredK1JsonRows(row.giftsJson, `${path}.giftsJson`).map((item, index) => {
      const tuple = requiredK1Array(item, `${path}.giftsJson[${index}]`);
      if (tuple.length < 3) invalidK1Response(`${path}.giftsJson[${index}]`);
      return [
        requiredK1String(tuple[0], `${path}.giftsJson[${index}][0]`),
        requiredK1String(tuple[1], `${path}.giftsJson[${index}][1]`, true),
        requiredK1String(tuple[2], `${path}.giftsJson[${index}][2]`, true),
      ] as K1Gift;
    });
    const nodes = requiredK1JsonRows(row.nodesJson, `${path}.nodesJson`).map((item, index) => {
      const nodePath = `${path}.nodesJson[${index}]`;
      if (!Array.isArray(item)) {
        const object = requiredK1Record(item, nodePath);
        const gotWelcomeGift = object.gotWelcomeGift;
        if (gotWelcomeGift != null) requiredK1Boolean(gotWelcomeGift, `${nodePath}.gotWelcomeGift`);
        return [
          requiredK1String(object.userNo, `${nodePath}.userNo`),
          requiredK1LocalIsoDateTime(object.joinedAt, `${nodePath}.joinedAt`),
          object.sponsorUserNo == null ? "—" : requiredK1String(object.sponsorUserNo, `${nodePath}.sponsorUserNo`, true),
          gotWelcomeGift == null ? "—" : gotWelcomeGift ? "是" : "否",
          object.depositCumulativeUsdt == null
            ? "—"
            : typeof object.depositCumulativeUsdt === "number"
              ? String(requiredK1Number(object.depositCumulativeUsdt, `${nodePath}.depositCumulativeUsdt`, 0))
              : requiredK1String(object.depositCumulativeUsdt, `${nodePath}.depositCumulativeUsdt`, true),
          requiredK1String(object.accountStatus, `${nodePath}.accountStatus`),
        ] as K1Node;
      }
      if (item.length < 6) invalidK1Response(nodePath);
      return item.slice(0, 6).map((value, tupleIndex) =>
        tupleIndex === 1
          ? requiredK1LocalIsoDateTime(value, `${nodePath}[${tupleIndex}]`)
          : requiredK1String(value, `${nodePath}[${tupleIndex}]`, tupleIndex >= 2)) as K1Node;
    });
    const edges = requiredK1JsonRows(row.edgesJson, `${path}.edgesJson`).map((item, index) => {
      const edgePath = `${path}.edgesJson[${index}]`;
      if (!Array.isArray(item)) {
        const object = requiredK1Record(item, edgePath);
        return [
          requiredK1String(object.from, `${edgePath}.from`),
          requiredK1String(object.to, `${edgePath}.to`),
          requiredK1String(object.layer, `${edgePath}.layer`),
          requiredK1Number(object.weight, `${edgePath}.weight`, 0, 1),
        ] as K1Edge;
      }
      if (item.length < 4) invalidK1Response(edgePath);
      return [
        requiredK1String(item[0], `${edgePath}[0]`),
        requiredK1String(item[1], `${edgePath}[1]`),
        requiredK1String(item[2], `${edgePath}[2]`),
        requiredK1Number(item[3], `${edgePath}[3]`, 0, 1),
      ] as K1Edge;
    });
    const pending = row.pendingApproval == null ? undefined : requiredK1Record(row.pendingApproval, `${path}.pendingApproval`);
    return {
      id: requiredK1String(row.id, `${path}.id`),
      key: requiredK1String(row.key, `${path}.key`),
      layer,
      layerLabel: requiredK1String(row.layerLabel, `${path}.layerLabel`),
      n: requiredK1Integer(row.n, `${path}.n`),
      strength: requiredK1Number(row.strength, `${path}.strength`, 0, 1),
      span: requiredK1String(row.span, `${path}.span`),
      status,
      note: requiredK1String(row.note, `${path}.note`, true),
      gifts,
      nodes,
      edges,
      reviewNote: row.reviewNote == null ? undefined : requiredK1String(row.reviewNote, `${path}.reviewNote`, true),
      pendingApproval: pending && {
        action: pending.action == null ? undefined : requiredK1String(pending.action, `${path}.pendingApproval.action`),
        submittedBy: pending.submittedBy == null ? undefined : requiredK1String(pending.submittedBy, `${path}.pendingApproval.submittedBy`),
        submittedByIdentity: parseAdminIdentity(pending.submittedByIdentity),
        submittedAt: pending.submittedAt == null ? undefined : requiredK1LocalIsoDateTime(pending.submittedAt, `${path}.pendingApproval.submittedAt`),
      },
      version: requiredK1Integer(row.version, `${path}.version`),
    };
  });

  const whitelist = requiredK1Page(data.whitelist, "multiAccount.whitelist", (row, path): K1WhitelistRow => ({
    cidr: requiredK1String(row.cidr, `${path}.cidr`),
    note: requiredK1String(row.note, `${path}.note`, true),
    operator: requiredK1String(row.operator, `${path}.operator`),
    operatorIdentity: parseAdminIdentity(row.operatorIdentity),
    expireText: requiredK1String(row.expireText, `${path}.expireText`),
    active: requiredK1Boolean(row.active, `${path}.active`),
  }));
  const sources = requiredK1StringArray(data.sources, "multiAccount.sources");
  if (K1_REQUIRED_SOURCES.some((source) => !sources.includes(source))) invalidK1Response("multiAccount.sources");
  const lastSuccessfulCheckAt = data.lastSuccessfulCheckAt ?? null;
  if (lastSuccessfulCheckAt !== null && (typeof lastSuccessfulCheckAt !== "string"
      || !lastSuccessfulCheckAt.endsWith("Z") || !Number.isFinite(Date.parse(lastSuccessfulCheckAt)))) {
    invalidK1Response("multiAccount.lastSuccessfulCheckAt");
  }
  const registrationParams = requiredK1Array(data.registrationParams ?? [], "multiAccount.registrationParams").map((item, index) => {
    const path = `multiAccount.registrationParams[${index}]`;
    const row = requiredK1Record(item, path);
    return {
      key: requiredK1String(row.key, `${path}.key`), name: requiredK1String(row.name, `${path}.name`),
      desc: requiredK1String(row.desc, `${path}.desc`), value: requiredK1String(row.value, `${path}.value`),
      unit: requiredK1String(row.unit, `${path}.unit`, true), min: requiredK1Number(row.min, `${path}.min`),
      max: requiredK1Number(row.max, `${path}.max`), consumer: requiredK1String(row.consumer, `${path}.consumer`),
      writable: requiredK1Boolean(row.writable, `${path}.writable`), lastChange: requiredK1String(row.lastChange, `${path}.lastChange`),
    };
  });
  return { serverCanonical: true, domain: "K1", lastSuccessfulCheckAt, registrationParams, stats, params, releaseParams: currentReleaseParams, clusters, whitelist, sources };
}

export async function updateK1RegistrationParam(param: Pick<A3PlatformParam, "key" | "value">, value: string, reason: string, commandKey: string, operator?: string) {
  await apiRequest("/multi-account/registration-params", {
    method: "PATCH", commandKey,
    body: JSON.stringify(withReason({ kind: "param", flagKey: param.key, value, expectedValue: param.value }, reason, operator)),
  });
}

const K2_RESPONSE_INVALID = "K2_RESPONSE_INVALID";
const K2_STAT_KEYS = ["loopConfirmed", "loopWarn", "giftBlockedCnt", "boardSignals"] as const;
const K2_VIEW_KEYS = ["trial", "tradein", "gift", "board"] as const;
const K2_PARAM_KEYS = [
  "trialCycleThreshold",
  "welcomeGiftAnomalyThreshold",
  "leaderboardVelocityMultiplier",
  "otpGate.resendSeconds",
  "otpGate.dayLimit",
  "otpGate.otpTtlSeconds",
  "otpGate.maxVerifyAttempts",
  "captchaGate.alwaysScenes",
  "captchaGate.afterSends",
] as const;
const K2_REQUIRED_SOURCES = [
  "nx_tradein_application:E3",
  "nx_event_outbox:H2",
  "nx_admin_risk_multi_account_cluster:K1",
  "nx_commission_event:F4/F5",
  "nx_risk_k2_leaderboard_snapshot:F4",
  "nx_admin_risk_arbitrage_row",
] as const;

function validateK2ParamValue(key: string, value: string): boolean {
  if (key === "trialCycleThreshold") {
    const match = value.match(/^(>=|>)\s*(\d+)\s*次\s*\/\s*(\d+)\s*天$/);
    return !!match && Number(match[2]) >= 2 && Number(match[2]) <= 10 && Number(match[3]) >= 7 && Number(match[3]) <= 60;
  }
  if (key === "welcomeGiftAnomalyThreshold") {
    const match = value.match(/^(>=|>)\s*(\d+)\s*笔\s*\/\s*(实体|账户簇|手机号|设备)$/);
    return !!match && Number(match[2]) >= 1 && Number(match[2]) <= 5;
  }
  if (key === "leaderboardVelocityMultiplier") {
    const match = value.match(/^(>=|>)\s*(\d+)\s*x\s*(基线|上周期|7日均值|同层级均值)$/i);
    return !!match && Number(match[2]) >= 2 && Number(match[2]) <= 20;
  }
  if (key === "captchaGate.alwaysScenes") {
    return ["register", "login", "reset", "register,login", "register,reset", "login,reset", "register,login,reset"].includes(value);
  }
  const numeric = Number(value);
  if (!Number.isInteger(numeric)) return false;
  if (key === "otpGate.resendSeconds") return numeric >= 30 && numeric <= 300;
  if (key === "otpGate.dayLimit") return numeric >= 5 && numeric <= 50;
  if (key === "otpGate.maxVerifyAttempts") return numeric >= 1 && numeric <= 10;
  if (key === "otpGate.otpTtlSeconds") return numeric >= 60 && numeric <= 900 && numeric % 60 === 0;
  if (key === "captchaGate.afterSends") return numeric >= 0 && numeric <= 50;
  return false;
}

/** New writes only; the shared historical parser and original command sender keep all four scopes. */
export function validateK2ParamWrite(key: string, value: string) {
  if (key === "welcomeGiftAnomalyThreshold" && /\/\s*(手机号|设备)$/.test(value.trim())) {
    throw new Error("K2_WELCOME_GIFT_SCOPE_RETIRED");
  }
}

function invalidK2Response(path: string): never {
  throw new Error(formatAdminApiError(K2_RESPONSE_INVALID, K2_RESPONSE_INVALID) + ` · ${path}`);
}

function requiredK2Record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalidK2Response(path);
  return value as Record<string, unknown>;
}

function requiredK2Array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) invalidK2Response(path);
  return value;
}

function requiredK2String(value: unknown, path: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) invalidK2Response(path);
  return value;
}

function requiredK2Integer(value: unknown, path: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) invalidK2Response(path);
  return value;
}

function requiredK2StringArray(value: unknown, path: string): string[] {
  return requiredK2Array(value, path).map((item, index) => requiredK2String(item, `${path}[${index}]`));
}

function normalizeK2(raw: unknown): ArbitrageOverview {
  const data = requiredK2Record(raw, "arbitrage");
  if (data.serverCanonical !== true) invalidK2Response("arbitrage.serverCanonical");
  if (data.domain !== "K2") invalidK2Response("arbitrage.domain");

  const stats = requiredK2Array(data.stats, "arbitrage.stats").map((item, index): K2Stat => {
    const path = `arbitrage.stats[${index}]`;
    const row = requiredK2Record(item, path);
    return {
      key: requiredK2String(row.key, `${path}.key`),
      name: requiredK2String(row.name ?? row.label, `${path}.name`),
      value: requiredK2String(row.value, `${path}.value`),
      sub: requiredK2String(row.sub, `${path}.sub`, true),
      tone: requiredK2String(row.tone, `${path}.tone`, true),
    };
  });
  const statKeys = new Set(stats.map((stat) => stat.key));
  if (stats.length !== K2_STAT_KEYS.length || K2_STAT_KEYS.some((key) => !statKeys.has(key))) {
    invalidK2Response("arbitrage.stats");
  }
  stats.forEach((stat, index) => {
    if (!/^\d+$/.test(stat.value)) invalidK2Response(`arbitrage.stats[${index}].value`);
    if (!["", "warn", "ok", "danger"].includes(stat.tone)) invalidK2Response(`arbitrage.stats[${index}].tone`);
  });

  const params = requiredK2Array(data.params, "arbitrage.params").map((item, index): KRiskParam => {
    const path = `arbitrage.params[${index}]`;
    const row = requiredK2Record(item, path);
    const value = requiredK2String(row.value, `${path}.value`);
    return {
      key: requiredK2String(row.key, `${path}.key`),
      name: requiredK2String(row.name, `${path}.name`),
      value,
      val: value,
      version: requiredK2Integer(row.version, `${path}.version`),
      sub: requiredK2String(row.sub, `${path}.sub`, true),
      note: requiredK2String(row.note, `${path}.note`, true),
    };
  });
  const paramKeys = new Set(params.map((param) => param.key));
  if (params.length !== paramKeys.size || K2_PARAM_KEYS.some((key) => !paramKeys.has(key))) invalidK2Response("arbitrage.params");
  params.forEach((param, index) => {
    if (!validateK2ParamValue(param.key, param.value)) invalidK2Response(`arbitrage.params[${index}].value`);
  });

  const views = requiredK2Array(data.views, "arbitrage.views").map((item, index): K2ViewGroup => {
    const path = `arbitrage.views[${index}]`;
    const view = requiredK2Record(item, path);
    const key = requiredK2String(view.key, `${path}.key`);
    if (!K2_VIEW_KEYS.includes(key as (typeof K2_VIEW_KEYS)[number])) invalidK2Response(`${path}.key`);
    return {
      key,
      label: requiredK2String(view.label, `${path}.label`),
      sub: requiredK2String(view.sub, `${path}.sub`),
      head: requiredK2StringArray(view.head, `${path}.head`),
      note: requiredK2String(view.note, `${path}.note`),
      rows: requiredK2Array(view.rows, `${path}.rows`).map((rowValue, rowIndex): K2Row => {
        const rowPath = `${path}.rows[${rowIndex}]`;
        const row = requiredK2Record(rowValue, rowPath);
        const rowId = requiredK2String(row.rowId, `${rowPath}.rowId`);
        const rowViewKey = requiredK2String(row.viewKey, `${rowPath}.viewKey`);
        if (rowViewKey !== key) invalidK2Response(`${rowPath}.viewKey`);
        const actions = requiredK2StringArray(row.actions, `${rowPath}.actions`);
        if (actions.some((action) => !["flag", "freeze", "blockgift", "boardflag"].includes(action))) {
          invalidK2Response(`${rowPath}.actions`);
        }
        const disposition = row.disposition == null
          ? null
          : requiredK2String(row.disposition, `${rowPath}.disposition`);
        if (disposition && !["account_flagged", "gift_blocked", "leaderboard_flagged", "cluster_frozen"].includes(disposition)) {
          invalidK2Response(`${rowPath}.disposition`);
        }
        const clusterStatus = row.clusterStatus == null
          ? undefined
          : requiredK2String(row.clusterStatus, `${rowPath}.clusterStatus`);
        if (clusterStatus && !["detected", "flagged", "frozen", "released", "cleared"].includes(clusterStatus)) {
          invalidK2Response(`${rowPath}.clusterStatus`);
        }
        const clusterId = row.clusterId == null ? "" : requiredK2String(row.clusterId, `${rowPath}.clusterId`, true);
        const level = requiredK2Integer(row.level, `${rowPath}.level`, 0, 5);
        let pendingApproval: K2Row["pendingApproval"];
        if (row.pendingApproval === null) pendingApproval = null;
        else if (row.pendingApproval !== undefined) {
          const pending = requiredK2Record(row.pendingApproval, `${rowPath}.pendingApproval`);
          pendingApproval = {
            action: pending.action === null ? null : requiredK2String(pending.action, `${rowPath}.pendingApproval.action`),
            submittedBy: pending.submittedBy === null ? null : requiredK2String(pending.submittedBy, `${rowPath}.pendingApproval.submittedBy`),
            submittedByIdentity: parseAdminIdentity(pending.submittedByIdentity),
            submittedAt: pending.submittedAt === null ? null : requiredK2String(pending.submittedAt, `${rowPath}.pendingApproval.submittedAt`),
          };
        }
        let structured: K2StructuredFacts | undefined;
        if (row.structured !== undefined) {
          const factsPath = `${rowPath}.structured`;
          const facts = requiredK2Record(row.structured, factsPath);
          structured = {};
          if (facts.amounts !== undefined) {
            structured.amounts = requiredK2Array(facts.amounts, `${factsPath}.amounts`).map((value, index) => {
              const amountPath = `${factsPath}.amounts[${index}]`;
              const amount = requiredK2Record(value, amountPath);
              if (amount.currency !== "USDT" && amount.currency !== "UVT") invalidK2Response(`${amountPath}.currency`);
              const amountRaw = amount.amountRaw === null ? null : requiredK2String(amount.amountRaw, `${amountPath}.amountRaw`);
              if (amountRaw !== null && !/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(amountRaw)) invalidK2Response(`${amountPath}.amountRaw`);
              return { currency: amount.currency as "USDT" | "UVT", amountRaw };
            });
          }
          for (const key of ["settledCount", "blockedCount"] as const) {
            if (facts[key] !== undefined) structured[key] = facts[key] === null ? null : requiredK2Integer(facts[key], `${factsPath}.${key}`);
          }
          if (facts.trialStartEventCount !== undefined) structured.trialStartEventCount = requiredK2Integer(facts.trialStartEventCount, `${factsPath}.trialStartEventCount`);
          if (facts.weekDirectInviteCount !== undefined) structured.weekDirectInviteCount = requiredK2Integer(facts.weekDirectInviteCount, `${factsPath}.weekDirectInviteCount`);
          if (facts.blockedCountAvailable !== undefined) {
            if (typeof facts.blockedCountAvailable !== "boolean") invalidK2Response(`${factsPath}.blockedCountAvailable`);
            structured.blockedCountAvailable = facts.blockedCountAvailable as boolean;
          }
          for (const key of ["blockedCountBasis", "amountBasis", "cellMeaning", "trialCellMeaning", "trialEventBasis"] as const) {
            if (facts[key] !== undefined) structured[key] = requiredK2String(facts[key], `${factsPath}.${key}`);
          }
        }
        return {
          rowId,
          rid: rowId,
          structured,
          viewKey: rowViewKey,
          clusterId,
          cluster: clusterId || undefined,
          cells: requiredK2StringArray(row.cells, `${rowPath}.cells`),
          level,
          lvl: level,
          pendingApproval,
          actions,
          acts: actions,
          disposition,
          version: requiredK2Integer(row.version, `${rowPath}.version`),
          clusterStatus,
          clusterVersion: row.clusterVersion == null
            ? undefined
            : requiredK2Integer(row.clusterVersion, `${rowPath}.clusterVersion`),
        };
      }),
    };
  });
  const viewKeys = new Set(views.map((view) => view.key));
  if (views.length !== K2_VIEW_KEYS.length || K2_VIEW_KEYS.some((key) => !viewKeys.has(key))) invalidK2Response("arbitrage.views");
  const sources = requiredK2StringArray(data.sources, "arbitrage.sources");
  if (K2_REQUIRED_SOURCES.some((source) => !sources.includes(source))) invalidK2Response("arbitrage.sources");
  const initialization = requiredK2Record(data.otpInitializationRequired, "arbitrage.otpInitializationRequired");
  const otpInitializationRequired: Record<string, boolean> = {};
  for (const key of K2_PARAM_KEYS.slice(3)) {
    if (typeof initialization[key] !== "boolean") invalidK2Response(`arbitrage.otpInitializationRequired.${key}`);
    otpInitializationRequired[key] = initialization[key] as boolean;
  }
  let welcomeGiftScopeSupported: Record<string, boolean> | undefined;
  if (data.welcomeGiftScopeSupported !== undefined) {
    const supported = requiredK2Record(data.welcomeGiftScopeSupported, "arbitrage.welcomeGiftScopeSupported");
    welcomeGiftScopeSupported = {};
    for (const scope of ["实体", "账户簇", "手机号", "设备"]) {
      if (typeof supported[scope] !== "boolean") invalidK2Response(`arbitrage.welcomeGiftScopeSupported.${scope}`);
      welcomeGiftScopeSupported[scope] = supported[scope] as boolean;
    }
  }
  let paramScopeStatus: ArbitrageOverview["paramScopeStatus"];
  if (data.paramScopeStatus !== undefined) {
    paramScopeStatus = {};
    for (const [key, value] of Object.entries(requiredK2Record(data.paramScopeStatus, "arbitrage.paramScopeStatus"))) {
      const status = requiredK2Record(value, `arbitrage.paramScopeStatus.${key}`);
      if (key !== "welcomeGiftAnomalyThreshold" || status.retired !== true || status.requiresScopeChange !== true
        || status.reason !== "K2_WELCOME_GIFT_SCOPE_RETIRED") invalidK2Response(`arbitrage.paramScopeStatus.${key}`);
      paramScopeStatus[key] = { retired: true, requiresScopeChange: true, reason: "K2_WELCOME_GIFT_SCOPE_RETIRED" };
    }
  }
  return { serverCanonical: true, domain: "K2", stats, params, welcomeGiftScopeSupported, paramScopeStatus, otpInitializationRequired, views, sources };
}

/** A serialized K2 write is retained before sending, including the original operator and reason. */
export type K2CommandRequest = { path: string; method: "PATCH" | "POST"; body: string };

export async function executeK2Command(request: K2CommandRequest, commandKey: string): Promise<void> {
  const result = await apiRequest<Record<string, unknown>>(request.path, { method: request.method, body: request.body, commandKey });
  const valid = result && Number.isInteger(result.version) && Number(result.version) >= 0
    && (request.method === "PATCH"
      ? typeof result.key === "string" && request.path === `/arbitrage/params/${encodeURIComponent(result.key)}`
        && typeof result.value === "string" && validateK2ParamValue(result.key, result.value)
      : typeof result.rowId === "string" && request.path.startsWith(`/arbitrage/rows/${encodeURIComponent(result.rowId)}/`)
        && typeof result.disposition === "string" && ["account_flagged", "gift_blocked", "leaderboard_flagged", "cluster_frozen"].includes(result.disposition));
  if (!valid) throw new K1OutcomeUncertainError("K2_WRITE_RESULT_INVALID", commandKey);
}

const K3_RESPONSE_INVALID = "K3_RESPONSE_INVALID";

function invalidK3Response(path: string): never {
  void path;
  throw new Error(formatAdminApiError(K3_RESPONSE_INVALID, K3_RESPONSE_INVALID));
}

function requiredK3Record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalidK3Response(path);
  return value as Record<string, unknown>;
}

function requiredK3Array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) invalidK3Response(path);
  return value;
}

function requiredK3String(value: unknown, path: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) invalidK3Response(path);
  return value.trim();
}

function requiredK3DisplayText(value: unknown, path: string): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return requiredK3String(value, path);
}

function requiredK3Integer(
  value: unknown,
  path: string,
  min = Number.MIN_SAFE_INTEGER,
  max = Number.MAX_SAFE_INTEGER,
): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) invalidK3Response(path);
  return value;
}

function requiredK3Boolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") invalidK3Response(path);
  return value;
}

function requiredK3RuleAction(value: unknown, path: string): RuleAction {
  const action = requiredK3String(value, path).toLowerCase();
  if (!["pass", "delay", "freeze", "manual"].includes(action)) invalidK3Response(path);
  return action as RuleAction;
}

function requiredK3RuleState(value: unknown, path: string): RuleState {
  const state = requiredK3String(value, path).toLowerCase();
  if (!["draft", "active", "paused", "archived"].includes(state)) invalidK3Response(path);
  return state as RuleState;
}

function requiredK3Page<T>(
  value: unknown,
  path: string,
  normalizeRow: (row: Record<string, unknown>, path: string) => T,
): AdminPage<T> {
  const page = requiredK3Record(value, path);
  const rawRecords = requiredK3Array(page.records, `${path}.records`);
  const total = requiredK3Integer(page.total, `${path}.total`, 0);
  const normalized: AdminPage<T> = {
    total,
    pageNum: requiredK3Integer(page.pageNum, `${path}.pageNum`, 1),
    pageSize: requiredK3Integer(page.pageSize, `${path}.pageSize`, 1, 200),
    records: rawRecords.map((item, index) =>
      normalizeRow(requiredK3Record(item, `${path}.records[${index}]`), `${path}.records[${index}]`)),
  };
  if (normalized.records.length > total) invalidK3Response(`${path}.records`);
  return normalized;
}

function normalizeK3Rule(row: Record<string, unknown>, path: string): K3Rule {
  const ruleId = requiredK3String(row.ruleId, `${path}.ruleId`);
  const dimension = requiredK3String(row.dimension, `${path}.dimension`);
  const conditionText = requiredK3String(row.conditionText, `${path}.conditionText`);
  const action = requiredK3RuleAction(row.action, `${path}.action`);
  return {
    ruleId,
    id: ruleId,
    dimension,
    dim: dimension,
    conditionText,
    cond: conditionText,
    action,
    act: action,
    state: requiredK3RuleState(row.state, `${path}.state`),
    builtIn: requiredK3Boolean(row.builtIn, `${path}.builtIn`),
    priority: requiredK3Integer(row.priority, `${path}.priority`, 1, 100),
    version: requiredK3Integer(row.version, `${path}.version`, 0),
  };
}

function normalizeK3(raw: unknown): WithdrawRuleOverview {
  const data = requiredK3Record(raw, "withdrawRules");
  const dimensions = requiredK3Array(data.dimensions, "withdrawRules.dimensions").map((item, index) => {
    const path = `withdrawRules.dimensions[${index}]`;
    const row = requiredK3Record(item, path);
    return {
      ruleKey: requiredK3String(row.ruleKey, `${path}.ruleKey`),
      ruleId: requiredK3String(row.ruleId, `${path}.ruleId`),
      name: requiredK3String(row.name, `${path}.name`),
      conditionText: requiredK3String(row.conditionText, `${path}.conditionText`),
      conditionDefault: requiredK3String(row.conditionDefault, `${path}.conditionDefault`, true),
      why: requiredK3String(row.why, `${path}.why`),
      action: requiredK3RuleAction(row.action, `${path}.action`),
      note: requiredK3String(row.note, `${path}.note`, true),
      icon: requiredK3String(row.icon, `${path}.icon`),
      priority: requiredK3Integer(row.priority, `${path}.priority`, 1, 100),
      version: requiredK3Integer(row.version, `${path}.version`, 0),
    };
  });
  const rules = requiredK3Page(data.rules, "withdrawRules.rules", normalizeK3Rule);
  const routeCounts = requiredK3Array(data.routeCounts, "withdrawRules.routeCounts").map((item, index) => {
    const path = `withdrawRules.routeCounts[${index}]`;
    const row = requiredK3Record(item, path);
    const count = requiredK3Integer(row.count, `${path}.count`, 0);
    return {
      key: requiredK3RuleAction(row.key ?? row.routeKey, `${path}.key`),
      label: requiredK3String(row.label, `${path}.label`),
      count,
      n: count,
      color: requiredK3String(row.color, `${path}.color`),
    };
  });
  const routeTotal = requiredK3Integer(data.routeTotal, "withdrawRules.routeTotal", 0);
  if (routeCounts.reduce((sum, row) => sum + row.count, 0) !== routeTotal) {
    invalidK3Response("withdrawRules.routeTotal");
  }
  const hits = requiredK3Page(data.hits, "withdrawRules.hits", (row, path): K3Hit => ({
    withdrawalNo: requiredK3String(row.withdrawalNo, `${path}.withdrawalNo`),
    userNo: requiredK3String(row.userNo, `${path}.userNo`),
    amount: requiredK3DisplayText(row.amount ?? row.amountText, `${path}.amount`),
    amountValue: row.amountValue === undefined || row.amountValue === null ? row.amountValue : requiredK3String(row.amountValue, `${path}.amountValue`),
    currency: row.currency === undefined || row.currency === null ? row.currency : requiredK3String(row.currency, `${path}.currency`),
    amountSource: row.amountSource === undefined || row.amountSource === null ? row.amountSource : requiredK3String(row.amountSource, `${path}.amountSource`),
    ruleId: requiredK3String(row.ruleId, `${path}.ruleId`),
    dimension: requiredK3String(row.dimension, `${path}.dimension`),
    action: requiredK3RuleAction(row.action, `${path}.action`),
    reason: requiredK3String(row.reason, `${path}.reason`, true),
    conditionText: row.conditionText == null ? row.conditionText : requiredK3String(row.conditionText, `${path}.conditionText`, true),
    timeText: requiredK3String(row.timeText, `${path}.timeText`),
  }));
  const sources = data.sources === undefined
    ? undefined
    : requiredK3Array(data.sources, "withdrawRules.sources").map((value, index) =>
      requiredK3String(value, `withdrawRules.sources[${index}]`));
  let coverage: K3Coverage | undefined;
  if (data.coverage !== undefined) {
    const row = requiredK3Record(data.coverage, "withdrawRules.coverage");
    const reliable = requiredK3Boolean(row.reliable, "withdrawRules.coverage.reliable");
    if (reliable) {
      if (typeof row.coverageRatio !== "number" || !Number.isFinite(row.coverageRatio) || row.coverageRatio < 0
        || typeof row.redlinePct !== "number" || !Number.isFinite(row.redlinePct) || row.redlinePct <= 0)
        invalidK3Response("withdrawRules.coverage");
      coverage = { coverageRatio: row.coverageRatio, redlinePct: row.redlinePct, reliable: true,
        redlineBreached: requiredK3Boolean(row.redlineBreached, "withdrawRules.coverage.redlineBreached") };
    } else {
      if (row.coverageRatio !== null || row.redlinePct !== null || row.redlineBreached !== null)
        invalidK3Response("withdrawRules.coverage");
      coverage = { coverageRatio: null, redlinePct: null, reliable: false, redlineBreached: null };
    }
  }
  return { dimensions, rules, routeCounts, routeTotal, hits, sources, coverage };
}

const K4_RESPONSE_INVALID = "K4_RESPONSE_INVALID";

function invalidK4Response(path: string): never {
  throw new Error(formatAdminApiError(K4_RESPONSE_INVALID, K4_RESPONSE_INVALID) + ` · ${path}`);
}

function requiredK4Record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalidK4Response(path);
  return value as Record<string, unknown>;
}

function requiredK4Array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) invalidK4Response(path);
  return value;
}

function requiredK4Number(value: unknown, path: string, min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) invalidK4Response(path);
  return value;
}

function requiredK4Integer(value: unknown, path: string, min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER): number {
  const result = requiredK4Number(value, path, min, max);
  if (!Number.isInteger(result)) invalidK4Response(path);
  return result;
}

function requiredK4String(value: unknown, path: string): string {
  if (typeof value !== "string" || !value.trim()) invalidK4Response(path);
  return value.trim();
}

function requiredK4Boolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") invalidK4Response(path);
  return value;
}

function nullableK4String(value: unknown, path: string): string | null {
  if (value == null) return null;
  return requiredK4String(value, path);
}

function k4DimensionKey(value: unknown, path: string): K4DimensionKey {
  const key = requiredK4String(value, path);
  if (!K4_DIMENSION_KEYS.includes(key as K4DimensionKey)) invalidK4Response(path);
  return key as K4DimensionKey;
}

function normalizeK4NumberMap(value: unknown, path: string): Record<K4DimensionKey, number> {
  const record = requiredK4Record(value, path);
  if (Object.keys(record).length !== K4_DIMENSION_KEYS.length
      || Object.keys(record).some((key) => !K4_DIMENSION_KEYS.includes(key as K4DimensionKey))) {
    invalidK4Response(path);
  }
  return Object.fromEntries(K4_DIMENSION_KEYS.map((key) => [key, requiredK4Integer(record[key], `${path}.${key}`, 0, 100)])) as Record<K4DimensionKey, number>;
}

function normalizeK4BooleanMap(value: unknown, path: string): Record<K4DimensionKey, boolean> {
  const record = requiredK4Record(value, path);
  if (Object.keys(record).length !== K4_DIMENSION_KEYS.length
      || Object.keys(record).some((key) => !K4_DIMENSION_KEYS.includes(key as K4DimensionKey))) {
    invalidK4Response(path);
  }
  return Object.fromEntries(K4_DIMENSION_KEYS.map((key) => [key, requiredK4Boolean(record[key], `${path}.${key}`)])) as Record<K4DimensionKey, boolean>;
}

function normalizeK4ScoreMappings(value: unknown, path: string): K4ScoreMappings {
  const record = requiredK4Record(value, path);
  if (Object.keys(record).length !== K4_SCORE_MAPPING_KEYS.length
      || Object.keys(record).some((key) => !K4_SCORE_MAPPING_KEYS.includes(key as K4ScoreMappingKey))) {
    invalidK4Response(path);
  }
  const result = Object.fromEntries(K4_SCORE_MAPPING_KEYS.map((key) => {
    const [min, max] = K4_SCORE_MAPPING_BOUNDS[key];
    return [key, requiredK4Integer(record[key], `${path}.${key}`, min, max)];
  })) as K4ScoreMappings;
  const ordered = (...keys: K4ScoreMappingKey[]) => keys.every((key, index) => index === 0 || result[keys[index - 1]] <= result[key]);
  if (!(result["multiAccount.mediumMin"] < result["multiAccount.highMin"])
      || !(result["account.newDays"] < result["account.matureDays"])
      || !ordered("multiAccount.mediumScore", "multiAccount.highScore", "multiAccount.fraudScore")
      || !ordered("arbitrage.singleScore", "arbitrage.repeatScore", "arbitrage.severeScore")
      || !ordered("withdraw.baselineScore", "withdraw.highScore")
      || !ordered("account.middleScore", "account.newLargeScore")
      || !ordered("anomaly.lowScore", "anomaly.tamperScore")) {
    invalidK4Response(`${path}.order`);
  }
  return result;
}

function normalizeK4Model(value: unknown, path: string, expectedState?: K4ModelState): K4Model {
  const model = requiredK4Record(value, path);
  const state = requiredK4String(model.state, `${path}.state`);
  if (!(["draft", "active", "archived"] as string[]).includes(state)
      || (expectedState && state !== expectedState)) invalidK4Response(`${path}.state`);
  const weights = normalizeK4NumberMap(model.weights, `${path}.weights`);
  if (K4_DIMENSION_KEYS.reduce((total, key) => total + weights[key], 0) !== 100) invalidK4Response(`${path}.weights.total`);
  const bandLowMax = requiredK4Integer(model.bandLowMax, `${path}.bandLowMax`, 0, 99);
  const bandHighMin = requiredK4Integer(model.bandHighMin, `${path}.bandHighMin`, 1, 100);
  if (bandLowMax >= bandHighMin) invalidK4Response(`${path}.bands`);
  const autoEscalateScore = requiredK4Integer(model.autoEscalateScore, `${path}.autoEscalateScore`, 70, 100);
  if (autoEscalateScore < bandHighMin) invalidK4Response(`${path}.autoEscalateScore`);
  return {
    version: requiredK4Integer(model.version, `${path}.version`, 1),
    rowVersion: requiredK4Integer(model.rowVersion, `${path}.rowVersion`, 0),
    state: state as K4ModelState,
    weights,
    scoreMappings: normalizeK4ScoreMappings(model.scoreMappings, `${path}.scoreMappings`),
    inputSources: normalizeK4BooleanMap(model.inputSources, `${path}.inputSources`),
    bandLowMax,
    bandHighMin,
    autoEscalateScore,
    reason: requiredK4String(model.reason, `${path}.reason`),
    createdBy: requiredK4String(model.createdBy, `${path}.createdBy`),
    createdByIdentity: parseAdminIdentity(model.createdByIdentity),
    publishedBy: nullableK4String(model.publishedBy, `${path}.publishedBy`),
    publishedByIdentity: parseAdminIdentity(model.publishedByIdentity),
    createdAt: requiredK4String(model.createdAt, `${path}.createdAt`),
    publishedAt: nullableK4String(model.publishedAt, `${path}.publishedAt`),
  };
}

function normalizeK4Override(row: unknown, path: string): K4Override {
  const data = requiredK4Record(row, path);
  const fields = {
    userNo: requiredK4String(data.userNo, `${path}.userNo`),
    overrideScore: requiredK4Integer(data.overrideScore, `${path}.overrideScore`, 0, 100),
    reason: requiredK4String(data.reason, `${path}.reason`),
    operator: requiredK4String(data.operator, `${path}.operator`),
    operatorIdentity: parseAdminIdentity(data.operatorIdentity),
    timeText: requiredK4String(data.timeText, `${path}.timeText`),
    active: requiredK4Boolean(data.active, `${path}.active`),
  };
  const state = data.systemScoreState;
  if (state === undefined) {
    return { ...fields, systemScoreState: "SCORED", systemScoreBefore: requiredK4Integer(data.modelScore, `${path}.modelScore`, 0, 100) };
  }
  if (state === "SCORED") {
    return { ...fields, systemScoreState: state, systemScoreBefore: requiredK4Integer(data.systemScoreBefore, `${path}.systemScoreBefore`, 0, 100) };
  }
  if ((state === "UNSCORED" || state === "UNKNOWN") && data.systemScoreBefore === null) {
    return { ...fields, systemScoreState: state, systemScoreBefore: null };
  }
  return invalidK4Response(`${path}.systemScoreState`);
}

function normalizeK4OverridePage(value: unknown): AdminPage<K4Override> {
  const page = requiredK4Record(value, "overrides");
  const records = requiredK4Array(page.records, "overrides.records").map((row, index) => normalizeK4Override(row, `overrides.records[${index}]`));
  const total = requiredK4Integer(page.total, "overrides.total", 0);
  if (total < records.length) invalidK4Response("overrides.total");
  return {
    total,
    pageNum: requiredK4Integer(page.pageNum, "overrides.pageNum", 1),
    pageSize: requiredK4Integer(page.pageSize, "overrides.pageSize", 1, 50),
    records,
  };
}

function normalizeK4UnscoredOverride(data: Record<string, unknown>, path: string) {
  if (requiredK4Boolean(data.overridden, `${path}.overridden`)) {
    return { overridden: true as const, effectiveScore: requiredK4Integer(data.effectiveScore, `${path}.effectiveScore`, 0, 100) };
  }
  if (data.effectiveScore !== null) invalidK4Response(`${path}.effectiveScore`);
  return { overridden: false as const, effectiveScore: null };
}

function normalizeK4AccountPage(value: unknown, query: K4AccountQuery): K4AccountPage {
  const page = requiredK4Record(value, "scoreAccounts");
  const { band, pageNum, pageSize } = query;
  if (page.band !== band || page.pageNum !== pageNum || page.pageSize !== pageSize) invalidK4Response("scoreAccounts.query");
  const total = requiredK4Integer(page.total, "scoreAccounts.total", 0);
  const bandLowMax = requiredK4Integer(page.bandLowMax, "scoreAccounts.bandLowMax", 0, 100);
  const bandHighMin = requiredK4Integer(page.bandHighMin, "scoreAccounts.bandHighMin", bandLowMax + 1, 100);
  const autoEscalateScore = requiredK4Integer(page.autoEscalateScore, "scoreAccounts.autoEscalateScore", Math.max(70, bandHighMin), 100);
  const records = requiredK4Array(page.records, "scoreAccounts.records").map((value, index): K4AccountRow => {
    const path = `scoreAccounts.records[${index}]`;
    const row = requiredK4Record(value, path);
    const userNo = requiredK4String(row.userNo, `${path}.userNo`);
    const scored = requiredK4Boolean(row.scored, `${path}.scored`);
    if (!scored) {
      if (row.modelScore !== null || row.modelVersion !== null || row.asOf !== null) invalidK4Response(path);
      return { userNo, scored, ...normalizeK4UnscoredOverride(row, path), modelScore: null, modelVersion: null, asOf: null };
    }
    return {
      userNo, scored,
      modelScore: requiredK4Integer(row.modelScore, `${path}.modelScore`, 0, 100),
      effectiveScore: requiredK4Integer(row.effectiveScore, `${path}.effectiveScore`, 0, 100),
      overridden: requiredK4Boolean(row.overridden, `${path}.overridden`),
      modelVersion: requiredK4String(row.modelVersion, `${path}.modelVersion`),
      asOf: row.asOf === null ? null : requiredK4String(row.asOf, `${path}.asOf`),
    };
  });
  const expectedCount = Math.max(0, Math.min(pageSize, total - (pageNum - 1) * pageSize));
  if (records.length !== expectedCount) invalidK4Response("scoreAccounts.records");
  return {
    band, total, pageNum, pageSize, bandLowMax, bandHighMin, autoEscalateScore, records,
    modelVersion: requiredK4String(page.modelVersion, "scoreAccounts.modelVersion"),
  };
}

export function normalizeK4(raw: unknown): ScoringOverview {
  const data = requiredK4Record(raw, "scoring");
  const model = data.model === null ? null : normalizeK4Model(data.model, "model", "active");
  const draft = data.draft == null ? null : normalizeK4Model(data.draft, "draft", "draft");
  const modelHistory = requiredK4Array(data.modelHistory, "modelHistory")
    .map((value, index) => normalizeK4Model(value, `modelHistory[${index}]`));
  const seen = new Set<K4DimensionKey>();
  const dimensions = requiredK4Array(data.dimensions, "dimensions").map((value, index) => {
    const row = requiredK4Record(value, `dimensions[${index}]`);
    const dimKey = k4DimensionKey(row.dimKey, `dimensions[${index}].dimKey`);
    if (seen.has(dimKey)) invalidK4Response(`dimensions[${index}].dimKey`);
    seen.add(dimKey);
    const weightPct = requiredK4Integer(row.weightPct, `dimensions[${index}].weightPct`, 0, 100);
    if (model && weightPct !== model.weights[dimKey]) invalidK4Response(`dimensions[${index}].weightPct`);
    return {
      dimKey,
      name: requiredK4String(row.name, `dimensions[${index}].name`),
      source: requiredK4String(row.source, `dimensions[${index}].source`),
      weightPct,
    };
  });
  if (model && (dimensions.length !== K4_DIMENSION_KEYS.length || K4_DIMENSION_KEYS.some((key) => !seen.has(key)))) invalidK4Response("dimensions");
  const distribution = requiredK4Array(data.distribution, "distribution").map((value, index) => {
    const row = requiredK4Record(value, `distribution[${index}]`);
    return {
      band: requiredK4String(row.band, `distribution[${index}].band`),
      rangeText: requiredK4String(row.rangeText, `distribution[${index}].rangeText`),
      count: requiredK4Integer(row.count, `distribution[${index}].count`, 0),
      percentage: requiredK4Number(row.percentage, `distribution[${index}].percentage`, 0, 100),
      color: requiredK4String(row.color, `distribution[${index}].color`),
      tone: requiredK4String(row.tone, `distribution[${index}].tone`),
    };
  });
  const totalUsers = requiredK4Integer(data.totalUsers, "totalUsers", 0);
  const recomputePending = requiredK4Integer(data.recomputePending, "recomputePending", 0, totalUsers);
  if (distribution.reduce((total, row) => total + row.count, 0) !== totalUsers) invalidK4Response("totalUsers");
  const overrides = normalizeK4OverridePage(data.overrides);
  const overrideActive = requiredK4Integer(data.overrideActive, "overrideActive", 0);
  if (overrideActive > overrides.total) invalidK4Response("overrideActive");
  return {
    model,
    draft,
    modelHistory,
    dimensions,
    config: model ? {
      inputSources: model.inputSources,
      bandLowMax: model.bandLowMax,
      bandHighMin: model.bandHighMin,
      autoEscalateScore: model.autoEscalateScore,
    } : null,
    distribution,
    totalUsers,
    recomputePending,
    overrides,
    overrideActive,
  };
}

function k4Decimal(value: unknown, field: string) {
  if (typeof value !== "string" || !/^-?\d+(?:\.\d+)?$/.test(value)) invalidK4Response(field);
  return value;
}

function normalizeK4WithdrawalWindow(value: unknown, path: string, daily = false): K4WithdrawalWindow {
  const row = requiredK4Record(value, path);
  return {
    count: daily ? k4Decimal(row.count, `${path}.count`) : requiredK4Integer(row.count, `${path}.count`, 0),
    amount: row.amount === null ? null : k4Decimal(row.amount, `${path}.amount`),
    currency: row.currency === null ? null : requiredK4String(row.currency, `${path}.currency`),
  };
}

function normalizeK4WithdrawalEvidence(value: unknown, path: string): K4WithdrawalEvidence | null {
  if (value == null) return null;
  const row = requiredK4Record(value, path);
  const windows = requiredK4Record(row.windows, `${path}.windows`);
  const assets = requiredK4Array(row.assets, `${path}.assets`).map((value, index) => {
    const field = `${path}.assets[${index}]`;
    const asset = requiredK4Record(value, field);
    return {
      currency: requiredK4String(asset.currency, `${field}.currency`),
      count24h: requiredK4Integer(asset.count24h, `${field}.count24h`, 0),
      amount24h: k4Decimal(asset.amount24h, `${field}.amount24h`),
      count7d: requiredK4Integer(asset.count7d, `${field}.count7d`, 0),
      amount7d: k4Decimal(asset.amount7d, `${field}.amount7d`),
      baselineCount: requiredK4Integer(asset.baselineCount, `${field}.baselineCount`, 0),
      baselineAmount: k4Decimal(asset.baselineAmount, `${field}.baselineAmount`),
      baselineDailyCount: k4Decimal(asset.baselineDailyCount, `${field}.baselineDailyCount`),
      baselineDailyAmount: k4Decimal(asset.baselineDailyAmount, `${field}.baselineDailyAmount`),
      max24h: asset.max24h === null ? null : k4Decimal(asset.max24h, `${field}.max24h`),
    };
  });
  const baselineDivisorDays = requiredK4Integer(row.baselineDivisorDays, `${path}.baselineDivisorDays`, 1);
  const summaryPath = `${path}.summary`;
  const summary = row.summary == null ? null : requiredK4Record(row.summary, summaryPath);
  const legacyWindow = (
    countKey: "count24h" | "count7d" | "baselineCount",
    amountKey: "amount24h" | "amount7d" | "baselineDailyAmount",
  ): K4WithdrawalWindow => {
    const entries = assets.filter((asset) => asset[countKey] > 0);
    const single = entries.length === 1 ? entries[0] : null;
    const total = entries.reduce((count, asset) => count + asset[countKey], 0);
    // The historical SQL projects COUNT(*) / 30.0 to four decimal places.
    const count = countKey === "baselineCount"
      ? single?.baselineDailyCount ?? (total / baselineDivisorDays).toFixed(4)
      : total;
    return { count, amount: single?.[amountKey] ?? null, currency: single?.currency ?? null };
  };
  return {
    source: requiredK4String(row.source, `${path}.source`),
    amountBasis: requiredK4String(row.amountBasis, `${path}.amountBasis`),
    capturedAt: requiredK4String(row.capturedAt, `${path}.capturedAt`),
    timeZone: requiredK4String(row.timeZone, `${path}.timeZone`),
    statusFilter: requiredK4String(row.statusFilter, `${path}.statusFilter`),
    baselineDivisorDays,
    windows: Object.fromEntries((["24h", "7d", "baseline"] as const).map(key => {
      const window = requiredK4Record(windows[key], `${path}.windows.${key}`);
      return [key, {
        fromInclusive: requiredK4String(window.fromInclusive, `${path}.windows.${key}.fromInclusive`),
        toExclusive: window.toExclusive === null ? null : requiredK4String(window.toExclusive, `${path}.windows.${key}.toExclusive`),
      }];
    })) as K4WithdrawalEvidence["windows"],
    assets,
    summary: summary ? {
      last24h: normalizeK4WithdrawalWindow(summary.last24h, `${summaryPath}.last24h`),
      last7d: normalizeK4WithdrawalWindow(summary.last7d, `${summaryPath}.last7d`),
      baselineDaily: normalizeK4WithdrawalWindow(summary.baselineDaily, `${summaryPath}.baselineDaily`, true),
    } : {
      last24h: legacyWindow("count24h", "amount24h"),
      last7d: legacyWindow("count7d", "amount7d"),
      baselineDaily: legacyWindow("baselineCount", "baselineDailyAmount"),
    },
  };
}

function normalizeK4Contributions(value: unknown, path: string, modelScore: number): K4Contribution[] {
  const contributionKeys = new Set<K4DimensionKey>();
  const contributions = requiredK4Array(value, path).map((item, index) => {
    const row = requiredK4Record(item, `${path}[${index}]`);
    const dimKey = k4DimensionKey(row.dimKey, `${path}[${index}].dimKey`);
    if (contributionKeys.has(dimKey)) invalidK4Response(`${path}[${index}].dimKey`);
    contributionKeys.add(dimKey);
    return {
      dimKey,
      name: requiredK4String(row.name, `${path}[${index}].name`),
      evidence: typeof row.evidence === "string" ? row.evidence : invalidK4Response(`${path}[${index}].evidence`),
      hit: requiredK4Boolean(row.hit, `${path}[${index}].hit`),
      subScore: requiredK4Integer(row.subScore, `${path}[${index}].subScore`, 0, 100),
      weightPct: requiredK4Integer(row.weightPct, `${path}[${index}].weightPct`, 0, 100),
      points: requiredK4Integer(row.points, `${path}[${index}].points`, 0, 100),
      structured: normalizeK4WithdrawalEvidence(row.structured, `${path}[${index}].structured`),
    };
  });
  if (contributions.length !== K4_DIMENSION_KEYS.length
      || K4_DIMENSION_KEYS.some((key) => !contributionKeys.has(key))
      || contributions.reduce((total, row) => total + row.points, 0) !== modelScore) {
    invalidK4Response(path);
  }
  return contributions;
}

export function normalizeK4User(raw: unknown): K4User {
  const data = requiredK4Record(raw, "scoreUser");
  const userNo = requiredK4String(data.userNo, "scoreUser.userNo");
  const scored = data.scored === undefined || requiredK4Boolean(data.scored, "scoreUser.scored");
  const rowVersion = requiredK4Integer(data.rowVersion, "scoreUser.rowVersion", 0);
  if (!scored) {
    return { scored: false, userNo, rowVersion, ...normalizeK4UnscoredOverride(data, "scoreUser") };
  }
  const modelScore = requiredK4Integer(data.modelScore, "scoreUser.modelScore", 0, 100);
  const effectiveScore = requiredK4Integer(data.effectiveScore, "scoreUser.effectiveScore", 0, 100);
  const contributions = normalizeK4Contributions(data.contributions, "scoreUser.contributions", modelScore);
  const history = requiredK4Array(data.history, "scoreUser.history").map((item, index) => {
    const row = requiredK4Record(item, `scoreUser.history[${index}]`);
    const historyModelScore = requiredK4Integer(row.modelScore, `scoreUser.history[${index}].modelScore`, 0, 100);
    return {
      modelVersion: requiredK4Integer(row.modelVersion, `scoreUser.history[${index}].modelVersion`, 1),
      modelScore: historyModelScore,
      effectiveScore: requiredK4Integer(row.effectiveScore, `scoreUser.history[${index}].effectiveScore`, 0, 100),
      scoreState: requiredK4String(row.scoreState, `scoreUser.history[${index}].scoreState`),
      contributions: normalizeK4Contributions(row.contributions, `scoreUser.history[${index}].contributions`, historyModelScore),
      reason: requiredK4String(row.reason, `scoreUser.history[${index}].reason`),
      operator: requiredK4String(row.operator, `scoreUser.history[${index}].operator`),
      operatorIdentity: parseAdminIdentity(row.operatorIdentity),
      createdAt: requiredK4String(row.createdAt, `scoreUser.history[${index}].createdAt`),
    };
  });
  return {
    scored: true,
    userNo,
    modelScore,
    effectiveScore,
    overridden: requiredK4Boolean(data.overridden, "scoreUser.overridden"),
    bandLabel: requiredK4String(data.bandLabel, "scoreUser.bandLabel"),
    bandTone: requiredK4String(data.bandTone, "scoreUser.bandTone"),
    modelVersion: requiredK4String(data.modelVersion, "scoreUser.modelVersion"),
    updatedText: requiredK4String(data.updatedText, "scoreUser.updatedText"),
    rowVersion,
    asOf: data.asOf === null ? null : requiredK4String(data.asOf, "scoreUser.asOf"),
    contributions,
    history,
  };
}

function normalizeK4UserOption(raw: Record<string, unknown>): K4UserOption {
  const userNo = requiredK4String(raw.userNo, "scoreUserOption.userNo");
  return {
    userNo,
    label: requiredK4String(raw.label, "scoreUserOption.label"),
    sub: requiredK4String(raw.sub, "scoreUserOption.sub"),
    modelScore: requiredK4Integer(raw.modelScore, "scoreUserOption.modelScore", 0, 100),
    effectiveScore: requiredK4Integer(raw.effectiveScore, "scoreUserOption.effectiveScore", 0, 100),
    bandLabel: requiredK4String(raw.bandLabel, "scoreUserOption.bandLabel"),
    bandTone: requiredK4String(raw.bandTone, "scoreUserOption.bandTone"),
    overridden: requiredK4Boolean(raw.overridden, "scoreUserOption.overridden"),
    scored: raw.scored === undefined || requiredK4Boolean(raw.scored, "scoreUserOption.scored"),
  };
}

export async function fetchK1MultiAccountOverview(query: K1PaginationQuery = {}): Promise<MultiAccountOverview> {
  const clusterLayer = query.clusterLayer && query.clusterLayer !== "all" ? query.clusterLayer : undefined;
  const clusterStatus = query.clusterStatus && query.clusterStatus !== "all" ? query.clusterStatus : undefined;
  return apiRequest(`/multi-account/overview${queryString({
    clusterPageNum: query.clusterPageNum ?? 1,
    clusterPageSize: query.clusterPageSize ?? 5,
    clusterLayer,
    clusterStatus,
    clusterSort: query.clusterSort ?? "strength_desc",
    whitelistPageNum: query.whitelistPageNum ?? 1,
    whitelistPageSize: query.whitelistPageSize ?? 5,
  })}`).then(normalizeK1);
}

export async function fetchKRiskOverviews(query: KRiskOverviewQuery = {}): Promise<KRiskData> {
  const withdrawRulesQuery = query.withdrawRules ?? {};
  const scoringQuery = query.scoring ?? {};
  const [multiAccount, arbitrage, withdrawRules, scoring] = await Promise.all([
    fetchK1MultiAccountOverview(query.multiAccount),
    apiRequest("/arbitrage/overview").then(normalizeK2),
    apiRequest(`/withdraw-rules/overview${queryString({
      rulePageNum: withdrawRulesQuery.rulePageNum ?? 1,
      rulePageSize: withdrawRulesQuery.rulePageSize ?? 5,
      hitPageNum: withdrawRulesQuery.hitPageNum ?? 1,
      hitPageSize: withdrawRulesQuery.hitPageSize ?? 5,
      hitAction: withdrawRulesQuery.hitAction ?? "all",
    })}`).then(normalizeK3),
    fetchK4ScoringOverview(scoringQuery),
  ]);
  return { multiAccount, arbitrage, withdrawRules, scoring };
}

function normalizeK3DryRun(raw: unknown): K3DryRunResult {
  const data = requiredK3Record(raw, "withdrawRules.dryRun");
  const rawHitCounts = requiredK3Record(data.hitCountsByRule, "withdrawRules.dryRun.hitCountsByRule");
  const routeCounts = requiredK3Array(data.routeCounts, "withdrawRules.dryRun.routeCounts").map((item, index) => {
    const path = `withdrawRules.dryRun.routeCounts[${index}]`;
    const row = requiredK3Record(item, path);
    const count = requiredK3Integer(row.count, `${path}.count`, 0);
    return {
      key: requiredK3RuleAction(row.key ?? row.routeKey, `${path}.key`),
      label: requiredK3String(row.label, `${path}.label`),
      count,
      n: count,
      color: requiredK3String(row.color, `${path}.color`),
    };
  });
  return {
    batchNo: requiredK3String(data.batchNo, "withdrawRules.dryRun.batchNo"),
    status: requiredK3String(data.status, "withdrawRules.dryRun.status"),
    sampleWindowDays: requiredK3Integer(data.sampleWindowDays, "withdrawRules.dryRun.sampleWindowDays", 1),
    evaluatedWithdrawals: requiredK3Integer(data.evaluatedWithdrawals, "withdrawRules.dryRun.evaluatedWithdrawals", 0),
    activeRules: requiredK3Integer(data.activeRules, "withdrawRules.dryRun.activeRules", 0),
    hitCount: requiredK3Integer(data.hitCount, "withdrawRules.dryRun.hitCount", 0),
    hitCountsByRule: Object.fromEntries(Object.entries(rawHitCounts).map(([key, value]) => [
      key,
      requiredK3Integer(value, `withdrawRules.dryRun.hitCountsByRule.${key}`, 0),
    ])),
    routeCounts,
    completedAt: requiredK3String(data.completedAt, "withdrawRules.dryRun.completedAt"),
    completedAtZone: data.completedAtZone === undefined ? undefined : requiredK3String(data.completedAtZone, "withdrawRules.dryRun.completedAtZone"),
    completedAtOffset: data.completedAtOffset === undefined ? undefined : requiredK3String(data.completedAtOffset, "withdrawRules.dryRun.completedAtOffset"),
  };
}

function normalizeK3DryRunForWrite(raw: unknown, commandKey: string): K3DryRunResult {
  try {
    const result = normalizeK3DryRun(raw);
    if (result.status !== "COMPLETED" || result.routeCounts.reduce((total, route) => total + route.count, 0) !== result.evaluatedWithdrawals) invalidK3Response("withdrawRules.dryRun.result");
    return result;
  } catch {
    throw new K1OutcomeUncertainError(
      "K3_WRITE_RESULT_INVALID",
      commandKey,
    );
  }
}

/** K3 recovery sends the saved JSON verbatim, including the original operator and reason. */
export type K3CommandRequest = { method: "POST" | "PATCH"; path: string; body: string };
export async function executeK3Command(request: K3CommandRequest, commandKey: string): Promise<K3DryRunResult | void> {
  const value = await apiRequest(request.path, { method: request.method, body: request.body, commandKey });
  if (request.path === "/withdraw-rules/dry-runs") return normalizeK3DryRunForWrite(value, commandKey);
  try {
    normalizeK3Rule(requiredK3Record(value, "withdrawRules.write"), "withdrawRules.write");
  } catch {
    throw new K1OutcomeUncertainError("K3_WRITE_RESULT_INVALID", commandKey);
  }
}

export async function fetchK2ArbitrageOverview(): Promise<ArbitrageOverview> {
  return apiRequest("/arbitrage/overview").then(normalizeK2);
}

export async function fetchK3WithdrawRuleOverview(query: K3PaginationQuery = {}): Promise<WithdrawRuleOverview> {
  return apiRequest(`/withdraw-rules/overview${queryString({
    rulePageNum: query.rulePageNum ?? 1,
    rulePageSize: query.rulePageSize ?? 5,
    hitPageNum: query.hitPageNum ?? 1,
    hitPageSize: query.hitPageSize ?? 5,
    hitAction: query.hitAction ?? "all",
  })}`).then(normalizeK3);
}

export async function fetchK4ScoringOverview(query: K4PaginationQuery = {}): Promise<ScoringOverview> {
  return apiRequest(`/scoring/overview${queryString({
    overridePageNum: query.overridePageNum ?? 1,
    overridePageSize: query.overridePageSize ?? 5,
  })}`).then(normalizeK4);
}

export async function fetchK4ScoringAccounts(query: K4AccountQuery): Promise<K4AccountPage> {
  return apiRequest(`/scoring/accounts${queryString(query)}`).then((raw) => normalizeK4AccountPage(raw, query));
}

export async function fetchK4WithdrawalAlerts(): Promise<K4WithdrawalAlertOverview> {
  const raw = requiredK4Record(await apiRequest("/scoring/withdrawal-alerts"), "alerts");
  if (raw.source !== "nx_k4_withdrawal_alert_receipt") invalidK4Response("alerts.source");
  const alerts = requiredK4Array(raw.alerts, "alerts.alerts").map((value, index): K4WithdrawalAlert => {
    const path = `alerts.alerts[${index}]`;
    const row = requiredK4Record(value, path);
    if (row.domain !== "K4" || row.level !== "critical") invalidK4Response(path);
    return {
      id: requiredK4String(row.id, `${path}.id`), domain: "K4", level: "critical",
      title: requiredK4String(row.title, `${path}.title`), hint: requiredK4String(row.hint, `${path}.hint`),
      userNo: nullableK4String(row.userNo, `${path}.userNo`),
      withdrawalNo: requiredK4String(row.withdrawalNo, `${path}.withdrawalNo`),
      riskScore: row.riskScore === null ? null : requiredK4Integer(row.riskScore, `${path}.riskScore`, 0, 100),
      priority: nullableK4String(row.priority, `${path}.priority`),
      modelVersion: nullableK4String(row.modelVersion, `${path}.modelVersion`),
      scoreAsOf: nullableK4String(row.scoreAsOf, `${path}.scoreAsOf`),
      read: requiredK4Boolean(row.read, `${path}.read`), createdAt: requiredK4String(row.createdAt, `${path}.createdAt`),
    };
  });
  return { alerts, source: "nx_k4_withdrawal_alert_receipt" };
}

export async function markK4WithdrawalAlertRead(eventId: string, commandKey = newK1CommandKey()): Promise<void> {
  const value = await apiRequest(`/scoring/withdrawal-alerts/${encodeURIComponent(eventId)}/read`, { method: "POST", commandKey });
  // K4WithdrawalAlertService.markRead returns only eventId and read; it has no command replay.
  const receipt = rec(value);
  if (receipt.eventId !== eventId || receipt.read !== true) throw new K1OutcomeUncertainError("K4_WRITE_RESULT_INVALID", commandKey);
}

/** Replay the stored bytes. A valid receipt confirms the original write, never the current read. */
export type K4CommandRequest = { method: "POST" | "PUT"; path: string; body: string };
export async function executeK4Command(request: K4CommandRequest, commandKey: string): Promise<void> {
  const value = await apiRequest(request.path, { method: request.method, body: request.body, commandKey });
  try {
    const input = JSON.parse(request.body) as Record<string, unknown>;
    if (request.path.startsWith("/scoring/model/")) {
      const receipt = normalizeK4(value);
      if (!receipt.model || (request.path === "/scoring/model/publish" ? receipt.draft !== null : receipt.draft === null)) invalidK4Response("write.model");
    } else if (request.path === "/scoring/users/recompute") {
      const receipt = requiredK4Record(value, "write.batch");
      const count = requiredK4Integer(receipt.count, "write.batch.count", 0, 1000);
      const users = requiredK4Array(receipt.users, "write.batch.users");
      if (count !== users.length) invalidK4Response("write.batch.count");
      const seen = new Set<string>();
      for (const value of users) {
        const row = requiredK4Record(value, "write.batch.user");
        const userNo = requiredK4String(row.userNo, "write.batch.userNo");
        if (seen.has(userNo) || row.modelVersion !== input.expectedModelVersion) invalidK4Response("write.batch.user");
        seen.add(userNo);
        requiredK4Integer(row.before, "write.batch.before", 0, 100);
        requiredK4Integer(row.after, "write.batch.after", 0, 100);
      }
    } else {
      // OpsRiskService.overrideScore/recomputeScore return repository views with history=[].
      const receipt = normalizeK4User(value);
      const userNo = decodeURIComponent(request.path.split("/")[3]);
      if (!receipt.scored || receipt.userNo !== userNo || receipt.rowVersion !== Number(input.expectedVersion) + 1
          || (request.path.endsWith("/override") ? !receipt.overridden || receipt.effectiveScore !== input.score : receipt.overridden)) invalidK4Response("write.user");
    }
  } catch {
    throw new K1OutcomeUncertainError("K4_WRITE_RESULT_INVALID", commandKey);
  }
}

const k2ActionMap: Record<string, string> = {
  flag: "mark",
  mark: "mark",
  blockgift: "block-gift",
  "block-gift": "block-gift",
  boardflag: "board-flag",
  "board-flag": "board-flag",
  freeze: "freeze-cluster",
  "freeze-cluster": "freeze-cluster",
};

export const kRiskActions: Omit<KRiskActions, "reloadKRisk"> = {
  updateK1Param: (key, value, reason, commandKey, operator) => apiRequest(`/multi-account/params/${encodeURIComponent(key)}`, { method: "PATCH", commandKey, body: JSON.stringify(withReason({ value }, reason, operator)) }).then(() => undefined),
  updateK1ReleaseParam: (key, value, expectedVersion, reason, commandKey, operator) => apiRequest(`/multi-account/release-params/${encodeURIComponent(key)}`, { method: "PATCH", commandKey, body: JSON.stringify(withReason({ value, expectedVersion }, reason, operator)) }).then(() => undefined),
  fetchK1ProtectedEntries: async (userId, customer) => {
    const query = new URLSearchParams({ limit: "200" });
    if (userId !== undefined) query.set("userId", String(userId));
    if (customer) query.set("customer", customer);
    const data = requiredK1Record(await apiRequest(`/multi-account/releases?${query}`), "multiAccount.releases");
    if (data.serverCanonical !== true) invalidK1Response("multiAccount.releases.serverCanonical");
    return requiredK1Array(data.items, "multiAccount.releases.items").map((value, index) => {
      const path = `multiAccount.releases.items[${index}]`;
      const row = requiredK1Record(value, path);
      const asset = requiredK1String(row.asset, `${path}.asset`);
      const bucket = requiredK1String(row.bucket, `${path}.bucket`);
      const amount = requiredK1String(row.amount, `${path}.amount`);
      if (asset !== "USDT" && asset !== "UVT") invalidK1Response(`${path}.asset`);
      if (bucket !== "pending_review" && bucket !== "bonus_locked") invalidK1Response(`${path}.bucket`);
      if (!/^(?=[\d.]*[1-9])(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(amount)) invalidK1Response(`${path}.amount`);
      const snapshot: Pick<K1ProtectedEntry, "grossAmount" | "recoveredAmount" | "netAmount" | "sourceEnvironment" | "status"> = {};
      for (const field of ["grossAmount", "recoveredAmount", "netAmount"] as const) {
        if (row[field] === undefined) continue;
        const amount = requiredK1String(row[field], `${path}.${field}`);
        if (!/^(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(amount)) invalidK1Response(`${path}.${field}`);
        snapshot[field] = amount;
      }
      for (const field of ["sourceEnvironment", "status"] as const) {
        if (row[field] !== undefined) snapshot[field] = requiredK1String(row[field], `${path}.${field}`);
      }
      return {
        entryNo: requiredK1String(row.entryNo, `${path}.entryNo`),
        userId: requiredK1Integer(row.userId, `${path}.userId`, 1),
        userNo: row.userNo == null ? null : requiredK1String(row.userNo, `${path}.userNo`),
        ...(Object.hasOwn(row, "nickname") ? { nickname: typeof row.nickname === "string" ? row.nickname : null } : {}),
        ...parseCustomerPhoneFields(row),
        clusterId: requiredK1String(row.clusterId, `${path}.clusterId`),
        sourceType: requiredK1String(row.sourceType, `${path}.sourceType`),
        sourceRef: requiredK1String(row.sourceRef, `${path}.sourceRef`),
        asset,
        amount,
        ...snapshot,
        bucket,
        createdAt: requiredK1String(row.createdAt, `${path}.createdAt`),
      } as K1ProtectedEntry;
    });
  },
  manualReleaseK1Entry: (entryNo, reason, commandKey, operator) => apiRequest(`/multi-account/releases/${encodeURIComponent(entryNo)}/manual`, {
    method: "POST", commandKey, body: JSON.stringify(withReason({}, reason, operator)),
  }).then(() => undefined),
  updateK1ClusterStatus: (clusterId, status, expectedVersion, reason, commandKey) => apiRequest(`/multi-account/clusters/${encodeURIComponent(clusterId)}/status`, { method: "PATCH", commandKey, body: JSON.stringify(withReason({ status, expectedVersion }, reason)) }).then(() => undefined),
  updateK1ClusterReviewNote: (clusterId, expectedVersion, reason, commandKey, operator) => apiRequest(`/multi-account/clusters/${encodeURIComponent(clusterId)}/review-note`, { method: "PATCH", commandKey, body: JSON.stringify(withReason({ expectedVersion }, reason, operator)) }).then(() => undefined),
  upsertK1Whitelist: (cidr, note, reason, expireText, commandKey, operator) => apiRequest("/multi-account/whitelist", { method: "POST", commandKey, body: JSON.stringify(withReason({ cidr, note, expireText }, reason, operator)) }).then(() => undefined),
  disableK1Whitelist: (cidr, reason, commandKey, operator) => apiRequest("/multi-account/whitelist", { method: "PATCH", commandKey, body: JSON.stringify(withReason({ cidr }, reason, operator)) }).then(() => undefined),
  updateK2Param: async (key, value, expectedVersion, reason, commandKey) => {
    if (!commandKey) validateK2ParamWrite(key, value);
    await apiRequest(`/arbitrage/params/${encodeURIComponent(key)}`, { method: "PATCH", commandKey, body: JSON.stringify(withReason({ value, expectedVersion }, reason)) });
  },
  executeK2Action: (rowId, action, expectedVersion, clusterExpectedVersion, reason, commandKey) => {
    const mapped = k2ActionMap[action] || action;
    return apiRequest(`/arbitrage/rows/${encodeURIComponent(rowId)}/${encodeURIComponent(mapped)}`, {
      method: "POST",
      commandKey,
      body: JSON.stringify(withReason({ expectedVersion, clusterExpectedVersion }, reason)),
    }).then(() => undefined);
  },
  createK3Rule: (dimension, conditionText, action, priority, reason, commandKey) => apiRequest("/withdraw-rules", { method: "POST", commandKey, body: JSON.stringify(withReason({ dimension, conditionText, action, priority }, reason)) }).then(() => undefined),
  updateK3RuleState: (ruleId, state, expectedVersion, reason, commandKey) => apiRequest(`/withdraw-rules/${encodeURIComponent(ruleId)}/status`, { method: "PATCH", commandKey, body: JSON.stringify(withReason({ state, expectedVersion }, reason)) }).then(() => undefined),
  updateK3Rule: (ruleId, conditionText, action, priority, expectedVersion, reason, commandKey) => apiRequest(`/withdraw-rules/${encodeURIComponent(ruleId)}/condition`, { method: "PATCH", commandKey, body: JSON.stringify(withReason({ conditionText, action, priority, expectedVersion }, reason)) }).then(() => undefined),
  archiveK3Rule: (ruleId, expectedVersion, reason, commandKey) => apiRequest(`/withdraw-rules/${encodeURIComponent(ruleId)}/status`, { method: "PATCH", commandKey, body: JSON.stringify(withReason({ state: "archived", expectedVersion }, reason)) }).then(() => undefined),
  dryRunK3: async (reason, commandKey) => {
    const stableCommandKey = commandKey ?? newK1CommandKey();
    const value = await apiRequest("/withdraw-rules/dry-runs", {
      method: "POST",
      commandKey: stableCommandKey,
      body: JSON.stringify(withReason({}, reason)),
    });
    return normalizeK3DryRunForWrite(value, stableCommandKey);
  },
  saveK4ModelDraft: (input, reason, commandKey) => apiRequest("/scoring/model/draft", {
    method: "PUT",
    commandKey,
    body: JSON.stringify(withReason({
      ...input,
      weights: Object.fromEntries(K4_DIMENSION_KEYS.map((key) => [key, input.weights[key] / 100])),
    }, reason)),
  }).then(() => undefined),
  publishK4ModelDraft: (expectedVersion, reason, commandKey) => apiRequest("/scoring/model/publish", {
    method: "POST",
    commandKey,
    body: JSON.stringify(withReason({ expectedVersion }, reason)),
  }).then(() => undefined),
  restoreK4ModelDraft: (modelVersion, expectedVersion, reason, commandKey) => apiRequest("/scoring/model/restore-draft", {
    method: "POST",
    commandKey,
    body: JSON.stringify(withReason({ modelVersion, expectedVersion }, reason)),
  }).then(() => undefined),
  searchK4Users: (keyword) => apiRequest(`/scoring/users${queryString({ keyword: keyword.trim(), limit: 8 })}`).then((raw) => requiredK4Array(raw, "scoreUserOptions").map((row, index) => normalizeK4UserOption(requiredK4Record(row, `scoreUserOptions[${index}]`)))),
  fetchK4User: (userNo) => apiRequest(`/scoring/users/${encodeURIComponent(userNo)}`).then(normalizeK4User),
  overrideK4Score: (userNo, score, expectedVersion, reason, commandKey) => apiRequest(`/scoring/users/${encodeURIComponent(userNo)}/override`, {
    method: "POST",
    commandKey,
    body: JSON.stringify(withReason({ score, expectedVersion }, reason)),
  }).then(() => undefined),
  recomputeK4Score: (userNo, expectedVersion, reason, commandKey) => apiRequest(`/scoring/users/${encodeURIComponent(userNo)}/recompute`, {
    method: "POST",
    commandKey,
    body: JSON.stringify(withReason({ expectedVersion }, reason)),
  }).then(() => undefined),
  recomputeK4Scores: (userNos, expectedModelVersion, reason, commandKey) => apiRequest("/scoring/users/recompute", {
    method: "POST",
    commandKey,
    body: JSON.stringify(withReason({ userNos, expectedModelVersion }, reason)),
  }).then(() => undefined),
};
