"use client";

/** 充值与收款对账四个区共用的小件：网址参数、要处理的数、金额写法、结果未知的提醒条。 */
import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Copy, PowerOff } from "lucide-react";
import { AdminIdentityInline, adminIdentityFullText, Button, Explain, IconButton, KeepText, Notice, ReleaseModal, StatusTag } from "@/app/components/rd";
import type { AdminIdentity } from "@/lib/admin/admin-identity";
import { businessZone } from "@/lib/admin/business-time";
import { isDOutcomeUnknownError } from "@/lib/admin/d-client";
import { ADMIN_ERROR_MESSAGES, displayAdminError } from "@/lib/admin/error-messages";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { useReach } from "@/lib/nav/use-reach";
import { RecoveryPanel, recoveryTitle, SettledLine, TechInfo, type RecoveryItem } from "@/app/components/domain-views/recovery-panel";
import { FundCheckButtons, FundClosureModal, FundRecoveryPanel, fundRecoveryStatus, type FundSettled } from "../fund-command-check";
import { checkFundCommand, d1RetryQueryBlock, fundCommandSettled, fundInvestigationAccess, type FundCommandRecord, type FundCommandEvidence, type FundInvestigationOutcome } from "@/lib/admin/fund-command-investigation";
import { eCommandClosureOffer } from "@/lib/admin/e-command-investigation";
import { isRetryExpired } from "@/lib/admin/pending-mutation-store";
import type { DCtx } from "./types";
import { amountDisplay } from "@/lib/format";
import { formatFixedAmount } from "./d-amount";

// 普通提示只解释业务原因。技术值不进标题、悬停文案或读屏标签，展开后仍能查原文。
export function D1ErrorInfo({ label, explanation, raw }: { label: string; explanation: ReactNode; raw: ReactNode }) {
  return <Explain label={label} content={<>
    {explanation}
    <details className="mt-2">
      <summary className="cursor-pointer">技术详情</summary>
      <div className="break-all whitespace-pre-wrap" data-mono>{raw}</div>
    </details>
  </>} />;
}

export function d1ReasonText(raw: string, fallback: string) {
  const reason = raw.trim();
  if (Object.hasOwn(ADMIN_ERROR_MESSAGES, reason)) return ADMIN_ERROR_MESSAGES[reason];
  // 保留支付商的中文说明及币种、网络，未翻译的代码和英文句子只留在技术详情。
  const prose = reason.replace(/\b(?:USDT|VND|BEP20|TRC20|ERC20|BSC|TRON|ETH|HDPAY|ALLPAY|VietQR|App|UVEL|CID)\b/gi, "")
    .replace(/(?:订单|付款单|充值单|交易)(?:编号|号)?[：:\s]*[A-Z]{2,12}-(?=[A-Z0-9-]*\d)[A-Z0-9-]+\b/g, "");
  return /[\u3400-\u9fff]/.test(prose) && !/[a-z_]/i.test(prose) ? reason : fallback;
}

export function D1Reason({ reason, message }: { reason: string; message: string }) {
  return <>{message}{message !== reason.trim() && <D1ErrorInfo label="查看原因说明"
    explanation="如需进一步核对，请提供订单编号和原始原因。" raw={reason} />}</>;
}

export type D1Section = "payments" | "bank" | "usdt" | "ledger";
/** Open deep-linked sections immediately; later switches retain the first read and its filters. */
export function useD1Opened(active: boolean) {
  const [opened, setOpened] = useState(active);
  useEffect(() => { if (active) setOpened(true); }, [active]);
  return active || opened;
}

/** Only the read trigger expires on Activity hide. The section, filters and rows stay mounted. */
export function useD1Visit(active: boolean) {
  const [visited, setVisited] = useState(active);
  useLayoutEffect(() => () => setVisited(false), []);
  useLayoutEffect(() => { if (active) setVisited(true); }, [active]);
  return active || visited;
}

