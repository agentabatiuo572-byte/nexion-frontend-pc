"use client";

/**
 * D8 通道管理（配置页 PG-46，三个页内页签 PG-31）：银行卡和 USDT 的充值、提现、订单付款通道集中在一页。
 * 这一版只搭界面：搬来的设置用原页面现有的读取函数（D7 loadPayoutVndConfig、D5 fetchD5WithdrawalParams、
 * D1 fetchD1TopupOverview / loadD1VietQrOverview、Cregis /cregis/deposit-policy）。还没有读取的数据在 readPendingSources
 * 一处返回「未提供」（// D8-E:），各状态的界面已按这些字段画好；写入口只摆位置（// D8-dlg:）。读不到来源的值写「未提供」，不写成关闭。
 */
import "./d8-channels.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDownToLine, ArrowUpFromLine, CircleHelp, PowerOff, Coins, CreditCard, Grid2x2, Landmark, Link2, Power, RefreshCw, ShieldAlert, ShoppingCart } from "lucide-react";
import {
  BlockState, Button, Change, ConfigList, DiffList, ConfigRow, Explain, Fact, Facts, Fold, IconTile, Notice, PageHeader, PageTabs, Panel, SectionNav, StatusTag,
  Table, Td, Th, useSectionNav, useTabIds, type SectionNavItem, type StateTone,
} from "@/app/components/rd";
import { fetchD1TopupOverview, fetchD5WithdrawalParams, financeAdminRequest, loadD1VietQrOverview, d1PendingObjectReason, updateD1TopupChannelEnabled, updateD1VietQrConfig, type D5Params } from "@/lib/admin/d-client";
import { loadPayoutVndConfig } from "@/lib/admin/payout-vnd-client";
import { derivePayoutVndRates, vndText, type PayoutVndConfig } from "@/lib/admin/payout-vnd-contract";
import { parseDepositPolicy, type DepositPolicy } from "@/lib/admin/cregis-deposit-policy";
import { PAYOUT_VND_HELP } from "@/lib/admin/config-help/d7-payout-vnd";
import { D5_NETWORK_BLOCK_REASON, D5_NETWORK_BLOCK_UNKNOWN, D5_PARAM_HELP } from "@/lib/admin/config-help/d5-withdrawal";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { businessClock, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { useReach } from "@/lib/nav/use-reach";
import { fetchPurchasePaymentPolicy, pendingPurchasePayments, updatePurchasePaymentPolicy } from "@/lib/admin/purchase-payment-client";
import { validPurchaseChannel, type PurchasePaymentChannel, type PurchasePaymentMethod, type PurchasePaymentPolicy } from "@/lib/admin/purchase-payment-contract";
import { FundRecoveryPanel, type FundRecoveryRow } from "../fund-command-check";
import { usdt, withD1Recovery, writeParams } from "./d1-shared";
import type { DCtx } from "./types";

type Tab = "overview" | "bank" | "usdt";
type GroupId = "bank-topup" | "bank-withdraw" | "bank-order" | "usdt-switches" | "usdt-deposit" | "usdt-withdraw" | "usdt-order";
type Src<T> = { state: "loading" } | { state: "noperm" } | { state: "failed"; error: string } | { state: "ready"; data: T };
type Net = "BEP20" | "ERC20" | "TRC20";
type Sw = "on" | "off";
/** 开关显示值：紧急停用、风控暂停时和开关原值分开读（方案 2.1、412）。 */
type Shown = Sw | "killed" | "onPaused" | "riskOff" | "na";

interface PendingReview { id: string; obj: string; from: string; to: string; by: string; mine: boolean; at: string; reason: string }
interface CregisSwitches {
  dep: Record<Net, Sw>; payout: Sw; addr: Sw; credit: Sw;
  /** Cregis 读到的每条网实际开放情况（depositAvailable/addressAvailable 的说明句）。 */
  avail: Record<Net, string>;
  kill: { restored: readonly (Net | "payout")[] } | null;
  risk: { why: string } | null;
  pending: readonly PendingReview[];
}
/** orderReady：总览 bankOrder 的就绪结论。收款服务（AllPay 或 HDPay，按部署配置）未就绪是 provider，越南盾牌价读不到（FX_QUOTE_UNAVAILABLE）是 fx，读不到是 failed。 */
interface BankSwitches { topupReady: boolean; withdraw: Sw; order: Sw; orderReady: "ready" | "provider" | "fx" | "failed"; withdrawPending: { id: string; by: string; at: string } | null }
/** receivingProvider：银行卡收款服务商（充值和订单付款共用，按部署配置）。// D8-E: B222 总览读接口 deployment 里返回 HDPAY 或 ALLPAY。 */
interface Deployment { j1: Sw; cregisMode: string; orderRoute: Sw; purchaseRoute: Sw; publicPayout: Sw; hdPayMode: string; receivingProvider: "HDPAY" | "ALLPAY" }
interface LogRow { at: string; what: string; why: string; who: string; tone: StateTone; status: string }
interface PendingSources {
  cregis: CregisSwitches | null; bank: BankSwitches | null; deployment: Deployment | null;
  logs: Record<"bank" | "usdt", readonly LogRow[]> | null; recovery: readonly FundRecoveryRow[];
}

// D8-E: 这些来源还没有读取：Cregis 开关、紧急停用、风控暂停和页内复核单（cregis-status.tsx 内联读取），
// B205、B206 开关和银行卡充值就绪（GET /finance/channels/overview），
// 部署镜像和 J1（同一总览接口的 j1、deployment），修改记录（审计和提案），D7 结果未知（d7-payout-vnd 的本地记录和处理函数）。
// 接线后在这里返回读到的值；界面已按字段画好。
function readPendingSources(): PendingSources {
  return { cregis: null, bank: null, deployment: null, logs: null, recovery: [] };
}

const NETS: readonly Net[] = ["BEP20", "ERC20", "TRC20"];
const TABS: readonly Tab[] = ["overview", "bank", "usdt"];
const TAB_NAME: Record<Tab, string> = { overview: "总览", bank: "银行卡", usdt: "USDT" };
const GROUPS: readonly { id: GroupId; label: string; tab: Exclude<Tab, "overview"> }[] = [
  { id: "bank-topup", label: "银行卡 · 充值", tab: "bank" },
  { id: "bank-withdraw", label: "银行卡 · 提现", tab: "bank" },
  { id: "bank-order", label: "银行卡 · 订单付款", tab: "bank" },
  { id: "usdt-switches", label: "USDT · 收款与出款开关", tab: "usdt" },
  { id: "usdt-deposit", label: "USDT · 充值规则", tab: "usdt" },
  { id: "usdt-withdraw", label: "USDT · 提现", tab: "usdt" },
  { id: "usdt-order", label: "USDT · 订单付款", tab: "usdt" },
];
const tabOfSection = (id: string | null): Tab | null => !id ? null : GROUPS.find((group) => group.id === id)?.tab ?? (id === "usdt-kill" ? "usdt" : null);
const sectionHref = (id: string) => "?tab=" + (tabOfSection(id) ?? "overview") + "&section=" + id;

const NA = "未提供";
const NA_TIP = "系统暂未提供这一格的结论，不代表关闭。";
const NA_SWITCH = "系统暂未提供这个开关，不代表关闭。";
const FOLLOW_TIP = "跟随 USDT 充值：普通订单和三类购买都先充值再用余额付，开不开看这条网的 USDT 充值。";
const num = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 6 });
const pct = (value: number) => num(value) + "%";
/** 后端给的费率是十进制字符串（如 "0.00"）：去掉末尾的 0，不舍入（TX-20）。 */
const ratePct = (value: string) => (value.includes(".") ? value.replace(/\.?0+$/, "") : value) + "%";
const amount = (value: number | string) => usdt(value) + " USDT";
const netKey = (net: Net) => net.toLowerCase() as "bep20" | "erc20" | "trc20";
const PAY_METHOD: Record<Net, PurchasePaymentMethod> = { BEP20: "CREGIS_USDT_BSC", ERC20: "CREGIS_USDT_ERC20", TRC20: "CREGIS_USDT_TRC20" };

