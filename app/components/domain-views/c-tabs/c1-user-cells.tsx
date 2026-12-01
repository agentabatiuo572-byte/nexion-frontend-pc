"use client";

/**
 * C1 用户列表的格子（boards 01A、02，排法 A；规范 03 ST-76 主次三档、05 TX-26 列表短时间）。
 * 只管显示：页面把读到的值传进来，这里不读回包、不判断权限。资金块的叶状态按 B153 现有前端规则（M1 名单同一套）：
 * READY / PARTIAL 写值，UNKNOWN / ERROR 写「—」并在悬停写原因，FORBIDDEN 写「无权限」。
 */
import { Ban, CheckCircle2, CircleHelp, Lock, OctagonX, Snowflake, TriangleAlert, UserRound, UserRoundX } from "lucide-react";
import { Cell, IconCell, IconTip } from "@/app/components/rd";
import type { InviterView } from "@/app/components/invitation/invitation-view";
import { amountDisplay, fmtNum } from "@/lib/format";
import { businessDay, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { fundReasonText, type FundReasonCode, type ListFundPath, type SupportListFunds } from "@/lib/admin/support-funds";
import type { SupportAdvisor } from "@/lib/admin/support-advisor-contract";
import { ASSIGNMENT_SOURCE_LABELS } from "@/lib/admin/support-advisor-contract";

/**
 * 列表短时间（TX-26）：今年写「11-30 09:12」，往年带年份；悬停看到分钟的完整时间。「今年」按业务时区。
 * TODO(listtime): 全站列表短时间的共用件（feat/list-time-short）合入后换成它，这里不改共用的 business-time。
 */
export function ListTime({ value }: { value: unknown }) {
  const full = formatBusinessTimeCompact(value, "");
  if (!full) return <span className="rd-weak">—</span>;
  const short = full.startsWith(`${businessDay().slice(0, 4)}-`) ? full.slice(5) : full;
  return <time className="c1-time" dateTime={full.replace(" ", "T")} title={full}>{short}</time>;
}

type StatusView = { label: string; tone: string; icon: typeof CheckCircle2; tip: string };
/** 状态图标和悬停的两句话（TX-39：这个状态是什么意思；下一步去哪、谁来处理）。 */
const STATUS_VIEW: Record<string, StatusView> = {
  ACTIVE: { label: "正常", tone: "neutral", icon: CheckCircle2, tip: "正常：账户能正常使用。" },
  FROZEN: { label: "冻结", tone: "warn", icon: Snowflake, tip: "冻结：不能登录 App，待处理的提现一起冻结。原因和处理到「账户操作」看。" },
  RESTRICTED: { label: "受限", tone: "warn", icon: Lock, tip: "受限：部分功能受限。原因和处理到用户详情、「账户操作」看。" },
  BANNED: { label: "封禁", tone: "danger", icon: OctagonX, tip: "封禁：账户已封禁。原因和处理到用户详情、「账户操作」看。" },
  DISABLED: { label: "已注销", tone: "done", icon: Ban, tip: "已注销：用户已注销，资料已匿名。不能再修改邀请人。" },
};
const STATUS_UNKNOWN: StatusView = { label: "状态未知", tone: "warn", icon: CircleHelp, tip: "状态未知：暂时无法确认账户状态。到用户详情核对。" };
export const statusView = (value: unknown) => STATUS_VIEW[String(value ?? "").toUpperCase()] ?? STATUS_UNKNOWN;

/** 「状态 · 等级」一格：状态图标（可聚焦，悬停看意思）+「L1 · V2」（普通档）。 */
export function StatusLevelCell({ status, level }: { status: unknown; level: string }) {
  const view = statusView(status);
  const Icon = view.icon;
  return <IconCell label={`状态：${view.label}`} tip={view.tip} tone={view.tone} icon={<Icon size={16} strokeWidth={1.9} aria-hidden />}
    after={<span className="c1-level">{level}</span>} />;
}

/**
 * 邀请人五态（PLAN §3.6）：有且能点（直下划线，点开邀请人资料，不触发整行）、有但不能点（悬停写原因）、无（「无」，有含义的值，TX-31）、已删除、无法确认。
 * blockedNote：有邀请人但不能点时写的原因（账号不能打开详情、系统还没升级、不在客服范围）。
 */
export function InviterIconCell({ view, href, blockedNote, unknownNote }: { view: InviterView | undefined; href?: string; blockedNote?: string; unknownNote?: string }) {
  if (!view) return <span className="rd-weak">—</span>;
  if (view.kind === "none") return <span className="c1-none">无</span>;
  if (view.kind === "deleted") {
    return <IconCell label={`邀请人 ${view.userNo} 已删除`} tip={`${view.userNo} · 已删除`} tone="weak" icon={<UserRoundX size={16} strokeWidth={1.9} aria-hidden />} />;
  }
  if (view.kind === "unknown") {
    return <IconCell label="邀请人无法确认" tip={`无法确认邀请人：${unknownNote ?? view.note}`} tone="warn" icon={<TriangleAlert size={16} strokeWidth={1.9} aria-hidden />} />;
  }
  const who = [view.nickname?.trim(), view.userNo].filter(Boolean).join(" ");
  const icon = <UserRound size={16} strokeWidth={1.9} aria-hidden />;
  return href
    ? <IconCell label={`邀请人 ${who}，打开资料`} tip={`${who} · 点开看资料`} href={href} icon={icon} />
    : <IconCell label={`邀请人 ${who}`} tip={blockedNote ? `${who} · ${blockedNote}` : who} icon={icon} />;
}

/**
 * 专属客服名放不下时中间省略，留最后一个词（Ng…Hương），一格只有一个省略号；悬停看全文（boards 实现说明 8）。
 * 第二行是怎么分到的（次要档）。
 */
export function AdvisorShortCell({ advisor }: { advisor: SupportAdvisor }) {
  if (advisor.state === "UNBOUND") return <span className="c1-sub">暂无专属客服</span>;
  const name = advisor.agentName.trim();
  const cut = name.lastIndexOf(" ");
  const main = cut > 0
    ? <span className="c1-mid" title={name}><span className="c1-mid-head">{name.slice(0, cut)}</span><span className="c1-mid-tail">{name.slice(cut + 1)}</span></span>
    : name;
  return <Cell title={name} main={main} sub={advisor.source ? ASSIGNMENT_SOURCE_LABELS[advisor.source] : undefined} />;
}

/** 资金块一个叶子：值、「—」加原因、或「无权限」。 */
type Piece = { kind: "value"; text: string; zero: boolean } | { kind: "dash"; why: string } | { kind: "denied" };
const ready = (funds: SupportListFunds, path: ListFundPath) => funds.fieldStatuses[path] === "READY" || funds.fieldStatuses[path] === "PARTIAL";
const why = (funds: SupportListFunds, paths: ListFundPath[]) => fundReasonText(paths.map((path) => funds.reasons[path]).find(Boolean) as FundReasonCode | undefined);
const zeroAmount = (value: string) => /^-?0+(?:\.0+)?$/.test(value);
function piece(funds: SupportListFunds, paths: ListFundPath[], value: string | null | undefined): Piece {
  if (paths.some((path) => funds.fieldStatuses[path] === "FORBIDDEN")) return { kind: "denied" };
  if (paths.every((path) => ready(funds, path)) && value !== null && value !== undefined) return { kind: "value", text: value, zero: zeroAmount(value) };
  return { kind: "dash", why: why(funds, paths) };
}
/** 「—」可聚焦，悬停和聚焦都出原因（ST-45、CP-45）。 */
function Dash({ why: reason }: { why: string }) {
  return <IconTip label={reason}><span className="c1-dash" tabIndex={0} aria-label={`— ${reason}`}>—</span></IconTip>;
}
const Denied = () => <span className="rd-weak">无权限</span>;

/** 可用余额：USDT 一行（主档，加粗），UVT 第二行（次要档）。旧后端没有资金块时传 legacy（walletUsdt、walletNex）。 */
export function BalanceCell({ funds, legacy, alone }: { funds?: SupportListFunds; legacy?: { usdt: string | null; uvt: string | null }; alone?: boolean }) {
  if (funds?.status === "ERROR") {
    // 只有这一行失败（上方没有横幅）时用橙黄提醒；整表失败时上方已有横幅，格内弱色（层级表修订第 4 条）。都不用红。
    return <IconTip label="这一行资金加载失败，点「刷新」重试。"><span className="c1-failed" data-alone={alone ? "" : undefined} tabIndex={0}>加载失败</span></IconTip>;
  }
  const usdt: Piece = funds ? piece(funds, ["usdtAvailable"], funds.usdtAvailable) : legacy?.usdt != null ? { kind: "value", text: legacy.usdt, zero: zeroAmount(legacy.usdt) } : { kind: "dash", why: "" };
  const uvt: Piece = funds ? piece(funds, ["uvtAvailable"], funds.uvtAvailable) : legacy?.uvt != null ? { kind: "value", text: legacy.uvt, zero: zeroAmount(legacy.uvt) } : { kind: "dash", why: "" };
  // 缺钱包时两行都只写「—」，不带币种，悬停同一句原因（文案 F16）。
  const line = (value: Piece, unit: string) => value.kind === "value"
    ? <span className={value.zero ? "rd-weak" : "c1-amt"}>{amountDisplay(value.text)} <small className="c1-unit">{unit}</small></span>
    : value.kind === "denied" ? <Denied /> : value.why ? <Dash why={value.why} /> : <span className="rd-weak">—</span>;
  return <span className="c1-two c1-num"><span className="c1-main c1-strong">{line(usdt, "USDT")}</span><span className="c1-sub">{line(uvt, "UVT")}</span></span>;
}

/**
 * 提现中：金额是这一行唯一的资金按钮，打开资金明细（落在「提现中」段，决定 1-7）；第二行笔数和「另 n 笔未知」。
 * 只有状态未知的单：金额「—」（悬停原因）仍是打开资金明细的按钮（codex F01），第二行「n 笔状态未知」。确证 0：「0」和「0 笔」。
 */
export function UnfinishedCell({ funds, name, onOpen }: { funds?: SupportListFunds; name: string; onOpen: () => void }) {
  if (!funds || funds.status === "ERROR") return <span className="rd-weak">—</span>;
  const u = funds.unfinished;
  const amount = piece(funds, ["unfinished.count", "unfinished.principalTotalUsdt"], u?.principalTotalUsdt);
  const count = u?.count ?? null;
  const unknown = u?.unknownCount ?? 0;
  if (amount.kind === "denied") return <Denied />;
  if (amount.kind === "dash") {
    const open = unknown > 0
      ? <IconTip label={amount.why}><button type="button" className="c1-fund-open rd-weak" aria-label={`${name}的提现中金额暂时无法确认，${fmtNum(unknown)} 笔状态未知，打开资金明细`}
        onClick={(event) => { event.stopPropagation(); onOpen(); }}>—</button></IconTip>
      : <Dash why={amount.why} />;
    return <span className="c1-two c1-num"><span className="c1-main">{open}</span>{unknown > 0 && <span className="c1-sub c1-warn">{fmtNum(unknown)} 笔状态未知</span>}</span>;
  }
  // 列表格写已批的短句「另 n 笔未知」（copy.md 01A）：写全「状态未知」这一列要宽 26px，1440 满列会横滚；悬停看全句，资金明细和详情写全。
  const sub = <>{fmtNum(count ?? 0)} 笔{unknown > 0 && <> · <span className="c1-warn" title={`另 ${fmtNum(unknown)} 笔提现状态暂时无法确认，不算进金额`}>另 {fmtNum(unknown)} 笔未知</span></>}</>;
  return (
    <span className="c1-two c1-num">
      <span className="c1-main"><button type="button" className={amount.zero ? "c1-fund-open rd-weak" : "c1-fund-open"} aria-label={`${name}的提现中 ${amountDisplay(amount.text)} USDT，打开资金明细`}
        onClick={(event) => { event.stopPropagation(); onOpen(); }}>{amountDisplay(amount.text)}</button></span>
      <span className="c1-sub">{sub}</span>
    </span>
  );
}

/** 累计充值 / 提现并成一格：上充值、下提现，各带笔数；「—」悬停写原因。第二行按 ST-04、ST-76 是次要档。 */
export function TotalsCell({ funds }: { funds?: SupportListFunds }) {
  if (!funds || funds.status === "ERROR") return <span className="rd-weak">—</span>;
  const line = (amount: Piece, count: number | null | undefined) => amount.kind === "value"
    ? <span className={amount.zero ? "rd-weak" : "c1-amt"}>{amountDisplay(amount.text)}<span className="c1-count"> · {fmtNum(count ?? 0)} 笔</span></span>
    : amount.kind === "denied" ? <Denied /> : <Dash why={amount.why} />;
  const deposit = piece(funds, ["deposit.totalUsdt", "deposit.count"], funds.deposit?.totalUsdt);
  const withdrawal = piece(funds, ["withdrawal.principalTotalUsdt", "withdrawal.count"], funds.withdrawal?.principalTotalUsdt);
  return <span className="c1-two c1-num"><span className="c1-main">{line(deposit, funds.deposit?.count)}</span><span className="c1-sub">{line(withdrawal, funds.withdrawal?.count)}</span></span>;
}

/**
 * IPv6 留前 8 位、「…」、最后一段（2402:800…:3c88）；悬停和聚焦看全文（TX-29、P11）。
 * 截断只在显示：点一下选中整段，复制拿到的是完整 IP（ST-04），不调剪贴板接口、不弹浏览器权限。
 */
export function IpText({ ip }: { ip: string }) {
  const long = ip.includes(":") && ip.length > 18;
  const shown = long ? `${ip.slice(0, 8)}…${ip.slice(ip.lastIndexOf(":"))}` : ip;
  return (
    <IconTip label={ip}>
      <span className="c1-ip" tabIndex={0} aria-label={`IP ${ip}`}
        onClick={(event) => event.stopPropagation()}
        onCopy={(event) => { event.clipboardData.setData("text/plain", ip); event.preventDefault(); }}>{shown}</span>
    </IconTip>
  );
}

/** 最近登录：时间（次要档、短格式），有 IP 读权时第二行 IP；IP 读不到写「—」并悬停原因。 */
export function LoginCell({ at, ip, showIp }: { at: unknown; ip: string | null | undefined; showIp: boolean }) {
  return (
    <span className="c1-two c1-aux">
      <span><ListTime value={at} /></span>
      {showIp && <span>{ip ? <IpText ip={ip} /> : <Dash why="这次登录没有记下能确认的 IP。" />}</span>}
    </span>
  );
}
