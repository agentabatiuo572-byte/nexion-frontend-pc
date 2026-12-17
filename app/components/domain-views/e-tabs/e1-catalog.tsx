"use client";
import { Activity, Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Archive, Ban, Boxes, CheckCircle2, CircleDot, Clock3, FastForward, FileText, ImageIcon, PackageCheck, PackagePlus, PackageX, ShieldAlert, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { AdminIdentityInline, BlockState, Button, Cell, Conclusion, ConfigList, ConfigRow, Decision, Drawer, Explain, Facts, Fact, FilterBar, Fold, IconButton, Input, JudgmentPoints, LevelStrip, ListBand, MoreMenu, Notice, Panel, RatioBar, ScaleBar, Segments, Select, StageLine, StatusTag, Table, Th, Tr, Td } from "@/app/components/rd";
import { nexGridBrandText, datacenterNameText } from "@/lib/admin/brand-copy";
import { SKU_BADGE_OPTIONS, SKU_TAGLINE_LABELS, skuBadgeKind, skuBadgeReviewText } from "@/lib/admin/e1-product-copy";
import { operatorSkuTier } from "@/lib/admin/e-operator-display";
import { supportsDeviceMonthlyTarget, skuSeriesText } from "@/lib/admin/device-monthly-target";
import { readE1Preview } from "@/lib/admin/e1-client";
import { usePageRead } from "../use-page-read";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import type { E1GenerationRelease, E1Phase } from "@/lib/admin/e1-client";
import type { OpsSku } from "@/lib/admin/platform-types";
import type { CatalogSource } from "./e1-catalog-read";
import type { EViewCtx, McSpec } from "./types";
import { E1_CURRENT_PHASE_UNVERIFIED, type e1CurrentPhase, e1GateReadiness, e1SkuOpening, gateRemaining, releaseMonthPresentation, resolveE1PhaseId } from "./data";
import { E1_LEVELS, E1_SKU_FIELDS, e1Number, e1Amount, e1Precision, e1TargetPrecision, e1Multiply, e1Range, e1Value } from "./e1-state";

export const E1_MISSING_SERIES_REASON = "未设所属系列，编辑时先选系列";

export type E1CatalogContext = Pick<EViewCtx, "skus" | "canWriteE1" | "e1InvalidSkus" | "e1Loading" | "e1Error" | "e1Gates" | "e1BundleDiscount" | "openSku" | "delSku" | "openActionConfirm" | "toast" | "pE"> & {
  refreshE1: (source: CatalogSource) => Promise<unknown>;
  catalogIncomplete: boolean;
  e1InitialLoading: boolean;
  skuReadbackPending: (id: string) => boolean;
  currentPhase: ReturnType<typeof e1CurrentPhase>;
  earlyReady: boolean; earlyLoading: boolean; earlyError: string | null;
  gatesLoading: boolean; gatesError: string | null; discountLoading: boolean; discountError: string | null;
  writeBlockedReason: (input: Pick<McSpec, "op" | "status" | "target" | "phaseId" | "generationGateId" | "generationGate">, values?: Record<string, string>) => string | undefined;
  pendingProposal: (id: string) => { id: string; readError?: string } | undefined; openPending: (id: string) => void; readPending: (id: string) => void;
  forceUnlock: boolean; forceLock: boolean; locked: (type: string, id: string) => boolean;
};

/** 商品目录重读到之后焦点落在这块卡片墙上，不落到整页外框（BUG-710）。 */
const E1_CATALOG_GRID = { get current() { return document.querySelector<HTMLElement>(".e1-catalog-groups"); } };

/** 商品墙按商城状态上下分组：在售在上，草稿居中，已下架在下（后端只有这三种状态）。没有商品的组不显示。 */
const E1_STATUS_GROUPS = [
  { status: "on", title: "在售", icon: PackageCheck, tone: "ok" },
  { status: "pending", title: "草稿", icon: PackagePlus, tone: "neutral" },
  { status: "off", title: "已下架", icon: Archive, tone: "done" },
] as const;

/** 后端时间按业务时区写到分钟（TX-25），时区跟在后面写一次。 */
const zonedTime = (value?: string | null) => value ? `${formatBusinessTimeCompact(value, "—")}（${businessZone().label}）` : "—";

function SkuMediaThumb({ sku }: { sku: OpsSku }) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const generation = useRef(0);
  const preview = usePageRead();
  const placeholder = useRef<HTMLDivElement>(null);
  const refresh = useCallback(async () => {
    if (!sku.imageAssetId) return;
    const id = ++generation.current;
    setLoading(true);
    try {
      const asset = await readE1Preview(sku.imageAssetId, preview.start());
      if (id !== generation.current) return;
      if (!asset.previewUrl) throw new Error("MEDIA_PREVIEW_URL_MISSING");
      setSrc(asset.previewUrl); setFailed(false);
    } catch {
      if (id === generation.current) { setSrc(""); setFailed(true); }
    } finally { if (id === generation.current) setLoading(false); }
  }, [sku.imageAssetId, preview]);
  useEffect(() => {
    const target = placeholder.current, initial = generation.current;
    let observer: IntersectionObserver | undefined;
    if (target && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          observer?.disconnect();
          if (generation.current === initial) void refresh();
        }
      });
      observer.observe(target);
    } else void refresh();
    return () => { observer?.disconnect(); generation.current++; preview.cancel(); };
  }, [refresh, preview]);
  if (!sku.imageAssetId) return <div className="e1-media-placeholder" role="img" aria-label="暂无媒体" title="暂无媒体"><Boxes size={28} aria-hidden /></div>;
  if (!src || failed) return <div ref={placeholder} className="e1-media-placeholder" title={failed ? "图片已保存，预览暂时显示不了" : undefined}><IconButton loading={loading} aria-label={loading ? "正在加载…" : "重新加载图片"} aria-description={failed ? "图片已保存，预览暂时显示不了" : undefined} onClick={() => void refresh()}><ImageIcon size={24} aria-hidden /></IconButton></div>;
  return /\.(mp4|webm|mov)(?:$|\?)/i.test(sku.imageObjectKey || "")
    ? <video src={src} controls muted playsInline preload="metadata" onError={() => { setFailed(true); setSrc(""); }} />
    : <img src={src} alt="" loading="lazy" onError={() => { setFailed(true); setSrc(""); }} />;
}

export function E1Amount({ value, precision, unit }: { value: number | string | null | undefined; precision?: number; unit?: string }) {
  const raw = value == null || value === "" ? "—" : String(value);
  return <span className="e1-decimal" title={`${raw}${unit ? ` ${unit}` : ""}`} aria-label={`${raw}${unit ? ` ${unit}` : ""}`}>{e1Amount(value)}{unit && ` ${unit}`}</span>;
}

/** clip：放在表格 Cell 里时给省略的那段加 rd-cell-clip，Cell 量到截断才给键盘入口和全文气泡（ST-04）。 */
function E1MiddleText({ text, tail = 8, clip }: { text: string; tail?: number; clip?: boolean }) {
  return <span className="e1-middle-text" title={clip ? undefined : text}><span className={clip ? "rd-cell-clip" : undefined}>{text.slice(0, -tail)}</span><span>{text.slice(-tail)}</span></span>;
}

export function E1TargetRange({ sku, label }: { sku: OpsSku; label?: ReactNode }) {
  if (sku.monthlyTargetUsdt == null) return <><div className="e1-value-line">{label}<span className="e1-muted">未配置</span></div></>;
  const target = sku.monthlyTargetUsdt, band = sku.monthlyTargetBandPct;
  if (band == null) return <><div className="e1-value-line">{label}<strong><E1Amount value={target} /> <small>USDT/月</small></strong></div><span className="e1-muted">— · 波动未读取</span></>;
  const range = e1Range(target, band);
  const places = e1Precision([target, range.low, range.high]);
  const bandPlaces = e1Precision([band], 0);
  return <>
    <div className="e1-value-line">{label}<strong><E1Amount value={target} precision={places} /> <small>USDT/月</small></strong></div>
    <ScaleBar label="月收益目标范围" valueText={`目标 ${e1Amount(target)} USDT/月，范围 ${e1Amount(range.low)} 至 ${e1Amount(range.high)} USDT/月，允许波动 ±${e1Number(band)}%`} min={Number(e1Multiply(target, "0.5"))} max={Number(e1Multiply(target, "1.5"))} range={{ low: Number(range.low), high: Number(range.high) }} target={target} tone="role-4" />
    <div className="e1-range-labels"><span><E1Amount value={range.low} precision={places} /> — <E1Amount value={range.high} precision={places} /></span><span>±<E1Amount value={band} precision={bandPlaces} />%</span></div>
  </>;
}

