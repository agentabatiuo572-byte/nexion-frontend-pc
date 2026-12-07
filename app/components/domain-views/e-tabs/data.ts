import { customerFilterLostFromUrl, customerKeywordLostFromUrl, customerKeywordUrlValue } from "@/lib/admin/customer-phone";
/**
 * E 域核心数据 & 派生口径(从 e-view.tsx 移出,口径不改)。
 * server-canonical:E1/E2/E3/E4 展示值来自后端接口;E5 设备管理来自设备接口。
 * 视图局部的纯设计数组(timeline / 热力图 / DC / feed / tx 监控 等)放各子视图文件内,保持本文件聚焦逻辑。
 */
import { warrantyMonths } from "@/lib/admin/warranty-months";
import type { OpsSku, PurchaseGate } from "@/lib/admin/platform-types";
import type { E1GenerationGateData } from "@/lib/admin/e1-client";
import { isE1DisplaySoldBase, isE1StoreSortOrder } from "@/lib/admin/e1-overview-contract";
import type { StateTone } from "@/app/components/rd";
import type { ProductSeries } from "@/lib/admin/product-series";
import { skuBaseRateText } from "@/lib/admin/operator-copy";
import { containsHan } from "@/lib/admin/content-language-rules";
import { skuBadgeKind, skuBadgeValue, skuTaglineTranslationUpdate, type SkuBadgeKind } from "@/lib/admin/e1-product-copy";
import { amountDisplay } from "@/lib/format";
import { ORDER_STATES, ORDER_STATE_GROUPS } from "@/lib/admin/e4-order-display";

// 全系统统一连续编号 E1-E5(上架节奏门并入 E1、设备生命周期归 E3)。
// nav id == 视图 key == 组件名 == prdAnchor == PRD §10 章节,FOLD 恒等映射。
export const FOLD: Record<string, string> = { E1: "E1", E2: "E2", E3: "E3", E4: "E4", E5: "E5", E6: "E6" };

export const ORDER_FLOW = ["placed", "paid", "provisioning", "activated"];
// 订单状态的颜色：进行中蓝，已交付绿，失败红，已结束灰（VS-20、VS-24）。
export const ORDER_STATE_TONE: Record<string, StateTone> = { placed: "progress", paid: "progress", provisioning: "progress", activated: "ok", inventory: "ok", refunded: "done", cancelled: "done", expired: "done", payment_failed: "danger", provisioning_failed: "danger", chargeback: "danger" };
export { ORDER_STATES, ORDER_STATE_GROUPS, stateLabel } from "@/lib/admin/e4-order-display";

export interface E4Query {
  group: "all" | (typeof ORDER_STATE_GROUPS)[number]["value"];
  state: string;
  keyword: string;
  includeRobots: boolean;
  page: number;
  pageSize: number;
}
export const E4_PAGE_SIZES = [10, 20, 50, 100] as const;
/** 已结束的状态：抽屉的终态判断和流程表共用，和标题同一个状态来源。 */
export const ORDER_FINAL_STATES: readonly string[] = ["payment_failed", "expired", "provisioning_failed", "refunded", "chargeback", "cancelled"];
/** 把金额展开成整数和小数两段，科学计数（1.5e-7）也展开，收到几位小数就留几位。 */
function amountParts(value: number | string) {
  const [digits, exponent = "0"] = String(value).replace(/^-/, "").split("e");
  const [whole, fraction = ""] = digits.split(".");
  const shift = Number(exponent);
  if (shift < 0) return { whole: "0", fraction: "0".repeat(-shift - 1) + whole + fraction };
  if (shift > 0) return { whole: (whole + fraction).padEnd(whole.length + shift, "0"), fraction: "" };
  return { whole, fraction };
}
export const orderAmountDigits = (value: number | string | null) => value === null ? 0 : amountParts(value).fraction.length;
/**
 * 订单金额明细写接口给的全部小数，按全站金额写法（amountDisplay）去掉末尾 0、整数不写小数点，币种是 USDT（TX-19）。
 * 列表、抽屉、确认框都用这个。接口给的数字按它本身的十进制写（不经过 toLocaleString 的位数上限）；digits 是旧的补零位数，不再使用。
 */
export const orderAmount = (value: number | string | null, _digits?: number) => value === null ? "—" : amountDisplay(String(value));
export const orderMoney = (value: number | string | null) => `${orderAmount(value)} USDT`;
export const E4_DEFAULT_QUERY: E4Query = { group: "all", state: "", keyword: "", includeRobots: false, page: 1, pageSize: 10 };
export const e4GroupStates = (group: E4Query["group"]): readonly string[] => ORDER_STATE_GROUPS.find((item) => item.value === group)?.states ?? [];

