import type { ComputeTaskConfig } from "./e2-compute-config";
import type { SkuTaglineTranslations } from "./e1-product-copy";

export interface TaskSimulation {
  durationMinutes: number;
  durationSeconds?: number;
  baseReward: number | string;
  asset: "USDT" | "UVT";
  enabled: boolean;
  version: number;
  effectiveAt?: string;
}

export interface OpsTask extends ComputeTaskConfig {
  simulation?: TaskSimulation | null;
  id: string;
  n: string;
  price: number;
  unit: string;
  req: string;
  sat: number | null;
  status: "active" | "paused" | "inactive";
  taskClass?: string;
  model?: string;
  minReward?: number;
  maxReward?: number;
  minVRAM?: string;
  killInit?: string;
}

export interface PurchaseGate {
  rankMin?: number;
  activeDirectMin?: number;
  teamComputePointsMin?: number;
  mode: "all" | "either";
  quotaCap?: number;
  quotaSold?: number;
  /** Legacy `month` is retained only so old backend rows can be shown as HOLD. */
  quotaPeriod?: "month" | "lifetime";
  enforce: boolean;
}

export interface OpsSku {
  // Read-only quota counts. Null without a quota; absent on older servers.
  purchaseQuotaHeld?: number | null;
  purchaseQuotaRemaining?: number | null;
  seriesCode?: string | null;
  catalogSeriesCode?: string;
  catalogSeriesName?: string;
  readonly seriesLocked?: boolean;
  allowedPoolCodes?: string[];
  productTaskPolicyVersion?: number;
  productTaskPolicyEffectiveAt?: string;
  name: string;
  id: string;
  tier?: string;
  tagline?: string;
  taglineTranslations?: SkuTaglineTranslations;
  badge?: string;
  gpu?: string;
  specDocumentTitle?: string;
  specDocumentUrl?: string;
  vram?: string;
  hashRate?: string;
  power?: string;
  datacenter?: string;
  uptime?: string;
  warranty?: string;
  phoneDailyEarn?: number;
  phoneDailyEarnNEX?: number;
  price: number;
  /** 每件算力点：计入团队等级与配额，下单时记入订单。 */
  computePoints?: number;
  dailyEarn: number;
  dailyEarnNEX: number | null;
  monthlyTargetUsdt?: number;
  monthlyTargetBandPct?: number;
  /** Explicit write intent; absence of the target fields preserves the approved target. */
  clearMonthlyTarget?: boolean;
  derivedDailyEarnUsdt?: number;
  derivedShareYieldMinPct?: number;
  derivedShareYieldMaxPct?: number;
  shareYieldMin?: number;
  shareYieldMax?: number;
  baseRate?: string;
  sold?: number;
  displaySoldBase?: number;
  liveActivityVisible?: boolean;
  storeSortOrder?: number;
  /** 服务端已有商品属性；编辑表单不开放修改，但全量保存须保留。 */
  rating?: number;
  reviews?: number;
  /** 服务端权威商品形态；仅用于展示/约束，不能由库存模式反推。 */
  productType?: "SERVER" | "DEVICE" | "SHARE";
  /** FINITE 扣减实际库存；UNLIMITED 不扣库存且仅允许 SHARE。 */
  inventoryMode?: "FINITE" | "UNLIMITED";
  stock?: string | number;
  /** E1-owned opt-in; only marked physical products may be selected by H2. */
  trialEligible?: boolean;
  /** 服务端发布门结论:true 表示该行不会进入 App 用户目录(测试标识或无有效收益)。 */
  publishBlocked?: boolean;
  publishBlockReason?: "PRODUCT_TEST_IDENTIFIER" | "PRODUCT_NO_EFFECTIVE_EARNINGS";
  aiImageGenPerMin?: number;
  aiLlmTokensPerSec?: number;
  aiVideoMinPerHour?: number;
  aiFineTuneMins?: number;
  aiUnlocks?: string;
  features?: string[];
  generation?: number;
  lifecycle?: string;
  supersededBy?: string;
  tradeinDiscount?: number;
  unlock: string;
  purchaseGate?: PurchaseGate;
  imageAssetId?: string;
  imageObjectKey?: string;
  imagePreviewUrl?: string;
  tag: string;
  status: string;
  updatedAt?: string;
}

export interface OpsVoucher {
  id: string;
  name: string;
  type: "fixed" | "percent";
  amountUSD?: number;
  percent?: number;
  minPurchaseUSD?: number;
  maxDiscountUSD?: number;
  applicableSkus: string[];
  audience: "new" | "all";
  startAt: number;
  endAt: number;
  claimSurfaces: string[];
  popupEnabled: boolean;
  stackWithTrial: boolean;
  stackWithOthers: boolean;
  splittable: boolean;
  status: "active" | "paused";
}

export type VRankRewardType = "usdt" | "uvt" | "voucher" | "sku" | "custom";

export interface OpsVRankRewardItem {
  id: string;
  type: VRankRewardType;
  amount?: number;
  /** Exact server amount used by the F1 reward editor and policy comparison. */
  amountText?: string;
  voucherId?: string;
  skuId?: string;
  custom?: string;
}

export type VRankRewardMap = Record<string, OpsVRankRewardItem[]>;

export interface OpsNova {
  key: string;
  name: string;
  tick: string;
  cd: string;
  ctr: number;
  on: boolean;
}

export type CredMethod = "invite" | "sso" | "temp";

export interface OpsAccount {
  id: string;
  acct: string;
  name: string;
  role: string;
  status: string;
  tfa: boolean;
  cred: CredMethod;
}

export interface OpsAuditEntry {
  id: string;
  ts: number;
  actor: string;
  action: string;
  target?: string;
  before?: string;
  after?: string;
  reason?: string;
}
