"use client";
import { permName } from "@/lib/admin/rbac-labels";
import { useReach } from "@/lib/nav/use-reach";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { nexGridBrandText } from "@/lib/admin/brand-copy";

import Link from "next/link";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Clock3, Copy, Download, Info, Layers, Receipt, RefreshCw } from "lucide-react";
import { AutoGloss } from "@/app/components/kit/gloss";
import {
  AdminIdentityCell, adminIdentityFullText, BlockState, Button, Cell, Check, ColumnPicker, Conclusion, Decision, Drawer, Explain, Fact, Facts, FilterBar, FilterField, Fold, IconButton, InlineRetry, Input,
  JudgmentPoints, Notice, PageHeader, PageTabs, Pager, Panel, Segments, Select, StatusTag, Table, TableLoading, TableMessage, Td, Th, Tr,
  useTabIds, useTableColumns, type JudgmentRow, type StateTone, ListTime,
} from "@/app/components/rd";
import { DListBand, type DListBandItem } from "./d-list-band";
import { formatFixedAmount } from "./d-amount";
import { ADMIN_ERROR_MESSAGES, displayAdminReadError } from "@/lib/admin/error-messages";
import { captureFinanceExportSession, isUnmaskedFinanceExportForbidden } from "@/lib/admin/finance-export-masking";
import { businessClock, businessZone, formatBusinessTimeCompact, formatBusinessTimeFull } from "@/lib/admin/business-time";
import {
  downloadD4BillsCsv,
  fetchD4Bills,
  fetchD4RunningBalance,
  fetchD4UserLedger,
  type D4Bill,
  type D4BillPage,
  type D4BillQuery,
  type D4BillType,
  type D4RunningBalance,
  type D4RunningBalanceRow,
  type D4UserLedger,
} from "@/lib/admin/d-client";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { d4SubtypeCode, formatD4Remark, formatD4Subtype } from "@/lib/admin/d4-ledger-display";
import type { DCtx } from "./types";
import { amountDisplay } from "@/lib/format";
import { defaultFinanceExportMaskingChoice, useFinanceExportMasking } from "../use-finance-export-masking";
import { createMaskingChoice, ExportMaskingFallbackNotice, FULL_EXPORT_WARNING, MaskingText } from "@/app/components/export-masking-choice";

const BILL_TYPES: ReadonlyArray<readonly [D4BillType | "", string]> = [
  ["", "全部"],
  ["swap", "兑换"],
  ["topup", "充值"],
  ["withdraw", "提现"],
  ["earning", "收益"],
  ["commission", "团队奖励"],
  ["refund", "退款"],
  ["bonus", "奖励"],
  ["purchase", "商品购买"],
];

const BILL_TYPE_LABELS: Record<D4BillType, string> = Object.fromEntries(BILL_TYPES.slice(1)) as Record<D4BillType, string>;
/** 账本状态的显示名。SUCCESS 和 POSTED 都是已结算，名字分开写，和筛选下拉一致（TX-32）。 */
const BILL_STATUS: Record<string, { label: string; tone: StateTone }> = {
  POSTED: { label: "已入账", tone: "ok" },
  SUCCESS: { label: "成功", tone: "ok" },
  COMPLETED: { label: "已完成", tone: "ok" },
  CONFIRMED: { label: "已确认", tone: "ok" },
  PENDING: { label: "处理中", tone: "progress" },
  PROCESSING: { label: "处理中", tone: "progress" },
  FAILED: { label: "失败", tone: "danger" },
  REJECTED: { label: "已拒绝", tone: "danger" },
  CANCELLED: { label: "已取消", tone: "done" },
};
const STATUS_FILTERS = ["POSTED", "SUCCESS", "PENDING", "FAILED", "REJECTED", "CANCELLED"];
const EMPTY_PAGE: D4BillPage = { total: 0, pageNum: 1, pageSize: 10, records: [] };
const PAGE_SIZES = [10, 20, 50] as const;
/** 后端单次核对、导出的上限（OpsTreasuryService D4_MAX_AUDIT_ROWS）。 */
const MAX_ROWS = 100_000;
const TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
/** 条件有误时写哪一项错了、怎么填，一行放得下（VS-107）。 */
const PROBLEM_TEXT = { user: "用户编码有误：要填 U00000005 或 5。", time: "时间有误：开始时间要早于结束时间。" } as const;
const PENDING_STATUSES = ["PENDING", "PROCESSING"];

type View = "all" | "user";
type Applied = { userId?: number; keyword: string; status: string; from: string; to: string };
type Counts = { state: "loading" } | { state: "failed" } | { state: "ok"; pending: number; failed: number; rejected: number };
type UserData = { ledger: D4UserLedger; running: D4RunningBalance; from: string; to: string; readAt: number };
type UserError = { message: string; notFound: boolean };
type Problem = { kind: "user" | "time" };

/** 表格「状态」列里不认识的状态写「未知」，其余没有「状态」二字的地方写「状态未知」（TX-40、TX-32）。 */
const billStatus = (status: string, unknown = "状态未知") => BILL_STATUS[status.toUpperCase()] ?? { label: unknown, tone: "warn" as StateTone };
const credit = (row: D4Bill) => row.direction === "IN" || row.direction === "CREDIT";
const unit = (asset: string) => nexGridBrandText(asset);

/**
 * 列之间放空格子（hierarchy.md「列宽和间隙」）：数据列都收到内容宽，表格多出的宽度平均分进这些空格子，
 * 相邻两列之间的空白一样宽，右对齐的数字列后面也一样。空格子不是列，读屏跳过。同 C1 的写法。
 */
function gapped(tag: "th" | "td", cells: ReactNode[]) {
  return cells.filter(Boolean).flatMap((cell, index) => index === 0 ? [cell]
    : [tag === "th" ? <th key={`gap-${index}`} className="d4-gap" aria-hidden /> : <td key={`gap-${index}`} className="d4-gap" aria-hidden />, cell]);
}

/** 金额：数字按档位（主指标 500），单位同字号、400、弱色（VS-52）。数字按类别上色：账单金额是往来的钱（青），余额是持有的钱（金），0 淡一档（VS-17）。 */
function money(value: string, asset: string, strong = false, cat?: "rd-cat-flow" | "rd-cat-hold") {
  const className = [strong ? "d4-strong" : "", cat ?? "", cat && value === "0" ? "rd-cat-zero" : ""].filter(Boolean).join(" ");
  return <><span className={className || undefined}>{value}</span> <span className="d4-unit">{unit(asset)}</span></>;
}

/** 专属客服名：放不下时中间省略，留最后一个词，一格只有一个省略号（Nguyễn…Hương）；悬停和聚焦看全文（Cell 量 .rd-cell-clip）。 */
function advisorName(name: string) {
  const cut = name.trim().lastIndexOf(" ");
  if (cut <= 0) return name;
  return <span className="d4-mid"><span className="d4-mid-head rd-cell-clip">{name.slice(0, cut)}{"\u00a0"}</span><span className="d4-mid-tail">{name.slice(cut + 1).trim()}</span></span>;
}

const amountText = (value: string) => amountDisplay(value);
const zeroAmount = (value: string) => /^-?0+(?:\.0+)?(?:[eE][+-]?\d+)?$/.test(value);

/** 原始带符号十进制字符串（不丢精度），供统一小数位与全精度悬停用（M-04）。 */
function signedBillRaw(row: D4Bill) {
  const trimmed = row.amount.trim().replace(/^[+-]/, "");
  return zeroAmount(trimmed) ? "0" : `${credit(row) ? "" : "-"}${trimmed}`;
}

/** 表格金额格：统一 2 位小数，极小非零写「小于 0.01」，完整未舍入原值放 title 和 aria-label（M-04）。 */
function fixedMoneyCell(
  raw: string,
  asset: string,
  options: { strong?: boolean; cat?: "rd-cat-flow" | "rd-cat-hold"; signed?: boolean } = {},
) {
  const { strong = false, cat, signed: isSigned = false } = options;
  const assetUnit = unit(asset);
  const res = formatFixedAmount(raw, { decimals: 2, currency: assetUnit, signed: isSigned });
  const className = [strong ? "d4-strong" : "", cat ?? "", cat && res.isZero ? "rd-cat-zero" : ""].filter(Boolean).join(" ");
  return (
    <span title={res.full} aria-label={res.full}>
      <span className={className || undefined}>{res.display}</span> <span className="d4-unit">{assetUnit}</span>
    </span>
  );
}

function fixedAmountSpan(
  raw: string,
  asset: string,
  options: { cat?: "rd-cat-flow" | "rd-cat-hold"; signed?: boolean; mutedZero?: boolean } = {},
) {
  const { cat, signed: isSigned = false, mutedZero = false } = options;
  const res = formatFixedAmount(raw, { decimals: 2, currency: unit(asset), signed: isSigned });
  const className = [cat ?? "", cat && res.isZero ? "rd-cat-zero" : "", mutedZero && res.isZero ? "rd-weak" : ""].filter(Boolean).join(" ");
  return <span className={className || undefined} title={res.full} aria-label={res.full}>{res.display}</span>;
}

/** 入账 +，出账 -，0 不带符号。 */
function signed(row: D4Bill) {
  const text = amountText(row.amount);
  return text === "0" ? text : `${credit(row) ? "+" : "-"}${text}`;
}

function signedDiff(value: string) {
  const text = amountText(value);
  return text === "0" || text.startsWith("-") ? text : `+${text}`;
}

/**
 * 长账单号中间省略（Carbon 的中间截断）：末尾全大写的英文业务段（「:USDT:NETWORK_FEE」「:PAYOUT:USDT:REFUND」）不上屏（TX-05），
 * 同一单的净额、网络费靠同一行的明细分开；宽屏留开头 10 个字和末 6 位，1024 窄屏先于昵称用 CSS 中间省略收缩（ST-03）。全文在悬停和抽屉里。
 */
