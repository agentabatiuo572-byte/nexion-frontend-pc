"use client";
import { permName } from "@/lib/admin/rbac-labels";
import { isRetryExpired } from "@/lib/admin/pending-mutation-store";
import { eCommandClosureOffer } from "@/lib/admin/e-command-investigation";

/**
 * 资金储备与应付款：看平台的钱够不够付，要不要补储备。四个页签，当前页签和时间窗写进网址（PG-33、ST-23）。
 * 读取按接口原授权分开判断，不合成一个权限（X05）：
 *   储备、应付款、到期预测、预测配置：B2 或 D3 读权限，一起读，任一失败全部清掉，不留旧水位（D3-S01）。
 *   差额曲线：B1 或 D3 读权限，单独读。资金流历史：只认 B2 读权限，单独读。两块失败都不影响别的内容。
 * 四个动作互不替代：应付款导出认 B2 或 D3 导出权限，对账导出只认 D3 导出权限，
 * 预测保存认 B2 或 D3 写权限，储备注入只认注入权限。
 */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Download, Landmark, RefreshCw, ShieldCheck } from "lucide-react";
import { OperationConfirmModal, useToast, type OperatorBriefKind } from "../design-kit";
import { ForecastConfigImpact } from "@/app/components/forecast-config-preview";
import { KeepText, BlockState, Button, Change, Conclusion, Decision, DiffList, Drawer, Explain, Fact, Facts, Field, Fold, Input, IrreversibleTag, Modal, Notice, PageHeader, PageTabs, RdPage, ReleaseModal, Select, StatusTag, useTabIds } from "@/app/components/rd";
import { B2RequestError, previewB2ForecastConfig, type ForecastConfigPreview } from "@/lib/admin/b2-client";
import { useB2LiquidityHistory } from "@/lib/admin/b-restoration-client";
import { businessClock, businessZone, parseBusinessTime } from "@/lib/admin/business-time";
import { currentAdminOperator } from "@/lib/admin/current-operator";
import {
  createD3Injection,
  DRequestError,
  downloadD3Csv,
  fetchD3Main,
  fetchD3Maturity,
  fetchD3NetExposure,
  fetchD3WaterReadings,
  isDOutcomeUnknownError,
  updateD3ForecastConfig,
  type D3ForecastConfig,
  type D3Main,
  type D3MaturityForecast,
  type D3NetExposure,
} from "@/lib/admin/d-client";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { createSlotAttemptStore } from "@/lib/admin/pending-mutation-store";
import { FundCheckButtons, FundClosureModal, FundRecoveryPanel, type FundSettled } from "../fund-command-check";
import { checkFundCommand, fundCommandOrigin, fundCommandSettled, type FundCommandRecord, type FundCommandOrigin, type FundCommandEvidence, type FundInvestigationOutcome } from "@/lib/admin/fund-command-investigation";
import { exportScope, treasuryCommandKey, treasuryCommands, type TreasuryExportKind } from "@/lib/admin/treasury-commands";
import { LeaveDialog, useLeaveGuard, type EditorSwitch } from "../i-tabs/i5-writes";
import { cancelPageDeparture, departureAfterSave, requestPageRefresh, type PageDeparture } from "@/lib/nav/leave-navigation";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { useReach } from "@/lib/nav/use-reach";
import { DueTab, FORECAST_90D_BLOCK, FlowTab, FundConclusion, OverviewTab, SettingsTab, amountText, categoryText, d3WaterTier, effectiveText, forecastDiffRows, money, type CrossLink, type ForecastValues, type Loadable } from "./d3-treasury-views";

const OPERATOR = currentAdminOperator;

type ExportKind = TreasuryExportKind;
const pendingKeys = treasuryCommands;
const injectionScope = (voucherNo: string, amount: string) => `injection|${voucherNo}|${amount}`;
const EXPORT_LABEL: Record<ExportKind, string> = { reconciliation: "对账 CSV", liabilities: "应付款明细 CSV" };
const EXPORT_TITLE: Record<ExportKind, string> = { reconciliation: "导出对账 CSV", liabilities: "导出应付款 CSV" };
const EXPORT_RANGE: Record<ExportKind, string> = { reconciliation: "储备、应付款、差额三行", liabilities: "全部 9 类的当前数据，不随页面窗口变" };
const RETRY_EXPIRED = "已超过 24 小时，不能再重试，请到操作记录与审批核对";
const RETRY_NO_PERMISSION = "这个账号现在没有这项操作的权限，不能重试，请到操作记录与审批核对";

/** 预测保存只有一个槽位:草稿 / 期望版本 / 理由 / 操作人没变就复用命令号。和旧「可用资金与应付款」共用这张表,
 *  那边留下的未决记录在这里接着恢复(B2-H02)。 */
const forecastCommand = createSlotAttemptStore({ storageKey: "nexion-admin-b2-liquidity-commands-v1", retainExpiredRecords: true });
const FORECAST_SLOT = "forecast-config";

type TabValue = "overview" | "due" | "flow" | "settings";
type MaturityWindow = D3MaturityForecast["window"];

const TABS: readonly { value: TabValue; label: string }[] = [
  { value: "overview", label: "资金概况" },
  { value: "due", label: "应付款与到期" },
  { value: "flow", label: "资金流" },
  { value: "settings", label: "预测设置" },
];

const VOUCHER_TYPES = [{ value: "CHAIN", label: "链上交易哈希" }, { value: "BANK", label: "银行流水号" }];

interface ConfirmRequest {
  /** 进操作记录的名字，不改。框上写的短标题传 title。 */
  action: string;
  title?: string;
  detail: ReactNode;
  briefKind: OperatorBriefKind;
  /** 这个操作自己的影响说明，和这类操作的通用说明不一样时才传。 */
  statedBrief?: { impact: string; check: string };
  /** 金额、对象、前后值，常显。执行摘要默认收起，这些不能只写在 detail 里（OP-48）。 */
  facts?: ReactNode;
  reasonMax?: number;
  effect?: string;
  /** 提交后收不回来：标题下再加「不能撤销」（VS-106）。 */
  irreversible?: boolean;
  confirmLabel: string;
  /** 不能撤销的操作传 danger。 */
  confirmTone?: "primary" | "danger";
  /** 这次不能提交的原因，写在框里，确认按钮禁用。 */
  blocked?: ReactNode;
  needsReserveData?: boolean;
  /** 变了就重开确认框，理由清空（OP-97）。 */
  revision?: number;
  /** 框关掉后焦点回哪；不传时回到打开它的按钮。 */
  returnFocus?: () => HTMLElement | null;
  onDismiss?: () => void;
  run: (reason: string) => Promise<void>;
}