/** 行数据校验报出的字段，换成运营看得懂的名字；契约里的键不变。 */
const E1_FIELD_LABELS: Record<string, string> = {
  sku: "整行资料", skuId: "商品编号", name: "商品名称", price: "售价", status: "上架状态", productType: "商品类型",
  inventoryMode: "库存方式", "inventoryMode.stock": "库存方式和库存数", stock: "库存", tier: "档位", tagline: "英文标语", taglineTranslations: "标语译文", badge: "营销角标",
  gpu: "GPU", vram: "显存", hashRate: "算力", power: "功耗", datacenter: "托管机房", uptime: "在线率", warranty: "保修",
  specDocumentTitle: "规格书标题", specDocumentUrl: "规格书链接", baseRate: "收益说明", aiUnlocks: "AI 解锁项", lifecycle: "生命周期",
  unlockPhase: "开放阶段", imageAssetId: "产品图", imageObjectKey: "产品图", imagePreviewUrl: "产品图", tag: "标签",
  dailyEarn: "每日收益（USDT）", dailyEarnNex: "每日收益（UVT）", phoneDailyEarn: "手机每日收益（USDT）", phoneDailyEarnNex: "手机每日收益（UVT）",
  shareYieldMin: "份额收益率下限", shareYieldMax: "份额收益率上限", sold: "已售数量",
  displaySoldBase: "展示基础销量", liveActivityVisible: "显示购买动态", storeSortOrder: "商城排序",
  aiImageGenPerMin: "图片生成速度", aiLlmTokensPerSec: "文本生成速度", aiVideoMinPerHour: "视频生成速度", aiFineTuneMins: "微调时长",
  monthlyTargetUsdt: "月收益目标", monthlyTargetBandPct: "月收益允许波动", derivedDailyEarnUsdt: "推算日收益",
  derivedShareYieldMinPct: "推算份额收益率下限", derivedShareYieldMaxPct: "推算份额收益率上限", allowedPoolCodes: "任务等级",
  features: "特性清单", purchaseGate: "购买条件", trialEligible: "免费试用设置", publishBlocked: "上架受阻状态", publishBlockReason: "上架受阻原因",
};

/** 所属系列：只显示名称；没有系列写「未设系列」，不按编号推导。锁定时问号里说明为什么不能改。 */
function E1SeriesValue({ sku }: { sku: OpsSku }) {
  return <>{sku.catalogSeriesName ?? skuSeriesText(sku.seriesCode)}{sku.seriesLocked === true && <> · 已锁定<Explain label="所属系列为什么锁定" content="这件商品已有订单或已发出设备，系列不能再改。其他资料可以照常修改。" /></>}</>;
}
/** 剩余配额：有上限才有；服务端给了就用服务端的，旧后端按 上限 − 已售 算。 */
function e1QuotaLeft(sku: OpsSku): number | null {
  const gate = sku.purchaseGate;
  return gate?.quotaCap == null ? null : sku.purchaseQuotaRemaining ?? gateRemaining(gate, sku.purchaseQuotaHeld ?? 0);
}

/** 配额挡不挡购买，按后台的判断顺序：按月统计（旧配置）先挡，不看是否生效和余量；然后才看是否生效、配额用完没有。卡片、抽屉首屏、折叠摘要和展开都用它。 */
function e1QuotaBlock(sku: OpsSku): "month" | "used-up" | null {
  const gate = sku.purchaseGate;
  if (!gate) return null;
  if (gate.quotaPeriod === "month") return "month";
  return gate.enforce && e1QuotaLeft(sku) === 0 ? "used-up" : null;
}

/** 首屏那一行「剩余配额」：按月统计已停用时写现在不能买；配额不生效时不写。 */
function e1QuotaLeftValue(sku: OpsSku) {
  const gate = sku.purchaseGate, left = e1QuotaLeft(sku), block = e1QuotaBlock(sku);
  if (block === "month") return <span className="e1-card-warning">按月统计已停用，现在不能购买</span>;
  if (!gate || left == null || !gate.enforce) return null;
  return <>{e1Number(left)} 件{block === "used-up" && <>{" "}<StatusTag tone="warn" icon={PackageX}>配额用完</StatusTag></>}</>;
}

/** 「库存与购买条件」折叠的结论：有没有条件、配额还能不能卖、免费试用设置能不能选。 */
function e1GateSummary(sku: OpsSku) {
  const gate = sku.purchaseGate, trial = sku.trialEligible ? "免费试用设置可选" : "免费试用设置不可选";
  const block = e1QuotaBlock(sku);
  if (!gate) return `无购买条件或配额 · ${trial}`;
  if (block === "month") return `按月配额已停用 · ${trial}`;
  if (!gate.enforce) return `购买条件不生效 · ${trial}`;
  return [gate.rankMin || gate.activeDirectMin || gate.teamComputePointsMin ? "有用户条件" : "无用户条件", e1QuotaLeft(sku) == null ? "不限量" : block === "used-up" ? "配额用完" : "有销售配额", trial].join(" · ");
}

/** hideLeft：抽屉首屏已写了剩余配额，折叠里不再写一遍；独立的购买条件弹层照常写。按月统计已停用时买不了，不写剩余配额。 */
function E1PurchaseConditions({ sku, hideLeft = false }: { sku: OpsSku; hideLeft?: boolean }) {
  const gate = sku.purchaseGate;
  if (!gate) return <p>无用户购买条件或销售配额</p>;
  const left = e1QuotaLeft(sku), held = sku.purchaseQuotaHeld ?? 0;
  return <Facts>
    {left != null && !hideLeft && e1QuotaBlock(sku) !== "month" && <Fact k="剩余配额" tone={e1QuotaBlock(sku) === "used-up" ? "warn" : undefined}>{e1Number(left)} 件</Fact>}
    {!!gate.rankMin && <Fact k="最低会员等级">V{gate.rankMin}</Fact>}
    {!!gate.activeDirectMin && <Fact k="活跃直接邀请人数">至少 {e1Number(gate.activeDirectMin)} 人</Fact>}
    {!!gate.teamComputePointsMin && <Fact k="团队算力点">至少 {e1Number(gate.teamComputePointsMin)} 点</Fact>}
    <Fact k="条件关系">{gate.mode === "either" ? "任一满足" : "全部满足"}</Fact>
    <Fact k="销售配额上限">{gate.quotaCap == null ? "不限量" : `${e1Number(gate.quotaCap)} 件`}</Fact>
    {gate.quotaCap != null && <><Fact k="配额已售">{e1Number(gate.quotaSold)} 件<Explain label="配额已售和累计销量的区别" content="配额已售是计入这组配额的件数，不含待付款；库存里的累计销量是这件商品一共卖出的件数，两个数可能不同。" /></Fact>{held > 0 && <Fact k="待付款">{e1Number(held)} 件</Fact>}<Fact k="统计周期">{gate.quotaPeriod === "month" ? "按月统计（已停用）" : "不分周期（累计）"}</Fact></>}
    <Fact k="是否生效" tone={gate.quotaPeriod === "month" ? "warn" : undefined}>{gate.quotaPeriod === "month" ? "现在不能购买：按月统计已停用，须改为累计并获批" : gate.enforce ? "生效" : "不生效，不检查用户条件和配额；库存另算"}</Fact>
  </Facts>;
}