function shortBillNo(value: string) {
  const base = value.replace(/(?::[A-Z][A-Z_]*)+$/, "") || value;
  return base.length <= 22 ? base : `${base.slice(0, 10)}…${base.slice(-6)}`;
}

function billNoCell(value: string) {
  const base = value.replace(/(?::[A-Z][A-Z_]*)+$/, "") || value;
  if (base.length <= 12) return <span data-mono className="d4-aux">{base}</span>;
  return (
    <span data-mono className="d4-aux d-mid-id">
      <span className="d-mid-head rd-cell-clip">{base.slice(0, -6)}</span>
      <span className="d-mid-tail">{base.slice(-6)}</span>
    </span>
  );
}

/** 钱包差额：为 0 或未发生舍入时统一两位小数；存在超过两位小数的真实差额时保留完整精度，不在结论里重复显示（F08、DP-61）。 */
function formatWalletDiff(raw: string, asset: string) {
  const res = formatFixedAmount(raw, { decimals: 2, currency: unit(asset), signed: true });
  return {
    ...res,
    display: !res.isZero && res.rounded ? signedDiff(raw) : res.display,
  };
}

/** 类型和明细同名（充值 · 充值）时只写类型，明细有自己的信息才写。 */
function billDetail(row: Pick<D4Bill, "billType" | "subtype">) {
  const detail = formatD4Subtype(row.subtype);
  return detail === BILL_TYPE_LABELS[row.billType] ? "" : detail;
}

/** 抽屉里的账单号全文：在「:」后允许换行，「NETWORK_FEE」这类一段不被拆开。 */
function billNoWithBreaks(value: string) {
  return value.split(":").map((part, index, parts) => <Fragment key={index}>{part}{index < parts.length - 1 && <>:<wbr /></>}</Fragment>);
}