/** 页面上方一条结果未知的操作。重试只发存下来的内容，这里没有能改的东西（OP-94）。 */
interface PendingItem {
  investigationRecord: FundCommandRecord;
  /** 结论条和核查结案框里的「原操作」。 */
  label: string;
  commandKey: string;
  /** 完整原记录供核对和复制；不从当前表单重建。 */
  record: unknown;
  title: string;
  body?: ReactNode;
  /** 还能重试时写在 body 后面；过期后换成 RETRY_EXPIRED。 */
  hint: string;
  expiresAt: number;
  /** 这个账号现在还有没有这项写权限，重试和原入口一样判断（OP-124）。 */
  allowed: boolean;
  readScope?: "reserve" | "liabilities";
  auditHref: string;
  retryTitle: string;
  /** 重试框标题下的生效方式，和原操作一样。 */
  retryEffect: string;
  /** lead 是这次的关键数字，放第一行，单位传 unit（VS-102）。 */
  rows: Array<{ key: string; label: string; value: ReactNode; lead?: boolean; unit?: string }>;
  stored: () => boolean;
  resend: () => Promise<void>;
  forget: () => void;
}

function queryValue<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return allowed.find((item) => item === value) ?? null;
}

/** 替换写入,不增加浏览器历史;别的参数(比如临时的 theme)原样留着。 */
function writeQuery(name: string, value: string | null) {
  const url = new URL(window.location.href);
  if (value === null) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

function forecastValues(config: D3ForecastConfig): ForecastValues {
  const source = config.pendingConfig ?? config;
  return {
    reserveCategories: source.reserveCategories,
    liabilityCategories: source.liabilityCategories,
    forecastWindow: source.forecastWindow,
    genesisIncluded: source.genesisIncluded,
    includeFarLiabilities: source.includeFarLiabilities,
    stakingInterestMode: source.stakingInterestMode,
    trialStressEnabled: source.trialStressEnabled,
  };
}

/** 读取最新后合并：自己改过的字段留着，其余取最新（OP-97）。 */
function mergeForecast(base: ForecastValues, mine: ForecastValues, latest: ForecastValues): ForecastValues {
  const pick = <K extends keyof ForecastValues>(key: K) => (mine[key] !== base[key] ? mine[key] : latest[key]);
  const pickAll = (from: Record<string, boolean>, to: Record<string, boolean>, theirs: Record<string, boolean>) =>
    Object.fromEntries(Object.keys(theirs).map((key) => [key, to[key] !== from[key] ? to[key] : theirs[key]]));
  return {
    reserveCategories: pickAll(base.reserveCategories, mine.reserveCategories, latest.reserveCategories),
    liabilityCategories: pickAll(base.liabilityCategories, mine.liabilityCategories, latest.liabilityCategories),
    forecastWindow: pick("forecastWindow"),
    genesisIncluded: pick("genesisIncluded"),
    includeFarLiabilities: pick("includeFarLiabilities"),
    stakingInterestMode: pick("stakingInterestMode"),
    trialStressEnabled: pick("trialStressEnabled"),
  };
}

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? displayAdminError(error) : fallback);