export function E1Catalog({ ctx, detailId, onDetailChange: setDetailId }: { ctx: E1CatalogContext; detailId: string | null; onDetailChange: (id: string | null) => void }) {
  const { skus } = ctx;
  const canWrite = ctx.canWriteE1;
  const writeBlock = ctx.writeBlockedReason;
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [tier, setTier] = useState("all");
  const [scope, setScope] = useState("all");
  const [queryReady, setQueryReady] = useState(false);
  const [paramNote, setParamNote] = useState("");
  const [skuLink, setSkuLink] = useState("");
  const [planOpen, setPlanOpen] = useState(false);
  const [planView, setPlanView] = useState("plan");
  const [planSku, setPlanSku] = useState("");
  const detail = skus.find(sku => sku.id === detailId);
  const detailLoading = (!detail && ctx.e1Loading) || (detailId !== null && ctx.skuReadbackPending(detailId));
  const openDetail = (id: string) => { setDetailId(id); ctx.readPending(id); };
  const [menuAction, setMenuAction] = useState<(() => void) | null>(null);
  useEffect(() => {
    if (!menuAction) return;
    // Let the menu restore its trigger before a drawer or confirmation takes focus.
    const timer = window.setTimeout(() => { menuAction(); setMenuAction(null); }, 0);
    return () => window.clearTimeout(timer);
  }, [menuAction]);
  const afterMenu = (action: () => void) => setMenuAction(() => action);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search), requested = p.get("sku")?.trim();
    const statuses = ["all", "on", "pending", "off"], tiers = ["all", "Entry", "Pro", "Flagship", "Share"], views = ["all", "blocked", "unknown", "legacy", "unconfigured", "on", "pending", "off"];
    if (requested) { setQuery(requested); setSkuLink(requested); }
    else {
      setQuery(p.get("q") ?? "");
      setStatus(statuses.includes(p.get("status") ?? "all") ? p.get("status") ?? "all" : "all");
      setTier(tiers.includes(p.get("tier") ?? "all") ? p.get("tier") ?? "all" : "all");
      setScope(views.includes(p.get("view") ?? "all") ? p.get("view") ?? "all" : "all");
      if (!statuses.includes(p.get("status") ?? "all") || !tiers.includes(p.get("tier") ?? "all") || !views.includes(p.get("view") ?? "all")) setParamNote("无效筛选已恢复为默认值");
    }
    setQueryReady(true);
  }, []);
  useEffect(() => {
    if (!queryReady) return;
    const p = new URLSearchParams(window.location.search);
    for (const [key, value] of [["q", query], ["status", status], ["tier", tier], ["view", scope]]) { if (!value || value === "all") p.delete(key); else p.set(key, value); }
    if (skuLink && query !== skuLink) { p.delete("sku"); setSkuLink(""); }
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${p.size ? `?${p}` : ""}`);
  }, [query, status, tier, scope, queryReady, skuLink]);
  const clear = () => { setQuery(""); setStatus("all"); setTier("all"); setScope("all"); setParamNote(""); };
  const hasUnsupportedSeries = (s: OpsSku) => !supportsDeviceMonthlyTarget(s.seriesCode);
  const filtered = useMemo(() => skus.filter(s => {
    // 预设角标存的是英文固定值，卡片上写类型名：搜类型名（热销、旗舰…）也要找得到，原文照旧能搜。
    const badgeKind = skuBadgeKind(s.badge);
    const badgeLabel = badgeKind === "none" || badgeKind === "custom" ? undefined : SKU_BADGE_OPTIONS.find(option => option.value === badgeKind)?.label;
    const haystack = [s.id, s.name, s.tagline, s.badge, badgeLabel, s.gpu, s.vram, s.datacenter].filter(Boolean).join(" ").toLowerCase();
    return (!query.trim() || haystack.includes(query.trim().toLowerCase())) && (status === "all" || s.status === status) && (tier === "all" || s.tier === tier)
      && (scope === "all" || scope === "blocked" && s.publishBlocked === true || scope === "unknown" && s.publishBlocked === undefined || scope === "legacy" && hasUnsupportedSeries(s) || scope === "unconfigured" && s.status === "on" && s.allowedPoolCodes?.length === 0 || ["on", "pending", "off"].includes(scope) && s.status === scope && s.publishBlocked === false);
  }), [skus, query, status, tier, scope]);
  const phaseOrder = ctx.e1Gates?.phaseOrder ?? [], phases = ctx.e1Gates?.phases ?? [], releases = ctx.e1Gates?.releases ?? [];
  const platformMonth = ctx.e1Gates?.platformMonth ?? 0;
  const { phaseId: phaseCur, operatingPhase, mismatch: phaseMismatch } = ctx.currentPhase;
  const phaseLabel = (id: string) => nexGridBrandText(phases.find(p => p.p === resolveE1PhaseId(phases, id))?.label || id || "未配置");
  const phaseOptions = phaseOrder;
  const gateSkuOptions = skus.filter(s => !releases.some(g => g.id === s.id)).map(s => s.id);
  const gateReadiness = (g: E1GenerationRelease) => e1GateReadiness({ release: g, phaseOrder, phases, sku: skus.find(s => s.id === g.id), currentPhase: phaseCur, platformMonth });
  const revealPlan = (skuId?: string) => { setPlanView("plan"); setPlanSku(skuId ?? ""); setPlanOpen(true); window.requestAnimationFrame(() => document.getElementById("e1-open-plan")?.scrollIntoView({ block: "start" })); };
  const genShift = (g: E1GenerationRelease) => ctx.openActionConfirm({ briefKind: "config", name: `调整开放偏移 · ${g.name}`, op: "param", generationGateId: g.id, paramKey: `E.gen.${g.id}.phaseOffset`, facts: <Facts><Fact k="商品">{g.name}</Fact><Fact k="计划开放">第 {g.releaseMonth} 个月</Fact><Fact k="当前有效开放">第 {g.releaseMonth + (g.phaseOffset ?? 0)} 个月</Fact></Facts>, edit: { kind: "number", current: String(g.phaseOffset ?? 0), unit: "个月", min: -12, max: 12, step: 1, disallowCurrent: true, hint: "-12～12 的整数；填写新的绝对偏移", preview: (v) => `新有效开放月：第 ${g.releaseMonth + Number(v ?? g.phaseOffset ?? 0)} 个月` }, detail: "批准后按新的绝对偏移判断开放月份。", amplify: false });
  const genForceUnlock = (g: E1GenerationRelease) => {
    const state = gateReadiness(g);
    if (!state.declaredPhase) { ctx.toast(`不能开放：${(g.name)} 没有设置开放阶段，请先检查商品设置`); return; }
    if (state.phaseConflict) { ctx.toast(`不能开放：${(g.name)} 的开放阶段是${phaseLabel(state.declaredPhase)}，和上架条件里的${phaseLabel(g.phase)}不一致，请先改成一致`); return; }
    if (!state.eligibilityReady) { ctx.toast(`不能开放：${(g.name)} 还没补设备资格`); return; }
    if (!state.phaseReached) { ctx.toast(`不能开放：${(g.name)} 要到 ${phaseLabel(g.phase)} 才能开放`); return; }
    ctx.openActionConfirm({ briefKind: "record",
      name: `强制提前开放 · ${(g.name)}`,
      op: "generation-gate-force",
      generationGateId: g.id,
      generationGate: { forceUnlock: true },
      amplify: true,
      facts: <Facts><Fact k="商品">{g.name}</Fact><Fact k="已到达阶段">{phaseLabel(g.phase)}</Fact><Fact k="设备资格">已补齐</Fact><Fact k="当前运营月">第 {platformMonth} 个月</Fact><Fact k="有效开放月">第 {state.effectiveMonth} 个月</Fact><Fact k="仍差运营月数">{Math.max(0, state.effectiveMonth - platformMonth)} 个月</Fact></Facts>,
      detail: `只跳过运营月数；阶段和设备资格仍须满足。`,
    });
  };
  const genForceLock = (g: E1GenerationRelease) =>
    ctx.openActionConfirm({ briefKind: "record",
      name: `撤销强制提前开放 · ${(g.name)}`,
      op: "generation-gate-force",
      generationGateId: g.id,
      generationGate: { forceUnlock: false },
      amplify: false,
      facts: <Facts><Fact k="商品">{g.name}</Fact><Fact k="强制状态">已强制提前开放 → 撤销强制</Fact><Fact k="当前运营月">第 {platformMonth} 个月</Fact><Fact k="有效开放月">第 {g.releaseMonth + (g.phaseOffset ?? 0)} 个月</Fact></Facts>,
      detail: `阶段、资格、月数满足时，撤销强制仍保持开放。`,
    });
  const openPhaseEditor = (ph?: E1Phase) => {
    const nextSort = phases.reduce((max, item) => Math.max(max, item.sortOrder ?? 0), 0) + 10;
    ctx.openActionConfirm({ briefKind: "config",
      name: ph ? `编辑阶段 · ${phaseLabel(ph.p)}` : "新增阶段",
      op: "phase-save",
      phaseId: ph?.p,
      businessForm: {
        kind: "multi-field", requireAnyChange: !!ph,
        fields: [
          { key: "label", label: "阶段名称", current: ph?.label ?? "", required: true, explain: "阶段的运营显示名称；修改不会推进当前阶段。" },
          { key: "meta", label: "门槛说明", current: ph?.meta ?? "", required: false, explain: "该阶段的说明资料，批准后目录读取。" },
          { key: "skus", label: "商品标签", current: ph?.skus ?? "", required: false, explain: "阶段旁的商品文字标签，不决定真实商品资格。" },
          { key: "sortOrder", label: "排序", current: String(ph?.sortOrder ?? Math.min(9999, nextSort)), inputKind: "number", min: 0, max: 9999, step: 1, required: true },
          { key: "status", label: "状态", current: ph?.status ?? "active", inputKind: "select", options: ["active", "archived"], optionLabels: { active: "启用", archived: "已归档" } },
        ],
      },
      detail: ph
        ? "修改阶段名称、门槛说明、商品标签和排序。"
        : "新增阶段。商品的开放阶段和上架条件都从这里选。",
      amplify: false,
    });
  };
  const archivePhase = (ph: E1Phase) =>
    ctx.openActionConfirm({ briefKind: "config",
      name: `删除阶段 · ${phaseLabel(ph.p)}`,
      op: "phase-archive",
      phaseId: ph.p,
      businessForm: {
        kind: "destructive-reason",
        target: phaseLabel(ph.p),
        impact: "如果当前阶段、商品或上架条件还在用这个阶段，将无法删除。",
      },
      detail: "删除前请先把相关商品和上架条件改到其他阶段。",
      amplify: false,
    });
  // FEAT-DEV02b 置换侧抢先购(上架参数配置项,默认关):多字段弹窗,双 select 可枚举不手输。
  const earlyEnabled = ctx.pE("E.release.earlyAccess.enabled");
  const earlyLead = ctx.pE("E.release.earlyAccess.leadDays");
  const earlyAccessBlocked = ctx.locked("device_release_early_access", "trade-in")
    ? "此对象有待审批或待核对的操作" : writeBlock({ op: "early-access" });
  const adjEarlyAccess = () => {
    if (earlyAccessBlocked) return;
    ctx.openActionConfirm({ briefKind: "config",
      name: "调整升级置换抢先购", op: "early-access", amplify: false,
      businessForm: {
        kind: "multi-field", title: "升级置换抢先购",
        hint: "开启后，用旧设备换新的用户可以在新机正式上架前提前购买；普通购买不受影响。默认关闭。",
        fields: [
          { key: "enabled", label: "开关", current: earlyEnabled, inputKind: "select", options: ["关", "开"] },
          { key: "leadDays", label: "提前天数", current: earlyLead, inputKind: "select", options: ["7", "14", "30", "60", "90"] },
        ],
      },
      paramKeys: [
        { key: "enabled", paramKey: "E.release.earlyAccess.enabled" },
        { key: "leadDays", paramKey: "E.release.earlyAccess.leadDays" },
      ],
      detail: "开启后可提前换购；关闭后等待正式上架。",
    });
  };

  const openGateEditor = (g?: E1GenerationRelease) => {
    if (phaseOptions.length === 0) {
      ctx.toast("请先配置阶段");
      return;
    }
    if (!g && gateSkuOptions.length === 0) {
      ctx.toast("所有商品都已设置上架条件");
      return;
    }
    const gatePhaseOptions = g?.phase && !phaseOptions.includes(g.phase) ? [g.phase, ...phaseOptions] : phaseOptions;
    const gatePhaseLabels = Object.fromEntries(gatePhaseOptions.map((phaseId) => [phaseId, phaseLabel(phaseId)]));
    const mustChoosePhase = !g && !phaseCur;
    const skuId = g?.id ?? gateSkuOptions[0];
    const phase = mustChoosePhase ? "" : (g?.phase ?? phaseCur) || gatePhaseOptions[0];
    const canChangeForce = g?.forceUnlock ? ctx.forceLock : ctx.forceUnlock;
    ctx.openActionConfirm({ briefKind: "config",
      name: g ? `编辑上架条件 · ${(g.name)}` : "新增上架条件",
      op: "generation-gate-save",
      generationGateId: g?.id,
      generationGate: { skuId, phase, forceUnlock: g?.forceUnlock ?? false },
      facts: <Facts>{(g || gateSkuOptions.length === 1) && <Fact k="商品">{g?.name || skus.find(s => s.id === skuId)?.name || skuId}</Fact>}{!mustChoosePhase && gatePhaseOptions.length === 1 && <Fact k="开放阶段">{phaseLabel(phase)}</Fact>}{!canChangeForce && <Fact k="强制提前开放">{g?.forceUnlock ? "是" : "否"} · 当前账号不能调整此方向</Fact>}</Facts>,
      businessForm: {
        kind: "multi-field", requireAnyChange: !!g,
        amplifies: v => v.forceUnlock === "true" || !canChangeForce && !!g?.forceUnlock,
        fields: [
          ...(!g && gateSkuOptions.length > 1 ? [{ key: "skuId", label: "商品", current: skuId, inputKind: "select" as const, options: gateSkuOptions, optionLabels: Object.fromEntries(skus.map(s => [s.id, `${s.name} · ${s.id}`])), wide: true }] : []),
          { key: "name", label: "展示名称", current: g?.name ?? "", required: false, help: "留空使用商品名称" },
          { key: "releaseMonth", label: "计划开放月", current: String(g?.releaseMonth ?? Math.min(12, Math.max(1, platformMonth))), inputKind: "number", min: 1, max: 12, step: 1, required: true },
          ...(mustChoosePhase || gatePhaseOptions.length > 1 ? [{ key: "phase", label: "开放阶段", current: phase, inputKind: "select" as const, mustChoose: mustChoosePhase, options: gatePhaseOptions, optionLabels: gatePhaseLabels }] : []),
          { key: "phaseOffset", label: "开放偏移（月）", current: String(g?.phaseOffset ?? 0), inputKind: "number", min: -12, max: 12, step: 1, required: true, explain: "绝对偏移，计划月加偏移等于有效开放月。" },
          { key: "eligibility", label: "设备资格", current: String(g?.eligibility ?? false), inputKind: "select", options: ["false", "true"], optionLabels: { false: "未补录", true: "已补齐" } },
          ...(canChangeForce ? [{ key: "forceUnlock", label: "强制提前开放", current: String(g?.forceUnlock ?? false), inputKind: "select" as const, options: ["false", "true"], optionLabels: { false: "否", true: "是" }, explain: "只跳过运营月数，阶段和设备资格仍须满足；变更方向须专门权限。" }] : []),
        ],
      },
      detail: g
        ? "修改开放月份、阶段、设备资格或强制提前开放"
        : "为商品设置分批上架规则",
      amplify: !!g?.forceUnlock,
    });
  };
  const archiveGate = (g: E1GenerationRelease) =>
    ctx.openActionConfirm({ briefKind: "config",
      name: `移除上架条件 · ${(g.name)}`,
      op: "generation-gate-archive",
      generationGateId: g.id,
      facts: <Facts><Fact k="商品">{g.name}</Fact><Fact k="商品编号">{g.id}</Fact><Fact k="计划开放月">第 {g.releaseMonth} 个月</Fact><Fact k="当前有效月">第 {g.releaseMonth + (g.phaseOffset ?? 0)} 个月</Fact><Fact k="开放阶段">{phaseLabel(g.phase)}</Fact><Fact k="设备资格">{g.eligibility ? "已补齐" : "未补录"}</Fact><Fact k="强制提前">{g.forceUnlock ? "已强制" : "未强制"}</Fact></Facts>,
      businessForm: { kind: "destructive-reason", target: (g.name), impact: "这个商品会从上架时间表中移除，不再受这条规则限制。" },
      detail: "归档后保留记录，本页没有恢复入口。",
      amplify: false,
    });

  const adjustBundleDiscount = () => {
    const discount = ctx.e1BundleDiscount;
    if (!discount) {
      ctx.toast("组合优惠设置加载失败，请刷新后重试");
      return;
    }
    ctx.openActionConfirm({ briefKind: "config",
      name: "调整 App 组合购阶梯折扣",
      op: "bundle-discount",
      businessForm: {
        kind: "multi-field",

        requireAnyChange: true,
        amplifies: value => Number(value.twoItemsPct) > discount.twoItemsPct || Number(value.threeItemsPct) > discount.threeItemsPct || Number(value.fourPlusItemsPct) > discount.fourPlusItemsPct,
        fields: [
          { key: "twoItemsPct", label: "2 件折扣（%）", current: String(discount.twoItemsPct), inputKind: "number", min: 0.01, max: 30, step: 0.01, required: true, help: "0.01 %～30 %，最多 2 位小数；件数增加时折扣不能下降" },
          { key: "threeItemsPct", label: "3 件折扣（%）", current: String(discount.threeItemsPct), inputKind: "number", min: 0.01, max: 30, step: 0.01, required: true, help: "0.01 %～30 %，最多 2 位小数；件数增加时折扣不能下降" },
          { key: "fourPlusItemsPct", label: "4 件及以上折扣（%）", current: String(discount.fourPlusItemsPct), inputKind: "number", min: 0.01, max: 30, step: 0.01, required: true, help: "0.01 %～30 %，最多 2 位小数；件数增加时折扣不能下降" },
        ],
      },
      detail: "批准后新订单按新折扣，已有订单不变。",
      amplify: true,
    });
  };

  const stats = [
    { key: "on", label: "在售", icon: PackageCheck, value: skus.filter(s => s.status === "on" && s.publishBlocked === false).length },
    { key: "pending", label: "草稿", icon: PackagePlus, value: skus.filter(s => s.status === "pending" && s.publishBlocked === false).length },
    { key: "off", label: "已下架", icon: Archive, value: skus.filter(s => s.status === "off" && s.publishBlocked === false).length },
    { key: "blocked", label: "上架受阻", icon: ShieldAlert, value: skus.filter(s => s.publishBlocked === true).length },
  ];
  const unconfigured = skus.filter(s => s.status === "on" && s.allowedPoolCodes?.length === 0).length;
  const unknown = skus.filter(s => s.publishBlocked === undefined).length, legacy = skus.filter(hasUnsupportedSeries).length;
  // 目录非空、每一行资料都有误时按读取不完整处理（ST-37）：不写 0、不给空目录引导，目录区放错误卡和有误的商品。
  const incomplete = ctx.catalogIncomplete;
  const available = !ctx.e1InitialLoading && !ctx.e1Error && !incomplete;
  const gated = releases.filter(g => !gateReadiness(g).unlocked).length;
  const knownSold = skus.filter(s => s.publishBlocked === false && s.sold != null);
  const soldValues = knownSold.map(s => e1Multiply(s.price, s.sold!));
  const valueScale = Math.max(0, ...soldValues.map(v => (v.split(".")[1] ?? "").length));
  const soldValue = soldValues.reduce((sum, v) => sum + BigInt(v.replace(".", "").padEnd(v.replace(".", "").length + valueScale - (v.split(".")[1] ?? "").length, "0")), BigInt("0")).toString().padStart(valueScale + 1, "0");
  const soldValueText = e1Number(valueScale ? `${soldValue.slice(0, -valueScale)}.${soldValue.slice(-valueScale)}` : soldValue);
  const phaseCurrentKnown = !!phaseCur;
  const operatingName = ctx.e1Gates?.phaseComparison?.h1PhaseCatalog?.[operatingPhase];
  const phaseSummary = operatingPhase ? `运营阶段 ${operatingPhase}${operatingName ? ` ${operatingName}` : ""}` : phaseCurrentKnown ? phaseLabel(phaseCur) : "";
  return <>
    {available && <Conclusion state={stats[3].value || legacy || unknown || unconfigured || ctx.e1InvalidSkus.length ? "warn" : "neutral"} explain="在售只计通过发布门的商品；仍须同时满足库存、开放阶段和个人购买条件。草稿不是待审批单。">
      {stats[3].value || legacy || unknown || unconfigured || ctx.e1InvalidSkus.length ? "商品目录有待处理项" : skus.length ? "商品目录已就绪" : "商品目录尚为空"}
      {!!ctx.e1InvalidSkus.length && <> · {ctx.e1InvalidSkus.length} 个商品数据有误，暂不显示</>}
      {!!unconfigured && <> · <Button variant="ghost" onClick={() => setScope("unconfigured")}>{unconfigured} 个在售商品没有配置任务等级</Button></>}
      {!!stats[3].value && <> · <Button variant="ghost" onClick={() => setScope("blocked")}>{stats[3].value} 个上架受阻</Button></>}
      {!!legacy && <> · <Button variant="ghost" onClick={() => setScope("legacy")}>{legacy} 个商品未设系列</Button></>}
      {!!unknown && <> · <Button variant="ghost" onClick={() => setScope("unknown")}>{unknown} 个上架状态待核实</Button></>}
    </Conclusion>}
    <ListBand label="商品目录汇总" mode="summary" items={stats.map(stat => {
      const selected = scope === stat.key;
      return {
        key: stat.key,
        label: stat.label,
        dot: available && stat.key === "blocked" && stat.value > 0 ? "warn" : "neutral",
        value: available ? stat.value : "—",
        unit: available ? "个" : undefined,
        sub: selected ? "已筛选" : undefined,
        selected,
        onSelect: available ? () => setScope(selected ? "all" : stat.key) : undefined,
        openLabel: `筛选${stat.label}商品`,
        explain: { label: `${stat.label}的说明`, content: "全量目录统计，不随关键词和档位筛选变化；发布门未声明和无效行另列。" },
      };
    })} />
    {available && !!ctx.e1InvalidSkus.length && <Notice tone="warn" title="资料有误的商品" action={<Button onClick={() => ctx.refreshE1("products")}>重试</Button>}><ul>{ctx.e1InvalidSkus.map(row => <li key={row.skuId}>{row.name} · {row.skuId} · 有误的资料：{[...new Set(row.invalidFields.map(field => E1_FIELD_LABELS[field] ?? "其他资料"))].join("、")}</li>)}</ul></Notice>}
    <section className="e1-stage-summary" aria-label="开放阶段">
      <div className="e1-stage-identity"><strong>开放阶段<Explain label="开放阶段的说明" content="节点等距只表示先后，不代表各阶段持续时间；这里不能推进当前阶段。" /></strong><span className="e1-muted">{ctx.e1Gates ? `运营第 ${e1Number(platformMonth)} 个月${phaseSummary ? ` · ${phaseSummary}` : ""}` : ctx.gatesLoading ? "正在加载…" : "— · 未读取"}</span>{ctx.e1Gates && !phaseCurrentKnown && <StatusTag tone="warn" explain="「运营阶段设置」的当前阶段在这里没有对应的开放阶段。核实前，依赖当前阶段的上架、强制开放和删除阶段不能提交。">{E1_CURRENT_PHASE_UNVERIFIED}</StatusTag>}{phaseMismatch && <StatusTag tone="warn" explain={`「运营阶段设置」现在是${phaseLabel(phaseMismatch.h1)}，这里是${phaseLabel(phaseMismatch.e1)}。商品什么时候开放只看这里的阶段。`}>和运营阶段设置不一致</StatusTag>}</div>
      <StageLine label="开放阶段" stages={phaseOrder.map(id => ({ id, label: <span className="e1-stage-label">{phaseLabel(id)}<Explain label={`${phaseLabel(id)}的阶段资料`} rows={[{ k: "门槛说明", v: phases.find(p => p.p === id)?.meta || "—" }, { k: "商品标签", v: phases.find(p => p.p === id)?.skus || "—" }, { k: "排序", v: phases.find(p => p.p === id)?.sortOrder ?? "—" }, { k: "状态", v: phases.find(p => p.p === id)?.status === "archived" ? "已归档" : "已启用" }]} /></span> }))} currentId={phaseCurrentKnown ? phaseCur : null} state={ctx.gatesLoading ? "loading" : ctx.gatesError ? "failed" : phases.length ? "ready" : "empty"} emptyText="尚未配置阶段" failedText="阶段暂时读不到" />
      <Button onClick={() => revealPlan()}>管理开放计划</Button>
    </section>
    {ctx.gatesError && <Notice tone="warn" title="开放阶段加载失败" action={<Button onClick={() => ctx.refreshE1("gates")}>重试</Button>}><p>{ctx.gatesError} · 开放阶段读取成功前不能提交修改</p></Notice>}
    <FilterBar onClear={clear} canClear={!!query || status !== "all" || tier !== "all" || scope !== "all"} result={available ? `显示 ${filtered.length} / ${skus.length} 个商品${scope !== "all" ? ` · 当前筛选：${({ blocked: "上架受阻", legacy: "未设系列", unknown: "上架状态待核实", unconfigured: "在售未配置任务等级", on: "在售", pending: "草稿", off: "已下架" } as Record<string, string>)[scope]}` : ""}` : undefined} notice={paramNote || undefined}>
      <Input aria-label="搜索商品" className="e1-search" value={query} placeholder="名称 / 商品编号 / 角标 / GPU / 托管机房" onChange={e => setQuery(e.target.value)} />
      <Select aria-label="商品状态筛选" value={status} onChange={setStatus} options={[{ value: "all", label: "全部状态" }, { value: "on", label: "在售" }, { value: "pending", label: "草稿" }, { value: "off", label: "已下架" }]} />
      <Select aria-label="商品档位筛选" value={tier} onChange={setTier} options={[{ value: "all", label: "全部档位" }, ...["Entry", "Pro", "Flagship", "Share"].map(t => ({ value: t, label: operatorSkuTier(t) }))]} />
    </FilterBar>
    {skuLink && available && <Notice tone="neutral" title={filtered.some(s => s.id === skuLink) ? `已定位商品 ${skuLink}` : `没有找到商品 ${skuLink}`} />}
    {ctx.e1InitialLoading ? <BlockState state="loading" title="正在加载商品目录…" /> : ctx.e1Error ? <BlockState retryKey="e1-catalog-412" state="error" title="商品目录加载失败" detail={ctx.e1Error} onRetry={() => ctx.refreshE1("products")} afterRetryFocus={E1_CATALOG_GRID} /> : incomplete ? <BlockState retryKey="e1-catalog-412" state="error" title="商品目录加载失败" detail={<>收到的数据不完整，已停止显示。资料有误的商品：<ul className="e1-invalid-list">{ctx.e1InvalidSkus.map(row => <li key={row.skuId}>{row.name} · {row.skuId} · 有误的资料：{[...new Set(row.invalidFields.map(field => E1_FIELD_LABELS[field] ?? "其他资料"))].join("、")}</li>)}</ul></>} onRetry={() => ctx.refreshE1("products")} afterRetryFocus={E1_CATALOG_GRID} /> : !filtered.length ? <BlockState state="empty" title={skus.length ? "没有符合筛选条件的商品" : "尚未添加商品"} detail={skus.length ? <Button onClick={clear}>清除筛选</Button> : canWrite ? <Button disabledReason={writeBlock({ op: "sku-save" })} onClick={() => ctx.openSku()}>+ 新增商品</Button> : "当前账号只能查看商品"} /> : <section className="e1-catalog-groups" aria-label="商品目录">{E1_STATUS_GROUPS.map(group => {
      const items = filtered.filter(s => s.status === group.status);
      const count = group.status === "on" || group.status === "off" ? e1Number(items.length) : undefined;
      return !!items.length && <Panel plain key={group.status} title={group.title} sub={count} icon={group.icon} tone={group.tone}><div className="e1-catalog-grid">{items.map(s => {
      const { release, open, needsAttention, blockers } = ctx.e1Gates ? e1SkuOpening(s, ctx.e1Gates, phaseCur) : { open: !s.unlock, needsAttention: !!s.unlock, blockers: [], release: undefined };
      const publishReason = s.publishBlockReason === "PRODUCT_TEST_IDENTIFIER" ? "测试标识不能发布" : s.publishBlockReason === "PRODUCT_NO_EFFECTIVE_EARNINGS" ? "未配置有效收益" : s.publishBlockReason || "发布门未通过";
      const locked = ctx.locked("device_sku", s.id);
      const seriesReason = hasUnsupportedSeries(s) ? E1_MISSING_SERIES_REASON : undefined;
      const onBlock = writeBlock({ op: "sku-status", target: s.id, status: s.status === "on" ? "off" : "on" }) || (locked ? "此对象有待审批或待核对的操作，请先核对" : s.status !== "on" && seriesReason ? seriesReason : s.publishBlocked === true ? publishReason : s.status !== "on" && s.publishBlocked === undefined ? "上架状态未知，请重新加载核对" : s.status !== "on" && !open ? blockers.join("；") : s.status !== "on" && !s.allowedPoolCodes?.length ? "上架前请至少选择一个任务等级" : s.status !== "on" && s.monthlyTargetUsdt == null ? "上架前请设置月收益目标" : s.status !== "on" && s.inventoryMode !== "UNLIMITED" && Number(s.stock) === 0 ? "库存为 0，商品已售罄" : undefined);
      const cardReasons = [...new Set([...blockers, ...(s.publishBlocked === true ? [publishReason] : []), ...(s.publishBlocked === undefined ? ["上架状态待核实"] : []), ...(seriesReason ? [seriesReason] : [])])];
      const proposal = ctx.pendingProposal(s.id);
      // 待审批时卡片底部已有「有变更待审批」入口，按钮旁不再写同一件事；不能点的原因仍在按钮提示里。
      const actionReason = onBlock && !proposal && !cardReasons.some(reason => onBlock.includes(reason)) ? onBlock : undefined;
      const sold = s.sold, stock = s.stock == null ? null : Number(s.stock);
      const quotaLeft = e1QuotaLeftValue(s);
      return <article key={s.id} className="e1-product" data-status={s.status} data-blocked={s.publishBlocked === false ? undefined : ""} data-hit={skuLink === s.id ? "" : undefined} aria-label={s.name}>
        <div className="e1-product-identity">
          <div className="e1-product-status-tags">
            <StatusTag tone={s.trialEligible ? "ok" : "neutral"} icon={s.trialEligible ? CheckCircle2 : Ban} explain="只控制「免费试用设置」能不能选这件商品；礼品码试用选品不看这项。">{s.trialEligible ? "免费试用设置可选" : "免费试用设置不可选"}</StatusTag>
            <StatusTag tone={s.status === "on" && s.publishBlocked === false ? "ok" : s.status === "off" ? "done" : "neutral"} icon={s.status === "on" ? CheckCircle2 : s.status === "off" ? Archive : FileText}>{e1Value(s.status)}</StatusTag>
          </div>
          <div className="e1-product-media"><SkuMediaThumb key={s.imageAssetId} sku={s} />{s.badge && <span className="e1-badge" title={nexGridBrandText(skuBadgeReviewText(s.badge) ?? s.badge)}>{skuBadgeKind(s.badge) === "custom" ? nexGridBrandText(s.badge) : SKU_BADGE_OPTIONS.find(option => option.value === skuBadgeKind(s.badge))?.label}</span>}</div>
          <div className="e1-product-title">
            <div className="e1-product-name"><h3>{canWrite ? <E1MiddleText text={s.name} /> : <button className="rd-link e1-detail-link" aria-label={`商品资料 ${s.name}`} onClick={() => openDetail(s.id)}><E1MiddleText text={s.name} /></button>}</h3></div>
            <div className="e1-product-id"><span title={s.id}>{s.id}</span><span>{operatorSkuTier(s.tier ?? "")}</span>{hasUnsupportedSeries(s) ? <StatusTag tone="warn" icon={ShieldAlert}>{skuSeriesText(s.seriesCode)}</StatusTag> : <span>{s.catalogSeriesName ?? skuSeriesText(s.seriesCode)} 系列</span>}{s.lifecycle === "legacy" && <StatusTag tone="done" icon={Archive}>已停产</StatusTag>}</div>
            <div className="e1-product-price"><strong><E1Amount value={s.price} /> <small>USD</small></strong></div>
          </div>
        </div>
        <div className="e1-product-levels"><div className="e1-value-line"><span className="e1-muted">任务等级</span>{s.allowedPoolCodes?.length === 0 && <StatusTag tone={s.status === "on" ? "warn" : "neutral"} icon={ShieldAlert}>未配置</StatusTag>}</div>{s.allowedPoolCodes == null ? <span className="e1-muted">— · 未读取</span> : <LevelStrip label={`${s.name}任务等级`} levels={E1_LEVELS} selectedKeys={s.allowedPoolCodes} />}</div>
        <div className="e1-product-target"><E1TargetRange sku={s} label={<span className="e1-muted">月收益目标<Explain label="月收益目标口径" content="范围是持续运行的设备月目标边界，停跑不补发。各卡刻度独立，不表示实际到账。" /></span>} /></div>
        <div className="e1-product-stock">
          <div className="e1-value-line"><span className="e1-muted">库存</span>{s.inventoryMode === "UNLIMITED" ? <span className="e1-val">不限（非实物）<span className="e1-val-k"> · 累计销量 </span>{e1Number(sold)}</span> : <span className="e1-val"><span className="e1-val-k">累计销量 </span>{e1Number(sold)}<span className="e1-val-k"> · 剩余 </span>{e1Number(stock)}{stock === 0 && <StatusTag tone="warn" icon={PackageX}>售罄</StatusTag>}</span>}</div>
          {s.inventoryMode === "UNLIMITED" ? null : sold != null && stock != null && sold + stock > 0 ? <RatioBar label="累计销量与剩余库存" value={sold} total={sold + stock} valueText={`累计销量 ${sold}，剩余 ${stock}`} tone="role-2" /> : sold == null || stock == null ? <span className="e1-muted">— · 未读取</span> : null}
          {quotaLeft && <div className="e1-value-line"><span className="e1-muted">剩余配额</span><span className="e1-val">{quotaLeft}</span></div>}
        </div>
        <div className="e1-product-conditions">
          <div className="e1-product-meta">
            <span className="e1-meta-item">{s.dailyEarnNEX == null ? "— · 未填写 UVT/天" : <E1Amount value={s.dailyEarnNEX} unit="UVT/天" />}</span>
            {s.purchaseGate && <Explain label={`${s.name}购买条件`} content={<E1PurchaseConditions sku={s} />}><span className="e1-gate-trigger"><ShieldCheck size={14} aria-hidden />购买条件</span></Explain>}
            <StatusTag tone="neutral" icon={open ? CheckCircle2 : Clock3}>{s.unlock ? ctx.e1Gates ? phaseLabel(s.unlock) : "开放阶段未读取" : "无需阶段"}</StatusTag>
          </div>
          {s.datacenter?.trim() && <div className="e1-meta-room"><span className="e1-val-k">原填机房：</span>{datacenterNameText(s.datacenter)}<Explain label={`${s.name}原填机房说明`} content="商品上原来填的，只做记录；新设备交付时按页头「托管机房」清单分配。" /></div>}
          {cardReasons.length > 0 && <div className={needsAttention || s.publishBlocked !== false || hasUnsupportedSeries(s) ? "e1-card-warning" : "e1-card-note"}>{cardReasons.join("；")}{release && <Button size="sm" variant="ghost" onClick={() => revealPlan(s.id)}>查看条件</Button>}</div>}
          {proposal && <Button size="sm" variant="ghost" onClick={() => ctx.openPending(proposal.id)}>{proposal.readError ? "审批进度没读到" : "有变更待审批"} · {proposal.id}</Button>}
        </div>
        {canWrite && <div className="e1-product-actions">
          <MoreMenu label={`更多操作 ${s.name}`} items={[
            { key: "details", label: "商品资料", onSelect: () => afterMenu(() => openDetail(s.id)) },
            ...canWrite && s.status === "on" && (s.inventoryMode === "UNLIMITED" || Number(s.stock) > 0) && !open && !release && phaseCurrentKnown ? [{ key: "current-phase", label: "按当前阶段上架", disabledReason: writeBlock({ op: "sku-save", target: s.id }) || (locked ? "此对象有待审批或待核对的操作，请先核对" : undefined), onSelect: () => afterMenu(() => ctx.openSku(s.id, phaseCur)) }] : [],
            ...canWrite ? [{ key: "delete", label: "删除", danger: true, disabledReason: writeBlock({ op: "sku-delete", target: s.id }) || (locked ? "此对象有待审批或待核对的操作，请先核对" : undefined), onSelect: () => afterMenu(() => ctx.delSku(s.id, s.name)) }] : [],
          ]} />
          <Button
            size="sm"
            disabledReason={onBlock}
            aria-label={`${s.status === "on" ? "下架" : "上架"} ${s.name}`}
            onClick={() => ctx.openActionConfirm({
              briefKind: "content",
              name: `${s.status === "on" ? "下架" : "上架"}商品 · ${s.name}`,
              op: "sku-status",
              target: s.id,
              status: s.status === "on" ? "off" : "on",
              detail: s.status === "on" ? "下架后从商城隐藏，不影响已售设备结算。" : "批准后按完整购买条件判断，不保证所有用户都能购买。",
            })}
          >{s.status === "on" ? "下架" : "上架"}</Button>
          <Button
            size="sm"
            variant="primary"
            disabledReason={writeBlock({ op: "sku-save", target: s.id }) || (locked ? "此对象有待审批或待核对的操作，请先核对" : undefined)}
            onClick={() => ctx.openSku(s.id)}
            aria-label={`改价 / 编辑 ${s.name}`}
          >改价 / 编辑</Button>
          {actionReason && <span className="e1-action-reason">{actionReason}</span>}
        </div>}
      </article>;
    })}</div></Panel>;
    })}</section>}
    <>
      <div id="e1-open-plan"><Fold title="商品开放计划" summary={ctx.e1Gates ? `${releases.length} 条上架条件 · ${available ? `${gated} 条尚未开放` : ctx.e1InitialLoading ? "开放状态正在加载…" : "开放状态未知"}` : "上架条件未读取"} icon={SlidersHorizontal} open={planOpen} onOpenChange={setPlanOpen} explain="强制提前开放只跳过运营月数，阶段与设备资格仍须满足。异常条件在商品卡常显。">
        <ConfigList label="升级置换抢先购"><ConfigRow name="升级置换抢先购" value={ctx.earlyReady ? `${earlyEnabled} · 提前 ${earlyLead} 天` : "— · 当前设置未读取"} what="旧设备换新时的提前购买窗口" when="批准后供之后换购判断" effect="只影响升级置换，不改变普通购买" action={canWrite ? <Button size="sm" disabledReason={earlyAccessBlocked} onClick={adjEarlyAccess}>调整</Button> : undefined} /></ConfigList>
        {!ctx.earlyReady && <BlockState retryKey="e1-catalog-464" compact state={ctx.earlyLoading ? "loading" : "error"} title={ctx.earlyLoading ? "正在加载抢先购设置…" : "抢先购设置暂时读不到"} detail={ctx.earlyLoading ? undefined : `${ctx.earlyError ?? "当前设置未读取"}；只暂停抢先购调整，其他商品操作不受此项影响`} onRetry={ctx.earlyLoading ? undefined : () => ctx.refreshE1("early")} />}
        <div className="rd-toolbar"><Segments value={planView} onChange={v => { setPlanView(String(v)); setPlanSku(""); }} label="开放计划视图" items={[{ value: "plan", label: "商品开放计划" }, { value: "phases", label: "阶段设置" }]} />{canWrite && (planView === "plan" ? <Button disabledReason={writeBlock({ op: "generation-gate-save" }) || (!phaseOptions.length ? "请先配置阶段" : !gateSkuOptions.length ? "所有商品都已设置上架条件" : undefined)} onClick={() => openGateEditor()}>+ 新增上架条件</Button> : <Button disabledReason={writeBlock({ op: "phase-save" })} onClick={() => openPhaseEditor()}>+ 新增阶段</Button>)}</div>
        {ctx.e1Gates && planView === "plan" && releases.length > 0 && !available && <Notice tone="neutral" title={ctx.e1InitialLoading ? "正在加载商品目录…" : "商品目录未读取，当前状态未知"} />}
        {!ctx.e1Gates ? <BlockState retryKey="e1-catalog-466" compact state={ctx.gatesLoading ? "loading" : "error"} title="开放阶段与上架条件未读取" detail="读取成功前不能提交修改" onRetry={ctx.gatesLoading ? undefined : () => ctx.refreshE1("gates")} /> : planView === "plan" ? <Table label="商品开放计划" className={`e1-plan-table${canWrite ? "" : " e1-readonly-table"}`}><thead><tr><Th>商品</Th><Th align="right">计划开放</Th><Th>当前状态</Th><Th>阶段</Th><Th>设备资格</Th>{canWrite && <Th sticky="end">操作</Th>}</tr></thead><tbody>
          {!releases.length && <Tr><Td colSpan={canWrite ? 6 : 5}>暂无上架条件</Td></Tr>}{releases.map(g => {
            const state = gateReadiness(g), presentation = releaseMonthPresentation(g.releaseMonth, g.phaseOffset);
            const { needsAttention } = state;
            const lock = ctx.locked("device_generation_gate", g.id);
            const forceBlock = !state.declaredPhase || state.phaseConflict || !state.eligibilityReady || !state.phaseReached ? state.blockers.join("；") : undefined;
            return <Tr key={g.id} mark={planSku === g.id ? "hit" : undefined}>
              <Td><Cell main={<strong><E1MiddleText text={g.name} clip /></strong>} sub={<span data-mono><E1MiddleText text={g.id} tail={10} clip /></span>} title={`${g.name}\n${g.id}`} /></Td>
              <Td align="right"><div className="e1-table-stack"><span>{presentation.effectiveLabel}</span>{g.phaseOffset ? <Explain label={`${g.name}完整开放月份`} content={presentation.adjustmentLabel}><span className="e1-muted">{g.phaseOffset > 0 ? "推迟" : "提前"} {Math.abs(g.phaseOffset)} 个月</span></Explain> : <span className="e1-muted">{presentation.adjustmentLabel}</span>}</div></Td>
              <Td><div className="e1-table-stack">{!available ? <span className="e1-muted">{ctx.e1InitialLoading ? "正在加载…" : "未知"}</span> : <><StatusTag tone={state.unlocked ? "ok" : needsAttention ? "warn" : "neutral"} icon={state.unlocked ? CheckCircle2 : needsAttention ? ShieldAlert : Clock3} explain={state.blockers.length ? state.blockers.join("；") : undefined}>{state.unlocked ? "已开放" : "尚未开放"}</StatusTag>{g.forceUnlock ? <StatusTag tone="neutral" icon={FastForward} explain={<>批准人 <AdminIdentityInline identity={g.forceUnlockApprovedByIdentity} fallback={g.forceUnlockApprovedBy || "未记录"} />；批准时间 {g.forceUnlockApprovedAt ? zonedTime(g.forceUnlockApprovedAt) : "未记录"}；操作记录 {g.forceUnlockAuditId || "未记录"}</>} >强制提前</StatusTag> : !state.unlocked && <span className={needsAttention ? "e1-card-warning" : "e1-muted"}>{needsAttention ? state.blockers[0] : !state.phaseReached ? `待${phaseLabel(g.phase)}` : `距开放 ${Math.max(0, state.effectiveMonth - platformMonth)} 个月`}</span>}</>}</div></Td>
              <Td><span className="e1-phase-name" title={phaseLabel(g.phase)}>{phaseLabel(g.phase)}</span></Td><Td><StatusTag tone={g.eligibility ? "ok" : "warn"} icon={g.eligibility ? ShieldCheck : ShieldAlert}>{g.eligibility ? "已补齐" : "未补录"}</StatusTag></Td>
              {canWrite && <Td sticky="end" data-fit=""><div className="e1-table-actions">
                <Button size="sm" disabledReason={writeBlock({ op: "generation-gate-save", generationGateId: g.id }) || (lock ? "此对象有待审批或待核对的操作" : undefined)} onClick={() => openGateEditor(g)}>编辑</Button>
                <MoreMenu label={`上架条件操作 ${g.name}`} items={[
                  { key: "offset", label: "调整开放偏移", disabledReason: writeBlock({ op: "param", generationGateId: g.id }) || (lock ? "此对象有待审批或待核对的操作" : undefined), onSelect: () => genShift(g) },
                  ...(g.forceUnlock ? ctx.forceLock ? [{ key: "lock", label: "撤销强制", disabledReason: writeBlock({ op: "generation-gate-force", generationGate: { forceUnlock: false } }) || (lock ? "此对象有待审批或待核对的操作" : undefined), onSelect: () => genForceLock(g) }] : [] : state.unlocked ? [{ key: "natural", label: "撤销强制", disabledReason: "自然条件已满足，没有强制开放可撤销", onSelect: () => {} }] : ctx.forceUnlock ? [{ key: "force", label: "强制提前开放", disabledReason: writeBlock({ op: "generation-gate-force", generationGate: { forceUnlock: true } }) || (lock ? "此对象有待审批或待核对的操作" : forceBlock), onSelect: () => genForceUnlock(g) }] : []),
                  { key: "archive", label: "移除", danger: true, disabledReason: writeBlock({ op: "generation-gate-archive" }) || (lock ? "此对象有待审批或待核对的操作" : undefined), onSelect: () => archiveGate(g) },
                ]} />
              </div></Td>}
            </Tr>;
          })}</tbody></Table> : <Table label="阶段设置" className={`e1-phase-table${canWrite ? "" : " e1-readonly-table"}`}><thead><tr><Th>阶段</Th><Th>门槛说明</Th><Th>商品标签</Th><Th>排序与状态</Th>{canWrite && <Th sticky="end">操作</Th>}</tr></thead><tbody>
          {!phases.length && <Tr><Td colSpan={canWrite ? 5 : 4}>暂无阶段配置</Td></Tr>}{phases.map(ph => {
            const archiveBlock = writeBlock({ op: "phase-archive", phaseId: ph.p }) || (ctx.locked("device_phase", ph.p) ? "此对象有待审批或待核对的操作" : undefined);
            return <Tr key={ph.p}>
              <Td><div className="e1-table-stack"><strong>{phaseLabel(ph.p)}</strong><span className="e1-phase-code" data-mono>编号 {ph.p}{ph.p === phaseCur && <StatusTag tone="progress" icon={CircleDot}>当前</StatusTag>}</span></div></Td>
              <Td>{ph.meta ? <Cell main={ph.meta} title={ph.meta} /> : "—"}</Td><Td>{ph.skus ? <Cell main={ph.skus} title={ph.skus} /> : "—"}</Td><Td><div className="e1-table-stack"><span>{ph.sortOrder ?? "—"}</span><StatusTag tone={ph.status === "archived" ? "done" : "ok"} icon={ph.status === "archived" ? Archive : CheckCircle2}>{ph.status === "archived" ? "已归档" : "已启用"}</StatusTag></div></Td>
              {canWrite && <Td sticky="end" data-fit=""><div className="e1-table-actions"><Button size="sm" disabledReason={writeBlock({ op: "phase-save" }) || (ctx.locked("device_phase", ph.p) ? "此对象有待审批或待核对的操作" : undefined)} onClick={() => openPhaseEditor(ph)}>编辑</Button><Button size="sm" variant="danger-outline" disabledReason={archiveBlock} onClick={() => archivePhase(ph)}>删除</Button></div>{archiveBlock && <span className="e1-action-reason">{archiveBlock}</span>}</Td>}
            </Tr>;
          })}</tbody></Table>}
      </Fold></div>
      <Fold title="组合购折扣" icon={PackageCheck} summary={ctx.e1BundleDiscount ? <>2 件 <E1Amount value={ctx.e1BundleDiscount.twoItemsPct} precision={0} /> % · 3 件 <E1Amount value={ctx.e1BundleDiscount.threeItemsPct} precision={0} /> % · 4+ 件 <E1Amount value={ctx.e1BundleDiscount.fourPlusItemsPct} precision={0} /> %</> : "未读取"} actions={canWrite && <Button size="sm" disabledReason={writeBlock({ op: "bundle-discount" }) || (ctx.locked("store_bundle_discount", "canonical") ? "此对象有待审批或待核对的操作" : undefined)} onClick={adjustBundleDiscount}>调整阶梯折扣</Button>}>
        {!ctx.e1BundleDiscount && <BlockState retryKey="e1-catalog-497" compact state={ctx.discountLoading ? "loading" : "error"} title="组合购折扣暂时读不到" detail={`${ctx.discountError ?? "正在加载"}；组合购折扣读取成功前不能提交修改`} onRetry={ctx.discountLoading ? undefined : () => ctx.refreshE1("discount")} />}<ConfigList label="组合购阶梯折扣">{ctx.e1BundleDiscount && [["2 件折扣", ctx.e1BundleDiscount.twoItemsPct], ["3 件折扣", ctx.e1BundleDiscount.threeItemsPct], ["4 件及以上折扣", ctx.e1BundleDiscount.fourPlusItemsPct]].map(([name, value]) => <ConfigRow key={name} name={name} value={<E1Amount value={value} precision={0} unit="%" />} what="购买相应件数的目录折扣" when="批准后新订单按新折扣，已有订单不变" />)}</ConfigList>
      </Fold>
      {available && <Fold title="目录口径" icon={FileText} summary={`${e1Number(knownSold.reduce((sum,s) => sum + s.sold!, 0))} 件已知售出 · ${ctx.e1Gates ? `${releases.length} 条分批规则` : "分批规则未读取"}`} explain="只计通过发布门的商品。目录计数乘当前售价，不是订单实付 GMV。缺销量或无效行时仅为已知部分。">
        <Facts><Fact k="目录累计售出额" unit="USD"><E1Amount value={soldValueText.replaceAll(",", "")} /></Fact><Fact k="已知售出数量">{e1Number(knownSold.reduce((sum,s) => sum + s.sold!, 0))} 件</Fact><Fact k="分批规则数">{ctx.e1Gates ? releases.length : "— · 未读取"}</Fact><Fact k="未开放规则数">{ctx.e1Gates ? gated : "— · 未读取"}</Fact></Facts>
        {(ctx.e1InvalidSkus.length > 0 || skus.some(s => s.publishBlocked === false && s.sold == null) || unknown > 0) && <Notice tone="warn" title="小计只含已知部分" />}
      </Fold>}
    </>
    {detailId && <Drawer open title="商品资料" sub={detail ? <>{detail.name} · <span data-mono>{detail.id}</span></> : <span data-mono>{detailId}</span>} icon={Boxes} onClose={() => setDetailId(null)} footer={<Decision primary={canWrite && <Button variant="primary" disabledReason={writeBlock({ op: "sku-save", target: detailId }) || (!detail ? "目录里没有找到这件商品" : ctx.locked("device_sku", detailId) ? "此对象有待审批或待核对的操作，请先核对" : undefined)} onClick={() => { setDetailId(null); ctx.openSku(detailId); }}>改价 / 编辑</Button>} others={<Button onClick={() => setDetailId(null)}>关闭</Button>} />}>
      {ctx.e1Error ? <BlockState retryKey="e1-sku-detail" state="error" title="商品资料加载失败" detail={ctx.e1Error} onRetry={() => ctx.refreshE1("products")} />
        : detailLoading ? <BlockState state="loading" title="正在加载商品资料…" />
          : ctx.e1InvalidSkus.some(row => row.skuId === detailId) ? <BlockState retryKey="e1-sku-detail" state="error" title="商品资料加载失败" detail="收到的数据不完整，已停止显示" onRetry={() => ctx.refreshE1("products")} />
            : !detail ? <BlockState state="empty" title="目录里没有找到这件商品" detail="可能已被删除，或还没读到最新目录。" onRetry={() => ctx.refreshE1("products")} /> : null}
      {detail && <Activity mode={detailLoading ? "hidden" : "visible"}>
      <Facts><Fact k="售价" lead unit="USD"><E1Amount value={detail.price} /></Fact><Fact k="所属系列" tone={hasUnsupportedSeries(detail) ? "warn" : undefined}><E1SeriesValue sku={detail} /></Fact><Fact k="商城状态">{e1Value(detail.status)}</Fact><Fact k="任务等级">{detail.allowedPoolCodes?.join("、") || "未配置"}</Fact><Fact k="月收益目标">{detail.monthlyTargetUsdt == null ? "未配置" : <E1Amount value={detail.monthlyTargetUsdt} precision={e1TargetPrecision(detail)} unit="USDT/月" />}</Fact><Fact k="库存">{detail.inventoryMode === "UNLIMITED" ? "不限（非实物）" : `${e1Number(detail.stock)} 件`}</Fact>{e1QuotaLeftValue(detail) && <Fact k="剩余配额" tone={e1QuotaBlock(detail) ? "warn" : undefined}>{e1QuotaLeftValue(detail)}</Fact>}</Facts>
      {[
        { title: "基本信息", summary: "名称、编号与商品文案", keys: ["name", "id", "tier", "seriesCode", "status", "lifecycle", "tagline", "badge", "tag"] },
        { title: "收益与任务", summary: "等级、目标与托管", keys: ["price", "computePoints", "allowedPoolCodes", "monthlyTargetUsdt", "monthlyTargetBandPct", "datacenter", "dailyEarn", "dailyEarnNEX", "phoneDailyEarn", "phoneDailyEarnNEX", ...(detail.tier === "Share" ? ["shareYieldMin", "shareYieldMax"] : [])] },
        { title: "库存与购买条件", summary: e1GateSummary(detail), keys: ["inventoryMode", ...(detail.inventoryMode === "UNLIMITED" ? [] : ["stock"]), ...(ctx.e1Gates?.storeDisplayControlsSupported === true ? ["displaySoldBase", "liveActivityVisible"] : []), "trialEligible", "unlock", "purchaseGate"] },
        { title: "规格与资料", summary: "硬件、资料与完整特性", keys: ["gpu", "vram", ...(detail.tier === "Share" ? [] : ["hashRate", "power", "aiImageGenPerMin", "aiLlmTokensPerSec", "aiVideoMinPerHour", "aiFineTuneMins"]), "uptime", "warranty", "features", "specDocumentTitle", "specDocumentUrl", "imageAssetId", "imageObjectKey", "aiUnlocks", "rating", "reviews", "generation", "supersededBy", "tradeinDiscount"] },
      ].map(group => <Fold inset key={group.title} title={group.title} summary={group.summary} alert={group.title === "库存与购买条件" && e1QuotaBlock(detail) !== null}><Facts>{E1_SKU_FIELDS.filter(f => group.keys.includes(f.key)).map(f => <Fragment key={f.key}>{f.key === "tagline" && <Fact k={SKU_TAGLINE_LABELS.zh}>{detail.taglineTranslations?.zh || "—"}</Fact>}<Fact k={f.displayLabel ?? f.label}>{f.key === "badge" ? skuBadgeReviewText(detail.badge) ?? "—" : f.key === "purchaseGate" ? <E1PurchaseConditions sku={detail} hideLeft={e1QuotaLeftValue(detail) != null} /> : f.key === "seriesCode" ? <E1SeriesValue sku={detail} /> : f.key === "datacenter" ? detail.datacenter?.trim() ? `按托管机房清单分配（原填 ${datacenterNameText(detail.datacenter)}）` : "按托管机房清单分配" : f.key === "trialEligible" ? detail.trialEligible == null ? "—" : <>{detail.trialEligible ? "可选" : "不可选"}<Explain label="免费试用设置说明" content="只控制「免费试用设置」能不能选这件商品；礼品码试用选品不看这项。" /></> : f.key === "dailyEarnNEX" ? detail.dailyEarnNEX == null ? "—" : <><E1Amount value={detail.dailyEarnNEX} unit={f.unit} /><Explain label="每日收益 UVT 说明" content="付费激活的设备每个 UTC 日首个任务完成时发一次，按购买时的每日 UVT 和当时产能计算；只影响新订单，手机和 Cloud Share 不适用。礼品码试用设备同样按 UTC 日发放，每日 UVT 按领取时的值，改动只影响之后新领取的。" /></> : f.key === "vram" && detail.tier === "Share" && !detail.vram?.trim() ? "不适用（共享份额）" : f.key === "unlock" ? detail.unlock ? phaseLabel(detail.unlock) : "无" : f.key === "features" ? detail.features?.length ? <ul>{detail.features.map((item, i) => <li key={i}>{item}</li>)}</ul> : "—" : f.unit || f.key === "tradeinDiscount" ? detail[f.key] == null ? f.key === "monthlyTargetUsdt" ? "未配置" : "—" : <E1Amount value={detail[f.key] as number} precision={f.key === "monthlyTargetUsdt" ? e1TargetPrecision(detail) : f.unit === "%" ? e1Precision([detail[f.key] as number], 0) : undefined} unit={f.unit} /> : detail[f.key] == null || detail[f.key] === "" ? "—" : e1Value(detail[f.key])}</Fact>{f.key === "tagline" && <Fact k={SKU_TAGLINE_LABELS.vi}>{detail.taglineTranslations?.vi || "—"}</Fact>}</Fragment>)}</Facts>
        {group.title === "收益与任务" && <Facts><Fact k="派生日均"><E1Amount value={detail.derivedDailyEarnUsdt} unit="USDT/天" /></Fact>{detail.tier === "Share" && detail.monthlyTargetUsdt != null && detail.monthlyTargetBandPct != null && <><Fact k="预估日收益下限"><E1Amount value={(Number(e1Range(detail.monthlyTargetUsdt, detail.monthlyTargetBandPct).low) / 30).toFixed(6)} unit="USDT/天" /></Fact><Fact k="预估日收益上限"><E1Amount value={(Number(e1Range(detail.monthlyTargetUsdt, detail.monthlyTargetBandPct).high) / 30).toFixed(6)} unit="USDT/天" /></Fact><Fact k="派生年奖励率下限"><E1Amount value={detail.derivedShareYieldMinPct} unit="%" /></Fact><Fact k="派生年奖励率上限"><E1Amount value={detail.derivedShareYieldMaxPct} unit="%" /></Fact></>}</Facts>}
      </Fold>)}
      <Fold inset title="策略与修订" summary={`策略版本 ${detail.productTaskPolicyVersion ?? "—"}`}><Facts><Fact k="任务策略版本">{e1Number(detail.productTaskPolicyVersion)}</Fact><Fact k="策略生效时间">{zonedTime(detail.productTaskPolicyEffectiveAt)}</Fact><Fact k="修订时间">{zonedTime(detail.updatedAt)}</Fact></Facts></Fold>
      </Activity>}
    </Drawer>}
  </>;
}