function useSource<T>(allowed: boolean, read: () => Promise<T>, tick: number): [Src<T>, () => void] {
  const [src, setSrc] = useState<Src<T>>({ state: allowed ? "loading" : "noperm" });
  const [own, setOwn] = useState(0);
  useEffect(() => {
    if (!allowed) { setSrc({ state: "noperm" }); return; }
    let live = true;
    setSrc((current) => current.state === "ready" ? current : { state: "loading" });
    read().then((data) => { if (live) setSrc({ state: "ready", data }); }, (error: unknown) => { if (live) setSrc({ state: "failed", error: displayAdminReadError(error) }); });
    return () => { live = false; };
    // read 每次渲染都是新函数；按权限、整页刷新和本块重试重读。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, tick, own]);
  return [src, useCallback(() => setOwn((value) => value + 1), [])];
}

function ShownTag({ value }: { value: Shown }) {
  switch (value) {
    case "on": return <StatusTag tone="ok">开</StatusTag>;
    case "off": return <StatusTag tone="neutral" icon={PowerOff}>关</StatusTag>;
    case "killed": return <StatusTag tone="danger">关 · 已紧急停用</StatusTag>;
    case "onPaused": return <StatusTag tone="warn">开 · 全局暂停</StatusTag>;
    case "riskOff": return <StatusTag tone="danger">关 · 风控暂停</StatusTag>;
    default: return <StatusTag tone="neutral" icon={CircleHelp}>{NA}</StatusTag>;
  }
}

/** 紧停条里只写开或关（停用的原因写在条上）。 */
function KillItemTag({ value }: { value: Shown }) {
  if (value === "killed" || value === "riskOff") return <StatusTag tone="danger">关</StatusTag>;
  if (value === "onPaused") return <StatusTag tone="warn">开</StatusTag>;
  return <ShownTag value={value} />;
}

function SourceValue<T>({ src, children }: { src: Src<T>; children: (data: T) => ReactNode }) {
  if (src.state === "ready") return <>{children(src.data)}</>;
  if (src.state === "loading") return <span className="d8-weak">正在加载…</span>;
  if (src.state === "failed") return <StatusTag tone="danger">加载失败</StatusTag>;
  return <span className="d8-weak">· 无权限</span>;
}

/** 行上的写入口：只摆位置和样子，打开哪个框由下一项接。 */
function RowAction({ label, variant = "secondary", size = "sm", disabledReason, onClick }: { label: string; variant?: "primary" | "secondary" | "danger-outline"; size?: "sm" | "md"; disabledReason?: string; onClick?: () => void }) {
  // 没传 onClick 的入口还没接框（// D8-E: 见各行注释）。
  return <Button size={size} variant={variant} disabledReason={disabledReason} onClick={onClick}>{label}</Button>;
}

interface Cell { tone: StateTone; label: string; sub?: string; group: string; tip?: string; noperm?: boolean; flip?: boolean }

function OverviewCell({ cell, onJump }: { cell: Cell; onJump: (id: string) => void }) {
  if (cell.noperm) return <span className="d8-weak">· 无权限</span>;
  const tag = <StatusTag tone={cell.tone} icon={cell.label === NA ? CircleHelp : undefined}>{cell.label}</StatusTag>;
  const second = cell.flip ? tag : cell.sub;
  return (
    <span className="d8-cell">
      <Link className="d8-cell-link" href={sectionHref(cell.group)} scroll={false} onClick={() => onJump(cell.group)}>
        <span className="d8-cell-main">{cell.flip ? cell.sub : tag}</span>
        {second && <span className="d8-cell-sub">{second}</span>}
      </Link>
      {cell.tip && <Explain label="这一格的说明" content={cell.tip} side="bottom" align="start" />}
    </span>
  );
}

export function D8Channels({ ctx }: { ctx: DCtx }) {
  const session = useAdminAuth((state) => state.session);
  const authorities = useMemo(() => session?.authorities ?? [], [session]);
  const can = useCallback((authority: string) => authorities.includes(authority), [authorities]);
  const reach = useReach();
  const d1 = can("finance_d1_read"), d5 = can("finance_d5_read"), d7 = can("finance_d7_read");
  const [tick, setTick] = useState(0);
  const [readAt, setReadAt] = useState(() => businessClock(Date.now()));

  const [d7Src, retryD7] = useSource<PayoutVndConfig>(d7, loadPayoutVndConfig, tick);
  const [d5Src, retryD5] = useSource<D5Params>(d5, fetchD5WithdrawalParams, tick);
  const [topupSrc] = useSource(d1, fetchD1TopupOverview, tick);
  const [vietQrSrc] = useSource(d1, () => loadD1VietQrOverview("inflight"), tick);
  const [policySrc, retryPolicy] = useSource<DepositPolicy>(d1, async () => parseDepositPolicy(await financeAdminRequest<unknown>("/cregis/deposit-policy")), tick);
  const [purchaseSrc] = useSource<PurchasePaymentPolicy>(d1, fetchPurchasePaymentPolicy, tick);
  const { cregis, bank, deployment, logs, recovery } = readPendingSources();

  // 页签跟着地址栏走：总览格和提示里的链接只改 ?tab= 和 ?section=（PG-31、PG-33）。
  const search = useSearchParams();
  const tabs = TABS.filter((value) => value === "overview" ? (d1 || d5 || d7) : value === "bank" ? (d1 || d7) : (d1 || d5));
  const askedTab = search.get("tab");
  const asked = (TABS as readonly string[]).includes(askedTab ?? "") ? askedTab as Tab : tabOfSection(search.get("section")) ?? "overview";
  const current: Tab = tabs.includes(asked) ? asked : tabs[0] ?? "overview";
  const select = (next: Tab) => writeParams({ tab: next, section: null });
  // 页内链接（总览格、提示、「去调整 →」、紧停条）改了 ?section= 之后滚到那一块；SectionNav 只在打开时按地址定位一次。
  const [jump, setJump] = useState<string | null>(() => search.get("section"));
  useEffect(() => {
    if (!jump) return;
    const target = document.getElementById("section-" + jump);
    if (!target) return;
    target.scrollIntoView({ block: "start" });
    setJump(null);
  }, [jump, current]);
  const jumpLink = (id: string, label: string) => <Link className="rd-link" href={sectionHref(id)} scroll={false} onClick={() => setJump(id)}>{label}</Link>;
  const tabIds = useTabIds();
  const refresh = () => { setTick((value) => value + 1); setReadAt(businessClock(Date.now())); };

  // ---------- 搬来的写入口：框照 D1 原框（d1-recon.tsx toggleChannel、editPerTxLimit），请求用同一个 d-client 函数、同一组参数 ----------
  const operator = session?.operator || session?.username || "";
  const [busy, setBusy] = useState(false);
  const busyReason = busy ? "正在提交" : undefined;
  // 上次结果未知的对象先核对再改，和 D1 原入口同一判断（OP-126）。// D8-E: D8 自己的恢复面板接上后改成「先在本页上方核对」。
  const d1Locked = (path: string) => busyReason ?? (d1PendingObjectReason(path) ? "这项上次的操作结果还没确认，先到「充值与收款对账」上方核对" : undefined);
  const feeLocked = busyReason ?? (session?.adminId != null && pendingPurchasePayments(session.adminId).some((row) => row.scope === "policy") ? "上次保存结果未知，先到「充值与收款对账 › 订单付款」上方核对" : undefined);
  // 结果未知时框冻结；原命令记在 d-client 的 D1 待确认存储里（和 D1 页同一份），D1 页上方照常列出恢复入口。
  // D8-E: D8 页上方的恢复面板（查询原操作、按原操作重试）由下一阶段接，接上后这里的 findItem 返回那一条。
  const openD1Confirm = withD1Recovery(ctx.openActionConfirm, () => undefined);
  const writeD1 = async (task: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await task();
      ctx.toast(ok, "success");
    } finally {
      setBusy(false);
      refresh();
    }
  };
  /** D8-10：关闭、开启银行卡充值（写操作合同 1）。action 沿用 D1 记进操作记录的名字。 */
  const openTopupToggle = (channel: { code: string; enabled: boolean }) => {
    const stopping = channel.enabled;
    openD1Confirm({ briefKind: "record",
      action: `${stopping ? "停用" : "启用"}充值渠道 · 银行卡支付`,
      title: stopping ? "关闭银行卡充值" : "开启银行卡充值",
      confirmLabel: stopping ? "确认关闭" : "确认开启",
      reasonMin: 8, reasonMax: 200,
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      facts: <Facts><Fact k="通道">银行卡充值</Fact><Fact k="状态"><Change from={stopping ? "开" : "关"} to={stopping ? "关" : "开"} /></Fact></Facts>,
      detail: "只影响之后的新交易。",
      completionCopy: stopping ? "App 充值页不再显示银行卡支付。已在付款的不受影响，订单付款也不受影响。" : "App 充值页重新显示银行卡支付，只影响新充值。",
      run: (reason) => writeD1(() => updateD1TopupChannelEnabled(channel.code, !channel.enabled, channel.enabled, reason, operator), stopping ? "银行卡充值已关闭" : "银行卡充值已开启"),
    });
  };
  /**
   * D8-17、D8-26：一种付款方式的付款费用（写操作合同 3）。请求和 D1 付款手续费只改这一行时相同：
   * 行按读到的对象展开再改值（键的顺序不变），银行卡网络费固定 "0"，USDT 行的最低充值金额是 ⑤ 的只读镜像。
   */
  const openFeeEdit = (policy: PurchasePaymentPolicy, current: PurchasePaymentChannel) => {
    const owner = session?.adminId;
    if (owner == null) return;
    const bank = current.paymentMethod === "HDPAY_BANK";
    const third = bank ? "minTopupPrincipal" as const : "networkConfirmFeeUsdt" as const;
    const label = { channelFeeRatePct: "手续费比例", channelFeeFixed: "每笔固定费", minTopupPrincipal: "最低充值金额", networkConfirmFeeUsdt: "网络费" };
    const unit = { channelFeeRatePct: "%", channelFeeFixed: "USDT", minTopupPrincipal: "USDT", networkConfirmFeeUsdt: "USDT" };
    const keys = ["channelFeeRatePct", "channelFeeFixed", third] as const;
    const c = policy.constraints;
    const range = (key: typeof keys[number]) => key === "channelFeeRatePct" ? c?.ratePct : key === "minTopupPrincipal" ? c?.minTopupPrincipal : c?.feeUsdt;
    const nextRow = (value: Record<string, string>) => {
      const row = { ...current, channelFeeRatePct: (value.channelFeeRatePct ?? "").trim(), channelFeeFixed: (value.channelFeeFixed ?? "").trim(),
        [third]: (value[third] ?? "").trim() };
      const { configured: _configured, ...input } = { ...row, networkConfirmFeeUsdt: bank ? "0" : row.networkConfirmFeeUsdt ?? "" };
      return input;
    };
    const shown = (raw: string | null | undefined, key: typeof keys[number]) => raw == null || raw === "" ? "未配置" : key === "channelFeeRatePct" ? ratePct(raw) : amount(raw);
    const name = bank ? "银行卡" : "USDT（" + (NETS.find((net) => PAY_METHOD[net] === current.paymentMethod) ?? "") + "）";
    openD1Confirm({ briefKind: "config",
      action: "修改付款手续费",
      title: bank ? "修改银行卡付款费用" : "修改付款手续费",
      confirmLabel: "确认保存",
      reasonMin: 10, reasonMax: 200,
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      detail: bank ? "新手续费只用于之后发起的付款，已下单的按原费用。" : "只对之后走直付的新报价有效：已取得的报价和已建的付款单按当时的费用不变；路由开着时新订单不走直付。",
      completionCopy: "新手续费只用于之后发起的付款，已下单的按原费用。只修改手续费，不会收款、退款或改动用户余额。",
      facts: (_value, business) => {
        const value = business ?? {};
        const rows = keys.map((key) => ({ key, label: label[key], before: current.configured || key === "minTopupPrincipal" ? shown(current[key], key) : "未配置", after: (value[key] ?? "").trim() ? shown(value[key], key) : shown(current[key], key) }));
        return <div className="rd-stack">
          <Facts>
            <Fact k="付款方式">{name}</Fact>
            {bank ? <Fact k="网络费">不收</Fact> : policy && <Fact k="最低充值金额">{amount(current.minTopupPrincipal)}</Fact>}
          </Facts>
          <DiffList rows={rows} restTitle="没改的项" />
        </div>;
      },
      businessForm: { kind: "multi-field",
        hint: bank ? "没配置的付款方式，付款弹窗里不显示。全部填 0 表示这种付款方式免费。" : undefined,
        requireAnyChange: (value) => keys.some((key) => (value[key] ?? "").trim() !== (current[key] ?? "")),
        fields: keys.map((key) => {
          const limit = range(key);
          return { key, label: label[key] + "（" + unit[key] + "）", inputKind: "number" as const, current: current[key] ?? "", required: true,
            min: limit ? Number(limit.min) : undefined, max: limit ? Number(limit.max) : undefined, step: key === "minTopupPrincipal" ? 1 : 0.01 };
        }) },
      run: (reason, _value, business) => {
        const input = nextRow(business ?? {});
        if (!validPurchaseChannel(input, policy.constraints)) throw new Error("费用不在允许范围内，请检查后再提交");
        return writeD1(() => updatePurchasePaymentPolicy(owner, policy.version, [input], reason), "已保存。新手续费只用于之后发起的付款，已下单的按原费用。");
      },
    });
  };
  /** D8-11：调整银行卡充值单笔上限（写操作合同 2）。银行卡支付参数整组提交，其他字段按读到的值原样带上。 */
  const openPerTxLimit = (config: Awaited<ReturnType<typeof loadD1VietQrOverview>>["config"]) => {
    const current = config.perTxLimitUsd;
    openD1Confirm({ briefKind: "config",
      action: "调整银行卡支付参数 · 单笔上限",
      title: "调整银行卡充值单笔上限",
      confirmLabel: "确认调整",
      reasonMin: 8, reasonMax: 200,
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      detail: "银行卡支付参数要整组提交，这次只改单笔上限，其他参数按读到的值原样提交。",
      completionCopy: "只对之后的新付款单生效，已下的付款单按原上限。",
      edit: { kind: "number", current: String(current), unit: "USDT", min: 100, max: 10_000, step: 1, disallowCurrent: true, hint: "100–10,000 的整数",
        preview: (value) => /^\d+$/.test(value) ? `改成 ${Number(value).toLocaleString("en-US")}：用户一笔最多充 ${Number(value).toLocaleString("en-US")} USDT。` : undefined },
      run: (reason, value) => {
        const next = Number(value);
        if (!Number.isInteger(next) || next < 100 || next > 10_000) throw new Error("单笔上限须为范围内的整数");
        const { toleranceVnd, graceMinutes, trc20Confirmations, erc20Confirmations, bep20Confirmations, rotationStrategy, version } = config;
        return writeD1(
          () => updateD1VietQrConfig({ toleranceVnd, graceMinutes, perTxLimitUsd: next, trc20Confirmations, erc20Confirmations, bep20Confirmations, rotationStrategy, version }, reason, operator),
          "单笔上限已更新",
        );
      },
    });
  };

  const manageAny = ["finance_d1_channel_manage", "finance_d1_bank_config_manage", "finance_d1_fx_manage", "finance_d5_fee_write", "finance_d5_daily_limit_write", "finance_d7_manage", "finance_d7_channel_toggle"].some(can);
  const manageCregis = can("finance_d1_channel_manage");
  const d7Data = d7Src.state === "ready" ? d7Src.data : null;
  const d5Data = d5Src.state === "ready" ? d5Src.data : null;
  // ① 的开关是 topup/overview 里 vietqr 的运营值（重构说明「读的数据」①；hdpay 只是兼容标签）。
  const vietQrChannel = topupSrc.state === "ready" ? topupSrc.data.channels.find((channel) => channel.code === "vietqr") ?? null : null;
  const topupSwitch: Sw | null = vietQrChannel ? (vietQrChannel.enabled ? "on" : "off") : null;
  const policy = policySrc.state === "ready" ? policySrc.data : null;
  const purchase = purchaseSrc.state === "ready" ? purchaseSrc.data : null;
  const payChannel = (method: PurchasePaymentMethod): PurchasePaymentChannel | null => purchase?.channels.find((row) => row.paymentMethod === method && row.configured) ?? null;
  const bankFee = payChannel("HDPAY_BANK");
  const bankFeeMissing = !!purchase && !bankFee;
  const hdpayNotReady = !!d7Data && !d7Data.providerReady;
  const j1Off = deployment?.j1 === "off" && can("emergency_j1_read");
  const bankPending = bank?.withdrawPending ?? null;
  const reviews = cregis?.pending ?? [];
  const canAudit = reach("/platform/audit", "platform_a2_read");
  // 收款服务那一行：服务商名和就绪写在一行（「AllPay · 未就绪」），不另起一行。服务商名读不到时写「未提供」，不默认写 HDPay。
  // D8-E: B222 接上后按总览读取的结果分：读取失败写「读取失败」，没有 finance_d1_read 写「· 无权限」。
  const providerValue = (ready: "ready" | "notReady" | null): ReactNode => {
    const name = deployment?.receivingProvider === "ALLPAY" ? "AllPay" : deployment?.receivingProvider === "HDPAY" ? "HDPay" : null;
    if (!name) return <StatusTag tone="neutral" icon={CircleHelp}>{NA}</StatusTag>;
    return ready === "notReady" ? <StatusTag tone="warn">{name + " · 未就绪"}</StatusTag> : ready === "ready" ? <StatusTag tone="ok">{name + " · 已就绪"}</StatusTag> : name;
  };

  // ---------- 开关显示值（紧急停用后各位分开读：restored 是已单独恢复的位；风控只关全局位）----------
  const killed = !!cregis?.kill, risk = !!cregis?.risk, globalPaused = killed || risk;
  const restored = cregis?.kill?.restored ?? [];
  const depShown = (net: Net): Shown => !cregis ? "na" : killed && !restored.includes(net) ? (net === "TRC20" ? "off" : "killed") : risk && cregis.dep[net] === "on" ? "onPaused" : cregis.dep[net];
  const payoutShown: Shown = !cregis ? "na" : killed && !restored.includes("payout") ? "killed" : cregis.payout;
  const addrShown: Shown = !cregis ? "na" : killed ? "killed" : risk ? "riskOff" : cregis.addr;
  const creditShown: Shown = !cregis ? "na" : killed ? "killed" : risk ? "riskOff" : cregis.credit;

  // USDT 提现的实际状态照 D5：networkStatus 的 network 是「USDT-BEP20」这样的写法（d5-params.tsx networkView）。
  const withdrawNet = (net: Net) => {
    if (!d5Data) return null;
    const row = d5Data.networkStatus?.find((item) => item.network === "USDT-" + net);
    const configured = row?.configured ?? d5Data.networkEnabled[netKey(net)];
    const usable = row?.state === "AVAILABLE" ? true : row?.state === "UNAVAILABLE" ? false : undefined;
    const reason = (row?.disabledReason && D5_NETWORK_BLOCK_REASON[row.disabledReason]?.text) || D5_NETWORK_BLOCK_UNKNOWN;
    return { configured, usable, reason };
  };
  const bankWithdrawWhy = [j1Off ? "提现总开关关着" : "", hdpayNotReady ? "打款服务未就绪" : ""].filter(Boolean).join("、");

  // ---------- 总览格（方案 2.2：读不到写「读取失败」，没有来源写「未提供」，都不写成关闭）----------
  const swText = (value: Sw | null) => value === null ? "开关" + NA : value === "on" ? "开关开" : "开关关";
  const rows: { name: string; cells: Cell[] }[] = [];
  {
    const noRead = (group: GroupId): Cell => ({ noperm: true, tone: "neutral", label: "", group });
    let top: Cell;
    if (!d1) top = noRead("bank-topup");
    else if (topupSrc.state === "failed") top = { tone: "danger", label: "读取失败", group: "bank-topup" };
    else if (!bank || topupSwitch === null) top = { tone: "neutral", label: NA, sub: swText(topupSwitch), group: "bank-topup", tip: NA_TIP + "收款服务是否就绪暂时读不到。" };
    else if (topupSwitch === "off") top = { tone: "warn", label: "不开放", sub: "开关关", group: "bank-topup" };
    else top = bank.topupReady ? { tone: "ok", label: "开放", sub: "开关开", group: "bank-topup" } : { tone: "warn", label: "不开放", sub: "开关开 · 收款服务未就绪", group: "bank-topup" };
    let wd: Cell;
    if (!d7) wd = noRead("bank-withdraw");
    else if (!bank) wd = { tone: "neutral", label: NA, sub: "开关" + NA + (bankWithdrawWhy ? " · " + bankWithdrawWhy : ""), group: "bank-withdraw", tip: NA_TIP };
    else if (bank.withdraw === "off") wd = { tone: "warn", label: "不开放", sub: "开关关" + (bankPending ? " · 待审批：拟开启" : ""), group: "bank-withdraw", tip: bankPending ? "另一位超级管理员批准后生效；批准前按现在的值。" : undefined };
    else wd = bankWithdrawWhy ? { tone: "warn", label: "不开放", sub: "开关开 · " + bankWithdrawWhy, group: "bank-withdraw" } : { tone: "ok", label: "开放", sub: "开关开", group: "bank-withdraw" };
    let ord: Cell;
    if (!d1) ord = noRead("bank-order");
    else if (!bank) ord = { tone: "neutral", label: NA, sub: "开关" + NA, group: "bank-order", tip: NA_TIP + "收款服务是否就绪暂时读不到。" };
    else if (bank.order === "off") ord = { tone: "warn", label: "不开放", sub: "开关关", group: "bank-order" };
    else if (!purchase) ord = { tone: "neutral", label: NA, sub: "开关开", group: "bank-order", tip: NA_TIP };
    else if (!bankFee) ord = { tone: "warn", label: "不开放", sub: "开关开 · 付款费用未配置", group: "bank-order" };
    else if (bank.orderReady === "failed") ord = { tone: "danger", label: "读取失败", sub: "开关开", group: "bank-order" };
    else if (bank.orderReady === "provider") ord = { tone: "warn", label: "不开放", sub: "开关开 · 收款服务未就绪", group: "bank-order" };
    else if (bank.orderReady === "fx") ord = { tone: "warn", label: "不开放", sub: "开关开 · 越南盾汇率不可用", group: "bank-order" };
    else ord = { tone: "ok", label: "开放", sub: "开关开", group: "bank-order" };
    rows.push({ name: "银行卡", cells: [top, wd, ord] });

    for (const net of NETS) {
      const trc = net === "TRC20";
      const shown = depShown(net);
      const raw: Sw | null = cregis ? cregis.dep[net] : null;
      let dep: Cell;
      if (!d1) dep = noRead("usdt-switches");
      else if (trc) dep = { tone: "neutral", label: "客户端未开放", sub: swText(raw), group: killed ? "usdt-kill" : "usdt-switches" };
      else if (shown === "na") dep = { tone: "neutral", label: NA, sub: swText(null), group: "usdt-switches", tip: NA_TIP };
      else if (shown === "killed") dep = { tone: "warn", label: "不开放", sub: "开关关 · 已紧急停用", group: "usdt-kill" };
      else if (shown === "onPaused") dep = { tone: "warn", label: "不开放", sub: "开关开 · 全局暂停", group: "usdt-kill" };
      else dep = shown === "on" ? { tone: "ok", label: "开放", sub: "开关开", group: "usdt-switches" } : { tone: "warn", label: "不开放", sub: "开关关", group: "usdt-switches" };
      const review = reviews.find((item) => item.obj === net + " 充值");
      if (review && !dep.noperm) { dep.sub = (dep.sub ? dep.sub + " · " : "") + "待审批：拟" + (review.to === "关" ? "关闭" : "开启"); dep.tip = "另一位管理员复核后生效；复核前按现在的值。"; }

      let wd2: Cell;
      const state = withdrawNet(net);
      if (!d5) wd2 = noRead("usdt-withdraw");
      else if (d5Src.state === "failed") wd2 = { tone: "danger", label: "读取失败", group: "usdt-withdraw" };
      else if (!state) wd2 = { tone: "neutral", label: "正在加载…", group: "usdt-withdraw" };
      else if (trc) wd2 = { tone: "neutral", label: "客户端未开放", sub: state.configured ? "开关开" : "开关关", group: "usdt-withdraw" };
      else if (!state.configured) wd2 = { tone: "warn", label: "不开放", sub: "开关关", group: "usdt-withdraw" };
      else if (state.usable === undefined) wd2 = { tone: "neutral", label: "实际状态暂未知", sub: "开关开", group: "usdt-withdraw", tip: state.reason };
      else wd2 = state.usable ? { tone: "ok", label: "开放", sub: "开关开", group: "usdt-withdraw" } : { tone: "warn", label: "不开放", sub: "开关开 · " + state.reason, group: "usdt-withdraw" };

      let ord2: Cell;
      if (!d1) ord2 = noRead("usdt-order");
      else if (!deployment) ord2 = { tone: "neutral", label: "付款路线未提供", sub: "普通订单、三类购买", group: "usdt-order", flip: true, tip: NA_TIP + "付款路线是部署设置，系统暂未提供。" };
      else if (trc) ord2 = { tone: "neutral", label: "跟随 USDT 充值 · 客户端未开放", sub: "普通订单、三类购买", group: "usdt-order", flip: true, tip: FOLLOW_TIP };
      else ord2 = { tone: dep.tone, label: "跟随 USDT 充值 · " + dep.label, sub: "普通订单、三类购买", group: "usdt-order", flip: true, tip: FOLLOW_TIP };
      rows.push({ name: "USDT · " + net, cells: [dep, wd2, ord2] });
    }
  }
  const visibleRows = rows.filter((row) => row.cells.some((cell) => !cell.noperm));

  // ---------- 分组提示（SectionNav「有异常」、页签计数）----------
  const usdtWithdrawAlert = NETS.some((net) => net !== "TRC20" && (() => { const state = withdrawNet(net); return !!state?.configured && state.usable !== true; })());
  const alerts: Record<GroupId, boolean> = {
    // 组内有待处理或异常时标出来（CP-91）：加载失败、结果未知、「开着但用户用不了」、待审批和待复核申请。共用 SectionNav 只有一个标记，不另写「待审批」。
    "bank-topup": topupSrc.state === "failed" || vietQrSrc.state === "failed" || (topupSwitch === "on" && !!bank && !bank.topupReady),
    "bank-withdraw": d7Src.state === "failed" || !!bankWithdrawWhy || recovery.length > 0 || !!bankPending,
    "bank-order": bankFeeMissing || purchaseSrc.state === "failed" || (bank?.order === "on" && bank.orderReady !== "ready"),
    "usdt-switches": globalPaused || reviews.length > 0,
    "usdt-deposit": policySrc.state === "failed",
    "usdt-withdraw": d5Src.state === "failed" || usdtWithdrawAlert,
    "usdt-order": false,
  };
  const visibleGroups = GROUPS.filter((group) => group.id === "bank-withdraw" ? d7 : group.id === "usdt-withdraw" ? d5 : d1);
  // 页签名后的数是要人处理的事：银行卡是结果未知和开启待审批，USDT 是待复核申请（图板 d8Main counts）。
  const tabCount = (value: Tab) => value === "bank" ? (d7 ? recovery.length + (bankPending ? 1 : 0) : 0) : value === "usdt" ? (d1 ? reviews.length : 0) : 0;

  // ---------- 页级提示（PG-52、OP-74：应急在前，资金其次；只指向分组，原因留在分组里）----------
  const notices: { tone: "danger" | "warn"; title: string; text?: string; href: string; goText: string; go: boolean }[] = [];
  if (globalPaused && d1) {
    const off = [...NETS.filter((net) => net !== "TRC20" && ["killed", "onPaused", "off"].includes(depShown(net))).map((net) => net + " 充值"),
      ...(payoutShown !== "on" ? ["链上出款"] : []), ...(addrShown !== "on" ? ["地址分配"] : []), ...(creditShown !== "on" ? ["自动入账"] : [])];
    notices.push({ tone: "danger", title: killed ? "USDT 已紧急停用" : "USDT 已被风控暂停", text: off.join("、") + "现在关着，恢复要逐项申请。", href: sectionHref("usdt-kill"), goText: "查看 USDT 紧急停用", go: true });
  }
  if (j1Off) notices.push({ tone: "warn", title: "提现总开关关着", text: "用户现在不能发起任何提现，银行卡和 USDT 都一样。", href: "/emergency/kill-switch", goText: "去紧急停用开关 →", go: reach("/emergency/kill-switch", "emergency_j1_read") });
  if (hdpayNotReady) notices.push({ tone: "warn", title: "HDPay 设置不可用", href: sectionHref("bank-withdraw"), goText: "查看银行卡 · 提现", go: true });
  if (d1 && bankFeeMissing) notices.push({ tone: "warn", title: "银行卡付款费用未配置", text: "没配置的付款方式，付款弹窗里不显示。", href: sectionHref("bank-order"), goText: "查看银行卡 · 订单付款", go: true });
  if (d7 && recovery.length) notices.push({ tone: "warn", title: recovery.length + " 项操作结果未知", href: sectionHref("bank-withdraw"), goText: "查看银行卡 · 提现", go: true });
  if (d7 && bankPending) notices.push({ tone: "warn", title: "开启银行卡提现待审批", href: sectionHref("bank-withdraw"), goText: "查看银行卡 · 提现", go: true });
  if (d1 && reviews.length) notices.push({ tone: "warn", title: "有 " + reviews.length + " 个开关申请待另一位管理员复核", href: sectionHref("usdt-switches"), goText: "查看待复核申请", go: true });
  const noticeLink = (item: (typeof notices)[number]) => !item.go ? null : item.href.startsWith("?") ? <Link className="rd-link" href={item.href} scroll={false} onClick={() => setJump(new URLSearchParams(item.href).get("section"))}>{item.goText}</Link> : <Link className="rd-link" href={item.href}>{item.goText}</Link>;
  const noticeBlock = notices.length === 0 ? null : notices.length === 1
    ? <Notice tone={notices[0].tone} title={notices[0].title} action={noticeLink(notices[0])}>{notices[0].text}</Notice>
    : <Notice tone={notices.some((item) => item.tone === "danger") ? "danger" : "warn"} title={"有 " + notices.length + " 件事要注意"}>
      <ul className="d8-notice-list">{notices.map((item) => <li key={item.title}><span><b>{item.title}{item.text ? "：" : ""}</b>{item.text}</span>{noticeLink(item)}</li>)}</ul>
    </Notice>;

  const fxLink = (label: string) => reach("/finance/fx-rate", "finance_d6_read") ? <Link className="rd-link" href="/finance/fx-rate">{label}</Link> : undefined;

  // ---------- 各组 ----------
  const groupBody: Record<GroupId, () => ReactNode> = {
    "bank-topup": () => (
      <Panel title="银行卡 · 充值" icon={Landmark} tone="role-2" sub="立即生效" explain="App 充值页的银行卡支付。关闭和调整单笔上限都立即生效。">
        <ConfigList label="银行卡 · 充值">
          <ConfigRow name="银行卡充值" effect="App 充值页不再显示银行卡支付。已在付款的不受影响，订单付款也不受影响。"
            value={<SourceValue src={topupSrc}>{() => <ShownTag value={topupSwitch ?? "na"} />}</SourceValue>}
            action={can("finance_d1_channel_manage") && vietQrChannel ? <RowAction label={vietQrChannel.enabled ? "关闭" : "开启"} disabledReason={d1Locked(`/topup/channels/${encodeURIComponent(vietQrChannel.code)}/enabled`)} onClick={() => openTopupToggle(vietQrChannel)} /> : undefined} />
          <ConfigRow name="收款服务" what="银行卡充值和订单付款用的收款服务商，按部署配置。" value={providerValue(bank ? (bank.topupReady ? "ready" : "notReady") : null)} />
          <ConfigRow name="单笔上限" when="只对之后的新付款单生效，已下的付款单按原上限。"
            value={<SourceValue src={vietQrSrc}>{(data) => amount(data.config.perTxLimitUsd)}</SourceValue>}
            action={can("finance_d1_bank_config_manage") && vietQrSrc.state === "ready" ? <RowAction label="调整" disabledReason={d1Locked("/vietqr/config")} onClick={() => openPerTxLimit(vietQrSrc.data.config)} /> : undefined} />
          <ConfigRow name="最低充值金额" note="在「银行卡 · 订单付款」的付款费用里设置，和 USDT 充值规则无关。"
            value={<SourceValue src={purchaseSrc}>{() => bankFee ? amount(bankFee.minTopupPrincipal) : <StatusTag tone="warn">未配置</StatusTag>}</SourceValue>}
            action={can("finance_d1_fx_manage") ? jumpLink("bank-order", "去调整 →") : undefined} />
          <ConfigRow name="买入价" what="基准价 ×（1 + 买入点差），取整到十位。在「汇率设置」修改。"
            value={<SourceValue src={d7Src}>{(data) => vndText(derivePayoutVndRates(data).buy) + " ₫/USDT"}</SourceValue>}
            action={manageAny ? fxLink("去汇率设置 →") : undefined} />
        </ConfigList>
      </Panel>
    ),
    "bank-withdraw": () => {
      const canEdit = can("finance_d7_manage");
      const canToggle = can("finance_d7_channel_toggle");
      return (
        <Panel title="银行卡 · 提现" icon={CreditCard} tone="role-2" sub={manageAny ? "关闭和收紧立即生效 · 开启和放宽要审批" : undefined}
          explain="8 项一起修改，只要有一项放宽，整组走审批。每项是什么、显示在哪，看名称旁的提示。"
          actions={canEdit && d7Data ? <RowAction label="修改参数" /> : undefined}>
          {recovery.length > 0 && <FundRecoveryPanel rows={recovery} link={canAudit ? <Link className="rd-link" href="/platform/audit">到操作记录与审批核对</Link> : undefined} />}
          {bankPending && (
            <Notice tone="warn">
              {"审批单 " + bankPending.id + " · " + bankPending.by + " · " + bankPending.at + "（北京时间）提交。"}
              <div className="d-proposal"><Facts><Fact k="银行卡提现"><Change from="关" to="开" /></Fact><Fact k="谁能批准">另一位有审批权限和银行卡提现开关权限的超级管理员</Fact></Facts></div>
              {canAudit && <Link className="rd-link" href="/platform/audit?domain=D&object=bank-withdraw">到操作记录与审批查看</Link>}
            </Notice>
          )}
          {d7Src.state === "failed" ? <BlockState state="error" title="提现参数加载失败" detail={d7Src.error} onRetry={retryD7} />
            : d7Src.state === "loading" ? <BlockState state="loading" title="正在加载…" />
              : d7Data && <>
                <ConfigList label="银行卡 · 提现">
                  <ConfigRow name="银行卡提现" effect="关闭立即生效；开启要另一位超级管理员批准。关掉后不能新报价、不能首次提交，已提交还没派发的单停在派发前。"
                    note={bank ? undefined : NA_SWITCH} value={<ShownTag value={bank?.withdraw ?? "na"} />}
                    sub={bankPending ? "待审批：拟开启" : undefined}
                    action={bank && canToggle ? <RowAction label={bank.withdraw === "on" ? "关闭" : "开启"} disabledReason={bankPending ? "已有开启申请等批准，批准、驳回或撤回后才能再提交" : undefined} /> : undefined} />
                  <ConfigRow name="HDPay" note="已放行的提现暂时不会发给 HDPay。参数还能修改。"
                    value={d7Data.providerReady ? <StatusTag tone="ok">已配置</StatusTag> : <StatusTag tone="warn">设置不可用</StatusTag>}
                    sub={hdpayNotReady ? "用户现在不能发起新的银行卡提现。请联系值班人员检查商户设置和服务状态。" : undefined} />
                </ConfigList>
                <div className="d8-subgrid">
                  <div>
                    <h3 className="d8-subhead">卖出报价</h3>
                    <ConfigList label="卖出报价">
                      <ConfigRow name="卖出点差" {...PAYOUT_VND_HELP.sellSpreadPct} value={pct(d7Data.sellSpreadPct)} />
                      <ConfigRow name="提现报价有效期" {...PAYOUT_VND_HELP.quoteTtlMinWithdraw} value={num(d7Data.quoteTtlMinWithdraw) + " 分钟"} />
                      <ConfigRow name="重报价偏差阈值" {...PAYOUT_VND_HELP.requoteTolerancePct} value={pct(d7Data.requoteTolerancePct)} sub="当前不起作用" />
                    </ConfigList>
                  </div>
                  <div>
                    <h3 className="d8-subhead">手续费与限额</h3>
                    <ConfigList label="手续费与限额">
                      <ConfigRow name="提现费率" {...PAYOUT_VND_HELP.feeRatePct} value={pct(d7Data.feeRatePct)} />
                      <ConfigRow name="最低手续费" {...PAYOUT_VND_HELP.feeMinUsd} value={amount(d7Data.feeMinUsd)} />
                      <ConfigRow name="手续费封顶" {...PAYOUT_VND_HELP.feeMaxUsd} value={amount(d7Data.feeMaxUsd)} />
                      <ConfigRow name="单笔最低金额" {...PAYOUT_VND_HELP.minAmountUsd} value={amount(d7Data.minAmountUsd)} />
                      <ConfigRow name="单笔最高金额" {...PAYOUT_VND_HELP.maxAmountUsd} value={amount(d7Data.maxAmountUsd)} />
                    </ConfigList>
                  </div>
                </div>
                <PriceRow config={d7Data} />
                {manageAny && reach("/finance/params", "finance_d5_read") && <div className="d8-exit"><span>提现次数、比例和到账时效在「提现规则」里设置。</span><Link className="rd-link" href="/finance/params">去提现规则 →</Link></div>}
                <Fold title="版本与来源" summary={"版本 v" + d7Data.version + " · " + formatBusinessTimeCompact(d7Data.effectiveAt, "—") + "（北京时间）生效"} inset>
                  <ConfigList label="版本与来源">
                    <ConfigRow name="基准价" what="越南盾基准汇率" when="跟随「汇率设置」" value={num(d7Data.baseRateVndPerUsdt) + " ₫/USDT"} action={manageAny ? fxLink("去修改 →") : undefined} />
                    <ConfigRow name="买入点差" what="买入价比基准价高多少" when="跟随「汇率设置」" value={pct(d7Data.buySpreadPct)} action={manageAny ? fxLink("去修改 →") : undefined} />
                    <ConfigRow name="最近操作者" value={d7Data.lastUpdatedBy || "—"} />
                  </ConfigList>
                </Fold>
              </>}
        </Panel>
      );
    },
    "bank-order": () => {
      return (
        <Panel title="银行卡 · 订单付款" icon={ShoppingCart} tone="role-2" sub="立即生效" explain="买设备时用银行卡付款。关闭和改费用都立即生效。">
          <ConfigList label="银行卡 · 订单付款">
            <ConfigRow name="订单银行卡付款" effect={bank ? "关闭和开启都立即生效。关掉后四类购买不显示银行卡，不能新报价、新建付款单；已建的付款单在期限内照常付款。" : undefined}
              note={bank ? undefined : NA_SWITCH} value={<ShownTag value={bank?.order ?? "na"} />}
              sub={bank ? "通道总览：" + rows[0].cells[2].label : undefined}
              action={bank && can("finance_d1_channel_manage") ? <RowAction label={bank.order === "on" ? "关闭" : "开启"} /> : undefined} />
            <ConfigRow name="收款服务" what="银行卡充值和订单付款用的收款服务商，按部署配置。" value={providerValue(bank ? (bank.orderReady === "provider" ? "notReady" : "ready") : null)} />
            <ConfigRow name="银行卡付款费用" what="按手续费收取，不收网络费，不需要支付密码。"
              value={<SourceValue src={purchaseSrc}>{() => bankFee ? "手续费比例 " + ratePct(bankFee.channelFeeRatePct ?? "0") + " · 每笔固定费 " + amount(bankFee.channelFeeFixed ?? "0") + " · 最低充值金额 " + amount(bankFee.minTopupPrincipal) : <StatusTag tone="warn">未配置</StatusTag>}</SourceValue>}
              sub={bankFeeMissing ? "用户付款时看不到" : undefined}
              action={purchase && can("finance_d1_fx_manage") ? <RowAction label="调整" disabledReason={feeLocked} onClick={() => { const row = purchase.channels.find((item) => item.paymentMethod === "HDPAY_BANK"); if (row) openFeeEdit(purchase, row); }} /> : undefined} />
          </ConfigList>
        </Panel>
      );
    },
    "usdt-switches": () => (
      <Panel title="USDT · 收款与出款开关" icon={Power} tone="role-4" sub="另一位管理员复核后生效"
        explain={<><p>BEP20、ERC20 各有一个充值开关，选目标状态后提交审批，另一位管理员复核后生效。关闭一条网络会停止这条网的地址分配、链上直付新下单和自动入账，原交易继续核验，其他网络不受影响。TRC20 通道暂未开放，开关开着时只能关闭。</p><p>全局链上出款总闸是三条网共用的出款上限。BEP20、ERC20 分别是否允许提现，在「USDT · 提现」设置。</p></>}>
        <ConfigList label="USDT · 收款与出款开关">
          {NETS.map((net) => {
            const trc = net === "TRC20";
            const shown = depShown(net);
            const review = reviews.find((item) => item.obj === net + " 充值");
            const paused = globalPaused && !restored.includes(net);
            let action: ReactNode = undefined;
            if (cregis && manageCregis) {
              if (paused) action = trc ? undefined : <RowAction label="申请恢复" />;
              else if (review) action = <RowAction label={cregis.dep[net] === "on" ? "关闭" : "开启"} disabledReason="待另一位管理员复核" />;
              else if (!(trc && cregis.dep[net] !== "on")) action = <RowAction label={cregis.dep[net] === "on" ? "关闭" : "开启"} />;
            }
            const subs = [review ? "有申请待复核" : "", trc && cregis && !globalPaused ? (cregis.dep[net] === "on" ? "只能关闭" : "不能开启") : ""].filter(Boolean).join(" · ");
            const avail = !cregis ? null : trc ? "客户端未开放" : paused ? "全局开关已关闭" : cregis.dep[net] !== "on" ? "该网络开关已关闭" : cregis.avail[net];
            return <ConfigRow key={net} name={net + " 充值"} note={cregis ? undefined : NA_SWITCH}
              value={<span className="d8-value-line"><ShownTag value={shown} />{avail && <span className="d8-now">{trc ? avail : "实际开放情况：" + avail}</span>}</span>}
              sub={subs || (trc && !cregis ? "客户端未开放" : undefined)} action={action} />;
          })}
          <ConfigRow name="地址分配" note={cregis ? undefined : NA_SWITCH} value={<ShownTag value={addrShown} />} />
          <ConfigRow name="自动入账" note={cregis ? undefined : NA_SWITCH} value={<ShownTag value={creditShown} />} />
          <ConfigRow name="全局链上出款总闸" what="三条网共用的链上出款上限" when="另一位管理员复核后生效"
            effect="不会直接放行任何提现；开启后仍须满足收款服务、对账、风险和单笔审核条件。不恢复充值，也不修改分网络提现许可"
            note={!cregis ? NA_SWITCH : payoutShown === "on" ? "链上出款能力已启用，提现仍须通过原有资格、审核与链上确认" : "链上出款开关已关闭；开启须由另一位管理员复核"}
            value={<ShownTag value={payoutShown} />}
            action={cregis && manageCregis ? <RowAction label={payoutShown === "killed" ? "申请恢复" : cregis.payout === "on" ? "关闭" : "开启"} /> : undefined} />
          {cregis?.risk && <ConfigRow name="暂停原因" value={<StatusTag tone="warn">风控暂停</StatusTag>} sub={cregis.risk.why} />}
        </ConfigList>
        {reviews.length > 0 && (
          <Fold title="待复核申请" summary={reviews.length + " 个申请待复核"} inset defaultOpen alert>
            {reviews.map((item) => (
              <div key={item.id} className="d8-pending">
                <div className="d8-pending-main">
                  <span><b>{item.id}</b>{" · 改成 " + item.obj + " " + item.from + " → " + item.to}</span>
                  <span className="d8-pending-why">{"发起人 " + item.by + (item.mine ? "（你）" : "") + " · " + item.at + "（北京时间） · 发起理由：" + item.reason}</span>
                </div>
                <div className="d8-pending-acts">
                  {item.mine ? <span className="d8-weak">等另一位管理员复核</span> : manageCregis && <><RowAction label="复核通过" variant="primary" /><RowAction label="更多操作" /></>}
                </div>
              </div>
            ))}
          </Fold>
        )}
      </Panel>
    ),
    "usdt-deposit": () => (
      <Panel title="USDT · 充值规则" icon={Coins} tone="role-4" sub="超级管理员批准后生效"
        explain={<><p>三个网络共用这三项，三项一起提交审批。TRC20 客户端未开放。</p><p>超级管理员批准后生效，超级管理员发起的由另一位超级管理员批准。批准前当前规则不变。已发现的交易保留原规则。未入账交易仍须满足环境安全确认数下限，TRC20 还须通过固化区块核验。</p>{policy && <p>{"现在生效的是第 " + policy.version + " 版。"}</p>}</>}
        actions={can("finance_d1_channel_manage") ? <RowAction label="调整" disabledReason={policySrc.state === "ready" ? undefined : "规则没读到，刷新后再试"} /> : undefined}>
        {policySrc.state === "failed" ? <BlockState state="error" title="充值规则加载失败" detail={policySrc.error} onRetry={retryPolicy} />
          : policySrc.state === "loading" ? <BlockState state="loading" title="正在加载…" />
            : policy && <ConfigList label="USDT · 充值规则">
              <ConfigRow name="最低充值金额" what="USDT 充值的最低金额" when="超级管理员批准后生效" where="App 充值页 › USDT 链上「最低充值」" effect="低于它的到账不自动入账" value={amount(policy.minDepositUsdt)} />
              <ConfigRow name="固定手续费" what="USDT 充值每笔扣的手续费" when="超级管理员批准后生效" where="App 充值页 › USDT 链上「手续费」" effect="改成 1：每笔到账少入 1 USDT" value={amount(policy.feeUsdt)} />
              <ConfigRow name="链上确认数" what="到账前要等的区块确认数" when="超级管理员批准后生效" where="App 充值页 › USDT 链上「确认数」" effect="调大：到账更慢" value={policy.confirmations + " 次"} />
            </ConfigList>}
      </Panel>
    ),
    "usdt-withdraw": () => (
      <Panel title="USDT · 提现" icon={ArrowUpFromLine} tone="role-4" sub={manageAny ? "收紧立即生效 · 放宽要审批" : undefined}
        explain="放宽在提交和批准时各查一次兑付覆盖率，低于红线或读不到可靠结果都会被拒。收紧不查，提交后立即生效。">
        {d5Src.state === "failed" ? <BlockState state="error" title="提现参数加载失败" detail={d5Src.error} onRetry={retryD5} />
          : d5Src.state === "loading" ? <BlockState state="loading" title="正在加载…" />
            : d5Data && <ConfigList label="USDT · 提现">
              {NETS.map((net) => {
                const trc = net === "TRC20";
                const state = withdrawNet(net)!;
                const on = state.configured;
                const value = !on ? <StatusTag tone="neutral" icon={PowerOff}>关</StatusTag>
                  : trc ? <StatusTag tone="warn">开 · 客户端未开放</StatusTag>
                    : state.usable === true ? <StatusTag tone="ok">开 · 用户能用</StatusTag>
                      : state.usable === undefined ? <StatusTag tone="neutral" icon={CircleHelp}>开 · 实际状态暂未知</StatusTag>
                        : <StatusTag tone="warn">{"开 · 用户现在用不了：" + state.reason}</StatusTag>;
                return <ConfigRow key={net} name={net + " 提现"} {...D5_PARAM_HELP.networkEnabled} value={value}
                  sub={trc ? (on ? "只能关闭" : "客户端未开放，不能开启") : !trc && on && state.usable === undefined ? state.reason : undefined}
                  action={can("finance_d5_fee_write") && !(trc && !on) ? <RowAction label={on ? "关闭" : "开启"} /> : undefined} />;
              })}
              <ConfigRow name="网络确认费" {...D5_PARAM_HELP.networkConfirmFeeUsd}
                note="默认 BEP20 1 USDT、ERC20 5 USDT，在调整抽屉里可以恢复默认。TRC20 客户端未开放，不能改"
                value={NETS.map((net) => net + " " + amount(d5Data.networkConfirmFeeUsd[netKey(net)])).join(" · ")}
                action={can("finance_d5_fee_write") ? <RowAction label="调整" /> : undefined} />
              <ConfigRow name="UVT 抵扣率" {...D5_PARAM_HELP.nexFeeOffsetRate} value={num(d5Data.nexFeeOffsetRate) + " USDT / UVT"}
                action={can("finance_d5_fee_write") ? <RowAction label="调整" /> : undefined} />
              <ConfigRow name="最低提现额" what="单笔链上提现的最低金额" when="调高立即生效，调低批准后生效；只影响新提现" where="App 和 H5 链上提现页的最低金额提示" effect="改成 25 后，25 USDT 起才符合最低金额要求"
                value={amount(d5Data.minUsdt)} action={can("finance_d5_daily_limit_write") ? <RowAction label="调整" /> : undefined} />
            </ConfigList>}
      </Panel>
    ),
    "usdt-order": () => (
      <Panel title="USDT · 订单付款" icon={Link2} tone="role-4" explain="订单 USDT 付款是先充值再用余额付，跟随 USDT 充值网络开关。">
        <ConfigList label="付款路线">
          <ConfigRow name="普通订单" note="付款路线是部署设置，这里只读。" value={deployment ? (deployment.orderRoute === "on" ? "先充值再用余额付" : "直付") : <StatusTag tone="neutral" icon={CircleHelp}>{NA}</StatusTag>} />
          <ConfigRow name="三类购买" note="付款路线是部署设置，这里只读。" value={deployment ? (deployment.purchaseRoute === "on" ? "先充值再用余额付" : "直付") : <StatusTag tone="neutral" icon={CircleHelp}>{NA}</StatusTag>} sub="试用转正、以旧换新、保留旧机购机" />
        </ConfigList>
        <div className="d8-block">
          <h3 className="d8-subhead">付款手续费<Explain label="付款手续费的说明" content="只对之后走直付的新报价有效：已取得的报价和已建的付款单按当时的费用不变；路由开着时新订单不走直付。" side="bottom" align="start" />
            {policy && <span className="d8-subnote">{"最低充值金额跟着「USDT · 充值规则」：" + amount(policy.minDepositUsdt)}</span>}</h3>
          <ConfigList label="付款手续费">
            {NETS.map((net) => {
              const fee = payChannel(PAY_METHOD[net]);
              return <ConfigRow key={net} name={"USDT（" + net + "）"}
                value={<SourceValue src={purchaseSrc}>{() => fee ? "手续费比例 " + ratePct(fee.channelFeeRatePct ?? "0") + " · 每笔固定费 " + amount(fee.channelFeeFixed ?? "0") + " · 网络费 " + amount(fee.networkConfirmFeeUsdt ?? "0") : <StatusTag tone={net === "TRC20" ? "neutral" : "warn"}>未配置</StatusTag>}</SourceValue>}
                sub={net === "TRC20" ? "客户端未开放" : undefined}
                action={purchase && net !== "TRC20" && can("finance_d1_fx_manage") ? <RowAction label="调整" disabledReason={feeLocked} onClick={() => { const row = purchase.channels.find((item) => item.paymentMethod === PAY_METHOD[net]); if (row) openFeeEdit(purchase, row); }} /> : undefined} />;
            })}
          </ConfigList>
        </div>
      </Panel>
    ),
  };

  const anyOn = !!cregis && (NETS.some((net) => ["on", "onPaused"].includes(depShown(net))) || [payoutShown, addrShown, creditShown].includes("on"));
  const killBar = d1 && current === "usdt" ? (
    <section className="rd-panel d8-kill" id="section-usdt-kill" aria-label="USDT 紧急停用">
      <div className="d8-kill-head">
        <IconTile tone="role-other" icon={ShieldAlert} />
        <span className="d8-kill-title">USDT 紧急停用</span>
        <Explain label="USDT 紧急停用的说明" content="将停用 USDT 收款与出款。银行卡各项开关维持当前设置。已取得、尚未提交的银行卡提现报价可能需要重报。" side="bottom" align="start" />
        <span className="d8-kill-spacer" />
        {globalPaused && manageCregis && jumpLink("usdt-switches", "去收款与出款开关 →")}
        {anyOn && manageCregis && <RowAction label="紧急停用 USDT" variant="danger-outline" size="md" />}
      </div>
      <div className="d8-kill-items">
        <span className="d8-kill-k">现在</span>
        {NETS.map((net) => <span key={net} className="d8-kill-item">{net} 充值 <KillItemTag value={depShown(net)} /></span>)}
        <span className="d8-kill-item">链上出款 <KillItemTag value={payoutShown} /></span>
        <span className="d8-kill-item">地址分配 <KillItemTag value={addrShown} /></span>
        <span className="d8-kill-item">自动入账 <KillItemTag value={creditShown} /></span>
      </div>
    </section>
  ) : null;

  const tabGroups = visibleGroups.filter((group) => group.tab === current);
  const navItems: SectionNavItem[] = tabGroups.map((group) => ({ id: group.id, label: group.label, alert: alerts[group.id] || undefined }));
  const tabLogs = current === "overview" ? [] : logs?.[current] ?? [];
  // 修改记录来自操作记录与审批：没有 A2 读权的人不显示（图板 34：只读角色没有修改记录）。
  const logFold = current !== "overview" && canAudit ? (
    <div id={"section-" + current + "-log"}>
      <Fold title="修改记录" summary={logs ? "最近 " + tabLogs.length + " 条" : NA}
        actions={<Link className="rd-link" href="/platform/audit?domain=D">去操作记录与审批 →</Link>}>
        {!logs ? <p className="d8-weak">系统暂未提供这一组的修改记录。</p> : (
          <Table label="修改记录" density="compact">
            <colgroup><col style={{ width: "16%" }} /><col style={{ width: "52%" }} /><col style={{ width: "16%" }} /><col style={{ width: "16%" }} /></colgroup>
            <thead><tr><Th>时间（北京时间）</Th><Th>内容</Th><Th>操作者</Th><Th>状态</Th></tr></thead>
            <tbody>{tabLogs.map((row) => (
              <tr key={row.at + row.what}><Td>{row.at}</Td><Td><span className="d8-log-what">{row.what}</span><span className="d8-cell-sub">{"理由：" + row.why}</span></Td><Td>{row.who}</Td><Td><StatusTag tone={row.tone}>{row.status}</StatusTag></Td></tr>
            ))}</tbody>
          </Table>
        )}
      </Fold>
    </div>
  ) : null;

  const j1Row = can("emergency_j1_read");
  const deployRows: [string, ReactNode][] = [
    ["Cregis 接入模式", deployment?.cregisMode],
    ["普通订单充值路由", deployment && <ShownTag value={deployment.orderRoute} />],
    ["三类购买充值路由", deployment && <ShownTag value={deployment.purchaseRoute} />],
    ["链上出款许可", deployment && <ShownTag value={deployment.publicPayout} />],
    ["HDPay 接入模式", deployment?.hdPayMode],
  ];

  return (
    <>
      <PageHeader pageId="D8" title="通道管理" summary="设置银行卡和 USDT 的充值、提现、订单付款通道。"
        meta={<span className="rd-toolbar"><span>{readAt} 读取（北京时间）<Explain label="读取时间的说明" content="打开和点「刷新」时各数据源一起读取，不自动刷新；某一块读不到时在那一块重试。" /></span>
          <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} onClick={refresh}>刷新</Button></span>}
        readOnly={manageAny ? undefined : "你只能查看；修改需要充值、提现或订单付款的配置权限"} />
      {noticeBlock}
      <PageTabs ids={tabIds} label="通道管理内容" value={current} onChange={select}
        items={tabs.map((value) => ({ value, label: TAB_NAME[value], count: value === "overview" || tabCount(value) === 0 ? undefined : tabCount(value), countTone: "warn" as const }))} />
      <div {...tabIds.panel(current)} className="d8-tabpanel">
        {current === "overview" ? <>
          <Panel title="通道总览" icon={Grid2x2} tone="role-other" flush explain="每格第一行是用户现在能不能用，第二行是开关值和原因；点格子打开对应页签和分组。">
            <Table label="通道总览" className="d8-overview">
              <colgroup><col style={{ width: "16%" }} /><col style={{ width: "22%" }} /><col style={{ width: "36%" }} /><col style={{ width: "26%" }} /></colgroup>
              <thead><tr><Th>通道</Th><Th icon={ArrowDownToLine}>充值</Th><Th icon={ArrowUpFromLine}>提现</Th><Th icon={ShoppingCart}>订单付款</Th></tr></thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row.name}>
                    <Td><span className="d8-rowname">{row.name}</span></Td>
                    {row.cells.map((cell, index) => <Td key={index}><OverviewCell cell={cell} onJump={setJump} /></Td>)}
                  </tr>
                ))}
              </tbody>
            </Table>
          </Panel>
          <div id="section-related">
            <Fold title="相关开关" summary={(j1Row ? "提现总开关 " + (deployment ? (deployment.j1 === "on" ? "开" : "关") : NA) + " · " : "") + "6 项部署设置"} explain="部署设置，这里只读。">
              <ConfigList label="相关开关">
                {j1Row && <ConfigRow name="提现总开关" effect="关掉后不能发起新提现，还没交给打款服务的单暂停；已交出去的照常核对。" value={<ShownTag value={deployment?.j1 ?? "na"} />}
                  action={reach("/emergency/kill-switch", "emergency_j1_read") ? <Link className="rd-link" href="/emergency/kill-switch">去紧急停用开关 →</Link> : undefined} />}
                <ConfigRow name="银行卡收款服务（充值、订单付款）" value="服务商以部署配置为准" />
                {deployRows.map(([name, value]) => <ConfigRow key={name} name={name} value={value ?? <StatusTag tone="neutral" icon={CircleHelp}>{NA}</StatusTag>} />)}
              </ConfigList>
            </Fold>
          </div>
        </> : <>
          {killBar}
          {tabGroups.length >= 3
            ? <GroupLayout items={navItems}>{tabGroups.map((group) => <div key={group.id} id={"section-" + group.id}>{groupBody[group.id]()}</div>)}{logFold}</GroupLayout>
            : <div className="rd-config-groups d8-groups">{tabGroups.map((group) => <div key={group.id} id={"section-" + group.id}>{groupBody[group.id]()}</div>)}{logFold}</div>}
        </>}
      </div>
    </>
  );
}

function GroupLayout({ items, children }: { items: SectionNavItem[]; children: ReactNode }) {
  const nav = useSectionNav(items, { restoreKey: items.map((item) => item.id).join("|") });
  return (
    <div className="rd-config-layout">
      <div className="rd-config-grid">
        <div className="rd-config-rail"><SectionNav label="本页分组" items={items} nav={nav} /></div>
        <div className="rd-config-groups">{children}</div>
      </div>
    </div>
  );
}

function PriceRow({ config }: { config: PayoutVndConfig }) {
  const rates = derivePayoutVndRates(config);
  const item = (name: string, tip: string, value: bigint) => (
    <div><span className="d8-price-k">{name}<Explain label={name + "的说明"} content={tip} /></span><span className="d8-price-v">{vndText(value) + " ₫/USDT"}</span></div>
  );
  return (
    <div className="d8-price-row">
      {item("买入价", "基准价 ×（1 + 买入点差），取整到十位。在「汇率设置」修改。", rates.buy)}
      {item("卖出价", "基准价 ×（1 − 卖出点差），和用户拿到的报价一致，不取整。", rates.sell)}
      {item("买卖价差", "买入价 − 卖出价", rates.spread)}
    </div>
  );
}