/** One header spinner, independent write gates for each read. */
export const D1Reading = createContext<(change: number) => void>(() => {});
export const D1RetryReadBlock = createContext<string | undefined>(undefined);
export function useD1Reading(loading: boolean) {
  const report = useContext(D1Reading);
  useLayoutEffect(() => {
    if (!loading) return;
    report(1);
    return () => report(-1);
  }, [loading, report]);
}

export const D1_SECTIONS: readonly D1Section[] = ["payments", "bank", "usdt", "ledger"];
export const D1_SECTION_NAME: Record<D1Section, string> = { payments: "订单付款", bank: "银行卡充值", usdt: "USDT 充值", ledger: "充值流水与对账" };
const RETURN_LABEL: Record<D1Section, string> = { payments: "返回订单付款", bank: "返回银行卡充值", usdt: "返回 USDT 充值", ledger: "返回充值流水与对账" };

/** 客户端返回时地址栏还可能停在详情页。各列表从目标路由初始化，后续只写回已应用条件。 */
export function useD1Params() {
  const params = useSearchParams();
  function readParam(name: string, allowed?: readonly string[]): string | null {
    if (name === "sub" && params?.get("tab") !== "usdt") return null;
    const value = params?.get(name) ?? null;
    return value !== null && (!allowed || allowed.includes(value)) ? value : null;
  }
  function readPage(name: string, fallback = 1): number {
    const value = Number(readParam(name));
    return Number.isSafeInteger(value) && value >= 1 ? value : fallback;
  }
  return { readParam, readPage, writeParams };
}

/** 归集与转入两张表各自记住网络，默认网络不写入网址。 */
export function useD1Network<T extends string>(key: "forwardNetwork" | "prepNetwork", allowed: readonly T[]) {
  const { readParam } = useD1Params();
  const [network, setNetwork] = useState<T | "BEP20">(() => allowed.find(value => value === readParam(key)) ?? "BEP20");
  useEffect(() => {
    writeParams({ [key]: network === "BEP20" ? null : network });
  }, [key, network]);
  return [network, setNetwork] as const;
}

/** 替换写入，不增加浏览器历史；别的参数（比如临时的 theme）原样留着（SPM-12、X19）。 */
export function writeParams(values: Record<string, string | number | null>) {
  const url = new URL(window.location.href);
  Object.entries(values).forEach(([name, value]) => {
    if (value === null || value === "") url.searchParams.delete(name);
    else url.searchParams.set(name, String(value));
  });
  // A retained USDT pane also reconnects its URL effect when another section is visible.
  if ("sub" in values && url.searchParams.get("tab") !== "usdt") url.searchParams.delete("sub");
  // Let Next synchronize useSearchParams and copy its own history state.
  if (url.href !== window.location.href) window.history.replaceState(null, "", url);
}

/** 一个区里要人处理的数：读到的数（capped 是数到了上限）、读不到；undefined 是还在读。 */
export type D1Count = { n: number; capped?: boolean } | "failed" | undefined;
export const countText = (count: D1Count): number | string | undefined =>
  count === undefined ? undefined : count === "failed" ? "—" : count.capped ? `${count.n}+` : count.n;

/** 这个区有哪些别的区该知道的事：没保存的修改、结果未知、待审批。 */
export type D1Activity = readonly string[];

export function d1MakerLabel(name: string | null | undefined, fallback: string, own = false): string {
  return `${name ?? fallback}${own ? "（你）" : ""}`;
}

export function d1MakerText(identity: AdminIdentity | null | undefined, name: string | null | undefined, fallback: string, own = false): string {
  return `${adminIdentityFullText(identity, d1MakerLabel(name, fallback, false))}${own ? "（你）" : ""}`;
}

