"use client";
import { cancelPageDeparture } from "@/lib/nav/leave-navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { warrantyMonths } from "@/lib/admin/warranty-months";
import { Boxes, ImageIcon } from "lucide-react";
import { BlockState, Button, Check, CheckGroup, Decision, DiffList, Drawer, Explain, Facts, Fact, Field, Fold, Input, LevelStrip, Notice, NumberInput, ReleaseModal, SectionNav, Select, Textarea, useSectionNav } from "@/app/components/rd";
import { keepDraftForLeaveLink, LeaveDialog, useNavigationLeaveGuard } from "../i-tabs/i5-writes";
import type { OpsSku } from "@/lib/admin/platform-types";
import type { E1GenerationGateData } from "@/lib/admin/e1-client";
import { E1_DISPLAY_SOLD_BASE_MAX, E1_STORE_SORT_MIN, E1_STORE_SORT_MAX } from "@/lib/admin/e1-overview-contract";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { fetchSkuDatacenterLabels, fetchTaskPools, type TaskPool } from "@/lib/admin/task-pool-client";
import { readE1Preview } from "@/lib/admin/e1-client";
import { usePageRead } from "../use-page-read";
import { ADMIN_ERROR_MESSAGES, guardedFetch, displayAdminError } from "@/lib/admin/error-messages";
import { APP_VISIBLE_TEXT_HINT, appVisibleTextError, containsHan, trimStoredContent } from "@/lib/admin/content-language-rules";
import { SKU_BADGE_OPTIONS, SKU_CUSTOM_BADGE_MAX_LENGTH, SKU_TAGLINE_LABELS, SKU_TAGLINE_TRANSLATION_MAX_LENGTH, SKU_TAGLINE_VI_HAN_ERROR, skuBadgeKind, skuBadgeValue } from "@/lib/admin/e1-product-copy";
import { explicitRejectionCode } from "@/lib/admin/explicit-rejection";
import { isDeterministicRejection, isIdempotencyOutcomeOpen } from "@/lib/admin/outcome-classification";
import { createA2CommandKey } from "@/lib/admin/a2-client";
import { createPendingRecovery, isRetryExpired, RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { skuSeriesText } from "@/lib/admin/device-monthly-target";
import type { ProductSeriesCatalog } from "@/lib/admin/product-series";
import { EMPTY_SKU_FORM, skuToForm, formToSku, skuSeriesChoices, validateSkuSeries, validateSkuSpecs, validateSkuDisplaySoldBase, parseSkuStoreSortOrder, validateGateForm, type SkuForm } from "./data";
import { currentRecoveryActor, rebaseRecoveryFields } from "@/lib/admin/abe-recovery-access";
import { e1MediaCommands, e1MediaHasOwner, e1PendingMediaFor, E1_PENDING_MEDIA, E1_LEVELS, E1_SKU_FIELDS, e1Number, e1Precision, e1ShownDiff, e1SkuDiff, type E1MediaPending } from "./e1-state";
import { E1Amount, E1TargetRange } from "./e1-catalog";

export type E1EditRequest = { sku?: OpsSku; unlock?: string; nonce: number; draftId?: string; createRequestId?: string; mediaCommandKey?: string; mediaDraftForm?: SkuForm;
  recovered?: { form: SkuForm; mediaSku: OpsSku; baseline?: OpsSku } };
export type E1SkuReview = {
  sku: OpsSku;
  beforeSku?: OpsSku;
  form: SkuForm;
  acceptRevision: (latest: OpsSku) => boolean;
  setSeriesError: (message: string) => void;
  afterSubmitted?: () => void;
};
type Media = { kind: "image" | "video"; src: string; name: string; size?: number; w?: number; h?: number; duration?: number; assetId?: string; objectKey?: string } | null;
const SECTIONS = [{ id: "e1-basic", label: "基本信息" }, { id: "e1-earnings", label: "收益与任务" }, { id: "e1-stock", label: "库存与购买条件" }, { id: "e1-specs", label: "规格与资料" }];
const BASIC_FIELDS = ["name", "id", "tier", "seriesCode", "lifecycle", "storeSortOrder", "badge", "tagline", "taglineZh", "taglineVi", "media"];
const STORE_SORT_ERROR = "请填写 -2,147,483,648 到 2,147,483,647 之间的整数";
const STOCK_FIELDS = ["inventoryMode", "stock", "displaySoldBase", "unlock", "gateRankMin", "gateActiveDirectMin", "gateTeamComputePointsMin", "gateQuotaCap", "gateQuotaPeriod"];
const SKU_NAME_MAX_LENGTH = 128;
const CUSTOM_BADGE_REQUIRED = "请填写自定义角标";

function EditorSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section id={`section-${id}`} className="e1-editor-section"><h3 tabIndex={-1} data-section-focus>{title}</h3><div className="e1-section-fields">{children}</div></section>;
}

/** App 用户能看到的字段：含中文时字段下马上提示，提交时同样拦下。 */
const E1_APP_VISIBLE_FIELDS = [
  ["name", "型号名称"],
  ["tagline", "英文标语"],
  ["gpu", "GPU 型号（单卡）"],
  ["power", "功耗 / 功率说明"],
  ["datacenter", "托管机房"],
  ["uptime", "在线率"],
  ["specDocumentTitle", "资料名称"],
] as const;
/** 交付设备认得的功耗写法（后端按这几种取瓦数，写成别的设备交付不了）。 */
const E1_POWER_FORMATS = ["1800", "1,800 W", "1,800 W TDP", "1,800 W (per-GPU rated)", "1,800 W (combined GPU rated)"];

const imageIdentity = (m: Media) => JSON.stringify([m?.assetId ?? "", m?.objectKey ?? ""]);

function productCopyErrors(form: SkuForm, sku: OpsSku): Record<string, string> {
  const errors: Record<string, string> = {};
  if ([...sku.name].length > SKU_NAME_MAX_LENGTH) errors.name = ADMIN_ERROR_MESSAGES.SKU_NAME_TOO_LONG;
  const badge = trimStoredContent(sku.badge ?? "");
  if (form.badgeKind === "custom" && skuBadgeKind(badge) === "none") errors.badge = CUSTOM_BADGE_REQUIRED;
  else if ([...badge].length > SKU_CUSTOM_BADGE_MAX_LENGTH) errors.badge = ADMIN_ERROR_MESSAGES.SKU_BADGE_TOO_LONG;
  else {
    const error = appVisibleTextError(badge, form.badgeKind === "custom" ? "自定义角标" : "营销角标");
    if (error) errors.badge = error;
  }
  for (const key of ["taglineZh", "taglineVi"] as const) {
    if ([...form[key].trim()].length > SKU_TAGLINE_TRANSLATION_MAX_LENGTH) {
      errors[key] = ADMIN_ERROR_MESSAGES.SKU_TAGLINE_TRANSLATION_TOO_LONG;
    }
  }
  if (!errors.taglineVi && containsHan(form.taglineVi)) errors.taglineVi = SKU_TAGLINE_VI_HAN_ERROR;
  return errors;
}

function warrantyError(value: string, original?: string): string {
  if (value === original && warrantyMonths(value) === undefined) {
    return containsHan(value) ? "原质保条款含中文，请换成月数或清除" : "";
  }
  return value && !/^\d{1,121}$/.test(value) ? "请填写有效的非负整数月数" : "";
}

function skuMedia(sku?: OpsSku): Media {
  return sku?.imageAssetId && sku.imageObjectKey ? { kind: /\.(mp4|webm|mov)$/i.test(sku.imageObjectKey) ? "video" : "image", src: "", name: sku.imageObjectKey.split("/").pop() ?? "商品媒体", assetId: sku.imageAssetId, objectKey: sku.imageObjectKey } : null;
}

function mergeSkuRevision(previousSku: OpsSku, nextSku: OpsSku, form: SkuForm, media: Media) {
  const previous = skuToForm(previousSku), latest = skuToForm(nextSku);
  const merged = rebaseRecoveryFields(previous, { ...form, badge: previous.badge, badgeKind: previous.badgeKind, badgeKindChanged: false }, latest);
  if (form.badgeKindChanged || form.badgeKind === "custom" && form.badge !== previous.badge) {
    merged.badgeKind = form.badgeKind;
    merged.badge = form.badge;
    merged.badgeKindChanged = true;
  }
  const latestMedia = skuMedia(nextSku);
  const mergedMedia = imageIdentity(media) === imageIdentity(skuMedia(previousSku))
    && imageIdentity(media) !== imageIdentity(latestMedia) ? latestMedia : media;
  return { merged, latest, latestMedia, mergedMedia };
}

function ownsMedia(record: E1MediaPending, request?: E1EditRequest | null) {
  return !!request && e1MediaHasOwner(record)
    && (record.skuId ? record.skuId === request.sku?.id : record.draftId === request.draftId && !request.sku);
}

