import { parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { fetchProductSeries, type ProductSeriesCatalog } from "./product-series";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import type { OpsSku } from "@/lib/admin/platform-types";
import { isSkuTaglineTranslations, type SkuTaglineTranslations } from "@/lib/admin/e1-product-copy";
import { skuBaseRateText } from "@/lib/admin/operator-copy";
import { monthlyTargetPoolErrorText } from "@/lib/admin/monthly-target-pool-error";
import { fromPurchaseGate, toPurchaseGate, type BackendPurchaseGate } from "@/lib/admin/e1-purchase-gate";
import { refreshAdminMediaPreviewUrl } from "@/lib/admin/media-client";
import {
  e1SkuDisplayControlInvalidFields,
  e1SkuQuotaInvalidFields,
  inspectE1SkuPage,
  isE1DisplaySoldBase,
  isE1StoreSortOrder,
  parseE1GenerationGateData,
  parseE1SkuPage,
  type E1InvalidSku,
} from "@/lib/admin/e1-overview-contract";

export type { E1InvalidSku };

interface ApiResult<T> {
  code: number;
  message?: string;
  data?: T;
}

interface PageResult<T> {
  total: number;
  pageNum: number;
  pageSize: number;
  records: T[];
}

interface BackendSku {
  seriesCode?: string | null;
  seriesLocked?: boolean;
  allowedPoolCodes: string[];
  productTaskPolicyVersion?: number;
  productTaskPolicyEffectiveAt?: string;
  skuId: string;
  name: string;
  tier?: string | null;
  tagline?: string | null;
  taglineTranslations?: SkuTaglineTranslations | null;
  badge?: string | null;
  gpu?: string | null;
  vram?: string | null;
  hashRate?: string | null;
  power?: string | null;
  datacenter?: string | null;
  uptime?: string | null;
  warranty?: string | null;
  phoneDailyEarn?: number | string | null;
  phoneDailyEarnNex?: number | string | null;
  price?: number | string | null;
  computePoints?: number | string | null;
  dailyEarn?: number | string | null;
  dailyEarnNex?: number | string | null;
  monthlyTargetUsdt?: number | string | null;
  monthlyTargetBandPct?: number | string | null;
  derivedDailyEarnUsdt?: number | string | null;
  derivedShareYieldMinPct?: number | string | null;
  derivedShareYieldMaxPct?: number | string | null;
  shareYieldMin?: number | string | null;
  shareYieldMax?: number | string | null;
  baseRate?: string | null;
  sold?: number | null;
  displaySoldBase?: unknown;
  liveActivityVisible?: unknown;
  storeSortOrder?: unknown;
  rating?: number | string | null;
  reviews?: number | null;
  generation?: number | null;
  supersededBy?: string | null;
  tradeinDiscount?: number | string | null;
  productType: "SERVER" | "DEVICE" | "SHARE";
  inventoryMode: "FINITE" | "UNLIMITED";
  trialEligible: boolean;
  /**
   * 发布门结论。**可选**:该字段由发布门提交引入,`DeviceSkuView` 的历史兼容构造器
   * 把它填 null,早于该提交的后端构建根本不返回它。undefined = 服务端未声明该结论,
   * 页面必须如实显示「未声明」,既不能当成 false(谎称已过门),也不能判该行无效。
   */
  publishBlocked?: boolean | null;
  publishBlockReason?: "PRODUCT_TEST_IDENTIFIER" | "PRODUCT_NO_EFFECTIVE_EARNINGS" | null;
  stock?: string | null;
  aiImageGenPerMin?: number | null;
  aiLlmTokensPerSec?: number | null;
  aiVideoMinPerHour?: number | null;
  aiFineTuneMins?: number | null;
  aiUnlocks?: string | null;
  specDocumentTitle?: string | null;
  specDocumentUrl?: string | null;
  features?: string[] | null;
  lifecycle?: string | null;
  unlockPhase?: string | null;
  purchaseGate?: BackendPurchaseGate | null;
  purchaseQuotaHeld?: number | null;
  purchaseQuotaRemaining?: number | null;
  imageAssetId?: string | null;
  imageObjectKey?: string | null;
  imagePreviewUrl?: string | null;
  tag?: string | null;
  status?: string | null;
  updatedAt?: string | null;
}

export interface E1Phase {
  p: string;
  label?: string;
  meta: string;
  skus: string;
  sortOrder?: number;
  status?: string;
}

export interface E1GenerationRelease {
  id: string;
  name: string;
  releaseMonth: number;
  phase: string;
  eligibility: boolean;
  phaseOffset?: number;
  forceUnlock?: boolean;
  /**
   * 简报 #38:强制提前开放的溯源。forceUnlock 绕过平台月龄门,属于放大开放范围的动作,
   * 页面必须能显示批准人与审计记录号 —— 数据来自审计日志(E1_GENERATION_GATE_UPDATED),
   * 由后端投影下发。取不到时为空串,页面显示「未记录」而不是编造。
   */
  forceUnlockApprovedBy?: string;
  forceUnlockApprovedByIdentity?: AdminIdentity | null;
  forceUnlockAuditId?: string;
  forceUnlockApprovedAt?: string;
  effectiveReleaseMonth?: number;
  status?: string;
}

export interface E1GenerationGateData {
  domain: "E1";
  skuReviewContractVersion?: number;
  taskClassPolicySupported?: boolean;
  storeDisplayControlsSupported?: boolean;
  storeSortOrderSupported?: boolean;
  phaseOrder: string[];
  phases: E1Phase[];
  platformMonth: number;
  phaseCurrent: string;
  phaseComparison?: {
    e1CurrentPhase: string;
    h1CurrentPhase?: string | null;
    same: boolean;
    gateSource: "E1_CONFIGURED_RELEASE_PHASE";
    h1PhaseCatalog?: Record<string, string>;
    mappingStatus?: "EXACT_ID_PRESENT" | "UNMAPPED";
    mappedH1Phase?: string | null;
  };
  releases: E1GenerationRelease[];
  configValues: Record<string, string>;
  allowedFields: string[];
  sources: string[];
}

export interface E1CatalogSnapshot {
  seriesCatalog?: ProductSeriesCatalog;
  skus: OpsSku[];
  gates: E1GenerationGateData;
  bundleDiscount: E1BundleDiscount;
  /** 被逐行判定拒绝的 SKU(字段不合规)。空数组 = 整份目录都合规。 */
  invalidSkus: E1InvalidSku[];
}

export interface E1BundleDiscount {
  domain: "E1";
  version: number;
  twoItemsPct: number;
  threeItemsPct: number;
  fourPlusItemsPct: number;
  source: "nx_config_item";
}

export interface E1GenerationGateInput {
  skuId?: string;
  name?: string;
  releaseMonth?: number;
  phase?: string;
  eligibility?: boolean;
  phaseOffset?: number;
  forceUnlock?: boolean;
  status?: string;
}

export interface E1PhaseInput {
  label?: string;
  meta?: string;
  skus?: string;
  sortOrder?: number;
  status?: string;
}

let requestSeq = 0;

function toNumber(value: number | string | null | undefined, fallback = 0) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function toOptionalNumber(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === "") {
    return undefined;
  }
  const parsed = toNumber(value, Number.NaN);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function idempotencyKey(prefix: string) {
  requestSeq = (requestSeq + 1) % 1_000_000;
  return `${prefix}-${Date.now()}-${requestSeq}`;
}

async function e1Request<T>(path: string, init?: RequestInit & { idempotencyPrefix?: string; createRequestId?: string }) {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (init?.idempotencyPrefix) {
    headers.set("Idempotency-Key", idempotencyKey(init.idempotencyPrefix));
  }

  const response = await guardedFetch(`/api/admin/e1${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  const result = (await response.json().catch(() => null)) as ApiResult<T> | null;

  if (!response.ok || !result || result.code !== 0) {
    throw new Error(await monthlyTargetPoolErrorText(result?.message, result?.data, init?.createRequestId)
      ?? formatAdminApiError(result?.message, `E1_REQUEST_FAILED_${response.status}`, init?.method && init.method !== "GET" ? "write" : "read", result?.data));
  }

  return result.data as T;
}

/**
 * 单行 → OpsSku。
 *
 * 目录行先按 `inspectE1SkuPage` 校验，展示设置待能力响应后核对。写回执允许缺少旧版没有的字段。
 */
function fromSku(sku: BackendSku): OpsSku {
  const inventoryMode = sku.inventoryMode;
  const stock = inventoryMode === "UNLIMITED" ? undefined : sku.stock as string;
  const mapped: OpsSku = {
    allowedPoolCodes: sku.allowedPoolCodes,
    productTaskPolicyVersion: sku.productTaskPolicyVersion,
    productTaskPolicyEffectiveAt: sku.productTaskPolicyEffectiveAt,
    id: sku.skuId,
    name: sku.name,
    tier: sku.tier ?? "Entry",
    seriesCode: sku.seriesCode,
    seriesLocked: sku.seriesLocked,
    tagline: sku.tagline ?? undefined,
    taglineTranslations: sku.taglineTranslations ?? undefined,
    badge: sku.badge ?? undefined,
    gpu: sku.gpu ?? undefined,
    vram: sku.vram ?? undefined,
    hashRate: sku.hashRate ?? undefined,
    power: sku.power ?? undefined,
    datacenter: sku.datacenter ?? undefined,
    uptime: sku.uptime ?? undefined,
    warranty: sku.warranty ?? undefined,
    phoneDailyEarn: toOptionalNumber(sku.phoneDailyEarn),
    phoneDailyEarnNEX: toOptionalNumber(sku.phoneDailyEarnNex),
    price: toNumber(sku.price),
    computePoints: toOptionalNumber(sku.computePoints),
    dailyEarn: toNumber(sku.derivedDailyEarnUsdt ?? sku.dailyEarn),
    dailyEarnNEX: toOptionalNumber(sku.dailyEarnNex) ?? null,
    monthlyTargetUsdt: toOptionalNumber(sku.monthlyTargetUsdt),
    monthlyTargetBandPct: toOptionalNumber(sku.monthlyTargetBandPct),
    derivedDailyEarnUsdt: toOptionalNumber(sku.derivedDailyEarnUsdt),
    derivedShareYieldMinPct: toOptionalNumber(sku.derivedShareYieldMinPct),
    derivedShareYieldMaxPct: toOptionalNumber(sku.derivedShareYieldMaxPct),
    shareYieldMin: toOptionalNumber(sku.derivedShareYieldMinPct ?? sku.shareYieldMin),
    shareYieldMax: toOptionalNumber(sku.derivedShareYieldMaxPct ?? sku.shareYieldMax),
    baseRate: sku.baseRate ?? undefined,
    sold: sku.sold ?? undefined,
    displaySoldBase: isE1DisplaySoldBase(sku.displaySoldBase) ? sku.displaySoldBase : undefined,
    liveActivityVisible: typeof sku.liveActivityVisible === "boolean" ? sku.liveActivityVisible : undefined,
    storeSortOrder: isE1StoreSortOrder(sku.storeSortOrder) ? sku.storeSortOrder : undefined,
    rating: toOptionalNumber(sku.rating),
    reviews: sku.reviews ?? undefined,
    generation: sku.generation ?? undefined,
    supersededBy: sku.supersededBy ?? undefined,
    tradeinDiscount: toOptionalNumber(sku.tradeinDiscount),
    productType: sku.productType,
    inventoryMode,
    stock,
    trialEligible: sku.trialEligible,
    publishBlocked: sku.publishBlocked ?? undefined,
    publishBlockReason: sku.publishBlocked ? sku.publishBlockReason ?? undefined : undefined,
    aiImageGenPerMin: sku.aiImageGenPerMin ?? undefined,
    aiLlmTokensPerSec: sku.aiLlmTokensPerSec ?? undefined,
    aiVideoMinPerHour: sku.aiVideoMinPerHour ?? undefined,
    aiFineTuneMins: sku.aiFineTuneMins ?? undefined,
    aiUnlocks: sku.aiUnlocks ?? undefined,
    specDocumentTitle: sku.specDocumentTitle ?? undefined,
    specDocumentUrl: sku.specDocumentUrl ?? undefined,
    features: sku.features ?? undefined,
    lifecycle: sku.lifecycle ?? undefined,
    unlock: sku.unlockPhase ?? "",
    purchaseGate: fromPurchaseGate(sku.purchaseGate),
    purchaseQuotaHeld: sku.purchaseQuotaHeld,
    purchaseQuotaRemaining: sku.purchaseQuotaRemaining,
    imageAssetId: sku.imageAssetId ?? undefined,
    imageObjectKey: sku.imageObjectKey ?? undefined,
    imagePreviewUrl: sku.imagePreviewUrl ?? undefined,
    tag: sku.tag ?? "",
    status: sku.status ?? "pending",
    updatedAt: sku.updatedAt ?? undefined,
  };
  return { ...mapped, baseRate: skuBaseRateText(mapped) };
}

function toSkuPayload(sku: OpsSku, reason: string, operator: string, displayControlsSupported: boolean) {
  const hasTarget = sku.monthlyTargetUsdt != null;
  const inventoryMode = sku.inventoryMode === "UNLIMITED" ? "UNLIMITED" : "FINITE";
  const productType = sku.productType ?? (sku.tier === "Share" ? "SHARE" : "DEVICE");
  if (inventoryMode === "UNLIMITED" && productType !== "SHARE") {
    throw new Error("E1_SKU_INVENTORY_CONTRACT_INVALID");
  }
  return {
    allowedPoolCodes: sku.allowedPoolCodes,
    skuId: sku.id || undefined,
    catalogSeriesCode: sku.catalogSeriesCode,
    name: sku.name,
    tier: sku.tier,
    seriesCode: sku.seriesCode,
    tagline: sku.tagline ?? null,
    taglineTranslations: sku.taglineTranslations,
    badge: sku.badge ?? null,
    gpu: sku.gpu ?? null,
    vram: sku.vram ?? null,
    hashRate: sku.hashRate ?? null,
    power: sku.power ?? null,
    datacenter: sku.datacenter ?? null,
    uptime: sku.uptime ?? null,
    warranty: sku.warranty ?? null,
    phoneDailyEarn: sku.phoneDailyEarn ?? null,
    phoneDailyEarnNex: sku.phoneDailyEarnNEX ?? null,
    price: sku.price,
    computePoints: sku.computePoints ?? null,
    monthlyTargetUsdt: sku.monthlyTargetUsdt,
    monthlyTargetBandPct: sku.monthlyTargetBandPct,
    clearMonthlyTarget: sku.clearMonthlyTarget === true ? true : undefined,
    dailyEarn: hasTarget ? undefined : sku.dailyEarn,
    dailyEarnNex: sku.dailyEarnNEX,
    shareYieldMin: hasTarget ? undefined : sku.shareYieldMin ?? null,
    shareYieldMax: hasTarget ? undefined : sku.shareYieldMax ?? null,
    baseRate: sku.baseRate ?? null,
    rating: sku.rating ?? null,
    reviews: sku.reviews ?? null,
    generation: sku.generation ?? 1,
    supersededBy: sku.supersededBy ?? null,
    tradeinDiscount: sku.tradeinDiscount ?? null,
    inventoryMode,
    stock: inventoryMode === "UNLIMITED" ? null : String(sku.stock ?? "0"),
    ...(displayControlsSupported ? { displaySoldBase: sku.displaySoldBase, liveActivityVisible: sku.liveActivityVisible } : {}),
    storeSortOrder: sku.storeSortOrder,
    trialEligible: sku.trialEligible === true,
    aiImageGenPerMin: sku.aiImageGenPerMin ?? null,
    aiLlmTokensPerSec: sku.aiLlmTokensPerSec ?? null,
    aiVideoMinPerHour: sku.aiVideoMinPerHour ?? null,
    aiFineTuneMins: sku.aiFineTuneMins ?? null,
    aiUnlocks: sku.aiUnlocks ?? null,
    specDocumentTitle: sku.specDocumentTitle ?? null,
    specDocumentUrl: sku.specDocumentUrl ?? null,
    features: sku.features ?? [],
    lifecycle: sku.lifecycle ?? "active",
    unlockPhase: sku.unlock || "",
    purchaseGate: toPurchaseGate(sku.purchaseGate),
    imageAssetId: sku.imageAssetId ?? null,
    imageObjectKey: sku.imageObjectKey ?? null,
    imagePreviewUrl: sku.imageAssetId ? null : sku.imagePreviewUrl ?? null,
    tag: sku.tag ?? "",
    status: sku.status ?? "pending",
    reason,
    operator,
  };
}

// Limit E1 preview requests across the mounted cards and editor, not the media content itself.
const waitingPreviews: Array<() => void> = [];
let runningPreviews = 0;
export async function readE1Preview(assetId: string, signal?: AbortSignal) {
  if (runningPreviews >= 4) await new Promise<void>(resolve => waitingPreviews.push(resolve));
  else runningPreviews++;
  try {
    signal?.throwIfAborted();
    // A stuck request must give its slot back to the other cards.
    const timeout = AbortSignal.timeout(20_000);
    return await refreshAdminMediaPreviewUrl(assetId, signal ? AbortSignal.any([signal, timeout]) : timeout);
  } finally {
    const next = waitingPreviews.shift();
    if (next) next();
    else runningPreviews--;
  }
}

async function withFreshSkuMediaPreview(sku: OpsSku, preview: typeof refreshAdminMediaPreviewUrl, signal?: AbortSignal): Promise<OpsSku> {
  if (!sku.imageAssetId) {
    return sku;
  }
  try {
    const asset = await preview(sku.imageAssetId, signal);
    return {
      ...sku,
      imageAssetId: asset.assetId || sku.imageAssetId,
      imageObjectKey: asset.objectKey || sku.imageObjectKey,
      imagePreviewUrl: asset.previewUrl || undefined,
    };
  } catch {
    signal?.throwIfAborted();
    // A persisted presigned URL is only historical metadata. Never mount it after
    // the authoritative refresh fails: the UI must stay closed and offer retry.
    return { ...sku, imagePreviewUrl: undefined };
  }
}

export function fetchE1CatalogProducts(signal?: AbortSignal) {
  return readProducts(true, signal);
}

export function fetchE1Products() {
  return readProducts(false);
}

async function readProducts(deferPreviews: boolean, signal?: AbortSignal): Promise<Pick<E1CatalogSnapshot, "skus" | "invalidSkus" | "seriesCatalog">> {
  const [rawSkuPage, seriesCatalog] = await Promise.all([
    e1Request<unknown>("/skus?pageNum=1&pageSize=100", { signal }), fetchProductSeries(signal).catch(() => undefined),
  ]);
  const firstSkuPage = parseE1SkuPage<BackendSku>(rawSkuPage);
  if (firstSkuPage.pageNum !== 1) throw new Error("E1_SKU_PAGINATION_CONTRACT_INVALID");
  const skuRows = [...firstSkuPage.records];
  const seenSkuIds = new Set(skuRows.map((row) => row.skuId));
  if (seenSkuIds.size !== skuRows.length) throw new Error("E1_SKU_PAGINATION_DUPLICATE");
  let pageNum = firstSkuPage.pageNum;
  while (skuRows.length < firstSkuPage.total) {
    signal?.throwIfAborted();
    pageNum += 1;
    const next = parseE1SkuPage<BackendSku>(
      await e1Request<unknown>(`/skus?pageNum=${pageNum}&pageSize=${firstSkuPage.pageSize}`, { signal }),
    );
    if (next.pageNum !== pageNum || next.pageSize !== firstSkuPage.pageSize || next.total !== firstSkuPage.total
        || next.records.length === 0) {
      throw new Error("E1_SKU_PAGINATION_CONTRACT_INVALID");
    }
    for (const row of next.records) {
      if (seenSkuIds.has(row.skuId)) throw new Error("E1_SKU_PAGINATION_DUPLICATE");
      seenSkuIds.add(row.skuId);
      skuRows.push(row);
    }
  }
  if (skuRows.length !== firstSkuPage.total) throw new Error("E1_SKU_PAGINATION_CONTRACT_INVALID");
  // 逐行体检:不合规的行**只被挑出来并具名**,不再让整份目录失败。
  // E1 与 App 读同一张 nx_product;一行历史取值不该把运营后台的商品目录清成 0。
  const { valid, invalid } = inspectE1SkuPage<BackendSku>({ ...firstSkuPage, records: skuRows });
  // Cards and the editor request their own fresh URLs. Keep the legacy lookup only
  // when the catalog lacks the object key needed for media identity and editing.
  const skus = await Promise.all(valid.map(fromSku).map(sku => {
    if (!deferPreviews) return withFreshSkuMediaPreview(sku, refreshAdminMediaPreviewUrl);
    if (sku.imageAssetId && !sku.imageObjectKey) return withFreshSkuMediaPreview(sku, readE1Preview, signal);
    if (sku.imageAssetId) sku.imagePreviewUrl = undefined;
    return sku;
  }));
  if (seriesCatalog) {
    const byCode = new Map(seriesCatalog.series.map(series => [series.code, series]));
    for (const sku of skus) {
      const code = seriesCatalog.assignments[sku.id] ?? sku.seriesCode;
      if (code && byCode.has(code)) {
        sku.catalogSeriesCode = code;
        sku.catalogSeriesName = byCode.get(code)?.name;
      }
    }
  }
  return { skus, invalidSkus: invalid, seriesCatalog };
}

/** Recheck the catalog whenever either the SKU data or the capability response changes. */
export function inspectE1StoreDisplayControls(
  products: Pick<E1CatalogSnapshot, "skus" | "invalidSkus">,
  gates: E1GenerationGateData | null,
): Pick<E1CatalogSnapshot, "skus" | "invalidSkus"> {
  const displayRequired = gates?.storeDisplayControlsSupported === true;
  const sortRequired = gates?.storeSortOrderSupported === true;
  if (!displayRequired && !sortRequired) return products;
  const invalidSkus = [...products.invalidSkus];
  const skus = products.skus.filter(sku => {
    const invalidFields = e1SkuDisplayControlInvalidFields(sku, displayRequired, sortRequired);
    if (!invalidFields.length) return true;
    invalidSkus.push({ skuId: sku.id, name: sku.name, invalidFields });
    return false;
  });
  return { skus, invalidSkus };
}

export async function fetchE6OnboardingSkuCandidates(): Promise<OpsSku[]> {
  const { skus } = await fetchE1Products();
  // E1 does not expose store visibility. The A2 backend rechecks eligibility.
  return skus.filter(sku => sku.status === "on" && sku.publishBlocked === false
    && (sku.productType === "DEVICE" || sku.productType === "SERVER")
    && sku.dailyEarn > 0 && sku.dailyEarnNEX != null && sku.dailyEarnNEX > 0);
}

export async function fetchE1GenerationGates(signal?: AbortSignal): Promise<E1GenerationGateData> {
  const gates = parseE1GenerationGateData<E1GenerationGateData>(await e1Request<unknown>("/generation-gates", { signal }));
  return { ...gates, releases: gates.releases.map(row => ({
    ...row, forceUnlockApprovedByIdentity: parseAdminIdentity(row.forceUnlockApprovedByIdentity),
  })) };
}

export async function fetchE1Discount(signal?: AbortSignal): Promise<E1BundleDiscount> {
  return parseE1BundleDiscount(await e1Request<unknown>("/bundle-discount", { signal }));
}

export async function fetchE1Catalog(): Promise<E1CatalogSnapshot> {
  const [products, gates, bundleDiscount] = await Promise.all([fetchE1Products(), fetchE1GenerationGates(), fetchE1Discount()]);
  return { ...inspectE1StoreDisplayControls(products, gates), gates, bundleDiscount };
}

export function parseE1BundleDiscount(value: unknown): E1BundleDiscount {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("E1_BUNDLE_DISCOUNT_CONTRACT_INVALID");
  }
  const row = value as Record<string, unknown>;
  const numbers = [row.twoItemsPct, row.threeItemsPct, row.fourPlusItemsPct];
  if (row.domain !== "E1" || row.source !== "nx_config_item"
      || !Number.isSafeInteger(row.version) || (row.version as number) < 1
      || numbers.some((item) => typeof item !== "number" || !Number.isFinite(item)
        || item <= 0 || item > 50)
      || (numbers[1] as number) < (numbers[0] as number)
      || (numbers[2] as number) < (numbers[1] as number)) {
    throw new Error("E1_BUNDLE_DISCOUNT_CONTRACT_INVALID");
  }
  return {
    domain: "E1",
    version: row.version as number,
    twoItemsPct: numbers[0] as number,
    threeItemsPct: numbers[1] as number,
    fourPlusItemsPct: numbers[2] as number,
    source: "nx_config_item",
  };
}

export async function updateE1BundleDiscount(
  input: Pick<E1BundleDiscount, "twoItemsPct" | "threeItemsPct" | "fourPlusItemsPct" | "version">,
  reason: string,
  operator: string,
) {
  const raw = await e1Request<unknown>("/bundle-discount", {
    method: "PUT",
    body: JSON.stringify({
      twoItemsPct: input.twoItemsPct,
      threeItemsPct: input.threeItemsPct,
      fourPlusItemsPct: input.fourPlusItemsPct,
      expectedVersion: input.version,
      reason,
      operator,
    }),
    idempotencyPrefix: "e1-bundle-discount",
  });
  return parseE1BundleDiscount(raw);
}

function fromSkuWriteResponse(sku: BackendSku): OpsSku {
  const invalidFields = [...e1SkuQuotaInvalidFields(sku), ...e1SkuDisplayControlInvalidFields(sku, false)];
  if (sku.taglineTranslations != null && !isSkuTaglineTranslations(sku.taglineTranslations)) invalidFields.push("taglineTranslations");
  if (invalidFields.length) throw new Error(`E1_SKU_RESPONSE_INVALID:${invalidFields.join(",")}`);
  return fromSku(sku);
}

export async function saveE1Sku(sku: OpsSku, previousSkuId: string | undefined, reason: string, operator: string, displayControlsSupported = false, createRequestId?: string) {
  const payload = toSkuPayload(sku, reason, operator, displayControlsSupported);
  if (!previousSkuId && !createRequestId) throw new Error("E1_CREATE_REQUEST_ID_REQUIRED");
  const saved = previousSkuId
    ? await e1Request<BackendSku>(`/skus/${encodeURIComponent(previousSkuId)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
        headers: sku.updatedAt ? { "X-Product-Revision": sku.updatedAt } : undefined,
        idempotencyPrefix: "e1-sku-save",
      })
    : await e1Request<BackendSku>("/skus", {
        method: "POST",
        body: JSON.stringify({ ...payload, skuId: undefined, createRequestId }),
        createRequestId,
        idempotencyPrefix: "e1-sku-create",
      });
  if (typeof saved?.skuId !== "string" || !saved.skuId.trim()) throw new Error("E1_SKU_RESPONSE_INVALID:skuId");
  return fromSkuWriteResponse(saved);
}

export async function updateE1SkuStatus(
  skuId: string, expectedUpdatedAt: string, status: string, reason: string, operator: string,
) {
  const saved = await e1Request<BackendSku>(`/skus/${encodeURIComponent(skuId)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status, reason, operator }),
    headers: { "X-Product-Revision": expectedUpdatedAt },
    idempotencyPrefix: "e1-sku-status",
  });
  return fromSkuWriteResponse(saved);
}

export async function deleteE1Sku(skuId: string, expectedUpdatedAt: string, reason: string, operator: string) {
  await e1Request<{ deleted: boolean }>(`/skus/${encodeURIComponent(skuId)}`, {
    method: "DELETE",
    body: JSON.stringify({ status: "off", reason, operator }),
    headers: { "X-Product-Revision": expectedUpdatedAt },
    idempotencyPrefix: "e1-sku-delete",
  });
}

export async function updateE1GenerationGate(key: string, value: string, reason: string, operator: string) {
  return e1Request<E1GenerationGateData>("/generation-gates", {
    method: "PATCH",
    body: JSON.stringify({ key, value, reason, operator }),
    idempotencyPrefix: "e1-generation-gate",
  });
}

export async function createE1GenerationGate(input: E1GenerationGateInput, reason: string, operator: string) {
  return e1Request<E1GenerationGateData>("/generation-gates", {
    method: "POST",
    body: JSON.stringify({ ...input, reason, operator }),
    idempotencyPrefix: "e1-generation-gate-create",
  });
}

export async function patchE1GenerationGate(skuId: string, input: E1GenerationGateInput, reason: string, operator: string) {
  return e1Request<E1GenerationGateData>(`/generation-gates/${encodeURIComponent(skuId)}`, {
    method: "PATCH",
    body: JSON.stringify({ ...input, reason, operator }),
    idempotencyPrefix: "e1-generation-gate-update",
  });
}

export async function archiveE1GenerationGate(skuId: string, reason: string, operator: string) {
  return e1Request<E1GenerationGateData>(`/generation-gates/${encodeURIComponent(skuId)}`, {
    method: "DELETE",
    body: JSON.stringify({ reason, operator }),
    idempotencyPrefix: "e1-generation-gate-archive",
  });
}

export async function createE1Phase(input: E1PhaseInput, reason: string, operator: string) {
  return e1Request<E1GenerationGateData>("/phases", {
    method: "POST",
    body: JSON.stringify({ ...input, reason, operator }),
    idempotencyPrefix: "e1-phase-create",
  });
}

export async function patchE1Phase(phaseId: string, input: E1PhaseInput, reason: string, operator: string) {
  return e1Request<E1GenerationGateData>(`/phases/${encodeURIComponent(phaseId)}`, {
    method: "PATCH",
    body: JSON.stringify({ ...input, reason, operator }),
    idempotencyPrefix: "e1-phase-update",
  });
}

export async function archiveE1Phase(phaseId: string, reason: string, operator: string) {
  return e1Request<E1GenerationGateData>(`/phases/${encodeURIComponent(phaseId)}`, {
    method: "DELETE",
    body: JSON.stringify({ reason, operator }),
    idempotencyPrefix: "e1-phase-archive",
  });
}