/** 查询状态从网址读，不合法的参数按默认值（ST-23）。 */
export function e4QueryFromUrl(params: Pick<URLSearchParams, "get"> | null): E4Query {
  const read = (name: string) => params?.get(name)?.trim() ?? "";
  const state = ORDER_STATES.includes(read("state")) ? read("state") : "";
  const group = ORDER_STATE_GROUPS.find((item) => item.value === read("group"))?.value ?? "all";
  const page = Number(read("page"));
  const pageSize = Number(read("pageSize"));
  const keyword = read("q");
  const keywordLost = customerKeywordLostFromUrl(keyword);
  return {
    group,
    state: group === "all" || e4GroupStates(group).includes(state) ? state : "",
    keyword: keywordLost ? "" : keyword,
    includeRobots: read("includeRobots") === "true",
    page: !keywordLost && !customerFilterLostFromUrl(params?.get("customer")) && Number.isSafeInteger(page) && page > 0 ? page : E4_DEFAULT_QUERY.page,
    pageSize: E4_PAGE_SIZES.some((size) => size === pageSize) ? pageSize : E4_DEFAULT_QUERY.pageSize,
  };
}

/** 查询状态写网址，替换方式，不加浏览器历史。只动这页的参数，默认值不写。 */
export function writeE4QueryToUrl(query: E4Query) {
  const params = new URLSearchParams(window.location.search);
  const entries: [string, string | number, string | number][] = [
    ["group", query.group, E4_DEFAULT_QUERY.group], ["state", query.state, ""], ["q", customerKeywordUrlValue(query.keyword), ""],
    ["page", query.page, E4_DEFAULT_QUERY.page], ["pageSize", query.pageSize, E4_DEFAULT_QUERY.pageSize],
  ];
  for (const [name, value, fallback] of entries) {
    if (value === fallback) params.delete(name);
    else params.set(name, String(value));
  }
  if (query.includeRobots) params.set("includeRobots", "true");
  else params.delete("includeRobots");
  const search = params.toString();
  if (window.location.search !== (search ? `?${search}` : "")) {
    // 同步 Next 的查询状态，避免客户条件的恢复覆盖页码重置。
    window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
  }
}

// 非终态(仍流转,允许按状态机落定失败终态);placed 另允许「取消订单」。
export const NON_TERMINAL = new Set(["placed", "paid", "provisioning"]);

// E3 衰减曲线引擎 — 镜像产品 device-lifecycle.ts getEfficiency(三段复利 + floor)。
// 参数从后台配置(pE)读,使后台为 server-canonical 配置源、曲线真实反映产品衰减。
export function effCurve(early: number, mid: number, late: number, stage1: number, stage2: number, months: number, floorPct: number): number[] {
  const pts: number[] = [100];
  let eff = 1;
  for (let m = 1; m <= months; m++) {
    const rate = m <= stage1 ? early : m <= stage2 ? mid : late;
    eff *= 1 + rate / 100;
    pts.push(Math.round(Math.max(floorPct / 100, eff) * 100));
  }
  return pts;
}

// ── SKU 表单 = 前端 Product 全字段镜像。input 一律 string,提交时 formToSku 转结构化 OpsSku ──
export const EMPTY_SKU_FORM = {
  name: "", id: "", tier: "", seriesCode: "", catalogSeriesCode: "", tagline: "", taglineZh: "", taglineVi: "", badge: "", badgeKind: "none" as SkuBadgeKind, badgeKindChanged: false,
  gpuCount: "", specDocumentTitle: "", specDocumentUrl: "",
  gpu: "", vram: "", hashRate: "", power: "", datacenter: "", uptime: "", warranty: "", phoneDailyEarn: "", phoneDailyEarnNEX: "",
  allowedPoolCodes: [] as string[],
  price: "", computePoints: "",
  dailyEarn: "", dailyEarnNEX: "", shareYieldMin: "", shareYieldMax: "",
  monthlyTargetUsdt: "", monthlyTargetBandPct: "",
  inventoryMode: "FINITE", stock: "", displaySoldBase: "0", liveActivityVisible: "true", trialEligible: "false",
  aiImageGenPerMin: "", aiLlmTokensPerSec: "", aiVideoMinPerHour: "", aiFineTuneMins: "", aiUnlocks: "",
  features: "",
  lifecycle: "", storeSortOrder: "0", unlock: "", tag: "",
  // ⑦ 购买限制(扁平表单字段 → formToSku 组装为结构化 OpsSku.purchaseGate)。
  // gateType = 条件门形态:none(无门)/ activeDirect(单活跃直推)/ rank(单 V 级)/ combo(组合)。
  // 锁额(quota)与条件门正交,任意门类型下均可设。
  gateType: "none", gateRankMin: "0", gateActiveDirectMin: "0", gateTeamComputePointsMin: "0", gateMode: "all",
  gateQuotaCap: "", gateQuotaSold: "", gateQuotaPeriod: "lifetime", gateEnforce: "true",
};
export type SkuForm = typeof EMPTY_SKU_FORM;

