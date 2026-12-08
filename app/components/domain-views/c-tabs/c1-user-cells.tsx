"use client";

/**
 * C1 用户列表的格子（boards 01A、02，排法 A；规范 03 ST-76 主次三档、05 TX-26 列表短时间）。
 * 只管显示：页面把读到的值传进来，这里不读回包、不判断权限。资金块的叶状态按 B153 现有前端规则（M1 名单同一套）：
 * READY / PARTIAL 写值，UNKNOWN / ERROR 写「—」并在悬停写原因，FORBIDDEN 写「无权限」。
 */
import type { ReactNode, SyntheticEvent } from "react";
import Link from "next/link";
import { Ban, CheckCircle2, CircleHelp, Lock, OctagonX, Snowflake, TriangleAlert } from "lucide-react";
import { Cell, Explain, IconCell, IconTip, ListTime, StatusTag, type StateTone } from "@/app/components/rd";
import type { InviterView } from "@/app/components/invitation/invitation-view";
import { amountDisplay, fmtNum } from "@/lib/format";
import { businessStamp, parseBusinessTime } from "@/lib/admin/business-time";
import type { PresenceClient, UserPresence } from "./c1-presence-placeholder";
import { fundReasonText, type FundReasonCode, type ListFundPath, type SupportListFunds } from "@/lib/admin/support-funds";
import type { SupportAdvisor } from "@/lib/admin/support-advisor-contract";
import { ASSIGNMENT_SOURCE_LABELS } from "@/lib/admin/support-advisor-contract";
import { AdvisorName, AdvisorNone, advisorFullText } from "@/app/components/support-advisor-view";

const DECIMAL_STR = /^([+-]?)(\d+)(?:\.(\d*))?$/;

/**
 * 列表同列金额统一小数位（DESIGN-CORE 红线 3 / M-04）：
 * 用字符串十进制进位精确四舍五入，不走浮点；整数补齐 2 位小数使同列小数点对齐；
 * 极小非零写「小于 0.01」/「大于 -0.01」，完整未舍入原值保留在 full 中供 title 与 aria-label 使用。
 */
export function formatUniformAmount(raw: string, digits = 2): { text: string; full: string; zero: boolean; tiny: boolean; rounded: boolean } {
  const trimmed = raw.trim();
  const full = amountDisplay(trimmed);
  const match = DECIMAL_STR.exec(trimmed);
  if (!match) return { text: full, full, zero: false, tiny: false, rounded: false };
  const sign = match[1] === "-" ? "-" : "";
  const intPart = match[2] || "0";
  const fracRaw = match[3] ?? "";
  const fracTrimmed = fracRaw.replace(/0+$/, "");
  if (/^0+$/.test(intPart) && !fracTrimmed) {
    return { text: digits > 0 ? `0.${"0".repeat(digits)}` : "0", full, zero: true, tiny: false, rounded: false };
  }
  const padded = fracRaw.padEnd(digits + 1, "0");
  const head = padded.slice(0, digits);
  if (/^0+$/.test(intPart) && /^0*$/.test(head)) {
    const unit = digits > 0 ? `0.${"0".repeat(digits - 1)}1` : "1";
    return { text: sign === "-" ? `大于 -${unit}` : `小于 ${unit}`, full, zero: false, tiny: true, rounded: true };
  }
  const rawDigits = (intPart.replace(/^0+(?=\d)/, "") || "0") + head;
  let str = rawDigits;
  if (Number(padded[digits]) >= 5) {
    const arr = rawDigits.split("");
    let carry = 1;
    for (let i = arr.length - 1; i >= 0 && carry; i--) {
      const sum = Number(arr[i]) + carry;
      arr[i] = String(sum % 10);
      carry = sum >= 10 ? 1 : 0;
    }
    str = (carry ? "1" : "") + arr.join("");
  }
  str = str.padStart(digits + 1, "0");
  const outInt = digits > 0 ? str.slice(0, -digits) : str;
  const outFrac = digits > 0 ? str.slice(-digits) : "";
  const grouped = outInt.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const text = digits > 0 ? `${sign}${grouped}.${outFrac}` : `${sign}${grouped}`;
  return { text, full, zero: false, tiny: false, rounded: fracTrimmed.length > digits };
}

