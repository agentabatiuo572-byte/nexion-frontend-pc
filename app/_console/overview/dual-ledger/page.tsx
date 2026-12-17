"use client";
import { permName } from "@/lib/admin/rbac-labels";
import { nextRecoveryDeadline, rebaseRecoveryFields, sendRecoveredDraft } from "@/lib/admin/abe-recovery-access";
import { useRecoveryDraftDiscard } from "@/app/components/domain-views/recovery-draft-discard";
import { usePendingReplayDeadline } from "@/app/components/domain-views/design-kit";

/**
 * B1 资金与应付款总览。先答「付不付得起」：结论句、可用储备对应付款、覆盖率和红线健康线的距离；
 * 再答「欠的钱谁是大头」「趋势往哪走」「有没有告警要我处理」。
 * 保留既有界面和请求合同；业务写入保存原请求，审计导出按 B4-PD02 可直接重试。
 * 写入结论不替代当前读取，账本和独立的预测口径差额均在写入后刷新。
 */
import "./dual-ledger.css";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { ArrowDownUp, ChevronRight, Download, Gauge, RefreshCw, ReceiptText, SearchCheck, ShieldAlert, ShieldCheck, ShieldQuestion, SlidersHorizontal, TrendingUp } from "lucide-react";
import { RecoveryPanel, recoveryTitle, type RecoveryItem } from "@/app/components/domain-views/recovery-panel";
import {
  ListTime,
  BlockState, Button, Cell, Conclusion, Donut, Explain, Fact, Facts, Figure, IrreversibleTag, NumberInput, DiffField,
  Notice, PageHeader, Panel, RdPage, ReleaseModal, StatusTag, Table, Td, Th, ThresholdMeter, Tr, TrendLines,
  type ChartSlot, type StateTone,
} from "@/app/components/rd";
import { useBDomainDashboard, type BLedger } from "@/lib/admin/b-client";
import { downloadD3Csv, fetchD3NetExposure, type D3NetExposure } from "@/lib/admin/d-client";
import { bThresholdRecovery, discardThresholdRecoveryDraft, pendingThresholdConfigApproval, submitB1ThresholdApproval, thresholdRecoveryDrafts } from "@/lib/admin/withdrawal-config-approval";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { b1Commands, b1Recovery, executeB1Command, queryB1InjectionReceipt, type B1PendingWrite, type B1CommandFacts } from "@/lib/admin/b1-commands";
import { RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { isBCommandRejection } from "@/lib/admin/b-command-rejection";
import { isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { ConfirmReadConflict } from "@/lib/admin/h-conflict-review";
import { DOutcomeUnknownError } from "@/lib/admin/d-client";
import { TREASURY_VALUATION_UNAVAILABLE } from "@/lib/admin/treasury-valuation";
import { amountDigits, amountText } from "@/lib/admin/treasury-amount";
import { HELD_LIABILITY_CATEGORIES, LIABILITY_EXPLANATIONS, liabilityDisplayName } from "@/lib/admin/liability-labels";
import { businessListTime, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { operatorCopyText } from "@/lib/admin/operator-copy";
import { fmtConfigPct, fmtNum, fmtPct } from "@/lib/format";
import { OperationConfirmModal, useToast, type BusinessFormValue, type OwnFormField } from "@/app/components/domain-views/design-kit";
import { useReach } from "@/lib/nav/use-reach";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { formatCoverageNumber, smallCoverageDistance } from "./coverage-format";

const round2 = (n: number) => Math.round(n * 100) / 100;

// 驾驶舱决策动作(高敏,均走操作确认)。
type Mc = (
  | { kind: "threshold"; idempotencyKey: string; baseline: Pick<BLedger, "redlinePct" | "healthyPct" | "thresholdVersion"> }
  | { kind: "injection" | "ack" | "export"; idempotencyKey: string }
) & { requestKey?: string; original?: B1PendingWrite; facts?: B1CommandFacts; approvalRecovery?: true; draft?: BusinessFormValue; draftReason?: string; otherChanges?: string[]; recoveryDraftKey?: string };

function command(kind: Exclude<Mc["kind"], "threshold">): Mc {
  return { kind, idempotencyKey: `b1-${kind}-${crypto.randomUUID()}` };
}

function rebaseThreshold(before: { redlinePct: number; healthyPct: number },
  mine: { redlinePct: number; healthyPct: number }, latest: typeof before) {
  const merged = rebaseRecoveryFields(before, mine, latest);
  return {
    draft: { redlinePct: String(merged.redlinePct), healthyPct: String(merged.healthyPct) },
    otherChanges: [
      before.redlinePct !== latest.redlinePct && `红线 ${fmtConfigPct(before.redlinePct)} → ${fmtConfigPct(latest.redlinePct)}`,
      before.healthyPct !== latest.healthyPct && `健康线 ${fmtConfigPct(before.healthyPct)} → ${fmtConfigPct(latest.healthyPct)}`,
    ].filter((value): value is string => !!value),
  };
}

const B1_TIME_EXPLAIN = "打开、点「刷新」和改动后加载，不自动刷新。储备、应付款、覆盖率和告警是同一次加载；预测口径差额另外加载，时间写在那一块里。";
/** 全页时间一种写法：2026-11-13 14:30（北京时间），和资金储备与应付款一致。 */
const THRESHOLD_REFRESHED = "当前阈值已更新，请核对后再保存。";
const timeText = (value: string | undefined) => `${formatBusinessTimeCompact(value, "—")}（${businessZone().label}）`;
const pctText = (value: number) => `${formatCoverageNumber(value)}%`;
const pointsText = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });
const money = (value: number | null, digits?: number) => (value === null ? TREASURY_VALUATION_UNAVAILABLE : `${amountText(value, digits)} USDT`);
const signedMoney = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${amountText(Math.abs(value))} USDT`;
const UVT_NOTE = "UVT 锁仓到期应付按最新有效价格折算。没有有效价格时，这一类金额、应付款合计、覆盖率、差额和各类占比都写「暂时无法估值」；储备和其余 8 类照常显示。";
/** 一类占到这个比例时，环几乎是单色，说明不了构成，写一句话（和资金储备与应付款一致）。 */
const RING_DOMINANT_SHARE = 0.9;

/**
 * 业务写入及审批的本标签页恢复记录。原请求在发送前保存；导出不进入 R1。
 * 写法照资金储备与应付款的待确认条：页头下、结论句上，一条一个 Notice，24 小时后只核对不重试。
 */
interface B1PendingCommand {
  commandKey: string;
  createdAt: number;
  /** 操作和对象，一行写得下。 */
  object: string;
  tag: { tone: StateTone; label: string };
  /** 紧跟标签的一句结论。 */
  line: string;
  body: ReactNode;
  expired: boolean;
  /** 展开后：能做什么。过期后直接写入查不到不等于没执行；审批单查不到可以解除。 */
  note: string;
  onRetry?: () => void;
  queryLabel?: string;
  onQuery?: () => void;
  onRestore?: () => void;
  onDiscard?: () => void;
  queryHref?: string;
  queryHrefLabel?: string;
  /** 只有审批提案过期、且刚刚按原请求查询明确没有这张单时才给（决定 R1-提案过期）。 */
  onRelease?: () => void;
}

const READ_CURRENT_VALUE = "读取当前值";
const EXPORT_WAIT_FOR_FUNDS = "数据恢复前暂不能导出。";

/** 和资金页同一个恢复面板：每条一行，按钮位置固定，「到操作记录与审批核对」整块只放一次。 */
function PendingCommands({ items, auditReachable }: { items: readonly B1PendingCommand[]; auditReachable: boolean }) {
  const waiting = items.filter((item) => item.tag.label === "待审批").length;
  const recoveryInstruction = items.some(item => item.queryLabel)
    ? "请按各条提示核对。"
    : "先查询原操作；";
  // 只剩旧的储备注入记录时这页只能查询，不写「按原操作重试」（OP-95）。
  const retryNote = items.some(item => item.onRetry) ? "24 小时内只能按原操作重试，不能改值。" : "";
  return (
    <RecoveryPanel title={recoveryTitle(items.length - waiting, waiting)} tone="warn" explainLabel="结果未知怎么处理"
      explain={`这些操作发出后没收到明确结果，可能已经生效。${recoveryInstruction}${retryNote}有结果前，红线和健康线不能再提交。`}
      foot={auditReachable ? <Link className="rd-link" href="/platform/audit" prefetch={false}>到操作记录与审批核对</Link> : undefined}
      items={items.map((item): RecoveryItem => ({
        key: item.commandKey, object: item.object, createdAt: item.createdAt, tag: <StatusTag tone={item.tag.tone}>{item.tag.label}</StatusTag>, line: item.line,
        actions: <>
          {item.onQuery && <Button size="sm" icon={<SearchCheck size={14} aria-hidden />} onClick={item.onQuery}>{item.queryLabel ?? "查询原操作"}</Button>}
          {item.queryHref && <Link className="rd-link" href={item.queryHref} prefetch={false}>{item.queryHrefLabel}</Link>}
          {item.onRestore && <Button size="sm" onClick={item.onRestore}>重新确认</Button>}
          {item.onDiscard && <Button size="sm" onClick={item.onDiscard}>放弃这份草稿</Button>}
          {!item.expired && item.onRetry && <Button size="sm" onClick={item.onRetry}>按原操作重试</Button>}
          {item.onRelease && <Button size="sm" onClick={item.onRelease}>核实后解除</Button>}
        </>,
        detail: <><p>{item.body}</p><p>{item.note}</p></>,
      }))} />
  );
}

function GapTag({ net }: { net: number }) {
  return net > 0 ? <StatusTag tone="ok">有富余</StatusTag> : net === 0 ? <StatusTag tone="warn">刚好够</StatusTag> : <StatusTag tone="danger">不够付</StatusTag>;
}

function SplitMoney({ value, digits, raw, signed, size, tone }: {
  value: number | null;
  digits?: number;
  raw?: number;
  signed?: boolean;
  size?: "md" | "sm";
  tone?: "pos" | "neg";
}) {
  if (value === null) {
    return <span className="b1-num" data-words="" data-zero=""><span className="b1-num-i">{TREASURY_VALUATION_UNAVAILABLE}</span></span>;
  }
  const zero = value === 0;
  const sign = value < 0 ? "−" : signed && value > 0 ? "+" : "";
  const formatted = amountText(Math.abs(value), digits);
  const dot = formatted.indexOf(".");
  const whole = dot >= 0 ? formatted.slice(0, dot) : formatted;
  const frac = dot >= 0 ? formatted.slice(dot + 1) : "";
  const full = `${sign}${raw === undefined ? formatted : Math.abs(raw).toLocaleString("en-US", { maximumFractionDigits: 8 })} USDT`;
  return (
    <span className="b1-num" data-size={size} data-tone={zero ? undefined : tone} data-zero={zero ? "" : undefined} title={full}>
      <span className="b1-num-i">{sign}{whole}{frac && <span className="b1-num-d">.{frac}</span>}</span>
      <span className="b1-num-u">USDT</span>
    </span>
  );
}

/**
 * 覆盖率走势。健康线的字写在线上方、红线的字写在线下方；覆盖率很高时两条线都贴着图底，红线的字会压到底部刻度（VS-49）。
 * 这时量一下位置：两条线之间放得下一行字，红线的字改到它自己的线上方；放不下，两行字都写到健康线上方，上下叠开，不盖线也不盖刻度。
 */
function CoverageTrend(props: ComponentProps<typeof TrendLines>) {
  const box = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState<{ red: number; healthy: number } | null>(null);
  useLayoutEffect(() => {
    const plot = box.current?.querySelector<HTMLElement>(".rd-chart-plot");
    const healthy = box.current?.querySelector<HTMLElement>('.rd-chart-ref[data-tone="ok"]');
    const red = box.current?.querySelector<HTMLElement>('.rd-chart-ref[data-tone="danger"]');
    const label = red?.querySelector("span")?.offsetHeight ?? 0;
    const next = !plot || !healthy || !red || red.offsetTop + label + 1 <= plot.clientHeight ? null
      : red.offsetTop - healthy.offsetTop >= label + 4 ? { red: 3, healthy: 3 }
      : { red: red.offsetTop - healthy.offsetTop + 3, healthy: label + 5 };
    setLift(current => current?.red === next?.red && current?.healthy === next?.healthy ? current : next);
  });
  return <div ref={box} className="b1-trend-chart" data-refs-low={lift ? "" : undefined}
    style={lift ? { "--b1-red-lift": `${lift.red}px`, "--b1-healthy-lift": `${lift.healthy}px` } as CSSProperties : undefined}>
    <TrendLines {...props} />
  </div>;
}

export default function DualLedgerPage() {
  const bDomain = useBDomainDashboard();
  const { ledger: LEDGER, alerts } = bDomain;
  const session = useAdminAuth((s) => s.session);
  const operator = useAdminAuth((s) => s.operator || s.session?.operator || s.session?.username || "");
  const authorities = useAdminAuth((s) => s.session?.authorities ?? []);
  const reach = useReach();
  const canConfigureThresholds = authorities.includes("overview_b1_redline_write");
  const canExport = authorities.includes("finance_d3_export");
  const canAcknowledge = authorities.includes("overview_b1_write");
  const [toastNode, setToast] = useToast();
  const discardRecovery = useRecoveryDraftDiscard();
  const [injectionNotes, setInjectionNotes] = useState<Record<string, string>>({});
  /** 查到没有登记的旧注入：记录已结案，原输入留在这页供核对，关掉才收起。 */
  const [unregistered, setUnregistered] = useState<{ record: B1PendingWrite; why: string }[]>([]);
  const [mc, setActionConfirm] = useState<Mc | null>(null);
  const [, setPendingRevision] = useState(0);
  const [needsRead, setNeedsRead] = useState(false);
  const [exposureRevision, setExposureRevision] = useState(0);
  // 只管界面：过期审批刚查到「没有这张单」、正在开解除框、这次会话里查到的待审批单。
  const [releasing, setReleasing] = useState<B1PendingWrite | "approval" | null>(null);
  useSyncExternalStore(bThresholdRecovery.subscribe, bThresholdRecovery.getRevision, () => 0);
  useSyncExternalStore(b1Recovery.subscribe, b1Recovery.getRevision, () => 0);
  const [verifiedPendingKey, setVerifiedPendingKey] = useState<string | null>(null);
  // 只管界面：写入已确认、随后重读失败时，读取失败页上留着这句结论，下一次读到数据就清掉。
  const [savedWhileUnread, setSavedWhileUnread] = useState<string | null>(null);
  useEffect(() => { if (bDomain.hasData && !bDomain.loading && !bDomain.error) setSavedWhileUnread(null); }, [bDomain.hasData, bDomain.loading, bDomain.error]);
  const syncPending = () => setPendingRevision(value => value + 1);
  const pendingWrites = session ? b1Commands.list().filter(record => record.adminId === String(session.adminId)) : [];
  const pendingApproval = session ? pendingThresholdConfigApproval("B1", session.adminId) : undefined;
  usePendingReplayDeadline(nextRecoveryDeadline(pendingApproval ? [...pendingWrites, pendingApproval] : pendingWrites));
  useEffect(() => { setPendingRevision(value => value + 1); }, [session?.adminId]);
  useEffect(() => {
    if (bDomain.hasData && !bDomain.loading && !bDomain.error) {
      setNeedsRead(false);
    }
  }, [bDomain.data, bDomain.hasData, bDomain.loading, bDomain.error]);
  const [showZero, setShowZero] = useState(false);
  const [exposure, setExposure] = useState<D3NetExposure | null>(null);
  const [exposureError, setExposureError] = useState("");
  const refreshExposure = () => setExposureRevision(value => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        setExposureError("");
        setExposure(null);
        const next = await fetchD3NetExposure("30d", controller.signal);
        if (!controller.signal.aborted) setExposure(next);
      } catch (err) {
        if (controller.signal.aborted) return;
        setExposure(null);
        setExposureError(displayAdminReadError(err));
      }
    })();
    return () => controller.abort();
  }, [exposureRevision]);

  const header = (meta?: ReactNode, actions?: ReactNode) => (
    <PageHeader pageId="B1" align="summary" title="资金与应付款总览" summary="看平台付不付得起欠用户的钱，差多少、往哪走。" actions={actions} readOnly={readOnly}
      guideExtra={!canConfigureThresholds && (canAcknowledge || canExport) ? <p>{`调整阈值需要「${permName("overview_b1_redline_write")}」权限。`}</p> : undefined}
      meta={<span className="rd-toolbar">{meta}<Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={bDomain.loading} onClick={() => void refreshB1()}>刷新</Button></span>} />
  );

  const {
    reserveUsd,
    liabilitiesUsd,
    valuationReliable,
    coverageRatio,
    redlinePct,
    healthyPct,
    accounts,
    netFlow24hUsd,
    queueBacklogCount,
    queueBacklogUsd,
    avgRiskScore,
    coverageSeriesPoints,
    coverageSeriesIntervalHours,
    prev,
  } = LEDGER;
  const generatedAt = bDomain.data?.generatedAt;
  const b1DataError = accounts.length === 0;
  const noLiabilities = valuationReliable && !b1DataError && liabilitiesUsd === 0 && accounts.every(account => account.amount === 0);
  const coverageAvailable = valuationReliable && !noLiabilities;
  const warnings = bDomain.warnings ?? [];
  const warningNotice = warnings.length > 0 && (
    <Notice tone="warn" title="部分设置未生效">
      {warnings.slice(0, 4).map((warning) => (
        <p key={`${warning.key}-${warning.code}`}><span data-mono>{warning.key}</span> · {warning.code}：{warning.message}</p>
      ))}
      {warnings.length > 4 && <p>另有 {warnings.length - 4} 条未展开。</p>}
    </Notice>
  );
  const netExposure = reserveUsd - liabilitiesUsd;
  // 两个两位小数相减会带浮点尾数，显示按两位写，不造位数（F04）。
  const netShown = round2(netExposure);

  // 派生:阈值和熔断态均以后端接口为准。
  const effRedline = Number(redlinePct);
  const alertAcked = alerts.coverageRedlineAcked;

  // 覆盖率 zone(以生效红线判定)
  const zone = LEDGER.redlineBreached ? "danger" : coverageRatio < healthyPct ? "warning" : "success";
  // 页面拿到的是两位小数的覆盖率，后端护栏用未舍入的值比较（F05）：刚好压线时不画成安全。
  const onRedline = coverageRatio === effRedline;
  const onHealthy = coverageRatio === healthyPct;
  const coverTone = zone === "danger" ? "danger" : zone === "warning" || onHealthy ? "warn" : "ok";

  const bufferPct = coverageRatio - effRedline;
  const toHealthy = coverageRatio - healthyPct;
  const smallRedlineGap = smallCoverageDistance(bufferPct);
  const smallHealthyGap = smallCoverageDistance(toHealthy);
  const redlineGap = smallRedlineGap ?? `${formatCoverageNumber(Math.abs(bufferPct))} 个百分点`;
  const healthyGap = smallHealthyGap ?? `${formatCoverageNumber(Math.abs(toHealthy))} 个百分点`;
  const exactComparison = "（按精确值判断）";
  const distanceText =
    zone === "danger"
      ? coverageRatio < effRedline ? `低于红线 ${redlineGap}${smallRedlineGap ? exactComparison : ""}` : "系统按精确值判断已低于红线"
      : onRedline
        ? "正好在红线上"
        : zone === "warning"
          ? `高于红线 ${redlineGap}，低于健康线 ${healthyGap}${smallRedlineGap || smallHealthyGap ? exactComparison : ""}`
          : onHealthy
            ? `正好在健康线上，高于红线 ${redlineGap}${smallRedlineGap ? exactComparison : ""}`
            : `高于健康线 ${healthyGap}，离红线还有 ${redlineGap}${smallRedlineGap || smallHealthyGap ? exactComparison : ""}`;

  // 旧序列缺少来源标记，不能当作真实历史。保留真实点之间的原始时段，缺测处断线。
  const realCoveragePoints = (coverageSeriesPoints ?? [])
    .map((point, index) => ({ ...point, index, value: Number(point.coverageRatio) }))
    .filter((point) => point.backcast === false);
  const firstCoverage = realCoveragePoints[0];
  const latestCoverage = realCoveragePoints.at(-1);
  const coverageTrend = firstCoverage && latestCoverage && realCoveragePoints.length >= 2
    && realCoveragePoints.some((point) => point.value !== 0)
    ? { first: firstCoverage, latest: latestCoverage, periods: latestCoverage.index - firstCoverage.index }
    : null;
  const coverageRange = coverageTrend
    ? `${formatBusinessTimeCompact(coverageTrend.first.at)} 至 ${timeText(coverageTrend.latest.at)}`
    : undefined;
  const trendValues = coverageTrend && coverageSeriesPoints
    ? coverageSeriesPoints.slice(coverageTrend.first.index, coverageTrend.latest.index + 1)
      .map((point) => point.backcast === false ? Number(point.coverageRatio) : null)
    : [];
  const slope = coverageTrend
    ? (coverageTrend.latest.value - coverageTrend.first.value) / coverageTrend.periods
    : 0;
  const windowsToRedline =
    coverageTrend && slope < -0.01 && coverageTrend.latest.value > effRedline
      ? Math.max(1, Math.round((coverageTrend.latest.value - effRedline) / -slope))
      : null;
  const trendMsg = windowsToRedline != null ? `覆盖率在下降，按这个速度约 ${windowsToRedline} 个时段后跌破红线` : slope < -0.01 ? "覆盖率在下降" : slope > 0.01 ? "覆盖率在上升" : "覆盖率没有明显变化";
  const seriesTicks = trendValues.map((_, index) => {
    const back = trendValues.length - 1 - index;
    if (back === 0) return "最新";
    return coverageSeriesIntervalHours ? `${back * coverageSeriesIntervalHours}h 前` : `前 ${back} 段`;
  });
  const coverageTrendNote = !firstCoverage
    ? coverageSeriesPoints ? "这段时间暂无数据（0 个真实覆盖率点）。" : "这段时间暂无可确认的覆盖率历史数据。"
    : realCoveragePoints.length === 1
      ? `数据不足，暂时无法显示覆盖率走势：仅有 1 个真实数据点，记录于 ${timeText(firstCoverage.at)}。`
      : "这段时间的覆盖率记录均为 0%。";

  // 真实环比(对上一统计窗口),替代硬编码 delta
  const prevReserve = Math.abs(prev.reserveUsd) > 0 ? prev.reserveUsd : reserveUsd || 1;
  const reserveChg = round2(((reserveUsd - prevReserve) / prevReserve) * 100);

  // 应付负债科目(占比派生)
  const liabRows = accounts.map((a) => ({ ...a, pct: liabilitiesUsd > 0 ? round2((a.amount / liabilitiesUsd) * 100) : 0 }));
  const liabName = (a: (typeof liabRows)[number]) => liabilityDisplayName(a.key, operatorCopyText(a.label));
  const liabAmount = (a: (typeof liabRows)[number]) => (!valuationReliable && a.key === "nex_v2_future" ? null : a.amount);
  const ranked = [...liabRows].sort((a, b) => (liabAmount(b) ?? -1) - (liabAmount(a) ?? -1));
  const zeroRows = ranked.filter((a) => liabAmount(a) === 0);
  const listed = showZero ? ranked : ranked.filter((a) => liabAmount(a) !== 0);
  const liabDigits = amountDigits(ranked.map(liabAmount));
  const positive = ranked.filter((a) => (liabAmount(a) ?? 0) > 0);
  const slots = new Map<string, ChartSlot>();
  let ring: ReactNode = null;
  let ringNote: ReactNode = null;
  if (!valuationReliable) {
    ringNote = <p className="rd-note">UVT 锁仓到期应付缺少有效价格，合计和占比暂时无法估值，所以不画构成环。</p>;
  } else if (positive.length < 2) {
    const only = positive[0];
    ringNote = (
      <p className="rd-note">
        {only ? <>全部是<span title={LIABILITY_EXPLANATIONS[only.key] ?? operatorCopyText(only.label)}>{liabName(only)}</span>。</> : "目前没有应付款。"}
      </p>
    );
  } else if (liabilitiesUsd > 0 && positive[0].amount / liabilitiesUsd >= RING_DOMINANT_SHARE) {
    ringNote = <p className="rd-note">几乎全是{liabName(positive[0])}，占 {fmtPct(positive[0].pct)}。</p>;
  } else {
    positive.slice(0, 2).forEach((a, index) => slots.set(a.key, (index + 1) as ChartSlot));
    const rest = positive.slice(2);
    const restSum = round2(rest.reduce((sum, a) => sum + a.amount, 0));
    const parts = [
      ...positive.slice(0, 2).map((a, index) => ({ key: a.key, label: liabName(a), value: a.amount, slot: (index + 1) as ChartSlot, text: money(a.amount), share: fmtPct(a.pct) })),
      ...(restSum > 0 ? [{ key: "rest", label: `其他 ${rest.length} 类`, value: restSum, slot: "other" as ChartSlot, text: money(restSum), share: fmtPct(round2((restSum / liabilitiesUsd) * 100)) }] : []),
    ];
    rest.forEach((a) => slots.set(a.key, "other"));
    // 环中间放不下 10 位以上的金额时写有金额的类数，合计在面板标题旁和统计里都有，不缩写金额。
    const total = amountText(liabilitiesUsd);
    ring = <Donut legend={false} label="应付款构成" center={total.length <= 12 ? total : `${positive.length} 类`} centerLabel={total.length <= 12 ? "USDT" : "有金额"} segments={parts} />;
  }

  const statDigits = amountDigits(valuationReliable ? [reserveUsd, liabilitiesUsd] : [reserveUsd]);

  const thresholdBaseline = mc?.kind === "threshold" ? mc.baseline : null;
  const directPastDeadline = !!mc?.original && mc.original.expiresAt <= Date.now();
  const dialogFacts: B1CommandFacts = mc?.original?.facts ?? mc?.facts ?? { reserveUsd, valuationReliable, noLiabilities, redlineBreached: LEDGER.redlineBreached, coverageRatio, redlinePct, healthyPct, thresholdVersion: LEDGER.thresholdVersion, generatedAt };
  const newWriteBlocked = !bDomain.hasData || !!bDomain.error || bDomain.loading || needsRead || !!b1DataError;
  const mainLoading = bDomain.loading && !bDomain.hasData && !bDomain.error;
  const exportDisabledReason = mainLoading
    ? "正在加载资金数据，读完再导出"
    : !bDomain.hasData || bDomain.error || (bDomain.loading && needsRead)
      ? EXPORT_WAIT_FOR_FUNDS
      : b1DataError
        ? "应付款明细为空，重读后再导出"
        : undefined;
  const writePermission = (kind: B1PendingWrite["kind"]) => kind === "threshold" ? canConfigureThresholds : kind !== "injection" && canAcknowledge;
  const refreshB1 = async () => {
    setNeedsRead(true);
    refreshExposure();
    const next = await bDomain.reload();
    if (next) setNeedsRead(false);
    return next;
  };
  const readActive = async () => {
    const next = await refreshB1();
    if (!next) throw new Error("资金数据读取失败，不显示旧数据");
    return next;
  };
  const thresholdConflict = (current: Extract<Mc, { kind: "threshold" }>, values: BusinessFormValue) =>
    new ConfirmReadConflict({
      readLatest: async () => {
        const { ledger } = await readActive();
        const rebased = rebaseThreshold(current.baseline, {
          redlinePct: round2(Number(values.redlinePct)), healthyPct: round2(Number(values.healthyPct)),
        }, ledger);
        setActionConfirm(open => open?.idempotencyKey === current.idempotencyKey ? {
          kind: "threshold", idempotencyKey: `b1-threshold-${crypto.randomUUID()}`,
          baseline: ledger, recoveryDraftKey: current.recoveryDraftKey, ...rebased,
        } : open);
        return true;
      },
      renderNotice: readLatest => <BlockState state="error" title={THRESHOLD_REFRESHED} onRetry={readLatest} retryLabel="加载最新" />,
    }, THRESHOLD_REFRESHED);
  // 框关掉之后框里的错误行看不到，原因改用提示条写一次；缺权限由外壳统一提示。
  const toastClosedDialogError = (error: unknown) => { if (!isPermissionDenied(error)) setToast(displayAdminError(error)); };
  const submitThresholdApproval = async (reason: string, values: BusinessFormValue, lookupOnly = false) => {
    if (!session || !thresholdBaseline) return false;
    const original = pendingThresholdConfigApproval("B1", session.adminId);
    if (mc?.kind === "threshold") setActionConfirm({ ...mc, facts: dialogFacts, approvalRecovery: true });
    setNeedsRead(true);
    try {
      const result = await submitB1ThresholdApproval(session, original?.values ?? {
        expectedVersion: thresholdBaseline.thresholdVersion!,
        redlinePct: round2(Number(values.redlinePct)),
        healthyPct: round2(Number(values.healthyPct)),
      }, original?.reason ?? reason, readActive, lookupOnly ? "query" : original ? "retry" : "new", dialogFacts, mc?.recoveryDraftKey);
      if (!result) return false;
      if (result.ticket.status === "pending") setVerifiedPendingKey(pendingThresholdConfigApproval("B1", session.adminId)?.commandKey ?? null);
      setToast(result.acknowledgement);
      setActionConfirm(current => current?.idempotencyKey === mc?.idempotencyKey ? null : current);
      return true;
    } catch (error) {
      if (!original && isBCommandRejection(error, false)) {
        if (mc?.kind === "threshold") setActionConfirm({ ...mc, approvalRecovery: undefined, draft: values, draftReason: reason });
        if (mc?.kind === "threshold" && error instanceof Error && "backendMessage" in error && error.backendMessage === "CONFIG_VERSION_CONFLICT") {
          throw thresholdConflict(mc, values);
        }
        await refreshB1();
      } else if (original && !pendingThresholdConfigApproval("B1", session.adminId)) {
        setActionConfirm(null);
        toastClosedDialogError(error);
        await refreshB1();
      }
      throw error;
    } finally { syncPending(); }
  };

  const onMcConfirm = async (reason: string, _newValue?: string, businessValue?: BusinessFormValue) => {
    if (!mc || !session) return;
    const current = mc;
    try {
      if (current.kind === "export") {
        if (!canExport || exportDisabledReason) return;
        await downloadD3Csv("reconciliation", reason, operator, `b1-export-${crypto.randomUUID()}`);
        setToast("对账 CSV 已开始下载");
        setActionConfirm(null);
        return;
      }
      if (!writePermission(current.kind)) throw new Error("当前账号没有此操作权限，请刷新权限后核对原操作。");
      if (current.kind === "threshold" && (current.approvalRecovery || pendingApproval && !current.original)) {
        await submitThresholdApproval(reason, businessValue!);
        return;
      }
      let original = current.original;
      if (original && !b1Commands.list().some(record => record.commandKey === original!.commandKey)) {
        const handled = new Error("原操作已处理，请刷新后再操作。");
        setActionConfirm(null);
        toastClosedDialogError(handled);
        throw handled;
      }
      if (!original) {
        if (newWriteBlocked || pendingWrites.some(record => record.kind === current.kind) || current.kind === "threshold" && pendingApproval) {
          throw new Error("请先刷新并核对原操作，再发起新修改。");
        }
        let body: string;
        const form = businessValue ?? {};
        if (current.kind === "threshold") {
          const redline = round2(Number(form.redlinePct));
          const healthy = round2(Number(form.healthyPct));
          if (!Number.isFinite(redline) || redline < 80 || redline > 150) throw new Error("红线必须在 80%–150%");
          if (!Number.isFinite(healthy) || healthy < 100 || healthy > 200) throw new Error("健康线必须在 100%–200%");
          if (healthy <= redline) throw new Error("健康线必须高于红线");
          if (current.baseline.thresholdVersion !== LEDGER.thresholdVersion) throw thresholdConflict(current, form);
          if (redline < current.baseline.redlinePct) {
            if (current.baseline.thresholdVersion === null) throw new Error("暂未取得当前阈值版本，请刷新后重试。");
            await submitThresholdApproval(reason, form);
            return;
          }
          const changed = {
            ...(redline !== current.baseline.redlinePct ? { redlinePct: String(redline) } : {}),
            ...(healthy !== current.baseline.healthyPct ? { healthyPct: String(healthy) } : {}),
          };
          if (!Object.keys(changed).length) throw new Error("THRESHOLD_REQUIRED");
          body = JSON.stringify({ ...changed, expectedVersion: current.baseline.thresholdVersion ?? undefined, reason, operator });
        } else if (current.kind === "injection") {
          throw new Error("储备注入请到资金储备与应付款核对。");
        } else body = JSON.stringify({ reason, operator });
        const fingerprint = `${session.adminId}:${current.kind}`;
        const commandKey = current.requestKey ?? current.idempotencyKey;
        b1Commands.remember(fingerprint, commandKey, { adminId: String(session.adminId), kind: current.kind, body, form, facts: dialogFacts });
        if (!b1Commands.isDurablyStored(fingerprint, commandKey)) {
          b1Commands.forget(fingerprint, commandKey);
          throw new Error("浏览器无法保存这次操作的记录，没有提交。请允许浏览器存储后重试。");
        }
        original = b1Commands.list().find(record => record.commandKey === commandKey)!;
        setActionConfirm({ ...current, original });
      }
      setNeedsRead(true);
      try {
        const saved = original;
        await sendRecoveredDraft(() => executeB1Command(saved, !!current.original),
          () => b1Commands.isDurablyStored(saved.fingerprint, saved.commandKey), current.recoveryDraftKey
            ? () => discardThresholdRecoveryDraft("B1", session.adminId, current.recoveryDraftKey!) : undefined);
      } catch (error) {
        if (!current.original && isBCommandRejection(error, false)) {
          const conflict = current.kind === "threshold" && error instanceof Error && "reasonCode" in error && error.reasonCode === "CONFIG_VERSION_CONFLICT";
          setActionConfirm({ ...current, requestKey: `b1-${current.kind}-${crypto.randomUUID()}`, original: undefined, draft: original.form,
            draftReason: conflict ? undefined : JSON.parse(original.body).reason });
          if (conflict && current.kind === "threshold") throw thresholdConflict(current, original.form);
          const fresh = await refreshB1();
          if (fresh && error instanceof Error && "reasonCode" in error && error.reasonCode === "B1_THRESHOLDS_APPROVAL_REQUIRED") {
            setActionConfirm({ kind: "threshold", idempotencyKey: `b1-threshold-${crypto.randomUUID()}`,
              baseline: fresh.ledger, draft: original.form, draftReason: JSON.parse(original.body).reason, recoveryDraftKey: current.recoveryDraftKey });
            return;
          }
        }
        throw error;
      } finally { syncPending(); }
      const success = current.kind === "threshold" ? "红线和健康线已更新"
        : current.kind === "injection" ? "储备注入已登记" : "覆盖率告警已标记为已处理";
      // 成功只提示一次（ST-57）：读回后用读回的数提示，读不回才用提交成功句。
      setActionConfirm(null);
      const refreshed = await refreshB1();
      if (refreshed) setToast(current.kind === "threshold"
        ? `已更新 · 红线 ${fmtConfigPct(refreshed.ledger.redlinePct)} / 健康线 ${fmtConfigPct(refreshed.ledger.healthyPct)}`
        : current.kind === "injection" ? refreshed.ledger.valuationReliable ? "储备注入已登记，覆盖率已重算" : "储备注入已登记；UVT 暂时无法估值，覆盖率算不出" : "已标记为已处理");
      else { setSavedWhileUnread(success); setToast(success, "success"); }
    } catch (err) {
      if (current.kind === "export") {
        // 错误只在确认框里写一次，不再在页面顶部弹同一句。
        throw new Error(displayAdminReadError(err instanceof DOutcomeUnknownError ? "B1_EXPORT_FAILED" : err));
      }
      throw err;
    }
  };

  const recoverWrite = (record: B1PendingWrite) => setActionConfirm(record.kind === "threshold"
    ? { kind: "threshold", idempotencyKey: record.commandKey, original: record, baseline: record.facts }
    : { kind: record.kind, idempotencyKey: record.commandKey, original: record });
  const readCurrentForWrite = async (record: B1PendingWrite) => {
    if (await refreshB1()) setToast(record.expiresAt <= Date.now()
      ? "已读取现在的值。现在的值说明不了原操作成没成，记录继续保留。"
      : "已读取现在的值。说明不了原操作成没成，可以按原操作重试，不会重复执行。");
  };
  const queryApproval = async () => {
    if (!session || !pendingApproval) return;
    const expired = pendingApproval.expiresAt <= Date.now();
    try {
      const result = await submitB1ThresholdApproval(session, pendingApproval.values, pendingApproval.reason, readActive, "query");
      setVerifiedPendingKey(result?.ticket.status === "pending" ? pendingApproval.commandKey : null);
      setToast(result?.acknowledgement ?? (expired ? RETRY_EXPIRED_TEXT : "暂未查到原审批单，可以按原操作重试，不会建第二张。"));
      if (result && result.ticket.status !== "pending") {
        setActionConfirm(current => current?.idempotencyKey === pendingApproval.commandKey ? null : current);
      }
    } catch (error) { setToast(displayAdminReadError(error)); }
    finally { syncPending(); }
  };
  const releaseOriginal = () => {
    const released = releasing === "approval" ? !!pendingApproval && bThresholdRecovery.releaseRejectedReplay(pendingApproval)
      : !!releasing && b1Recovery.releaseRejectedReplay(releasing);
    if (released) { setReleasing(null); syncPending(); setActionConfirm(null); setToast("已解除本页的原操作记录"); }
  };
  const recoverApproval = () => {
    if (!pendingApproval?.b1Facts) { void queryApproval(); return; }
    setActionConfirm({ kind: "threshold", idempotencyKey: pendingApproval.commandKey, baseline: pendingApproval.b1Facts, facts: pendingApproval.b1Facts, approvalRecovery: true });
  };
  const queryInjection = async (record: B1PendingWrite) => {
    const show = (note: string) => setInjectionNotes(current => ({ ...current, [record.commandKey]: note }));
    show("正在查询原操作…");
    try {
      const receipt = await queryB1InjectionReceipt(record), result = receipt.state;
      if (result === "SUCCEEDED") {
        setToast("查到原结果：已登记储备注入。");
        await refreshB1();
      } else if (result === "REJECTED" || result === "NOT_EXECUTED") {
        const reason = receipt.state === "REJECTED" && receipt.businessMessage ? displayAdminError(new Error(receipt.businessMessage)) : "";
        setUnregistered(rows => [...rows, { record, why: receipt.state === "REJECTED" ? `后台拒绝了这次登记。${reason}` : "核查确认没有执行。" }]);
      } else show(result === "NOT_FOUND" ? "没查到原回执，原记录继续保留。"
        : result === "PROCESSING" ? "原操作仍在处理，稍后再查。"
          : "这次查询没有确认已登记，原记录继续保留。");
    } catch (error) { show(displayAdminReadError(error)); }
    finally { syncPending(); }
  };
  const unregisteredNotices = unregistered.map(({ record, why }) => <Notice key={record.commandKey} tone="warn" title="没有登记储备注入" actionBelow
    action={<>{reach("/finance/pool") && <Link className="rd-link" href="/finance/pool" prefetch={false}>去资金储备与应付款 →</Link>}
      <Button size="sm" variant="ghost" onClick={() => setUnregistered(rows => rows.filter(row => row.record.commandKey !== record.commandKey))}>知道了</Button></>}>
    <p>{why}要登记的，到资金储备与应付款重新登记。</p>
    <Facts>
      <Fact k="金额">{money(Number(record.form.amount))}</Fact>
      <Fact k={record.form.voucherType === "BANK" ? "银行流水号" : "链上交易哈希"}><span data-mono>{record.form.voucher}</span></Fact>
      <Fact k="理由">{(JSON.parse(record.body) as { reason: string }).reason}</Fact>
    </Facts>
  </Notice>);
  const pendingItems: B1PendingCommand[] = pendingWrites.map(record => {
    const expired = record.expiresAt <= Date.now();
    const recovery = b1Recovery.state(record);
    const injection = record.kind === "injection";
    const canReadInjectionReceipt = authorities.includes("finance_d3_read");
    const injectionPage = injection && reach("/finance/pool");
    return {
      commandKey: record.commandKey,
      createdAt: record.createdAt,
      object: record.kind === "threshold" ? "调整红线和健康线" : record.kind === "injection" ? "登记储备注入" : "标记覆盖率告警已处理",
      tag: { tone: "warn", label: expired ? "已过期" : "结果未知" },
      line: record.kind === "injection" ? `${expired ? RETRY_EXPIRED_TEXT : ""}${injectionNotes[record.commandKey] ?? (expired ? "" : canReadInjectionReceipt ? "可能已经登记，先查询原操作。" : "这个账号查不了原结果，请有权限的同事核对。")}`
        : recovery.replayRejection ? "按原操作重试被拒绝" : expired ? RETRY_EXPIRED_TEXT : "可能已经生效，先读取当前值核对。",
      body: `${record.kind === "threshold" ? [["红线", record.facts.redlinePct, Number(record.form.redlinePct)], ["健康线", record.facts.healthyPct, Number(record.form.healthyPct)]]
        .map(([name, from, to]) => `${name} ${from === to ? `${fmtConfigPct(Number(to))}（不变）` : `${fmtConfigPct(Number(from))} → ${fmtConfigPct(Number(to))}`}`).join(" · ") : record.kind === "injection" ? `${money(Number(record.form.amount))} · ${record.form.voucherType === "BANK" ? "银行流水号" : "链上交易哈希"} ${record.form.voucher}` : "标记覆盖率告警已处理"}`,
      expired,
      note: injection ? injectionPage ? "原操作记录继续保留。" : "储备注入 · 无权限。原操作记录继续保留。"
        : expired ? "当前值仅供核对，原操作记录继续保留。" : "24 小时内只能按原操作重试，不能改值。",
      onRetry: !recovery.replayBlock ? () => recoverWrite(record) : undefined,
      onRelease: record.kind !== "injection" && recovery.replayRejection ? () => setReleasing(record) : undefined,
      queryLabel: record.kind !== "injection" ? READ_CURRENT_VALUE : undefined,
      queryHref: injectionPage ? "/finance/pool" : undefined,
      queryHrefLabel: "去资金储备与应付款 →",
      onQuery: injection ? canReadInjectionReceipt ? () => void queryInjection(record) : undefined
        : () => void readCurrentForWrite(record),
    };
  });
  if (pendingApproval) {
    const recovery = bThresholdRecovery.state(pendingApproval);
    const expired = recovery.expired;
    const verified = verifiedPendingKey === pendingApproval.commandKey;
    pendingItems.push({
      commandKey: pendingApproval.commandKey,
      createdAt: pendingApproval.createdAt,
      object: "降低红线的审批",
      tag: verified ? { tone: "warn", label: "待审批" } : { tone: "warn", label: expired ? "已过期" : "结果未知" },
      line: verified ? "等另一位超级管理员批准，批准前红线不变。" : recovery.replayRejection ? "按原操作重试被拒绝" : expired ? RETRY_EXPIRED_TEXT : "可能已经提交，先查询原操作。",
      body: `红线 ${fmtConfigPct(pendingApproval.values.redlinePct)} · 健康线 ${fmtConfigPct(pendingApproval.values.healthyPct)}`,
      expired,
      note: verified ? "等另一位超级管理员在「操作记录与审批」批准，批准前红线不变。"
        : expired ? RETRY_EXPIRED_TEXT : "先查询原审批单；按原操作重试不会建第二张单。",
      onRetry: verified || recovery.replayBlock ? undefined : recoverApproval,
      onQuery: () => void queryApproval(),
      onRelease: recovery.replayRejection && !pendingApproval.received && !pendingApproval.b1Ticket ? () => setReleasing("approval") : undefined,
    });
  }
  const openThreshold = (draft?: ReturnType<typeof thresholdRecoveryDrafts<"B1">>[number]) => {
    if (mc || !canConfigureThresholds || newWriteBlocked || pendingApproval || pendingWrites.some(record => record.kind === "threshold")) return;
    const latest = { redlinePct, healthyPct };
    if (draft && (!draft.b1Facts || !session)) return;
    setActionConfirm({
      kind: "threshold", idempotencyKey: `b1-threshold-${crypto.randomUUID()}`,
      baseline: { ...latest, thresholdVersion: LEDGER.thresholdVersion }, recoveryDraftKey: draft?.commandKey,
      ...(draft?.b1Facts && rebaseThreshold(draft.b1Facts, draft.values, latest)),
    });
  };
  if (session) for (const draft of thresholdRecoveryDrafts("B1", session.adminId)) pendingItems.push({
    commandKey: draft.commandKey, object: "降低红线的审批", createdAt: draft.createdAt, tag: { tone: "neutral", label: "未执行" },
    line: "可重新确认原拟改值。", body: `红线 ${fmtConfigPct(draft.values.redlinePct)} · 健康线 ${fmtConfigPct(draft.values.healthyPct)}`,
    expired: false, note: "",
    onRestore: draft.b1Facts && canConfigureThresholds ? () => openThreshold(draft) : undefined,
    onDiscard: () => discardRecovery.ask(() => { discardThresholdRecoveryDraft("B1", session.adminId, draft.commandKey); syncPending(); }),
  });

  // ---------- 结论 + 资金等式主卡 ----------
  const alertActive = coverageAvailable && zone !== "success";
  // 「去提现审核」是跨页跳转，一律用次操作样式（F05）。
  const withdrawalsLink = reach("/finance/withdrawals") && !alertAcked && (
    <Link href="/finance/withdrawals" prefetch={false} className="rd-btn" data-variant="secondary" data-size="md"><span className="rd-btn-face">去提现审核 →</span></Link>
  );
  const ackButton = alertActive && !alertAcked && canAcknowledge && (
    <Button disabledReason={newWriteBlocked || pendingWrites.some(record => record.kind === "ack") ? "请先刷新并核对原操作，再发起新修改。" : undefined} onClick={() => setActionConfirm(command("ack"))}>标记已处理</Button>
  );
  const conclusionAction = alertActive && (withdrawalsLink || ackButton) ? <span className="b1-actions">{withdrawalsLink}{ackButton}</span> : undefined;
  const ackHint = alertAcked
    ? "告警已有人标记处理。"
    : canAcknowledge ? "告警还没人确认。" : "告警还没人确认，需要有确认权限的同事处理。";
  const conclusionExplain = (
    <>
      <p>兑付覆盖率 = 可用储备 ÷ 应付款，只在后台显示。</p>
      <p>是否低于红线按系统的精确判断，和提现放行等检查一致。健康线按接口原值比较，刚好相等时按警戒算。</p>
      <p>告警确认只记下有人跟进，不停业务。系统读到覆盖率回到健康线以上时会清掉确认，之后再跌会重新提醒；两次读取之间短暂回升读不到。</p>
    </>
  );
  const coverageScaleMax = Math.max(200, Math.ceil((healthyPct * 1.5) / 50) * 50);
  const coverageOverScale = coverageAvailable && coverageRatio > coverageScaleMax;
  const statusState: "ok" | "warn" | "danger" | "unknown" = !coverageAvailable ? "unknown"
    : zone === "danger" ? "danger"
      : zone === "warning" || onHealthy ? "warn" : "ok";
  const StatusIcon = statusState === "ok" ? ShieldCheck : statusState === "unknown" ? ShieldQuestion : ShieldAlert;
  const statusTitle: ReactNode = noLiabilities ? "目前没有应付款" : !valuationReliable
    ? "资金状态：UVT 暂时无法估值，覆盖率不下结论"
    : zone === "danger" ? "资金告警：覆盖率跌破红线"
      : zone === "warning" ? (onRedline ? "资金需要注意：覆盖率正好压在红线上" : "资金需要注意：覆盖率低于健康线")
        : onHealthy ? "资金需要注意：覆盖率正好压在健康线上"
          : coverageOverScale ? "资金安全：储备充足，覆盖率高于健康线"
            : "资金安全：覆盖率高于健康线";
  const statusHint: ReactNode = noLiabilities ? undefined : !valuationReliable
    ? "储备、其余 8 类应付款和资金进出照常显示。"
    : zone === "danger" ? (alertAcked ? ackHint : <>请立即暂停会多付钱的操作和收益发放。{ackHint}</>)
      : zone === "warning" ? (alertAcked ? ackHint : onRedline ? <>系统精确判断还没跌破，再降一点提现审核就不能放行。{ackHint}</> : <>建议收紧大额提现，暂缓创世节点收益发放和调高参考年奖励率。{ackHint}</>)
        : onHealthy ? "以系统的精确判断为准，先别当作已经恢复。"
          : "储备够付全部应付款，这页不用处理。";

  // ---------- 页头 ----------
  const headerActions = canExport
    ? <Button icon={<Download size={14} aria-hidden />} disabledReason={exportDisabledReason} onClick={() => setActionConfirm(command("export"))}>导出对账 CSV</Button>
    : undefined;
  const readOnly = !canConfigureThresholds && !canAcknowledge && !canExport ? `你只能查看；修改需要「${permName("overview_b1_redline_write")}」等权限` : undefined;

  // ---------- 顶部资金等式主卡（可用储备 − 应付款 = 差额焦点舱） ----------
  const reserveLink = reach("/finance/pool");
  const nonZeroCount = ranked.filter((a) => liabAmount(a) === null || (liabAmount(a) ?? 0) > 0).length;
  const reserveFoot = prev.reserveUsd === 0
    ? "24 小时前是 0，不算变化"
    : `较 24 小时前 ${reserveChg > 0 ? "+" : reserveChg < 0 ? "−" : ""}${fmtPct(Math.abs(reserveChg))}`;
  const reserveExplain = `平台现在能动用的钱：已确认的储备账本、VietQR 已收款，减去还锁着的质押本金，不低于 0。不是用户钱包余额，也不是链上在线核对的余额。24 小时前的值 = 现在的储备 − 这 24 小时的净流入。原始数值 ${reserveUsd} USDT。`;
  const liabExplain = `平台之后要付给用户的九类钱，全口径合计，不是都能马上提现。构成在下面「应付款构成」。${UVT_NOTE}${valuationReliable ? `原始数值 ${liabilitiesUsd} USDT。` : ""}`;
  const netExplain = "负数表示储备不够付全部应付款，不等于某一笔提现会马上失败。按上面两个数相减。";
  const reserveLegBody = (
    <>
      <span className="b1-leg-hd">
        <span className="b1-leg-k" title={reserveExplain}><i className="b1-dot" data-c="reserve" aria-hidden />可用储备</span>
        {reserveLink && <ChevronRight size={15} className="b1-chev" aria-hidden />}
      </span>
      <SplitMoney value={reserveUsd} digits={statDigits} raw={reserveUsd} />
      <span className="b1-leg-ft"><span>{reserveFoot}</span></span>
    </>
  );
  const railTotal = valuationReliable ? Math.max(0, reserveUsd) + Math.max(0, liabilitiesUsd) : 0;
  const netFocalTone = !valuationReliable || netShown === 0 ? "flat" : netShown > 0 ? "pos" : "neg";
  const heroCard = (
    <section className="rd-panel b1-hero" aria-label="储备和应付款">
      <div className="b1-status" data-state={statusState} role={statusState === "danger" ? "alert" : "status"}>
        <span className="b1-status-ic" aria-hidden><StatusIcon size={16} strokeWidth={2} /></span>
        <div className="b1-status-main">
          <span className="b1-status-title">
            {statusTitle}
            <Explain label={statusState === "unknown" ? "为什么不下结论" : "这句话怎么算"} content={noLiabilities ? "应付款合计为 0，覆盖率无需计算。" : !valuationReliable ? UVT_NOTE : conclusionExplain} />
          </span>
          {statusHint && <span className="b1-status-hint">{statusHint}</span>}
        </div>
        {conclusionAction && <div className="b1-status-actions">{conclusionAction}</div>}
      </div>
      <div className="b1-eq-wrap">
        <div className="b1-eq-legs">
          <div className="b1-eq-row">
            {reserveLink
              ? <Link className="b1-leg" href="/finance/pool" prefetch={false} aria-label="可用储备，去资金储备与应付款">{reserveLegBody}</Link>
              : <div className="b1-leg">{reserveLegBody}</div>}
            <span className="b1-eq-op" aria-hidden>−</span>
            <div className="b1-leg">
              <span className="b1-leg-hd">
                <span className="b1-leg-k" title={liabExplain}><i className="b1-dot" data-c="liab" aria-hidden />应付款</span>
              </span>
              <SplitMoney value={valuationReliable ? liabilitiesUsd : null} digits={statDigits} raw={valuationReliable ? liabilitiesUsd : undefined} />
              <span className="b1-leg-ft">
                <span>{valuationReliable ? "全口径合计，不是都能马上提现" : "UVT 缺价，合计暂无法估值"}</span>
              </span>
            </div>
          </div>
          {railTotal > 0 && (
            <div className="b1-rail" role="img" aria-label={`可用储备 ${amountText(reserveUsd, statDigits)} USDT，应付款 ${amountText(liabilitiesUsd, statDigits)} USDT`}>
              {reserveUsd > 0 && <i data-c="reserve" data-seg-value={reserveUsd} style={{ flex: `${reserveUsd} 1 0` }} />}
              {liabilitiesUsd > 0 && <i data-c="liab" data-seg-value={liabilitiesUsd} style={{ flex: `${liabilitiesUsd} 1 0` }} />}
            </div>
          )}
        </div>
        <div className="b1-net-focal" data-tone={netFocalTone}>
          <div className="b1-net-hd">
            <span className="b1-net-k" title={netExplain}><span className="b1-eqb" aria-hidden>=</span>差额（储备 − 应付款）</span>
            {valuationReliable && <GapTag net={netShown} />}
          </div>
          <SplitMoney
            value={valuationReliable ? netShown : null}
            digits={statDigits}
            raw={valuationReliable ? netExposure : undefined}
            tone={netShown > 0 ? "pos" : netShown < 0 ? "neg" : undefined}
          />
          <div className="b1-net-ft">
            <span>{valuationReliable ? "全口径应付款合计差额" : "UVT 缺价时差额暂无法计算"}</span>
          </div>
        </div>
      </div>
    </section>
  );

  // ---------- 覆盖率 ----------
  const covFormatted = formatCoverageNumber(coverageRatio);
  const covDot = covFormatted.indexOf(".");
  const covWhole = covDot >= 0 ? covFormatted.slice(0, covDot) : covFormatted;
  const covFrac = covDot >= 0 ? covFormatted.slice(covDot + 1) : "";
  const coveragePanel = (
    <Panel
      title={<span className="b1-c-t"><span className="b1-c-ic" aria-hidden><Gauge size={14} strokeWidth={1.9} /></span>兑付覆盖率</span>}
      explainLabel="兑付覆盖率"
      sub={!coverageAvailable ? <span className="b1-chip">红线 {fmtConfigPct(effRedline)} · 健康线 {fmtConfigPct(healthyPct)}</span> : undefined}
      explain={<>
        <p>覆盖率低于红线时，提现审核不能放行，会让平台多付钱的调整也会被拒，这是各业务自己的检查。覆盖率低于健康线算警戒。红线可设 80%–150%，健康线 100%–200%。</p>
        {coverageAvailable && coverageTrend && <p>覆盖率走势使用实际记录的覆盖率。</p>}
      </>}
      actions={canConfigureThresholds ? <Button size="sm" icon={<SlidersHorizontal size={14} aria-hidden />} disabledReason={pendingApproval && verifiedPendingKey === pendingApproval.commandKey ? displayAdminError("OBJECT_LOCKED_BY_A2") : newWriteBlocked || !!pendingApproval || pendingWrites.some(record => record.kind === "threshold") ? "请先刷新并核对原操作，再发起新修改。" : undefined} onClick={() => openThreshold()}>调整红线和健康线</Button> : undefined}>
      {coverageAvailable ? (
        <div className="b1-coverage">
          {coverageOverScale ? (
            <div className="b1-meter-bay">
              <div className="b1-cov-top">
                <span className="b1-num" data-tone={coverTone === "danger" ? "neg" : coverTone === "warn" ? "warn" : undefined} title={`${covFormatted}%`}>
                  <span className="b1-num-i">{covWhole}{covFrac && <span className="b1-num-d">.{covFrac}</span>}</span>
                  <span className="b1-num-u">%</span>
                </span>
              </div>
              <p className="b1-distance" data-tone={coverTone}>{distanceText}</p>
              <div className="b1-cov-lines">
                <span>红线 <b>{fmtConfigPct(effRedline)}</b></span>
                <span>健康线 <b>{fmtConfigPct(healthyPct)}</b></span>
              </div>
            </div>
          ) : (
            <div className="b1-meter-plain">
              <ThresholdMeter label="覆盖率和红线、健康线"
                rows={[{ key: "coverage", label: "覆盖率", value: coverageRatio, text: pctText(coverageRatio), tone: coverTone }]}
                marks={[
                  { key: "redline", text: `红线 ${fmtConfigPct(effRedline)}`, value: effRedline, tone: "danger" },
                  { key: "healthy", text: `健康线 ${fmtConfigPct(healthyPct)}`, value: healthyPct, tone: "ok" },
                ]} />
              <p className="b1-distance" data-tone={coverTone}>{distanceText}</p>
            </div>
          )}
          <div className="b1-chart-bay">
            {coverageTrend ? <>
              <div className="b1-trend-head">
                <h3 className="b1-sub">覆盖率走势（%）</h3>
                <span className="b1-trend-msg" data-tone={windowsToRedline != null || (slope < -0.01 && zone !== "success") ? "warn" : undefined}>{trendMsg}</span>
              </div>
              <p className="b1-caliber">{coverageRange}</p>
              {windowsToRedline != null && <p className="b1-caliber">从最后一个数据点起，按这段时间的覆盖率变化估算。</p>}
              <CoverageTrend label={`覆盖率走势（%），${coverageRange}`} ticks={seriesTicks} format={pctText} axisFormat={(v) => `${Number(v.toFixed(1))}%`} height={120}
                series={[{ key: "coverage", label: "覆盖率", slot: 2, values: trendValues }]}
                // 图上第一条线的字写在线上方、第二条写在线下方：健康线在上、红线在下，两行字不叠。
                marks={[
                  { key: "healthy", text: `健康线 ${fmtConfigPct(healthyPct)}`, value: healthyPct, tone: "ok" },
                  { key: "redline", text: `红线 ${fmtConfigPct(effRedline)}`, value: effRedline, tone: "danger" },
                ]} />
            </> : <p className="b1-caliber">{coverageTrendNote}</p>}
          </div>
        </div>
      ) : (
        <div className="rd-stack">
          {noLiabilities
            ? <BlockState state="empty" title="目前没有应付款，覆盖率无需计算" />
            : <BlockState state="empty" title={`覆盖率${TREASURY_VALUATION_UNAVAILABLE}`} detail="UVT 锁仓到期应付缺少有效价格，算不出应付款合计。红线和健康线照常生效。" />}
        </div>
      )}
    </Panel>
  );

  // ---------- 资金进出和提现 ----------
  const flowLink = reach("/finance/pool?tab=flow", "overview_b2_read");
  const queueLink = reach("/finance/withdrawals");
  const scoreLink = reach("/risk/scoring");
  const flowPanelExplain = `${netFlow24hUsd >= 0 ? "资金在净流入" : "资金在净流出"}，${valuationReliable ? "结合覆盖率走势，" : ""}建议持续关注大额提现和奖励发放节奏。这页只提醒和给建议，不会自己停业务。要停用某项业务去「紧急停用开关」。`;
  const flowHeroInner = (
    <>
      <span className="b1-flow-hero-hd" title="储备账本里过去 24 小时已确认的进出合计，进为正、出为负。不是用户充值总额，也不是收入。">
        <span>24 小时资金净流入</span>
        {flowLink && <ChevronRight size={15} className="b1-chev" aria-hidden />}
      </span>
      <SplitMoney
        value={netFlow24hUsd}
        raw={netFlow24hUsd}
        signed
        size="md"
        tone={netFlow24hUsd > 0 ? "pos" : netFlow24hUsd < 0 ? "neg" : undefined}
      />
      <span className="b1-flow-hero-ft">
        <span>前一个 24 小时 {signedMoney(prev.netFlow24hUsd)}</span>
        <span>{netFlow24hUsd > 0 ? "净流入" : netFlow24hUsd < 0 ? "净流出" : "暂无进出"}</span>
      </span>
    </>
  );
  const queueCellInner = (
    <>
      <span className="b1-flow-cell-hd" title="所有还没结束的 USDT 提现：待审核、延迟、已通过、处理中、已发送、冻结、失败待处理等，不只是待审核。">
        <span>进行中的提现</span>
        {queueLink && <ChevronRight size={14} className="b1-chev" aria-hidden />}
      </span>
      <span className="b1-num" data-size="sm" data-zero={queueBacklogCount === 0 ? "" : undefined}>
        <span className="b1-num-i">{fmtNum(queueBacklogCount)}</span>
        <span className="b1-num-u">单</span>
      </span>
      <span className="b1-flow-cell-sub">{money(queueBacklogUsd)}</span>
    </>
  );
  const scoreCellInner = (
    <>
      <span className="b1-flow-cell-hd" title="只算进行中的 USDT 提现，没有风险评分的单按 0 算，不是全部用户的平均。系统没给上一时段的值，所以不写变化。">
        <span>提现风险评分均值</span>
        {scoreLink && <ChevronRight size={14} className="b1-chev" aria-hidden />}
      </span>
      <span className="b1-num" data-size="sm" data-zero={avgRiskScore === 0 || queueBacklogCount === 0 ? "" : undefined}>
        <span className="b1-num-i">{queueBacklogCount === 0 ? "—" : avgRiskScore}</span>
        {queueBacklogCount !== 0 && <span className="b1-num-u">/ 100</span>}
      </span>
      <span className="b1-flow-cell-sub">{queueBacklogCount === 0 ? "没有进行中的提现" : "进行中 USDT 提现均值"}</span>
    </>
  );
  const killSwitchReach = reach("/emergency/kill-switch");
  const flowPanel = (
    <Panel className="b1-flow-panel"
      title={<span className="b1-c-t" title={flowPanelExplain}><span className="b1-c-ic" aria-hidden><ArrowDownUp size={14} strokeWidth={1.9} /></span>资金进出和提现</span>}>
      <div className="b1-flow-body">
        {flowLink
          ? <Link className="b1-flow-hero" href="/finance/pool?tab=flow" prefetch={false} aria-label="24 小时资金净流入，去资金流">{flowHeroInner}</Link>
          : <div className="b1-flow-hero">{flowHeroInner}</div>}
        <div className="b1-flow-strip">
          {queueLink
            ? <Link className="b1-flow-cell" href="/finance/withdrawals" prefetch={false} aria-label="进行中的提现，去提现审核">{queueCellInner}</Link>
            : <div className="b1-flow-cell">{queueCellInner}</div>}
          {scoreLink
            ? <Link className="b1-flow-cell" href="/risk/scoring" prefetch={false} aria-label="提现风险评分均值，去风险评分">{scoreCellInner}</Link>
            : <div className="b1-flow-cell">{scoreCellInner}</div>}
        </div>
        {(reserveLink || killSwitchReach) && (
          <div className="b1-quick-grid">
            {reserveLink && (
              <nav className="b1-quick-item" aria-label="储备注入">
                <span className="b1-quick-k">储备注入</span>
                <Link className="rd-link" href="/finance/pool" prefetch={false}>去资金储备与应付款 →</Link>
              </nav>
            )}
            {killSwitchReach && (
              <nav className="b1-quick-item" aria-label="紧急处理">
                <span className="b1-quick-k">紧急处理</span>
                <Link className="rd-link" href="/emergency/kill-switch" prefetch={false}>去紧急停用开关 →</Link>
              </nav>
            )}
          </div>
        )}
        <p className="b1-caliber">这页只提醒和给建议，不会自己停业务。要停用某项业务去「紧急停用开关」。</p>
      </div>
    </Panel>
  );

  // ---------- 应付款构成 ----------
  const singleCategoryCollapsed = valuationReliable && positive.length <= 1 && !showZero;
  const liabilityTable = (
    <Table label="九类应付款" className="b1-liabilities">
      <thead><tr><Th>类型</Th><Th align="right">金额（USDT）</Th><Th align="right">占比</Th></tr></thead>
      <tbody>
        {listed.map((a) => {
          const slot = slots.get(a.key);
          const amount = liabAmount(a);
          const rowTip = LIABILITY_EXPLANATIONS[a.key] ?? operatorCopyText(a.label);
          return (
            <Tr key={a.key}>
              <Td><Cell title={rowTip} main={<>{slot && <span className="rd-chart-swatch" data-slot={slot} aria-hidden />}{liabName(a)}</>} /></Td>
              <Td align="right"><Cell num full title={amount === null ? undefined : String(amount)} main={amount === null ? amountText(amount, liabDigits) : <span className={`${HELD_LIABILITY_CATEGORIES.has(a.key) ? "rd-cat-hold" : "rd-cat-flow"}${amount === 0 ? " rd-cat-zero" : ""}`}>{amountText(amount, liabDigits)}</span>} /></Td>
              <Td align="right"><Cell num full main={valuationReliable ? fmtPct(a.pct) : TREASURY_VALUATION_UNAVAILABLE} /></Td>
            </Tr>
          );
        })}
        {zeroRows.length > 0 && !showZero && (
          <Tr>
            <Td colSpan={3}><Button variant="ghost" size="sm" className="rd-record-more" onClick={() => setShowZero(true)}>另有 {zeroRows.length} 类现在是 0，展开看</Button></Td>
          </Tr>
        )}
        {zeroRows.length > 0 && showZero && (
          <Tr>
            <Td colSpan={3}><Button variant="ghost" size="sm" className="rd-record-more" onClick={() => setShowZero(false)}>收起 0 金额类型</Button></Td>
          </Tr>
        )}
      </tbody>
    </Table>
  );
  const duePage = reach("/finance/pool?tab=due", ["overview_b2_read", "finance_d3_read"]);
  const compositionPanel = (
    <Panel flush
      title={<span className="b1-c-t"><span className="b1-c-ic" aria-hidden><ReceiptText size={14} strokeWidth={1.9} /></span>应付款构成</span>}
      explainLabel="应付款构成"
      sub={<span className="b1-chip">{valuationReliable ? `${nonZeroCount} 类有金额，共 ${accounts.length} 类` : "UVT 应付款缺少有效价格"}</span>}
      explain={`按金额从大到小排。占比 = 这一类 ÷ 应付款合计。每类单独保留两位小数，加起来可能和合计差最后一位。${UVT_NOTE}`}
      actions={duePage ? <Link className="rd-link" href="/finance/pool?tab=due" prefetch={false}>到期和每类详情</Link> : undefined}>
      <div className="rd-panel-inset">
        {ring ? (
          <Figure graphic={ring} width={200}>{liabilityTable}</Figure>
        ) : singleCategoryCollapsed ? (
          <div className="b1-single-liab">
            {ringNote}
            {zeroRows.length > 0 && (
              <Button variant="ghost" size="sm" className="rd-record-more" onClick={() => setShowZero(true)}>另有 {zeroRows.length} 类现在是 0，展开看</Button>
            )}
          </div>
        ) : (
          <div className="rd-stack">{ringNote}{liabilityTable}</div>
        )}
      </div>
    </Panel>
  );

  // ---------- 预测口径差额 ----------
  // 该接口的最后一天使用当期储备和应付款，保留原预测口径的当前差额。
  const latest = exposure?.series.at(-1);
  const latestMatchesHero = !!latest && valuationReliable && round2(latest.netExposureUsdt) === netShown;
  const forecastSampleTime = businessListTime(exposure?.asOf);
  const ledgerSampleTime = businessListTime(generatedAt);
  const differentSampleTimes = forecastSampleTime.full !== ledgerSampleTime.full;
  const sampleTimeText = (precision: "short" | "full") => differentSampleTimes
    ? `预测口径取数 ${forecastSampleTime[precision]} · 全口径取数 ${ledgerSampleTime[precision]}（${businessZone().label}）`
    : `取数时间 ${forecastSampleTime[precision]}（${businessZone().label}）`;
  const exposureSummary = !valuationReliable ? "全口径差额暂时无法估值。"
    : latestMatchesHero ? "当前预测口径与全口径的差额显示值一致。" : "当前预测口径与全口径的差额显示值不同。";
  const exposurePanel = (
    <Panel
      title={<span className="b1-c-t"><span className="b1-c-ic" aria-hidden><TrendingUp size={14} strokeWidth={1.9} /></span>预测口径差额</span>}
      explainLabel="预测口径差额"
      explain="预测口径的当前差额按「资金储备与应付款」的预测设置计入科目，可能和上面的全口径差额不同。">
      <div className="rd-stack">
        {exposureError ? (
          <BlockState state="error" title="预测口径差额加载失败" detail={exposureError} onRetry={refreshExposure} />
        ) : !exposure ? (
          <BlockState state="loading" title="正在加载预测口径差额…" />
        ) : !exposure.valuationReliable ? (
          <BlockState state="empty" title={`差额${TREASURY_VALUATION_UNAVAILABLE}`} detail="计入的 UVT 应付款缺少有效价格。" />
        ) : !latest || latest.backcast === true ? (
          <BlockState state="error" title="预测口径差额加载失败" detail="收到的数据不完整，已停止显示。" onRetry={refreshExposure} />
        ) : (
          <>
            <p className="b1-caliber">目前没有真实的每日差额记录。{exposureSummary}</p>
            <div className="b1-window-bar">
              <div className="b1-window-meta">
                {!latestMatchesHero && <>
                  <span className="b1-chip">预测口径最新 {latest.netExposureUsdt < 0 ? "−" : ""}{money(Math.abs(latest.netExposureUsdt))}</span>
                  <GapTag net={latest.netExposureUsdt} />
                </>}
                <span title={sampleTimeText("full")}>{sampleTimeText("short")}</span>
              </div>
            </div>
          </>
        )}
      </div>
    </Panel>
  );

  // ---------- 弹窗 ----------
  // 红线、健康线下各写的错误；业务表单的跨字段校验用同一句，确认框按它认出已写在字段下（DT-12）。
  const thresholdErrors = (value: BusinessFormValue) => {
    const red = value.redlinePct?.trim() ? Number(value.redlinePct) : Number.NaN;
    const healthy = value.healthyPct?.trim() ? Number(value.healthyPct) : Number.NaN;
    // 步长 0.1：最多一位小数（末尾补的 0 不算），和共用表单的步长校验一致（OP-15）。
    const oneDecimal = (raw: string) => /^\d+(?:\.\d0*)?$/.test(raw.trim());
    const redBad = value.redlinePct?.trim() && (!Number.isFinite(red) || red < 80 || red > 150 || !oneDecimal(value.redlinePct)) ? "红线要填 80–150，最多一位小数。" : undefined;
    const healthyBad = value.healthyPct?.trim() && (!Number.isFinite(healthy) || healthy < 100 || healthy > 200 || !oneDecimal(value.healthyPct)) ? "健康线要填 100–200，最多一位小数。" : undefined;
    const order = !redBad && !healthyBad && Number.isFinite(red) && Number.isFinite(healthy) && healthy <= red ? "健康线要高于红线。" : undefined;
    return { red, healthy, redBad, healthyBad, order, healthyError: healthyBad ?? order };
  };
  // 红线值本身合格时才判定调低放宽，避免输入「.5」「1」这类非法值闪出审批提示（OP-15、VS-103）。
  const isValidRedlineLowering = (value: BusinessFormValue) => {
    if (!thresholdBaseline) return false;
    const { red, redBad } = thresholdErrors(value);
    return Number.isFinite(red) && !redBad && round2(red) < thresholdBaseline.redlinePct;
  };
  const thresholdForm = (value: BusinessFormValue, onChange: (value: BusinessFormValue) => void, locked: boolean, approval: boolean, shown: (message: string) => void, check: OwnFormField) => {
    if (!thresholdBaseline) return null;
    const { valuationReliable, noLiabilities, coverageRatio } = dialogFacts;
    const { red, healthy, redBad, healthyBad, healthyError } = thresholdErrors(value);
    // 离开这一项或点过提交才画（OP-15）；两线顺序错写在健康线下，按健康线自己的离开算，只写这一处。
    const redShown = check.shows("redlinePct") ? redBad : undefined;
    const healthyShown = check.shows("healthyPct") ? healthyError : undefined;
    if (redShown) shown(redShown);
    if (healthyShown) shown(healthyShown);
    // 空着：离开这一项或点过提交后在字段下用范围句催填（错误顶替了范围，范围要写全，VS-103），按钮不再列字段名（OP-15、DT-12）。
    const redError = redShown ?? check.empty("redlinePct", "红线要填 80–150，最多一位小数。");
    const healthyFieldError = healthyShown ?? check.empty("healthyPct", "健康线要填 100–200，最多一位小数。");
    const redChanged = Number.isFinite(red) && !redBad && round2(red) !== thresholdBaseline.redlinePct;
    const healthyChanged = Number.isFinite(healthy) && !healthyBad && round2(healthy) !== thresholdBaseline.healthyPct;
    const lowering = redChanged && round2(red) < thresholdBaseline.redlinePct;
    return (
      <div className="rd-stack">
        <DiffField id={check.id("redlinePct")} before={pointsText(thresholdBaseline.redlinePct)} beforeLabel={factWhen} unit="%" label="红线" hint="80–150，步长 0.1" error={redError}
          explain="覆盖率低于红线时，提现审核不能放行，会让平台多付钱的调整也会被拒。"
          state={redChanged ? (lowering
            ? <StatusTag tone="warn">放宽 · 批准后生效</StatusTag>
            : <StatusTag tone="progress">{approval ? "收紧 · 批准后生效" : "收紧 · 立即生效"}</StatusTag>) : undefined}
          note={redChanged ? (lowering
            ? `红线从 ${fmtConfigPct(thresholdBaseline.redlinePct)} 降到 ${fmtConfigPct(round2(red))}：覆盖率要跌到 ${fmtConfigPct(round2(red))} 以下才停止放行提现，比现在更晚触发。${valuationReliable && coverageRatio < round2(red) ? noLiabilities ? "按当前资金检查，系统会拒绝这次提交。" : `现在覆盖率 ${pctText(coverageRatio)} 低于拟调整的红线，系统会拒绝这次提交。` : ""}`
            : `红线从 ${fmtConfigPct(thresholdBaseline.redlinePct)} 提到 ${fmtConfigPct(round2(red))}：覆盖率低于 ${fmtConfigPct(round2(red))} 就停止放行提现，比现在更早触发。`) : undefined}>
          {(control) => <NumberInput {...control} aria-label="红线 (%)" unit="%" min={80} max={150} step={0.1} disabled={locked || !canConfigureThresholds} value={value.redlinePct ?? ""} onChange={(event) => onChange({ ...value, redlinePct: event.target.value })} />}
        </DiffField>
        <DiffField id={check.id("healthyPct")} size="body" before={pointsText(thresholdBaseline.healthyPct)} beforeLabel={factWhen} unit="%" label="健康线" hint="100–200，步长 0.1，要高于红线" error={healthyFieldError}
          explain="覆盖率低于健康线算警戒。已确认的告警要等系统读到覆盖率回到健康线以上才会清掉。"
          state={healthyChanged ? <StatusTag tone="progress">{approval ? "批准后生效" : "立即生效"}</StatusTag> : undefined}
          note={healthyChanged ? `健康线从 ${fmtConfigPct(thresholdBaseline.healthyPct)} 改到 ${fmtConfigPct(round2(healthy))}：覆盖率低于 ${fmtConfigPct(round2(healthy))} 就提示警戒，回到它以上才算恢复。` : undefined}>
          {(control) => <NumberInput {...control} aria-label="健康线 (%)" unit="%" min={100} max={200} step={0.1} disabled={locked || !canConfigureThresholds} value={value.healthyPct ?? ""} onChange={(event) => onChange({ ...value, healthyPct: event.target.value })} />}
        </DiffField>
      </div>
    );
  };

  const dialogCoverTone = dialogFacts.redlineBreached ? "danger" : dialogFacts.coverageRatio <= dialogFacts.healthyPct ? "warn" : "ok";
  // 恢复原操作时事实来自提交那一刻的记录，不是现在的读数。
  const factWhen = mc?.original || mc?.facts ? "提交时" : "现在";
  const shownCoverage = dialogFacts.valuationReliable && !dialogFacts.noLiabilities;
  const coverageFact = <Fact k={`${factWhen}的覆盖率`} tone={shownCoverage ? dialogCoverTone : undefined}>
    {shownCoverage ? pctText(dialogFacts.coverageRatio) : dialogFacts.noLiabilities ? "没有应付款，覆盖率无需计算" : TREASURY_VALUATION_UNAVAILABLE}
  </Fact>;
  const dialog = mc && (
    <OperationConfirmModal key={mc.idempotencyKey} businessFormRevision={mc.kind === "threshold" ? mc.baseline.thresholdVersion : undefined}
      blockedReason={mc.kind === "export" ? exportDisabledReason : mc.original ? !writePermission(mc.original.kind) ? "当前账号没有此操作权限，请刷新权限后核对原操作。" : undefined : mc.approvalRecovery ? undefined : newWriteBlocked ? "请先刷新并核对原操作，再发起新修改。" : undefined}
      briefKind={mc.kind === "export" ? "export" : mc.kind === "threshold" ? "config" : mc.kind === "injection" ? "funds" : "record"}
      action={
        mc.kind === "threshold"
          ? "设置兑付覆盖率红线和健康线"
          : mc.kind === "injection"
            ? "登记储备注入"
            : mc.kind === "export" ? "导出对账 CSV" : "标记覆盖率告警已处理"
      }
      title={mc.kind === "threshold" ? "调整红线和健康线" : mc.kind === "injection" ? "登记储备注入" : mc.kind === "export" ? "导出对账 CSV" : "确认覆盖率告警"}
      detail={
        mc.kind === "threshold"
          ? "红线是提现放行等检查用的门槛；健康线以下算警戒。只改之后的判断，不改已有储备、应付款和已经在走的提现。"
          : mc.kind === "injection"
            ? "只登记已经到账的平台资金，不会转账，也不会给用户钱包入账。"
            : mc.kind === "export" ? "下载一份当前读数的对账 CSV：可用储备、应付款、差额三行。" : "记下这条覆盖率告警已经有人跟进。"
      }
      effect={
        mc.kind === "injection" ? <><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag /></>
          : mc.kind === "export" ? <StatusTag tone="progress" filled>立即生效</StatusTag>
            : mc.kind === "ack" ? <StatusTag tone="neutral" filled>只做记录，不改业务</StatusTag>
              : undefined
      }
      confirmLabel={mc.kind === "threshold" ? "确认调整" : mc.kind === "injection" ? "确认登记" : mc.kind === "export" ? "确认导出" : "确认已跟进"}
      confirmTone={mc.kind === "injection" ? "danger" : "primary"}
      statedBrief={
        mc.kind === "threshold"
          ? (value: BusinessFormValue) => ({
              impact: isValidRedlineLowering(value)
                ? "降低红线会放宽资金检查，要另一位超级管理员在「操作记录与审批」批准，自己不能批。"
                : "提交后立即按新线判断之后的提现放行、放宽类调整和告警，已有储备、应付款和提现不会重算。",
              check: "核对前后值。提交时会核对打开这个框时的阈值版本，别人先改过会被拒，关掉重开就能看到最新值。",
            })
          : mc.kind === "injection"
            ? (value: BusinessFormValue) => ({
                impact: Number(value.amount) > 0
                  ? `可用储备立即增加 ${money(Number(value.amount))}，覆盖率随之重算；这页没有撤回入口。`
                  : "登记后可用储备立即增加这笔钱，覆盖率随之重算；这页没有撤回入口。",
                check: "系统只检查凭证格式和是否登记过，不会去链上或银行核实。先自己核对到账，理由写清到账依据或工单号。",
              })
            : mc.kind === "export"
              ? { impact: "这次导出记入操作记录（敏感导出），不改任何数据。", check: "核对导出内容，理由写明导出依据或工单号。" }
              : { impact: "所有能看这页的人都会看到告警已处理。不会停业务，也不会放行或冻结提现。", check: "理由写清已经做了什么，比如已暂停大额放行、已上报。" }
      }
      facts={
        mc.kind === "threshold" ? <Facts>{coverageFact}<Fact k="数据时间">{timeText(dialogFacts.generatedAt)}</Fact>
          {!!mc.otherChanges?.length && <Fact k="别人改了什么">{mc.otherChanges.join(" · ")}</Fact>}</Facts>
          : mc.kind === "injection" ? <Facts><Fact k={`${factWhen}的可用储备`} tone="role-1" unit="USDT">{amountText(dialogFacts.reserveUsd)}</Fact>{coverageFact}</Facts>
            : mc.kind === "export" ? (
              <Facts>
                <Fact k="内容">三行：可用储备、应付款、差额</Fact>
                <Fact k="列">项目、金额（USDT）、读取时间、估值状态</Fact>
                <Fact k="范围">导出时的读数</Fact>
                <Fact k="估值" tone={valuationReliable ? undefined : "warn"}>
                  {valuationReliable
                    ? "当前页面可估值；导出时如果缺价，应付款和差额这两行留空"
                    : "当前页面缺价；导出时如果仍缺价，应付款和差额这两行留空"}
                </Fact>
                <Fact k="去向">浏览器直接下载 d3-reconciliation.csv</Fact>
              </Facts>
            ) : (
              <Facts>
                {coverageFact}
                <Fact k="红线 / 健康线">{fmtConfigPct(dialogFacts.redlinePct)} / {fmtConfigPct(dialogFacts.healthyPct)}</Fact>
                <Fact k={factWhen === "现在" ? "告警" : "提交时的告警"}>还没人确认</Fact>
              </Facts>
            )
      }
      reasonPlaceholder={mc.kind === "injection" ? "例如：到账依据、工单号" : mc.kind === "export" ? "例如：月度对账、工单号" : mc.kind === "ack" ? "例如：已暂停大额放行，已上报财务主管" : "例如：调整依据、工单号"}
      initialReason={mc.draftReason}
      getPendingRecovery={() => {
        const original = mc.original;
        if (original) {
          const state = b1Recovery.state(original);
          return { state, expiresAt: state.expiresAt, subscribe: b1Recovery.subscribe, getRevision: b1Recovery.getRevision };
        }
        if (!pendingApproval || mc.kind !== "threshold") return;
        const state = bThresholdRecovery.state(pendingApproval);
        return { state, expiresAt: state.expiresAt, subscribe: bThresholdRecovery.subscribe, getRevision: bThresholdRecovery.getRevision };
      }}
      inlineApproval={mc.original ? {
        pending: true, initialRecovery: "retry", expired: directPastDeadline,
        expiredRequestRecovery: directPastDeadline ? "reload" : undefined,
        recoverLabel: directPastDeadline ? READ_CURRENT_VALUE : undefined,
        resolve: () => undefined,
        renderForm: mc.kind === "threshold" ? thresholdForm : undefined,
        recover: async () => { await readCurrentForWrite(mc.original!); return true; },
        retry: () => onMcConfirm(""),
      } : thresholdBaseline ? {
        pending: !!pendingApproval,
        initialRecovery: "retry",
        retry: () => onMcConfirm(""),
        expired: !!pendingApproval && pendingApproval.expiresAt <= Date.now(),
        expiredRequestRecovery: pendingApproval && pendingApproval.expiresAt <= Date.now() ? "query" : undefined,
        disabledReason: !canConfigureThresholds ? "当前账号缺少设置兑付覆盖率阈值的权限。" : undefined,
        resolve: (value) => pendingApproval || isValidRedlineLowering(value) ? {
          coverageCheckCopy: "提交和批准时都按拟调整的红线校验覆盖率。",
          completionCopy: pendingApproval ? `提交时红线是 ${fmtConfigPct(thresholdBaseline.redlinePct)}；批没批以查询原审批单为准。` : `另一位超级管理员批准前，红线仍是 ${fmtConfigPct(thresholdBaseline.redlinePct)}。`,
          disabledReason: !pendingApproval && thresholdBaseline.thresholdVersion === null ? "暂未取得当前阈值版本，请刷新后重试。" : undefined,
        } : undefined,
        renderForm: thresholdForm,
        recover: (reason, value) => submitThresholdApproval(reason, value, true),
      } : undefined}
      businessForm={
        mc.kind === "threshold"
          ? {
              kind: "multi-field",
              title: "覆盖率阈值",
              hint: "红线可设 80%–150%，健康线可设 100%–200%，健康线须高于红线。",
              requireAnyChange: true,
              feedback: (value) => {
                const { order } = thresholdErrors(value);
                return { message: order ?? "", invalid: !!order, field: "healthyPct" };
              },
              fields: [
                { key: "redlinePct", label: "红线 (%)", current: String(mc.baseline.redlinePct), inputKind: "number", min: 80, max: 150, step: 0.1, required: true, showDiff: true, validate: (_raw, value) => thresholdErrors(value).redBad },
                { key: "healthyPct", label: "健康线 (%)", current: String(mc.baseline.healthyPct), inputKind: "number", min: 100, max: 200, step: 0.1, required: true, showDiff: true, validate: (_raw, value) => thresholdErrors(value).healthyBad },
              ],
            }
          : mc.kind === "injection"
            ? {
                kind: "multi-field",
                fields: [
                  { key: "amount", label: "注入金额 (USDT)", inputKind: "number", min: 0.01, step: 0.01, required: true, explain: "实际到账的 USDT 金额，最多两位小数。" },
                  {
                    key: "voucherType",
                    label: "凭证类型",
                    inputKind: "select",
                    options: ["CHAIN", "BANK"],
                    optionLabels: { CHAIN: "链上交易哈希", BANK: "银行流水号" },
                    required: true,
                  },
                  { key: "voucher", label: "凭证编号 / 哈希", inputKind: "text", required: true, wide: true, placeholder: "填到账凭证上的原始编号", explain: "提交时会在前面加上凭证类型（CHAIN: 或 BANK:）。同一个凭证只能登记一次。系统只检查格式，不会去链上或银行核实。" },
                ],
              }
            : undefined
      }
      getPendingReason={() => { const saved = b1Commands.list().find(record => record.commandKey === (mc.original?.commandKey ?? mc.requestKey ?? mc.idempotencyKey)); return saved ? (JSON.parse(saved.body) as { reason: string }).reason : mc.kind === "threshold" && session ? pendingThresholdConfigApproval("B1", session.adminId)?.reason : undefined; }}
      getPendingBusinessValue={() => b1Commands.list().find(record => record.commandKey === (mc.original?.commandKey ?? mc.requestKey ?? mc.idempotencyKey))?.form ?? (mc.kind === "threshold" && pendingApproval ? { redlinePct: String(pendingApproval.values.redlinePct), healthyPct: String(pendingApproval.values.healthyPct) } : mc.draft)}
      reasonMin={8}
      reasonMax={200}
      onClose={() => setActionConfirm(null)}
      onConfirm={onMcConfirm}
    />
  );

  const releaseDialog = releasing && (
    <ReleaseModal onCancel={() => setReleasing(null)} onConfirm={releaseOriginal}
      label={releasing === "approval" ? "降低红线的审批" : releasing.kind === "threshold" ? "调整红线和健康线" : releasing.kind === "injection" ? "登记储备注入" : "确认覆盖率告警"} />
  );

  if ((bDomain.loading && !bDomain.hasData) || bDomain.error || !bDomain.hasData) {
    const loading = bDomain.loading && !bDomain.error;
    const errorMsg = bDomain.error ? displayAdminReadError(bDomain.error) : "";
    const errorDetail = canExport ? `${errorMsg}${EXPORT_WAIT_FOR_FUNDS}` : (errorMsg || undefined);
    return (
      <RdPage className="b1-page">
        {header(undefined, headerActions)}
        {savedWhileUnread && !loading && <Notice tone="ok" title={savedWhileUnread}>现在的数据没读到，读到后才能再改。</Notice>}
        <Conclusion state="unknown" icon={ShieldQuestion}>{loading ? "资金状态：正在加载" : "资金状态：暂时无法判断"}</Conclusion>
        {loading
          ? <BlockState state="loading" title="正在加载储备、应付款和覆盖率…" />
          : <BlockState state="error" title="资金数据加载失败，不显示旧数据" detail={errorDetail} onRetry={refreshB1} />}
        {discardRecovery.dialog}
        <PendingCommands items={pendingItems} auditReachable={!!reach("/platform/audit")} />{unregisteredNotices}
        {dialog}
        {releaseDialog}
        {toastNode}
      </RdPage>
    );
  }

  if (b1DataError) {
    return (
      <RdPage className="b1-page">
        {header(<span title={B1_TIME_EXPLAIN}>数据时间 <ListTime value={generatedAt} />（{businessZone().label}）</span>, headerActions)}
        {warningNotice}
        <Conclusion state="unknown" icon={ShieldQuestion}>资金状态：暂时无法判断</Conclusion>
        <BlockState state="error"
          title="应付款明细是空的，暂时算不出构成"
          detail="九类应付款一项都没读到。重读一次；仍是空的请联系值班人员核对账本。"
          onRetry={refreshB1} />
        {discardRecovery.dialog}
        <PendingCommands items={pendingItems} auditReachable={!!reach("/platform/audit")} />{unregisteredNotices}
        {dialog}
        {releaseDialog}
        {toastNode}
      </RdPage>
    );
  }
  return (
    <RdPage className="b1-page">
      {header(<span title={B1_TIME_EXPLAIN}>数据时间 <ListTime value={generatedAt} />（{businessZone().label}）</span>, headerActions)}
      {warningNotice}
      {discardRecovery.dialog}
      <PendingCommands items={pendingItems} auditReachable={!!reach("/platform/audit")} />{unregisteredNotices}
      {heroCard}
      <div className="b1-mid">
        <div className="b1-mid-left">
          {coveragePanel}
          {exposurePanel}
        </div>
        {flowPanel}
      </div>
      {compositionPanel}
      {dialog}
      {releaseDialog}
      {toastNode}
    </RdPage>
  );
}