export function D1MakerInline({ identity, name, fallback, own = false, clip = false, wrap = true, showTitle }: {
  identity?: AdminIdentity | null;
  name: string | null | undefined;
  fallback: string;
  own?: boolean;
  clip?: boolean;
  wrap?: boolean;
  showTitle?: boolean;
}) {
  return <><AdminIdentityInline identity={identity} fallback={d1MakerLabel(name, fallback, false)} clip={clip} wrap={wrap} showTitle={showTitle} />{own ? "（你）" : ""}</>;
}

/** USDT 金额按全站写法（amountDisplay）：千分位，后端给的十进制照写、去掉末尾 0，整数不写小数点，不舍入；数字保留原来的上限 6 位。 */
export function usdt(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") return Number.isFinite(value) ? amountDisplay(value, 6) : "—";
  return /^-?\d+(?:\.\d+)?$/.test(value.trim()) ? amountDisplay(value) : value;
}

/** 列表格子里的金额按类别上色（06 VS-17）：往来的钱青（flow），持有的钱金（hold），0 淡一档；「—」和不是数字的文字不上色。传已经格式化好的金额（usdt、vnd 的结果）。 */
export function catAmount(text: string, kind: "flow" | "hold"): ReactNode {
  if (!/^[+-]?[\d,]+(?:\.\d+)?$/.test(text)) return text;
  return <span className={`rd-cat-${kind}${/^[+-]?0$/.test(text) ? " rd-cat-zero" : ""}`}>{text}</span>;
}

/** 表格金额列统一小数位（M-04、DESIGN-CORE 红线 3）：同一列统一小数位，极小非零写「小于 0.01」，完整未舍入原值放 title 和 aria-label。 */
export function fixedCatAmount(
  value: number | string | null | undefined,
  kind: "flow" | "hold",
  options: { decimals?: number; currency?: string; signed?: boolean } = {},
): ReactNode {
  const { decimals = 2, currency = "USDT", signed = false } = options;
  const res = formatFixedAmount(value, { decimals, currency, signed });
  if (res.empty) return "—";
  return (
    <span className={`rd-cat-${kind}${res.isZero ? " rd-cat-zero" : ""}`} title={res.full} aria-label={res.full}>
      {res.display}
    </span>
  );
}

/** 越南盾整数金额。 */
export function vnd(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const text = typeof value === "number" ? String(Math.trunc(value)) : value.trim();
  return /^\d+$/.test(text) ? text.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : text;
}

export const zoneLabel = () => businessZone().label;

/** 单号中间省略（ST-03）：宽屏完整展示，1024 窄屏容器收紧首列时保留前段与末 6 位，悬停和聚焦看全文。 */
export function MidId({ value, tail = 6 }: { value: string; tail?: number }) {
  if (value.length <= tail + 6) return <>{value}</>;
  return (
    <span className="d-mid-id">
      <span className="d-mid-head rd-cell-clip">{value.slice(0, -tail)}</span>
      <span className="d-mid-tail">{value.slice(-tail)}</span>
    </span>
  );
}

/** 长值的种类（05 TX-29）：address 链上地址前 6 后 4；hash 交易哈希前 8 后 6，区块哈希、证据摘要也是哈希，同样写；
 * whole 不省略，只给复制：收款服务 CID 最长 19 位放得下（TX-29），凭证编号照单号完整写（TX-28）。 */
export type LongValueKind = "address" | "hash" | "whole" | "wallet-summary";
const LONG_KEEP: Record<LongValueKind, readonly [number, number] | null> = { address: [6, 4], hash: [8, 6], whole: null, "wallet-summary": [6, 8] };

/** 按种类省略后的文字（TX-29），表格格子和 LongValue 共用同一个长度；不比省略后长的值原样返回。 */
export function longText(value: string, kind: LongValueKind): string {
  const keep = LONG_KEEP[kind];
  if (!keep) return value;
  const separator = kind === "wallet-summary" ? "****" : "…";
  const prefixLength = keep[0] + (kind === "wallet-summary" && /^0x/i.test(value) ? 2 : 0);
  return value.length <= prefixLength + keep[1] + separator.length
    ? value
    : `${value.slice(0, prefixLength)}${separator}${value.slice(-keep[1])}`;
}

