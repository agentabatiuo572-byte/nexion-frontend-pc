"use client";
import { permName } from "@/lib/admin/rbac-labels";
import { nextRecoveryDeadline } from "@/lib/admin/abe-recovery-access";
import { usePendingReplayDeadline } from "../design-kit";
/**
 * E3 设备使用与升级置换（改版）。配置页：结论、四个数、产能曲线和最近 24 小时，再往下是两套规则和「已停用的设置」（后端还返回旧值时才显示）。
 * 两套规则就是旧页的「任务产能节奏」（产能随月龄下降、参与任务递减的商品）和「升级置换阶梯」（分档界线、各档抵扣比例）。
 * 读数、写入口和请求都走壳（e-view.tsx）原来的 ctx：openActionConfirm 的 name、op、paramKey(s)、edit、businessForm、amplify 与旧页一致，
 * 只加了显示用的 title、effect、facts、statedBrief、hint、preview、explain、warning。
 */
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeftRight, BookOpen, CircleSlash, Clock3, Gauge, Hourglass, Info, RefreshCw, SearchCheck, ShieldCheck, Wallet } from "lucide-react";
import { useReach } from "@/lib/nav/use-reach";
import { displayAdminError } from "@/lib/admin/error-messages";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { isRetryExpired, RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { businessClock, businessZone } from "@/lib/admin/business-time";
import { e3ConfigAmplifies } from "@/lib/admin/e3-outflow";
import { fetchE1CatalogProducts } from "@/lib/admin/e1-client";
import { SKU_SERIES_NAMES, type SkuSeriesCode } from "@/lib/admin/device-monthly-target";
import type { OpsSku } from "@/lib/admin/platform-types";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { BlockState, Button, Conclusion, ConfigList, ConfigRow, Explain, Fact, Facts, Fold, ListBand, PageHeader, Panel,
  Modal, ReleaseModal, ScaleBar, SegmentBar, StatusTag, StepBar, Table, TableMessage, Td, Th, Tr, TrendLines, ListTime } from "@/app/components/rd";
import type { EViewCtx, McSpec } from "./types";
import { E3Manual } from "./e3-manual";
import { PROPOSAL_END, RECOVERY_LINE, RecoveryPanel, eReadError, recoveryTitle, type RecoveryItem } from "./e-command-check";
import { amountDisplay } from "@/lib/format";

import { E3_APPROVER_BATCH, E3_APPROVER_SINGLE } from "./e3-confirm-copy";

export const REQUIRED_E3_KEYS = [
  "E.device.capacity.band1DeltaPct",
  "E.device.capacity.band2DeltaPct",
  "E.device.capacity.band3DeltaPct",
  "E.device.stageEarlyEnd",
  "E.device.stageMidEnd",
  "E.device.cycleMonths",
  "E.device.capacity.floorPct",
  "E.device.capacity.subsidyDays",
  "E.device.capacity.applyTo.phone",
  "E.device.capacity.applyTo.cloud-share",
  "E.device.capacity.applyTo.pc-gpu",
  "E.device.capacity.applyTo.stellarbox-s1",
  "E.device.capacity.applyTo.stellarbox-pro",
  "E.device.capacity.applyTo.stellarbox-pro-v2",
  "E.device.capacity.applyTo.stellarrack-p1",
  "E.device.capacity.applyTo.stellarrack-p2",
  "E.tradein.enabled",
  "E.tradein.ladder.cut1",
  "E.tradein.ladder.cut2",
  "E.tradein.ladder.cut3",
  "E.tradein.ladder.cut4",
  "E.tradein.ladder.credit1",
  "E.tradein.ladder.credit2",
  "E.tradein.ladder.credit3",
  "E.tradein.ladder.credit4",
  "E.tradein.ladder.credit5",
  "E.tradein.requireHigherPrice",
  "E.tradein.maxDevicesPerOrder",
  "E.tradein.eligibility",
];

/** 提示升级的月损失金额：已停用（89c76193）。新后端不再返回；旧后端还返回时只读显示。 */
const TASK_LOCK_KEYS = ["E.device.taskLock.s1", "E.device.taskLock.pro", "E.device.taskLock.rack"];

/**
 * FEAT-DEV01 参与任务递减（每个系列一个开关）：值是「参与递减」或「免递减」。与 App 的 CAPACITY_EXEMPT_KINDS 对账（canon 哨兵）。
 * 页面上的名字是这个系列在商城在售的商品，读商品目录，不写死；手机和电脑共享不在商城卖，没有系列。
 */
export const APPLY_TO_SKUS: { kind: string; series?: SkuSeriesCode }[] = [
  { kind: "phone" },
  { kind: "cloud-share", series: "CLOUD_SHARE" },
  { kind: "pc-gpu" },
  { kind: "stellarbox-s1", series: "S1" },
  { kind: "stellarbox-pro", series: "PRO" },
  { kind: "stellarbox-pro-v2", series: "PRO_V2" },
  { kind: "stellarrack-p1", series: "RACK_P1" },
  { kind: "stellarrack-p2", series: "RACK_P2" },
];
const APPLY_TO_KEYS = APPLY_TO_SKUS.map((s) => `E.device.capacity.applyTo.${s.kind}`);
type ApplyTo = typeof APPLY_TO_SKUS[number];
const onSaleNames = (s: ApplyTo, skus: OpsSku[]) => s.series ? skus.filter((sku) => sku.status === "on" && sku.publishBlocked !== true && sku.seriesCode === s.series).map((sku) => sku.name) : [];
/** 没有在售商品时写类别名。 */
const applyToName = (s: ApplyTo, skus: OpsSku[]) => onSaleNames(s, skus).join("、") || (s.series ? `${SKU_SERIES_NAMES[s.series]} 系列` : s.kind === "phone" ? "手机" : "电脑共享");

const applyToKeyName = (key: string, skus: OpsSku[]) => {
  const s = APPLY_TO_SKUS.find((item) => key.endsWith(`.${item.kind}`));
  return s ? applyToName(s, skus) : key;
};

/** 本页名字：配置键 → 运营看到的名字。确认框、待批准条、说明手册都用这一份。 */
const NAMES: Record<string, string> = {
  "E.device.capacity.band1DeltaPct": "前期每月变化",
  "E.device.capacity.band2DeltaPct": "中期每月变化",
  "E.device.capacity.band3DeltaPct": "后期每月变化",
  "E.device.capacity.floorPct": "产能下限",
  "E.device.capacity.subsidyDays": "新机任务补贴天数",
  "E.device.stageEarlyEnd": "前期到第几月",
  "E.device.stageMidEnd": "中期到第几月",
  "E.device.cycleMonths": "曲线画几个月",
  "E.tradein.enabled": "升级置换开关",
  "E.tradein.requireHigherPrice": "只能换更贵的新设备",
  "E.tradein.maxDevicesPerOrder": "每单最多抵扣台数",
  "E.tradein.eligibility": "谁能升级置换",
};
/** 缺项提示用：每个必需键都有中文名。 */
const keyName = (key: string, skus: OpsSku[]) => NAMES[key]
  ?? (key.match(/ladder\.cut(\d)$/) ? `分档界线 ${key.slice(-1)}`
  : key.match(/ladder\.credit(\d)$/) ? `第 ${key.slice(-1)} 档抵扣比例`
  : key.startsWith("E.device.capacity.applyTo.") ? `${applyToKeyName(key, skus)} 是否逐月下降`
  : key.startsWith("E.device.taskLock.") ? "提示升级的月损失金额"
  : key);
/** 一项的值带单位，开关写开启、关闭。待批准、结果未知的说明共用。 */
const unitOf = (key: string) => /Pct$|ladder\./.test(key) ? "%" : key.startsWith("E.device.taskLock.") ? " USDT" : key.endsWith("subsidyDays") ? " 天"
  : /stageEarlyEnd|stageMidEnd|cycleMonths/.test(key) ? " 月" : key.endsWith("maxDevicesPerOrder") ? " 台" : "";
const shown = (key: string, value: string | undefined) => value === undefined ? "—" : value === "开" ? "开启" : value === "关" ? "关闭" : `${value}${unitOf(key)}`;
/** 一次提交改了什么：只列改动的项，「名字 现在 → 改后」。 */
const changeText = (p: { keys: string[]; before: Record<string, string>; after: Record<string, string> }, skus: OpsSku[]) => {
  const changed = p.keys.filter((key) => p.before[key] !== p.after[key]);
  return (changed.length ? changed : p.keys).map((key) => `${keyName(key, skus)} ${shown(key, p.before[key])} → ${shown(key, p.after[key])}`).join("；");
};
const ELIGIBILITY = ["全部用户", "L2+ 持有者", "L3+ 持有者", "L4+ 持有者", "L5+ 持有者", "L6+ 持有者"];

const num = (value: string) => Number(value);
const signed = (value: string) => `${num(value) > 0 ? "+" : ""}${value}%`;
const countText = (value: number) => value.toLocaleString("zh-CN");
const usdtText = (value: string) => `${amountDisplay(value)} USDT`;
const capText = (value: number) => `${Number(value.toFixed(2))}%`;

/** 产能（%）：分段连乘再取下限，和后端 E3CapacityCurve 同一个算法。只用来画图和写预览，不参与提交。 */
function capacityAt(policy: Record<string, string>, month: number) {
  const early = num(policy["E.device.stageEarlyEnd"]), mid = num(policy["E.device.stageMidEnd"]);
  const factor = (band: number) => 1 + num(policy[`E.device.capacity.band${band}DeltaPct`]) / 100;
  return Math.max(num(policy["E.device.capacity.floorPct"]), 100
    * factor(1) ** Math.min(month, early)
    * factor(2) ** Math.max(Math.min(month, mid) - early, 0)
    * factor(3) ** Math.max(month - mid, 0));
}
const curveOf = (policy: Record<string, string>, months: number) => Array.from({ length: months + 1 }, (_, month) => capacityAt(policy, month));

export function E3Lifecycle({ ctx }: { ctx: EViewCtx }) {
  const reach = useReach();
  const [manualOpen, setManualOpen] = useState(false);
  const [readAt, setReadAt] = useState<number | null>(null);
  useEffect(() => { if (ctx.e3Stats) setReadAt(Date.now()); }, [ctx.e3Stats]);
  // 在售商品的名字跟规则一起读：打开和点「刷新」时各读一次，读不到不影响其他规则。
  const canReadE1 = useAdminAuth((s) => s.session?.authorities.includes("device_e1_read") ?? false);
  const [catalog, setCatalog] = useState<{ skus: OpsSku[]; invalid?: number; problem?: string }>({ skus: [], problem: "正在读取在售商品" });
  useEffect(() => {
    if (!ctx.e3Stats) return;
    if (!canReadE1) { setCatalog({ skus: [], problem: `看在售商品需要「${permName("device_e1_read")}」权限` }); return; }
    const controller = new AbortController();
    fetchE1CatalogProducts(controller.signal).then(
      ({ skus, invalidSkus }) => { if (!controller.signal.aborted) setCatalog({ skus, invalid: invalidSkus.length }); },
      () => { if (!controller.signal.aborted) setCatalog({ skus: [], problem: "在售商品没有读到，请点「刷新」" }); },
    );
    return () => controller.abort();
  }, [ctx.e3Stats, canReadE1]);
  const { skus } = catalog;
  const { pE, e3Loading, e3Error, e3Ready, e3Stats, e3Operations, e3Proposals } = ctx;
  usePendingReplayDeadline(nextRecoveryDeadline(e3Proposals.records));
  const E3_PROPOSALS = e3Proposals.records.map(p => ({ ...p, original: p, id: p.commandKey, reason: p.input.reason,
    state: p.state === "unknown" && isRetryExpired(p) ? "expired" as const : p.state }));
  type Shown = typeof E3_PROPOSALS[number];
  const [releasing, setReleasing] = useState<Shown | null>(null);
  const endText = (status: string) => `审批${PROPOSAL_END[status]?.tag ?? "状态待核实"}：${PROPOSAL_END[status]?.text ?? "请到操作记录与审批核对。"}`;
  const lookupError = (error: unknown, created: boolean) => {
    const code = error instanceof Error ? error.message : "";
    return created ? "这次没查到审批进度；审批单已经建了，稍后再查，不会再建一张。"
      : code === "A2_BUSINESS_CONTEXT_MISMATCH" ? "查到的审批单和原请求对不上，记录保留；请到操作记录与审批核对。"
        : code === "A2_PROPOSAL_READ_FORBIDDEN" ? "当前账号不能查审批单，请把这条记录交给能查看操作记录与审批的管理员核对。" : eReadError(error);
  };
  const E3_RECOVERY = {
    lookup: e3Proposals.canQuery ? async (p: Shown) => {
      try {
        const ticket = await e3Proposals.lookup(p.original);
        if (!ticket) { ctx.toast(isRetryExpired(p.original) ? RETRY_EXPIRED_TEXT : RECOVERY_LINE.absent); return; }
        ctx.toast(ticket.status === "pending" ? "查到了审批单，还在等批准；批准或驳回后这条自动更新。" : endText(ticket.status));
        await ctx.refreshE3();
      } catch (error) { ctx.toast(lookupError(error, !!p.original.ticketId)); }
    } : undefined,
    retry: async (p: Shown) => {
      try { await e3Proposals.send(p.original); await ctx.refreshE3(); }
      catch (error) { if (isExplicitRejection(error)) await ctx.refreshE3(); ctx.toast(displayAdminError(error)); }
    },
    legacy: e3Proposals.canQuery ? async (r: typeof e3Proposals.legacy[number]) => {
      try {
        const ticket = await e3Proposals.lookupLegacy(r);
        if (!ticket) { ctx.toast("按原请求没有查到审批单，记录继续保留；请到操作记录与审批核对。"); return; }
        ctx.toast(ticket.status === "pending" ? "查到了审批单，还在等批准；批准或驳回后这条自动收起。" : endText(ticket.status));
        await ctx.refreshE3();
      } catch (error) { ctx.toast(lookupError(error, false)); }
    } : undefined,
    release: async (p: Shown) => {
      const released = e3Proposals.releaseRejected(p.original);
      setReleasing(null);
      if (released) ctx.toast("已解除这条记录，这几项可以重新提交。", "success");
    },
  };
  const zone = businessZone().label;
  const what = (p: Shown) => `修改「${p.label.replace(/ 调整$/, "")}」`;
  const busy = !!e3Proposals.busy;
  const query = (p: Shown, label = "查询原操作") => E3_RECOVERY.lookup && <Button size="sm" icon={<SearchCheck size={14} aria-hidden />} disabled={busy} onClick={() => void E3_RECOVERY.lookup!(p)}>{label}</Button>;
  const changed = (p: Shown) => <p>{changeText(p, skus)}<br /><span className="e3p-sub">理由：{p.reason}</span></p>;
  const pendingList = E3_PROPOSALS.filter(p => p.state === "pending");
  const items: RecoveryItem[] = [
    ...E3_PROPOSALS.map(p => {
      const recoveryState = e3Proposals.recoveryState(p.original);
      const state = p.state === "pending" ? { tag: "待审批", tone: "warn" as const, line: "等另一位超级管理员批准，批准前按现在的规则执行。" }
        : p.state === "unknown" ? { tag: "结果未知", tone: "warn" as const, line: RECOVERY_LINE.unknown }
          : p.state === "submitted" ? { tag: "进度没读到", tone: "warn" as const, line: RECOVERY_LINE.created }
            : p.state === "expired" ? { tag: "结果未知", tone: "warn" as const, line: RETRY_EXPIRED_TEXT }
              : { tag: PROPOSAL_END[p.terminalStatus ?? "rejected"].tag, tone: "neutral" as const, line: "规则没有变化，要改请重新提交。" };
      return { key: p.state === "pending" ? `waiting:${p.id}` : p.id, object: what(p), createdAt: p.createdAt, tag: <StatusTag tone={state.tone}>{state.tag}</StatusTag>, line: state.line,
        note: e3Proposals.queryErrorsByKey[p.original.commandKey], noteKey: e3Proposals.queryErrorsByKey[p.original.commandKey],
        actions: p.state === "rejected" ? undefined : <>
          {query(p, p.state === "pending" ? "查询审批结果" : "查询原操作")}
          {p.state === "unknown" && e3Proposals.allowed(p.input.command.op === "e3_config_batch") && <Button size="sm" disabled={busy || !!recoveryState.replayBlock} onClick={() => void E3_RECOVERY.retry(p)}>按原操作重试</Button>}
          {recoveryState.replayRejection && !p.original.ticketId && <Button size="sm" disabled={busy} onClick={() => setReleasing(p)}>核实后解除</Button>}
        </>,
        detail: changed(p) };
    }),
    ...e3Proposals.legacy.map(r => {
      const names = [...new Set(r.fingerprint.split("|")[1].split(",").map((key) => keyName(key, skus)))];
      return { key: r.commandKey, createdAt: r.createdAt, object: `${names.slice(0, 3).join("、")}${names.length > 3 ? ` 等 ${names.length} 项` : ""}`, tag: <StatusTag tone="warn">缺完整原请求</StatusTag>,
        line: "早期提交缺原请求，只能查询，不能重试。",
        actions: E3_RECOVERY.legacy && <Button size="sm" icon={<SearchCheck size={14} aria-hidden />} disabled={e3Loading} onClick={() => void E3_RECOVERY.legacy!(r)}>查询原操作</Button>,
        // 展开后和商品管理、设备管理、算力配置一样：技术信息是底部的折叠，摘要不露编号（OP-154、DT-22）；提交时间已常显在行上。
        tech: <Fold inset title="技术信息" summary="操作编号"><Facts><Fact k="操作编号"><span data-mono>{r.commandKey}</span></Fact></Facts></Fold> };
    }),
  ];
  const recovery = <>
    <RecoveryPanel title={recoveryTitle(items.length - E3_PROPOSALS.filter(p => p.state === "pending" || p.state === "rejected").length, E3_PROPOSALS.filter(p => p.state === "pending").length, E3_PROPOSALS.filter(p => p.state === "rejected").length)} tone="warn"
      explain="有结论前，这几项不能再改。点行首的箭头看改了什么和理由。" items={items} />
    {releasing && <ReleaseModal label={changeText(releasing, skus)} onCancel={() => setReleasing(null)} onConfirm={() => E3_RECOVERY.release(releasing)} />}
  </>;
  const missing = REQUIRED_E3_KEYS.filter((key) => pE(key) === "—");
  const ready = e3Ready && missing.length === 0;

  const header = (
    <PageHeader pageId="E3" title="设备使用与升级置换"
      summary="看设备老化和升级置换，维护产能和抵扣规则。"
      actions={<Button icon={<BookOpen size={15} aria-hidden />} onClick={() => setManualOpen(true)}>操作说明手册</Button>}
      meta={<span className="rd-toolbar">
        {readAt !== null && <span>{`${businessClock(readAt)} 加载（${businessZone().label}）`}<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span>}
        <Button variant="ghost" size="sm" loading={e3Loading} icon={<RefreshCw size={14} aria-hidden />} onClick={() => void ctx.refreshE3()}>刷新</Button>
      </span>}
      readOnly={!ctx.canWriteE3 ? `你只能查看；修改需要「${permName("device_e3_write")}」权限` : undefined} />
  );
  const declines = (s: ApplyTo) => pE(`E.device.capacity.applyTo.${s.kind}`) === "参与递减";
  const onSale = APPLY_TO_SKUS.filter((s) => onSaleNames(s, skus).length > 0);
  const declining = onSale.filter(declines).flatMap((s) => onSaleNames(s, skus));
  const exempt = onSale.filter((s) => !declines(s)).flatMap((s) => onSaleNames(s, skus));
  const offSale = APPLY_TO_SKUS.filter((s) => !onSale.includes(s));
  const invalidNote = catalog.invalid ? `${catalog.invalid} 件商品资料有误，没有列出，请到「商品管理与上架条件」核对` : undefined;
  const applyToProblem = catalog.problem ?? (onSale.length === 0 ? invalidNote ?? "商城没有在售商品" : undefined);
  const applyToSummary = applyToProblem ?? `${declining.length} 款下降 · ${exempt.length} 款始终 100%`;
  const manual = manualOpen && <E3Manual ctx={ctx} applyToSummary={ready ? applyToSummary : "—"} onClose={() => setManualOpen(false)} />;

  if (!ready) {
    return <div className="e3p">
      {header}
      {recovery}
      {e3Loading && !e3Ready ? <BlockState state="loading" title="正在加载规则和统计…" />
        : e3Error ? <BlockState state="error" title="规则和统计没有读到" detail={e3Error} retrying={e3Loading} onRetry={() => void ctx.refreshE3()} />
        : e3Ready ? <BlockState state="error" title={`规则没有读全：缺 ${missing.length} 项`} detail={`缺 ${[...new Set(missing.map((key) => keyName(key, skus)))].slice(0, 6).join("、")}${missing.length > 6 ? " 等" : ""}。读全之前不显示规则，也不能修改，请稍后重试或联系值班人员核对配置。`} retrying={e3Loading} onRetry={() => void ctx.refreshE3()} />
        : <BlockState state="loading" title="正在加载规则和统计…" />}
      {manual}
    </div>;
  }

  const policy = Object.fromEntries(REQUIRED_E3_KEYS.map((key) => [key, pE(key)]));
  const s1 = num(pE("E.device.stageEarlyEnd")), s2 = num(pE("E.device.stageMidEnd")), cyc = num(pE("E.device.cycleMonths"));
  const floor = pE("E.device.capacity.floorPct");
  const cuts = [1, 2, 3, 4].map((i) => pE(`E.tradein.ladder.cut${i}`));
  const credits = [1, 2, 3, 4, 5].map((i) => pE(`E.tradein.ladder.credit${i}`));
  const tradeinOn = pE("E.tradein.enabled") === "开";
  const stats = e3Stats;
  const averageAgeMonths = stats?.averageAgeMonths ?? null;
  const lateFrom = s2 + 1;
  const pendingFor = (keys: readonly string[]) => {
    const proposals = E3_PROPOSALS.filter(p => p.state === "pending" && p.keys.some(k => keys.includes(k)));
    return proposals.length ? { ...proposals[0], after: Object.assign({}, ...proposals.map(p => p.after)) } : undefined;
  };
  const devicesStored = pE("E.tradein.maxDevicesPerOrder");
  const devicesOff = devicesStored !== "—" && num(devicesStored) !== 1;
  const LEGACY_LOCKED = "这一项有一次早期版本的提交结果未知，先在页面上方查询原操作";

  const effect = (batch: boolean) => <StatusTag tone="progress" filled explain={batch ? E3_APPROVER_BATCH : E3_APPROVER_SINGLE}>批准后生效</StatusTag>;
  const open = (spec: McSpec) => { if (!e3Loading && !e3Error) ctx.openActionConfirm(spec); };

  // ── 单项（9 个里的 7 个数值/开关、2 个选项）：name、op、paramKey、edit 的校验参数和旧页一样 ──
  const numericBounds = (key: string): { min?: number; max?: number; step?: number } => {
    if (/capacity\.band\dDeltaPct$/.test(key)) return { min: -100, max: 100, step: 0.01 };
    if (/capacity\.floorPct$|ladder\.(cut|credit)\d$/.test(key)) return { min: 0, max: 100, step: 0.01 };
    if (key === "E.tradein.maxDevicesPerOrder") return { min: 1, max: 1, step: 1 };
    if (/stageEarlyEnd|stageMidEnd|cycleMonths/.test(key)) return { min: 1, max: 1000000, step: 1 };
    return { min: 0, max: 1000000, step: 1 };
  };
  type Single = { label: string; key: string; unit: string; amplify?: boolean; editKind?: "number" | "select"; options?: string[]; optionLabels?: Record<string, string>;
    title: string; detail: string; impact: string; hint?: string; preview?: (value: string) => ReactNode; coverageLead?: string; facts: ReactNode };
  const single = (s: Single) => open({
    briefKind: "config", name: `${s.label} 调整`, title: s.title, op: "param", paramKey: s.key, amplify: s.amplify ?? false,
    edit: { kind: s.editKind ?? "number", label: "改后", current: pE(s.key), initialValue: e3Proposals.draft([s.key])?.[s.key], unit: s.unit, options: s.options, optionLabels: s.optionLabels, disallowCurrent: true,
      amplifiesWhen: (value) => e3ConfigAmplifies(policy, { [s.key]: value }), hint: s.hint, preview: s.preview, ...(s.editKind === "select" ? {} : numericBounds(s.key)) },
    detail: `批准后生效。${s.detail}`, effect: effect(false), facts: s.facts, coverageLead: s.coverageLead,
    statedBrief: { impact: s.impact, check: "核对改的是哪一项、现在和改后的值，理由写清依据或工单号。" },
  });
  // ── 成组（5 个）：一个按钮改一组，整组一起提交、一起批准 ──
  type MFField = { key: string; paramKey: string; label: string; placeholder?: string; inputKind?: "number" | "text" | "select"; options?: string[]; min?: number; max?: number; step?: number; wide?: boolean; warnAbove?: number; warnText?: string; explain?: ReactNode; warning?: (value: Record<string, string>) => string | undefined };
  type Multi = { name: string; title: string; fields: MFField[]; ascending?: boolean; hint: string; amplify?: boolean; detail: string; impact: string; coverageLead?: string; facts: ReactNode };
  const multi = (m: Multi) => open({
    briefKind: "config", name: `${m.name} 调整`, title: m.title, op: "param-multi", amplify: m.amplify,
    businessForm: {
      kind: "multi-field", amplifies: (values) => e3ConfigAmplifies(policy, Object.fromEntries(m.fields.map((field) => [field.paramKey, values[field.key]]))), ascending: m.ascending, hint: m.hint, requireAnyChange: true,
      fields: m.fields.map((f) => {
        const bounds = f.inputKind === "number" ? numericBounds(f.paramKey) : {};
        return { key: f.key, label: f.label, current: pE(f.paramKey), placeholder: f.placeholder, inputKind: f.inputKind, options: f.options, min: f.min ?? bounds.min, max: f.max ?? bounds.max, step: f.step ?? bounds.step, wide: f.wide, warnAbove: f.warnAbove, warnText: f.warnText, explain: f.explain, warning: f.warning };
      }),
    },
    paramKeys: m.fields.map((f) => ({ key: f.key, paramKey: f.paramKey })),
    detail: `批准后生效。${m.detail}`, effect: effect(true), facts: m.facts, coverageLead: m.coverageLead,
    statedBrief: { impact: m.impact, check: "核对这一组每一项的现在和改后，理由写清依据或工单号。这一组所有值都会发送，没改的按现在的值。" },
  });
  const unsettledFor = (keys: readonly string[]) => E3_PROPOSALS.find((p) => (p.state === "unknown" || p.state === "submitted" || p.state === "expired") && p.keys.some((key) => keys.includes(key)));
  const pendingTag = (keys: readonly string[]) => {
    const p = pendingFor(keys), u = unsettledFor(keys);
    const pendingDetail = E3_PROPOSALS.filter(p => p.state === "pending" && p.keys.some(k => keys.includes(k))).map(p =>
      `${changeText(p, skus)}。等另一位超级管理员批准，批准前按现在的值执行。`).join("\n");
    if (u) return <StatusTag tone="warn" explain={u.state === "submitted" ? "审批单已建成，现在批没批还没查到，先在页面上方查询原操作。" : "这一项有一次提交结果未知，先在页面上方查询原操作。"}>结果未知</StatusTag>;
    if (p) return <StatusTag tone="warn" icon={Clock3} explain={pendingDetail}>待批准</StatusTag>;
    return e3Proposals.locked(keys) && <StatusTag tone="warn" explain={`${LEGACY_LOCKED}。`}>结果未知</StatusTag>;
  };
  const adjust = (keys: readonly string[], onClick: () => void, batch = false, label = "调整", blocked?: string) => ctx.canWriteE3
    ? (describedBy: string | undefined) => <Button size="sm" aria-describedby={describedBy} onClick={onClick}
        disabledReason={e3Loading || e3Error ? "规则和统计没有读到" : e3Proposals.locked(keys) ? unsettledFor(keys) ? "这一项有一次提交结果未知，先在页面上方查询原操作" : pendingFor(keys) ? "这一项有一张待批准的申请，批准或驳回后才能再改" : LEGACY_LOCKED : !e3Proposals.allowed(batch) ? "没有发起审批的权限，修改要先提交审批" : blocked}>{label}</Button>
    : undefined;

  // ── 产能的预览：改后第几个月是多少 ──
  const keyMonths = [...new Set([s1, s2, cyc])];
  const capPreview = (key: string) => (value: string) => {
    const next = { ...policy, [key]: value };
    return <span>改后第 {keyMonths.join("、")} 月：{keyMonths.map((m) => capText(capacityAt(next, m))).join("、")}（现在 {keyMonths.map((m) => capText(capacityAt(policy, m))).join("、")}）。只对参与逐月下降的商品生效。</span>;
  };
  const capFacts = (key: string, stage: string) => <Facts><Fact k="改的是">{stage}</Fact><Fact k="影响谁">参与逐月下降的商品的设备；免递减的始终 100%</Fact></Facts>;
  const bandSingle = (band: 1 | 2 | 3) => {
    const key = `E.device.capacity.band${band}DeltaPct`;
    const stage = band === 1 ? `前期（第 1–${s1} 月）` : band === 2 ? `中期（第 ${s1 + 1}–${s2} 月）` : `后期（第 ${lateFrom} 月起）`;
    single({ label: NAMES[key], key, unit: "%", amplify: band === 3, title: `调整${stage.replace(/（.*/, "")}每月变化`,
      detail: "之后的产能按新值算，已发的任务和已结算的收益不变。",
      impact: `改${stage}每个月产能变化多少。调高（往正数方向）会让产能更高，平台按产能多付任务收益。`,
      hint: "−100 到 100，最多两位小数；负数是下降，正数是上升", preview: capPreview(key), coverageLead: "调高每月变化会让设备产能更高，平台多付任务收益", facts: capFacts(key, `${stage}每月变化`) });
  };

  // ── 数据 ──
  const ops = e3Operations;
  const okSum = ops.reduce((sum, item) => sum + item.ok, 0), failSum = ops.reduce((sum, item) => sum + item.fail, 0);
  const rate = okSum + failSum > 0 ? `${Number(((okSum / (okSum + failSum)) * 100).toFixed(1))}%` : null;
  const curve = curveOf(policy, cyc);
  const pendingCurve = pendingFor(["E.device.capacity.band1DeltaPct", "E.device.capacity.band2DeltaPct", "E.device.capacity.band3DeltaPct", "E.device.capacity.floorPct", "E.device.stageEarlyEnd", "E.device.stageMidEnd"]);
  const afterCurve = pendingCurve && curveOf({ ...policy, ...pendingCurve.after }, cyc);
  // 纵轴：TrendLines 把「最大值 + 四分之一跨度」取到 0.5 档，100% 的曲线会画到 150%，上半张图空着。
  // 这里按「最大值 + 四分之一跨度」取整到 5% 当显示上限，把值缩到上限 = 100 再交给它画，刻度和悬停都换算回百分比。只改比例，不改数。
  const plotted = [...curve, ...(afterCurve ?? []), num(floor)];
  const hi = Math.max(...plotted), lo = Math.min(...plotted);
  const scale = 100 / (Math.ceil((hi + ((hi - lo) * 0.25 || hi * 0.1)) / 5) * 5);
  const stages = stats && [
    { key: "early", slot: 1 as const, name: `前期（到第 ${s1} 月）`, value: stats.earlyDeviceCount },
    { key: "mid", slot: 2 as const, name: `中期（第 ${s1 + 1}–${s2} 月）`, value: stats.midDeviceCount },
    { key: "late", slot: 3 as const, name: `后期（第 ${lateFrom} 月起）`, value: stats.cliffDeviceCount },
  ];
  const inUse = stages ? stages.reduce((sum, stage) => sum + stage.value, 0) : null;
  const ledgerHref = "/finance/ledger?keyword=tradein&status=FAILED";

  return <div className="e3p">
    {header}
    <Conclusion state={tradeinOn ? "neutral" : "warn"} icon={tradeinOn ? Gauge : undefined}
      explain={<><p>平均月龄和三段台数只算在用设备，已回收、已停用、未激活、已退役的不算。月龄按购买时间算整月，没有时依次用激活时间、创建时间。</p><p>后期从第 {lateFrom} 月起，由「中期到第几月」决定。</p></>}>
      {tradeinOn ? "升级置换开启中" : "升级置换已关闭"}：平均月龄 {averageAgeMonths !== null ? `${Number(averageAgeMonths.toFixed(2))} 个月` : "—"}，{stats ? countText(stats.cliffDeviceCount) : "—"} 台已进入后期
    </Conclusion>

    {recovery}

    <ListBand label="设备和升级置换" mode="summary" items={[
      { key: "avg-age", label: "在用设备平均月龄", dot: "neutral", value: averageAgeMonths !== null ? String(Number(averageAgeMonths.toFixed(2))) : "—", unit: averageAgeMonths !== null ? "个月" : undefined,
        sub: `第 ${lateFrom} 月起进入后期`, explain: { label: "在用设备平均月龄说明", content: "在用设备从购买时间（没有时依次用激活、创建时间）到现在的整月数取平均，已回收、已停用、未激活、已退役的不算。没有在用设备时显示「—」。" } },
      { key: "cliff", label: "已进入后期的设备", dot: "neutral", value: stats ? countText(stats.cliffDeviceCount) : "—", unit: "台",
        sub: `月龄满 ${lateFrom} 个月`, explain: { label: "已进入后期的设备说明", content: "只按月龄数，不看设备的实际产能，也不看它的商品是否参与逐月下降，所以不一定都低于 100%。" } },
      { key: "tradein-count", label: "本月升级置换申请", dot: "neutral", value: stats ? countText(stats.tradeinMonthCount) : "—", unit: "笔",
        explain: { label: "本月升级置换申请说明", content: "本月（按业务日历的月初起）创建的升级置换申请，包括还没完成和被拒绝的。" } },
      { key: "tradein-usdt", label: "本月折抵金额", dot: "neutral", value: stats ? usdtText(stats.tradeinDiscountUsdt).replace(/ USDT$/, "") : "—", unit: "USDT",
        explain: { label: "本月折抵金额说明", content: "本月申请里的折抵金额合计，包括还没完成的申请。折抵只抵新设备货款，不进用户余额。" } },
    ]} />

    <div className="rd-split" data-detail="">
      <Panel title="产能随月龄变化" icon={Gauge} tone="role-4" sub={`画到第 ${cyc} 个月`} data-proof="e3-capacity-curve"
        explain={<><p>参与逐月下降的商品，产能从 100% 起每月乘以（1 + 这一段的每月变化 ÷ 100），不低于下限 {floor}%。图上显示两位小数，实际按六位算。</p><p>「曲线画几个月」只决定图画多长，不截断用户的产能。</p></>}
        actions={pendingCurve && <StatusTag tone="warn" icon={Clock3}>有待批准的修改</StatusTag>}>
        <div className="e3p-curve">
          <TrendLines label={`产能随月龄变化：第 0 月 100%，第 ${s1} 月 ${capText(curve[s1] ?? 0)}，第 ${s2} 月 ${capText(curve[s2] ?? 0)}，第 ${cyc} 月 ${capText(curve[cyc] ?? 0)}，下限 ${floor}%`}
            ticks={curve.map((_, m) => `${m} 月`)} format={(v) => capText(v / scale)} axisFormat={(v) => `${Number((v / scale).toFixed(1))}%`} height={300}
            series={[{ key: "now", label: "现在", slot: 4, values: curve.map((v) => v * scale) },
              ...(afterCurve ? [{ key: "pending", label: "批准后", slot: "other" as const, values: afterCurve.map((v) => v * scale) }] : [])]}
            marks={[{ key: "floor", text: `下限 ${floor}%`, value: num(floor) * scale, tone: "neutral" }]}
            event={{ index: Math.min(s2, cyc), text: `第 ${lateFrom} 月起后期` }} />
        </div>
      </Panel>

      <div className="e3p-side">
        <Panel title="在用设备在哪一段" icon={Hourglass} tone="role-3" sub={inUse ? `共 ${countText(inUse)} 台` : undefined} data-proof="e3-age-stages"
          explain={`按月龄分段：前期到第 ${s1} 月（含刚买的第 0 月），中期到第 ${s2} 月，后期从第 ${lateFrom} 月起。只算在用设备，口径同平均月龄。`}>
          {stages && inUse ? (() => {
            const positiveStages = stages.filter((stage) => stage.value > 0);
            if (positiveStages.length === 1) {
              return <p className="rd-dist-sole">{`在用设备全部在${positiveStages[0].name}`}</p>;
            }
            return <SegmentBar label="在用设备按月龄分段" segments={stages.map((stage) => ({ key: stage.key, slot: stage.slot, value: stage.value,
              label: stage.name, text: `${stage.name} ${countText(stage.value)} 台` }))} />;
          })()
            : <p className="e3p-sub">{stages ? "没有在用设备" : "—"}</p>}
        </Panel>

        <Panel title="最近 24 小时" icon={Clock3} tone="role-2" sub={rate ? `成功率 ${rate}` : "24 小时内没有处理"}
          explain={<><p>从现在往前 24 小时统计。成功率 = 成功 ÷（成功 + 失败），恢复不算进去；三类来源不同，同一台设备可能被算进多类。</p><p>恢复：回收、停用是之后被恢复的次数；置换是 24 小时内回退的申请数。</p><p>这页不代用户换机，也不处理单台设备；单台设备在「设备管理」里看。</p></>}
          actions={reach(ledgerHref, "finance_d4_read") && <Link className="rd-link" href="/finance/ledger?keyword=tradein&status=FAILED">查看失败的置换账单</Link>}>
          <Table label="最近 24 小时的回收、置换、停用">
            <thead><tr><Th>类别</Th><Th align="right">成功</Th><Th align="right">失败</Th><Th align="right">恢复</Th><Th>最近记录（{zone}）</Th></tr></thead>
            <tbody>
              {ops.length === 0 ? <TableMessage columns={5}>24 小时内没有记录</TableMessage> : ops.map((t) => (
                <Tr key={t.nm}>
                  <Td>{t.nm}</Td>
                  <Td align="right"><span className="e3p-num" data-zero={t.ok === 0 ? "" : undefined}>{countText(t.ok)}</span></Td>
                  <Td align="right"><span className="e3p-num" data-zero={t.fail === 0 ? "" : undefined} data-tone={t.fail > 0 ? "danger" : undefined}>{countText(t.fail)}</span></Td>
                  <Td align="right"><span className="e3p-num" data-zero={t.roll === 0 ? "" : undefined}>{countText(t.roll)}</span></Td>
                  <Td><span className="e3p-latest"><ListTime value={t.latestAt} /><Explain label={`${t.nm}最近记录的说明`} content="24 小时内这一类最后一条记录的时间，不分成功失败；没有记录时写「—」。每条的结果到「操作记录与审批」查。" /></span></Td>
                </Tr>))}
            </tbody>
          </Table>
        </Panel>
      </div>
    </div>

    {/* 任务产能节奏：产能随月龄下降（参与任务递减的商品） */}
    <Panel title="产能规则" icon={Gauge} tone="role-4" sub="7 项" data-proof="e3-capacity-rules"
      explain="产能按月龄分三段，每段每月按设定的比例变化。修改都先提交审批，另一位超级管理员批准后才生效。">
      <ConfigList label="产能规则">
        {([1, 2, 3] as const).map((band) => {
          const key = `E.device.capacity.band${band}DeltaPct`;
          const name = band === 1 ? `前期 · 第 1–${s1} 月` : band === 2 ? `中期 · 第 ${s1 + 1}–${s2} 月` : `后期 · 第 ${lateFrom} 月起`;
          return <ConfigRow key={key} name={name} value={`每月 ${signed(pE(key))}`} sub={pendingTag([key])}
            what="这一段每个月产能变化多少" when="批准后，之后的产能按新值算" effect="调高（往正数方向）产能更高，平台多付任务收益；调低产能更低。"
            note={band === 3 ? "后期变化最直接影响老设备的收益。" : undefined}
            action={adjust([key], () => bandSingle(band))} />;
        })}
        <ConfigRow name="三段的分界月份" value={`前期到第 ${s1} 月 · 中期到第 ${s2} 月`} sub={<>{pendingTag(["E.device.stageEarlyEnd", "E.device.stageMidEnd", "E.device.cycleMonths"])}<span className="e3p-sub">图上画 {cyc} 个月</span></>}
          what="三段各从第几个月到第几个月，和曲线画几个月" when="三个数一起提交，批准后一起生效" effect="跨过分界的月份改按另一段的比例算，有月份产能因此变高就算多付钱。「曲线画几个月」只影响图。"
          action={adjust(["E.device.stageEarlyEnd", "E.device.stageMidEnd", "E.device.cycleMonths"], () => multi({
            name: "产能分段周期", title: "调整三段的分界月份", ascending: true,
            hint: "要满足：前期截止月 < 中期截止月 < 曲线显示月数。",
            detail: "三个数一起提交、一起批准。前两项决定产能分段；曲线画几个月只影响这页图的长度，不截断用户的产能。",
            impact: "改产能三段的分界月份。分界改动让某个月的产能变高时，平台多付任务收益。",
            coverageLead: "这次改动会让某些月份的产能变高，平台多付任务收益",
            facts: <Facts><Fact k="现在">前期到第 {s1} 月，中期到第 {s2} 月，图上画 {cyc} 个月</Fact><Fact k="影响谁">参与逐月下降的商品的设备</Fact></Facts>,
            fields: [
              { key: "early", paramKey: "E.device.stageEarlyEnd", label: "前期截止月", inputKind: "number", placeholder: "3", explain: "前期从第 1 月到这个月。" },
              { key: "mid", paramKey: "E.device.stageMidEnd", label: "中期截止月", inputKind: "number", placeholder: "8", explain: "中期从前期之后到这个月；后期从下一个月开始。" },
              { key: "total", paramKey: "E.device.cycleMonths", label: "曲线显示月数", inputKind: "number", placeholder: "12", explain: "这页的产能图画多少个月，不影响用户的产能。" },
            ],
          }), true)} />
        <ConfigRow name="产能下限" value={`${floor}%`} sub={pendingTag(["E.device.capacity.floorPct"])}
          what="产能降到这里就不再下降" when="批准后，之后的产能按新值算" effect="调高后老设备产能更高，平台多付任务收益。下限只保证产能，不保证一直有任务或收益。"
          action={adjust(["E.device.capacity.floorPct"], () => single({ label: NAMES["E.device.capacity.floorPct"], key: "E.device.capacity.floorPct", unit: "%", title: "调整产能下限",
            detail: "参与下降的设备产能不低于这个值，免递减的始终 100%。下限只保证产能，不保证一直有任务或收益。",
            impact: "改产能最低降到多少。调高后老设备产能更高，平台多付任务收益。", hint: "0 到 100，最多两位小数",
            preview: capPreview("E.device.capacity.floorPct"), coverageLead: "调高下限会让老设备产能更高，平台多付任务收益",
            facts: capFacts("E.device.capacity.floorPct", "产能下限") }))} />
        <ConfigRow name="新机任务补贴天数" value={`${pE("E.device.capacity.subsidyDays")} 天`} sub={pendingTag(["E.device.capacity.subsidyDays"])}
          what="参与逐月下降的新设备在这些天里，App 显示「补贴中」，不显示产能百分比" where="App 设备卡片" when="批准后，已有设备下次显示也按新天数算"
          effect="只改 App 上的显示，不改产能和收益的计算。从购买时间算起，没有购买时间才从激活时间算。"
          action={adjust(["E.device.capacity.subsidyDays"], () => single({ label: NAMES["E.device.capacity.subsidyDays"], key: "E.device.capacity.subsidyDays", unit: "天", title: "调整新机任务补贴天数",
            detail: "参与逐月下降的新设备从购买时间（没有时从激活时间）算起这些天，App 显示「补贴中」。只改显示，不改产能和收益。已有设备下次显示也按新天数算。",
            impact: "改 App 显示「补贴中」的天数，不改产能和收益的计算。", hint: "0 到 1,000,000 的整数，0 表示不显示补贴",
            facts: <Facts><Fact k="改的是">新机任务补贴天数</Fact><Fact k="影响谁">参与逐月下降的设备在 App 上的显示</Fact></Facts> }))} />
        <ConfigRow name="哪些商品逐月下降" value={applyToSummary}
          sub={<>{pendingTag(APPLY_TO_KEYS)}{!applyToProblem && <span className="e3p-sub">始终 100%：{exempt.join("、") || "无"}<Explain label="逐月下降的商品" content={<><p>按曲线下降：{declining.join("、") || "无"}。</p>
            {offSale.length > 0 && <p>没有在售商品的类别保持原设置，不在这里调整：{offSale.map((s) => `${applyToName(s, skus)}${declines(s) ? "下降" : "始终 100%"}`).join("、")}。</p>}</>} /></span>}{!applyToProblem && invalidNote && <span className="e3p-sub">{invalidNote}</span>}</>}
          what="商城在售的商品是按上面的曲线下降，还是始终 100%（参与任务递减）" when="列出的商品一起提交，批准后对沿用同一产能规则的所有设备生效"
          effect="改成始终 100% 后，曲线低于 100% 的月份产能变高，平台多付任务收益；曲线高于 100% 时相反。"
          action={adjust(APPLY_TO_KEYS, () => multi({
            name: "产能是否逐月下降（按商品）", title: "调整哪些商品逐月下降",
            hint: "只列商城在售的商品。参与递减：按产能曲线逐月下降；免递减：始终 100%。",
            detail: "列出的商品一起提交、一起批准，批准后对沿用同一产能规则的所有设备生效，不改已结算的收益。",
            impact: "改在售商品的产能是否逐月下降。改成免递减时，曲线低于 100% 的月份产能变高，平台多付任务收益。",
            coverageLead: "这次改动会让某类设备产能更高，平台多付任务收益",
            facts: <Facts><Fact k="现在下降">{declining.join("、") || "无"}</Fact><Fact k="现在始终 100%">{exempt.join("、") || "无"}</Fact></Facts>,
            fields: onSale.map((s) => {
              const shared = onSaleNames(s, skus).length > 1;
              return { key: s.kind, paramKey: `E.device.capacity.applyTo.${s.kind}`, label: applyToName(s, skus), inputKind: "select" as const, options: ["参与递减", "免递减"],
                wide: shared, explain: shared ? `这些商品沿用 ${SKU_SERIES_NAMES[s.series!]} 的产能规则，共用一个设置。` : undefined };
            }),
          }), true, "调整", applyToProblem)} />
      </ConfigList>
    </Panel>

    {/* 升级置换阶梯：旧设备按已赚回比例分 5 档抵扣 */}
    <Panel title="升级置换规则" icon={ArrowLeftRight} tone="role-2" sub={tradeinOn ? "开启中" : "已关闭"} data-proof="e3-tradein-rules"
      explain={<><p>累计收益除以旧设备同型号的当前售价，得到抵扣档位。旧设备当前售价乘以档位比例就是抵扣额，最多抵到新设备售价，不进余额。</p><p>商品调价或规则生效后，未提交的置换按最新价格重新报价。已完成的置换保持成交金额。</p></>}>
      <ConfigList label="升级置换开关">
        <ConfigRow name="升级置换" value={<StatusTag tone={tradeinOn ? "ok" : "done"}>{tradeinOn ? "开启" : "关闭"}</StatusTag>} sub={pendingTag(["E.tradein.enabled"])}
          what="App 能不能发起升级置换" when="批准后，之后的报价和提交按新开关判断，已完成的不回溯"
          effect="关闭后 App 不再给出报价；开启后用户仍要满足设备、等级和商品的条件。开启算多付钱。"
          action={adjust(["E.tradein.enabled"], () => single({ label: NAMES["E.tradein.enabled"], key: "E.tradein.enabled", unit: "", editKind: "select", options: ["开", "关"], optionLabels: { 开: "开启", 关: "关闭" },
            title: tradeinOn ? "关闭升级置换" : "开启升级置换",
            detail: "开启后用户仍要满足设备、等级和商品条件；关闭后报价和提交都被拒绝。已完成的置换不回溯。",
            impact: "改 App 能不能升级置换。开启后会产生新的折抵，平台少收货款。",
            coverageLead: "开启升级置换会产生新的折抵，平台少收新设备货款",
            facts: <Facts><Fact k="改的是">升级置换开关</Fact><Fact k="本月申请">{stats ? `${countText(stats.tradeinMonthCount)} 笔` : "—"}</Fact></Facts> }))} />
      </ConfigList>

      <div className="e3p-ladder" data-proof="e3-tradein-ladder">
        <div className="e3p-ladder-head">
          <h3>各档抵扣比例<Explain label="分档怎么算" content={<><p>累计收益 ÷ 旧设备当前售价。小于界线 1 是第 1 档，等于界线时进入下一档，不小于界线 4 是第 5 档。</p><p>抵扣额为旧设备当前售价 × 档位比例，最多抵到新设备售价。</p></>} /></h3>
          {pendingTag([...cuts.map((_, i) => `E.tradein.ladder.cut${i + 1}`), ...credits.map((_, i) => `E.tradein.ladder.credit${i + 1}`)])}
          {ctx.canWriteE3 && <span className="e3p-ladder-actions">
            {adjust(cuts.map((_, i) => `E.tradein.ladder.cut${i + 1}`), () => multi({
              name: "分档界线", title: "调整分档界线", ascending: true,
              hint: "用累计收益 ÷ 旧设备当前售价分档。小于界线 1 是第 1 档，等于界线时进入下一档，不小于界线 4 是第 5 档。四条界线从小到大。",
              detail: "四条界线一起批准。之后的报价和提交按新界线；没提交的报价金额变了要重新报价，已完成的置换不变。",
              impact: "改旧设备按已赚回比例分到哪一档。界线往后挪，高抵扣档持续更久，平台多让利。",
              coverageLead: "这次改动会让某些旧设备落进抵扣更多的档，平台多让利",
              facts: <Facts><Fact k="现在">{cuts.map((c) => `${c}%`).join("、")}</Fact><Fact k="各档比例">{credits.map((c) => `${c}%`).join("、")}（这次不改）</Fact></Facts>,
              fields: [
                { key: "cut1", paramKey: "E.tradein.ladder.cut1", label: "界线 1（%）", inputKind: "number", placeholder: "25" },
                { key: "cut2", paramKey: "E.tradein.ladder.cut2", label: "界线 2（%）", inputKind: "number", placeholder: "50" },
                { key: "cut3", paramKey: "E.tradein.ladder.cut3", label: "界线 3（%）", inputKind: "number", placeholder: "75" },
                { key: "cut4", paramKey: "E.tradein.ladder.cut4", label: "界线 4（%）", inputKind: "number", placeholder: "100" },
              ],
            }), true, "调整分档界线")?.(undefined)}
            {adjust(credits.map((_, i) => `E.tradein.ladder.credit${i + 1}`), () => multi({
              name: "各档抵扣比例", title: "调整各档抵扣比例", amplify: true,
              hint: "第 1 档抵扣最多，往后逐档减少；不逐档递减会在批准时被拒绝。",
              detail: "五档一起批准。之后的报价和提交按新比例；没提交的报价金额变了要重新报价，已完成的置换不变。超过 75% 只是提醒。",
              impact: "改每一档能抵扣旧设备当前售价的比例。调高任一档，平台多让利。",
              coverageLead: "调高抵扣比例，平台多让利",
              facts: <Facts><Fact k="现在">{credits.map((c) => `${c}%`).join("、")}</Fact><Fact k="分档界线">{cuts.map((c) => `${c}%`).join("、")}（这次不改）</Fact></Facts>,
              fields: [
                { key: "credit1", paramKey: "E.tradein.ladder.credit1", label: "第 1 档（低于界线 1，%）", inputKind: "number", placeholder: "75", warnAbove: 75, warnText: "超过 75% 让利很大，提交前请看一下兑付覆盖率",
                  warning: (v) => [v.credit1, v.credit2, v.credit3, v.credit4, v.credit5].map(Number).some((c, i, all) => i > 0 && !(c < all[i - 1])) ? "五档要逐档递减，不然批准时会被拒绝。" : undefined },
                { key: "credit2", paramKey: "E.tradein.ladder.credit2", label: "第 2 档（%）", inputKind: "number", placeholder: "60", warnAbove: 75, warnText: "超过 75% 让利很大，提交前请看一下兑付覆盖率" },
                { key: "credit3", paramKey: "E.tradein.ladder.credit3", label: "第 3 档（%）", inputKind: "number", placeholder: "45", warnAbove: 75, warnText: "超过 75% 让利很大，提交前请看一下兑付覆盖率" },
                { key: "credit4", paramKey: "E.tradein.ladder.credit4", label: "第 4 档（%）", inputKind: "number", placeholder: "30", warnAbove: 75, warnText: "超过 75% 让利很大，提交前请看一下兑付覆盖率" },
                { key: "credit5", paramKey: "E.tradein.ladder.credit5", label: "第 5 档（不低于界线 4，%）", inputKind: "number", placeholder: "15", warnAbove: 75, warnText: "超过 75% 让利很大，提交前请看一下兑付覆盖率" },
              ],
            }), true, "调整抵扣比例")?.(undefined)}
          </span>}
        </div>
        <StepBar label="各档抵扣比例" unit="抵扣" max={100} items={credits.map((credit, i) => ({
          key: `credit${i + 1}`, label: `第 ${i + 1} 档`, value: num(credit), valueText: `${credit}%`,
          name: i === 0 ? `赚回不到 ${cuts[0]}%` : i === 4 ? `赚回 ${cuts[3]}% 及以上` : `赚回 ${cuts[i - 1]}%–${cuts[i]}%`,
        }))} />
        <div className="e3p-cuts">
          <span className="e3p-sub">分档界线（累计收益 ÷ 旧设备当前售价）</span>
          <ScaleBar label="分档界线" valueText={`第 1 档低于 ${cuts[0]}%；第 2 档 ${cuts[0]}% 到 ${cuts[1]}%；第 3 档 ${cuts[1]}% 到 ${cuts[2]}%；第 4 档 ${cuts[2]}% 到 ${cuts[3]}%；第 5 档 ${cuts[3]}% 及以上`}
            max={Math.max(100, num(cuts[3])) * 1.25} bands={{ labels: ["第 1 档", "第 2 档", "第 3 档", "第 4 档", "第 5 档"], openEnd: true, marks: cuts.map((c) => ({ value: num(c), text: `${c}%` })) }} />
        </div>
      </div>

      <ConfigList label="谁能换、怎么换">
        <ConfigRow name="谁能升级置换" value={pE("E.tradein.eligibility")} sub={pendingTag(["E.tradein.eligibility"])}
          what="用户等级达到多少才能升级置换" when="批准后，之后的资格判断按新等级" effect="门槛降低，能换的人更多，算多付钱。「全部用户」也仍要满足设备和商品条件。"
          action={adjust(["E.tradein.eligibility"], () => single({ label: NAMES["E.tradein.eligibility"], key: "E.tradein.eligibility", unit: "", editKind: "select", options: ELIGIBILITY, title: "调整谁能升级置换",
            detail: "用用户当前等级和门槛比；选「全部用户」也仍要满足设备、商品库存和上架条件。只影响之后的资格判断。",
            impact: "改升级置换的等级门槛。门槛降低，能换的人更多，平台多让利。",
            coverageLead: "降低等级门槛，能换的人更多，平台多让利",
            facts: <Facts><Fact k="改的是">谁能升级置换</Fact></Facts> }))} />
        <ConfigRow name="只能换更贵的新设备" value={<StatusTag tone={pE("E.tradein.requireHigherPrice") === "开" ? "ok" : "done"}>{pE("E.tradein.requireHigherPrice") === "开" ? "开启" : "关闭"}</StatusTag>} sub={pendingTag(["E.tradein.requireHigherPrice"])}
          what="新设备当前售价必须高于旧设备同型号的当前售价" when="批准后，之后的报价和提交按新规则" effect="关闭后可以换同价或更便宜的设备，应付可能是 0，算多付钱。"
          action={adjust(["E.tradein.requireHigherPrice"], () => single({ label: "仅限升级更高价设备", key: "E.tradein.requireHigherPrice", unit: "", editKind: "select", options: ["开", "关"], optionLabels: { 开: "开启", 关: "关闭" },
            title: pE("E.tradein.requireHigherPrice") === "开" ? "关闭「只能换更贵的新设备」" : "开启「只能换更贵的新设备」",
            detail: "开启时新设备当前售价必须高于旧设备同型号的当前售价。关闭后可以换同价或更便宜的设备，抵扣最多抵到新设备售价，应付可能是 0。仍须换成不同商品，并且旧设备同型号有有效售价。规则适用于之后的置换。",
            impact: "改升级置换要不要比价格。关闭后应付可能是 0，平台多让利。",
            coverageLead: "关闭后可以换同价或更便宜的设备，应付可能是 0",
            facts: <Facts><Fact k="改的是">只能换更贵的新设备</Fact></Facts> }))} />
        <ConfigRow name="每单最多抵扣台数" value={`${pE("E.tradein.maxDevicesPerOrder")} 台`}
          sub={<>{pendingTag(["E.tradein.maxDevicesPerOrder"])}{devicesOff && <StatusTag tone="warn" icon={Info} explain="现在每单只能用 1 台旧设备抵扣。这里存的是以前的值，实际按 1 台处理；要改只能改成 1。">只支持 1 台</StatusTag>}{!devicesOff && devicesStored !== "—" && <StatusTag tone="neutral">固定</StatusTag>}</>}
          what="一笔升级置换用几台旧设备抵扣" when={devicesOff ? "只能改成 1，批准后生效" : "固定 1 台，不能再改"} effect="每单只能用 1 台旧设备抵扣。"
          action={devicesOff ? adjust(["E.tradein.maxDevicesPerOrder"], () => single({ label: "单笔最多抵扣台数", key: "E.tradein.maxDevicesPerOrder", unit: "台", title: "把每单抵扣台数改成 1",
            detail: "现在每单只能用 1 台旧设备抵扣，只能改成 1。只影响之后的置换。",
            impact: "把以前存的台数改成 1，和实际一致。", hint: "只能填 1",
            facts: <Facts><Fact k="改的是">每单最多抵扣台数</Fact><Fact k="现在实际">每单只按 1 台处理</Fact></Facts> }), false, "改成 1 台") : undefined} />
        <ConfigRow name="近 30 天高频置换账户" value={stats ? `${countText(stats.k2ArbitrageHits)} 个` : "—"}
          what="近 30 天完成升级置换 3 次及以上，同期又有佣金或礼品入账的账户数" effect="只是参考计数，不代表这些账户被拦截，也不会自动处理；要核查到「异常套利与刷量排查」。" />
      </ConfigList>
    </Panel>

    {TASK_LOCK_KEYS.some((key) => pE(key) !== "—") && <Fold title="已停用的设置" icon={CircleSlash} tone="role-other" summary="1 组 · 不能再改"
      explain="这组已经停用，不再提示用户升级，也不能再改。这里只显示以前存的值。">
      <ConfigList label="已停用的设置">
        <ConfigRow name="提示升级的月损失金额" value={`入门 ${amountDisplay(pE("E.device.taskLock.s1"))} · Pro ${amountDisplay(pE("E.device.taskLock.pro"))} · 机柜 ${amountDisplay(pE("E.device.taskLock.rack"))} USDT`}
          sub={<>{pendingTag(TASK_LOCK_KEYS)}<StatusTag tone="neutral" icon={CircleSlash}>已停用</StatusTag></>}
          what="原来设计成设备每月少赚超过这个金额时提示用户升级" when="已停用，不能再改"
          note="不影响派单、任务和收益。" />
      </ConfigList>
    </Fold>}
    {manual}
  </div>;
}
