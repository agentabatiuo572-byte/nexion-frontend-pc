"use client";

/**
 * H7 新增、编辑代金券的填写抽屉：左边按券的类型切换要填的项，右边随填随看「这张券最后是什么意思」。
 * 收集表单值并在进入确认前检查（使用和原 voucher-config 表单同样的键和字符串值）；
 * 点「下一步」后由页面打开确认框写理由，提交内容仍由页面原来的 parseVoucher 生成。
 */
import { useMemo, useState, type ReactNode } from "react";
import { BellOff, CircleSlash, Layers, Lock, Ticket } from "lucide-react";
import { Button, Check, CheckGroup, Decision, Drawer, Field, Fold, Input, Notice, NumberInput, Segments, StatusTag } from "@/app/components/rd";
import { displayAdminError } from "@/lib/admin/error-messages";
import { h7DateFacts, h7Stamp, h7EditedDateMs, H7_TIME_ZONE } from "@/lib/admin/h7-voucher-time";
import { validateH7VoucherMoneyPrecision } from "@/lib/admin/h7-voucher-money";
import { MergeNotice } from "../i-tabs/i5-writes";
import { H4StaleNote } from "./h4-legacy-parts";
import { AUDIENCE_LABEL, SURFACE_LABEL, UNIT, VoucherFace, WHEEL_ONLY_TEXT, amountText, countText, voucherSentence, startText, endText, type H7Voucher } from "./h7-voucher-parts";

export type H7FormValue = Record<string, string>;
/** 3c2031d4：「可拆分」已停用，新的勾选会被拒；编辑时只显示以前存的值。券都是整张核销。 */
export const SPLIT_RETIRED_HELP = "只显示以前存的值；代金券都是整张核销。";
const SURFACES = ["home", "store", "me", "earn"] as const;

/** 和原 voucher-config 表单 initBusinessForm 同样的初值（新增用默认值，编辑用当前值）。 */
export function initialForm(v?: H7Voucher, toDateInput?: (ms: number) => string): H7FormValue {
  if (!v || !toDateInput) {
    return { name: "", type: "fixed", amountUSD: "", percent: "", minPurchaseUSD: "", maxDiscountUSD: "", issuanceLimit: "0", applicableSkus: "", claimSurfaces: "", audience: "all", status: "active", startDate: "", endDate: "", popupEnabled: "true", popupCadenceEnabled: "true", popupDelayMs: "1300", popupCooldownHours: "24", popupMaxPerSession: "1", stackWithTrial: "false", stackWithOthers: "false", splittable: "false" };
  }
  return {
    name: v.name,
    type: v.type,
    amountUSD: v.amountUSD != null ? String(v.amountUSD) : "",
    percent: v.percent != null ? String(v.percent) : "",
    minPurchaseUSD: v.minPurchaseUSD != null ? String(v.minPurchaseUSD) : "",
    maxDiscountUSD: v.maxDiscountUSD != null ? String(v.maxDiscountUSD) : "",
    issuanceLimit: String(v.issuanceLimit),
    applicableSkus: v.applicableSkus.join(","),
    claimSurfaces: v.claimSurfaces.join(","),
    audience: v.audience,
    status: v.status,
    startDate: toDateInput(v.startAt),
    endDate: toDateInput(v.endAt),
    popupEnabled: v.popupEnabled ? "true" : "false",
    popupCadenceEnabled: v.popupCadenceEnabled ? "true" : "false",
    popupDelayMs: String(v.popupDelayMs),
    popupCooldownHours: String(v.popupCooldownHours),
    popupMaxPerSession: String(v.popupMaxPerSession),
    stackWithTrial: v.stackWithTrial ? "true" : "false",
    stackWithOthers: v.stackWithOthers ? "true" : "false",
    splittable: v.splittable ? "true" : "false",
  };
}