/** 地址、哈希这类长值：中间省略，悬停看全值，旁边能复制完整值（TX-29）；截断只在显示，提交和查询照旧用完整值。
 * 字号、颜色跟所在的值走（键值和确认框里是值的写法，VS-54、VS-100），只换等宽字体（VS-52）。不比省略后长的值（含「—」）原样写。
 * tip：表格格子和记录列表里传，复制按钮的提示带上全值，键盘 Tab 到复制按钮就能看到全值（ST-04、CP-35），格子不多一个 Tab 停靠点。 */
export function LongValue({ value, label, kind, tip }: { value: string; label: string; kind: LongValueKind; tip?: boolean }) {
  const [copied, setCopied] = useState("");
  const display = longText(value, kind);
  if (value === "—" || kind !== "whole" && display === value) return <>{value}</>;
  return (
    <span className="d1-long-value">
      {kind !== "whole" ? <><span title={value} aria-hidden>{display}</span><span className="rd-sr-only">{value}</span></> : <span>{value}</span>}
      <IconButton aria-label={tip ? `${copied || `复制${label}`} ${value}` : copied || `复制${label}`} onClick={() => {
        if (!navigator.clipboard) { setCopied("复制失败，请从提示里手动选择"); return; }
        void navigator.clipboard.writeText(value).then(() => setCopied(`已复制${label}`), () => setCopied("复制失败，请从提示里手动选择"));
      }}><Copy size={14} aria-hidden /></IconButton>
    </span>
  );
}

/** 开关现在开还是关：开绿，关灰，紧急停用后红（D1 颜色表）。 */
export function SwitchTag({ on, stopped, children }: { on: boolean; stopped?: boolean; children: ReactNode }) {
  if (stopped) return <StatusTag tone="danger" icon={PowerOff}>{children}</StatusTag>;
  return on ? <StatusTag tone="ok">{children}</StatusTag> : <StatusTag tone="neutral" icon={PowerOff}>{children}</StatusTag>;
}

export type D1PendingItem = {
  /** 命令号。 */
  key: string;
  /** 原操作的名字，写进标题和解除框。 */
  label: string;
  createdAt: number;
  /** 还能重试时写在发出时间后面的话；过了重试时限写 blocked。 */
  hint: ReactNode;
  /** 只能核对、不能重试的原请求（例如会打开 TRC20）：为什么不能重试，写在行上常显，下一步由面板按查询状态补上（OP-126）。 */
  onlyCheck?: string;
  /** 现在不能重试的原因：过了时限、没有权限。 */
  blocked?: string;
  /** 临时读取门槛不改变原操作的重试资格。 */
  readBlock?: string;
  /** 过了 24 小时重试时限：标签写「已过期」，和别的页同一个说法。 */
  expired?: boolean;
  /** 首次发送时保存的可信来源；旧记录不按当前登录人补造。 */
  record?: FundCommandRecord;
  auditHref?: string;
  /** 读回这条对象的现状，返回写给人看的一句话。 */
  verify?: () => Promise<ReactNode>;
  /** 按原操作者、操作和命令号查询原操作（OP-95）。line 写给人看；settled 表示查到已执行、记录已解除。 */
  queryOriginal?: () => Promise<{ line: ReactNode; settled?: boolean }>;
  /** 此条只能刷新汇总，确认框不能承诺读取对象。 */
  summaryOnly?: boolean;
  /** 按原操作重发。后端不按命令号去重的操作不给：再发可能再执行一次，只能读回核对（OP-94）。 */
  retry?: (missingCommandKey?: string) => Promise<unknown>;
  /** 有可核实的原提案结论时复用本地解除框。 */
  releaseExplanation?: string;
  /** 原样重试被明确拒绝后，人核实过原操作再放开本页的锁，不发请求。 */
  release: () => void;
  after: () => void;
};

