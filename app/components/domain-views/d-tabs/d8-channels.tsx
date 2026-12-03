"use client";

/**
 * D8 通道管理（配置页 PG-46，三个页内页签 PG-31）：银行卡和 USDT 的充值、提现、订单付款通道集中在一页。
 * 这一版只搭界面：搬来的设置用原页面现有的读取函数（D7 loadPayoutVndConfig、D5 fetchD5WithdrawalParams、
 * D1 fetchD1TopupOverview / loadD1VietQrOverview、Cregis /cregis/deposit-policy），写入口只摆位置。
 * 「// D8-E:」是下一阶段接线（新接口、Cregis 开关、付款政策、结果未知、待审批、修改记录）的占位，
 * 「// D8-dlg:」是下一项（修改框、确认框、复核框）的入口。读不到来源的值写「未提供」，不写成关闭。
 */
import "./d8-channels.css";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDownToLine, ArrowUpFromLine, CreditCard, Grid2x2, Landmark, Link2, Power, RefreshCw, ShieldAlert, ShoppingCart, Coins } from "lucide-react";
import {
  BlockState, Button, ConfigList, ConfigRow, Explain, Fold, IconTile, Notice, PageHeader, PageTabs, Panel, SectionNav, StatusTag,
  Table, Td, Th, useSectionNav, useTabIds, type SectionNavItem, type StateTone,
} from "@/app/components/rd";
import { fetchD1TopupOverview, fetchD5WithdrawalParams, financeAdminRequest, loadD1VietQrOverview, type D5Params } from "@/lib/admin/d-client";
import { loadPayoutVndConfig } from "@/lib/admin/payout-vnd-client";
import { derivePayoutVndRates, vndText, type PayoutVndConfig } from "@/lib/admin/payout-vnd-contract";
import { parseDepositPolicy, type DepositPolicy } from "@/lib/admin/cregis-deposit-policy";
import { PAYOUT_VND_HELP } from "@/lib/admin/config-help/d7-payout-vnd";
import { D5_NETWORK_BLOCK_REASON, D5_PARAM_HELP } from "@/lib/admin/config-help/d5-withdrawal";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { businessClock } from "@/lib/admin/business-time";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { readParam, usdt, writeParams } from "./d1-shared";
import type { DCtx } from "./types";

type Tab = "overview" | "bank" | "usdt";
type GroupId = "bank-topup" | "bank-withdraw" | "bank-order" | "usdt-switches" | "usdt-deposit" | "usdt-withdraw" | "usdt-order";
type Src<T> = { state: "loading" } | { state: "noperm" } | { state: "failed"; error: string } | { state: "ready"; data: T };
type Net = "BEP20" | "ERC20" | "TRC20";

const NETS: readonly Net[] = ["BEP20", "ERC20", "TRC20"];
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
const tabOfGroup = (id: string): Tab | null => GROUPS.find((group) => group.id === id)?.tab ?? (id === "usdt-kill" ? "usdt" : null);
const groupHref = (id: string) => "?tab=" + (tabOfGroup(id) ?? "overview") + "&section=" + id;

const NA_TIP = "系统暂未提供这一格的结论，不代表关闭。";
const NA = "未提供";
const num = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 6 });
const pct = (value: number) => num(value) + "%";
const amount = (value: number | string) => usdt(value) + " USDT";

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

function SwitchTag({ value, extra }: { value: boolean | null; extra?: string }) {
  if (value === null) return <StatusTag tone="neutral">{NA}</StatusTag>;
  return value ? <StatusTag tone="ok">{"开" + (extra ? " · " + extra : "")}</StatusTag> : <StatusTag tone="neutral">{"关" + (extra ? " · " + extra : "")}</StatusTag>;
}

function SourceValue<T>({ src, children }: { src: Src<T>; children: (data: T) => ReactNode }) {
  if (src.state === "ready") return <>{children(src.data)}</>;
  if (src.state === "loading") return <span className="d8-weak">正在加载…</span>;
  if (src.state === "failed") return <StatusTag tone="danger">加载失败</StatusTag>;
  return <span className="d8-weak">· 无权限</span>;
}

/** 行上的写入口：只摆位置和样子，打开哪个框由下一项接（// D8-dlg:）。 */
function RowAction({ label, tone = "secondary", disabledReason }: { label: string; tone?: "secondary" | "danger-outline"; disabledReason?: string }) {
  // D8-dlg: 点击打开对应的修改框或确认框。
  return <Button size="sm" variant={tone} disabledReason={disabledReason}>{label}</Button>;
}