type StatusView = { label: string; tone: StateTone; icon: typeof CheckCircle2; tip: string };
/** 状态图标和悬停的两句话（TX-39：这个状态是什么意思；下一步去哪、谁来处理）。 */
const STATUS_VIEW: Record<string, StatusView> = {
  ACTIVE: { label: "正常", tone: "neutral", icon: CheckCircle2, tip: "正常：账户能正常使用。不用处理。" },
  FROZEN: { label: "冻结", tone: "warn", icon: Snowflake, tip: "冻结：不能登录 App，待处理的提现一起冻结。原因和处理到「账户操作」看。" },
  RESTRICTED: { label: "受限", tone: "warn", icon: Lock, tip: "受限：部分功能受限。原因和处理到用户详情、「账户操作」看。" },
  BANNED: { label: "封禁", tone: "danger", icon: OctagonX, tip: "封禁：账户已封禁。原因和处理到用户详情、「账户操作」看。" },
  DISABLED: { label: "已注销", tone: "done", icon: Ban, tip: "已注销：用户已注销，资料已匿名。不能再修改邀请人。" },
};
const STATUS_UNKNOWN: StatusView = { label: "状态未知", tone: "warn", icon: CircleHelp, tip: "状态未知：暂时无法确认账户状态。到用户详情核对。" };
export const statusView = (value: unknown) => STATUS_VIEW[String(value ?? "").toUpperCase()] ?? STATUS_UNKNOWN;

/** 「状态 · 等级」一格：正常保留安静图标 + 等级；冻结、受限、封禁、已注销、状态未知等异常状态写图标加文字标签（照列表样板，look F3 / DP-03）。 */
export function StatusLevelCell({ status, level }: { status: unknown; level: string }) {
  const key = String(status ?? "").toUpperCase();
  const view = statusView(status);
  const Icon = view.icon;
  if (key === "ACTIVE") {
    return <IconCell label={`状态：${view.label}`} tip={view.tip} tone={view.tone} icon={<Icon size={16} strokeWidth={1.9} aria-hidden />}
      after={<span className="c1-level">{level}</span>} />;
  }
  return (
    <span className="c1-two c1-status-abnormal">
      <span className="c1-status-tip" onClick={stopRow} onKeyDown={stopRow}>
        <Explain label={`状态：${view.label}`} content={view.tip}>
          <StatusTag tone={view.tone} icon={Icon} filled>{view.label}</StatusTag>
        </Explain>
      </span>
      <span className="c1-level">{level}</span>
    </span>
  );
}

/**
 * 邀请人五态（M-04 补上文字）：有且能点（链接显示昵称/编码，点开邀请人资料，不触发整行）、有但不能点（显示文字，悬停/点击看原因）、无（「无」）、已删除、无法确认。
 * blockedNote：有邀请人但不能点时写的原因（账号不能打开详情、系统还没升级、不在客服范围）。
 */
export function InviterIconCell({ view, href, blockedNote, unknownNote }: { view: InviterView | undefined; href?: string; blockedNote?: string; unknownNote?: string }) {
  if (!view) return <span className="rd-weak">—</span>;
  if (view.kind === "none") return <span className="c1-none">无</span>;
  if (view.kind === "deleted") {
    return <Cell title={`${view.userNo} · 已删除`} main={<span className="rd-weak" data-mono="">{view.userNo}</span>} sub="已删除" />;
  }
  if (view.kind === "unknown") {
    return (
      <CellExplain label="邀请人无法确认" reason={`无法确认邀请人：${unknownNote ?? view.note}`}>
        <span className="c1-inviter-warn"><TriangleAlert size={13} strokeWidth={2} aria-hidden />无法确认</span>
      </CellExplain>
    );
  }
  const name = view.nickname?.trim();
  const who = [name, view.userNo].filter(Boolean).join(" ");
  if (href) {
    return (
      <Link className="c1-inviter-link" href={href} prefetch={false} onClick={stopRow}
        aria-label={`邀请人 ${who}，打开资料`} title={`${who} · 点开看资料`}>
        <span className="c1-inviter-main">{name || <span data-mono="">{view.userNo}</span>}</span>
        {name && <span className="c1-inviter-sub" data-mono="">{view.userNo}</span>}
      </Link>
    );
  }
  const body = (
    <span className="c1-inviter-text" title={blockedNote ? `${who} · ${blockedNote}` : who}>
      <span className="c1-inviter-main">{name || <span data-mono="">{view.userNo}</span>}</span>
      {name && <span className="c1-inviter-sub" data-mono="">{view.userNo}</span>}
    </span>
  );
  return blockedNote ? <CellExplain label={`邀请人 ${who}`} reason={`${who} · ${blockedNote}`}>{body}</CellExplain> : body;
}