/** 按字段归位；金额精度和输入提示、提交前检查保持一致。 */
export function formErrors(state: H7FormValue, original?: H7Voucher): Record<string, string> {
  const e: Record<string, string> = {};
  if (!state.name?.trim()) e.name = "请填写名称";
  if (!state.type?.trim()) e.type = "请选择类型";
  if (!state.audience?.trim()) e.audience = "请选择发给谁";
  if (!state.status?.trim()) e.status = "请选择状态";
  if (state.type === "fixed") {
    const a = Number(state.amountUSD);
    if (!Number.isFinite(a) || a < 1 || a > 1_000_000) e.amountUSD = `面额要填 1–1,000,000 ${UNIT}`;
  } else if (state.type === "percent") {
    const p = Number(state.percent);
    if (!Number.isInteger(p) || p < 1 || p > 99) e.percent = "要填 1–99 的整数";
  }
  for (const key of ["amountUSD", "minPurchaseUSD", "maxDiscountUSD"] as const) {
    if (key === "amountUSD" && state.type !== "fixed") continue;
    const hint = precisionHint(state[key]);
    if (hint && !e[key]) e[key] = hint;
  }
  for (const key of ["minPurchaseUSD", "maxDiscountUSD"] as const) {
    if (!state[key]?.trim() || e[key]) continue;
    const amount = Number(state[key]);
    if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) {
      e[key] = `${FIELD_LABEL[key]}要填 0–10,000,000 ${UNIT}`;
    }
  }
  const startAt = h7EditedDateMs(state.startDate, original?.startAt);
  const endAt = h7EditedDateMs(state.endDate, original?.endAt, true);
  if (startAt > 0 && endAt > 0 && endAt < startAt) {
    e.dateRange = displayAdminError("VOUCHER_TIME_RANGE_INVALID");
  }
  const surfs = (state.claimSurfaces ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (surfs.some((s) => !(SURFACES as readonly string[]).includes(s))) e.claimSurfaces = "领取入口只能选首页、商城、我的、收益";
  const issuanceLimit = Number(state.issuanceLimit);
  if (!Number.isSafeInteger(issuanceLimit) || issuanceLimit < 0 || issuanceLimit > 10_000_000) e.issuanceLimit = "要填 0–10,000,000 的整数";
  const delay = Number(state.popupDelayMs), cooldown = Number(state.popupCooldownHours), cap = Number(state.popupMaxPerSession);
  if (!Number.isSafeInteger(delay) || delay < 0 || delay > 60000) e.popupDelayMs = "要填 0–60,000 的整数";
  if (!Number.isSafeInteger(cooldown) || cooldown < 0 || cooldown > 720) e.popupCooldownHours = "要填 0–720 的整数";
  if (!Number.isSafeInteger(cap) || cap < 1 || cap > 10) e.popupMaxPerSession = "要填 1–10 的整数";
  return e;
}

/** 填写提示和「下一步」共用提交前的精度检查（a38c7676），不先 Number 化或舍入。 */
function precisionHint(raw: string | undefined) {
  try { validateH7VoucherMoneyPrecision({ type: "fixed", amountUSD: raw }); return undefined; }
  catch { return "最多 6 位小数"; }
}