interface Cell { tone: StateTone; label: string; sub?: string; group: GroupId; tip?: string; noperm?: boolean; flip?: boolean }

function OverviewCell({ cell }: { cell: Cell }) {
  if (cell.noperm) return <span className="d8-weak">· 无权限</span>;
  const tag = <StatusTag tone={cell.tone}>{cell.label}</StatusTag>;
  return (
    <span className="d8-cell">
      <Link className="d8-cell-link" href={groupHref(cell.group)}>
        <span className="d8-cell-main">{cell.flip ? cell.sub : tag}</span>
        {(cell.flip ? tag : cell.sub) && <span className="d8-cell-sub">{cell.flip ? tag : cell.sub}</span>}
      </Link>
      {cell.tip && <Explain label="这一格的说明" content={cell.tip} side="bottom" align="start" />}
    </span>
  );
}

export function D8Channels({ ctx }: { ctx: DCtx }) {
  void ctx;
  const session = useAdminAuth((state) => state.session);
  const authorities = useMemo(() => session?.authorities ?? [], [session]);
  const can = useCallback((authority: string) => authorities.includes(authority), [authorities]);
  const d1 = can("finance_d1_read"), d5 = can("finance_d5_read"), d7 = can("finance_d7_read");
  const [tick, setTick] = useState(0);
  const [readAt, setReadAt] = useState(() => businessClock(Date.now()));

  const [d7Src, retryD7] = useSource<PayoutVndConfig>(d7, loadPayoutVndConfig, tick);
  const [d5Src, retryD5] = useSource<D5Params>(d5, fetchD5WithdrawalParams, tick);
  const [topupSrc, retryTopup] = useSource(d1, fetchD1TopupOverview, tick);
  const [vietQrSrc, retryVietQr] = useSource(d1, () => loadD1VietQrOverview("inflight"), tick);
  const [policySrc, retryPolicy] = useSource<DepositPolicy>(d1, async () => parseDepositPolicy(await financeAdminRequest<unknown>("/cregis/deposit-policy")), tick);
  void retryTopup; void retryVietQr; void retryD5; void retryD7;

  const tabs = useMemo(() => (["overview", "bank", "usdt"] as Tab[]).filter((tab) => tab === "overview" ? (d1 || d5 || d7) : tab === "bank" ? (d1 || d7) : (d1 || d5)), [d1, d5, d7]);
  const [tab, setTab] = useState<Tab>(() => {
    const asked = readParam("tab", ["overview", "bank", "usdt"]) as Tab | null;
    const section = readParam("section");
    return asked ?? (section ? tabOfGroup(section) : null) ?? "overview";
  });
  const current: Tab = tabs.includes(tab) ? tab : tabs[0] ?? "overview";
  const select = (next: Tab) => { setTab(next); writeParams({ tab: next, section: null }); };
  const tabIds = useTabIds();
  const refresh = () => { setTick((value) => value + 1); setReadAt(businessClock(Date.now())); };

  const manageAny = ["finance_d1_channel_manage", "finance_d1_bank_config_manage", "finance_d1_fx_manage", "finance_d5_fee_write", "finance_d5_daily_limit_write", "finance_d7_manage", "finance_d7_channel_toggle"].some(can);
  const d7Data = d7Src.state === "ready" ? d7Src.data : null;
  const d5Data = d5Src.state === "ready" ? d5Src.data : null;
  const vietQrChannel = topupSrc.state === "ready" ? topupSrc.data.channels.find((channel) => channel.code.toLowerCase() === "vietqr") ?? null : null;
  const policy = policySrc.state === "ready" ? policySrc.data : null;
  // D8-E: Cregis 三网充值开关、出款总闸、地址分配、自动入账、紧急停用和复核单（cregis-status.tsx 的读取）接线后填；现在一律「未提供」。
  const cregis: { dep: Record<Net, boolean | null>; payout: boolean | null; addr: boolean | null; credit: boolean | null } = { dep: { BEP20: null, ERC20: null, TRC20: null }, payout: null, addr: null, credit: null };
  // D8-E: B205 银行卡提现开关、B206 订单银行卡付款开关、订单付款政策（③⑦ 费用）、部署镜像、J1 由 /channels/overview 和付款政策接线后填。
  const bankWithdrawSwitch: boolean | null = null, bankOrderSwitch: boolean | null = null;
  const hdpayNotReady = !!d7Data && d7Data.providerStatusAvailable && !d7Data.providerReady;

  const withdrawStatus = (net: Net) => d5Data?.networkStatus?.find((item) => item.network.toUpperCase() === net) ?? null;
  const withdrawWhy = (net: Net) => {
    const status = withdrawStatus(net);
    return status?.disabledReason ? D5_NETWORK_BLOCK_REASON[status.disabledReason]?.text ?? "" : "";
  };

  // ---------- 总览格（方案 2.2：后端总览接口接线前，只写现有接口可靠给出的结论）----------
  const rows: { name: string; cells: Cell[] }[] = [];
  rows.push({ name: "银行卡", cells: [
    !d1 ? { noperm: true, tone: "neutral", label: "", group: "bank-topup" }
      : { tone: "neutral", label: NA, sub: topupSrc.state === "ready" ? (vietQrChannel ? (vietQrChannel.enabled ? "开关开" : "开关关") : "开关" + NA) : topupSrc.state === "failed" ? "读取失败" : "", group: "bank-topup", tip: NA_TIP + "收款服务是否就绪暂时读不到。" },
    !d7 ? { noperm: true, tone: "neutral", label: "", group: "bank-withdraw" }
      : { tone: "neutral", label: NA, sub: "开关未提供" + (hdpayNotReady ? " · 打款服务未就绪" : ""), group: "bank-withdraw", tip: NA_TIP },
    !d1 ? { noperm: true, tone: "neutral", label: "", group: "bank-order" } : { tone: "neutral", label: NA, sub: "开关未提供", group: "bank-order", tip: NA_TIP },
  ] });
  for (const net of NETS) {
    const trc = net === "TRC20";
    const dep: Cell = !d1 ? { noperm: true, tone: "neutral", label: "", group: "usdt-switches" }
      : trc ? { tone: "neutral", label: "客户端未开放", sub: "开关" + NA, group: "usdt-switches" }
        : { tone: "neutral", label: NA, sub: "开关" + NA, group: "usdt-switches", tip: NA_TIP };
    let wd: Cell;
    if (!d5) wd = { noperm: true, tone: "neutral", label: "", group: "usdt-withdraw" };
    else if (d5Src.state === "failed") wd = { tone: "danger", label: "读取失败", group: "usdt-withdraw" };
    else if (!d5Data) wd = { tone: "neutral", label: "正在加载…", group: "usdt-withdraw" };
    else {
      const on = d5Data.networkEnabled[net.toLowerCase() as "bep20" | "erc20" | "trc20"];
      const status = withdrawStatus(net);
      const why = withdrawWhy(net);
      if (trc) wd = { tone: "neutral", label: "客户端未开放", sub: on ? "开关开" : "开关关", group: "usdt-withdraw" };
      else if (!on) wd = { tone: "warn", label: "不开放", sub: "开关关", group: "usdt-withdraw" };
      else if (!status || status.state === "UNKNOWN") wd = { tone: "neutral", label: "暂无法判断", sub: "开关开", group: "usdt-withdraw" };
      else wd = status.state === "AVAILABLE" ? { tone: "ok", label: "开放", sub: "开关开", group: "usdt-withdraw" } : { tone: "warn", label: "不开放", sub: "开关开" + (why ? " · " + why : ""), group: "usdt-withdraw" };
    }
    const order: Cell = !d1 ? { noperm: true, tone: "neutral", label: "", group: "usdt-order" }
      : trc ? { tone: "neutral", label: "跟随 USDT 充值 · 客户端未开放", sub: "普通订单、三类购买", group: "usdt-order", flip: true, tip: "跟随 USDT 充值：普通订单和三类购买都先充值再用余额付，开不开看这条网的 USDT 充值。" }
        : { tone: "neutral", label: "付款路线未提供", sub: "普通订单、三类购买", group: "usdt-order", flip: true, tip: NA_TIP + "付款路线是部署设置，系统暂未提供。" };
    rows.push({ name: "USDT · " + net, cells: [dep, wd, order] });
  }
  const visibleRows = rows.filter((row) => row.cells.some((cell) => !cell.noperm));

  // ---------- 页级提示（PG-52、OP-74：应急在前，资金其次）----------
  const notices: { title: string; text?: string; go: GroupId; goText: string }[] = [];
  // D8-E: USDT 紧急停用或风控暂停、J1 提现总开关关着、付款费用未配置、本人结果未知、待审批，接线后按同一格式加进来。
  if (hdpayNotReady) notices.push({ title: "HDPay 设置不可用", go: "bank-withdraw", goText: "查看银行卡 · 提现" });
  const noticeBlock = notices.length === 0 ? null : notices.length === 1
    ? <Notice tone="warn" title={notices[0].title} action={<Link className="rd-link" href={groupHref(notices[0].go)}>{notices[0].goText}</Link>}>{notices[0].text}</Notice>
    : <Notice tone="warn" title={"有 " + notices.length + " 件事要注意"}>
      <ul className="d8-notice-list">{notices.map((item) => <li key={item.title}><span><b>{item.title}{item.text ? "：" : ""}</b>{item.text}</span><Link className="rd-link" href={groupHref(item.go)}>{item.goText}</Link></li>)}</ul>
    </Notice>;

  const visibleGroups = GROUPS.filter((group) => group.tab === current).filter((group) => {
    if (group.id === "bank-withdraw") return d7;
    if (group.id === "usdt-withdraw") return d5;
    return d1;
  });

  // ---------- 各组 ----------
  const groupBody: Record<GroupId, () => ReactNode> = {
    "bank-topup": () => (
      <Panel title="银行卡 · 充值" icon={Landmark} tone="role-2" sub="立即生效" explain="App 充值页的银行卡支付。关闭和调整单笔上限都立即生效。">
        <ConfigList label="银行卡 · 充值">
          <ConfigRow name="银行卡充值" effect="App 充值页不再显示银行卡支付。已在付款的不受影响，订单付款也不受影响。"
            value={<SourceValue src={topupSrc}>{() => <SwitchTag value={vietQrChannel ? vietQrChannel.enabled : null} />}</SourceValue>}
            action={can("finance_d1_channel_manage") && vietQrChannel ? <RowAction label={vietQrChannel.enabled ? "关闭" : "开启"} /> : undefined} />
          <ConfigRow name="单笔上限" when="只对之后的新付款单生效，已下的付款单按原上限。"
            value={<SourceValue src={vietQrSrc}>{(data) => amount(data.config.perTxLimitUsd)}</SourceValue>}
            action={can("finance_d1_bank_config_manage") && vietQrSrc.state === "ready" ? <RowAction label="调整" /> : undefined} />
          {/* D8-E: 最低充值金额来自订单付款政策（银行卡行），接线后填。 */}
          <ConfigRow name="最低充值金额" note="在「银行卡 · 订单付款」的付款费用里设置，和 USDT 充值规则无关。"
            value={<StatusTag tone="neutral">{NA}</StatusTag>}
            action={<Link className="rd-link" href={groupHref("bank-order")}>去调整 →</Link>} />
          <ConfigRow name="买入价" what="基准价 ×（1 + 买入点差），取整到十位。在「汇率设置」修改。"
            value={<SourceValue src={d7Src}>{(data) => vndText(derivePayoutVndRates(data).buy) + " ₫/USDT"}</SourceValue>}
            action={can("finance_d6_read") ? <Link className="rd-link" href="/finance/fx-rate">去汇率设置 →</Link> : undefined} />
        </ConfigList>
      </Panel>
    ),
    "bank-withdraw": () => {
      const canEdit = can("finance_d7_manage");
      return (
        <Panel title="银行卡 · 提现" icon={CreditCard} tone="role-2" sub={manageAny ? "关闭和收紧立即生效 · 开启和放宽要审批" : undefined}
          explain="8 项一起修改，只要有一项放宽，整组走审批。每项是什么、显示在哪，看名称旁的提示。"
          actions={canEdit && d7Data ? <RowAction label="修改参数" /> : undefined}>
          {/* D8-E: 本人结果未知的 D7 修改（FundRecoveryPanel）和 B205 开启待审批的提示放在这里，接线后显示。 */}
          {d7Src.state === "failed" ? <BlockState state="error" title="提现参数加载失败" detail={d7Src.error} onRetry={retryD7} />
            : d7Src.state === "loading" ? <BlockState state="loading" title="正在加载…" />
              : d7Data && <>
                <ConfigList label="银行卡 · 提现">
                  <ConfigRow name="银行卡提现" effect="关闭立即生效；开启要另一位超级管理员批准。关掉后不能新报价、不能首次提交，已提交还没派发的单停在派发前。"
                    note="系统暂未提供这个开关，不代表关闭。" value={<SwitchTag value={bankWithdrawSwitch} />} />
                  <ConfigRow name="HDPay" note="已放行的提现暂时不会发给 HDPay。参数还能修改。"
                    value={!d7Data.providerStatusAvailable ? <StatusTag tone="neutral">状态读不到</StatusTag> : d7Data.providerReady ? <StatusTag tone="ok">可用</StatusTag> : <StatusTag tone="warn">设置不可用</StatusTag>}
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
                {manageAny && <div className="d8-exit"><span>提现次数、比例和到账时效在「提现规则」里设置。</span><Link className="rd-link" href="/finance/params">去提现规则 →</Link></div>}
                <Fold title="版本与来源" summary={"版本 v" + d7Data.version + " · " + d7Data.effectiveAt + "（北京时间）生效"} inset>
                  <ConfigList label="版本与来源">
                    <ConfigRow name="基准价" what="越南盾基准汇率" when="跟随「汇率设置」" value={num(d7Data.baseRateVndPerUsdt) + " ₫/USDT"} action={manageAny && can("finance_d6_read") ? <Link className="rd-link" href="/finance/fx-rate">去修改 →</Link> : undefined} />
                    <ConfigRow name="买入点差" what="买入价比基准价高多少" when="跟随「汇率设置」" value={pct(d7Data.buySpreadPct)} action={manageAny && can("finance_d6_read") ? <Link className="rd-link" href="/finance/fx-rate">去修改 →</Link> : undefined} />
                    <ConfigRow name="最近操作者" value={d7Data.lastUpdatedBy || "—"} />
                  </ConfigList>
                </Fold>
              </>}
        </Panel>
      );
    },
    "bank-order": () => (
      <Panel title="银行卡 · 订单付款" icon={ShoppingCart} tone="role-2" sub="立即生效" explain="买设备时用银行卡付款。关闭和改费用都立即生效。">
        <ConfigList label="银行卡 · 订单付款">
          <ConfigRow name="订单银行卡付款" effect="关闭和开启都立即生效。关掉后四类购买不显示银行卡，不能新报价、新建付款单；已建的付款单在期限内照常付款。"
            note="系统暂未提供这个开关，不代表关闭。" value={<SwitchTag value={bankOrderSwitch} />} />
          {/* D8-E: 订单付款政策的银行卡行（费率、固定费、最低充值金额）接线后填；「调整」接 ③ 的费用编辑器（D8-dlg）。 */}
          <ConfigRow name="银行卡付款费用" what="按手续费收取，不收网络费，不需要支付密码。" value={<StatusTag tone="neutral">{NA}</StatusTag>} />
        </ConfigList>
      </Panel>
    ),
    "usdt-switches": () => (
      <Panel title="USDT · 收款与出款开关" icon={Power} tone="role-4" sub="另一位管理员复核后生效"
        explain={<><p>BEP20、ERC20 各有一个充值开关，选目标状态后提交审批，另一位管理员复核后生效。关闭一条网络会停止这条网的地址分配、链上直付新下单和自动入账，原交易继续核验，其他网络不受影响。TRC20 通道暂未开放，开关开着时只能关闭。</p><p>全局链上出款总闸是三条网共用的出款上限。BEP20、ERC20 分别是否允许提现，在「USDT · 提现」设置。</p></>}>
        <ConfigList label="USDT · 收款与出款开关">
          {NETS.map((net) => (
            <ConfigRow key={net} name={net + " 充值"} value={<SwitchTag value={cregis.dep[net]} />}
              sub={net === "TRC20" ? "客户端未开放" : undefined} />
          ))}
          <ConfigRow name="地址分配" value={<SwitchTag value={cregis.addr} />} />
          <ConfigRow name="自动入账" value={<SwitchTag value={cregis.credit} />} />
          <ConfigRow name="全局链上出款总闸" what="三条网共用的链上出款上限" when="另一位管理员复核后生效"
            effect="不会直接放行任何提现；开启后仍须满足收款服务、对账、风险和单笔审核条件。不恢复充值，也不修改分网络提现许可" value={<SwitchTag value={cregis.payout} />} />
        </ConfigList>
        {/* D8-E: 待复核申请（Cregis 页内复核单）接线后在这里收成一个展开的折叠，复核通过和更多操作是 D8-dlg 入口。 */}
      </Panel>
    ),
    "usdt-deposit": () => (
      <Panel title="USDT · 充值规则" icon={Coins} tone="role-4" sub="超级管理员批准后生效"
        explain={<><p>三个网络共用这三项，三项一起提交审批。TRC20 客户端未开放。</p><p>超级管理员批准后生效，超级管理员发起的由另一位超级管理员批准。批准前当前规则不变。已发现的交易保留原规则。未入账交易仍须满足环境安全确认数下限，TRC20 还须通过固化区块核验。</p>{policy && <p>{"现在生效的是第 " + policy.version + " 版。"}</p>}</>}
        actions={can("finance_d1_channel_manage") ? <Button size="sm" disabledReason={policySrc.state === "ready" ? undefined : "规则没读到，刷新后再试"}>调整</Button> : undefined}>
        {/* D8-dlg: 「调整」打开共同充值规则的提案框。 */}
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
                const on = d5Data.networkEnabled[net.toLowerCase() as "bep20" | "erc20" | "trc20"];
                const trc = net === "TRC20";
                const status = withdrawStatus(net);
                const why = trc ? ["客户端未开放", withdrawWhy(net)].filter(Boolean).join("、") : withdrawWhy(net);
                const value = !on ? <StatusTag tone="neutral">关</StatusTag>
                  : status?.state === "AVAILABLE" && !trc ? <StatusTag tone="ok">开 · 用户能用</StatusTag>
                    : status?.state === "UNKNOWN" || !status ? <StatusTag tone="neutral">开 · 暂无法判断</StatusTag>
                      : <StatusTag tone="warn">{"开 · 用户现在用不了" + (why ? "：" + why : "")}</StatusTag>;
                const writable = can("finance_d5_fee_write") && !(trc && !on);
                return <ConfigRow key={net} name={net + " 提现"} {...D5_PARAM_HELP.networkEnabled} value={value}
                  sub={trc ? (on ? "客户端未开放，只能关闭" : "客户端未开放，不能开启") : undefined}
                  action={writable ? <RowAction label={on ? "关闭" : "开启"} /> : undefined} />;
              })}
              <ConfigRow name="网络确认费" {...D5_PARAM_HELP.networkConfirmFeeUsd}
                note="默认 BEP20 1 USDT、ERC20 5 USDT，在调整抽屉里可以恢复默认。TRC20 客户端未开放，不能改"
                value={NETS.map((net) => net + " " + amount(d5Data.networkConfirmFeeUsd[net.toLowerCase() as "bep20" | "erc20" | "trc20"])).join(" · ")}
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
        {/* D8-E: 两个部署路由的现状来自 /channels/overview 的 deployment，接线后替换「未提供」。 */}
        <ConfigList label="付款路线">
          <ConfigRow name="普通订单" note="付款路线是部署设置，这里只读。" value={<StatusTag tone="neutral">{NA}</StatusTag>} />
          <ConfigRow name="三类购买" note="付款路线是部署设置，这里只读。" value={<StatusTag tone="neutral">{NA}</StatusTag>} sub="试用转正、以旧换新、保留旧机购机" />
        </ConfigList>
        <div className="d8-block">
          <h3 className="d8-subhead">付款手续费<Explain label="付款手续费的说明" content="只对之后走直付的新报价有效：已取得的报价和已建的付款单按当时的费用不变；路由开着时新订单不走直付。" side="bottom" align="start" />
            {policy && <span className="d8-subnote">{"最低充值金额跟着「USDT · 充值规则」：" + amount(policy.minDepositUsdt)}</span>}</h3>
          {/* D8-E: 订单付款政策的 BEP20、ERC20、TRC20 行接线后填；BEP20、ERC20 的「调整」是 D8-dlg 入口，TRC20 只读。 */}
          <ConfigList label="付款手续费">
            {NETS.map((net) => <ConfigRow key={net} name={"USDT（" + net + "）"} value={<StatusTag tone="neutral">{NA}</StatusTag>} sub={net === "TRC20" ? "客户端未开放" : undefined} />)}
          </ConfigList>
        </div>
      </Panel>
    ),
  };

  const killBar = d1 && current === "usdt" ? (
    <section className="rd-panel d8-kill" id="section-usdt-kill" aria-label="USDT 紧急停用">
      <div className="d8-kill-head">
        <IconTile tone="role-other" icon={ShieldAlert} />
        <span className="d8-kill-title">USDT 紧急停用</span>
        <Explain label="USDT 紧急停用的说明" content="将停用 USDT 收款与出款。银行卡各项开关维持当前设置。已取得、尚未提交的银行卡提现报价可能需要重报。" side="bottom" align="start" />
        <span className="d8-kill-spacer" />
        {/* D8-E: 开关读到后，还有任何一项开着才显示「紧急停用 USDT」（D8-dlg 入口）；全局暂停时显示「去收款与出款开关 →」。 */}
      </div>
      <div className="d8-kill-items">
        <span className="d8-kill-k">现在</span>
        {NETS.map((net) => <span key={net} className="d8-kill-item">{net} 充值 <SwitchTag value={cregis.dep[net]} /></span>)}
        <span className="d8-kill-item">链上出款 <SwitchTag value={cregis.payout} /></span>
        <span className="d8-kill-item">地址分配 <SwitchTag value={cregis.addr} /></span>
        <span className="d8-kill-item">自动入账 <SwitchTag value={cregis.credit} /></span>
      </div>
    </section>
  ) : null;

  const navItems: SectionNavItem[] = visibleGroups.map((group) => ({ id: group.id, label: group.label, alert: group.id === "bank-withdraw" && hdpayNotReady ? true : undefined }));
  const logFold = current !== "overview" && manageAny ? (
    // D8-E: 各页签的修改记录（审计和提案里存得下的：哪项改了、谁、何时、理由）接线后填这张表。
    <div id={"section-" + current + "-log"}>
      <Fold title="修改记录" summary={NA} actions={can("platform_a2_read") ? <Link className="rd-link" href="/platform/audit?domain=D">去操作记录与审批 →</Link> : undefined}>
        <p className="d8-weak">系统暂未提供这一组的修改记录。</p>
      </Fold>
    </div>
  ) : null;

  return (
    <>
      <PageHeader pageId="D8" title="通道管理" summary="设置银行卡和 USDT 的充值、提现、订单付款通道。"
        meta={<span className="rd-toolbar"><span>{readAt} 读取（北京时间）<Explain label="读取时间的说明" content="打开和点「刷新」时各数据源一起读取，不自动刷新；某一块读不到时在那一块重试。" /></span>
          <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} onClick={refresh}>刷新</Button></span>}
        readOnly={manageAny ? undefined : "你只能查看；修改通道设置要有这页的修改权限。"} />
      {noticeBlock}
      <PageTabs ids={tabIds} label="通道管理内容" value={current} onChange={select} items={tabs.map((value) => ({ value, label: TAB_NAME[value] }))} />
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
                    {row.cells.map((cell, index) => <Td key={index}><OverviewCell cell={cell} /></Td>)}
                  </tr>
                ))}
              </tbody>
            </Table>
          </Panel>
          {manageAny && (
            // D8-E: J1 提现总开关和部署开关的值来自 /channels/overview，接线后替换「未提供」。
            <div id="section-related">
              <Fold title="相关开关" summary={"提现总开关 " + NA + " · 6 项部署设置"} explain="部署设置，这里只读。">
                <ConfigList label="相关开关">
                  <ConfigRow name="提现总开关" effect="关掉后不能发起新提现，还没交给打款服务的单暂停；已交出去的照常核对。" value={<StatusTag tone="neutral">{NA}</StatusTag>}
                    action={can("emergency_j1_read") ? <Link className="rd-link" href="/emergency/kill-switch">去紧急停用开关 →</Link> : undefined} />
                  <ConfigRow name="银行卡充值收款服务" value="服务商以部署配置为准" />
                  {["Cregis 接入模式", "普通订单充值路由", "三类购买充值路由", "链上出款许可", "HDPay 接入模式"].map((name) => <ConfigRow key={name} name={name} value={<StatusTag tone="neutral">{NA}</StatusTag>} />)}
                </ConfigList>
              </Fold>
            </div>
          )}
        </> : <>
          {killBar}
          {visibleGroups.length >= 3
            ? <GroupLayout items={navItems}>{visibleGroups.map((group) => <div key={group.id} id={"section-" + group.id}>{groupBody[group.id]()}</div>)}{logFold}</GroupLayout>
            : <div className="rd-config-groups d8-groups">{visibleGroups.map((group) => <div key={group.id} id={"section-" + group.id}>{groupBody[group.id]()}</div>)}{logFold}</div>}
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