/** 用户编码 U00000005 和系统编号 5 都认：后端的用户编码是 U 加 8 位补零的系统编号。 */
function parseUser(value: string) {
  const match = /^[Uu]?(\d{1,15})$/.exec(value.trim());
  const id = match ? Number(match[1]) : 0;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

const userCode = (id: number) => `U${String(id).padStart(8, "0")}`;

function userLabel(row: Pick<D4Bill, "userNo" | "nickname"> | Pick<D4UserLedger, "userNo" | "nickname"> | null | undefined) {
  return row ? [row.userNo, operatorNicknameText(row.nickname ?? "")].filter(Boolean).join(" · ") || "—" : "—";
}

/** 时间框是存储时钟，后端原样解析，写的就是北京时间。 */
function timeText(value: string) {
  return value.replace("T", " ");
}

function appliedTimeRange({ from, to }: { from: string; to: string }) {
  if (from && to) return `${timeText(from)} 至 ${timeText(to)}（北京时间）`;
  if (from) return `${timeText(from)} 起（北京时间）`;
  return to ? `截至 ${timeText(to)}（北京时间）` : "不限时间";
}

/**
 * Names the conditions the table was really loaded with, so a refused query can say what is still on screen.
 * chips=false：筛选条第二行已有用户、时间的条件标签，「已应用：…」不再列这几项；只剩它们时返回空串（VS-105）。
 */
function appliedConditions(applied: Applied, type: D4BillType | "", bizNo: string, chips = true) {
  const parts = [
    type && BILL_TYPE_LABELS[type],
    chips && applied.userId && `用户 ${userCode(applied.userId)}`,
    applied.status && billStatus(applied.status).label,
    chips && (applied.from || applied.to) && appliedTimeRange(applied),
    applied.keyword && (bizNo && applied.keyword === bizNo ? `账单号 ${bizNo}` : `关键词「${applied.keyword}」`),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : chips || !(applied.userId || applied.from || applied.to) ? "全部账单" : "";
}

/** 网址参数不合法时回默认值（ST-26），进页读一次（ST-59）。 */
function queryFromUrl(params: { get: (name: string) => string | null } | null) {
  const read = (value: string | null | undefined) => value?.trim() ?? "";
  const bizNo = read(params?.get("bizNo"));
  const status = read(params?.get("status")).toUpperCase();
  const typeParam = read(params?.get("type"));
  const viewParam = read(params?.get("view"));
  const fromParam = read(params?.get("from"));
  const toParam = read(params?.get("to"));
  let from = TIME_PATTERN.test(fromParam) ? fromParam : "";
  let to = TIME_PATTERN.test(toParam) ? toParam : "";
  if (from && to && from >= to) [from, to] = ["", ""];
  const page = Number(read(params?.get("page")));
  const pageSize = Number(read(params?.get("pageSize")));
  const userId = parseUser(read(params?.get("userId")));
  return {
    bizNo,
    keyword: bizNo || read(params?.get("keyword")),
    status: /^[A-Z][A-Z0-9_]{1,31}$/.test(status) ? status : "",
    userId,
    ledgerUserId: parseUser(read(params?.get("ledgerUserId"))) ?? userId,
    type: (BILL_TYPES.some(([value]) => value && value === typeParam) ? typeParam : "") as D4BillType | "",
    from,
    to,
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    pageSize: PAGE_SIZES.some((size) => size === pageSize) ? pageSize : 10,
    // 写明的 view 优先；没写时带账单号进来定位，只带用户进来看这个用户（D4-Q04）。
    view: (viewParam === "user" || viewParam === "all" ? viewParam : !bizNo && userId ? "user" : "all") as View,
  };
}

/** 查询状态写网址，替换方式，不加浏览器历史（ST-23）。只动这页的参数，默认值不写。 */
function writeQueryToUrl(entries: readonly (readonly [string, string])[]) {
  const params = new URLSearchParams(window.location.search);
  for (const [name, value] of entries) {
    if (value) params.set(name, value);
    else params.delete(name);
  }
  const search = params.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
}

export function D4Ledger({ ctx }: { ctx: DCtx }) {
  const reach = useReach();
  const searchParams = useSearchParams();
  const [initial] = useState(() => queryFromUrl(searchParams));
  const session = useAdminAuth((state) => state.session);
  const authorities = session?.authorities ?? [];
  const isSuperAdmin = session?.role === "superadmin";
  const canGlobalRead = isSuperAdmin || authorities.includes("finance_d4_read");
  const canUserRead = canGlobalRead || authorities.includes("finance_d4_user_read");
  const canExport = isSuperAdmin || authorities.includes("finance_d4_export");
  const { canSelectMasking, readMaskingChoice, refreshMaskingOptions } = useFinanceExportMasking(canExport && session ? String(session.adminId) : undefined, "D4_BILLS");
  const exportReasonDraft = useRef<{ owner: string; reason: string }>(undefined);
  const [exportMaskingResult, setExportMaskingResult] = useState<Awaited<ReturnType<typeof downloadD4BillsCsv>>>();
  const tabIds = useTabIds();

  const [view, setView] = useState<View>(initial.view);
  const tab: View = canGlobalRead ? view : "user";
  const [bizNo, setBizNo] = useState(initial.bizNo);
  const [bills, setBills] = useState<D4BillPage>(EMPTY_PAGE);
  const [billsReadAt, setBillsReadAt] = useState<number | null>(null);
  const [counts, setCounts] = useState<Counts>({ state: "loading" });
  const [draft, setDraft] = useState({ userId: initial.userId ? userCode(initial.userId) : "", keyword: initial.keyword, status: initial.status });
  // 时间两个页签共用：草稿一份，应用一份（D4-H01）。
  const [timeDraft, setTimeDraft] = useState({ from: initial.from, to: initial.to });
  const [applied, setApplied] = useState<Applied>({ userId: initial.userId ?? undefined, keyword: initial.keyword, status: initial.status, from: initial.from, to: initial.to });
  const [type, setType] = useState<D4BillType | "">(initial.type);
  const [page, setPage] = useState(initial.page);
  const [pageSize, setPageSize] = useState(initial.pageSize);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(initial.ledgerUserId);
  const [userInput, setUserInput] = useState(initial.ledgerUserId ? userCode(initial.ledgerUserId) : "");
  const [userData, setUserData] = useState<UserData | null>(null);
  const [loading, setLoading] = useState(canGlobalRead);
  const [userLoading, setUserLoading] = useState(false);
  const [error, setError] = useState("");
  const [userError, setUserError] = useState<UserError | null>(null);
  // Refused before any request: nothing was queried, so the last results stay and these say so.
  const [filterProblem, setFilterProblem] = useState<Problem | null>(null);
  const [userProblem, setUserProblem] = useState<Problem | null>(null);
  const [billsReload, setBillsReload] = useState(0);
  const [countsReload, setCountsReload] = useState(0);
  const [userReload, setUserReload] = useState(0);
  const [onlyBreaks, setOnlyBreaks] = useState(true);
  const [userPage, setUserPage] = useState(1);
  const [userPageSize, setUserPageSize] = useState(10);
  const [detail, setDetail] = useState<{ tab: View; id: number } | null>(null);
  const billsRequest = useRef(0);
  const countsRequest = useRef(0);
  const userRequest = useRef(0);
  const userInputRef = useRef<HTMLInputElement>(null);
  const focusUserInput = useRef(false);
  // 新后端（B165）带 advisorColumn 标记才出「专属客服」列，空页也出；旧后端不出，列选择里也不列。
  // 1024 宽下优先保证单据、用户、金额与时间不挤压，次要列「专属客服」放进「显示更多列」（ST-03）。
  const showAdvisor = bills.advisorColumn === true;
  const columns = useTableColumns("d4-bills", [
    { key: "bill", label: "账单", locked: "第一列不能关" },
    { key: "user", label: "用户", locked: "用户不能关" },
    ...(showAdvisor ? [{ key: "advisor", label: "专属客服", extra: true }] : []),
    { key: "status", label: "状态", locked: "状态不能关" },
    { key: "type", label: "类型", locked: "类型不能关" },
    { key: "amount", label: "金额", locked: "金额不能关" },
    { key: "time", label: "时间", locked: "时间不能关" },
    { key: "remark", label: "备注", extra: true },
    { key: "action", label: "操作", locked: "操作列不能关" },
  ]);
  const advisorVisible = showAdvisor && columns.isVisible("advisor");

  const exactBizNo = bizNo && applied.keyword === bizNo ? bizNo : undefined;

  useEffect(() => {
    const requestId = ++billsRequest.current;
    if (!canGlobalRead) {
      setBills(EMPTY_PAGE);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    setDetail((current) => (current?.tab === "all" ? null : current));
    // 翻页时保留上一份 total/pageSize:清成 EMPTY_PAGE 会让分页短暂显示「共 0 条 · 第 2 / 1 页」
    // 这种违反分页约束的中间态。记录本身清空由 loading 占位行表达。
    setBills((current) => ({ ...current, pageNum: page, pageSize, records: [] }));
    const query: D4BillQuery = {
      type,
      userId: applied.userId,
      bizNo: exactBizNo,
      keyword: exactBizNo ? undefined : applied.keyword,
      status: applied.status,
      from: applied.from,
      to: applied.to,
      pageNum: page,
      pageSize,
    };
    void fetchD4Bills(query).then((next) => {
      if (requestId !== billsRequest.current) return;
      setBills(next);
      const lastPage = Math.max(1, Math.ceil(next.total / pageSize));
      if (page > lastPage) {
        // ST-13: read the last available page before declaring the list ready.
        setPage(lastPage);
        return;
      }
      setBillsReadAt(Date.now());
      setLoading(false);
    }).catch((reason) => {
      if (requestId !== billsRequest.current) return;
      setBills(EMPTY_PAGE);
      setError(reason instanceof Error ? displayAdminReadError(reason) : "资金账单加载失败");
      setLoading(false);
    });
  }, [applied, canGlobalRead, exactBizNo, page, pageSize, billsReload, type]);

  // 处理中、失败的数量算全部匹配的账单，不跟账单状态筛选和页码变。
  useEffect(() => {
    if (!canGlobalRead) return;
    const requestId = ++countsRequest.current;
    setCounts({ state: "loading" });
    const base: D4BillQuery = {
      type, userId: applied.userId, bizNo: exactBizNo, keyword: exactBizNo ? undefined : applied.keyword,
      from: applied.from, to: applied.to, pageNum: 1, pageSize: 1,
    };
    void Promise.all(["PENDING", "FAILED", "REJECTED"].map((status) => fetchD4Bills({ ...base, status }))).then(([pending, failed, rejected]) => {
      if (requestId === countsRequest.current) setCounts({ state: "ok", pending: pending.total, failed: failed.total, rejected: rejected.total });
    }, () => {
      if (requestId === countsRequest.current) setCounts({ state: "failed" });
    });
  }, [applied.from, applied.keyword, applied.to, applied.userId, canGlobalRead, countsReload, exactBizNo, billsReload, type]);

  useEffect(() => {
    if (!selectedUserId || !canUserRead) {
      setUserData(null);
      return;
    }
    const requestId = ++userRequest.current;
    // 换用户、换时间先清掉上一份，不让旧用户的账单和核对暂留（D4-C61、ST-27）。
    setUserData(null);
    setUserLoading(true);
    setUserError(null);
    setDetail((current) => (current?.tab === "user" ? null : current));
    const from = applied.from;
    const to = applied.to;
    const range = { from: from || undefined, to: to || undefined };
    void Promise.all([
      fetchD4UserLedger(selectedUserId, range),
      fetchD4RunningBalance(selectedUserId, range),
    ]).then(([ledger, running]) => {
      if (requestId !== userRequest.current) return;
      setUserData({ ledger, running, from, to, readAt: Date.now() });
      setOnlyBreaks(true);
      setUserPage(1);
    }).catch((reason) => {
      if (requestId !== userRequest.current) return;
      setUserData(null);
      const message = reason instanceof Error ? displayAdminReadError(reason) : "该用户账单加载失败";
      // 用户不存在是查询结果，不是故障：不给重试，改提示核对编号（D4 决定 2、DT-23）。
      setUserError({ message, notFound: message === ADMIN_ERROR_MESSAGES.USER_NOT_FOUND });
    }).finally(() => {
      if (requestId === userRequest.current) setUserLoading(false);
    });
  }, [applied.from, applied.to, canUserRead, userReload, selectedUserId]);

  useEffect(() => {
    writeQueryToUrl([
      // 默认不写；全平台页签带用户筛选时写 all，刷新不跳到按用户查账单。
      ["view", !canGlobalRead ? "" : view === "user" ? "user" : applied.userId && !bizNo ? "all" : ""],
      ["bizNo", bizNo],
      ["keyword", exactBizNo ? "" : applied.keyword],
      ["status", applied.status],
      ["userId", applied.userId ? String(applied.userId) : ""],
      ["type", type],
      ["from", applied.from],
      ["to", applied.to],
      ["page", page === 1 ? "" : String(page)],
      ["pageSize", pageSize === 10 ? "" : String(pageSize)],
      ["ledgerUserId", selectedUserId ? String(selectedUserId) : ""],
    ]);
  }, [applied, bizNo, canGlobalRead, exactBizNo, page, pageSize, selectedUserId, type, view]);

  const stats = useMemo(() => {
    const inflow = bills.records.filter(credit).length;
    const outflow = bills.records.length - inflow;
    const pending = bills.records.filter((row) => ["PENDING", "PROCESSING"].includes(row.status.toUpperCase())).length;
    return { inflow, outflow, pending };
  }, [bills.records]);

  const draftUserId = draft.userId.trim() ? parseUser(draft.userId) ?? -1 : undefined;
  const timeChanged = timeDraft.from !== applied.from || timeDraft.to !== applied.to;
  const draftChanged = draft.keyword.trim() !== applied.keyword || draft.status !== applied.status || draftUserId !== applied.userId || timeChanged;
  const hasConditions = Boolean(type || applied.keyword || applied.status || applied.userId || applied.from || applied.to || bizNo);

  const timeInvalid = () => Boolean(timeDraft.from && timeDraft.to && timeDraft.from >= timeDraft.to);

  const applyFilters = () => {
    const parsedUserId = draft.userId.trim() ? parseUser(draft.userId) : null;
    if (draft.userId.trim() && !parsedUserId) {
      setFilterProblem({ kind: "user" });
      return;
    }
    if (timeInvalid()) {
      setFilterProblem({ kind: "time" });
      return;
    }
    setFilterProblem(null);
    const keyword = draft.keyword.trim();
    if (keyword !== bizNo) setBizNo("");
    setDraft((value) => ({ ...value, keyword, userId: parsedUserId ? userCode(parsedUserId) : "" }));
    setApplied({ userId: parsedUserId ?? undefined, keyword, status: draft.status, from: timeDraft.from, to: timeDraft.to });
    setPage(1);
  };

  const removeCondition = (patch: Partial<Applied>) => {
    setFilterProblem(null);
    setApplied((value) => ({ ...value, ...patch }));
    if ("userId" in patch) setDraft((value) => ({ ...value, userId: "" }));
    if ("from" in patch) setTimeDraft((value) => ({ ...value, from: "" }));
    if ("to" in patch) setTimeDraft((value) => ({ ...value, to: "" }));
    setPage(1);
  };

  const clearFilters = () => {
    setFilterProblem(null);
    setType("");
    setBizNo("");
    setDraft({ userId: "", keyword: "", status: "" });
    setTimeDraft({ from: "", to: "" });
    setApplied({ keyword: "", status: "", from: "", to: "" });
    setPage(1);
  };

  const onlyStatus = (status: string) => {
    setFilterProblem(null);
    setDraft((value) => ({ ...value, status }));
    setApplied((value) => ({ ...value, status }));
    setPage(1);
  };

  const openUser = () => {
    const userId = parseUser(userInput);
    if (!userId) {
      setUserProblem({ kind: "user" });
      return;
    }
    if (timeInvalid()) {
      setUserProblem({ kind: "time" });
      return;
    }
    setUserProblem(null);
    setUserInput(userCode(userId));
    if (timeChanged) {
      setApplied((value) => ({ ...value, from: timeDraft.from, to: timeDraft.to }));
      setPage(1);
    }
    if (userId === selectedUserId && !timeChanged) setUserReload((value) => value + 1);
    setSelectedUserId(userId);
  };

  const viewAccount = (row: D4Bill) => {
    focusUserInput.current = true;
    setUserProblem(null);
    setUserInput(parseUser(row.userNo) === row.userId ? row.userNo : String(row.userId));
    if (row.userId === selectedUserId) setUserReload((value) => value + 1);
    setSelectedUserId(row.userId);
    setView("user");
  };

  // 从账单行切过来后焦点落在用户框，键盘用户不用从头 Tab。
  useEffect(() => {
    if (view === "user" && focusUserInput.current) {
      focusUserInput.current = false;
      userInputRef.current?.focus();
    }
  }, [view]);

  const refresh = () => {
    if (tab === "all") setBillsReload((value) => value + 1);
    else setUserReload((value) => value + 1);
  };

  // Only the masking permission refusal invalidates this confirmation.
  const exportApplied: Applied = canGlobalRead ? applied
    : { userId: selectedUserId ?? undefined, keyword: "", status: "", from: applied.from, to: applied.to };
  const exportCsv = async (reason: string, masked?: boolean) => {
    const current = useAdminAuth.getState().session;
    const isCurrent = captureFinanceExportSession();
    const globalRead = current?.role === "superadmin" || current?.authorities.includes("finance_d4_read");
    if (!current || current.adminId !== session?.adminId
      || !(current.role === "superadmin" || current.authorities.includes("finance_d4_export"))
      || (canGlobalRead ? !globalRead : !selectedUserId || !canUserRead
        || !current.authorities.includes("finance_d4_user_read") && !globalRead)) throw new Error("ADMIN_PERMISSION_DENIED");
    setExportMaskingResult(undefined);
    try {
      setExportMaskingResult(await downloadD4BillsCsv(
        canGlobalRead ? { type, ...applied, bizNo: exactBizNo, keyword: exactBizNo ? undefined : applied.keyword }
          : { userId: selectedUserId!, from: applied.from, to: applied.to },
        reason, masked,
      ));
    } catch (error) {
      if (isUnmaskedFinanceExportForbidden(error) && isCurrent()) {
        exportReasonDraft.current = { owner: `${current.adminId}:${current.username}`, reason };
        ctx.closeExportConfirmation?.();
        refreshMaskingOptions(isCurrent);
      }
      throw error;
    }
    exportReasonDraft.current = undefined;
    ctx.toast("账单 CSV 已下载", "success");
  };
  // 超级管理员每次新开都默认完整（OP-121）：选择是确认框业务表单的 masked 字段，事实行跟着它写；不能选时不加表单，框和原来一样。
  const requestExport = () => { const choice = canSelectMasking ? createMaskingChoice() : undefined; ctx.openActionConfirm({ briefKind: "export",
    action: "导出账单明细",
    title: "导出账单",
    detail: null,
    facts: (
      <Facts>
        {/* 导出框没有关键数字（VS-102）：条数是普通的一行。 */}
        {canGlobalRead && <Fact k="账单条数">{bills.total.toLocaleString("en-US")} 条</Fact>}
        <Fact k="范围">{appliedConditions(exportApplied, canGlobalRead ? type : "", canGlobalRead ? bizNo : "")}</Fact>
        <Fact k="上限">最多 100,000 行，超过请缩小时间范围</Fact>
        <Fact k="去向">浏览器直接下载</Fact>
        {choice
          ? <Fact k="导出内容"><MaskingText choice={choice} full="用户编码和业务编号写原值，不含昵称和备注" masked="不含昵称和备注；用户编码只留首尾，业务编号里代表用户的那段也隐藏" /></Fact>
          : <Fact k="隐藏内容">不含昵称和备注；用户编码只留首尾，业务编号里代表用户的那段也隐藏</Fact>}
      </Facts>
    ),
    businessForm: choice && {
      kind: "multi-field",
      fields: [{
        key: "masked", label: "用户编码和业务编号", inputKind: "select", segments: true, wide: true,
        options: ["true", defaultFinanceExportMaskingChoice], optionLabels: { true: "脱敏", [defaultFinanceExportMaskingChoice]: "完整" }, current: defaultFinanceExportMaskingChoice,
        warning: (value) => value.masked === defaultFinanceExportMaskingChoice ? FULL_EXPORT_WARNING : undefined,
      }],
      onFieldChange: (key, next) => { if (key === "masked") choice.set(next.masked === "true"); return next; },
    },
    statedBrief: { impact: "这次导出记入操作记录。", check: "核对导出内容，理由写明导出依据或工单号。" },
    effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
    confirmLabel: "确认导出",
    initialReason: exportReasonDraft.current?.owner === `${session?.adminId}:${session?.username}` ? exportReasonDraft.current.reason : undefined,
    run: (reason, _newValue, businessValue) => exportCsv(reason, readMaskingChoice(businessValue?.masked)),
  }); };
  const userExportEmpty = !canGlobalRead && userData?.ledger.total === 0;
  const emptyExportReason = "当前条件下没有账单，不用导出";
  const exportBlocked = !canGlobalRead ? !selectedUserId ? "还没选用户"
    : userLoading ? "账单还在读取，读完再导出"
      : userError || !userData ? "账单加载失败，暂不能导出"
        : userExportEmpty ? emptyExportReason : undefined
    : loading ? "账单还在读取，读完再导出"
      : error ? "账单加载失败，暂不能导出"
        : filterProblem ? "查询条件有误，改好后再导出"
          : bills.total === 0 ? emptyExportReason
            : bills.total > MAX_ROWS ? "超过 10 万条，缩小时间范围后再导出" : undefined;

  const copyBizNo = (value: string) => {
    void navigator.clipboard?.writeText(value).then(() => ctx.toast("已复制账单号", "success"), () => ctx.toast("复制失败，请手动选中账单号复制", "error"));
  };

  // ── 按用户查账单 ──
  const running = userData?.running;
  const rowBreaks = running ? running.rows.filter((row) => row.breakDetected).length : 0;
  // 后端带入期初；是否比钱包完全按服务端核对范围判断。
  const walletChecked = Boolean(running && running.reconciliationScope === "CURRENT_WALLET" && running.reconciliation);
  const breakCount = running?.breakCount ?? 0;
  const balanceAssets = running ? [...new Set([...Object.keys(running.openingBalances), ...Object.keys(running.closingBalances)])] : [];
  const nothingToCheck = Boolean(running && !walletChecked && running.rows.length === 0 && balanceAssets.length === 0);
  const newestFirst = useMemo(() => (running ? [...running.rows].reverse() : []), [running]);
  const shownChecks = onlyBreaks && rowBreaks > 0 ? newestFirst.filter((row) => row.breakDetected) : newestFirst;
  const userPages = Math.max(1, Math.ceil(shownChecks.length / userPageSize));
  const pageChecks = shownChecks.slice((Math.min(userPage, userPages) - 1) * userPageSize, Math.min(userPage, userPages) * userPageSize);
  const categories = userData ? BILL_TYPES.slice(1).map(([key, label]) => ({
    key, label, usdt: userData.ledger.categoryTotals[`${key}:USDT`] ?? "0", uvt: userData.ledger.categoryTotals[`${key}:UVT`] ?? "0",
  })).filter((row) => !zeroAmount(row.usdt) || !zeroAmount(row.uvt)) : [];
  const userTimeChanged = timeChanged;
  const userDraftChanged = Boolean(selectedUserId) && (parseUser(userInput) !== selectedUserId || userTimeChanged);

  // ── 详情抽屉：读的是列表行，不发请求 ──
  const drawerRows: { bill: D4Bill; check?: D4RunningBalanceRow }[] = detail?.tab === "user"
    ? pageChecks.map((row) => ({ bill: row.bill, check: row }))
    : bills.records.map((bill) => ({ bill }));
  const drawerIndex = detail && detail.tab === tab ? drawerRows.findIndex((row) => row.bill.id === detail.id) : -1;
  const shown = drawerIndex >= 0 ? drawerRows[drawerIndex] : undefined;
  useEffect(() => {
    if (detail && !shown) setDetail(null);
  }, [detail, shown]);
  const openDetail = (source: View, id: number) => setDetail({ tab: source, id });

  const judgment = (row: { bill: D4Bill; check?: D4RunningBalanceRow }): JudgmentRow[] => {
    const { bill, check } = row;
    const rows: JudgmentRow[] = [
      { label: "金额", value: `${signed(bill)} ${unit(bill.asset)}` },
      { label: "变动后余额", value: `${amountText(bill.balanceAfter)} ${unit(bill.asset)}` },
      { label: "账户", tone: "users", value: userLabel(bill) },
      { label: "时间", value: <span title={formatBusinessTimeFull(bill.createdAt, "") || undefined}>{formatBusinessTimeCompact(bill.createdAt, "—")}</span> },
    ];
    if (check) {
      rows.push(check.breakDetected
        ? { label: "核对结果", state: "danger", value: "对不上" }
        : { label: "核对结果", value: check.settlementBucket === "UNSETTLED" ? "未结算 · 不参与钱包核对" : "对得上" });
    }
    return rows;
  };

  const readAt = tab === "all" ? billsReadAt : userData?.readAt ?? null;
  const header = (
    <PageHeader pageId="D4" align="summary" title="账本与账单核对" summary={<AutoGloss>查账单，核对用户余额和钱包是否一致。</AutoGloss>}
      guideExtra={canGlobalRead ? undefined : <p>你的账号只能按用户查账单，「全平台账单」相关的步骤不适用。</p>}
      meta={canUserRead ? (
        <span className="rd-toolbar">
          {readAt && <span title="打开和点「刷新」时加载，不自动刷新。">{`${businessClock(readAt)} 加载（${businessZone().label}）`}</span>}
          <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={tab === "all" ? loading : userLoading} onClick={refresh}>刷新</Button>
        </span>
      ) : undefined}
      readOnly={canExport ? undefined : `你只能查看；导出需要「${permName("finance_d4_export")}」权限`}
      actions={canExport && (tab === "all" || !canGlobalRead)
        ? <Button icon={<Download size={14} aria-hidden />} disabledReason={exportBlocked} onClick={requestExport}>导出账单</Button>
        : undefined} />
  );

  if (!canUserRead) {
    return <>
      {header}
      <BlockState state="denied" title="无权限访问" detail="这个账号没有账单的读取权限，需要时联系超级管理员。" />
    </>;
  }

  const notFound = !loading && !error && bills.records.length === 0;
  // 列表 0 条时数量也都是 0，空状态已经说清楚，不再放结论句（DT-12）。
  const showGlobalConclusion = !error && !notFound;
  const failedTotal = counts.state === "ok" ? counts.failed + counts.rejected : 0;
  const globalConclusion = counts.state === "loading"
    ? <Conclusion state="unknown">正在加载…</Conclusion>
    : counts.state === "failed"
      ? <Conclusion state="unknown" action={<InlineRetry onRetry={() => setCountsReload((value) => value + 1)} />}>暂时读不到处理中和失败的数量</Conclusion>
      : (
        <Conclusion state={failedTotal > 0 ? "warn" : "neutral"} icon={failedTotal > 0 ? undefined : counts.pending > 0 ? Clock3 : Info}
          explain="数量算当前条件下的全部账单，不随账单状态筛选变；失败含已拒绝。处理中的账单还没结算，余额核对不算它们。这句话不代表账都对，核对要到「按用户查账单」。"
          action={(counts.pending > 0 || failedTotal > 0) && <>
            {counts.pending > 0 && <button type="button" className="rd-link rd-link-button" onClick={() => onlyStatus("PENDING")}>只看处理中</button>}
            {counts.failed > 0 && <button type="button" className="rd-link rd-link-button" onClick={() => onlyStatus("FAILED")}>只看失败</button>}
            {counts.rejected > 0 && <button type="button" className="rd-link rd-link-button" onClick={() => onlyStatus("REJECTED")}>只看已拒绝</button>}
          </>}>
          {failedTotal > 0
            ? `当前条件下有 ${counts.pending > 0 ? `${counts.pending} 条处理中、` : ""}${failedTotal} 条失败`
            : counts.pending > 0 ? `当前条件下有 ${counts.pending} 条处理中` : "没有处理中或失败的账单"}
        </Conclusion>
      );

  const statusOptions = [
    { value: "", label: "全部状态" },
    ...STATUS_FILTERS.map((value) => ({ value, label: billStatus(value).label })),
    ...[...new Set([draft.status, applied.status])].filter((value) => value && !STATUS_FILTERS.includes(value)).map((value) => ({ value, label: billStatus(value).label })),
  ];
  const appliedChips = [
    applied.userId ? { key: "user", label: `用户 ${userCode(applied.userId)}`, onRemove: () => removeCondition({ userId: undefined }) } : null,
    applied.from ? { key: "from", label: `开始 ${timeText(applied.from)}`, onRemove: () => removeCondition({ from: "" }) } : null,
    applied.to ? { key: "to", label: `结束 ${timeText(applied.to)}（不含）`, onRemove: () => removeCondition({ to: "" }) } : null,
  ].filter((chip) => chip !== null);
  const TIME_EXPLAIN = "时间范围两个页签共用：在一边改了查询，另一边也按新时间重读。时间精确到秒，结束时间不含所填时刻。";
  const setFrom = (from: string) => setTimeDraft((value) => ({ ...value, from }));
  const setTo = (to: string) => setTimeDraft((value) => ({ ...value, to }));
  const dataColumns = 7 + (advisorVisible ? 1 : 0) + (columns.isVisible("remark") ? 1 : 0);
  // 伸展列（hierarchy.md「列宽和间隙」②）：用户、备注宽度够时显示全文，不够时只收这两列（用户编码和常见昵称不先于账单号被截），多出的宽度由列间空格子均分。
  // 别的列都收到内容宽，所以按「容器宽 − 其余各列宽」算出伸展列能拿多少：内容短的那列先拿全文或平分的一份，剩下的给另一列。
  useLayoutEffect(() => {
    const table = document.querySelector<HTMLTableElement>("table.d4-bills");
    const box = table?.parentElement;
    if (!table || !box) return;
    const fit = () => {
      const stretch = (["user", "remark"] as const).flatMap((key) => {
        const head = table.querySelector<HTMLElement>(`thead th.d4-col-${key}`);
        if (!head) return [];
        const pad = parseFloat(getComputedStyle(head).paddingLeft) + parseFloat(getComputedStyle(head).paddingRight);
        const title = head.querySelector<HTMLElement>(".rd-th-inner")?.scrollWidth ?? 0;
        const lines = (part: string) => [...table.querySelectorAll<HTMLElement>(`tbody td.d4-col-${key} ${part}`)].map((el) => el.scrollWidth);
        const content = Math.max(title, ...lines(".rd-cell-main"), ...lines(".rd-cell-sub"));
        // 用户编码永不截，昵称至少保留到 160px（短于 160px 时完整显示），不先于账单号被压成 6 个字（ST-03）；备注至少放得下表头。
        const floor = key === "user" ? Math.max(0, ...lines(".rd-cell-sub"), Math.min(content, 160)) : title;
        return [{ key, pad, content, floor }];
      });
      let room = box.clientWidth - [...table.querySelectorAll<HTMLElement>("thead th:not(.d4-gap):not(.d4-col-user):not(.d4-col-remark)")].reduce((sum, th) => sum + th.getBoundingClientRect().width, 0);
      stretch.sort((a, b) => a.content - b.content).forEach((col, index) => {
        const share = room / (stretch.length - index) - col.pad;
        const width = Math.ceil(Math.max(col.floor, Math.min(col.content, share)) + col.pad);
        table.style.setProperty(`--d4-${col.key}-w`, `${width}px`);
        room -= width;
      });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [bills.records, advisorVisible, columns, loading, error, tab]);
  const columnCount = dataColumns * 2 - 1;  // 列之间的空格子也算

  const globalPane = <>
    {bizNo && (
      <div data-proof="d4-deep-link">
        {loading ? <Notice tone="neutral">正在定位账单 <span data-mono>{bizNo}</span></Notice>
          : notFound ? <Notice tone="warn">没有找到账单 <span data-mono>{bizNo}</span></Notice>
            : <Notice tone="neutral">已定位账单 <span data-mono>{bizNo}</span></Notice>}
      </div>
    )}
    {showGlobalConclusion && globalConclusion}
    <Panel flush title="全平台账单" sub={`时间为${businessZone().label}`} actions={<ColumnPicker columns={columns} />}>
      <div className="d-panel-filter">
        <FilterBar
          scope={<div className="rd-filter-scope-row"><Segments label="账单类型" value={type} onChange={(next) => { setType(next); setPage(1); }}
            items={BILL_TYPES.map(([value, label]) => ({ value, label }))} /></div>}
          onSubmit={applyFilters}
          querying={loading}
          onClear={clearFilters}
          canClear={hasConditions || draftChanged}
          moreCount={appliedChips.length}
          more={<>
            <FilterField label="用户编码或系统编号"><Input aria-label="用户编码或系统编号" aria-invalid={filterProblem?.kind === "user" || undefined} placeholder="比如 U00000005 或 5" value={draft.userId} onChange={(event) => setDraft((value) => ({ ...value, userId: event.target.value }))} /></FilterField>
            <FilterField label={<span>开始时间（北京时间）<Explain label="时间范围的说明" content={TIME_EXPLAIN} /></span>}>
              <Input aria-label="开始时间" aria-invalid={filterProblem?.kind === "time" || undefined} type="datetime-local" step="1" value={timeDraft.from} onChange={(event) => setFrom(event.target.value)} />
            </FilterField>
            <FilterField label="结束时间（北京时间，不含）">
              <Input aria-label="结束时间" aria-invalid={filterProblem?.kind === "time" || undefined} type="datetime-local" step="1" value={timeDraft.to} onChange={(event) => setTo(event.target.value)} />
            </FilterField>
          </>}
          applied={appliedChips}
          result={draftChanged ? ((rest) => rest ? `条件未应用 · 已应用：${rest}` : "条件未应用")(appliedConditions(applied, type, bizNo, false)) : undefined}
          notice={filterProblem && (
            <span data-proof="d4-filter-refused">
              {PROBLEM_TEXT[filterProblem.kind]}没有查询{error ? "。" : "，下面仍是上次的结果。"}
            </span>
          )}
        >
          <FilterField><Select aria-label="账单状态" value={draft.status} onChange={(status) => setDraft((value) => ({ ...value, status }))} options={statusOptions} /></FilterField>
          <FilterField grow><Input aria-label="账单关键词" placeholder="账单号 / 用户编码 / 昵称 / 备注" value={draft.keyword} onChange={(event) => setDraft((value) => ({ ...value, keyword: event.target.value }))} /></FilterField>
        </FilterBar>
      </div>
      <Table label="全平台账单" aria-busy={loading} data-tight="" className="d4-bills d4-gapped">
        <thead><tr>{gapped("th", [
          <Th key="bill" sticky="start" className="d4-col-bill">账单</Th>,
          <Th key="user" className="d4-col-user">用户</Th>,
          advisorVisible && <Th key="advisor" className="d4-col-advisor"><span title="现在负责这位用户的专属客服；没有写「无」。">专属客服</span></Th>,
          <Th key="status">状态</Th>,
          <Th key="type" className="d4-col-type">类型</Th>,
          <Th key="amount" align="right">金额</Th>,
          <Th key="time">时间</Th>,
          columns.isVisible("remark") && <Th key="remark" className="d4-col-remark">备注</Th>,
          <Th key="action" sticky="end">操作</Th>,
        ])}</tr></thead>
        <tbody>
          {loading ? <TableLoading columns={columnCount} rows={Math.min(pageSize, 10)} />
            : error ? (
              <TableMessage columns={columnCount}>
                <div data-proof="d4-fail-closed">
                  <BlockState state="error" title="全平台账单加载失败" detail={error} onRetry={() => setBillsReload((value) => value + 1)} />
                </div>
              </TableMessage>
            )
              : bills.records.length === 0 ? (
                <TableMessage columns={columnCount} role="status">
                  暂无匹配账单流水；空数据不代表已经对平{hasConditions && <> <Button size="sm" onClick={clearFilters}>清除筛选</Button></>}
                </TableMessage>
              )
                : bills.records.map((row) => {
                  const status = billStatus(row.status, "未知");
                  // 筛成一种状态时它就是这张表的默认状态：灰字，图标不变，颜色留给例外行（VS-21）。
                  const single = applied.status !== "" && row.status.toUpperCase() === applied.status;
                  const remark = formatD4Remark(row.remark);
                  return (
                    <Tr key={row.id} selected={detail?.tab === "all" && detail.id === row.id} mark={bizNo && row.bizNo === bizNo ? "hit" : undefined} onOpen={() => openDetail("all", row.id)}>
                      {gapped("td", [
                      <Td key="bill" sticky="start" className="d4-col-bill"><Cell title={row.bizNo} main={billNoCell(row.bizNo)} /></Td>,
                      <Td key="user" className="d4-col-user"><Cell title={userLabel(row)} main={<span className="rd-cell-clip">{operatorNicknameText(row.nickname ?? "") || "—"}</span>} sub={<span data-mono>{row.userNo}</span>} /></Td>,
                      advisorVisible && <Td key="advisor" className="d4-col-advisor">{row.supportAdvisorName
                        ? <AdminIdentityCell identity={row.supportAdvisorIdentity} fallback={<Cell title={row.supportAdvisorName} main={advisorName(row.supportAdvisorName)} />} />
                        : <Cell main={<span className="d4-aux">无</span>} />}</Td>,
                      // 已入账、成功这类正常状态不加粗，只有要处理、异常的保留 500 并带胶囊（ST-76，hierarchy 修订 5）。
                      <Td key="status"><span className="d4-tag" data-quiet={single || status.tone === "ok" ? "" : undefined} data-gray={single ? "" : undefined}><StatusTag filled={!single && status.tone !== "ok"} tone={status.tone}>{status.label}</StatusTag></span></Td>,
                      <Td key="type" className="d4-col-type"><Cell title={[BILL_TYPE_LABELS[row.billType], billDetail(row)].filter(Boolean).join(" · ")} main={BILL_TYPE_LABELS[row.billType]} sub={billDetail(row) ? <span title={d4SubtypeCode(row.subtype) ? `业务类型原值 ${d4SubtypeCode(row.subtype)}` : undefined}>{billDetail(row)}</span> : undefined} /></Td>,
                      <Td key="amount" align="right"><Cell num main={fixedMoneyCell(signedBillRaw(row), row.asset, { strong: true, cat: "rd-cat-flow", signed: true })} sub={<>余 {fixedAmountSpan(row.balanceAfter, row.asset, { cat: "rd-cat-hold" })} {unit(row.asset)}</>} /></Td>,
                      <Td key="time"><Cell num main={<ListTime value={row.createdAt} />} /></Td>,
                      columns.isVisible("remark") && <Td key="remark" className="d4-col-remark"><Cell title={remark.label} main={remark.label} /></Td>,
                      <Td key="action" sticky="end"><Button size="sm" onClick={() => viewAccount(row)}>查这个用户</Button></Td>,
                      ])}
                    </Tr>
                  );
                })}
        </tbody>
      </Table>
      {/* 服务端分页：Pager 按服务端返回的总数翻页 */}
      {!error && bills.total > 0 && (
        <Pager label="全平台账单" total={bills.total} page={page} pageSize={pageSize} sizes={PAGE_SIZES} loading={loading}
          note={loading ? undefined : `本页：入账 ${stats.inflow} 条 · 出账 ${stats.outflow} 条 · 处理中 ${stats.pending} 条`}
          onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
      )}
    </Panel>
  </>;

  const userRefused = userProblem && (
    <span data-proof="d4-user-refused">
      {PROBLEM_TEXT[userProblem.kind]}没有查询{userData ? `，下面仍是 ${userLabel(userData.ledger)} 的结果。` : "。"}
    </span>
  );
  // 对不上的拆开说：几条账单、哪些币种钱包有差额（金额只在下方钱包差额一处显示、带完整精度，结论只写受影响币种和去哪核对，F08、DP-61）。
  const reconciliation = running?.reconciliation;
  const walletGapAssets = walletChecked && reconciliation
    ? (["USDT", "UVT"] as const).filter((asset) => !zeroAmount(reconciliation[asset])).map((asset) => unit(asset))
    : [];
  const walletGapNote = walletGapAssets.length > 0 ? `${walletGapAssets.join("、")} 钱包与期末余额有差额（见下方当前钱包差额）` : "";
  const unsettledNote = running && running.unsettledCount > 0 ? `另有 ${running.unsettledCount} 条未结算的不参与核对` : "";
  const notComparedNote = !running || walletChecked ? ""
    : running.reconciliationScope === "HISTORICAL_RANGE" ? "结束时间早于现在，没有和当前钱包比。" : "没有和当前钱包比。";
  const conclusionHint = breakCount > 0
    ? `${[rowBreaks > 0 ? `${rowBreaks} 条账单对不上` : "", walletGapNote].filter(Boolean).join("，")}。到对应业务单或「余额与资产调整」核查${unsettledNote ? `；${unsettledNote}` : ""}。`
    : [notComparedNote, unsettledNote && `${unsettledNote}。`].filter(Boolean).join("");
  const userConclusion = running && userData && (
      <Conclusion state={breakCount > 0 ? "danger" : nothingToCheck ? "neutral" : "ok"} lead={breakCount > 0} icon={breakCount > 0 ? undefined : nothingToCheck ? Info : CheckCircle2}
        explain={running.reconciliationScope === "HISTORICAL_RANGE"
          ? <><p>历史时段不与当前钱包对比。</p><p>{running.reconciliationNote}</p></>
          : <>
            <p>期初：各币种开始时间前的最后已结算余额。</p>
            <p>逐笔：只核对已结算的账单，未结算的不算。</p>
            <p>钱包：查到现在时，再拿期末余额和钱包比。</p>
            <p>区间没有新账单时，期末沿用期初。</p>
          </>}
        hint={conclusionHint || undefined}
        action={breakCount > 0 && reach("/users/assets", "user_c3_read") ? <Link className="rd-link" href="/users/assets" prefetch={false}>余额与资产调整</Link> : undefined}>
        {breakCount > 0
          ? <>余额核对：<b>{breakCount}</b> 处对不上</>
          : nothingToCheck ? "这段时间没有账单，没有可核对的余额"
            : walletChecked ? "余额都对得上，且最终余额与钱包一致" : running.rows.length === 0 ? "这段时间没有新账单，期初与期末余额一致" : "这段时间的账单余额都对得上"}
      </Conclusion>
  );
  const PERIOD_EXPLAIN = "这段时间里这个用户全部账单的合计：入账加、出账减。处理中、失败、已拒绝、已取消的账单也算在内，所以不一定等于钱包实际变化。历史截止区间不和当前钱包比，所以这里显示账单净变动。";
  // 净变动里算进了还没结算的账单，按币种常显条数（口径不同的地方写在格子上，PG-29）。
  const notSettledNote = (asset: "USDT" | "UVT") => {
    const rows = userData?.ledger.rows.filter((row) => row.asset === asset) ?? [];
    const pending = rows.filter((row) => PENDING_STATUSES.includes(row.status.toUpperCase())).length;
    const other = rows.filter((row) => ["FAILED", "REJECTED", "CANCELLED"].includes(row.status.toUpperCase())).length;
    return [pending && `含处理中 ${pending} 条`, other && `含失败或取消 ${other} 条`].filter(Boolean).join("，") || undefined;
  };
  const userPane = <>
    <Panel className="d-filter-panel">
      <FilterBar onSubmit={openUser} action={<Button type="submit" disabled={userLoading}>查询</Button>}
        result={userDraftChanged ? "条件未应用" : undefined} notice={userRefused}>
        <FilterField grow><Input ref={userInputRef} autoFocus={!selectedUserId} aria-label="按用户查账单的用户编码或系统编号" aria-invalid={userProblem?.kind === "user" || undefined} placeholder="用户编码或系统编号" value={userInput} onChange={(event) => setUserInput(event.target.value)} /></FilterField>
        <span className="rd-filter-group">
          <label className="rd-note" htmlFor="d4-user-from">开始时间（北京时间）</label>
          <Input id="d4-user-from" aria-label="开始时间" aria-invalid={userProblem?.kind === "time" || undefined} type="datetime-local" step="1" value={timeDraft.from} onChange={(event) => setFrom(event.target.value)} />
        </span>
        <span className="rd-filter-group">
          <label className="rd-note" htmlFor="d4-user-to">结束时间（北京时间，不含）</label>
          <Input id="d4-user-to" aria-label="结束时间" aria-invalid={userProblem?.kind === "time" || undefined} type="datetime-local" step="1" value={timeDraft.to} onChange={(event) => setTo(event.target.value)} />
          <Explain label="时间范围的说明" content={TIME_EXPLAIN} />
        </span>
      </FilterBar>
    </Panel>
    {/* 用户账单结果区：加载、失败、读到三种状态都在这一层里，重试时焦点落在这里，不落到整页或带筛选栏的整个页签（BUG-710 F03）。 */}
    <div className="rd-tab-stack" data-d4-user-result="">
    {!selectedUserId ? <BlockState state="empty" title="还没选用户" detail="输入用户编码或系统编号，点「查询」。" />
      : userError?.notFound ? <BlockState state="empty" title={`没有找到用户 ${userCode(selectedUserId)}`} detail="检查用户编码或系统编号，改好后点「查询」。" />
      : userError ? (
        <div data-proof="d4-fail-closed">
          <BlockState state="error" title="用户账单加载失败" detail={userError.message} onRetry={() => setUserReload((value) => value + 1)} />
        </div>
      )
        : !userData || !running ? <>
          <Conclusion state="unknown">正在加载…</Conclusion>
          <Panel flush title="余额核对">
            <Table label="余额核对" aria-busy><tbody><TableLoading columns={5} rows={5} /></tbody></Table>
          </Panel>
        </> : <>
          {/* 外层 display: contents 保留页面指纹的锚点。存量区（当前钱包，不随时间范围变）与时段区（这段时间净变动及期初/期末，随时间范围变）物理分域（DESIGN-CORE 红线 2、F09）。 */}
          <div className="rd-contents" data-proof="d4-running-balance">{userConclusion}
          {(() => {
            const usdtBal = formatFixedAmount(userData.ledger.balance.USDT, { decimals: 2, currency: unit("USDT") });
            const uvtBal = formatFixedAmount(userData.ledger.balance.UVT, { decimals: 2, currency: unit("UVT") });
            const stockItems: DListBandItem[] = [
              {
                key: "usdt-balance",
                label: "USDT 当前余额",
                dot: "neutral",
                value: usdtBal.display,
                unit: unit("USDT"),
                valueTitle: usdtBal.full,
                valueAriaLabel: usdtBal.full,
                zero: usdtBal.isZero,
                sub: "取自用户当前钱包，不随时间范围变",
              },
              {
                key: "uvt-balance",
                label: "UVT 当前余额",
                dot: "neutral",
                value: uvtBal.display,
                unit: unit("UVT"),
                valueTitle: uvtBal.full,
                valueAriaLabel: uvtBal.full,
                zero: uvtBal.isZero,
                sub: "取自用户当前钱包，不随时间范围变",
              },
            ];
            if (walletChecked && running.reconciliation) {
              const usdtDiff = formatWalletDiff(running.reconciliation.USDT, "USDT");
              const uvtDiff = formatWalletDiff(running.reconciliation.UVT, "UVT");
              stockItems.push(
                {
                  key: "usdt-diff",
                  label: "USDT 钱包差额",
                  dot: usdtDiff.isZero ? "ok" : "danger",
                  tone: usdtDiff.isZero ? "neutral" : "danger",
                  value: usdtDiff.display,
                  unit: unit("USDT"),
                  valueTitle: usdtDiff.full,
                  valueAriaLabel: usdtDiff.full,
                  zero: usdtDiff.isZero,
                  sub: "钱包减区间期末已结算余额",
                },
                {
                  key: "uvt-diff",
                  label: "UVT 钱包差额",
                  dot: uvtDiff.isZero ? "ok" : "danger",
                  tone: uvtDiff.isZero ? "neutral" : "danger",
                  value: uvtDiff.display,
                  unit: unit("UVT"),
                  valueTitle: uvtDiff.full,
                  valueAriaLabel: uvtDiff.full,
                  zero: uvtDiff.isZero,
                  sub: "钱包减区间期末已结算余额",
                },
              );
            }
            return <DListBand label="当前余额" mode="summary" items={stockItems} />;
          })()}</div>
          {(() => {
            const PERIOD_BALANCE_NOTE = "期初取开始时间前最后一笔已结算余额；期末取区间最后一笔已结算余额，没有新流水时沿用期初。未提供的币种余额不按 0 推算。";
            const periodRangeText = appliedTimeRange({ from: userData.from, to: userData.to });
            const periodNetItems: DListBandItem[] = !walletChecked ? (() => {
              const usdtNet = formatFixedAmount(userData.ledger.totals.USDT ?? "0", { decimals: 2, currency: unit("USDT"), signed: true });
              const uvtNet = formatFixedAmount(userData.ledger.totals.UVT ?? "0", { decimals: 2, currency: unit("UVT"), signed: true });
              return [
                {
                  key: "usdt-net",
                  label: "这段时间 USDT 净变动",
                  dot: "neutral",
                  value: usdtNet.display,
                  unit: unit("USDT"),
                  valueTitle: usdtNet.full,
                  valueAriaLabel: usdtNet.full,
                  zero: usdtNet.isZero,
                  sub: notSettledNote("USDT") ?? "区间内全部账单净合计",
                  explain: { label: "这段时间净变动的口径", content: PERIOD_EXPLAIN },
                },
                {
                  key: "uvt-net",
                  label: "这段时间 UVT 净变动",
                  dot: "neutral",
                  value: uvtNet.display,
                  unit: unit("UVT"),
                  valueTitle: uvtNet.full,
                  valueAriaLabel: uvtNet.full,
                  zero: uvtNet.isZero,
                  sub: notSettledNote("UVT") ?? "区间内全部账单净合计",
                },
              ];
            })() : [];
            const periodBalanceCells = balanceAssets.flatMap((asset) => {
              const assetUnit = unit(asset);
              const openRaw = running.openingBalances[asset];
              const closeRaw = running.closingBalances[asset];
              const openFixed = openRaw === undefined ? null : formatFixedAmount(openRaw, { decimals: 2, currency: assetUnit });
              const closeFixed = closeRaw === undefined ? null : formatFixedAmount(closeRaw, { decimals: 2, currency: assetUnit });
              return [
                {
                  key: `${asset}-open`,
                  label: `${assetUnit} 期初余额`,
                  fixed: openFixed,
                  unit: assetUnit,
                  emptyWords: openRaw === undefined && !userData.from ? "未选开始时间" : undefined,
                  sub: openRaw !== undefined ? "开始时间前最后一笔已结算余额" : !userData.from ? "填开始时间后显示期初" : "开始时间前无已结算记录，不按 0 推算",
                },
                {
                  key: `${asset}-close`,
                  label: `${assetUnit} 期末余额`,
                  fixed: closeFixed,
                  unit: assetUnit,
                  emptyWords: undefined,
                  sub: closeRaw !== undefined ? (running.rows.length === 0 ? "区间无新流水，沿用期初" : "区间最后一笔已结算余额，该币种没有则沿用期初") : "未提供余额，不按 0 推算",
                },
              ];
            });
            if (!periodNetItems.length && !periodBalanceCells.length) return null;
            return (
              <Panel flush title={walletChecked ? "区间期初与期末" : "这段时间"}
                sub={<span title={PERIOD_BALANCE_NOTE}>{walletChecked ? PERIOD_BALANCE_NOTE : `${periodRangeText} · 随时间范围变化`}</span>}
                actions={walletChecked ? <span className="d4-scope-tag">{periodRangeText}</span> : undefined}>
                {periodNetItems.length > 0 && (
                  <div className="d-band d4-period-band" data-cols={periodNetItems.length} data-mode="summary" role="group" aria-label="这段时间账单净变动">
                    {periodNetItems.map((item) => (
                      <div key={item.key} className="d-gtab" data-cp="stat" data-tone={item.tone ?? "neutral"}>
                        <div className="d-gtab-hd">
                          <i className="d-gdot" data-tone={item.dot ?? "neutral"} aria-hidden="true" />
                          <span className="d-gtab-name">{item.label}</span>
                          {item.explain && (
                            <span className="d-gtab-tip">
                              <Explain label={item.explain.label} content={item.explain.content} side="bottom" align="end" />
                            </span>
                          )}
                        </div>
                        <div className="d-gtab-v" data-zero={item.zero ? "" : undefined} title={item.valueTitle} aria-label={item.valueAriaLabel}>
                          <b>{item.value}</b>
                          {item.unit && <>{" "}<span>{item.unit}</span></>}
                        </div>
                        {item.sub && <div className="d-gtab-s">{item.sub}</div>}
                      </div>
                    ))}
                  </div>
                )}
                {periodBalanceCells.length > 0 && (
                  <>
                    {!walletChecked && (
                      <div className="d4-period-subhead">
                        <span className="d4-period-subtitle">区间期初与期末</span>
                        <span className="rd-panel-sub" title={PERIOD_BALANCE_NOTE}>{PERIOD_BALANCE_NOTE}</span>
                      </div>
                    )}
                    <div className="d-band d4-period-band d4-period-balances" data-cols={periodBalanceCells.length} data-mode="summary" role="group" aria-label="区间期初与期末">
                      {periodBalanceCells.map((cell) => (
                        <div key={cell.key} className="d-gtab" data-cp="stat" data-tone="neutral">
                          <div className="d-gtab-hd">
                            <i className="d-gdot" data-tone="neutral" aria-hidden="true" />
                            <span className="d-gtab-name">{cell.label}</span>
                          </div>
                          <div className="d-gtab-v" data-zero={!cell.fixed || cell.fixed.isZero ? "" : undefined} data-words={cell.emptyWords ? "" : undefined} title={cell.fixed?.full} aria-label={cell.fixed?.full}>
                            <b>{cell.fixed ? cell.fixed.display : cell.emptyWords ?? "—"}</b>
                            {cell.fixed && <>{" "}<span>{cell.unit}</span></>}
                          </div>
                          <div className="d-gtab-s">{cell.sub}</div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </Panel>
            );
          })()}
          <Panel flush title="余额核对" sub={[
            userLabel(userData.ledger),
            // B165：有键才写这一段，只写一次；null 写「无专属客服」，旧后端无键不写。
            userData.ledger.supportAdvisorName === undefined ? "" : userData.ledger.supportAdvisorName ? `专属客服 ${adminIdentityFullText(userData.ledger.supportAdvisorIdentity, userData.ledger.supportAdvisorName)}` : "无专属客服",
            `${userData.from || userData.to ? "这段时间" : "全部"}账单 ${userData.ledger.total.toLocaleString("en-US")} 条`,
            "最新在前",
            `时间为${businessZone().label}`,
          ].filter(Boolean).join(" · ")}
            actions={rowBreaks > 0 ? <Check label={`只看对不上的账单（${rowBreaks} 条）`} checked={onlyBreaks} onChange={(event) => { setOnlyBreaks(event.target.checked); setUserPage(1); }} /> : undefined}>
            <Table label="余额核对" data-tight="" className="d4-checks d4-gapped">
              <thead><tr>{gapped("th", [
                <Th key="bill">账单</Th>,
                <Th key="result"><span title="未结算的账单不参与钱包核对。">核对结果</span></Th>,
                <Th key="amount" align="right">金额</Th>,
                <Th key="balance" align="right">变动后余额</Th>,
                <Th key="time">时间</Th>,
              ])}</tr></thead>
              <tbody>
                {pageChecks.length === 0
                  ? <TableMessage columns={9} role="status">{userData.from || userData.to ? "这段时间该用户没有账单。" : "该用户暂无账单。"}</TableMessage>
                  : pageChecks.map((row) => (
                    <Tr key={row.bill.id} selected={detail?.tab === "user" && detail.id === row.bill.id} mark={row.breakDetected ? "danger" : undefined} onOpen={() => openDetail("user", row.bill.id)}>
                      {gapped("td", [
                      // 账单格两行对调（hierarchy 3b）：第 1 行类型 · 明细（普通，同名只写类型），第 2 行单号（次要、等宽、中间省略）。核对结果是状态，排在金额前（ST-01）。
                      <Td key="bill"><Cell title={row.bill.bizNo} main={<span title={d4SubtypeCode(row.bill.subtype) ? `业务类型原值 ${d4SubtypeCode(row.bill.subtype)}` : undefined}>{[BILL_TYPE_LABELS[row.bill.billType], billDetail(row.bill)].filter(Boolean).join(" · ")}</span>} sub={<span data-mono>{shortBillNo(row.bill.bizNo)}</span>} /></Td>,
                      <Td key="result">{row.breakDetected
                        ? <Cell main={<StatusTag filled tone="danger">对不上</StatusTag>} sub={<span data-tone="danger">差 {fixedAmountSpan(row.difference, row.bill.asset, { signed: true })} {unit(row.bill.asset)}</span>} />
                        : row.settlementBucket === "UNSETTLED"
                          ? <StatusTag filled tone="done">未结算</StatusTag>
                          : <span className="d4-tag" data-quiet="" data-weak=""><StatusTag tone="neutral" icon={CheckCircle2}>对得上</StatusTag></span>}</Td>,
                      <Td key="amount" align="right"><Cell num main={fixedMoneyCell(signedBillRaw(row.bill), row.bill.asset, { strong: false, cat: "rd-cat-flow", signed: true })} /></Td>,
                      <Td key="balance" align="right"><Cell num main={fixedMoneyCell(row.bill.balanceAfter, row.bill.asset, { strong: true, cat: "rd-cat-hold" })}
                        sub={row.breakDetected && row.expectedBalanceAfter !== null ? <>期望 {fixedAmountSpan(row.expectedBalanceAfter, row.bill.asset, { cat: "rd-cat-hold" })} {unit(row.bill.asset)}</> : undefined} /></Td>,
                      <Td key="time"><Cell num main={<ListTime value={row.bill.createdAt} />} /></Td>,
                      ])}
                    </Tr>
                  ))}
              </tbody>
            </Table>
            {shownChecks.length > 0 && (
              <Pager label="余额核对" total={shownChecks.length} page={Math.min(userPage, userPages)} pageSize={userPageSize} sizes={PAGE_SIZES}
                onPage={setUserPage} onPageSize={(size) => { setUserPageSize(size); setUserPage(1); }} />
            )}
          </Panel>
          <Fold title="分类合计" icon={Layers} summary={userData.ledger.rows.length === 0 ? "没有账单" : categories.length ? `${categories.length} 类净合计不为 0` : "各类净合计都是 0"}
            explain="按时间范围内的全部账单合计，入账加、出账减；处理中、失败、已取消的也算。净合计是 0 不代表没有账单，一入一出也会相抵。">
            {categories.length > 0 ? <>
              <Table label="分类合计">
                <thead><tr><Th>类型</Th><Th align="right">USDT</Th><Th align="right">UVT</Th></tr></thead>
                <tbody>
                  {categories.map((row) => (
                    <Tr key={row.key}>
                      <Td>{row.label}</Td>
                      {/* 分类合计是入账加、出账减的净差，带正负号，用正文色，0 弱色（VS-11）；统一两位小数，悬停看完整原值（M-04）。 */}
                      <Td align="right"><Cell num main={fixedAmountSpan(row.usdt, "USDT", { signed: true, mutedZero: true })} /></Td>
                      <Td align="right"><Cell num main={fixedAmountSpan(row.uvt, "UVT", { signed: true, mutedZero: true })} /></Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
              {categories.length < BILL_TYPES.length - 1 && <p className="rd-note">其余类型净合计为 0</p>}
            </> : <p className="rd-note">{userData.ledger.rows.length === 0 ? "这段时间没有账单。" : "八类账单的净合计都是 0。"}</p>}
          </Fold>
        </>}
    </div>
  </>;

  const links = [
    reach("/users/assets", "user_c3_read") && <Link key="assets" className="rd-link" href="/users/assets" prefetch={false}>余额与资产调整</Link>,
    reach("/finance/recon", "finance_d1_read") && <Link key="recon" className="rd-link" href="/finance/recon" prefetch={false}>充值与收款对账</Link>,
    reach("/finance/withdrawals") && <Link key="withdrawals" className="rd-link" href="/finance/withdrawals" prefetch={false}>提现审核</Link>,
    reach("/finance/pool") && <Link key="pool" className="rd-link" href="/finance/pool" prefetch={false}>资金储备与应付款</Link>,
    reach("/platform/audit", "platform_a2_read") && <Link key="audit" className="rd-link" href="/platform/audit" prefetch={false}>操作记录与审批</Link>,
    reach("/platform/events") && <Link key="events" className="rd-link" href="/platform/events" prefetch={false}>用户行为事件</Link>,
    reach("/analytics/export", "bi_l5_read") && <Link key="export" className="rd-link" href="/analytics/export" prefetch={false}>数据导出与监管报告</Link>,
  ].filter(Boolean);

  return <>
    {header}
    {exportMaskingResult?.maskingFallback && (
      <ExportMaskingFallbackNotice what="账单" columns="用户编码和业务编号" confirmedMasked={exportMaskingResult.maskingPolicy === "MASKED"} onDismiss={() => setExportMaskingResult(undefined)} />
    )}
    {canGlobalRead ? <>
      <PageTabs ids={tabIds} label="账本内容" value={tab} onChange={setView}
        items={[{ value: "all", label: "全平台账单" }, { value: "user", label: "按用户查账单" }]} />
      <div {...tabIds.panel(tab)} className="rd-tab-pane">{tab === "all" ? globalPane : userPane}</div>
    </> : userPane}
    {links.length > 0 && (
      <nav className="rd-links" aria-label="相关页面">
        <span>相关页面</span>
        {links}
      </nav>
    )}

    <Drawer open={Boolean(shown)} onClose={() => setDetail(null)} title="账单详情" icon={Receipt} tone="role-other"
      sub={shown && <>
        <span className="rd-drawer-ref">
          <span data-mono>{billNoWithBreaks(shown.bill.bizNo)}</span>
          <IconButton aria-label="复制账单号" data-size="sm" onClick={() => copyBizNo(shown.bill.bizNo)}><Copy size={13} aria-hidden /></IconButton>
        </span>
        <StatusTag tone={billStatus(shown.bill.status).tone}>{billStatus(shown.bill.status).label}</StatusTag>
      </>}
      nav={{
        hasPrev: drawerIndex > 0,
        hasNext: drawerIndex >= 0 && drawerIndex < drawerRows.length - 1,
        onPrev: () => { if (drawerIndex > 0) openDetail(tab, drawerRows[drawerIndex - 1].bill.id); },
        onNext: () => { if (drawerIndex < drawerRows.length - 1) openDetail(tab, drawerRows[drawerIndex + 1].bill.id); },
      }}
      footer={shown && detail?.tab === "all" ? <Decision primary={<Button variant="primary" onClick={() => viewAccount(shown.bill)}>查这个用户</Button>} /> : undefined}>
      {shown && <>
        <JudgmentPoints title={`判断要点 · 时间为${businessZone().label}`} rows={judgment(shown)} />
        <Facts>
          {shown.check && <>
            {/* 每一行的核对读数都看得到，不只断点行（F02）：期望是上一笔余额加减这笔金额。 */}
            <Fact k="按上一笔算应为">{shown.check.expectedBalanceAfter === null ? "—" : `${amountText(shown.check.expectedBalanceAfter)} ${unit(shown.bill.asset)}`}</Fact>
            <Fact k="差额" tone={shown.check.breakDetected ? "danger" : undefined}>{shown.check.settlementBucket === "UNSETTLED" ? "不参与核对" : `${signedDiff(shown.check.difference)} ${unit(shown.bill.asset)}`}</Fact>
          </>}
          <Fact k="类型">{BILL_TYPE_LABELS[shown.bill.billType]}</Fact>
          <Fact k="明细">{formatD4Subtype(shown.bill.subtype)}{d4SubtypeCode(shown.bill.subtype) && <Explain label="业务类型原值" content={`这类账单还没有中文名，业务类型原值 ${d4SubtypeCode(shown.bill.subtype)}，技术详情里也有。`} />}</Fact>
          <Fact k="备注">{formatD4Remark(shown.bill.remark).label}</Fact>
        </Facts>
        <Fold inset title="技术详情" summary={`账单记录号 ${shown.bill.id}`}>
          <div className="rd-fold-flush">
            <Facts>
              <Fact k="原始备注">{shown.bill.remark ? <span data-mono>{shown.bill.remark}</span> : "—"}</Fact>
              <Fact k="业务类型原值"><span data-mono>{shown.bill.bizType}</span></Fact>
              <Fact k="方向">{`${credit(shown.bill) ? "入账" : "出账"}（${shown.bill.direction}）`}</Fact>
              <Fact k="更新时间"><span title={formatBusinessTimeFull(shown.bill.updatedAt, "") || undefined}>{formatBusinessTimeCompact(shown.bill.updatedAt, "—")}</span></Fact>
            </Facts>
          </div>
        </Fold>
      </>}
    </Drawer>
  </>;
}