const unknownOutcome = (error: unknown) => isDOutcomeUnknownError(error)
  || (typeof error === "object" && error !== null && (error as { unknownOutcome?: unknown }).unknownOutcome === true);

/** 结果未知后冻结当前确认框，后续按页首这条原命令的恢复入口处理。 */
export function withD1Recovery(
  open: DCtx["openActionConfirm"],
  findItem: (commandKey?: string) => D1PendingItem | undefined,
): DCtx["openActionConfirm"] {
  return request => {
    let unresolved: Error | undefined;
    const run: typeof request.run = async (...args) => {
      if (unresolved) throw unresolved;
      try {
        return await request.run(...args);
      } catch (error) {
        if (error instanceof Error && unknownOutcome(error)) {
          unresolved = error;
          const item = findItem(isDOutcomeUnknownError(error) ? error.commandKey : undefined);
          error.message = item?.onlyCheck ? item.onlyCheck
            : item?.record || item?.queryOriginal ? "结果未知，可能已经生效。关闭后到页面上方「查询原操作」核对；查不到时再「按原操作重试」。"
            : !item?.verify || item.summaryOnly ? "结果未知，可能已经生效。不要重复操作，到操作记录与审批核对。"
            : item.retry && !item.blocked ? "结果未知，可能已经生效。关闭后到页面上方「读取现在的值」核对，或「按原操作重试」。"
            : "结果未知，可能已经生效。关闭后到页面上方「读取现在的值」核对，再到操作记录与审批看它执行没有。";
          open({ ...request, run, inputsFrozen: true, buttonDisabledReason: "结果未知，先关闭这个框，到页面上方核对" });
        }
        throw error;
      }
    };
    open({ ...request, run });
  };
}

/**
 * 面板问号里的说明：带原请求出处的记录先查询原操作、过了时限核查结案；
 * 没有出处的（升级前留下的、这类操作查不了的）只能读现在的值参考，不能据此认定原操作的结果。
 * 没有一条能按原操作重试时（没有写权限、过了时限、这类操作不能重发），不提重试，只写这时能做的事（OP-124、ST-39）。
 */
function recoveryExplain(items: readonly D1PendingItem[]) {
  const queryable = items.some(item => item.record || item.queryOriginal);
  const legacy = items.some(item => !item.record && !item.queryOriginal);
  // 只有带「读取现在的值」按钮（verify）的记录才能这样提示；D8 提案这类没有它的，只指向操作记录与审批。
  const legacyReadable = items.some(item => !item.record && !item.queryOriginal && item.verify);
  const retryable = items.some(item => item.retry && !item.blocked);
  const closable = items.some(item => item.record && fundInvestigationAccess(item.record).canSubmit);
  return <>
    <p>这些操作发出后没收到明确结果，可能已经生效。有结果前，相关对象不能再操作。</p>
    {queryable && (retryable
      ? <p>先查询原操作；按原操作重试只发原内容，不会重复执行。不能再重试时，按查到的结果核查结案。</p>
      : <p>先查询原操作，以查到的结果为准；{closable ? "按查到的结果核查结案。" : "结论到操作记录与审批核对。"}</p>)}
    {legacy && (retryable
      ? <p>查不了原结果的记录：现在的值只能参考，不能据此认定原操作成没成；按原操作重试，或到操作记录与审批核对。</p>
      : legacyReadable
        ? <p>查不了原结果的记录：可以「读取现在的值」参考，但不能据此认定原操作成没成；结论到操作记录与审批核对。</p>
        : <p>查不了原结果的记录：结论到操作记录与审批核对；看不到那一页的，请有查看权限的同事核对。</p>)}
  </>;
}