function skuDraft(form: SkuForm, original: OpsSku | undefined, media: Media, displayControlsSupported: boolean, sortSupported: boolean): OpsSku {
  const draft: OpsSku = { ...original, ...formToSku(form, original, displayControlsSupported), imageAssetId: media?.assetId, imageObjectKey: media?.objectKey, imagePreviewUrl: undefined };
  if (original) {
    const opened = skuToForm(original);
    // A complete snapshot must retain untouched values, including legacy formatting.
    const earningsChanged = ["monthlyTargetUsdt", "monthlyTargetBandPct", "dailyEarn", "dailyEarnNEX", "shareYieldMin", "shareYieldMax", "tier", "price"].some(key => form[key as keyof SkuForm] !== opened[key as keyof SkuForm]);
    for (const { key } of E1_SKU_FIELDS) {
      if (key === "warranty" && warrantyMonths(original.warranty) !== undefined && containsHan(original.warranty ?? "")
        && (JSON.stringify(form) !== JSON.stringify(opened) || imageIdentity(media) !== imageIdentity(skuMedia(original)))) continue;
      if (["dailyEarn", "shareYieldMin", "shareYieldMax", "gpu", "badge"].includes(key)) continue;
      if (key in opened && JSON.stringify(form[key as keyof SkuForm]) === JSON.stringify(opened[key as keyof SkuForm])) Object.assign(draft, { [key]: original[key] });
    }
    if (form.gpu === opened.gpu && form.gpuCount === opened.gpuCount) draft.gpu = original.gpu;
    if (Object.keys(opened).filter(key => key.startsWith("gate")).every(key => form[key as keyof SkuForm] === opened[key as keyof SkuForm])) draft.purchaseGate = original.purchaseGate;
    if (!earningsChanged) {
      draft.dailyEarn = original.dailyEarn; draft.shareYieldMin = original.shareYieldMin; draft.shareYieldMax = original.shareYieldMax;
      draft.baseRate = original.baseRate; draft.derivedDailyEarnUsdt = original.derivedDailyEarnUsdt;
      draft.derivedShareYieldMinPct = original.derivedShareYieldMinPct; draft.derivedShareYieldMaxPct = original.derivedShareYieldMaxPct;
    }
  }
  if (!displayControlsSupported) {
    delete draft.displaySoldBase;
    delete draft.liveActivityVisible;
  }
  if (!sortSupported) delete draft.storeSortOrder;
  return draft;
}

const mediaRecovery = createPendingRecovery(e1MediaCommands, {
  capability: () => "replay",
  explicitRejectionCode,
  canReplay: record => {
    const rights = currentRecoveryActor(record.actorId)?.authorities ?? [];
    return e1MediaHasOwner(record) && rights.includes("device_e1_read") && rights.includes("device_e1_write");
  },
});