const list = (csv: string | undefined) => (csv ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const num = (s: string | undefined) => (s && s.trim() !== "" && Number.isFinite(Number(s)) ? Number(s) : undefined);
/** 预览、字段帮助和实际提交使用同一套北京时间整日换算。 */
const dateStamp = (date: string, toMs: (date: string, end?: boolean) => number, end = false) => { const ms = toMs(date, end); return ms ? h7Stamp(ms) : ""; };

/** 填写中的值拼成一张券的样子，给预览用；不进提交。 */
function previewVoucher(state: H7FormValue, toMs: (date: string, end?: boolean) => number, original?: H7Voucher) {
  return {
    type: state.type === "percent" ? "percent" as const : "fixed" as const,
    amountUSD: num(state.amountUSD),
    percent: num(state.percent),
    minPurchaseUSD: num(state.minPurchaseUSD) ?? 0,
    maxDiscountUSD: num(state.maxDiscountUSD) ?? 0,
    applicableSkus: list(state.applicableSkus),
    audience: state.audience === "new" ? "new" as const : "all" as const,
    startAt: original ? h7EditedDateMs(state.startDate, original.startAt) : toMs(state.startDate),
    endAt: original ? h7EditedDateMs(state.endDate, original.endAt, true) : toMs(state.endDate, true),
  };
}

const FIELD_LABEL: Record<string, string> = {
  name: "名称", type: "类型", amountUSD: "面额", percent: "减百分之几", minPurchaseUSD: "使用门槛", maxDiscountUSD: "最多减", issuanceLimit: "发行上限",
  applicableSkus: "适用商品", claimSurfaces: "领取入口", audience: "发给谁", status: "状态", startDate: "开始", endDate: "结束",
  popupEnabled: "参与首页弹窗", popupCadenceEnabled: "弹窗节奏开关", popupDelayMs: "进入后多久弹出", popupCooldownHours: "再次弹出间隔", popupMaxPerSession: "单次打开最多弹出",
  stackWithTrial: "可与试用收益叠加", stackWithOthers: "可与其它优惠叠加", splittable: "可拆分",
};
/** businessValue → H7Voucher(逗号串拆 SKU/入口 · 日期转 ms · 数值清洗)。 */
export function parseVoucher(bv: Record<string, string>, id: string, version = 1, original?: H7Voucher): H7Voucher {
  const type: H7Voucher["type"] = bv.type === "percent" ? "percent" : "fixed";
  const skus = (bv.applicableSkus ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const surfaces = (bv.claimSurfaces ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return {
    id,
    name: bv.name?.trim() ?? "",
    type,
    amountUSD: type === "fixed" ? Number(bv.amountUSD) || 0 : undefined,
    percent: type === "percent" ? Number(bv.percent) || 0 : undefined,
    minPurchaseUSD: Number(bv.minPurchaseUSD) || 0,
    maxDiscountUSD: Number(bv.maxDiscountUSD) || 0,
    applicableSkus: skus,
    audience: bv.audience === "new" ? "new" : "all",
    startAt: h7EditedDateMs(bv.startDate, original?.startAt),
    endAt: h7EditedDateMs(bv.endDate, original?.endAt, true),
    claimSurfaces: surfaces,
    popupEnabled: bv.popupEnabled !== "false",
    popupDelayMs: Number.isFinite(Number(bv.popupDelayMs)) ? Number(bv.popupDelayMs) : 1300,
    popupCooldownHours: Number.isFinite(Number(bv.popupCooldownHours)) ? Number(bv.popupCooldownHours) : 24,
    popupMaxPerSession: Number.isFinite(Number(bv.popupMaxPerSession)) ? Number(bv.popupMaxPerSession) : 1,
    popupCadenceEnabled: bv.popupCadenceEnabled !== "false",
    stackWithTrial: bv.stackWithTrial === "true",
    stackWithOthers: bv.stackWithOthers === "true",
    splittable: bv.splittable === "true",
    issuanceLimit: Number(bv.issuanceLimit) || 0,
    version,
    issuedCount: 0,
    availableCount: 0,
    redeemedCount: 0,
    revokedCount: 0,
    batchCount: 0,
    status: bv.status === "paused" ? "paused" : "active",
  };
}

const fieldKey = (key: string) => key === "startDate" ? "startAt" : key === "endDate" ? "endAt" : key;

function fieldChanges(before: H7Voucher, after: H7Voucher) {
  return Object.keys(FIELD_LABEL).filter(key => {
    const field = fieldKey(key) as keyof H7Voucher;
    return JSON.stringify(before[field]) !== JSON.stringify(after[field]);
  });
}

/** 按实际提交的内容比较，也保留需要修正的原输入。 */
export function voucherDraftKeys(base: H7FormValue, draft: H7FormValue, voucher?: H7Voucher) {
  const before = parseVoucher(base, "", 1, voucher);
  const after = parseVoucher(draft, "", 1, voucher);
  const keys = new Set(fieldChanges(before, after));
  for (const key of Object.keys(formErrors(draft, voucher))) {
    if (base[key] !== draft[key]) keys.add(key);
  }
  return keys;
}

export function rebaseVoucherForm(base: H7FormValue, draft: H7FormValue, opened: H7Voucher,
  latest: H7FormValue, current: H7Voucher) {
  const mine = voucherDraftKeys(base, draft, opened);
  const theirs = fieldChanges(parseVoucher(base, "", 1, opened), parseVoucher(latest, "", 1, current));
  const value = { ...latest };
  const ownTypeChange = mine.has("type");
  const latestType = theirs.includes("type") ? (current.type === "percent" ? "折扣券" : "满减券") : undefined;
  const type = ownTypeChange ? draft.type : current.type;
  const dropped: { key: string; field: string; value: string }[] = [];
  for (const key of mine) {
    if ((key === "amountUSD" && type !== "fixed") || (key === "percent" && type !== "percent")) {
      mine.delete(key);
      if (latestType && !ownTypeChange) dropped.push({ key, field: FIELD_LABEL[key], value: draft[key] });
    } else value[key] = draft[key];
  }
  const report = { theirs: [] as string[][], clashes: [] as string[][] };
  for (const key of theirs) {
    if (key === "type" && draft.type === current.type && ownTypeChange) report.theirs.push([key]);
    else (mine.has(key) ? report.clashes : report.theirs).push([key]);
  }
  return { value, report: { ...report, latestType, dropped } };
}

/** 改了这些项，已发出还没用的券也按新值使用（领取记录不存券的定义）。 */
const AFFECTS_ISSUED = new Set(["amountUSD", "percent", "minPurchaseUSD", "maxDiscountUSD", "applicableSkus", "startDate", "endDate"]);

/** 表单值写成给人看的话，确认框的前后值用。 */
export function displayValue(key: string, state: H7FormValue, skuLabels: Record<string, string>, toMs: (date: string, end?: boolean) => number): string {
  const raw = state[key] ?? "";
  switch (key) {
    case "type": return raw === "percent" ? "折扣券" : "满减券";
    case "amountUSD": case "minPurchaseUSD": case "maxDiscountUSD": {
      const n = num(raw);
      if (n === undefined) return key === "amountUSD" ? "—" : key === "minPurchaseUSD" ? "无" : "不封顶";
      if (n === 0 && key !== "amountUSD") return key === "minPurchaseUSD" ? "无" : "不封顶";
      return `${amountText(n)} ${UNIT}`;
    }
    case "percent": return raw ? `${raw}%` : "—";
    case "issuanceLimit": return Number(raw) === 0 ? "不限量" : `${countText(Number(raw))} 张`;
    case "applicableSkus": { const ids = list(raw); return ids.length ? ids.map((id) => skuLabels[id] ?? `已不在目录（${id}）`).join("、") : "全部"; }
    case "claimSurfaces": { const ids = list(raw); return ids.length ? ids.map((id) => SURFACE_LABEL[id] ?? "其他页面").join("、") : "不限"; }
    case "audience": return AUDIENCE_LABEL[raw === "new" ? "new" : "all"];
    case "status": return raw === "paused" ? "已暂停" : "投放中";
    case "startDate": return raw ? dateStamp(raw, toMs) || raw : "立即";
    case "endDate": return raw ? dateStamp(raw, toMs, true) || raw : "长期有效";
    case "popupDelayMs": return `${raw} 毫秒`;
    case "popupCooldownHours": return `${raw} 小时`;
    case "popupMaxPerSession": return `${raw} 次`;
    case "popupEnabled": case "popupCadenceEnabled": case "stackWithTrial": case "stackWithOthers": case "splittable": return raw === "true" ? "是" : "否";
    default: return raw || "—";
  }
}

/** 编辑时改了哪些项：只比实际会提交的项（满减不交比例、折扣不交面额，和 parseVoucher 一致）。 */
export function changedRows(before: H7FormValue, after: H7FormValue, skuLabels: Record<string, string>, toMs: (date: string, end?: boolean) => number, issued: number, voucher?: H7Voucher) {
  const keys = fieldChanges(parseVoucher(before, "", 1, voucher), parseVoucher(after, "", 1, voucher))
    .filter(key => key !== "amountUSD" || after.type === "fixed")
    .filter(key => key !== "percent" || after.type === "percent");
  return keys
    // 编辑时起止按实际会提交的时刻写：没改日期的旧券保留原时刻（不算改动），改了日期按北京时间整天算。
    .map((key) => ({ key, label: FIELD_LABEL[key], before: voucher && key === "startDate" ? startText(voucher.startAt) : voucher && key === "endDate" ? endText(voucher.endAt) : displayValue(key, before, skuLabels, toMs),
      after: voucher && key === "startDate" ? startText(h7EditedDateMs(after.startDate, voucher.startAt)) : voucher && key === "endDate" ? endText(h7EditedDateMs(after.endDate, voucher.endAt, true)) : displayValue(key, after, skuLabels, toMs) }))
    .map((row) => {
      const legacy = !!voucher && (row.key === "startDate" && voucher.startAt > 0 && !h7DateFacts(voucher.startAt).wholeDayBoundary || row.key === "endDate" && voucher.endAt > 0 && !h7DateFacts(voucher.endAt, true).wholeDayBoundary);
      const notes = [legacy && "改了日期，按北京时间整天算", issued > 0 && AFFECTS_ISSUED.has(row.key) && "已发出还没用的券也按改后的值使用"].filter(Boolean);
      return notes.length ? { ...row, note: notes.join("；") } : row;
    });
}

export function H7VoucherForm({ voucher, baseline, value, dirty, readFailed, conflict, reading, mergeReport, recovery,
  blocked, busy, skuOptions, skuLabels, toMs, onChange, onClose, onReview }: {
  voucher?: H7Voucher;
  baseline: H7FormValue;
  value: H7FormValue;
  dirty: boolean;
  readFailed?: { retrying: boolean; onRetry: () => void; title: string; detail: string };
  conflict?: () => void;
  reading: boolean;
  mergeReport?: ReturnType<typeof rebaseVoucherForm>["report"];
  recovery?: ReactNode;
  blocked?: string;
  busy: boolean;
  skuOptions: string[];
  skuLabels: Record<string, string>;
  toMs: (date: string, end?: boolean) => number;
  onChange: (value: H7FormValue) => void;
  onClose: () => void;
  onReview: () => void;
}) {
  const [attempted, setAttempted] = useState(false);
  const [thresholdLeft, setThresholdLeft] = useState(false);
  const [maxDiscountLeft, setMaxDiscountLeft] = useState(false);
  const [datesLeft, setDatesLeft] = useState(false);
  const [folds, setFolds] = useState({ popup: false, stack: false });
  const typeLocked = !!voucher && voucher.issuedCount > 0;
  // 转盘专发券的入口不能改：换成锁定标签，保存时原样带回存的入口。
  const wheelOnly = voucher?.wheelOnly === true;
  const errors = useMemo(() => formErrors(value, voucher), [value, voucher]);
  const shown = attempted ? errors : {};
  const locked = !!recovery || busy;
  const set = (key: string, next: string) => { if (!locked) onChange({ ...value, [key]: next }); };
  // 多选和原表单一样：点一项加到末尾，再点去掉。
  const toggle = (key: string, item: string) => {
    const sel = list(value[key]);
    set(key, (sel.includes(item) ? sel.filter((x) => x !== item) : [...sel, item]).join(","));
  };
  const bool = (key: string) => value[key] === "true";
  const preview = previewVoucher(value, toMs, voucher);
  const percent = value.type === "percent";
  const showMax = percent || (num(value.maxDiscountUSD) ?? 0) > 0;
  const selectedSkus = list(value.applicableSkus);
  const orphanSkus = selectedSkus.filter((id) => !skuOptions.includes(id));
  const selectedSurfaces = list(value.claimSurfaces);
  const missing = Object.values(errors);
  const dateRangeShown = (attempted || datesLeft) && !!errors.dateRange;
  const review = () => { setAttempted(true); if (!blocked && missing.length === 0) onReview(); };
  const issued = voucher?.issuedCount ?? 0;
  const zone = H7_TIME_ZONE.label;
  // 编辑旧券时没改日期，保留原时刻；帮助行写实际的开始、截止时刻。
  const exact = (ms: number) => ms ? h7Stamp(ms) : "";
  const startAt = voucher ? exact(h7EditedDateMs(value.startDate, voucher.startAt)) : dateStamp(value.startDate, toMs);
  const endAt = voucher ? exact(h7EditedDateMs(value.endDate, voucher.endAt, true)) : dateStamp(value.endDate, toMs, true);
  const legacyKept = !!voucher && (voucher.startAt > 0 && !h7DateFacts(voucher.startAt).wholeDayBoundary && value.startDate === h7DateFacts(voucher.startAt).calendarDate
    || voucher.endAt > 0 && !h7DateFacts(voucher.endAt, true).wholeDayBoundary && value.endDate === h7DateFacts(voucher.endAt, true).calendarDate);
  const changed = voucher ? changedRows(baseline, value, skuLabels, toMs, issued, voucher) : [];
  const touchesIssued = changed.some((row) => AFFECTS_ISSUED.has(row.key));

  return (
    <>
      <Drawer open wide data-h7-form="" onClose={onClose} busy={busy} keepOnControls={dirty || locked} title={voucher ? "编辑代金券" : "新增代金券"} sub={voucher?.name ?? "保存后立即生效"} icon={Ticket} tone="role-4"
        explain="左边填，右边随时看这张券最后是什么意思。点「下一步」后核对改动、写理由再保存；保存后立即生效，不走审批。"
        footer={<Decision note={attempted && missing.length ? `还有 ${missing.length} 项要改：${missing.join("；")}` : blocked ?? (voucher && changed.length ? `改了 ${changed.length} 项` : undefined)}
          primary={<Button variant="primary" disabledReason={blocked ?? errors.dateRange ?? errors.minPurchaseUSD ?? errors.maxDiscountUSD}
            onBlockedClick={blocked ? undefined : () => setAttempted(true)} onClick={review}>下一步：核对并保存</Button>}
          others={<Button onClick={onClose} disabled={busy}>取消</Button>} />}>
        <div className="rd-split h7-form-split" data-detail="" data-preview="">
          <div className="h7-form">
            {recovery}
            {conflict && !readFailed && <H4StaleNote readLatest={conflict} reading={reading} />}
            {readFailed && <Notice tone="warn" title={readFailed.title}
              action={<Button size="sm" loading={readFailed.retrying} onClick={readFailed.onRetry}>{conflict ? "读取最新" : "重试"}</Button>}>
              {readFailed.detail}{readFailed.detail ? " " : ""}填的内容还在。
            </Notice>}
            <MergeNotice report={mergeReport ?? null} title={mergeReport?.dropped.length ? `已读取最新内容，你填的有 ${mergeReport.dropped.length} 项用不上` : undefined} name={([key]) =>
              key === "type" && mergeReport?.latestType ? `类型（对方改成${mergeReport.latestType}）`
                : mergeReport?.latestType && (key === "amountUSD" || key === "percent") ? null : FIELD_LABEL[key] ?? null}>
              {/* 类型被对方改掉后用不上的输入：写清是哪一项、填的多少、现在按什么算（05 TX-05，不写字段名和等号）。 */}
              {mergeReport?.dropped.map(({ key, value: mine }) => {
                const was = key === "amountUSD" ? ` ${displayValue("amountUSD", { amountUSD: mine }, skuLabels, toMs)} ` : `减 ${mine || "—"}% `;
                const now = baseline.type === "percent" ? `减 ${displayValue("percent", baseline, skuLabels, toMs)}` : `面额 ${displayValue("amountUSD", baseline, skuLabels, toMs)}`;
                return <p key={key}>{mergeReport.latestType}没有{key === "amountUSD" ? "面额" : "折扣比例"}，你填的{was}没有带过来；现在是{now}。</p>;
              })}
            </MergeNotice>
            <section className="h7-form-section" inert={locked} aria-labelledby="h7-f-face">
              <h3 id="h7-f-face" className="h7-form-title">券面</h3>
              <Field label="名称" required hint="最多 80 字" error={shown.name}>
                {(control) => <Input {...control} value={value.name} placeholder="如 新人专享券" onChange={(e) => set("name", e.target.value)} />}
              </Field>
              <Field label="类型" required help={typeLocked ? `已经发出过 ${countText(issued)} 张，类型不能改；其余各项都能改。` : "满减券减固定金额；折扣券按订单金额减一个百分比。"}>
                {typeLocked
                  ? <span className="h7-locked-type"><StatusTag tone="neutral" icon={Lock}>{value.type === "percent" ? "折扣券" : "满减券"}</StatusTag></span>
                  : <Segments label="类型" value={value.type} onChange={(next) => set("type", next)} items={[{ value: "fixed", label: "满减券" }, { value: "percent", label: "折扣券" }]} />}
              </Field>
              <div className="rd-form-grid" data-cols={showMax ? "3" : "2"} data-dense="">
                {percent
                  ? <Field label="减百分之几" required hint="1–99 的整数" error={shown.percent} help="8 是减订单金额的 8%，不是八折；App 显示「8% 折扣」。">
                    {(control) => <NumberInput {...control} unit="%" min={1} max={99} step={1} value={value.percent} onChange={(e) => set("percent", e.target.value)} />}
                  </Field>
                  : <Field label="面额" required hint="1–1,000,000" error={shown.amountUSD ?? precisionHint(value.amountUSD)} help="下单直接减这么多。">
                    {(control) => <NumberInput {...control} unit={UNIT} min={1} max={1_000_000} value={value.amountUSD} onChange={(e) => set("amountUSD", e.target.value)} />}
                  </Field>}
                <Field label="使用门槛" hint="0＝无门槛"
                  error={precisionHint(value.minPurchaseUSD) ?? ((attempted || thresholdLeft) ? errors.minPurchaseUSD : undefined)} help="订单满这个数才能用。">
                  {(control) => <NumberInput {...control} unit={UNIT} min={0} value={value.minPurchaseUSD}
                    onBlur={() => setThresholdLeft(true)} onChange={(e) => set("minPurchaseUSD", e.target.value)} />}
                </Field>
                {showMax && <Field label="最多减" hint="0＝不封顶" error={precisionHint(value.maxDiscountUSD) ?? ((attempted || maxDiscountLeft) ? errors.maxDiscountUSD : undefined)} help={percent ? "一单最多减这么多。" : "满减券也按它封顶。"}>
                  {(control) => <NumberInput {...control} unit={UNIT} min={0} value={value.maxDiscountUSD} onBlur={() => setMaxDiscountLeft(true)} onChange={(e) => set("maxDiscountUSD", e.target.value)} />}
                </Field>}
              </div>
              <p className="rd-form-help">金额最多 6 位小数。</p>
            </section>

            <section className="h7-form-section" inert={locked} aria-labelledby="h7-f-who">
              <h3 id="h7-f-who" className="h7-form-title">谁能用、在哪领</h3>
              <CheckGroup legend="适用商品" summary={selectedSkus.length ? `已选 ${selectedSkus.length} 个` : "不选＝全部商品可用"}
                explain="商品名和「商品管理与上架条件」一致，这里只列在售的商品。只选一个时，用户从奖励列表点「使用」直接去这个商品；其他情况去商城。">
                {skuOptions.map((id) => <Check key={id} label={skuLabels[id] ?? id} checked={selectedSkus.includes(id)} onChange={() => toggle("applicableSkus", id)} />)}
                {orphanSkus.map((id) => <Check key={id} label={`已不在当前目录（${id}）`} checked onChange={() => toggle("applicableSkus", id)} />)}
                {skuOptions.length === 0 && orphanSkus.length === 0 && <p className="h7-form-note">没有读到在售商品；不选就是全部商品可用。</p>}
              </CheckGroup>
              <Field label="发给谁" required error={shown.audience} help={value.audience === "new" ? "新用户指注册不满 1 个月的账号；不是没下过单的人。" : undefined}>
                <Segments label="发给谁" value={value.audience} onChange={(next) => set("audience", next)} items={[{ value: "all", label: AUDIENCE_LABEL.all }, { value: "new", label: AUDIENCE_LABEL.new }]} />
              </Field>
              {wheelOnly
                ? <Field label="领取入口" help="用户不能自己领，只在幸运转盘中奖时发到钱包，所以入口不能改。">
                  <span className="h7-locked-type"><StatusTag tone="neutral" icon={Lock}>{WHEEL_ONLY_TEXT}</StatusTag></span>
                </Field>
                : <CheckGroup legend="领取入口" summary={selectedSurfaces.length ? `已选 ${selectedSurfaces.length} 个` : "不选＝不限"}
                help="App 目前只有首页和商城能领券，选别的不会多出入口。">
                {SURFACES.map((id) => <Check key={id} label={SURFACE_LABEL[id]} checked={selectedSurfaces.includes(id)} onChange={() => toggle("claimSurfaces", id)} />)}
              </CheckGroup>}
              {shown.claimSurfaces && <p className="rd-form-error" role="alert">{shown.claimSurfaces}</p>}
            </section>

            <section className="h7-form-section" inert={locked} aria-labelledby="h7-f-when">
              <h3 id="h7-f-when" className="h7-form-title">什么时候能领能用</h3>
              <div className="rd-form-grid" data-cols="2" data-dense="">
                <Field label="开始日期" hint="不填＝立即" help={startAt ? `从 ${startAt}（${zone}）起` : undefined}>
                  {(control) => <Input {...control} type="date" value={value.startDate} aria-invalid={dateRangeShown ? true : undefined}
                    onBlur={() => setDatesLeft(true)} onChange={(e) => set("startDate", e.target.value)} />}
                </Field>
                <Field label="结束日期" hint="不填＝长期" help={endAt ? `到 ${endAt}（${zone}）为止，已领没用的也不能再用` : "长期有效"}>
                  {(control) => <Input {...control} type="date" value={value.endDate} aria-invalid={dateRangeShown ? true : undefined}
                    onBlur={() => setDatesLeft(true)} onChange={(e) => set("endDate", e.target.value)} />}
                </Field>
              </div>
              {/* 结束早于开始是两个日期一起的错，写在日期组下面；离开日期或点过「下一步」才报（OP-15、VS-107）。 */}
              {dateRangeShown && <p className="rd-form-error" role="alert">{errors.dateRange}</p>}
              {legacyKept && <Notice tone="neutral" title="这张券不按整天算">按上面写的时刻开始和截止。不改日期就保留原时刻；改了日期，按北京时间整天算（00:00 开始、23:59 截止）。</Notice>}
            </section>

            <section className="h7-form-section" inert={locked} aria-labelledby="h7-f-issue">
              <h3 id="h7-f-issue" className="h7-form-title">发行和状态</h3>
              <div className="rd-form-grid" data-cols="2" data-dense="">
                <Field label="发行上限" hint="0–10,000,000" error={shown.issuanceLimit}
                  help={issued > 0 ? `0＝不限；已发 ${countText(issued)} 张，改小不收回。` : "0＝不限；用掉、作废的也算。"}>
                  {(control) => <NumberInput {...control} unit="张" min={0} max={10_000_000} step={1} value={value.issuanceLimit} onChange={(e) => set("issuanceLimit", e.target.value)} />}
                </Field>
                <Field label={voucher ? "状态" : "保存后的状态"} required error={shown.status}>
                  <Segments label="状态" value={value.status} onChange={(next) => set("status", next)} items={[{ value: "active", label: "投放中" }, { value: "paused", label: "已暂停" }]} />
                </Field>
              </div>
            </section>

            <Fold title="首页弹窗" icon={BellOff} tone="role-other" inset summary={`App 目前不自动弹出 · ${bool("popupEnabled") ? "参与" : "不参与"}`}
              alert={!!(shown.popupDelayMs || shown.popupCooldownHours || shown.popupMaxPerSession)}
              open={folds.popup || !!(shown.popupDelayMs || shown.popupCooldownHours || shown.popupMaxPerSession)} onOpenChange={(open) => setFolds((f) => ({ ...f, popup: open }))}>
              <Notice tone="neutral">App 目前不自动弹出，这些设置只保存。</Notice>
              <div className="rd-form-grid" data-cols="2" data-dense="" inert={locked}>
                <Check label="参与首页弹窗" checked={bool("popupEnabled")} onChange={(e) => set("popupEnabled", e.target.checked ? "true" : "false")} />
                <Check label="弹窗节奏开关" explain="这张券自己的开关，不是全平台的总开关。" checked={bool("popupCadenceEnabled")} onChange={(e) => set("popupCadenceEnabled", e.target.checked ? "true" : "false")} />
              </div>
              <div className="rd-form-grid" data-cols="3" data-dense="" inert={locked}>
                <Field label="进入后多久弹出" hint="0–60,000" error={shown.popupDelayMs}>
                  {(control) => <NumberInput {...control} unit="毫秒" min={0} max={60000} step={1} value={value.popupDelayMs} onChange={(e) => set("popupDelayMs", e.target.value)} />}
                </Field>
                <Field label="再次弹出间隔" hint="0–720" error={shown.popupCooldownHours}>
                  {(control) => <NumberInput {...control} unit="小时" min={0} max={720} step={1} value={value.popupCooldownHours} onChange={(e) => set("popupCooldownHours", e.target.value)} />}
                </Field>
                <Field label="单次打开最多弹出" hint="1–10" error={shown.popupMaxPerSession}>
                  {(control) => <NumberInput {...control} unit="次" min={1} max={10} step={1} value={value.popupMaxPerSession} onChange={(e) => set("popupMaxPerSession", e.target.value)} />}
                </Field>
              </div>
            </Fold>

            <Fold title={voucher ? "叠加与拆分" : "叠加"} icon={Layers} tone="role-other" inset summary={[voucher && bool("splittable") && "可拆分（已停用）", bool("stackWithTrial") && "可与试用收益叠加", bool("stackWithOthers") && "可与其它优惠叠加"].filter(Boolean).join("、") || "都不勾"}
              open={folds.stack} onOpenChange={(open) => setFolds((f) => ({ ...f, stack: open }))}>
              {voucher && <Field label="可拆分" help={SPLIT_RETIRED_HELP}>
                <span className="h7-retired-value">{bool("splittable") ? "是" : "否"}<StatusTag tone="neutral" icon={CircleSlash}>已停用</StatusTag></span>
              </Field>}
              <Check label="可与试用收益叠加" disabled={locked} help="试用转购目前用不了代金券，这一项暂时不起作用。" checked={bool("stackWithTrial")} onChange={(e) => set("stackWithTrial", e.target.checked ? "true" : "false")} />
              <Check label="可与其它优惠叠加" disabled={locked} help="决定能不能和促销活动一起用；不是一单用两张券。" checked={bool("stackWithOthers")} onChange={(e) => set("stackWithOthers", e.target.checked ? "true" : "false")} />
            </Fold>
          </div>

          <aside className="h7-preview" aria-label="这张券最后是这样">
            <h3 className="h7-form-title">这张券最后是这样</h3>
            <div className="h7-preview-ticket">
              <VoucherFace v={preview} size="large" />
              <div className="h7-preview-name">{value.name.trim() || "（还没填名称）"}</div>
            </div>
            <p className="h7-preview-sentence">{voucherSentence(preview, skuLabels)}</p>
            <ul className="h7-preview-notes">
              <li>{value.status === "paused" ? wheelOnly ? "保存后是已暂停：转盘抽中这一档会发券失败。" : "保存后是已暂停：用户还领不到。" : wheelOnly ? "保存后是投放中：用户不能自己领，转盘中奖时发放。" : "保存后是投放中：符合条件的用户可以领。"}</li>
              <li>{`领取入口：${wheelOnly ? WHEEL_ONLY_TEXT : selectedSurfaces.length ? selectedSurfaces.map((id) => SURFACE_LABEL[id]).join("、") : "不限"}`}</li>
            </ul>
            {voucher && issued > 0 && (touchesIssued
              ? <Notice tone="warn" title="会影响已发出的券">{`已发出还没用的 ${countText(voucher.availableCount)} 张也按改后的面额、门槛、商品和有效期使用；已用掉的 ${countText(voucher.redeemedCount)} 张和已完成的订单不变。`}</Notice>
              : <Notice tone="neutral">{`已发出 ${countText(issued)} 张。改面额、门槛、适用商品或有效期时，还没用的券也会跟着变；已用掉的不变。`}</Notice>)}
          </aside>
        </div>
      </Drawer>
    </>
  );
}