export function D3Treasury() {
  const searchParams = useSearchParams();
  const [toastNode, toast] = useToast();
  const reach = useReach();
  const session = useAdminAuth((state) => state.session);
  const authorities = useMemo(() => session?.authorities ?? [], [session?.authorities]);
  const has = (code: string) => authorities.includes(code);
  const canReadMain = has("finance_d3_read") || has("overview_b2_read");
  const canReadExposure = has("finance_d3_read") || has("overview_b1_read");
  const canReadFlow = has("overview_b2_read");
  const canConfig = has("finance_d3_write") || has("overview_b2_write");
  const canInject = has("finance_d3_injection_create");
  const canExportLiabilities = has("overview_b2_export") || has("finance_d3_export");
  const canExportReconciliation = has("finance_d3_export");

  const visibleTabs = TABS.filter((item) => (item.value === "flow" ? canReadFlow : item.value === "due" ? canReadMain || canReadExposure : canReadMain));
  const tabIds = useTabIds();
  const [requestedTab, setRequestedTab] = useState<TabValue | null>(() => queryValue(searchParams.get("tab"), TABS.map((item) => item.value)));
  const tab = visibleTabs.find((item) => item.value === requestedTab)?.value ?? visibleTabs[0]?.value ?? null;

  const [main, setMain] = useState<D3Main | null>(null);
  const [draft, setDraft] = useState<ForecastValues | null>(null);
  const [loading, setLoading] = useState(canReadMain);
  const [mainError, setMainError] = useState("");
  const [waterReadError, setWaterReadError] = useState("");
  const loadGeneration = useRef(0);
  const latestMain = useRef(main);
  latestMain.current = main;
  const dataBlocked = !main ? "资金数据没读到，刷新后再试" : loading ? "正在刷新，稍等" : undefined;
  const reserveBlocked = dataBlocked ?? (waterReadError ? "储备和到期刷新失败，重读成功后才能操作" : undefined);
  const pendingReadsBlocked = (item: PendingItem) =>
    item.readScope === "reserve" ? reserveBlocked : item.readScope === "liabilities" ? dataBlocked : undefined;

  const [maturityChoice, setMaturityChoice] = useState<MaturityWindow | null>(() => queryValue(searchParams.get("maturity"), ["7d", "30d"] as const));
  const maturityWindow: MaturityWindow = maturityChoice ?? (main?.config.forecastWindow === "30d" ? "30d" : "7d");

  const [maturity30, setMaturity30] = useState<Loadable<D3MaturityForecast>>({ data: null, loading: false, error: "" });
  const [exposure, setExposure] = useState<Loadable<D3NetExposure>>({ data: null, loading: false, error: "" });
  const maturityGeneration = useRef(0);
  const exposureGeneration = useRef(0);
  const config = main?.config ?? null;
  const maturityLoadedFor = useRef<D3ForecastConfig | null>(null);
  const exposureLoadedFor = useRef<D3ForecastConfig | null | undefined>(undefined);

  const [flowVisited, setFlowVisited] = useState(tab === "flow");
  const history = useB2LiquidityHistory(canReadFlow && flowVisited);

  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [injectOpen, setInjectOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [voucherType, setVoucherType] = useState("CHAIN");
  const [voucherNo, setVoucherNo] = useState("");
  /** 刚打开不报错：失焦或点过下一步才显示这个字段的错（DP-06）。 */
  const [injectShown, setInjectShown] = useState<{ amount?: boolean; voucher?: boolean }>({});
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  /** 保存前的影响预览。只对这份草稿和这个版本有效，草稿或版本变了就作废（D3-MD1）。 */
  const [preview, setPreview] = useState<{ key: string; value: ForecastConfigPreview } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [configNote, setConfigNote] = useState<{ tone: "warn" | "danger"; text: string } | null>(null);
  const previewGeneration = useRef(0);
  const [retry, setRetry] = useState<PendingItem | null>(null);
  const [retrying, setRetrying] = useState(false);
  /** 待确认条上最近一次重试的结果，只是当下的事实，不影响待确认本身。 */
  const [pendingNotes, setPendingNotes] = useState<Record<string, string>>({});
  const [retryRejected, setRetryRejected] = useState<string[]>([]);
  const [releasing, setReleasing] = useState<PendingItem | null>(null);
  const [investigationResults, setInvestigationResults] = useState<Record<string, FundInvestigationOutcome>>({});
  const [closing, setClosing] = useState<PendingItem | null>(null);
  const [settled, setSettled] = useState<FundSettled[]>([]);
  const [unknownTick, setUnknownTick] = useState(0);

  const load = useCallback(async ({ keepDraft = false, waterOnly = false } = {}) => {
    const generation = ++loadGeneration.current;
    setLoading(true);
    setMainError("");
    try {
      if (waterOnly) {
        const readings = await fetchD3WaterReadings();
        if (generation !== loadGeneration.current) return;
        setMain((current) => current && { ...current, ...readings });
      } else {
        const next = await fetchD3Main();
        if (generation !== loadGeneration.current) return;
        setMain(next);
        if (!keepDraft) setDraft(forecastValues(next.config));
      }
      setWaterReadError("");
    } catch (err) {
      if (generation !== loadGeneration.current) return;
      if (waterOnly) {
        setWaterReadError(displayAdminReadError(err));
      } else {
        setMain(null);
        setDraft(null);
        setMainError(displayAdminReadError(err));
        setWaterReadError("");
      }
    } finally {
      if (generation === loadGeneration.current) setLoading(false);
    }
  }, []);

  const loadMaturity30 = useCallback(async () => {
    const generation = ++maturityGeneration.current;
    setMaturity30({ data: null, loading: true, error: "" });
    try {
      const data = await fetchD3Maturity("30d");
      if (generation === maturityGeneration.current) setMaturity30({ data, loading: false, error: "" });
    } catch (err) {
      if (generation === maturityGeneration.current) setMaturity30({ data: null, loading: false, error: displayAdminReadError(err) });
    }
  }, []);

  // 只取当前差额。序列不是真实历史，不画图（DP-63），窗口用最短的。
  const loadExposure = useCallback(async () => {
    const generation = ++exposureGeneration.current;
    setExposure((current) => ({ ...current, loading: true, error: "" }));
    try {
      const data = await fetchD3NetExposure("7d");
      if (generation === exposureGeneration.current) setExposure({ data, loading: false, error: "" });
    } catch (err) {
      if (generation === exposureGeneration.current) setExposure({ data: null, loading: false, error: displayAdminReadError(err) });
    }
  }, []);

  useEffect(() => {
    if (canReadMain) void load();
  }, [canReadMain, load]);

  useEffect(() => {
    if (tab !== "due" || !config || maturityWindow !== "30d" || maturityLoadedFor.current === config) return;
    maturityLoadedFor.current = config;
    void loadMaturity30();
  }, [tab, config, maturityWindow, loadMaturity30]);

  useEffect(() => {
    if (tab !== "due" || !canReadExposure || exposureLoadedFor.current === config) return;
    exposureLoadedFor.current = config;
    void loadExposure();
  }, [tab, config, canReadExposure, loadExposure]);

  const selectTab = (next: TabValue) => {
    setRequestedTab(next);
    writeQuery("tab", next === visibleTabs[0]?.value ? null : next);
    if (next === "flow") setFlowVisited(true);
    setSelectedCategory(null);
  };

  const selectMaturity = (next: MaturityWindow) => {
    setMaturityChoice(next);
    writeQuery("maturity", next);
  };

  const baseValues = useMemo(() => (main ? forecastValues(main.config) : null), [main]);
  const dirty = Boolean(draft && baseValues && JSON.stringify(draft) !== JSON.stringify(baseValues));
  const previewKey = JSON.stringify([draft, main?.config.version]);
  const currentPreview = preview?.key === previewKey ? preview.value : null;

  useEffect(() => {
    setPreview(null);
    ++previewGeneration.current;
    return () => { ++previewGeneration.current; };
  }, [previewKey, canConfig]);

  // 配置改了没保存时，离开这页先问（OP-29）。结果未知时设置已锁，草稿等核对完再说，不拦。
  const leaveSwitcher = useRef<EditorSwitch | null>(null);
  const leave = useLeaveGuard(dirty && !forecastCommand.list().some((record) => record.fingerprint === FORECAST_SLOT), () => { if (baseValues) setDraft(baseValues); }, leaveSwitcher, undefined, previewLoading || confirm?.action === "调整应付款预测设置");

  // 预测保存结果未知时草稿留着，解除待确认后可以接着改了重新提交。
  const reloadAll = () => {
    if (canReadMain) void load({ keepDraft: Boolean(unknownCommands.forecast) });
    else if (tab === "due") void loadExposure();
    if (flowVisited && canReadFlow) void history.reload();
  };

  const refresh = () => requestPageRefresh(reloadAll);

  /**
   * 写操作共用一条路，做法同提现审核：先把原操作存好再发，存不了就不发（OP-92）。
   * 首次提交明确被拒时丢号，留在确认框修改。其余结果保号，转成页面上方的待确认（OP-93）。
   * 原号重试被明确拒绝后，记录保留到操作员确认解除。
   */
  const sendCommand = async ({ retained, stored, forget, send, onUnknown, done }: {
    retained: boolean;
    stored: () => boolean;
    forget: () => void;
    send: () => Promise<unknown>;
    onUnknown?: () => void;
    done: () => Promise<void>;
  }) => {
    if (!stored()) {
      if (!retained) forget();
      throw new Error("浏览器存不下这次操作，没有提交。换一个窗口再试。");
    }
    try {
      await send();
    } catch (err) {
      const rejected = isExplicitRejection(err);
      if (rejected && !retained) forget();
      setUnknownTick((tick) => tick + 1);
      if (rejected || isPermissionDenied(err) || retained && !isDOutcomeUnknownError(err)) throw err;
      onUnknown?.();
      toast("结果未知，不要重复操作。到页面上方查询原操作，或按原操作重试。", "warn");
      return;
    }
    forget();
    setUnknownTick((tick) => tick + 1);
    await done();
  };

  const submitInjection = async (nextAmount: string, nextVoucher: string, reason: string, operator = OPERATOR(), originalKey?: string) => {
    if (reserveBlocked) throw new Error(reserveBlocked);
    const scope = injectionScope(nextVoucher, nextAmount);
    if (!originalKey && pendingKeys.get(scope)) throw new Error("这个凭证号的登记结果未知，先在页面上方核对");
    const key = originalKey ?? treasuryCommandKey(scope, { amount: nextAmount, voucherNo: nextVoucher, reason, operator, ownerAdminId: session?.adminId,
      commandOrigin: fundCommandOrigin("POST", "/api/admin/treasury/reserve-injection", "finance_d3_read") });
    const clearForm = () => {
      setAmount("");
      setVoucherNo("");
      setInjectShown({});
      setInjectOpen(false);
    };
    await sendCommand({
      retained: !!originalKey,
      stored: () => pendingKeys.isDurablyStored(scope, key),
      forget: () => pendingKeys.forget(scope, key),
      send: () => createD3Injection(nextAmount, nextVoucher, reason, operator, key),
      onUnknown: clearForm,
      done: async () => {
        clearForm();
        toast("储备注入已登记", "success");
        await load({ keepDraft: true });
      },
    });
  };

  const saveInjection = () => {
    const nextAmount = amount.trim();
    const nextVoucher = voucherNo.trim();
    // 凭证号原样提交，后端按原值判重。类型只有说明作用，写进理由，理由随注入记录和操作记录保存。
    const typeLabel = VOUCHER_TYPES.find((item) => item.value === voucherType)?.label;
    const reasonPrefix = `凭证类型：${typeLabel}。`;
    setConfirm({
      action: "储备注入登记",
      needsReserveData: true,
      title: "登记储备注入",
      detail: "这里只登记已经到账的资金，不会转账。",
      facts: <Facts><Fact k="注入金额" lead tone="role-1" unit="USDT">{amountText(Number(nextAmount))}</Fact><Fact k="凭证类型">{typeLabel}</Fact><Fact k="凭证号"><span data-mono>{nextVoucher}</span></Fact></Facts>,
      briefKind: "funds",
      statedBrief: { impact: "登记后计入可用储备。", check: "核对金额和凭证号，理由写清到账依据或工单号。" },
      effect: "立即生效",
      irreversible: true,
      confirmLabel: "确认登记",
      confirmTone: "danger",
      reasonMax: 200 - reasonPrefix.length,
      run: async (reason) => {
        try {
          await submitInjection(nextAmount, nextVoucher, `${reasonPrefix}${reason}`);
        } catch (err) {
          // 确认框由共用层提示并关掉，下面的抽屉这里关，草稿留着。
          if (isPermissionDenied(err)) setInjectOpen(false);
          throw err;
        }
      },
    });
  };

  const submitForecast = (values: ForecastValues, version: number, reason: string, operator: string, commandKey: string, inputFingerprint: string, retained: boolean, departure?: ReturnType<typeof departureAfterSave>) => sendCommand({
    retained,
    stored: () => forecastCommand.isDurablyStored(FORECAST_SLOT, inputFingerprint, commandKey),
    forget: () => forecastCommand.forget(FORECAST_SLOT, commandKey),
    send: () => updateD3ForecastConfig(values, version, reason, operator, commandKey),
    onUnknown: departure?.cancel,
    done: async () => {
      toast(`已保存，${effectiveText()}`, "success");
      await load();
      departure?.complete();
    },
  });

  /** 别人先保存了：框内读最新，显示别人改了什么，留下自己改的字段，理由清空，在最新版本上重新核对（OP-97）。 */
  const forecastConflict = (read: () => void, busy = false, failed = "") => (
    <span className="rd-toolbar">
      <span>这项刚被别人改过。{failed}</span>
      <Button size="sm" loading={busy} onClick={read}>读取最新</Button>
    </span>
  );

  const readForecastConflict = async () => {
    const generation = loadGeneration.current;
    const latest = await fetchD3Main();
    if (generation === loadGeneration.current) {
      setMain(latest);
      setWaterReadError("");
      return latest;
    }
    const current = latestMain.current;
    if (!current) throw new Error("资金数据没读到，刷新后再试");
    // 较新的水位读数仍由它们的重试负责，预测版本可以独立更新。
    const config = current.config.version >= latest.config.version ? current.config : latest.config;
    setMain((current) => current && current.config.version < config.version ? { ...current, config } : current);
    return { ...current, config };
  };

  const readLatestForecast = async (sent: D3Main, values: ForecastValues, revision: number) => {
    const read = () => void readLatestForecast(sent, values, revision);
    setConfirm((current) => current && { ...current, blocked: forecastConflict(read, true) });
    let latest: D3Main;
    try {
      latest = await readForecastConflict();
    } catch (err) {
      setConfirm((current) => current && { ...current, blocked: forecastConflict(read, false, errorText(err, "读取失败，请重试。")) });
      return;
    }
    const before = forecastValues(sent.config);
    const after = forecastValues(latest.config);
    const merged = mergeForecast(before, values, after);
    setDraft(merged);
    if (JSON.stringify(merged) === JSON.stringify(after)) {
      setConfirm(null);
      toast("你改的内容和最新设置一样，不用再保存。", "info");
      return;
    }
    // 版本变了，原来的影响作废，要看到最新版本的影响才能确认。
    let impact: ForecastConfigPreview;
    try {
      impact = await previewB2ForecastConfig(merged, latest.config.version);
    } catch (err) {
      setConfirm((current) => current && { ...current, blocked: forecastConflict(read, false, errorText(err, "影响预览读取失败，请重试。")) });
      return;
    }
    if (impact.forecastDeltaPreview.afterCoverageStatus === "VALUATION_UNAVAILABLE") {
      setConfirm(null);
      setPreview({ key: JSON.stringify([merged, latest.config.version]), value: impact });
      return;
    }
    setConfirm(forecastRequest(latest, merged, impact, forecastDiffRows(before, after).filter((row) => row.before !== row.after), revision + 1));
  };

  const forecastRequest = (latest: D3Main, values: ForecastValues, impact: ForecastConfigPreview, others: ReturnType<typeof forecastDiffRows> = [], revision = 0, saved?: PageDeparture): ConfirmRequest => {
    // 要去的地方只属于这一次保存，被拒就作废。
    const departure = departureAfterSave(saved);
    const base = forecastValues(latest.config);
    const version = latest.config.version;
    const dropped = latest.liabilities.breakdown.filter((row) => base.liabilityCategories[row.category] && !values.liabilityCategories[row.category]);
    // 某一项改了有风险，写在这一行下面，不另铺横幅（VS-103）。
    const notes: Record<string, { tone: "warn" | "danger"; note: string }> = Object.fromEntries(dropped.map((row) => [`liability-${row.category}`, { tone: "warn", note: `这类现在是 ${money(row.amountUsdt)}。` }]));
    if (base.reserveCategories.usdt && !values.reserveCategories.usdt) notes["reserve-usdt"] = { tone: "danger", note: "资金安全等级会按储备 0 算。" };
    return {
      action: "调整应付款预测设置",
      needsReserveData: true,
      title: "保存预测设置",
      revision,
      // 关掉后都回到这块表单的保存按钮：从离开框点「保存预测设置后继续」打开时，打开它的是被拦下的侧栏链接，取消后不能跳到侧栏；别人先改过、在框里重开的那一次也一样（BUG-710 N06）。
      returnFocus: () => document.querySelector<HTMLElement>(".d3-savebar button[data-variant=\"primary\"]"),
      detail: `预测 ${values.forecastWindow.replace("d", " 天")}，创世节点收益${values.genesisIncluded ? "计入" : "不计入"}。不改历史数据，也不改兑付覆盖率；今日概览的可覆盖天数会跟着变。`,
      facts: (
        <div className="rd-stack">
          {/* 这次没动、但 USDT 储备本来就不计入时，照旧提醒一句。 */}
          {!base.reserveCategories.usdt && !values.reserveCategories.usdt && <Notice tone="danger">不计入 USDT 储备后，资金安全等级会按储备 0 算。</Notice>}
          {others.length > 0 && <Notice tone="warn" title="别人改了这些，已按最新读取">{others.map((row) => <div key={row.key}>{row.label}：{row.before} → {row.after}</div>)}</Notice>}
          <DiffList rows={forecastDiffRows(base, values).map((row) => ({ ...row, ...notes[row.key] }))} />
          <ForecastConfigImpact preview={impact} categoryLabel={categoryText} />
        </div>
      ),
      briefKind: "config",
      statedBrief: { impact: "影响这页的到期、差额和资金安全等级，用户看不到。", check: "核对改动项和生效时间，理由写清依据或工单号。" },
      effect: effectiveText(),
      confirmLabel: "确认保存",
      onDismiss: departure.cancel,
      run: async (reason) => {
        try {
          if (forecastCommand.peek(FORECAST_SLOT)) throw new Error("上次保存结果未知，先在页面上方核对。核对完之前这里只能查看。");
          const operator = OPERATOR();
          const fingerprint = JSON.stringify({ draft: values, expectedVersion: version, reason, operator, ownerAdminId: session?.adminId,
            commandOrigin: fundCommandOrigin("PUT", "/api/admin/treasury/forecast-config", "finance_d3_read") });
          const commandKey = forecastCommand.resolve(FORECAST_SLOT, fingerprint, () => `b2-forecast-config-${crypto.randomUUID()}`);
          await submitForecast(values, version, reason, operator, commandKey, fingerprint, false, departure);
        } catch (err) {
          departure.cancel();
          if (err instanceof DRequestError && err.reasonCode === "D3_FORECAST_CONFIG_VERSION_CONFLICT") {
            setConfirm((current) => current && { ...current, blocked: forecastConflict(() => void readLatestForecast(latest, values, revision)) });
          }
          throw err;
        }
      },
    };
  };

  /** 保存前先看系统算的影响：失败和改后无法估值都不开确认框，写在按钮旁，再点重试（D3-MD1）。 */
  const saveConfig = async (saved?: PageDeparture) => {
    if (!main || !draft || !canConfig || reserveBlocked || previewLoading || draft.forecastWindow === "90d") {
      cancelPageDeparture(saved);
      return;
    }
    const generation = ++previewGeneration.current;
    const sent = main;
    const values = draft;
    setPreviewLoading(true);
    setPreview(null);
    setConfigNote(null);
    let impact: ForecastConfigPreview;
    try {
      impact = await previewB2ForecastConfig(values, sent.config.version);
    } catch (caught) {
      cancelPageDeparture(saved);
      if (generation !== previewGeneration.current) return;
      if (isPermissionDenied(caught)) { announcePermissionDenied(); return; }
      const conflict = caught instanceof B2RequestError && caught.status === 409;
      setConfigNote({ tone: conflict ? "warn" : "danger", text: errorText(caught, "影响预览读取失败，请重试。") });
      if (conflict) {
        // 别人先保存了：读最新，自己改的字段留着，再点保存时看新版本的影响（OP-97）。
        try {
          const latest = await readForecastConflict();
          setDraft((current) => mergeForecast(forecastValues(sent.config), current ?? values, forecastValues(latest.config)));
        } catch (error) {
          setConfigNote({ tone: "danger", text: displayAdminReadError(error) });
        }
      }
      return;
    } finally {
      setPreviewLoading(false);
    }
    if (generation !== previewGeneration.current) { cancelPageDeparture(saved); return; }
    if (impact.forecastDeltaPreview.afterCoverageStatus === "VALUATION_UNAVAILABLE") {
      cancelPageDeparture(saved);
      setPreview({ key: previewKey, value: impact });
      return;
    }
    setConfirm(forecastRequest(sent, values, impact, [], 0, saved));
  };

  const submitExport = async (kind: ExportKind, reason: string, operator = OPERATOR(), originalKey?: string) => {
    const blocked = kind === "reconciliation" ? reserveBlocked : dataBlocked;
    if (blocked) throw new Error(blocked);
    const scope = exportScope(kind);
    if (!originalKey && pendingKeys.get(scope)) throw new Error("上次导出结果未知，先到页面上方查询原操作");
    const key = originalKey ?? treasuryCommandKey(scope, { exportKind: kind, reason, operator, ownerAdminId: session?.adminId,
      commandOrigin: fundCommandOrigin("POST", `/api/admin/treasury/${kind === "reconciliation" ? "reconciliation" : "liabilities"}/export`, "finance_d3_read") });
    await sendCommand({
      retained: !!originalKey,
      stored: () => pendingKeys.isDurablyStored(scope, key),
      forget: () => pendingKeys.forget(scope, key),
      send: () => downloadD3Csv(kind, reason, operator, key),
      done: async () => toast(`${EXPORT_LABEL[kind]} 已导出`, "success"),
    });
  };

  const exportCsv = (kind: ExportKind) => {
    setConfirm({
      action: "导出",
      needsReserveData: kind === "reconciliation",
      title: EXPORT_TITLE[kind],
      detail: "",
      facts: <Facts><Fact k="范围">{EXPORT_RANGE[kind]}</Fact>{main?.liabilities.totalUsdt === null && <Fact k="估值">{kind === "liabilities" ? "暂时无法估值，UVT 那一类的金额和各类占比留空" : "暂时无法估值，应付款和差额两行金额留空"}</Fact>}<Fact k="去向">浏览器直接下载</Fact></Facts>,
      briefKind: "export",
      statedBrief: { impact: "这次导出记入操作记录。", check: "核对导出内容，理由写明导出依据或工单号。" },
      effect: "立即生效",
      confirmLabel: "确认导出",
      run: (reason) => submitExport(kind, reason),
    });
  };

  // 结果未知的提交写在页面最上面,刷新后还在(OP-93)。unknownTick 在每次提交收尾时变,让这里重读。
  const unknownCommands = useMemo(() => {
    void unknownTick;
    const records = pendingKeys.list();
    return {
      injections: records.flatMap((record) => (record.fingerprint.startsWith("injection|") && record.amount && record.voucherNo && record.reason
        ? [{ ...record, amount: record.amount, voucherNo: record.voucherNo, reason: record.reason }] : [])),
      exports: records.flatMap((record) => (record.exportKind && record.reason ? [{ ...record, exportKind: record.exportKind, reason: record.reason }] : [])),
      forecast: forecastCommand.list().find((record) => record.fingerprint === FORECAST_SLOT) ?? null,
    };
  }, [unknownTick]);

  const injectAmount = amount.trim();
  const injectVoucher = voucherNo.trim();
  const amountIssue = !injectAmount || !Number.isFinite(Number(injectAmount)) || Number(injectAmount) <= 0 ? "请输入有效的注入金额"
    : !/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(injectAmount) ? "最多两位小数，不会自动四舍五入" : undefined;
  const voucherIssue = !injectVoucher ? "请输入到账凭证号"
    : !/^[A-Za-z0-9][A-Za-z0-9:_./-]{5,95}$/.test(injectVoucher) ? "6–96 位，字母或数字开头，只能用字母、数字和 : _ . / -"
      : unknownCommands.injections.some((record) => record.voucherNo === injectVoucher) ? "这个凭证号的登记结果未知，先在页面上方核对" : undefined;

  /** 按原操作重试：同命令号、同内容、同理由、同操作人，不接受新输入（OP-94）。 */
  const runRetry = async () => {
    if (!retry) return;
    // 过期和查不到记录都不发送，也不解除：解除只在后端明确拒绝之后（OP-96、OP-153）。
    const stale = retry.expiresAt <= Date.now() ? RETRY_EXPIRED : !retry.allowed ? RETRY_NO_PERMISSION : !retry.stored() ? "浏览器里查不到这条记录，本次没有发送。记录继续保留，请到操作记录与审批核对。" : pendingReadsBlocked(retry);
    if (stale) {
      setPendingNotes((current) => ({ ...current, [retry.commandKey]: `${businessClock(Date.now())} ${stale}` }));
      setRetry(null);
      return;
    }
    setRetrying(true);
    setRetryRejected((current) => current.filter((key) => key !== retry.commandKey));
    try {
      await retry.resend();
    } catch (err) {
      if (isPermissionDenied(err)) announcePermissionDenied();
      setPendingNotes((current) => ({ ...current, [retry.commandKey]: `${businessClock(Date.now())} 重试没有成功：${errorText(err, "原因未知")} 原操作结果仍未知，记录继续保留。` }));
      if (isExplicitRejection(err)) {
        setRetryRejected((current) => [...current, retry.commandKey]);
        toast(displayAdminError(err), "warn");
      }
    } finally {
      setRetrying(false);
      setRetry(null);
    }
  };

  const releasePending = (item: PendingItem) => {
    item.forget();
    setUnknownTick((tick) => tick + 1);
    setReleasing(null);
    toast("已移除本地待确认记录，后端结果和锁定状态不变", "success");
  };

  /** Query or submit evidence against the saved original. */
  const checkInvestigation = async (item: PendingItem, evidence?: FundCommandEvidence) => {
    try {
      const receipt = await checkFundCommand(item.investigationRecord, evidence);
      setInvestigationResults(current => ({ ...current, [item.commandKey]: { receipt } }));
      if (fundCommandSettled(receipt)) {
        item.forget();
        setSettled(current => [...current.filter(entry => entry.key !== item.commandKey), { key: item.commandKey, label: item.label, status: receipt!.originalStatus }]);
        setUnknownTick(tick => tick + 1);
        setRetry(null); setConfirm(null); setInjectOpen(false);
        await load();
      }
      return receipt;
    } catch (cause) {
      const error = displayAdminError(cause);
      // 结案失败由结案框自己说，不覆盖这一行上次查询的结果。
      if (!evidence) setInvestigationResults(current => ({ ...current, [item.commandKey]: { error } }));
      throw cause;
    }
  };
  const verifyPending = async (item: PendingItem) => {
    try { if (fundCommandSettled(await checkInvestigation(item))) return; }
    catch { /* 查询失败已写到原记录，保留原命令。 */ }
    refresh();
  };

  const crossLink = (href: string, label: string): CrossLink => ({
    href,
    label,
    reachable: reach(href),
  });

  const exportBlocked = (kind: ExportKind) => (unknownCommands.exports.some((record) => record.exportKind === kind)
    ? "上次导出结果未知，先到页面上方查询原操作" : kind === "reconciliation" ? reserveBlocked : dataBlocked);
  const mainFailed = canReadMain && !main && !loading;
  // 读取失败只在页签上方写一条，带重试（ST-35）。
  const mainState = loading && !main ? <BlockState state="loading" title="正在加载资金数据…" /> : null;
  const waterFailure = main && (main.waterReadingsMismatch || waterReadError) ? {
    reason: waterReadError || "到期和储备的读数对不上",
    retrying: loading,
    onRetry: () => void load({ waterOnly: true }),
    readingsUnavailable: Boolean(waterReadError),
  } : undefined;
  const tier = main && !waterFailure ? d3WaterTier(main) : undefined;
  const fundAlarm = tier === "DANGER" || tier === "WARNING";
  const fundConclusion = main && !waterFailure ? <FundConclusion main={main} emergencyLink={crossLink("/emergency/kill-switch", "去紧急停用开关 →")} withdrawalsLink={crossLink("/finance/withdrawals", "去提现审核 →")} /> : null;

  const asOf = waterReadError ? undefined : main?.reserve.asOf;
  const header = (
    <PageHeader
      pageId="D3"
      title="资金储备与应付款"
      summary="看平台的钱够不够付，要不要补储备。"
      meta={tab ? (
        <span className="rd-toolbar">
          {asOf && <span>{`数据时间 ${businessClock(parseBusinessTime(asOf))}（${businessZone().label}）`}<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span>}
          <Button variant="ghost" size="sm" loading={loading} icon={<RefreshCw size={14} aria-hidden />} onClick={refresh}>刷新</Button>
        </span>
      ) : undefined}
      readOnly={canInject || canConfig || canExportLiabilities || canExportReconciliation || !tab ? undefined : `你只能查看；修改需要「${permName("finance_d3_injection_create")}」等权限`}
      actions={(
        <>
          {/* 依赖储备的操作被配对读取失败挡住时，原因常显在按钮旁（OP-126），不只放在按钮提示里。 */}
          {waterReadError && !dataBlocked && (canExportReconciliation || canInject) && <span className="rd-toolbar-note">储备和到期刷新失败，重读成功后才能操作</span>}
          {canExportReconciliation && <Button icon={<Download size={14} aria-hidden />} disabledReason={exportBlocked("reconciliation")} onClick={() => exportCsv("reconciliation")}>导出对账 CSV</Button>}
          {canInject && <Button variant={tier && tier !== "NORMAL" ? "primary" : "secondary"} disabledReason={reserveBlocked} onClick={() => setInjectOpen(true)}>登记储备注入</Button>}
        </>
      )}
    />
  );

  if (!tab) {
    return (
      <RdPage>
        {header}
        <BlockState state="denied" title="无权限访问" detail="这个账号没有这页内容的读取权限，需要时联系超级管理员。" />
      </RdPage>
    );
  }

  const forecastRecord = unknownCommands.forecast;
  const savedForecast = forecastRecord && JSON.parse(forecastRecord.inputFingerprint) as { draft: ForecastValues; expectedVersion: number; reason: string; operator: string; ownerAdminId?: number; commandOrigin?: FundCommandOrigin };
  const originalOwner = (record: { ownerAdminId?: number; operator?: string }) => record.ownerAdminId === undefined
    ? record.operator === OPERATOR() : record.ownerAdminId === session?.adminId;
  const savedChanges = savedForecast && baseValues
    ? forecastDiffRows(baseValues, savedForecast.draft).filter((row) => row.before !== row.after).map((row) => ({ key: row.key, label: row.label, value: <Change from={row.before} to={row.after} /> }))
    : [];
  const pendingItems: PendingItem[] = [
    ...unknownCommands.injections.map((record): PendingItem => ({
      investigationRecord: record,
      label: `登记储备注入 ${money(Number(record.amount))}`,
      commandKey: record.commandKey,
      record,
      title: "可能已经入账",
      body: <>{money(Number(record.amount))}，凭证号 {record.voucherNo}。</>,
      hint: "按原操作重试不会重复登记。",
      expiresAt: record.expiresAt,
      allowed: canInject,
      readScope: "reserve",
      auditHref: `/platform/audit?domain=D&object=${encodeURIComponent(record.voucherNo)}`,
      retryTitle: "按原操作重试储备注入",
      retryEffect: "立即生效",
      rows: [
        { key: "amount", label: "金额", value: amountText(Number(record.amount)), lead: true, unit: "USDT" },
        { key: "voucher", label: "凭证号", value: record.voucherNo },
        { key: "reason", label: "理由", value: record.reason },
      ],
      stored: () => pendingKeys.isDurablyStored(record.fingerprint, record.commandKey),
      resend: () => submitInjection(record.amount, record.voucherNo, record.reason, record.operator, record.commandKey),
      forget: () => pendingKeys.forget(record.fingerprint, record.commandKey),
    })),
    ...(forecastRecord && savedForecast ? [{
      investigationRecord: { ...forecastRecord, commandOrigin: savedForecast.commandOrigin },
      label: "保存预测设置",
      commandKey: forecastRecord.commandKey,
      record: forecastRecord,
      title: "可能已经保存",
      hint: "按原操作重试不会重复保存。",
      expiresAt: forecastRecord.expiresAt,
      allowed: canConfig && originalOwner(savedForecast),
      readScope: "reserve" as const,
      auditHref: "/platform/audit?domain=D",
      retryTitle: "按原操作重试保存预测设置",
      retryEffect: effectiveText(),
      rows: [
        { key: "version", label: "基于版本", value: `v${savedForecast.expectedVersion}` },
        ...(savedChanges.length ? savedChanges : [{ key: "changes", label: "这次改动", value: baseValues ? "和现在的设置一样，可能已经保存" : "现在的设置没读到，比不出改动" }]),
        { key: "reason", label: "理由", value: savedForecast.reason },
      ],
      stored: () => forecastCommand.isDurablyStored(FORECAST_SLOT, forecastRecord.inputFingerprint, forecastRecord.commandKey),
      resend: () => submitForecast(savedForecast.draft, savedForecast.expectedVersion, savedForecast.reason, savedForecast.operator, forecastRecord.commandKey, forecastRecord.inputFingerprint, true),
      forget: () => forecastCommand.forget(FORECAST_SLOT, forecastRecord.commandKey),
    }] : []),
    ...unknownCommands.exports.map((record): PendingItem => ({
      investigationRecord: record,
      label: `导出${EXPORT_LABEL[record.exportKind]}`,
      commandKey: record.commandKey,
      record,
      title: "导出任务可能已经生成",
      hint: "文件可能没有下载下来；按原操作重试不会多记一次。",
      expiresAt: record.expiresAt,
      allowed: (record.exportKind === "liabilities" ? canExportLiabilities : canExportReconciliation) && originalOwner(record),
      readScope: record.exportKind === "reconciliation" ? "reserve" : "liabilities",
      auditHref: "/platform/audit?domain=D",
      retryTitle: "按原操作重试导出",
      retryEffect: "立即生效",
      rows: [
        { key: "kind", label: "内容", value: EXPORT_LABEL[record.exportKind] },
        { key: "reason", label: "理由", value: record.reason },
      ],
      stored: () => pendingKeys.isDurablyStored(record.fingerprint, record.commandKey),
      resend: () => submitExport(record.exportKind, record.reason, record.operator, record.commandKey),
      forget: () => pendingKeys.forget(record.fingerprint, record.commandKey),
    })),
  ];
  return (
    <RdPage>
      {header}
      {main?.liabilities.totalUsdt === null && <Notice tone="warn">UVT 没有有效价格，应付款总额暂时无法估值；导出的 CSV 里这些金额和占比留空并标明无法估值，不能当完整总额用。</Notice>}
      {fundAlarm && fundConclusion}
      {mainFailed && (
        <Notice tone="warn" title="资金状态：暂时无法判断" action={<Button size="sm" onClick={reloadAll}>重试</Button>}>
          加载失败，已暂停显示旧数据。{mainError || "数据不完整。"}
        </Notice>
      )}
      <FundRecoveryPanel settled={settled} onDismissSettled={key => setSettled(current => current.filter(entry => entry.key !== key))}
        link={reach("/platform/audit", "platform_a2_read") && <Link className="rd-link" href="/platform/audit?domain=D">到操作记录与审批核对</Link>}
        rows={pendingItems.map((item) => {
          const expired = item.expiresAt <= Date.now();
          // 查到记为失败时，「可能已经入账」这类猜测不再写。
          const outcome = investigationResults[item.commandKey];
          const found = outcome && "receipt" in outcome ? outcome.receipt?.originalStatus : undefined;
          return { key: item.commandKey, title: item.label, record: item.investigationRecord, outcome: investigationResults[item.commandKey], createdAt: item.investigationRecord.createdAt, expired, canRetry: !expired && item.allowed,
            actions: <>
              <FundCheckButtons record={item.investigationRecord} outcome={investigationResults[item.commandKey]} expired={expired} onCheck={() => void verifyPending(item)} onClose={() => setClosing(item)} />
              <Button size="sm" disabledReason={expired ? RETRY_EXPIRED : item.allowed ? pendingReadsBlocked(item) : RETRY_NO_PERMISSION} onClick={() => setRetry(item)}>按原操作重试</Button>
              {item.allowed && retryRejected.includes(item.commandKey) && <Button size="sm" onClick={() => setReleasing(item)}>核实后解除</Button>}
            </>,
            detail: <>
              <p>{found === "FAILED" ? "" : `${item.title}。`}{item.body}{expired ? "" : item.hint}</p>
              {pendingNotes[item.commandKey] && <p><KeepText text={pendingNotes[item.commandKey]} /></p>}
              <Fold inset title="原操作完整内容" summary="操作编号、完整内容和提交时间">
                <p className="rd-note d3-raw" data-mono>操作编号 {item.commandKey}</p>
                <pre className="rd-note d3-raw">{JSON.stringify(item.record, null, 2)}</pre>
                <Button variant="ghost" size="sm" onClick={() => void navigator.clipboard.writeText(JSON.stringify(item.record, null, 2)).then(() => toast("已复制原操作记录", "success"), () => toast("复制失败，请手动选择原操作记录", "error"))}>复制原操作记录</Button>
              </Fold>
            </> };
        })} />
      <PageTabs
        ids={tabIds}
        label="资金储备内容"
        value={tab}
        onChange={selectTab}
        items={visibleTabs.map((item) => ({ ...item, count: item.value === "settings" && main?.config.pendingConfig ? 1 : undefined }))}
      />
      <div {...tabIds.panel(tab)} className="rd-tab-pane">
      {tab === "overview" && (main
        ? (
          <>
            {!fundAlarm && fundConclusion}
            <OverviewTab main={main} waterFailure={waterFailure} links={[crossLink("/overview/dual-ledger", "资金与应付款总览（看覆盖率和告警）"), crossLink("/overview/risk-radar", "风险提醒")]} />
          </>
        )
        : (
          <>
            {loading && <Conclusion state="unknown">资金状态：正在加载</Conclusion>}
            {mainState}
          </>
        ))}
      {tab === "due" && (
        <DueTab
          main={main}
          mainState={mainState}
          waterFailure={waterFailure}
          windowValue={maturityWindow}
          onWindow={selectMaturity}
          maturity={maturityWindow === "7d" ? { data: waterReadError ? null : main?.maturity7 ?? null, loading, error: waterReadError || mainError } : maturity30}
          exposure={exposure}
          onExposureRetry={() => void loadExposure()}
          onMaturityRetry={maturityWindow === "7d" && waterFailure ? waterFailure.onRetry : () => void loadMaturity30()}
          canReadExposure={canReadExposure}
          canExport={canExportLiabilities}
          exportBlocked={exportBlocked("liabilities")}
          onExport={() => exportCsv("liabilities")}
          selected={selectedCategory}
          onSelect={setSelectedCategory}
        />
      )}
      {tab === "flow" && <FlowTab history={history} />}
      {tab === "settings" && (
        <SettingsTab
          main={main}
          draft={draft}
          mainState={mainState}
          canConfig={canConfig}
          dirty={dirty}
          lockedNote={forecastRecord ? "上次保存结果未知，先在页面上方核对。核对完之前这里只能查看。" : undefined}
          busyReason={reserveBlocked ?? (draft?.forecastWindow === "90d" ? FORECAST_90D_BLOCK : dirty ? undefined : "还没有修改")}
          saving={previewLoading}
          note={configNote}
          impact={currentPreview && <ForecastConfigImpact surface preview={currentPreview} categoryLabel={categoryText} />}
          onChange={setDraft}
          onDiscard={() => { if (baseValues) setDraft(baseValues); }}
          onSave={() => void saveConfig()}
        />
      )}
      </div>

      <Drawer
        open={injectOpen}
        onClose={() => setInjectOpen(false)}
        title="登记储备注入"
        explain="须填写到账凭证号"
        icon={Landmark}
        tone="role-1"
        footer={<Decision explain="凭证号重复时不会登记。下一步核对金额和凭证，再写理由。" others={<Button variant="ghost" onClick={() => setInjectOpen(false)}>取消</Button>} primary={<Button variant="primary" disabledReason={reserveBlocked ?? ([amountIssue, voucherIssue].filter(Boolean).join("；") || undefined)} onBlockedClick={() => setInjectShown({ amount: true, voucher: true })} onClick={saveInjection}>下一步：确认</Button>} />}
      >
        <p className="rd-note">这里只登记已经到账的资金，不会转账。</p>
        {/* 可用储备归零时看不出锁定本金缺口，不从归零的余额预估（DT-10）。 */}
        {main && (
          <Facts>
            <Fact k="现在可用储备">{waterReadError ? "—" : money(main.reserve.reserveTotalUsdt)}</Fact>
            {!amountIssue && <Fact k="登记后可用储备">{waterReadError ? "—" : main.reserve.reserveTotalUsdt > 0 ? money(main.reserve.reserveTotalUsdt + Number(injectAmount)) : "以刷新结果为准"}</Fact>}
          </Facts>
        )}
        <Field label="注入金额" required explain="最多两位小数。" error={injectShown.amount ? amountIssue : undefined}>
          {(control) => (
            <span className="rd-number d3-amount">
              <Input {...control} value={amount} onChange={(event) => setAmount(event.target.value)} onBlur={() => setInjectShown((current) => ({ ...current, amount: true }))} inputMode="decimal" aria-label="注入金额（USDT，最多两位小数）" />
              <span className="rd-number-unit">USDT</span>
            </span>
          )}
        </Field>
        <Field label="凭证类型" required explain="到账凭证是链上交易还是银行流水。会写进理由，不进凭证号。">
          <Select aria-label="凭证类型" value={voucherType} options={VOUCHER_TYPES} onChange={setVoucherType} />
        </Field>
        <Field label="凭证号" required explain={"链上到账填交易哈希，银行到账填流水号；至少 6\u00a0位，须能查到。"} error={injectShown.voucher ? voucherIssue : undefined}>
          {(control) => (
            <div className="rd-reason-box">
              <Input {...control} className="rd-input-counted" maxLength={96} value={voucherNo} onChange={(event) => setVoucherNo(event.target.value)} onBlur={() => setInjectShown((current) => ({ ...current, voucher: true }))} placeholder="不能重复" aria-label="凭证号（必填，不能重复）" />
              <span className="rd-reason-count">{injectVoucher.length}/96</span>
            </div>
          )}
        </Field>
      </Drawer>

      {confirm && (
        <OperationConfirmModal
          key={`${confirm.action}:${confirm.revision ?? 0}`}
          action={confirm.action}
          title={confirm.title}
          detail={confirm.detail}
          briefKind={confirm.briefKind}
          statedBrief={confirm.statedBrief}
          facts={confirm.facts}
          effect={confirm.effect ? <><StatusTag tone="progress" filled>{confirm.effect}</StatusTag>{confirm.irreversible && <IrreversibleTag />}</> : undefined}
          confirmLabel={confirm.confirmLabel}
          confirmTone={confirm.confirmTone}
          blockedReason={(confirm.needsReserveData ? reserveBlocked : undefined) ?? confirm.blocked}
          returnFocus={confirm.returnFocus}
          reasonMin={8}
          reasonMax={confirm.reasonMax ?? 200}
          onClose={() => { confirm.onDismiss?.(); setConfirm(null); }}
          onConfirm={async (reason) => {
            await confirm.run(reason);
            setConfirm(null);
          }}
        />
      )}

      {retry && (
        <Modal
          title={retry.retryTitle}
          icon={ShieldCheck}
          sub={<StatusTag tone="progress" filled>{retry.retryEffect}</StatusTag>}
          busy={retrying}
          onClose={() => setRetry(null)}
          footer={<><Button disabled={retrying} onClick={() => setRetry(null)}>取消</Button><Button variant="primary" disabledReason={pendingReadsBlocked(retry)} loading={retrying} loadingText="提交中…" onClick={() => void runRetry()}>按原操作重试</Button></>}
        >
          <div className="rd-stack">
            <Facts>{retry.rows.map((row) => <Fact key={row.key} k={row.label} lead={row.lead} tone={row.lead ? "role-1" : undefined} unit={row.unit}>{row.value}</Fact>)}</Facts>
            <p className="rd-note">按原内容和理由重发，不会重复执行。</p>
          </div>
        </Modal>
      )}

      {releasing && <ReleaseModal label={releasing.title} onCancel={() => setReleasing(null)} onConfirm={() => releasePending(releasing)} explain="重试被拒说明不了原操作的结果，先到操作记录确认。解除后原操作不再重试。" />}

      {closing && <FundClosureModal label={closing.label} createdAt={closing.investigationRecord.createdAt} offer={eCommandClosureOffer(investigationResults[closing.commandKey], isRetryExpired(closing.investigationRecord))} facts={closing.rows.filter(row => row.key !== "reason").map(row => <Fact key={row.key} k={row.label}>{row.value}{row.unit ? ` ${row.unit}` : ""}</Fact>)}
        onClose={() => setClosing(null)} onSubmit={async evidence => { await checkInvestigation(closing, evidence); setClosing(null); }} />}

      <LeaveDialog guard={leave} saveLabel="保存预测设置" saveBlocked={loading ? "正在刷新，稍等" : previewLoading ? "正在核对影响，稍等" : draft?.forecastWindow === "90d" ? FORECAST_90D_BLOCK : undefined} onSave={(saved) => void saveConfig(saved)} />

      {toastNode}
    </RdPage>
  );
}