/** 只能核对的原请求那一行：原因在前，下一步按有没有查询、查到什么写（OP-93、OP-95）。 */
function onlyCheckLine(item: D1PendingItem, reason: string, status: { label: string; line: string } | undefined) {
  const head = /[。；]$/.test(reason) ? reason : `${reason}。`;
  if (!status) return head + (item.verify ? "点「读取现在的值」核对现状，再到操作记录与审批看它执行没有。" : "到操作记录与审批看它执行没有。");
  if (status.label === "结果未知") return `${head}先查询原操作${item.verify ? "，再点「读取现在的值」核对现状" : ""}，或到操作记录与审批核对。`;
  if (status.label === "已处理") return `${head}后台已处理，看不出成没成；${item.verify ? "点「读取现在的值」后" : ""}到操作记录与审批核对。`;
  return head + status.line;
}

/** 已有结论、但还要人接着处理的记录（例如核实被拒、原输入还留着的复核）：一行提示加页面给的下一步按钮。 */
export type D1ConcludedRow = { key: string; label: string; text: string; action?: ReactNode };

/**
 * 结果未知的写操作，所在页签顶部常显（OP-93）。只能按原操作重试（OP-94）；重试被后端明确拒绝后才出现「解除待确认」，
 * 后端不按命令号去重的操作只读回事实，不给重试或解除，记录保留到关标签页（决定 03）。解除只清本地记录，不发请求（OP-153）。
 */