function parseSkuDisplaySoldBase(input: string): number | undefined {
  const value = Number(input);
  return /^\d+$/.test(input.trim()) && isE1DisplaySoldBase(value) ? value : undefined;
}

export function validateSkuDisplaySoldBase(input: string): string | undefined {
  return parseSkuDisplaySoldBase(input) === undefined ? "展示基础销量须为 0–9,999,999 的整数" : undefined;
}

export function parseSkuStoreSortOrder(input: string): number | undefined {
  const value = Number(input);
  return /^-?\d+$/.test(input.trim()) && isE1StoreSortOrder(value) ? value : undefined;
}

type SkuSeriesError = "SKU_SERIES_REQUIRED" | "SKU_SERIES_INVALID" | "SKU_SERIES_TYPE_MISMATCH" | "SKU_SERIES_LOCKED" | "SKU_SERIES_DISABLED";

export function skuSeriesChoices(tier: string, series: readonly ProductSeries[], existing?: OpsSku): ProductSeries[] {
  const originalType = existing?.productType;
  const isShare = existing ? originalType === "SHARE" : tier.trim() === "Share";
  return series.filter(row => (row.ruleFamily === "CLOUD_SHARE") === isShare);
}

export function validateSkuSeries(f: Pick<SkuForm, "seriesCode" | "catalogSeriesCode" | "tier">, series: readonly ProductSeries[], existing?: OpsSku): SkuSeriesError | null {
  const code = f.catalogSeriesCode || f.seriesCode;
  const prior = existing?.catalogSeriesCode ?? existing?.seriesCode;
  if (!code.trim()) return "SKU_SERIES_REQUIRED";
  if (existing?.seriesLocked && code !== prior) return "SKU_SERIES_LOCKED";
  const selected = series.find(row => row.code === code);
  if (!selected) return "SKU_SERIES_INVALID";
  if (!skuSeriesChoices(f.tier, series, existing).includes(selected)) return "SKU_SERIES_TYPE_MISMATCH";
  if (!selected.enabled && code !== prior) return "SKU_SERIES_DISABLED";
  return null;
}

// purchaseGate → 表单门类型:条件门形态由「设了哪几个条件」反推。
// 单 activeDirect → activeDirect;单 rank → rank;其余(含团队算力点或多条件)→ combo;无条件 → none(可能仍有锁额)。
export function gateToType(g?: PurchaseGate): SkuForm["gateType"] {
  if (!g) return "none";
  const hasRank = (g.rankMin ?? 0) > 0, hasDirect = (g.activeDirectMin ?? 0) > 0, hasPoints = (g.teamComputePointsMin ?? 0) > 0;
  const n = (hasRank ? 1 : 0) + (hasDirect ? 1 : 0) + (hasPoints ? 1 : 0);
  if (n === 0) return "none";
  if (n === 1 && hasDirect) return "activeDirect";
  if (n === 1 && hasRank) return "rank";
  return "combo";
}