export function E1Editor({ request, seriesCatalog, gates, currentPhaseId, writable, currentSku, onClose, onReview, onRevisionAccepted, busy, toast, onMediaChange, writeBlockedReason, refreshGuard }: {
  request: E1EditRequest | null; seriesCatalog?: ProductSeriesCatalog; gates: E1GenerationGateData | null; currentPhaseId: string; writable: boolean; currentSku?: OpsSku;
  refreshGuard: RefObject<((refresh: () => void) => void) | null>;
  onClose: () => void; onReview: (review: E1SkuReview) => void; onRevisionAccepted: () => void;
  busy: boolean; toast: (text: string) => void; onMediaChange: (inFlight?: string) => void; writeBlockedReason?: string;
}) {
  const actor = useAdminAuth(s => String(s.session?.adminId ?? ""));
  const operator = useAdminAuth(s => s.operator || s.session?.operator || s.session?.username || "");
  const canReadE2 = useAdminAuth(s => s.session?.authorities.includes("device_e2_read") ?? false);
  const [form, setForm] = useState<SkuForm>(EMPTY_SKU_FORM);
  const [original, setOriginal] = useState<OpsSku>();
  const [initialForm, setInitialForm] = useState("");
  const [media, setMedia] = useState<Media>(null);
  const [initialMedia, setInitialMedia] = useState("");
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [mediaPending, setMediaPending] = useState<E1MediaPending | null>(null);
  const [mediaRelease, setMediaRelease] = useState(false);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<File | null>(null);
  const requestRef = useRef(request);
  requestRef.current = request;
  const uploadBusy = useRef(false);
  const [pools, setPools] = useState<TaskPool[]>([]);
  const [labels, setLabels] = useState<string[]>([]);
  const [labelError, setLabelError] = useState("");
  // 页头「刷新」只问放弃还是继续（没有保存项）；导航和标签菜单「刷新」带保存项（OP-29）。
  const [leave, setLeave] = useState<{ intent: "leave" | "refresh"; save: boolean } | null>(null);
  const leaveResume = useRef<(() => void) | undefined>(undefined);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const editId = original?.id;
  const pendingMediaForEditor = () => request && e1PendingMediaFor(actor, request.sku?.id, request.draftId);
  const mediaBlocked = !!pendingMediaForEditor();
  const mediaRecoveryOnly = mediaBlocked && (!mediaPending || mediaPending.commandKey !== request?.mediaCommandKey);
  const seriesLocked = original?.seriesLocked === true;
  const series = seriesCatalog?.series ?? [];
  const selectedSeriesCode = form.catalogSeriesCode || form.seriesCode;
  const seriesChoices = skuSeriesChoices(form.tier, series, original)
    .filter(row => row.enabled || row.code === (original?.catalogSeriesCode ?? original?.seriesCode));
  const nav = useSectionNav(SECTIONS, { ready: !!request });
  const displayControlsSupported = gates?.storeDisplayControlsSupported === true;
  const sortSupported = gates?.storeSortOrderSupported === true;
  const draft = skuDraft(form, original, media, displayControlsSupported, sortSupported);
  draft.catalogSeriesName = series.find(row => row.code === selectedSeriesCode)?.name;
  const dirty = !!request && (JSON.stringify({ ...form, badgeKindChanged: false }) !== initialForm || form.badgeKindChanged && draft.badge !== original?.badge || imageIdentity(media) !== initialMedia);
  const latestChanged = !!original && !!currentSku?.updatedAt && original.updatedAt !== currentSku.updatedAt;
  // Untouched drafts count no change, even when a Chinese legacy preset would be saved in English (d191bf189).
  const changes = dirty ? e1SkuDiff(original, draft, form).filter(r => r.before !== r.after) : [];
  const update = (key: keyof SkuForm, value: string) => { setForm(f => ({ ...f, [key]: value })); setErrors(e => ({ ...e, [key]: "" })); };
  const preview = usePageRead();
  const refreshPreview = useCallback(async (assetId: string) => {
    const signal = preview.start();
    try {
      const asset = await readE1Preview(assetId, signal);
      if (signal?.aborted) return;
      setMedia(m => m?.assetId === assetId ? { ...m, src: asset.previewUrl, size: asset.sizeBytes ?? undefined } : m);
    } catch { if (!signal?.aborted) setMediaError("图片已保存，预览暂时显示不了；可重新加载图片。"); }
  }, [preview]);
  useEffect(() => {
    if (!request) return;
    const sku = request.sku, next = sku ? skuToForm(sku) : { ...EMPTY_SKU_FORM, allowedPoolCodes: [], unlock: gates?.phaseOrder[0] ?? "" };
    if (!sku && !displayControlsSupported) {
      next.displaySoldBase = "";
      next.liveActivityVisible = "";
    }
    if (request.unlock !== undefined) next.unlock = request.unlock;
    const originalMedia = skuMedia(sku);
    const restored = request.recovered;
    const restoredForm = restored && {
      ...next, ...restored.form,
      storeSortOrder: restored.mediaSku.storeSortOrder === undefined ? next.storeSortOrder : restored.form.storeSortOrder ?? String(restored.mediaSku.storeSortOrder),
      displaySoldBase: restored.mediaSku.displaySoldBase === undefined ? next.displaySoldBase : restored.form.displaySoldBase ?? String(restored.mediaSku.displaySoldBase),
      liveActivityVisible: restored.mediaSku.liveActivityVisible === undefined ? next.liveActivityVisible : restored.form.liveActivityVisible ?? String(restored.mediaSku.liveActivityVisible),
    };
    const mediaDraftForm = request.mediaDraftForm && { ...next, ...request.mediaDraftForm };
    if (!sku && displayControlsSupported && mediaDraftForm?.displaySoldBase === "" && mediaDraftForm.liveActivityVisible === "") {
      // 旧服务停用两项时都留空。有开关值的草稿仍按原输入恢复。
      mediaDraftForm.displaySoldBase = next.displaySoldBase;
      mediaDraftForm.liveActivityVisible = next.liveActivityVisible;
    }
    const merge = restored?.baseline && restoredForm && sku ? mergeSkuRevision(restored.baseline, sku, restoredForm, skuMedia(restored.mediaSku)) : null;
    const m = merge ? merge.mergedMedia : restored ? skuMedia(restored.mediaSku) : originalMedia;
    setOriginal(sku); setForm(merge?.merged ?? restoredForm ?? mediaDraftForm ?? next); setInitialForm(JSON.stringify(sku ? skuToForm(sku) : next));
    setMedia(m); setInitialMedia(imageIdentity(originalMedia)); setErrors({}); setTouched(new Set()); setLeave(null); setMediaError("");
    leaveResume.current = undefined;
    fileRef.current = null;
    setMediaPending(e1MediaCommands.list().find(r => r.commandKey === request.mediaCommandKey && r.actorId === actor && ownsMedia(r, request)) ?? null);
    if (m?.assetId) void refreshPreview(m.assetId);
    const controller = new AbortController();
    void Promise.allSettled([canReadE2 ? fetchTaskPools("DEVICE", controller.signal) : Promise.resolve([]), fetchSkuDatacenterLabels(controller.signal)]).then(([p, l]) => {
      if (controller.signal.aborted) return;
      setPools(p.status === "fulfilled" ? p.value : []);
      if (l.status === "fulfilled") { setLabels(l.value.filter(label => !containsHan(label))); setLabelError(""); } else setLabelError("建议暂不可用，可直接填写");
    });
    return () => { controller.abort(); preview.cancel(); };
  // Only an explicit open replaces the draft. Background reads never overwrite it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.nonce, actor, canReadE2, refreshPreview]);
  const guardActive = !!request && (dirty || mediaBusy || !!mediaPending || busy);
  useNavigationLeaveGuard(guardActive, ({ resume, cancel, intent }) => {
    if (busy || mediaBusy || uploadBusy.current || leave || leaveResume.current) { cancel(); return; }
    leaveResume.current = resume;
    setLeave({ intent: intent ?? "leave", save: true });
  });
  useEffect(() => {
    if (!request) return;
    refreshGuard.current = refresh => {
      if (busy || mediaBusy || uploadBusy.current || leave) return;
      if (!dirty) { refresh(); return; }
      leaveResume.current = refresh;
      setLeave({ intent: "refresh", save: false });
    };
    return () => { refreshGuard.current = null; };
  }, [request, refreshGuard, dirty, busy, mediaBusy, leave]);
  useEffect(() => {
    if (!media?.src.startsWith("blob:")) return;
    const src = media.src;
    return () => URL.revokeObjectURL(src);
  }, [media?.src]);

  const upload = async (record: E1MediaPending, file: File, retry: boolean) => {
    const editor = requestRef.current;
    if (!ownsMedia(record, editor) || retry && record.commandKey !== mediaPending?.commandKey || !writable || uploadBusy.current || record.actorId !== actor || isRetryExpired(record)) throw new Error(isRetryExpired(record) ? RETRY_EXPIRED_TEXT : "没有上传权限、原文件正在上传或账号不符");
    e1MediaCommands.remember(record.fingerprint, record.commandKey, record);
    if (!e1MediaCommands.isDurablyStored(record.fingerprint, record.commandKey)) { setMediaError("浏览器无法保存原上传，本次没有发送；请保留原文件核对。"); return; }
    uploadBusy.current = true; setMediaBusy(true); onMediaChange(record.commandKey); setMediaError("");
    try {
      const send = async (record: E1MediaPending) => {
        const body = new FormData(); body.append("file", file);
        const response = await guardedFetch(`/api/admin/media/uploads?${new URLSearchParams(record.params)}`, { method: "POST", body, headers: { "Idempotency-Key": record.commandKey }, cache: "no-store" });
        const raw: unknown = await response.json().catch(() => null);
        const result = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
        const data = result?.data && typeof result.data === "object" && !Array.isArray(result.data) ? result.data as Record<string, unknown> : null;
        const message = typeof result?.message === "string" ? result.message : "";
        const upstreamUnknown = response.headers.get("X-Nexion-Upstream-Outcome")?.toLowerCase() === "unknown";
        if (upstreamUnknown || !response.ok || result?.code !== 0 || !data || typeof data.assetId !== "string" || !data.assetId.trim() || typeof data.objectKey !== "string" || !data.objectKey.trim()
          || data.sizeBytes != null && (typeof data.sizeBytes !== "number" || !Number.isFinite(data.sizeBytes) || data.sizeBytes < 0)) {
          throw Object.assign(new Error(message || "上传结果未知，请保留原文件核对"), { status: response.status, apiCode: result?.code, backendMessage: message, unknownOutcome: upstreamUnknown || result?.unknownOutcome === true || !Number.isInteger(result?.code) || result?.code === 0 || Number(result?.code) >= 500 || response.status >= 500 || isIdempotencyOutcomeOpen(message) || response.status === 409 && (!message || message === "MEDIA_REQUEST_FAILED") });
        }
        return { assetId: data.assetId, objectKey: data.objectKey, size: data.sizeBytes == null ? record.size : data.sizeBytes as number };
      };
      const { assetId, objectKey, size } = await (retry ? mediaRecovery.replay(record, send) : send(record));
      if (requestRef.current?.nonce !== editor?.nonce || !ownsMedia(record, requestRef.current)) return;
      setMedia(m => ({ kind: record.kind, src: `/api/admin/media/uploads/${encodeURIComponent(assetId)}/content`, name: record.fileName, size, w: m?.w, h: m?.h, duration: m?.duration, assetId, objectKey }));
      mediaRecovery.settleAcknowledged(record); setMediaPending(null); fileRef.current = null; onMediaChange(); toast("已上传；商品关联仍需提交审批");
    } catch (error) {
      if (requestRef.current?.nonce !== editor?.nonce) return;
      const response = error as { status?: number; apiCode?: number; unknownOutcome?: boolean };
      if (!retry && !response.unknownOutcome && response.status !== undefined && isDeterministicRejection(response.status, response.apiCode)) { e1MediaCommands.forget(record.fingerprint, record.commandKey); setMediaPending(null); fileRef.current = null; }
      else setMediaPending(record);
      setMediaError(displayAdminError(error)); onMediaChange();
    } finally { uploadBusy.current = false; setMediaBusy(false); onMediaChange(); }
  };
  const pickMedia = async (file?: File) => {
    if (!file || !request || uploadBusy.current || !writable) return;
    if (mediaPending && mediaPending.commandKey !== request.mediaCommandKey) return;
    if (!mediaPending && pendingMediaForEditor()) {
      setMediaError(E1_PENDING_MEDIA);
      return;
    }
    const ext = file.name.split(".").pop()?.toLowerCase(), mime = file.type.toLowerCase();
    const kinds: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime" };
    if (!ext || !kinds[ext] || mime && mime !== kinds[ext]) { setMediaError("请上传匹配扩展名与类型的 JPG / PNG / WebP / GIF / MP4 / WebM / MOV"); return; }
    const kind = kinds[ext].startsWith("image/") ? "image" : "video";
    if (file.size > (kind === "image" ? 10 : 200) * 1024 * 1024) { setMediaError(kind === "image" ? "图片不能超过 10 MiB" : "视频不能超过 200 MiB"); return; }
    setMediaBusy(true);
    let record = mediaPending;
    try {
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())), b => b.toString(16).padStart(2, "0")).join("");
      if (requestRef.current?.nonce !== request.nonce) return;
      if (record) {
        if (!ownsMedia(record, request)) return;
        if (record.fileName !== file.name || record.size !== file.size || record.mime !== file.type || record.digest !== digest) { setMediaError("与原文件名称、类型、大小或摘要不一致；只能重新选择原文件核对"); return; }
      } else {
        const key = createA2CommandKey("e1-media"), fingerprint = `media|${actor}`;
        const params = { domain: "E", usage: kind === "video" ? "sku-video" : "sku-image", entityType: "SKU", entityId: editId || form.id.trim() || form.name.trim() || "draft-sku", operator };
        e1MediaCommands.remember(fingerprint, key, { actorId: actor, skuId: editId ?? "", draftId: request.draftId, draftForm: editId ? undefined : form, fileName: file.name, mime: file.type, size: file.size, digest, params, kind });
        if (!e1MediaCommands.isDurablyStored(fingerprint, key)) { e1MediaCommands.forget(fingerprint, key); throw new Error("浏览器无法保存原操作，本次没有上传"); }
        record = e1MediaCommands.list().find(r => r.commandKey === key)!;
      }
      setMediaPending(record); fileRef.current = file; onMediaChange(mediaPending ? undefined : record.commandKey);
      const src = URL.createObjectURL(file);
      setMedia(m => m?.assetId ? m : { kind, src, name: file.name, size: file.size });
      if (kind === "image") {
        const image = new Image(); image.onload = () => { setMedia(m => m && !m.assetId ? { ...m, w: image.width, h: image.height } : m); }; image.src = src;
      } else {
        const video = document.createElement("video"); video.preload = "metadata"; video.muted = true;
        video.onloadedmetadata = () => { setMedia(m => m && !m.assetId ? { ...m, w: video.videoWidth, h: video.videoHeight, duration: Number.isFinite(video.duration) ? video.duration : undefined } : m); video.removeAttribute("src"); video.load(); };
        video.src = src;
      }
      if (!mediaPending) await upload(record, file, false);
      else setMediaError("已核对原文件，现可按原文件重试");
    } catch (error) { setMediaError(displayAdminError(error)); }
    finally { setMediaBusy(false); }
  };
  const crop = async () => {
    if (!media || media.kind !== "image" || pendingMediaForEditor() || mediaPending || mediaBusy || !writable) return;
    setMediaBusy(true);
    try {
      const image = new Image(); image.crossOrigin = "anonymous";
      await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = reject; image.src = media.src; });
      const side = Math.min(image.width, image.height), canvas = document.createElement("canvas"); canvas.width = canvas.height = side;
      canvas.getContext("2d")!.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, side, side);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error("裁剪失败")), "image/png"));
      setMediaBusy(false);
      await pickMedia(new File([blob], `${media.name.replace(/\.[^.]+$/, "")}-1x1.png`, { type: "image/png" }));
    } catch { setMediaError("裁剪没有完成，原媒体保留；请稍后重试"); } finally { setMediaBusy(false); }
  };

  const adoptRevision = (latest: OpsSku, form: SkuForm, original: OpsSku, media: Media) => {
    const { merged, latest: latestForm, latestMedia, mergedMedia } = mergeSkuRevision(original, latest, form, media);
    setOriginal(latest);
    setInitialForm(JSON.stringify(latestForm));
    setForm(merged);
    setInitialMedia(imageIdentity(latestMedia));
    setMedia(mergedMedia);
    if (mergedMedia !== media && mergedMedia?.assetId) void refreshPreview(mergedMedia.assetId);
    setErrors({});
    onRevisionAccepted();
    return { form: merged, media: mergedMedia };
  };

  const reviewDraft = (form: SkuForm, original: OpsSku | undefined, media: Media, acceptedRevision = false, afterSubmitted?: () => void): boolean => {
    const e: Record<string, string> = {};
    if (!form.name.trim()) e.name = "请填写型号名称";
    if (!form.tier) e.tier = "请选择档位";
    if (!form.lifecycle) e.lifecycle = "请选择生命周期";
    if (!/^\d+(?:\.\d+)?$/.test(form.price.trim()) || Number(form.price) <= 0) e.price = "售价须为大于 0 的 USD 金额";
    const seriesError = validateSkuSeries(form, series, original);
    if (!seriesCatalog) e.seriesCode = "系列清单暂未读到，请刷新商品目录后重试";
    else if (seriesError) e.seriesCode = seriesError === "SKU_SERIES_DISABLED" ? "该系列已停用，请选择其他系列" : ADMIN_ERROR_MESSAGES[seriesError].replace(/。$/, "");
    if (form.datacenter.trim().length > 128) e.datacenter = "托管机房最多 128 字";
    if (original?.status === "on") {
      if (!form.allowedPoolCodes.length) e.allowedPoolCodes = "在售商品至少要选择一个任务等级";
      if (!form.monthlyTargetUsdt.trim()) e.monthlyTargetUsdt = "在售商品需要设置月收益目标";
    }
    if (original?.monthlyTargetUsdt != null && !form.monthlyTargetUsdt.trim() && form.monthlyTargetBandPct.trim()) e.monthlyTargetBandPct = "关闭目标时请使用关闭选项，同时清空允许波动";
    for (const key of ["phoneDailyEarn", "phoneDailyEarnNEX"] as const) {
      const raw = form[key].trim();
      if (raw && (!/^\d+(?:\.\d{1,6})?$/.test(raw) || raw.replace(".", "").replace(/^0+/, "").length > 18)) e[key] = "须为非负数，总精度最多 18 位、小数最多 6 位";
    }
    for (const key of ["dailyEarn", "dailyEarnNEX", "shareYieldMin", "shareYieldMax"] as const) if (form[key].trim() && !/^\d+(?:\.\d+)?$/.test(form[key].trim())) e[key] = "请填写有效的非负数";
    for (const key of ["aiImageGenPerMin", "aiLlmTokensPerSec", "aiVideoMinPerHour", "aiFineTuneMins"] as const) if (form[key].trim() && (!/^-?\d+$/.test(form[key].trim()) || BigInt(form[key]) < BigInt("-9223372036854775808") || BigInt(form[key]) > BigInt("9223372036854775807"))) e[key] = "请填写 64 位整数，不能含小数";
    for (const key of ["gateRankMin", "gateActiveDirectMin", "gateTeamComputePointsMin", "gateQuotaCap"] as const) if (form[key].trim() && !/^\d+$/.test(form[key].trim())) e[key] = "请填写非负整数";
    if (form.uptime.length > 64) e.uptime = "在线率最多 64 字";
    const invalidWarranty = warrantyError(form.warranty, original?.warranty ?? undefined);
    if (invalidWarranty) e.warranty = invalidWarranty;
    if (form.inventoryMode === "FINITE" && (!/^\d+$/.test(form.stock) || Number(form.stock) > 2147483647)) e.stock = "库存须为 0～2147483647 的整数";
    if (form.tier !== "Share" && form.inventoryMode === "UNLIMITED") e.inventoryMode = "仅共享份额可用不限库存";
    if (displayControlsSupported) {
      const displaySoldBaseError = validateSkuDisplaySoldBase(form.displaySoldBase);
      if (displaySoldBaseError) e.displaySoldBase = displaySoldBaseError;
    }
    if (sortSupported && parseSkuStoreSortOrder(form.storeSortOrder) === undefined) e.storeSortOrder = STORE_SORT_ERROR;
    const specError = validateSkuSpecs(form, original);
    if (specError) {
      const key = /GPU/.test(specError) ? "gpuCount" : /算力点/.test(specError) ? "computePoints" : /资料|HTTPS/.test(specError) ? "specDocumentUrl" : /波动/.test(specError) ? "monthlyTargetBandPct" : /托管/.test(specError) ? "datacenter" : /年奖励率/.test(specError) ? "shareYieldMin" : /每日收益/.test(specError) ? "dailyEarn" : "monthlyTargetUsdt";
      e[key] = specError;
    }
    // Removing a quota clears its entire tuple; the read-only sold value remains in the draft.
    const gateError = validateGateForm(form.gateQuotaCap.trim() ? form : { ...form, gateQuotaSold: "" });
    if (gateError) e[/阶段/.test(gateError) ? "unlock" : /周期/.test(gateError) ? "gateQuotaPeriod" : /会员/.test(gateError) ? "gateRankMin" : /直接/.test(gateError) ? "gateActiveDirectMin" : /算力点/.test(gateError) ? "gateTeamComputePointsMin" : "gateQuotaCap"] = gateError;
    if (gates?.skuReviewContractVersion !== 1) e.form = "商品审核暂时不可用，请刷新后重试；已填写的内容会保留";
    if (!writable) e.form = "当前不能提交，请核对权限和目录读取状态";
    if (pendingMediaForEditor() || mediaBusy || mediaPending || media && !media.assetId) e.media = E1_PENDING_MEDIA;
    if (!acceptedRevision && latestChanged) e.form = "商品已被别人改过，请先核对别人改了什么";
    for (const [key, label] of E1_APP_VISIBLE_FIELDS) {
      const error = appVisibleTextError(form[key], label);
      if (!error) continue;
      if (key === "power" && form.tier === "Share") {
        e.form ??= "这个共享份额商品已存的功耗说明含中文，本表改不了，请联系技术支持修改";
      } else {
        e[key] = error;
      }
    }
    const sku = skuDraft(form, original, media, displayControlsSupported, sortSupported);
    sku.catalogSeriesName = series.find(row => row.code === (form.catalogSeriesCode || form.seriesCode))?.name;
    Object.assign(e, productCopyErrors(form, sku));
    setErrors(e);
    if (Object.keys(e).length) {
      const first = Object.keys(e)[0];
      const section = BASIC_FIELDS.includes(first) ? "e1-basic" : STOCK_FIELDS.includes(first) ? "e1-stock" : ["gpu", "gpuCount", "power", "specDocumentTitle", "specDocumentUrl", "uptime", "warranty"].includes(first) || first.startsWith("ai") ? "e1-specs" : "e1-earnings";
      nav.select(section); return false;
    }
    if (original && !e1SkuDiff(original, sku, form).some(row => row.before !== row.after)) { toast("没有任何修改，无需提交"); return false; }
    setLeave(null);
    leaveResume.current = undefined;
    onReview({
      sku, beforeSku: original, form, afterSubmitted,
      acceptRevision: latest => {
        if (!original) return false;
        const merged = adoptRevision(latest, form, original, media);
        return reviewDraft(merged.form, latest, merged.media, true, afterSubmitted);
      },
      setSeriesError: message => setErrors(errors => ({ ...errors, seriesCode: message })),
    });
    return true;
  };
  const review = () => { reviewDraft(form, original, media); };
  const stay = () => { cancelPageDeparture(leaveResume.current); leaveResume.current = undefined; setLeave(null); };
  const discard = () => { const resume = leaveResume.current; leaveResume.current = undefined; setLeave(null); onClose(); resume?.(); };
  const close = () => { if (busy || mediaBusy) return; if (dirty) setLeave({ intent: "leave", save: true }); else onClose(); };
  const copyErrors = productCopyErrors(form, draft);
  const displaySoldBaseError = displayControlsSupported ? validateSkuDisplaySoldBase(form.displaySoldBase) : undefined;
  const inlineErrors: Record<string, string> = { ...copyErrors, warranty: warrantyError(form.warranty, original?.warranty ?? undefined) };
  if (displaySoldBaseError) inlineErrors.displaySoldBase = displaySoldBaseError;
  if (sortSupported && parseSkuStoreSortOrder(form.storeSortOrder) === undefined) inlineErrors.storeSortOrder = STORE_SORT_ERROR;
  for (const [key, label] of E1_APP_VISIBLE_FIELDS) {
    const error = appVisibleTextError(form[key], label);
    if (error && !(key === "power" && form.tier === "Share")) inlineErrors[key] ??= error;
  }
  // 字段错误离开字段或点过保存后才写在字段下（OP-15、VS-107）；字数和保存按钮的禁用原因照旧即时。
  const touch = (key: string) => setTouched(current => current.has(key) ? current : new Set(current).add(key));
  const shownError = (key: string) => errors[key] || (touched.has(key) ? inlineErrors[key] : undefined);
  const field = (key: keyof SkuForm, label: string, options: { number?: boolean; unit?: string; min?: number; max?: number; step?: number; hint?: string; help?: string; explain?: ReactNode; disabled?: boolean; required?: boolean; placeholder?: string } = {}) => <Field label={label} required={options.required} hint={options.hint} help={options.help} error={shownError(key)} explain={options.explain ?? `${label}是商品目录资料；批准后供之后的目录读取，不回写原订单。`}>
    {options.number ? <NumberInput className={key === "price" ? "e1-price-input" : undefined} aria-label={label} value={key === "warranty" && form.warranty === original?.warranty && warrantyMonths(form.warranty) === undefined ? "" : String(form[key])} onChange={e => update(key, e.target.value)} onBlur={() => touch(key)} unit={options.unit} min={options.min} max={options.max} step={options.step} disabled={options.disabled || busy} placeholder={options.placeholder} /> : <Input aria-label={label} value={String(form[key])} onChange={e => update(key, e.target.value)} onBlur={() => touch(key)} disabled={options.disabled || busy} placeholder={options.placeholder} />}
  </Field>;
  const blocked = !writable ? writeBlockedReason || "当前账号不能提交" : gates?.skuReviewContractVersion !== 1 ? "商品审核契约未读取，请刷新" : mediaBusy ? "媒体正在上传" : mediaBlocked || mediaPending ? E1_PENDING_MEDIA : Object.values(copyErrors)[0] ?? displaySoldBaseError ?? inlineErrors.storeSortOrder ?? (!dirty || original && !changes.length ? "没有修改" : undefined);
  const stockFilled = (form.inventoryMode === "UNLIMITED" || form.stock !== "") && (!displayControlsSupported || form.displaySoldBase !== "");
  const sectionItems = SECTIONS.map((s, index) => {
    const keys = index === 0 ? BASIC_FIELDS : index === 1 ? ["price", "computePoints", "allowedPoolCodes", "monthlyTargetUsdt", "monthlyTargetBandPct", "datacenter", "dailyEarn", "dailyEarnNEX", "phoneDailyEarn", "phoneDailyEarnNEX", "shareYieldMin", "shareYieldMax"] : index === 2 ? STOCK_FIELDS : ["gpu", "gpuCount", "power", "uptime", "warranty", "specDocumentTitle", "specDocumentUrl", "aiImageGenPerMin", "aiLlmTokensPerSec", "aiVideoMinPerHour", "aiFineTuneMins"];
    const invalid = keys.some(key => !!shownError(key));
    const state = invalid ? "有错误" : index === 0 ? form.name && form.tier && form.seriesCode && form.lifecycle ? "已填" : "待填" : index === 1 ? form.price && (!form.allowedPoolCodes.length || form.monthlyTargetUsdt) ? "已填" : "待填" : index === 2 ? stockFilled ? "已填" : "待填" : "选填";
    return { ...s, label: invalid ? s.label : `${s.label} · ${state}`, alert: invalid };
  });
  const recoveryBaseline = request?.recovered?.baseline;
  const comparisonBefore = latestChanged ? original : recoveryBaseline;
  const comparisonAfter = latestChanged ? currentSku : original;
  const othersChanges = comparisonBefore && comparisonAfter && comparisonBefore.updatedAt !== comparisonAfter.updatedAt
    ? e1ShownDiff(e1SkuDiff(comparisonBefore, comparisonAfter), comparisonBefore, comparisonAfter) : [];
  const hasTarget = form.monthlyTargetUsdt.trim() !== "";
  const canClear = original?.monthlyTargetUsdt != null && original.status !== "on" && !form.allowedPoolCodes.length;
  return <>
    <Drawer open={!!request} onClose={close} onInteractOutside={event => {
      const target = event.detail.originalEvent.target;
      if (dirty && target instanceof Element && target.closest("#e1-header-refresh")) event.preventDefault();
      else keepDraftForLeaveLink(event);
    }} title={editId ? "编辑商品" : "新增商品"} sub={original?.name ?? "草稿 · 批准后生效"} icon={Boxes} wide busy={busy || mediaBusy} explain="四区可直接定位，不需要依次下一步。上传仅保存媒体，商品内容须提交审批。" footer={<Decision note={original ? `${original.name} · ${changes.length} 项改动 · 批准后生效` : "新增商品草稿 · 批准后生效"} primary={<Button variant="primary" disabledReason={blocked} onBlockedClick={() => setTouched(new Set([...touched, ...Object.keys(inlineErrors)]))} onClick={review}>{editId ? "保存修改" : "提交确认"}</Button>} others={<Button disabled={busy || mediaBusy} onClick={close}>取消</Button>} />}>
      {errors.form && <Notice tone="warn" title={errors.form} />}
      {(latestChanged || othersChanges.length > 0) && <Notice tone="warn" title="商品已被别人改过，你填的内容还在" action={latestChanged && currentSku ? <Button size="sm" onClick={() => adoptRevision(currentSku, form, original, media)}>已核对，保留我的修改</Button> : undefined}><Facts><Fact k="别人保存于">{formatBusinessTimeCompact(comparisonAfter?.updatedAt, "—")}（{businessZone().label}）</Fact></Facts>{comparisonAfter && <Fold inset title="别人改了什么" summary="核对完整前后值"><DiffList rows={othersChanges} /></Fold>}</Notice>}
      <div className="e1-editor-shell"><div className="e1-editor-layout"><SectionNav label="商品编辑分区" items={sectionItems} nav={nav} /><div className="e1-editor-content">
        <EditorSection id="e1-basic" title="基本信息">
          <div className="rd-form-grid">{field("name", "型号名称", { required: true, placeholder: "UVELBox Pro v3", explain: APP_VISIBLE_TEXT_HINT })}<Field label="商品编号" explain="系统按档位和系列生成，创建后不能修改。"><Input aria-label="商品编号" value={editId ?? "批准后由系统生成"} readOnly /></Field>
            <Field label="档位" required error={errors.tier} explain="商品分类。共享份额可用不限库存，部分硬件参数收起后原值仍保留。"><Select aria-label="档位" required value={form.tier} onChange={v => setForm(f => ({ ...f, tier: v, inventoryMode: v === "Share" ? f.inventoryMode : "FINITE" }))} placeholder="请选择档位" options={[{ value: "Entry", label: "入门档" }, { value: "Pro", label: "专业档" }, { value: "Flagship", label: "旗舰档" }, { value: "Share", label: "共享份额" }]} /></Field>
            {seriesLocked
              ? <Field label="所属系列" error={errors.seriesCode} explain={original?.seriesCode ? "这件商品已有订单或已发出设备，系列已锁定，不能再改。其他资料可以照常修改。" : "这件商品已有订单或已发出设备，系列已锁定，这里补不了；请联系技术支持核对。"}><Input aria-label="所属系列" value={original?.catalogSeriesName ?? skuSeriesText(original?.seriesCode)} readOnly /></Field>
              : <Field label="所属系列" required error={errors.seriesCode} explain="决定设备的产能、可跑的任务和 App 里的设备分类。有订单或发出设备后就不能再改。"><Select aria-label="所属系列" required value={selectedSeriesCode} disabled={busy || !seriesCatalog || !original && !form.tier} onChange={code => {
                const selected = seriesChoices.find(row => row.code === code);
                if (selected) { update("catalogSeriesCode", code); update("seriesCode", selected.ruleFamily); }
              }} placeholder={!original && !form.tier ? "请先选择档位" : "请选择所属系列"}
                options={[...seriesChoices.map(row => ({ value: row.code, label: row.enabled ? row.name : row.name + "（已停用）" })),
                  ...selectedSeriesCode && !seriesChoices.some(row => row.code === selectedSeriesCode)
                    ? [{ value: selectedSeriesCode, label: series.find(row => row.code === selectedSeriesCode)?.name ?? skuSeriesText(form.seriesCode), disabled: true }]
                    : []]} /></Field>}
            <Field label="生命周期" required error={errors.lifecycle} explain="现行或已停产，与商城上下架状态独立。"><Select aria-label="生命周期" required value={form.lifecycle} onChange={v => update("lifecycle", v)} placeholder="请选择生命周期" options={[{ value: "active", label: "现行" }, { value: "legacy", label: "已停产" }]} /></Field>
            {sortSupported && field("storeSortOrder", "商城排序", { number: true, min: E1_STORE_SORT_MIN, max: E1_STORE_SORT_MAX, step: 1, required: true,
              hint: "填写整数，默认 0", explain: "批准后影响 App / H5 Lite「在售」的展示顺序。同为精选或同为普通商品时，数字越小越靠前。" })}
            <div className="e1-badge-fields">
              <Field label="营销角标" error={form.badgeKind !== "custom" ? shownError("badge") : undefined} explain="商品媒体旁的活动文字，批准后显示在商品卡。"><Select aria-label="营销角标" value={form.badgeKind} onChange={value => {
                setForm(draft => ({ ...draft, badgeKind: value as SkuForm["badgeKind"], badgeKindChanged: true }));
                setErrors(current => ({ ...current, badge: "" }));
              }} options={SKU_BADGE_OPTIONS} disabled={busy} /></Field>
              {form.badgeKind === "custom" && <Field label="自定义角标" required hint={`${[...skuBadgeValue("custom", form.badge) ?? ""].length}/${SKU_CUSTOM_BADGE_MAX_LENGTH}`} error={shownError("badge")} explain={APP_VISIBLE_TEXT_HINT}>
                <Input aria-label="自定义角标" value={form.badge} onChange={e => update("badge", e.target.value)} onBlur={() => touch("badge")} disabled={busy} placeholder="Limited offer" />
              </Field>}
            </div>
          </div>
          <div className="e1-tagline-fields">
            {field("taglineZh", SKU_TAGLINE_LABELS.zh, { hint: "选填，最多 255 字", explain: "App 界面是中文时显示。" })}
            {field("tagline", "英文标语", { placeholder: "Fully hosted personal AI hardware", help: "中文、越南语没填时，App 显示这句英文", explain: `${APP_VISIBLE_TEXT_HINT}。商品识别文案，批准后供商品卡和商品详情读取。` })}
            {field("taglineVi", SKU_TAGLINE_LABELS.vi, { hint: "选填，最多 255 字", explain: "App 界面是越南语时显示。" })}
          </div>
          <Field label="产品图 / 视频" error={errors.media} explain="图片≤10 MiB；视频≤200 MiB。直接上传不经审批；关联商品由商品提案批准，移除不删除原资源。">
            <label className="e1-upload" data-drag={drag ? "" : undefined} onDragOver={e => { e.preventDefault(); if (!mediaBusy) setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={e => { e.preventDefault(); setDrag(false); void pickMedia(e.dataTransfer.files[0]); }}>
              <input type="file" aria-label={mediaBusy ? "媒体上传中" : mediaPending ? "重新选择原文件" : "上传商品图片或视频"} accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" disabled={!writable || mediaBusy || busy || mediaRecoveryOnly} onChange={e => { void pickMedia(e.target.files?.[0]); e.currentTarget.value = ""; }} />
              <ImageIcon size={24} aria-hidden /><span>{mediaBusy ? "上传中…" : drag ? "松开即上传" : mediaPending ? "重新选择原文件核对" : "点击或拖拽图片/视频到此"}</span>
            </label>
          </Field>
          {mediaBusy && <Notice tone="neutral" title="媒体上传中"><progress className="e1-upload-progress" aria-label="媒体上传进度" /><p>正在处理文件并确认上传结果，请等待。</p></Notice>}
          {media && <div className="e1-editor-media">{media.src ? media.kind === "video" ? <video src={media.src} controls muted playsInline preload="metadata" onLoadedMetadata={e => { const v = e.currentTarget; setMedia(m => m ? { ...m, w: v.videoWidth, h: v.videoHeight, duration: Number.isFinite(v.duration) ? v.duration : undefined } : m); }} onError={() => setMediaError(media.assetId ? "视频已保存，预览暂时显示不了" : "视频暂时无法预览，请核对上传结果")} /> : <img src={media.src} alt="商品媒体预览" onLoad={e => { const i = e.currentTarget; setMedia(m => m ? { ...m, w: i.naturalWidth, h: i.naturalHeight } : m); }} onError={() => setMediaError(media.assetId ? "图片已保存，预览暂时显示不了" : "图片暂时无法预览，请核对上传结果")} /> : <BlockState compact state="error" title="图片已保存，预览暂时显示不了" />}
            <div className="e1-muted">{media.name} · {media.size == null ? "大小未读取" : `${e1Number(media.size)} 字节`} · {media.w && media.h ? `${media.w}×${media.h}px` : "尺寸未读取"}{media.kind === "video" && ` · ${media.duration == null ? "时长未读取" : `${e1Number(media.duration)} 秒`}`}</div>
            <div className="e1-table-actions">{media.assetId && <Button size="sm" onClick={() => void refreshPreview(media.assetId!)}>重新加载图片</Button>}{media.kind === "image" && media.w && media.h && Math.abs(media.w - media.h) > Math.max(media.w, media.h) * 0.02 && <Button size="sm" disabledReason={mediaBusy || mediaBlocked || mediaPending ? "先核对上传结果" : undefined} onClick={() => void crop()}>裁剪为 1:1</Button>}<Button size="sm" disabledReason={mediaBusy || mediaBlocked || mediaPending ? "先核对上传结果" : undefined} onClick={() => { if (!pendingMediaForEditor()) setMedia(null); }}>移除</Button></div>
          </div>}
          {mediaRecoveryOnly && <Notice tone="warn" title={E1_PENDING_MEDIA} />}
          {mediaError && !mediaBusy && <Notice tone="warn" title={mediaError} />}
          {mediaPending && !mediaRecoveryOnly && !mediaBusy && <Notice tone="warn" title="媒体上传结果未知" actionBelow action={<><Button disabledReason={mediaBusy ? "正在上传" : isRetryExpired(mediaPending) ? RETRY_EXPIRED_TEXT : !fileRef.current ? "请重新选择原文件核对摘要" : mediaRecovery.state(mediaPending).replayBlock ? "原上传不能重试" : undefined} onClick={() => fileRef.current && void upload(mediaPending, fileRef.current, true)}>按原文件重试</Button>{mediaRecovery.state(mediaPending).replayRejection && <Button onClick={() => setMediaRelease(true)}>核实后解除</Button>}</>}><p>{isRetryExpired(mediaPending) ? RETRY_EXPIRED_TEXT : "只能用原文件按原操作重试；换新文件不能代替原操作。"}</p><p>如果上传的是裁剪图，它是页面生成的图片，刷新后无法用原图原样重试。请到商品详情核对图片是否已更新；已更新时，按本页现有条件解除原操作记录；未更新或无法解除时，请联系技术核查。</p><Fold inset title="原上传与技术信息" summary={mediaPending.fileName}><pre className="e1-raw">{JSON.stringify(mediaPending, null, 2)}</pre></Fold></Notice>}
        </EditorSection>
        <EditorSection id="e1-earnings" title="收益与任务">
          <div className="rd-form-grid">{field("price", "售价(USD)", { number: true, unit: "USD", min: 0, required: true, explain: "购买一件商品的目录价，批准后影响新交易；原订单快照不回写。" })}{field("computePoints", "每件算力点", { number: true, min: 0, step: 1, help: editId ? "留空保留原值；0 为真实零" : "留空按售价 × 10", explain: "购买一件计入团队的点数，最多18位非负整数，只影响之后的新订单快照；App为0时当前隐藏。" })}</div>
          <CheckGroup legend="任务等级" explain="等级只决定跑什么任务；每单收益按月目标配平。已发布策略决定用户端等级文字，未批准的草稿不生效。" summary={`${form.allowedPoolCodes.length} 级已选`}>{E1_LEVELS.map(level => <Check key={level.key} label={`${level.label} ${level.name}`} explain={pools.find(p => p.code === level.key) ? `该等级当前启用 ${pools.find(p => p.code === level.key)!.enabledCount} 个任务；数量不决定是否可选。` : "固定设备任务等级，可自由选择，不依赖任务池读取权限。"} checked={form.allowedPoolCodes.includes(level.key)} onChange={e => setForm(f => ({ ...f, allowedPoolCodes: e.target.checked ? [...f.allowedPoolCodes, level.key] : f.allowedPoolCodes.filter(c => c !== level.key) }))} />)}</CheckGroup>
          {errors.allowedPoolCodes && <Notice tone="warn" title={errors.allowedPoolCodes} />}
          <div className="e1-draft-preview"><span className="e1-muted">本次草稿 · App 等级文字预览<Explain label="等级文字显示位置" content="批准发布后的等级文字由用户端本地化；商品卡、详情、组合购买与活动组合均可读取。空等级隐藏此句，不代表设备能运行任务。" /></span><LevelStrip label="本次草稿任务等级" levels={E1_LEVELS} selectedKeys={form.allowedPoolCodes} /><strong>{form.allowedPoolCodes.length ? `可运行${E1_LEVELS.filter(l => form.allowedPoolCodes.includes(l.key)).map(l => l.name).join(" / ")} AI算力任务` : "未配置任务等级；App 不显示这句"}</strong></div>
          <div className="rd-form-grid">{field("monthlyTargetUsdt", "月收益目标（USDT）", { number: true, min: 1, max: 1000000, step: 0.01, required: original?.status === "on", hint: "1～1,000,000", help: "最多 2 位小数", explain: "持续运行的设备月预估边界。设备月从购入日、缺失时从激活日起算；停跑不补发，已冻结任务不重算。" })}{field("monthlyTargetBandPct", "允许波动 %", { number: true, min: 1, max: 50, step: 0.1, disabled: !hasTarget, hint: "1～50%", help: "最多 1 位小数", explain: "目标 ×（1±波动）是配置范围，不是到账保证；提高上界时会检查兑付覆盖率。" })}</div>
          {canClear && <Check label="关闭已有月收益目标，改用兼容展示值" checked={!hasTarget} onChange={e => setForm(f => ({ ...f, monthlyTargetUsdt: e.target.checked ? "" : String(original!.monthlyTargetUsdt), monthlyTargetBandPct: e.target.checked ? "" : String(original!.monthlyTargetBandPct) }))} />}
          {form.allowedPoolCodes.length > 0 && !hasTarget && <Notice tone="warn" title="已选任务等级，必须填写月收益目标" />}
          {hasTarget && Number(form.monthlyTargetUsdt) >= 1 && Number(form.monthlyTargetBandPct) >= 1 && Number(form.monthlyTargetBandPct) <= 50 && <div className="e1-draft-preview"><span className="e1-muted">本次草稿 · 配置边界</span><E1TargetRange sku={draft} /></div>}
          <Field label="托管机房" error={shownError("datacenter")} hint="选填，最多 128 字" explain="新设备交付时按页头「托管机房」清单分配，实际机房记在设备上。这里只做记录，App 不显示，可以留空；填写时用英文。"><Input aria-label="托管机房" list="e1-hosting-labels" maxLength={128} value={form.datacenter} placeholder="可留空" onChange={e => update("datacenter", e.target.value)} onBlur={() => touch("datacenter")} /><datalist id="e1-hosting-labels">{labels.map(label => <option key={label} value={label} />)}</datalist></Field>
          {labelError && <span className="e1-muted">{labelError}</span>}
          <div className="rd-form-grid">{form.tier !== "Share" ? <>
            {!hasTarget && field("dailyEarn", "每日收益 USDT", { number: true, min: 0, step: 0.000001, help: original?.monthlyTargetUsdt != null ? "关闭月目标时须在同一申请中手填" : "兼容展示值" })}
            {field("dailyEarnNEX", "每日收益 UVT", { number: true, min: 0, explain: "付费激活的设备每个 UTC 日首个任务完成时发一次，按购买时的每日 UVT 和当时产能计算；只影响新订单，手机和 Cloud Share 不适用。礼品码试用设备同样按 UTC 日发放，每日 UVT 按领取时的值，改动只影响之后新领取的。" })}{field("phoneDailyEarn", "手机每日收益 USDT", { number: true, min: 0, step: 0.000001, hint: "选填", help: "留空时不显示对比" })}{field("phoneDailyEarnNEX", "手机每日收益 UVT", { number: true, min: 0, step: 0.000001, hint: "选填，最多 6 位小数" })}
          </> : <>{!hasTarget && <>{field("shareYieldMin", "共享份额参考年奖励率下限 %", { number: true, min: 0 })}{field("shareYieldMax", "共享份额参考年奖励率上限 %", { number: true, min: 0 })}</>}{field("dailyEarnNEX", "每日额外发放 UVT", { number: true, min: 0 })}</>}</div>
          {hasTarget && <Facts><Fact k="派生日均"><E1Amount value={draft.derivedDailyEarnUsdt} unit="USDT/天" /></Fact>{form.tier === "Share" && <><Fact k="派生年率下限"><E1Amount value={draft.derivedShareYieldMinPct} precision={e1Precision([draft.derivedShareYieldMinPct, draft.derivedShareYieldMaxPct])} unit="%" /></Fact><Fact k="派生年率上限"><E1Amount value={draft.derivedShareYieldMaxPct} precision={e1Precision([draft.derivedShareYieldMinPct, draft.derivedShareYieldMaxPct])} unit="%" /></Fact></>}</Facts>}
          {Number(form.price) > 0 && draft.dailyEarn > 0 && <Fold inset title="旧参考测算" summary="参考口径未换汇" explain="沿旧公式保留参考测算。USD售价与USDT日均未换汇，不是实际利润。手机基准固定0.08，不是「手机算力配置」的当前档。"><Facts><Fact k="参考回本天数">≈ <E1Amount value={Number(form.price) / draft.dailyEarn} unit="天" /></Fact><Fact k="首年净额旧算式"><E1Amount value={draft.dailyEarn * 365 - Number(form.price)} />（USDT日均×365 − USD售价）</Fact><Fact k="参考年率">≈ <E1Amount value={draft.dailyEarn * 365 / Number(form.price) * 100} unit="%" /></Fact><Fact k="固定手机基准比">≈ <E1Amount value={draft.dailyEarn / 0.08} unit="倍" /></Fact><Fact k="售价输入" unit="USD"><E1Amount value={form.price} /></Fact><Fact k="日均输入" unit="USDT/天"><E1Amount value={draft.dailyEarn} precision={e1Precision([draft.dailyEarn, 0.08])} /></Fact><Fact k="固定手机基准" unit="USDT/天"><E1Amount value={0.08} precision={e1Precision([draft.dailyEarn, 0.08])} /></Fact></Facts></Fold>}
        </EditorSection>
        <EditorSection id="e1-stock" title="库存与购买条件">
          <div className="rd-form-grid">
            <Field label="库存模式" error={errors.inventoryMode} explain="库存是当前剩余量；不限库存仅适用于非实物共享份额，销量仍累计。">{form.tier === "Share" ? <Select aria-label="库存模式" value={form.inventoryMode} onChange={v => setForm(f => ({ ...f, inventoryMode: v, stock: v === "UNLIMITED" ? "" : f.stock }))} options={[{ value: "FINITE", label: "有限库存（卖一件少一件）" }, { value: "UNLIMITED", label: "不限库存（非实物份额）" }]} /> : <Input aria-label="库存模式" value="有限库存（卖一件少一件）" readOnly />}</Field>
            {form.inventoryMode !== "UNLIMITED" && field("stock", "库存", { number: true, min: 0, max: 2147483647, step: 1, required: true, help: "0 表示售罄，不会自动下架" })}
          </div>
          <div className="rd-form-grid">
            <Field label="累计销量" explain={<><p>已付款订单等交易累计的真实销量，系统自动维护，这里不能改。</p><p>展示基础销量只改 App / H5 Lite 上看到的数，销量统计、库存和配额各按原来的算法，不受它影响。</p></>}><Input aria-label="累计销量" value={original?.sold == null ? original ? "— · 未读取" : "0" : e1Number(original.sold)} readOnly /></Field>
            {field("displaySoldBase", "展示基础销量", { number: true, unit: "件", min: 0, max: E1_DISPLAY_SOLD_BASE_MAX, step: 1, disabled: !displayControlsSupported, required: displayControlsSupported, hint: "0–9,999,999",
              help: displayControlsSupported && !displaySoldBaseError && (!original || original.sold != null) ? `批准后，App / H5 Lite「累计已售」按 ${e1Number((original?.sold ?? 0) + Number(form.displaySoldBase))} 件计` : undefined,
              explain: <><p>「累计已售」= 累计销量 + 这个数。只用于展示，不计入销量统计、库存和配额。填整数，0 表示不加。</p><p>显示位置：App / H5 Lite 商城 › 商品详情，价格下方；商品图左下角的「在看」「24h 售出」「30 分钟售出」也按这个合计推算。</p><p>满 100 件后 App 按档位显示，如 3,014 显示为 3.0K+。</p><p>随这次修改提交审批，批准后生效。</p></> })}
          </div>
          <Check label="显示购买动态" checked={displayControlsSupported ? form.liveActivityVisible === "true" : true} disabled={!displayControlsSupported || busy} onChange={e => update("liveActivityVisible", String(e.target.checked))}
            help={displayControlsSupported ? undefined : "展示基础销量和购买动态目前还不支持，暂时不能改"}
            explain={<><p>商品图左下角滚动的「在看」「24h 售出」「30 分钟售出」。关掉后这件商品不显示这一块，「累计已售」照常显示。</p><p>显示位置：App / H5 Lite 商城 › 商品详情，商品图左下角。</p><p>随这次修改提交审批，批准后生效；不影响销量统计和购买。</p></>} />
          <Check label="免费试用设置可选" checked={form.trialEligible === "true"} onChange={e => update("trialEligible", String(e.target.checked))} explain="只控制「免费试用设置」能不能选这件商品；礼品码试用选品不看这项。只有有限库存的硬件设备能选，共享份额不行。勾上不会自动开始试用，也不改已有的试用。" />
          {form.tier !== "Share" && <Field label="开放阶段" required error={errors.unlock} explain="商品允许开放的阶段，须与上架规则一致。不能在此推进平台阶段。">{gates?.phaseOrder.length === 1 ? control => <div className="e1-table-actions"><Input {...control} aria-label="开放阶段" readOnly value={form.unlock ? gates.phases.find(p => p.p === form.unlock)?.label || form.unlock : "尚未选择开放阶段"} /><Button size="sm" onClick={() => update("unlock", gates.phaseOrder[0])}>选择 {gates.phases.find(p => p.p === gates.phaseOrder[0])?.label || gates.phaseOrder[0]}</Button></div> : <Select aria-label="开放阶段" required value={form.unlock} disabled={!gates?.phaseOrder.length} onChange={v => update("unlock", v)} placeholder={gates?.phaseOrder.length ? "请选择开放阶段" : "请先配置阶段"} options={gates?.phaseOrder.map(id => ({ value: id, label: `${gates.phases.find(p => p.p === id)?.label || id}${id === currentPhaseId ? " · 当前阶段" : ""}` })) ?? []} />}</Field>}
          <Field label="购买条件类型" explain="限制哪些用户可购买；无用户条件仍可独立设置销售配额。"><Select aria-label="购买条件类型" value={form.gateType} onChange={v => update("gateType", v)} options={[{ value: "none", label: "无用户条件" }, { value: "activeDirect", label: "活跃直接邀请人数" }, { value: "rank", label: "最低会员等级" }, { value: "combo", label: "组合条件（会员等级 / 直接邀请 / 团队算力点）" }]} /></Field>
          <div className="rd-form-grid">{(form.gateType === "rank" || form.gateType === "combo") && field("gateRankMin", "最低会员等级", { number: true, min: 0, max: 8, step: 1, help: "0～8；0 为不设条件" })}{(form.gateType === "activeDirect" || form.gateType === "combo") && field("gateActiveDirectMin", "活跃直接邀请人数", { number: true, min: 0, max: 1000000, step: 1, help: "0～1,000,000 的整数" })}{form.gateType === "combo" && field("gateTeamComputePointsMin", "团队算力点", { number: true, min: 0, step: 1, help: "非负整数，0 为不设条件" })}
            {form.gateType === "combo" && <Field label="多条件关系" explain="全部满足是all；任一满足是either。"><Select aria-label="多条件关系" value={form.gateMode} onChange={v => update("gateMode", v)} options={[{ value: "all", label: "全部满足" }, { value: "either", label: "任一满足" }]} /></Field>}
            {field("gateQuotaCap", "销售配额上限", { number: true, min: 1, step: 1, help: "留空不限量；有值时不小于已有售量" })}
            <Field label="配额已售数量" explain="只读，保存时不变。计入这组配额的件数，不含待付款；去掉上限后这个数不再保留。"><Input aria-label="配额已售数量" value={form.gateQuotaSold || "— · 未配置"} readOnly /></Field>
          </div>
          {(form.gateType !== "none" || form.gateQuotaCap) && <>
            <Field label="售卖统计周期" error={errors.gateQuotaPeriod} explain="当前只支持不分周期累计。旧按月值必须人工改选后提交。">{form.gateQuotaPeriod === "month" ? <Select aria-label="售卖统计周期" value={form.gateQuotaPeriod} onChange={v => update("gateQuotaPeriod", v)} options={[{ value: "month", label: "按月统计（已停用）" }, { value: "lifetime", label: "不分周期（累计）" }]} /> : <Input aria-label="售卖统计周期" value="不分周期（累计）" readOnly />}</Field>
            {form.gateQuotaPeriod === "month" && <Notice tone="warn" title="按月统计已停用，现在不能购买；改为不分周期后保存" />}
            <Field label="购买条件是否生效" explain="不生效时不检查上面的用户条件和配额；库存另算。"><Select aria-label="购买条件是否生效" value={form.gateEnforce} onChange={v => update("gateEnforce", v)} options={[{ value: "true", label: "生效：按上面的条件和配额限制购买" }, { value: "false", label: "不生效：不检查条件和配额" }]} /></Field>
          </>}
        </EditorSection>
        <EditorSection id="e1-specs" title="规格与资料">
          <div className="rd-form-grid">{field("gpu", "GPU 型号（单卡）", { placeholder: "RTX 4090", explain: APP_VISIBLE_TEXT_HINT })}{field("gpuCount", "GPU 数量", { number: true, min: 1, max: 1024, step: 1, help: "1～1024，须同时填写单卡型号" })}{form.tier === "Share" ? field("vram", "显存", { placeholder: "不适用（共享份额）", explain: "共享份额不是独立设备，没有显存；留空时 App 显示「不适用」。" }) : field("vram", "显存")}
            {form.tier !== "Share" && <>{field("hashRate", "算力")}{field("power", "功耗 / 功率说明", { placeholder: "1,800 W (combined GPU rated)", help: `${APP_VISIBLE_TEXT_HINT}，如 1,800 W`, explain: <><span className="rd-keep">只能用下面几种写法，数值大于 0。</span><span className="rd-keep">写成别的，用户下单后设备会交付失败。</span><br />{E1_POWER_FORMATS.map((format, index) => <span key={format}>{index ? "、" : ""}<span className="rd-keep">{format}</span></span>)}</> })}</>}
            {field("uptime", "在线率", { hint: "最多64字", placeholder: "99.9%", explain: APP_VISIBLE_TEXT_HINT })}{field("warranty", "质保期限（月）", { number: true, min: 0, step: 1, placeholder: "24", help: form.warranty && form.warranty === original?.warranty && warrantyMonths(form.warranty) === undefined ? `原质保条款：${form.warranty}。填写月数可替换。` : undefined })}
            {form.tier !== "Share" && <>{field("aiImageGenPerMin", "图像生成 张/分钟", { number: true, step: 1 })}{field("aiLlmTokensPerSec", "大模型推理（词元/秒）", { number: true, step: 1 })}{field("aiVideoMinPerHour", "每小时可渲染视频时长（分钟）", { number: true, step: 1 })}{field("aiFineTuneMins", "LoRA 微调（分钟）", { number: true, step: 1 })}</>}
          </div>
          {form.warranty && form.warranty === original?.warranty && warrantyMonths(form.warranty) === undefined && <Button size="sm" disabled={busy} onClick={() => update("warranty", "")}>清除原质保条款</Button>}
          {field("specDocumentTitle", "资料名称", { hint: "最多200字", placeholder: "Manufacturer specifications", explain: `${APP_VISIBLE_TEXT_HINT}。商品外部资料的入口名称；批准后商品详情在名称与安全链接同时存在时显示。` })}
          {field("specDocumentUrl", "资料链接", { hint: "HTTPS，最多2048字", help: "不能含账号密码；同时清空名称和链接可移除", explain: "公开资料的HTTPS地址，不会自动下载或审核链接内容。" })}
          <Field label="特性清单 · 每行一条" explain="商品特性文字，批准后供目录读取；逐行去除空行。"><Textarea aria-label="特性清单 · 每行一条" value={form.features} onChange={e => update("features", e.target.value)} /></Field>
          <Fold inset title="保留的历史资料" summary="原快照随完整商品保留"><Facts><Fact k="历史算力标记">{original?.aiUnlocks || "—"}</Fact><Fact k="评分与评价">{e1Number(original?.rating)} / {e1Number(original?.reviews)}</Fact><Fact k="代际">{e1Number(original?.generation)}</Fact><Fact k="替代商品">{original?.supersededBy || "—"}</Fact><Fact k="置换折扣"><E1Amount value={original?.tradeinDiscount} /></Fact><Fact k="历史标签">{original?.tag || "—"}</Fact></Facts></Fold>
        </EditorSection>
      </div></div></div>
    </Drawer>
    <LeaveDialog guard={{ asking: !!leave, stay, discard, startSave: () => () => {} }} intent={leave?.intent}
      description={`${leave?.intent === "refresh" ? "刷新" : "离开"}后这次的修改不会保留。已上传的媒体资源不删除。`}
      saveName="提交审批后继续" saveBlocked={blocked} onSave={leave?.save ? () => reviewDraft(form, original, media, false, leaveResume.current) : undefined} />
    {mediaRelease && mediaPending && <ReleaseModal label={`${mediaPending.fileName} · 媒体上传`} onCancel={() => setMediaRelease(false)} onConfirm={() => { if (!mediaRecovery.releaseRejectedReplay(mediaPending)) return; setMediaPending(null); fileRef.current = null; setMediaRelease(false); onMediaChange(); }} />}
  </>;
}