export function PendingNotices({ items, disabled, concluded = [], hideBlockedRetry }: { items: readonly D1PendingItem[]; disabled?: boolean; concluded?: readonly D1ConcludedRow[]; hideBlockedRetry?: boolean }) {
  const reach = useReach();
  const sectionReadBlock = useContext(D1RetryReadBlock);
  const [running, setRunning] = useState("");
  const [releasable, setReleasable] = useState<readonly string[]>([]);
  const [notes, setNotes] = useState<Record<string, ReactNode>>({});
  const [releasing, setReleasing] = useState<D1PendingItem | null>(null);
  const [closing, setClosing] = useState<D1PendingItem | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, FundInvestigationOutcome>>({});
  const [settled, setSettled] = useState<FundSettled[]>([]);
  const [hiddenConcluded, setHiddenConcluded] = useState<readonly string[]>([]);
  useLayoutEffect(() => () => {
    setReleasing(null);
    setClosing(null);
  }, []);
  const shownConcluded = concluded.filter(row => !hiddenConcluded.includes(row.key));
  if (!items.length && !releasing && !settled.length && !shownConcluded.length) return null;
  const note = (key: string, text: ReactNode) => setNotes((current) => ({ ...current, [key]: text }));
  const check = async (item: D1PendingItem, evidence?: FundCommandEvidence) => {
    if (!item.record) return;
    setRunning(item.key);
    try {
      const receipt = await checkFundCommand(item.record, evidence);
      setOutcomes(current => ({ ...current, [item.key]: { receipt } }));
      if (fundCommandSettled(receipt)) {
        item.release();
        setSettled(current => [...current.filter(row => row.key !== item.key), { key: item.key, label: item.label, status: receipt!.originalStatus }]);
        item.after();
      }
    } catch (error) {
      setOutcomes(current => ({ ...current, [item.key]: { error: displayAdminError(error) } }));
      if (evidence) throw error;
    } finally { setRunning(""); }
  };
  const missingKey = (item: D1PendingItem) => {
    const outcome = outcomes[item.key];
    return outcome && "receipt" in outcome && outcome.receipt === null ? item.key : undefined;
  };
  const retry = async (item: D1PendingItem) => {
    const checked = missingKey(item);
    if (!item.retry || item.blocked || item.readBlock || sectionReadBlock || d1RetryQueryBlock(item.record, checked)) return;
    setRunning(item.key);
    setReleasable((current) => current.filter((key) => key !== item.key));
    try {
      await item.retry(checked);
      note(item.key, "");
    } catch (error) {
      if (item.record && unknownOutcome(error)) {
        setOutcomes(current => { const next = { ...current }; delete next[item.key]; return next; });
      }
      if (isPermissionDenied(error)) announcePermissionDenied();
      if (isExplicitRejection(error)) {
        const reason = displayAdminError(error);
        note(item.key, item.record ? reason : `重试被拒：${reason} 这说明不了原操作的结果，先核实原操作，再决定要不要解除。`);
        setReleasable((current) => [...current, item.key]);
      } else if (item.record) note(item.key, displayAdminError(error));
      else if (unknownOutcome(error)) note(item.key, "重试结果仍未知，原操作继续保留。");
      else note(item.key, `这次没查到结果：${displayAdminError(error)} 原操作记录继续保留。`);
    } finally {
      setRunning("");
      item.after();
    }
  };
  const query = async (item: D1PendingItem) => {
    if (!item.queryOriginal) return;
    setRunning(`query:${item.key}`);
    try {
      const { line, settled: done } = await item.queryOriginal();
      note(item.key, line);
      if (done) setSettled(current => [...current.filter(row => row.key !== item.key), { key: item.key, label: item.label, status: "SUCCEEDED", text: typeof line === "string" ? line : undefined }]);
    } catch (error) {
      note(item.key, `查询失败：${displayAdminError(error)} 记录继续保留，可以再查一次。`);
    } finally {
      setRunning("");
      item.after();
    }
  };
  const verify = async (item: D1PendingItem) => {
    if (!item.verify) return;
    setRunning(item.key);
    try {
      note(item.key, await item.verify());
    } catch (error) { note(item.key, `读取失败：${displayAdminError(error)} 记录继续保留。`); }
    finally { setRunning(""); }
  };
  // 「到操作记录与审批核对」放在面板底栏，不用展开就看得到；同一个去处只放一次。
  const auditLinks = [...new Set(items.map((item) => item.auditHref).filter((href): href is string => !!href && reach(href, "platform_a2_read")))]
    .map((href) => <Link key={href} className="rd-link" href={href}>到操作记录与审批核对</Link>);
  return (
    <>
      {shownConcluded.map(row => <SettledLine key={row.key} label={row.label} text={row.text} action={row.action}
        onDismiss={() => setHiddenConcluded(current => [...current, row.key])} />)}
      <FundRecoveryPanel rows={[]} settled={settled} onDismissSettled={key => setSettled(current => current.filter(row => row.key !== key))} />
      <RecoveryPanel title={recoveryTitle(items.length)} explainLabel="结果未知怎么处理"
        explain={recoveryExplain(items)}
        foot={auditLinks.length ? auditLinks : undefined}
        items={items.map((item): RecoveryItem => {
          const hint = item.retry ? item.blocked ?? item.hint : item.hint;
          const refused = item.retry && releasable.includes(item.key);
          const expired = item.expired ?? (!!item.record && isRetryExpired(item.record));
          const outcome = outcomes[item.key];
          const retryBlock = item.blocked ?? d1RetryQueryBlock(item.record, missingKey(item));
          const status = item.record ? fundRecoveryStatus({ record: item.record, outcome, expired, canRetry: !!item.retry && !retryBlock }) : undefined;
          const canClose = refused && item.record && fundInvestigationAccess(item.record).canSubmit
            && eCommandClosureOffer(outcome, expired).conclusions.length > 0;
          const rejectedLine = canClose ? "重试被拒绝。先核实原操作，再点「核查结案」。" : "重试被明确拒绝；核实原操作后可以解除。";
          // 被拒后又查了原操作：查询失败或查到回执时按查到的写，标签和这句不再盖住它（OP-82、ST-34）。
          const showRefused = refused && (!item.record || !outcome || ("receipt" in outcome && outcome.receipt === null));
          // 查到原操作还在执行时不给解除（OP-93 第 6 条），等它有结论。
          const stillRunning = !!outcome && "receipt" in outcome && outcome.receipt?.originalStatus === "PROCESSING";
          return {
            key: item.key, object: item.label, createdAt: item.createdAt,
            tag: <StatusTag tone={showRefused ? "danger" : status?.tone ?? "warn"}>{showRefused ? "重试被拒绝" : status?.label ?? (item.expired ? "已过期" : "结果未知")}</StatusTag>,
            // 没有「按原操作重试」的记录（这类操作不能重发，或被业务规则挡住）：查到已处理时不叫人去重试。
            line: item.releaseExplanation ?? (showRefused ? rejectedLine : item.onlyCheck ? onlyCheckLine(item, item.onlyCheck, status)
              : (status?.label === "已处理" && (!item.retry || retryBlock) && !expired ? `后台已处理，看不出成没成；这条不能按原操作重试，${item.verify ? "读取现在的值后" : ""}到操作记录与审批核对。` : status?.line) ?? (item.retry ? item.expired ? "超过 24 小时不能再重试，到操作记录与审批核对。" : item.blocked ? `${item.blocked}。` : item.queryOriginal ? "可以按原操作重试，不会重复执行。" : "查不了原结果，先读取现在的值参考。" : item.verify ? "查不了原结果，现在的值只能参考。" : "查不了原结果，到操作记录与审批核对。")),
            note: notes[item.key],
            actions: <>
              {item.record && <FundCheckButtons record={item.record} outcome={outcome} expired={expired} busy={disabled || !!running} checking={running === item.key}
                onCheck={() => void check(item)} onClose={() => setClosing(item)} />}
              {item.queryOriginal && <Button size="sm" loading={running === `query:${item.key}`} disabled={disabled || (!!running && running !== `query:${item.key}`)} onClick={() => void query(item)}>查询原操作</Button>}
              {item.verify && <Button size="sm" disabled={disabled || !!running} onClick={() => void verify(item)}>读取现在的值</Button>}
              {item.retry && !(hideBlockedRetry && item.blocked) && <Button size="sm" loading={running === item.key} disabled={disabled || (!!running && running !== item.key)} disabledReason={retryBlock ?? item.readBlock ?? sectionReadBlock} onClick={() => void retry(item)}>按原操作重试</Button>}
              {(item.releaseExplanation || refused && !canClose && !stillRunning) && <Button size="sm" disabled={disabled || !!running} onClick={() => setReleasing(item)}>核实后解除</Button>}
            </>,
            detail: <p><KeepText text="可能已经生效。" />{typeof hint === "string" ? <KeepText text={/[。；]$/.test(hint) ? hint : `${hint}。`} /> : hint}</p>,
            tech: <TechInfo commandKey={item.key} />,
          };
        })} />
      {releasing && (
        <ReleaseModal label={releasing.label} onCancel={() => setReleasing(null)}
          explain={releasing.releaseExplanation ?? "重试被明确拒绝后，先到操作记录核实原操作。原操作的锁定不变。"}
          onConfirm={() => { releasing.release(); setReleasing(null); releasing.after(); }} />
      )}
      {closing?.record && <FundClosureModal label={closing.label} createdAt={closing.createdAt}
        offer={eCommandClosureOffer(outcomes[closing.key], closing.expired ?? isRetryExpired(closing.record))}
        onClose={() => setClosing(null)} onSubmit={async evidence => { await check(closing, evidence); setClosing(null); }} />}
    </>
  );
}

/** 跨区提醒：别的区有没保存的修改、结果未知、待审批时，在页签上方说一声，带「返回…」。 */
export function CrossAreaNotice({ rows, onGo }: { rows: readonly { section: D1Section; lines: D1Activity }[]; onGo: (section: D1Section) => void }) {
  if (!rows.length) return null;
  return (
    <Notice tone="warn" title="别的页签有事没做完">
      {rows.map((row) => (
        <div key={row.section} className="rd-toolbar">
          <span>{D1_SECTION_NAME[row.section]}：{row.lines.join("；")}</span>
          <Button size="sm" variant="ghost" onClick={() => onGo(row.section)}>{RETURN_LABEL[row.section]}</Button>
        </div>
      ))}
    </Notice>
  );
}