export const skuNum = (s: string): number => { const n = Number(String(s).replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : 0; };
export const skuNumU = (s: string): number | undefined => { const t = String(s).trim(); if (!t) return undefined; const n = Number(t.replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : undefined; };

// OpsSku → 表单(编辑回填:数字转 string,features 数组转换行文本,purchaseGate 扁平回填)。
// Keep the existing canonical GPU specification while exposing quantity separately.
export function splitGpu(value?: string) {
  const model = value?.trim() ?? "";
  const match = model.match(/^(\d+)\s*[×xX*]\s*(.+)$/u);
  return match ? { count: match[1], model: match[2] } : { count: "", model };
}
export function joinGpu(model: string, count: string): string | undefined {
  const value = model.trim();
  return value ? count.trim() ? `${Number(count)}× ${value}` : value : undefined;
}
export function validateSkuSpecs(f: SkuForm, existing?: OpsSku): string | null {
  if (f.datacenter.trim().length > 128) return "托管机房最多 128 字";
  if (f.allowedPoolCodes.length && !f.monthlyTargetUsdt.trim()) return existing?.monthlyTargetUsdt != null
    ? "仍选有任务等级，不能清空月收益目标" : "已选任务等级，必须设置月收益目标，用于配平每单收益";
  const target = f.monthlyTargetUsdt.trim();
  const band = f.monthlyTargetBandPct.trim();
  if (target) {
    if (!/^\d+(?:\.\d{1,2})?$/.test(target) || Number(target) < 1 || Number(target) > 1_000_000) return "月收益目标须为 1–1,000,000 USDT，最多 2 位小数";
    if (!/^\d+(?:\.\d)?$/.test(band) || Number(band) < 1 || Number(band) > 50) return "允许波动须为 1%–50%，最多 1 位小数";
  } else if (existing?.monthlyTargetUsdt != null) {
    if (f.tier === "Share") {
      const low = Number(f.shareYieldMin); const high = Number(f.shareYieldMax);
      if (!f.shareYieldMin.trim() || !f.shareYieldMax.trim() || !Number.isFinite(low) || !Number.isFinite(high) || low < 0 || high < low) return "关闭月收益目标时，请填写有效的参考年奖励率上下限";
    } else if (!/^\d+(?:\.\d{1,6})?$/.test(f.dailyEarn.trim()) || !Number.isFinite(Number(f.dailyEarn))) return "关闭月收益目标时，请填写不小于 0 的每日收益 USDT，最多 6 位小数";
  }
  if (f.gpuCount.trim() && (!/^[1-9]\d*$/.test(f.gpuCount.trim()) || Number(f.gpuCount) > 1024 || !f.gpu.trim())) return "GPU 数量须为 1–1024 的整数，并填写单卡型号";
  if (f.gpuCount.trim() && /^\d+\s*[×xX*]/u.test(f.gpu.trim())) return "GPU 型号请只填单卡型号，数量填写在 GPU 数量中";
  if (f.computePoints.trim() && !/^(?:0|[1-9]\d{0,17})$/.test(f.computePoints.trim())) return "每件算力点须为不小于 0 的整数";
  if (f.specDocumentTitle.trim() || f.specDocumentUrl.trim()) {
    if (!f.specDocumentTitle.trim() || f.specDocumentTitle.trim().length > 200 || f.specDocumentUrl.trim().length > 2048) return "请填写资料名称和有效的 HTTPS 链接";
    try { const url = new URL(f.specDocumentUrl.trim()); if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return "资料链接须为不含账号密码的 HTTPS 地址"; }
    catch { return "请填写有效的 HTTPS 资料链接"; }
  }
  return null;
}

export function skuToForm(s: OpsSku): SkuForm {
  const str = (v: number | string | undefined): string => (v === undefined || v === null ? "" : String(v));
  const g = s.purchaseGate;
  const gpuParts = splitGpu(s.gpu);
  const badgeKind = skuBadgeKind(s.badge);
  return {
    name: s.name ?? "", id: s.id ?? "", tier: s.tier ?? "", seriesCode: s.seriesCode ?? "", catalogSeriesCode: s.catalogSeriesCode ?? "", tagline: s.tagline ?? "",
    taglineZh: s.taglineTranslations?.zh ?? "", taglineVi: s.taglineTranslations?.vi ?? "",
    badgeKind, badge: badgeKind === "custom" ? s.badge ?? "" : "", badgeKindChanged: false,
    gpuCount: gpuParts.count, specDocumentTitle: s.specDocumentTitle ?? "", specDocumentUrl: s.specDocumentUrl ?? "",
    gpu: gpuParts.model, vram: s.vram ?? "", hashRate: s.hashRate ?? "", power: s.power ?? "", datacenter: s.datacenter ?? "", uptime: s.uptime ?? "", warranty: warrantyMonths(s.warranty) ?? s.warranty ?? "", phoneDailyEarn: str(s.phoneDailyEarn), phoneDailyEarnNEX: str(s.phoneDailyEarnNEX),
    allowedPoolCodes: s.allowedPoolCodes ?? [],
    price: str(s.price), computePoints: str(s.computePoints),
    dailyEarn: s.monthlyTargetUsdt == null ? str(s.dailyEarn) : "", dailyEarnNEX: str(s.dailyEarnNEX ?? undefined),
    shareYieldMin: s.monthlyTargetUsdt == null ? str(s.shareYieldMin) : "", shareYieldMax: s.monthlyTargetUsdt == null ? str(s.shareYieldMax) : "",
    monthlyTargetUsdt: str(s.monthlyTargetUsdt), monthlyTargetBandPct: str(s.monthlyTargetBandPct),
    inventoryMode: s.inventoryMode === "UNLIMITED" ? "UNLIMITED" : "FINITE", stock: s.inventoryMode === "UNLIMITED" ? "" : str(s.stock),
    storeSortOrder: str(s.storeSortOrder),
    displaySoldBase: str(s.displaySoldBase),
    liveActivityVisible: s.liveActivityVisible === undefined ? "" : String(s.liveActivityVisible),
    trialEligible: s.trialEligible ? "true" : "false",
    aiImageGenPerMin: str(s.aiImageGenPerMin), aiLlmTokensPerSec: str(s.aiLlmTokensPerSec), aiVideoMinPerHour: str(s.aiVideoMinPerHour), aiFineTuneMins: str(s.aiFineTuneMins), aiUnlocks: s.aiUnlocks ?? "",
    features: (s.features ?? []).join("\n"),
    lifecycle: s.lifecycle ?? "", unlock: s.unlock ?? "", tag: s.tag ?? "",
    gateType: gateToType(g),
    gateRankMin: str(g?.rankMin ?? 0), gateActiveDirectMin: str(g?.activeDirectMin ?? 0), gateTeamComputePointsMin: str(g?.teamComputePointsMin ?? 0),
    gateMode: g?.mode === "either" ? "either" : "all",
    gateQuotaCap: str(g?.quotaCap), gateQuotaSold: str(g?.quotaSold),
    gateQuotaPeriod: g?.quotaPeriod === "month" ? "month" : "lifetime",
    gateEnforce: g ? (g.enforce ? "true" : "false") : "true",
  };
}

// 表单 → purchaseGate(无条件且无锁额 → undefined = 无门)。条件门按 gateType 取相应阈值;锁额正交。
export function formToGate(f: SkuForm): PurchaseGate | undefined {
  let rankMin = 0, activeDirectMin = 0, teamComputePointsMin = 0;
  if (f.gateType === "activeDirect") activeDirectMin = skuNumU(f.gateActiveDirectMin) ?? 0;
  else if (f.gateType === "rank") rankMin = skuNumU(f.gateRankMin) ?? 0;
  else if (f.gateType === "combo") {
    rankMin = skuNumU(f.gateRankMin) ?? 0; activeDirectMin = skuNumU(f.gateActiveDirectMin) ?? 0; teamComputePointsMin = skuNumU(f.gateTeamComputePointsMin) ?? 0;
  }
  const cap = skuNumU(f.gateQuotaCap);
  const hasCond = rankMin > 0 || activeDirectMin > 0 || teamComputePointsMin > 0;
  const hasQuota = cap != null;
  if (!hasCond && !hasQuota) return undefined;
  return {
    rankMin, activeDirectMin, teamComputePointsMin,
    mode: f.gateMode === "either" ? "either" : "all",
    quotaCap: cap,
    quotaSold: hasQuota ? Math.max(0, skuNumU(f.gateQuotaSold) ?? 0) : undefined, // 防御:已售下限 0(校验已拦负数,store 层再兜底)
    quotaPeriod: hasQuota ? "lifetime" : undefined,
    enforce: f.gateEnforce !== "false",
  };
}

// 锁额余量单源(remaining = cap − sold,下限 0)。抽屉派生提示 + E1 卡 chip 共用此函数,
// 杜绝公式在多处重复(对齐前端 evaluatePurchaseGate 的 remaining 口径)。无 cap = null(不限量)。
/** 剩余 = 上限 − 已售 − 待付款（BUG-549）；待付款缺省为 0，即旧后端的 上限 − 已售。 */
export function gateRemaining(g: PurchaseGate, held = 0): number | null {
  return g.quotaCap != null ? Math.max(0, g.quotaCap - (g.quotaSold ?? 0) - held) : null;
}

export const effectiveReleaseMonth = (releaseMonth: number, phaseOffset = 0): number => releaseMonth + phaseOffset;

/**
 * 上架门判定结果。`declaredPhase` 来自商品的服务端解锁阶段;
 * `phaseConflict` = 上架门引用的阶段与商品不一致。
 */
export interface E1GateReadiness {
  effectiveMonth: number;
  eligibilityReady: boolean;
  forceMonthOpen: boolean;
  gatePhaseIdx: number;
  monthReached: boolean;
  phaseReached: boolean;
  declaredPhase: string;
  phaseConflict: boolean;
  unlocked: boolean;
  needsAttention: boolean;
  blockers: string[];
}

export interface E1GateReadinessInput {
  release: { id: string; phase: string; releaseMonth: number; phaseOffset?: number; eligibility?: boolean; forceUnlock?: boolean };
  phaseOrder: string[];
  /** 阶段配置行:skus 是运营展示标签,不参与发布判定。 */
  phases: E1GenerationGateData["phases"];
  /** 该门上挂的 SKU;unlock 是商品服务端解锁阶段。 */
  sku?: { id: string; unlock: string } | null;
  currentPhase: string;
  platformMonth: number;
}

const phaseLabelOf = (phases: Array<{ p: string; label?: string; skus: string }>, phaseId: string): string =>
  !phaseId ? "未配置" : (phases.find((item) => item.p === phaseId)?.label || phaseId);

export const resolveE1PhaseId = (phases: Array<{ p: string; label?: string }>, value: string): string =>
  phases.find((phase) => phase.p === value)?.p ?? phases.find((phase) => phase.label === value)?.p ?? value;

export const E1_CURRENT_PHASE_UNVERIFIED = "当前阶段待核实";

const e1PhaseToken = (value: string): string => {
  const token = value.trim().toUpperCase();
  return /^[1-9]$/.test(token) ? `P${token}` : token;
};

export function e1CurrentPhase(gates: E1GenerationGateData | null) {
  const comparison = gates?.phaseComparison;
  const operatingPhase = typeof comparison?.h1CurrentPhase === "string" ? comparison.h1CurrentPhase : "";
  const current = gates?.phaseCurrent ?? "";
  // Earlier responses reported the independently calculated E1 ID in phaseCurrent.
  const sharedSource = comparison?.same === true && comparison.e1CurrentPhase === current
    && operatingPhase === current && comparison.mappingStatus !== undefined;
  const activeIds = gates?.phaseOrder.filter(id => gates.phases.some(phase => phase.p === id && phase.status !== "archived")) ?? [];
  const token = e1PhaseToken(current);
  const matches = activeIds.filter(id => e1PhaseToken(id) === token);
  const mapped = comparison?.mappedH1Phase;
  const phaseId = !token || sharedSource && (comparison.mappingStatus !== "EXACT_ID_PRESENT" || typeof mapped !== "string" || e1PhaseToken(mapped) !== token)
    ? "" : activeIds.includes(current) ? current : matches.length === 1 ? matches[0] : "";
  const mismatch = comparison?.same === false && operatingPhase && typeof comparison.e1CurrentPhase === "string"
    && e1PhaseToken(resolveE1PhaseId(gates?.phases ?? [], operatingPhase)) !== e1PhaseToken(resolveE1PhaseId(gates?.phases ?? [], comparison.e1CurrentPhase))
    ? { h1: operatingPhase, e1: comparison.e1CurrentPhase } : null;
  return { operatingPhase, phaseId, mismatch };
}

function e1PhaseIndex(phaseOrder: string[], phases: E1GenerationGateData["phases"], id: string) {
  return phases.some(phase => phase.p === id && phase.status !== "archived") ? phaseOrder.indexOf(id) : -1;
}

export function e1SkuOpening(sku: OpsSku, gates: E1GenerationGateData, currentPhase: string) {
  const { releases, phaseOrder, phases, platformMonth } = gates;
  const release = releases.find(gate => gate.id === sku.id);
  const readiness = release ? e1GateReadiness({ release, phaseOrder, phases, sku, currentPhase, platformMonth }) : null;
  const unlock = declaredPhaseForSku(sku);
  const phaseId = resolveE1PhaseId(phases, unlock);
  const phaseIndex = e1PhaseIndex(phaseOrder, phases, phaseId);
  const needsAttention = readiness?.needsAttention ?? (!!unlock && (!currentPhase || phaseIndex < 0));
  const open = readiness ? readiness.unlocked : !unlock || !!currentPhase && phaseIndex >= 0 && phaseIndex <= phaseOrder.indexOf(currentPhase);
  const blockers = readiness ? readiness.blockers : open ? [] : [
    !currentPhase ? E1_CURRENT_PHASE_UNVERIFIED : phaseIndex < 0 ? "开放阶段对不上" : `待${phaseLabelOf(phases, phaseId)}`,
  ];
  return { release, needsAttention, open, blockers };
}

/**
 * 商品解锁阶段来自 nx_product.unlock_phase,与服务端发布判定同源。
 */
export function declaredPhaseForSku(
  sku: { unlock: string } | null | undefined,
): string {
  return sku?.unlock?.trim() ?? "";
}

/**
 * 上架门「是否解锁」单一判定源:阶段已到达 + 设备资格已补齐 + 平台月龄已到。
 * forceUnlock 仅绕过月龄门,不能绕过阶段或设备资格,也不能掩盖阶段映射冲突。
 */
export function e1GateReadiness(input: E1GateReadinessInput): E1GateReadiness {
  const { release, phaseOrder, phases, sku, currentPhase, platformMonth } = input;
  const phaseId = (value: string): string => resolveE1PhaseId(phases, value);
  const gatePhase = phaseId(release.phase);
  const gatePhaseIdx = e1PhaseIndex(phaseOrder, phases, gatePhase);
  const curIdx = e1PhaseIndex(phaseOrder, phases, currentPhase);
  const declaredPhase = phaseId(declaredPhaseForSku(sku));
  const phaseConflict = !!declaredPhase && !!gatePhase && declaredPhase !== gatePhase;
  const eligibilityReady = !!release.eligibility;
  const phaseReached = gatePhaseIdx >= 0 && curIdx >= gatePhaseIdx;
  const effectiveMonth = effectiveReleaseMonth(release.releaseMonth, release.phaseOffset ?? 0);
  const monthReached = platformMonth >= effectiveMonth;
  const forceMonthOpen = !!release.forceUnlock;
  const blockers: string[] = [];

  if (curIdx < 0) blockers.push(E1_CURRENT_PHASE_UNVERIFIED);
  if (!sku) blockers.push("商品不存在");
  else if (!declaredPhase) blockers.push("商品没有设置开放阶段");
  else if (phaseConflict) blockers.push(`阶段不一致 · 商品的开放阶段是${phaseLabelOf(phases, declaredPhase)}`);
  if (!eligibilityReady) blockers.push("待补设备资格");
  if (gatePhaseIdx < 0) blockers.push("阶段未匹配");
  else if (curIdx >= 0 && !phaseReached) blockers.push(`待${phaseLabelOf(phases, release.phase)}`);
  if (!monthReached && !forceMonthOpen) blockers.push(`待第 ${effectiveMonth} 个月`);

  return {
    effectiveMonth, eligibilityReady, forceMonthOpen, gatePhaseIdx, monthReached, phaseReached,
    declaredPhase, phaseConflict,
    needsAttention: !declaredPhase || phaseConflict || !eligibilityReady || gatePhaseIdx < 0 || curIdx < 0,
    unlocked: !!declaredPhase && !phaseConflict && eligibilityReady && phaseReached && (monthReached || forceMonthOpen),
    blockers,
  };
}

export function releaseMonthPresentation(releaseMonth: number, phaseOffset = 0): {
  effectiveLabel: string;
  adjustmentLabel: string;
} {
  const effectiveMonth = effectiveReleaseMonth(releaseMonth, phaseOffset);
  const adjustmentLabel = phaseOffset === 0
    ? "按原计划"
    : `原定第 ${releaseMonth} 个月 · ${phaseOffset > 0 ? "推迟" : "提前"} ${Math.abs(phaseOffset)} 个月`;
  return { effectiveLabel: `第 ${effectiveMonth} 个月`, adjustmentLabel };
}

// 购买门表单校验(提交前调;返回错误串 = 拦截,null = 通过)。
// 注:这是输入完整性/取值范围校验,非「锁死业务值」——阈值/开关本身全运营可调(铁律)。
export function validateGateForm(f: SkuForm): string | null {
  if (f.tier !== "Share" && !f.unlock.trim()) return "请先选择开放阶段";
  const rank = skuNumU(f.gateRankMin);
  if (rank != null && (rank < 0 || rank > 8)) return "购买条件：会员等级须在 0–8 之间";
  const direct = skuNumU(f.gateActiveDirectMin);
  if (direct != null && (direct < 0 || direct > 1_000_000)) return "购买条件：活跃直接邀请人数须在 0–1000000 之间";
  const vol = skuNumU(f.gateTeamComputePointsMin);
  if (vol != null && (vol < 0 || !Number.isInteger(vol))) return "购买条件：团队算力点须为不小于 0 的整数";
  const cap = skuNumU(f.gateQuotaCap), sold = skuNumU(f.gateQuotaSold);
  if (cap == null && sold != null) return "购买条件：已售数量和可售上限要一起填写";
  if (cap != null && cap <= 0) return "购买条件：可售上限须大于 0（留空为不限量）";
  if (sold != null && sold < 0) return "购买条件：已售数量不能为负数";
  if (cap != null && sold != null && sold > cap) return "购买条件：已售数量不能超过可售上限";
  if (f.gateQuotaPeriod !== "lifetime") return "购买条件：按月统计已停用，请改为「不分周期」后保存";
  return null;
}

// 表单 → OpsSku(提交:string 转结构化双币 + 合成 baseRate 兼容串;上下架 status 沿用既有/新建 pending)。
export function formToSku(f: SkuForm, existing?: OpsSku, displayControlsSupported = false): OpsSku {
  const monthlyTargetUsdt = skuNumU(f.monthlyTargetUsdt);
  const monthlyTargetBandPct = monthlyTargetUsdt != null ? skuNumU(f.monthlyTargetBandPct) : undefined;
  const dailyEarn = monthlyTargetUsdt != null ? Number((monthlyTargetUsdt / 30).toFixed(6)) : skuNum(f.dailyEarn);
  const dailyEarnNEX = skuNum(f.dailyEarnNEX);
  const isShare = f.tier === "Share";
  const price = skuNum(f.price);
  const shareYieldMin = isShare && monthlyTargetUsdt != null
    ? Number((monthlyTargetUsdt * (1 - (monthlyTargetBandPct ?? 0) / 100) * 365 / 30 / price * 100).toFixed(4)) : skuNumU(f.shareYieldMin);
  const shareYieldMax = isShare && monthlyTargetUsdt != null
    ? Number((monthlyTargetUsdt * (1 + (monthlyTargetBandPct ?? 0) / 100) * 365 / 30 / price * 100).toFixed(4)) : skuNumU(f.shareYieldMax);
  const derivedBaseRate = isShare
    ? `${shareYieldMin != null && shareYieldMax != null && shareYieldMin > 0 && shareYieldMax >= shareYieldMin ? `参考年化 ${shareYieldMin}–${shareYieldMax}%` : "年化区间暂不可用"} · ${dailyEarnNEX.toLocaleString()} UVT/天`
    : `${amountDisplay(dailyEarn)} USDT/日 · ${amountDisplay(dailyEarnNEX)} UVT`;
  const earningsUnchanged = existing
    && existing.monthlyTargetUsdt == null && monthlyTargetUsdt == null
    && existing.tier === f.tier
    && Number(existing.dailyEarn) === dailyEarn
    && Number(existing.dailyEarnNEX) === dailyEarnNEX
    && (existing.shareYieldMin == null ? shareYieldMin == null : Number(existing.shareYieldMin) === shareYieldMin)
    && (existing.shareYieldMax == null ? shareYieldMax == null : Number(existing.shareYieldMax) === shareYieldMax);
  // Share 的旧美元日产展示串即使在编辑其他字段时也不能继续透传。
  const baseRate = isShare ? derivedBaseRate : earningsUnchanged ? existing.baseRate : derivedBaseRate;
  const features = f.features.split("\n").map((x) => x.trim()).filter(Boolean);
  const inventoryMode = f.inventoryMode === "UNLIMITED" ? "UNLIMITED" : "FINITE";
  const productType = existing?.productType ?? (isShare ? "SHARE" : "DEVICE");
  const stockTrim = f.stock.trim();
  const sku: OpsSku = {
    name: f.name.trim(), id: existing?.id ?? "",
    tier: f.tier, seriesCode: f.seriesCode || undefined, catalogSeriesCode: f.catalogSeriesCode || undefined, tagline: f.tagline.trim() || undefined,
    taglineTranslations: skuTaglineTranslationUpdate(f, existing?.taglineTranslations),
    // An untouched legacy badge is kept as stored, except a preset written in Chinese (e.g. 升级首选), which the
    // operator cannot fix by picking the same option again: it is saved as that preset's English value.
    badge: existing && !f.badgeKindChanged && (f.badgeKind === "custom" ? f.badge === existing.badge : !containsHan(existing.badge ?? ""))
      ? existing.badge : skuBadgeValue(f.badgeKind, f.badge),
    specDocumentTitle: f.specDocumentTitle.trim() || undefined, specDocumentUrl: f.specDocumentUrl.trim() || undefined,
    gpu: joinGpu(f.gpu, f.gpuCount), vram: f.vram.trim() || undefined, hashRate: f.hashRate.trim() || undefined, power: f.power.trim() || undefined, datacenter: f.datacenter.trim() || undefined, uptime: f.uptime.trim() || undefined, warranty: f.warranty ? `${f.warranty} months` : undefined, phoneDailyEarn: skuNumU(f.phoneDailyEarn), phoneDailyEarnNEX: skuNumU(f.phoneDailyEarnNEX),
    allowedPoolCodes: f.allowedPoolCodes,
    price, computePoints: skuNumU(f.computePoints) ?? existing?.computePoints,
    dailyEarn, dailyEarnNEX, shareYieldMin, shareYieldMax, baseRate,
    monthlyTargetUsdt, monthlyTargetBandPct,
    derivedDailyEarnUsdt: monthlyTargetUsdt != null ? dailyEarn : undefined,
    derivedShareYieldMinPct: monthlyTargetUsdt != null && isShare ? shareYieldMin : undefined,
    derivedShareYieldMaxPct: monthlyTargetUsdt != null && isShare ? shareYieldMax : undefined,
    clearMonthlyTarget: existing?.monthlyTargetUsdt != null && monthlyTargetUsdt == null ? true : undefined,
    // Sales remains display-only; write payloads omit it and Java retains the live counter.
    sold: existing?.sold ?? 0, productType, inventoryMode,
    rating: existing?.rating, reviews: existing?.reviews, generation: existing?.generation,
    supersededBy: existing?.supersededBy, tradeinDiscount: existing?.tradeinDiscount,
    stock: inventoryMode === "UNLIMITED" ? undefined : (skuNumU(stockTrim) ?? stockTrim),
    ...(displayControlsSupported ? {
      displaySoldBase: parseSkuDisplaySoldBase(f.displaySoldBase),
      liveActivityVisible: f.liveActivityVisible === "true" ? true : f.liveActivityVisible === "false" ? false : undefined,
    } : {}),
    storeSortOrder: parseSkuStoreSortOrder(f.storeSortOrder),
    trialEligible: f.trialEligible === "true",
    aiImageGenPerMin: skuNumU(f.aiImageGenPerMin), aiLlmTokensPerSec: skuNumU(f.aiLlmTokensPerSec), aiVideoMinPerHour: skuNumU(f.aiVideoMinPerHour), aiFineTuneMins: skuNumU(f.aiFineTuneMins), aiUnlocks: f.aiUnlocks.trim() || undefined,
    features: features.length ? features : undefined,
    lifecycle: f.lifecycle,
    unlock: f.unlock, purchaseGate: formToGate(f), tag: f.tag.trim() || existing?.tag || "", status: existing?.status ?? "pending",
    updatedAt: existing?.updatedAt,
  };
  return { ...sku, baseRate: skuBaseRateText(sku) };
}