/**
 * 第一行「名字 · 账号」（账号次要档）：名字放不下时中间省略，留最后一个词（Ng…Hương），一格只有一个省略号，账号尽量完整；
 * 悬停和聚焦看「名字 · 账号」全文（boards 实现说明 8、ST-04）。第二行是怎么分到的（次要档）。
 */
export function AdvisorShortCell({ advisor }: { advisor: SupportAdvisor }) {
  if (advisor.state === "UNBOUND") return <AdvisorNone />;
  return <Cell title={advisorFullText(advisor.agentName, advisor.agentAccount)} main={<AdvisorName clip name={advisor.agentName} account={advisor.agentAccount} />}
    sub={advisor.source ? ASSIGNMENT_SOURCE_LABELS[advisor.source] : undefined} />;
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
/**
 * 格子里的解释走全站提示（CP-45）：悬停、点击、Enter 都能打开，Esc 关闭回到这个词。词本身就是入口（VS-85 正文里的词，虚线下划线、不加图标），
 * 不在窄列里多占一个问号。气泡挂在页面最外层，点它和在里面按键仍会冒泡到行上，这里截住，不打开详情（OP-06）。
 */
const stopRow = (event: SyntheticEvent) => event.stopPropagation();
function CellExplain({ label, reason, children }: { label: string; reason: string; children: ReactNode }) {
  return <span className="c1-tip" onClick={stopRow} onKeyDown={stopRow}><Explain label={label} content={reason}>{children}</Explain></span>;
}
/** 「—」点开、悬停都看原因（ST-45、CP-45）。 */
function Dash({ why: reason }: { why: string }) {
  return <CellExplain label={`— ${reason}`} reason={reason}><span className="c1-dash">—</span></CellExplain>;
}
const Denied = () => <span className="rd-weak">无权限</span>;

/** 可用余额：USDT 一行（主档，加粗），UVT 第二行（次要档）。同列统一 2 位小数，完整未舍入值放 title 和 aria-label（M-04）。 */
export function BalanceCell({ funds, legacy, alone }: { funds?: SupportListFunds; legacy?: { usdt: string | null; uvt: string | null }; alone?: boolean }) {
  if (funds?.status === "ERROR") {
    // 只有这一行失败（上方没有横幅）时用橙黄提醒；整表失败时上方已有横幅，格内弱色（层级表修订第 4 条）。都不用红。
    return <CellExplain label="加载失败，这一行资金加载失败，点「刷新」重试。" reason="这一行资金加载失败，点「刷新」重试。"><span className="c1-failed" data-alone={alone ? "" : undefined}>加载失败</span></CellExplain>;
  }
  const usdt: Piece = funds ? piece(funds, ["usdtAvailable"], funds.usdtAvailable) : legacy?.usdt != null ? { kind: "value", text: legacy.usdt, zero: zeroAmount(legacy.usdt) } : { kind: "dash", why: "" };
  const uvt: Piece = funds ? piece(funds, ["uvtAvailable"], funds.uvtAvailable) : legacy?.uvt != null ? { kind: "value", text: legacy.uvt, zero: zeroAmount(legacy.uvt) } : { kind: "dash", why: "" };
  // 缺钱包时两行都只写「—」，不带币种，悬停同一句原因（文案 F16）。
  const line = (value: Piece, unit: string) => {
    if (value.kind === "value") {
      const fmt = formatUniformAmount(value.text, 2);
      const fullLabel = `${fmt.full} ${unit}`;
      return <span className={fmt.zero ? "rd-weak c1-zero" : "c1-amt"} title={fullLabel} aria-label={fullLabel}>{fmt.text} <small className="c1-unit">{unit}</small></span>;
    }
    return value.kind === "denied" ? <Denied /> : value.why ? <Dash why={value.why} /> : <span className="rd-weak">—</span>;
  };
  return <span className="c1-two c1-num c1-hold"><span className="c1-main c1-strong">{line(usdt, "USDT")}</span><span className="c1-sub">{line(uvt, "UVT")}</span></span>;
}

/**
 * 提现中：金额是这一行唯一的资金按钮，打开资金明细（落在「提现中」段，决定 1-7）；第二行笔数和「另 n 笔未知」。
 * 只有状态未知的单：金额「—」（悬停原因）仍是打开资金明细的按钮（codex F01），第二行「n 笔状态未知」。同列统一 2 位小数，完整值放 title 与 aria-label。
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
  const fmt = formatUniformAmount(amount.text, 2);
  const isEmptyZero = fmt.zero && (count ?? 0) === 0 && unknown === 0;
  // 列表格写已批的短句「另 n 笔未知」（copy.md 01A）：写全「状态未知」这一列要宽 26px，1440 满列会横滚；悬停看全句，资金明细和详情写全。
  const sub = <>{fmtNum(count ?? 0)} 笔{unknown > 0 && <> · <span className="c1-warn" title={`另 ${fmtNum(unknown)} 笔提现状态暂时无法确认，不算进金额`}>另 {fmtNum(unknown)} 笔未知</span></>}</>;
  return (
    <span className="c1-two c1-num c1-flow">
      <span className="c1-main">
        {isEmptyZero ? (
          <span className="rd-weak c1-zero" title={`${fmt.full} USDT`} aria-label={`${fmt.full} USDT`}>{fmt.text}</span>
        ) : (
          <button type="button" className={fmt.zero ? "c1-fund-open rd-weak c1-zero" : "c1-fund-open"} title={`${fmt.full} USDT`} aria-label={`${name}的提现中 ${amountDisplay(amount.text)} USDT，打开资金明细`}
            onClick={(event) => { event.stopPropagation(); onOpen(); }}>{fmt.text}</button>
        )}
      </span>
      <span className="c1-sub">{sub}</span>
    </span>
  );
}

/** 累计充值 / 提现并成一格：上充值、下提现，各带笔数；同列统一 2 位小数，完整值放 title 与 aria-label。 */
export function TotalsCell({ funds }: { funds?: SupportListFunds }) {
  if (!funds || funds.status === "ERROR") return <span className="rd-weak">—</span>;
  const line = (amount: Piece, count: number | null | undefined) => {
    if (amount.kind === "value") {
      const fmt = formatUniformAmount(amount.text, 2);
      const fullLabel = `${fmt.full} USDT`;
      return <span className={fmt.zero ? "rd-weak c1-zero" : "c1-amt"} title={fullLabel} aria-label={fullLabel}>{fmt.text}<span className="c1-count"> · {fmtNum(count ?? 0)} 笔</span></span>;
    }
    return amount.kind === "denied" ? <Denied /> : <Dash why={amount.why} />;
  };
  const deposit = piece(funds, ["deposit.totalUsdt", "deposit.count"], funds.deposit?.totalUsdt);
  const withdrawal = piece(funds, ["withdrawal.principalTotalUsdt", "withdrawal.count"], funds.withdrawal?.principalTotalUsdt);
  return <span className="c1-two c1-num c1-flow"><span className="c1-main">{line(deposit, funds.deposit?.count)}</span><span className="c1-sub">{line(withdrawal, funds.withdrawal?.count)}</span></span>;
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

const THIRTY_DAYS_MS = 30 * 86_400_000;

function formatPresenceTime(value: string | null | undefined, nowMs: number): { text: string; full: string; iso: string } | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const ts = parseBusinessTime(value.trim());
  if (!Number.isFinite(ts)) return null;
  const full = businessStamp(ts);
  const iso = new Date(ts).toISOString();
  const diff = nowMs - ts;
  let text: string;
  if (diff < 60_000) text = "刚刚";
  else if (diff < 3_600_000) text = `${Math.floor(diff / 60_000)} 分钟前`;
  else if (diff < 86_400_000) text = `${Math.floor(diff / 3_600_000)} 小时前`;
  else if (diff <= THIRTY_DAYS_MS) text = `${Math.floor(diff / 86_400_000)} 天前`;
  else text = full.slice(0, 10);
  return { text, full, iso };
}

function presenceClientLabel(client: PresenceClient | null, h5Sessions: number, activeSession: boolean): string | null {
  if (client === "IOS") return "iOS";
  if (client === "ANDROID") return "Android";
  if (client === "H5") return activeSession && h5Sessions > 1 ? `H5 ×${h5Sessions}` : "H5";
  if (client === "APP_UNKNOWN") return "App（系统未知）";
  return null;
}

/**
 * 「在线 · 最近登录」第一行：当前登录设备和在线情况（PRD）。
 * - 机器人：灰色「Bot」标签；
 * - 无会话记录：「—」；
 * - 在线：绿点 + 「在线 · 端 · 机型」（多 H5 写 H5 ×N，系统未知写 App（系统未知））；
 * - 已登录不在线：「已登录 · 端 · 机型」+ 弱色相对时间；
 * - 未登录：「未登录」+ 弱色最后一次时间、端和机型；
 * 超过 30 天写日期，悬停显示完整信息与完整时间；窄宽下省略末尾机型不撑破表格。
 */
export function PresenceLine({ presence, robot, now }: { presence: UserPresence | null | undefined; robot?: boolean; now?: number }) {
  if (robot) {
    return (
      <span className="c1-presence-line">
        <span className="rd-tag c1-bot-tag" data-tone="neutral" data-filled="">Bot</span>
      </span>
    );
  }
  if (!presence) {
    return <span className="c1-presence-line"><span className="rd-weak">—</span></span>;
  }
  const active = presence.online || presence.loggedIn;
  const clientText = presenceClientLabel(presence.client, presence.h5Sessions, active);
  const modelText = presence.client !== null && presence.client !== "H5" && presence.model?.trim() ? presence.model.trim() : null;
  const deviceText = clientText ? (modelText ? `${clientText} · ${modelText}` : clientText) : "—";
  const seen = formatPresenceTime(presence.lastSeenAt, now ?? Date.now());

  if (presence.online) {
    const fullTip = seen ? `在线 · ${deviceText}（最后活跃 ${seen.full}）` : `在线 · ${deviceText}`;
    return (
      <span className="c1-presence-line" title={fullTip}>
        <span className="c1-presence-cell-dot" aria-hidden />
        <span className="c1-presence-online">在线</span>
        <span className="c1-presence-tail c1-presence-device">· {deviceText}</span>
      </span>
    );
  }

  if (presence.loggedIn) {
    const fullTip = seen ? `已登录 · ${deviceText} · ${seen.full}` : `已登录 · ${deviceText}`;
    return (
      <span className="c1-presence-line" title={fullTip}>
        <span className="c1-presence-state">已登录</span>
        <span className="c1-presence-tail c1-presence-device">· {deviceText}</span>
        {seen && (
          <span className="c1-presence-weak c1-presence-ago">
            · <time dateTime={seen.iso} title={seen.full}>{seen.text}</time>
          </span>
        )}
      </span>
    );
  }

  const fullTip = `未登录${seen ? ` · ${seen.full}` : ""} · ${deviceText}`;
  return (
    <span className="c1-presence-line" title={fullTip}>
      <span className="c1-presence-offline">未登录</span>
      {seen && (
        <span className="c1-presence-weak c1-presence-ago">
          · <time dateTime={seen.iso} title={seen.full}>{seen.text}</time>
        </span>
      )}
      <span className="c1-presence-tail c1-presence-weak">· {deviceText}</span>
    </span>
  );
}

/**
 * 在线 · 最近登录（或后端未交付在线功能时的「最近登录 / IP」）：
 * - 后端交付在线功能：第一行当前登录设备和在线情况，第二行最近登录时间（有 IP 读权时同行显示 IP），严格两行（ST-04）；
 * - 后端未交付在线功能：保持原有两行（时间 + IP）。
 */
export function LoginCell({
  at,
  ip,
  showIp,
  presence,
  robot,
  presenceSupported = false,
  now,
}: {
  at: unknown;
  ip: string | null | undefined;
  showIp: boolean;
  presence?: UserPresence | null;
  robot?: boolean;
  presenceSupported?: boolean;
  now?: number;
}) {
  if (!presenceSupported) {
    return (
      <span className="c1-two c1-aux">
        <span><ListTime value={at} /></span>
        {showIp && <span>{ip ? <IpText ip={ip} /> : <Dash why="这次登录没有记下能确认的 IP。" />}</span>}
      </span>
    );
  }
  return (
    <span className="c1-two c1-login-presence">
      <PresenceLine presence={presence} robot={robot} now={now} />
      <span className="c1-sub c1-login-sub">
        <span className="c1-login-at"><ListTime value={at} /></span>
        {showIp && (
          <span className="c1-login-ip">
            <span className="c1-login-sep" aria-hidden>· </span>
            {ip ? <IpText ip={ip} /> : <Dash why="这次登录没有记下能确认的 IP。" />}
          </span>
        )}
      </span>
    </span>
  );
}
