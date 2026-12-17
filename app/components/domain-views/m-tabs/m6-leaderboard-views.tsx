"use client";

/**
 * M6 业绩榜（改版）的展示件：前三名、全部排名、分页、公开成绩。只画接口给的数，不另算名次和差距。
 * 数字写法：金额按后端原值，千分位，去掉补的末尾 0，同一组按最多的小数位对齐（至少两位），不舍入、不缩写；人数千分位。
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { ListOrdered, Trophy } from "lucide-react";
import { AdminIdentityInline, adminIdentityFullText, BlockState, Button, Cell, Explain, Fact, Facts, Notice, Panel, Select, StatusTag, Table, TableLoading, TableMessage, Td, Th, Tr } from "@/app/components/rd";
import type { SupportBoardCount, SupportBoardKey, SupportBoardQualification, SupportBoardRow } from "./support-leaderboard";
import { amountDisplay } from "@/lib/format";
import { advisorAccountShown } from "@/lib/admin/support-advisor-contract";
import { perfCountText, perfNote, perfText, type BoardExtra, type PerfCount, type PerfTotals, type PerfValue } from "./perf-view";

/* ---------------- 名字和口径 ---------------- */

export const BOARD_LABEL: Record<SupportBoardKey, string> = { netContribution: "业绩额", firstPayment: "首充人数", customers: "当前绑定客户" };

export function referenceMonthNote(month?: string) {
  return `业绩额、首充人数是${month ? ` ${month} ` : "这个月"}的参考数。`;
}

/** 三类榜各一句话：只写数据（跟不跟月份、单位），怎么算收进问号。 */
export const BOARD_DEFINITION: Record<SupportBoardKey, { line: string; rows: { k: string; v: string }[] }> = {
  netContribution: {
    line: "按所选月份 · USDT",
    rows: [
      { k: "客户入金", v: "充值到账加合格的购机直付；人工加款、奖励不算。" },
      { k: "客户提现", v: "钱包实际扣的，含手续费。" },
      { k: "算给谁", v: "发生时绑定的客服和所在的组；更正记在确认月，算给原来那笔的客服和组。" },
    ],
  },
  firstPayment: {
    line: "按所选月份 · 人",
    rows: [
      { k: "算谁", v: "每位客户只算一次：最早一笔成功的充值或付费购机。" },
      { k: "算给谁", v: "付款时这位客户的专属客服，算在付款的那个月。" },
    ],
  },
  customers: {
    line: "现在的数 · 人",
    rows: [
      { k: "算谁", v: "发布时名下有效绑定的客户，同一位客户只算一次；不是这个月新增。" },
      { k: "时间", v: `每次发布时重新数，不随所选月份变；表里的${referenceMonthNote()}` },
    ],
  },
};

/** 后端新版（按时间段看）上线后的说法：照 PRD「给运营和客服看的规则」，口径不变，句子改短。 */
export const BOARD_DEFINITION_RANGE: Record<SupportBoardKey, { line: string; rows: { k: string; v: string }[] }> = {
  netContribution: {
    line: "按所选时间段 · USDT · 以实际结算为准",
    rows: [
      { k: "业绩额", v: "客户入金减客户提现，可以是负数，只算 USDT；以系统入账为准。" },
      { k: "客户入金", v: "链上和银行卡充值到账，加链上或银行卡付款的合格购机（按业务价），同一笔只算一次。余额购机、余额退款、人工加款、奖励不算。" },
      { k: "客户提现", v: "成功的提现，按钱包实际扣的，含手续费；处理中、失败、被拒、已退回的不算。" },
      { k: "更正", v: "充值更正、撤销和已核实的直付退款，记在确认那天，冲回原来那笔的客服和组；撤销记减，恢复记加。" },
      { k: "算给谁", v: "发生时绑定的客服和所在的组；客户后来换客服或调组，已发生的不跟着走。" },
    ],
  },
  firstPayment: {
    line: "按所选时间段 · 人",
    rows: [
      { k: "算谁", v: "客户第一次付款（成功充值或付费购机）在所选时间段里；每位客户只算一次。" },
      { k: "算给谁", v: "付款时这位客户的专属客服。" },
      { k: "不计入", v: "付款历史查不清，或查不清这笔归谁的客户。" },
    ],
  },
  customers: {
    line: "现在的数 · 人",
    rows: [
      { k: "算谁", v: "截至这一版数据时间，名下有效绑定的客户，同一位客户只算一次。" },
      { k: "时间", v: "不分时间段，每次发布时重新数。" },
    ],
  },
};

const QUALIFICATION: Record<SupportBoardQualification, { text: string; tone: "done" | "neutral" | "ok" }> = {
  ACTIVE: { text: "在岗", tone: "ok" }, DISABLED: { text: "已停用", tone: "done" }, REMOVED: { text: "已移除", tone: "done" },
  HANDOVER_REQUIRED: { text: "待交接", tone: "neutral" }, UNKNOWN: { text: "资格未确认", tone: "neutral" },
};

/** 客服的完整登录账号（B259）：和名字相同或后端还没给时不写（同 AdvisorName，B180、B181）。 */
export function agentAccount(row: SupportBoardRow) {
  return advisorAccountShown(row.name, row.account);
}
/** 悬停和读屏的全文：「显示名 · 花名 · 账号」，没有花名或账号时按现值回退。 */
export function agentText(row: SupportBoardRow) {
  const account = agentAccount(row);
  const fallback = account ? `${row.name} · ${account}` : row.name;
  return adminIdentityFullText(row.nameIdentity, fallback);
}

/* ---------------- 数字写法 ---------------- */

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;
/** 后端金额字符串去掉补的末尾 0 后的小数位数。 */
export function decimalPlaces(value: string | null) {
  const parts = value === null ? null : DECIMAL.exec(value);
  return parts ? (parts[3] ?? "").replace(/0+$/, "").length : 0;
}
/** 同一组金额对齐用的小数位：最多的那个，至少两位。 */
export function amountPlaces(values: readonly (string | null)[]) {
  return Math.max(2, ...values.map(decimalPlaces));
}
/** 原值不舍入，按全站金额写法（amountDisplay）：整数千分位，去掉末尾 0、整数不写小数点，同组不补零对齐（PRD §6.6-8）；places 不再使用。 */
export function amountText(value: string | null, _places?: number) {
  return value !== null && DECIMAL.test(value) ? amountDisplay(value) : "—";
}
export function countText(value: string | null) {
  return value === null || !/^\d+$/.test(value) ? "—" : value.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
export function rankText(row: SupportBoardRow) {
  return row.rankStatus === "confirmed" && row.rank !== null ? `${row.isTied ? "并列" : ""}第 ${row.rank} 名` : "名次未定";
}
function countShown(metric: SupportBoardCount) {
  return metric.coverage === "unavailable" ? "—" : countText(metric.value);
}
/** 名次变化：只写接口给的种类和位数；比不了时不写数，原因进成绩详情。 */
export function movementText(row: SupportBoardRow) {
  const m = row.movement;
  return m.kind === "up" ? `较上一业务日上升 ${m.places} 名` : m.kind === "down" ? `较上一业务日下降 ${m.places} 名`
    : m.kind === "same" ? "和上一业务日持平" : m.kind === "new" ? "新入榜" : undefined;
}
/** 比不了时的原因（「历史月份不比较每日变化」等），接口原文。 */
export function movementReason(row: SupportBoardRow) {
  return row.movement.kind === "unavailable" ? row.movement.explanation || "当前名次暂不可比" : undefined;
}

/* ---------------- 小件 ---------------- */

/** 头像：授权头像读到就用图，读不到或没有用姓名首字（和 M1、M3 一个样子）。 */
export function Avatar({ row, size = "md" }: { row: SupportBoardRow; size?: "md" | "lg" }) {
  const [failed, setFailed] = useState<string>();
  const url = row.avatarUrl && row.avatarUrl !== failed ? row.avatarUrl : undefined;
  return <span className="m6-avatar" data-size={size}>
    {url ? <img src={url} alt={`${row.name}头像`} onError={() => setFailed(url)} /> : <span aria-label={`${row.name}姓名占位`}>{Array.from(row.name.trim())[0] || "?"}</span>}
  </span>;
}
export function QualificationTag({ row, always = false }: { row: SupportBoardRow; always?: boolean }) {
  if (!row.qualification || (!always && row.qualification === "ACTIVE")) return null;
  const q = QUALIFICATION[row.qualification];
  return <StatusTag tone={q.tone}>{q.text}</StatusTag>;
}

/* ---------------- 前三名 ---------------- */

/** 前三名卡：组名最多两行换行，超长省略时悬停和键盘聚焦看全文（ST-04、CP-35），不增额外 Tab 停靠点。 */
function PodiumCard({ row, onOpen }: { row: SupportBoardRow; onOpen: (id: string) => void }) {
  const account = agentAccount(row);
  const groupLabel = row.groupName || "待分组";
  const groupRef = useRef<HTMLSpanElement>(null);
  const [groupCut, setGroupCut] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const node = groupRef.current;
    if (!node) return;
    const measure = () => setGroupCut(node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [groupLabel]);

  const hasAlias = Boolean(row.nameIdentity?.alias);
  // 账号单独一行，完整显示；回包有账号或花名时名字在卡内换行，不省略（B259、A1 花名）。账号和名字相同时只写名字这一份（data-whole），它也要完整。
  const card = (
    <button
      type="button"
      className="m6-podium-card"
      onClick={() => onOpen(row.id)}
      title={row.nameIdentity ? agentText(row) : undefined}
      aria-label={`${agentText(row)}，${groupLabel}，${rankText(row)}，查看成绩`}
      onFocus={() => { setFocused(true); setDismissed(false); }}
      onBlur={() => setFocused(false)}
    >
      <span className="m6-podium-rank">{row.isTied && <small>并列第</small>}<b>{row.rank}</b></span>
      <Avatar row={row} size="lg" />
      <span className="m6-podium-name" data-account={row.account || hasAlias ? "" : undefined} data-whole={row.account && !account && !hasAlias ? "" : undefined}><AdminIdentityInline identity={row.nameIdentity} fallback={row.name} compact showTitle={false} /></span>
      {account && <span className="m6-podium-account" data-mono={row.nameIdentity ? "" : undefined}>{account}</span>}
      <span className="m6-podium-group">
        <span ref={groupRef} className="m6-podium-group-name" title={groupCut ? groupLabel : undefined}>{groupLabel}</span>
        <QualificationTag row={row} />
      </span>
    </button>
  );

  return (
    <li data-rank={row.rank ?? undefined}>
      <Tooltip.Provider>
        <Tooltip.Root open={groupCut && focused && !dismissed} onOpenChange={(open) => { if (!open) setDismissed(true); }}>
          <Tooltip.Trigger asChild onPointerMove={(event) => event.preventDefault()} onFocus={(event) => event.preventDefault()}>{card}</Tooltip.Trigger>
          <Tooltip.Portal><Tooltip.Content className="rd-tip rd-cell-tip" data-keyboard="" sideOffset={6}>{groupLabel}</Tooltip.Content></Tooltip.Portal>
        </Tooltip.Root>
      </Tooltip.Provider>
    </li>
  );
}

/** 前三名卡只写名次、姓名和组，不写成绩：成绩只在全部排名里写一次（ST-74、DP-61）。 */
export function Podium({ rows, total, status, onOpen, onViewAll, viewAllDisabled, positiveOnly = false, board, participants = 0 }: {
  rows: SupportBoardRow[];
  total: number;
  /** 后端新版：前三名只放成绩大于 0 的人（B260 第 5 条）。旧版照旧。 */
  positiveOnly?: boolean;
  board?: SupportBoardKey;
  /** 这一版参榜人数：有人参榜、前三名却空着，就是没人成绩大于 0。 */
  participants?: number;
  status: { kind: "ready" } | { kind: "loading" };
  onOpen: (id: string) => void;
  onViewAll: () => void;
  viewAllDisabled: boolean;
}) {
  const more = rows.length ? Math.max(0, total - rows.length) : 0;
  // 只有 1、2 位成绩大于 0 时，卡片照三张的宽度排，空出来的位置写一句为什么（版面不塌，也不造假卡）；参榜的只有这一两位时也一样（PRD「前三名」，12-08 补定）。
  const rest = positiveOnly && rows.length > 0 && rows.length < 3
    ? board === "customers" ? "其余客服还没有绑定客户" : "其余客服这段时间还没有业绩" : undefined;
  const list = <ol className="m6-podium" data-count={rows.length}>
        {rows.map((row) => <PodiumCard key={row.id} row={row} onOpen={onOpen} />)}
      </ol>;
  // 「查看…」放在标题行右侧，不加箭头（VS-06）。
  return <Panel title="前三名" className="m6-podium-panel"
    actions={more > 0 ? <button type="button" className="rd-link" disabled={viewAllDisabled} onClick={onViewAll}>还有 {more} 位并列，查看全部排名</button> : undefined}
    explain={positiveOnly ? "同一版榜单里成绩大于 0 的前三个名次；成绩相同的并列，最多列 4 位。" : "同一版榜单里成绩最好的前三个名次；成绩相同的并列，最多列 4 位。"}>
    {status.kind === "loading" ? <BlockState state="loading" title="正在加载前三名…" />
      // 空着时标题照 PRD 原文，下面一句写下一步（ST-33、DP-42）。
      : rows.length === 0 ? positiveOnly && participants > 0
        ? <BlockState state="empty" title={board === "customers" ? "还没有客服绑定客户" : "这段时间还没有业绩"} detail={board === "customers" ? "客服名下有了绑定客户，就会排进这里。" : "可以换个时间段看看。"} />
        : <BlockState state="empty" title="这个范围还没有排出名次的客服" detail="有客服排出名次后，前三名会显示在这里。" />
      : rest ? <div className="m6-podium-row" data-count={rows.length}>{list}<p className="m6-podium-rest">{rest}</p></div>
      : list}
  </Panel>;
}

/* ---------------- 全部排名 ---------------- */

export type BoardTableState =
  | { kind: "loading" }
  | { kind: "ready"; rows: SupportBoardRow[]; selfId?: string; empty?: ReactNode };

/** 8 列：名次、客服、业绩额、客户入金、客户提现、首充人数、当前绑定客户、操作。列宽按 data-col 写在样式里（ST-75）。 */
const COLUMNS = 8;
const BOARD_COLUMN: Record<SupportBoardKey, "amount" | "fp" | "bound"> = { netContribution: "amount", firstPayment: "fp", customers: "bound" };
/** 表格里的「—」弱化、不加粗（V7）。 */
function shown(text: string) { return text === "—" ? <span className="m6-dash">—</span> : text; }
/** 业绩额、客户入金、客户提现是往来的钱：数字用类别色青（VS-17），0 淡一档；人数、名次不上色。 */
function flowShown(text: string) { return text === "—" ? <span className="m6-dash">—</span> : <span className={`rd-cat-flow${/^-?0$/.test(text) ? " rd-cat-zero" : ""}`}>{text}</span>; }
/** 金额格第二行先写这一格自己的状态：没核完有已核小计写「已核 x」，没有小计写「待核」；没有数据写原因。 */
function perfStatus(value: PerfValue): ReactNode {
  if (value.state === "complete") return undefined;
  // 第二行只给已核小计的数字上青（ST-76、VS-17），「已核」仍弱色。
  if (value.state === "partial") return value.observed === null ? "待核" : <>已核 {flowShown(amountDisplay(value.observed))}</>;
  return value.reason;
}
/** B 档人数：核完写「n 人」（0 照写），没核完写「{名字}待核」，没有数据写「{名字}」加原因。 */
function extraCount(value: PerfCount, pendingLabel: string): string {
  return value.state === "complete" ? `${value.value.toLocaleString("en-US")} 人` : value.state === "partial" ? `${pendingLabel}待核` : `${pendingLabel}${value.reason}`;
}
/** 离前一名差：只在 B 档交付、这一行有前一名、并且核完时写；单位随榜。 */
export function previousGapText(extra: BoardExtra | undefined, board: SupportBoardKey): ReactNode {
  const gap = extra?.gapToPrevious;
  if (!gap || gap.state !== "complete") return undefined;
  return board === "netContribution" ? <>{flowShown(amountDisplay(gap.value))} USDT</> : `${countText(gap.value)} 人`;
}

/** 全部排名五列成绩的比例（占内容区宽度的百分数）；宽屏（内容区 ≥1330）不用它，五列平分客服列以外的宽度（V8）。 */
const RANKING_SHARES = { amount: 12.5, inflow: 12.5, withdrawal: 12.5, fp: 9.5, bound: 11 };

/** 全部排名的列宽（ST-75、ST-03、ST-04 具名例外）：量出每列的下限写进表格的变量，再算五列一起收的比例 --m6-fit，样式按它们分宽度。
 *  客服列下限：客服格两行里不能省略的部分（完整账号、资格标签、离前一名差、和名字相同时只写一份的账号）按原宽量，名字和组名只算省略后留下的两个字。
 *  五列成绩下限：表头两行、这一页每格的两行（数值和第二行）都按原宽量。都加单元格内边距，取这一页最宽的一格。
 *  分法：五列先按比例（宽屏按平分）；客服列放不下时五列按同一个比例一起收，收到下限的列停下，空出来的给客服列；全都收到下限还放不下，样式让表格在横滚区里变宽。 */
function fitRankingColumns(table: HTMLTableElement) {
  const head = table.tHead!.rows[0];
  const textWidth = (element: Element) => { const range = document.createRange(); range.selectNodeContents(element); return range.getBoundingClientRect().width; };
  const padding = (cell: Element) => { const style = getComputedStyle(cell); return parseFloat(style.paddingLeft) + parseFloat(style.paddingRight); };
  let agentNeed = 0;
  for (const identity of table.querySelectorAll(".m6-identity")) {
    const text = identity.querySelector(".m6-identity-text")!, cell = identity.closest("td")!;
    let line = 0;
    for (const textLine of text.children) {
      const items = [...textLine.children];
      if (!items.length) continue;
      let width = items[items.length - 1].getBoundingClientRect().right - items[0].getBoundingClientRect().left;
      for (const item of items) {
        const clips = item.classList.contains("m6-group") || item.classList.contains("m6-account-clip")
          ? [item]
          : item.matches(".m6-name:not([data-whole])") ? [...item.querySelectorAll(".rd-cell-clip")] : [];
        for (const clip of clips) {
          if (clip.classList.contains("rd-aid-alias")) continue;
          const minChars = clip.classList.contains("m6-account-clip") ? 4 : 3;
          width -= clip.clientWidth - Math.min(clip.scrollWidth, minChars * parseFloat(getComputedStyle(clip).fontSize));
        }
      }
      line = Math.max(line, width);
    }
    agentNeed = Math.max(agentNeed, text.getBoundingClientRect().left - cell.getBoundingClientRect().left + line + parseFloat(getComputedStyle(cell).paddingRight));
  }
  const columns = Object.keys(RANKING_SHARES) as (keyof typeof RANKING_SHARES)[];
  const needs = columns.map((column) => {
    const th = head.querySelector<HTMLTableCellElement>(`th[data-col="${column}"]`)!;
    let need = padding(th) + textWidth(th.querySelector(".m6-th")!);
    for (const body of table.tBodies) for (const row of body.rows) {
      if (row.cells.length !== head.cells.length) continue;  // 加载占位、空表、抽屉开着时合成一格的「见右侧」不算
      const cell = row.cells[th.cellIndex];
      for (const line of cell.querySelectorAll(".rd-cell-main, .rd-cell-sub")) need = Math.max(need, padding(cell) + textWidth(line));
    }
    return Math.ceil(need);
  });
  const page = table.closest(".m6-page")!, pageStyle = getComputedStyle(page);
  const width = page.clientWidth - parseFloat(pageStyle.paddingLeft) - parseFloat(pageStyle.paddingRight);
  const wide = width >= 1330, agent = wide ? Math.max(320, Math.ceil(agentNeed)) : Math.ceil(agentNeed);
  const room = width - 104 - parseFloat(getComputedStyle(table).getPropertyValue("--m6-op")) - agent;
  const prefs = columns.map((column) => wide ? room / columns.length : RANKING_SHARES[column] * width / 100);
  // 收到下限的列按下限算，其余按同一个比例分剩下的宽度；收一次可能又有列碰到下限，所以多算几遍。少分 1px：列宽带小数时不多出一条横滚。
  let fit = 1;
  for (let pass = 0; pass <= columns.length; pass++) {
    let floor = 0, flexible = 0;
    prefs.forEach((pref, index) => { if (pref * fit <= needs[index]) floor += needs[index]; else flexible += pref; });
    fit = Math.max(0, Math.min(1, (room - 1 - floor) / flexible || 0));
  }
  table.style.setProperty("--m6-agent-need", `${Math.ceil(agentNeed)}px`);
  columns.forEach((column, index) => table.style.setProperty(`--m6-need-${column}`, `${needs[index]}px`));
  table.style.setProperty("--m6-fit", String(Math.floor(fit * 1e4) / 1e4));
}

export function RankingTable({ board, movement: showMovement = true, state, perf, extra, delivered, mine, openId, mergedId, privateRead, onOpen, onCustomers }: {
  board: SupportBoardKey;
  /** 名次变化：后端新版只在「本月」给，其他时间段整项不显示，不留空也不写「—」（第 6 条）。 */
  movement?: boolean;
  state: BoardTableState;
  /** 这一行的业绩额、入金合计、提现合计。 */
  perf: (agentId: string) => PerfTotals;
  /** 这一行的 B167 数据。 */
  extra: (agentId: string) => BoardExtra | undefined;
  /** 这一版有没有 B 档（rows、前三名、本人行任一行有就算）：决定表头第二行写不写人数说明。 */
  delivered: boolean;
  /** 「我的成绩」：已排名次、没搜索、本人在榜但不在这一页时传本人行；不算进分页（M6 页规）。 */
  mine?: SupportBoardRow;
  /** 公开成绩抽屉开着的那一行：高亮。 */
  openId?: string;
  /** 抽屉读成功的那一行：五个成绩格合成一格「见右侧」，同一组数不在表里和抽屉里同时出现（ST-74）；读取中、读取失败时照写原来的数（F08）。 */
  mergedId?: string;
  privateRead: boolean;
  onOpen: (id: string) => void;
  onCustomers: (row: SupportBoardRow) => void;
}) {
  const primary = (column: string) => (BOARD_COLUMN[board] === column ? "" : undefined);
  const metricCells = (row: SupportBoardRow) => {
    if (mergedId === row.id) return <Td colSpan={5} data-merged=""><span className="m6-in-drawer">见右侧</span></Td>;
    const totals = perf(row.id), more = extra(row.id), customers = countShown(row.customers);
    const fpStatus = gapNote(row.firstPayment);
    // 第二行是 B 档人数时，悬停和聚焦的全文跟着这一行走（F07）；人数核完不需要全文。
    const countLine = (value: PerfCount | undefined, label: string) => value && { text: extraCount(value, label), full: value.state === "complete" ? undefined : extraCount(value, label) };
    const inflowStatus = perfStatus(totals.inflow), withdrawalStatus = perfStatus(totals.withdrawal);
    const inflowCount = countLine(more?.withInflow, "人数"), withdrawalCount = countLine(more?.withWithdrawal, "人数"), boundCount = countLine(more?.newlyBound, "新增绑定");
    return <>
      <Td align="right" data-primary={primary("amount")}><Cell num main={flowShown(perfText(totals.amount))} sub={perfStatus(totals.amount)} title={perfNote(totals.amount)} /></Td>
      <Td align="right" data-primary={primary("inflow")}><Cell num main={flowShown(perfText(totals.inflow))} sub={inflowStatus ?? inflowCount?.text} title={inflowStatus ? perfNote(totals.inflow) : inflowCount?.full} /></Td>
      <Td align="right" data-primary={primary("withdrawal")}><Cell num main={flowShown(perfText(totals.withdrawal))} sub={withdrawalStatus ?? withdrawalCount?.text} title={withdrawalStatus ? perfNote(totals.withdrawal) : withdrawalCount?.full} /></Td>
      <Td align="right" data-primary={primary("fp")}><Cell num main={shown(countShown(row.firstPayment))} sub={fpStatus.sub ?? boundCount?.text} title={fpStatus.sub ? fpStatus.title : boundCount?.full} /></Td>
      <Td align="right" data-primary={primary("bound")}><Cell num main={customers !== "—" && row.canViewCustomers && privateRead
        ? <button type="button" className="rd-link m6-count-link" aria-label={`查看${agentText(row)}的当前绑定客户，${customers} 人`} onClick={() => onCustomers(row)}>{customers}</button>
        : shown(customers)} {...gapNote(row.customers)} /></Td>
    </>;
  };
  /** 客服格两行（DP-13）：名字和「我」；第二行先写完整登录账号，再写组和资格或离前一名差。账号、资格、离前一名差都不省略、不折行。
   *  名字、组名放不下时省略：两段都带 rd-cell-clip，Cell 量得到；聚焦名字按钮时气泡写「名字 · 账号 · 组」，鼠标走原生 title（ST-04、CP-35），不多一个 Tab 停靠点。
   *  账号和名字相同时只写名字这一份，它同时是账号：一行写完，不省略（data-whole，B259）。 */
  const identity = (row: SupportBoardRow, note: ReactNode, self = false) => {
    const account = agentAccount(row);
    const hasAlias = Boolean(row.nameIdentity?.alias);
    const full = `${agentText(row)} · ${row.groupName || "待分组"}`;
    return <Cell title={full} main={<span className="m6-identity">
      <Avatar row={row} />
      <span className="m6-identity-text">
        <span className="sl-person-name"><Button variant="ghost" size="sm" className="m6-name" title={full} data-whole={row.account && !account && !hasAlias ? "" : undefined} onClick={() => onOpen(row.id)}><AdminIdentityInline identity={row.nameIdentity} fallback={<span className="rd-cell-clip">{row.name}</span>} compact clip showTitle={false} /></Button>{self && <span className="m6-me">我</span>}</span>
        {(account || note !== undefined) && <span className="rd-note">{account && <><span className={hasAlias ? "m6-account m6-account-clip rd-cell-clip" : "m6-account"} data-mono={row.nameIdentity ? "" : undefined}>{account}</span>{note !== undefined && <span className="m6-account-sep">·</span>}</>}{note}</span>}
      </span>
    </span>} />;
  };
  const viewButton = (row: SupportBoardRow) => <Td sticky="end"><Button size="sm" onClick={() => onOpen(row.id)}>查看成绩<span className="rd-sr-only">：{agentText(row)}</span></Button></Td>;
  const groupNote = (row: SupportBoardRow) => <><span className="m6-group rd-cell-clip">{row.groupName || "待分组"}</span><QualificationTag row={row} /></>;
  const mineGap = mine && previousGapText(extra(mine.id), board);
  /** 名次格第二行的名次变化：普通行和「我的成绩」共用；movement 为 false 时整项不写。 */
  const moveNote = (row: SupportBoardRow) => {
    const text = showMovement && row.rankStatus === "confirmed" ? movementText(row) : undefined;
    return text ? <span className="m6-move" data-kind={row.movement.kind}>{text.replace("较上一业务日", "").replace("和上一业务日", "")}</span> : undefined;
  };
  // 列宽下限（fitRankingColumns）在这几种时候重量：内容区变宽变窄（头像在 ≤900 时收起、跨过 1330 换宽屏分法）、表头和行的内容变了（换页、搜索、换榜单、抽屉开着时成绩合成一格、数据读回）、字体加载完。
  // 两个观察者都只在挂载时建一次：行和成绩每次渲染都是新对象，按 props 写依赖等于每次渲染都量，所以改看表格里的内容（节点、文字、主列标记 data-primary）有没有变。
  const headRef = useRef<HTMLTableSectionElement>(null);
  useLayoutEffect(() => {
    const table = headRef.current!.parentElement as HTMLTableElement;
    const fit = () => fitRankingColumns(table);
    fit();
    let alive = true;
    void document.fonts?.ready.then(() => { if (alive) fit(); });
    const resize = new ResizeObserver(fit), content = new MutationObserver(fit);
    resize.observe(table.parentElement!);
    content.observe(table, { subtree: true, childList: true, characterData: true, attributeFilter: ["data-primary"] });
    return () => { alive = false; resize.disconnect(); content.disconnect(); };
  }, []);
  return <Table label="全部排名" className="m6-table">
    <thead ref={headRef}><tr>
      <Th data-col="rank" sticky="start">名次</Th>
      <Th data-col="agent">客服</Th>
      <Th data-col="amount" align="right" data-primary={primary("amount")}><span className="m6-th">业绩额<small>USDT</small></span></Th>
      <Th data-col="inflow" align="right"><span className="m6-th">客户入金<small>{delivered ? "USDT · 入金人数" : "USDT"}</small></span></Th>
      <Th data-col="withdrawal" align="right"><span className="m6-th">客户提现<small>{delivered ? "USDT · 提现人数" : "USDT"}</small></span></Th>
      <Th data-col="fp" align="right" data-primary={primary("fp")}><span className="m6-th">首充人数<small>{delivered ? "人 · 新增绑定" : "人"}</small></span></Th>
      <Th data-col="bound" align="right" data-primary={primary("bound")}><span className="m6-th">当前绑定客户<small>现在 · 人</small></span></Th>
      <Th data-col="op" sticky="end">操作</Th>
    </tr></thead>
    {mine && state.kind === "ready" && state.rows.length > 0 && <tbody className="m6-mine">
      <Tr onOpen={() => onOpen(mine.id)} selected={openId === mine.id} mark="hit">
        <Td sticky="start"><Cell main={<span className="m6-mine-title">我的成绩</span>} sub={moveNote(mine)} /></Td>
        <Td>{identity(mine, mergedId === mine.id ? undefined : mineGap ? <span className="m6-gap">离前一名差 {mineGap}</span> : groupNote(mine))}</Td>
        {metricCells(mine)}
        {viewButton(mine)}
      </Tr>
    </tbody>}
    <tbody>
      {state.kind === "loading" ? <TableLoading columns={COLUMNS} rows={5} />
        : state.rows.length === 0 ? <TableMessage columns={COLUMNS}>{state.empty}</TableMessage>
        : state.rows.map((row) => {
          const self = row.id === state.selfId;
          return <Tr key={row.id} onOpen={() => onOpen(row.id)} selected={openId === row.id} mark={self ? "hit" : undefined} data-self={self ? "true" : undefined}>
            <Td sticky="start"><Cell main={row.rankStatus === "confirmed" && row.rank !== null ? <span className="m6-rank">{row.isTied && <small>并列第</small>}{row.rank}</span> : shown("—")}
              sub={moveNote(row)} /></Td>
            <Td>{identity(row, groupNote(row), self)}</Td>
            {metricCells(row)}
            {viewButton(row)}
          </Tr>;
        })}
    </tbody>
  </Table>;
}

/** 暂定或缺数：格子第二行写短词，完整原因在 title 里（窄屏被切时悬停、聚焦能看全）。 */
const PENDING_REASONS = ["成绩还在汇总", "参榜资料还在汇总"];
function gapNote(metric: SupportBoardCount, fallback = "数据未同步"): { sub?: string; title?: string } {
  if (metric.coverage === "complete") return {};
  const reason = metric.reason || fallback;
  // 「没核完」全页一个说法：「待核」（和业绩额格、结论一致），完整原因在 title。
  return metric.coverage === "partial" || PENDING_REASONS.includes(reason) ? { sub: "待核", title: `待核：${reason}` } : { sub: reason, title: reason };
}

/** 分页：覆盖不完整时不写总人数（M6-Q04），所以不用共用 Pager（它总写「共 N 条」）；样子和 Pager 一样。
 *  加载中和到首页、末页时用 disabledReason + stableReason（aria-disabled，不换按钮节点），按 Enter 后焦点留在按钮上（BUG-746、ST-56）。 */
export function BoardPager({ page, pages, total, pageSize, loading, onPage, onPageSize }: { page: number; pages: number; total?: number; pageSize: number; loading: boolean; onPage: (page: number) => void; onPageSize: (size: number) => void }) {
  const sizeBox = useRef<HTMLSpanElement>(null);
  const sizeFocused = useRef(false);
  const loadingNow = useRef(loading);
  loadingNow.current = loading;
  useEffect(() => {
    if (loading || !sizeFocused.current) return;
    const active = document.activeElement;
    if (!active || active === document.body) sizeBox.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    sizeFocused.current = !!sizeBox.current?.contains(document.activeElement);
  }, [loading]);
  const prevReason = loading ? "正在加载榜单" : page <= 1 ? "已经是第 1 页" : undefined;
  const nextReason = loading ? "正在加载榜单" : page >= pages ? (pages <= 1 ? "当前只有 1 页" : "已经是最后一页") : undefined;
  return <div className="rd-pager" data-list-pager="" data-list-label="全部排名">
    <span className="rd-pager-range">第 {page} / {pages} 页 · 共 {total !== undefined ? total.toLocaleString("en-US") : "—"} 人</span>
    {total === undefined && <span className="rd-pager-note">参榜名单待核</span>}
    <div className="rd-pager-tools">
      <span ref={sizeBox} className="rd-pager-size" onFocus={() => { sizeFocused.current = true; }} onBlur={() => { if (!loadingNow.current) sizeFocused.current = false; }}>
        <Select aria-label="全部排名每页条数" value={String(pageSize)} disabled={loading} onChange={(value) => onPageSize(Number(value))} options={[5, 10, 20].map((size) => ({ value: String(size), label: `${size} 条/页` }))} />
      </span>
      <Button size="sm" stableReason aria-label="全部排名 上一页" disabledReason={prevReason} onClick={() => onPage(page - 1)}>上一页</Button>
      <Button size="sm" stableReason aria-label="全部排名 下一页" disabledReason={nextReason} onClick={() => onPage(page + 1)}>下一页</Button>
    </div>
  </div>;
}

export function RankingPanel({ children, search, sub }: { children: ReactNode; search: ReactNode; sub?: ReactNode }) {
  return <Panel title="全部排名" flush sub={sub} actions={search} className="m6-ranking-panel">{children}</Panel>;
}

/* ---------------- 公开成绩 ---------------- */

/** 抽屉里一项没核完、失败或业绩数据暂不可用时，值旁写的状态（F06）：没核完写已核小计（带单位，TX-22）和「待核」；暂不可用、失败写原因（和表格格子同一个说法，DT-14），不算没核完。 */
type ItemState = { note?: string; pending: boolean };
function amountState(value: PerfValue, unit = "USDT"): ItemState {
  if (value.state === "complete") return { pending: false };
  if (value.state === "partial") return { note: value.observed === null ? "待核" : `已核 ${amountDisplay(value.observed)} ${unit} · 待核`, pending: true };
  return { note: value.reason, pending: false };
}
function peopleState(value: PerfCount): ItemState {
  if (value.state === "complete") return { pending: false };
  if (value.state === "partial") return { note: value.observed === null ? "待核" : `已核 ${value.observed.toLocaleString("en-US")} 人 · 待核`, pending: true };
  return { note: value.reason, pending: false };
}
function boardCountState(metric: SupportBoardCount): ItemState {
  if (metric.coverage === "complete") return { pending: false };
  const reason = metric.reason || "数据未同步";
  return metric.coverage === "partial" || PENDING_REASONS.includes(reason) ? { note: "待核", pending: true } : { note: reason, pending: false };
}
/** 值、单位和状态写在一行：「— 已核 1,000.12 USDT · 待核」「12 人 待核」。数字和单位之间是真空格（05：数字和单位之间加空格），和共用 Fact 的 unit 同一种写法。抽屉里的事实按内容色（VS-14），不上列表类别色。 */
function itemValue(text: string, unit: string, state: ItemState) {
  if (!state.note) return text === "—" ? "—" : <>{text}<span className="rd-fact-unit">{" "}{unit}</span></>;
  return <>{text === "—" ? <span className="m6-dash">—</span> : <>{text}<span className="rd-fact-unit">{" "}{unit}</span></>}<span className="m6-fact-note">{state.note}</span></>;
}

export function PerformanceBody({ row, board, movement: showMovement = true, month, perf, extra }: {
  row: SupportBoardRow;
  board: SupportBoardKey;
  /** 名次变化不显示时整项不出现（第 6 条）。 */
  movement?: boolean;
  month: string;
  perf: PerfTotals;
  /** 同一版详情回包中的 B167 数据。 */
  extra?: BoardExtra;
}) {
  const movement = movementText(row), reason = movementReason(row);
  const amount = { text: perfText(perf.amount), state: amountState(perf.amount) }, inflow = { text: perfText(perf.inflow), state: amountState(perf.inflow) },
    withdrawal = { text: perfText(perf.withdrawal), state: amountState(perf.withdrawal) };
  const first = { text: countShown(row.firstPayment), state: boardCountState(row.firstPayment) }, bound = { text: countShown(row.customers), state: boardCountState(row.customers) };
  const people = (value: PerfCount) => ({ text: perfCountText(value), state: peopleState(value) });
  const withInflow = extra && people(extra.withInflow), withWithdrawal = extra && people(extra.withWithdrawal), newlyBound = extra && people(extra.newlyBound);
  const gapValue = extra?.gapToPrevious;
  const gap = gapValue ? { text: gapValue.state === "complete" ? board === "netContribution" ? amountDisplay(gapValue.value) : countText(gapValue.value) : "—", state: amountState(gapValue, board === "netContribution" ? "USDT" : "人") } : undefined;
  // 关键数字跟着当前榜走（agy ND2）：业绩额榜是业绩额，首充人数榜是首充人数，当前绑定客户榜是当前绑定客户；其余进事实列表。
  const lead = board === "netContribution" ? { label: `业绩额 · ${month}`, unit: "USDT", ...amount }
    : board === "firstPayment" ? { label: `首充人数 · ${month}`, unit: "人", ...first } : { label: "当前绑定客户 · 现在", unit: "人", ...bound };
  const leadEmpty = lead.text === "—" || /^0(\.0+)?$/.test(lead.text);
  // 提示条只列没核完的项（V9）；业绩数据暂不可用、读取失败的项在各自的值旁写，不算没核完（F06）。
  const pending = ([[amount, "业绩额"], [inflow, "客户入金"], [withInflow, "入金人数"], [withdrawal, "客户提现"], [withWithdrawal, "提现人数"], [first, "首充人数"], [newlyBound, "新增绑定"], [bound, "当前绑定客户"]] as [{ state: ItemState } | undefined, string][])
    .flatMap(([item, label]) => item?.state.pending ? [`${label}待核`] : []);
  return <>
    <div className="m6-detail-who">
      <Avatar row={row} size="lg" />
      <div><strong><AdminIdentityInline identity={row.nameIdentity} fallback={row.name} compact /></strong><span className="rd-note">{row.groupName || "待分组"}</span></div>
      <QualificationTag row={row} always />
    </div>
    {/* 关键数字：当前榜的成绩放最前（VS-102）；「—」和 0 弱化、不放大（VS-11）。 */}
    <div className="m6-lead">
      <span className="m6-lead-label">{lead.label}</span>
      <span className="m6-lead-value" data-empty={leadEmpty ? "" : undefined}>{lead.text}{lead.text !== "—" && <>{" "}<small>{lead.unit}</small></>}</span>
      {lead.state.note && <span className="m6-lead-note">{lead.state.note}</span>}
    </div>
    {/* 三组：名次；业绩额、入金和提现；人数（V13）。关键数字那一项不再在列表里重复。 */}
    <div className="m6-fact-groups">
      <Facts>
        <Fact k="名次">{row.rankStatus === "confirmed" && row.rank !== null ? rankText(row) : "未定"}</Fact>
        {showMovement && <Fact k="名次变化">{movement ?? (reason && PENDING_REASONS.includes(reason) ? "待核" : reason) ?? "—"}</Fact>}
        {gap && <Fact k="离前一名差">{itemValue(gap.text, board === "netContribution" ? "USDT" : "人", gap.state)}</Fact>}
      </Facts>
      <Facts>
        {board !== "netContribution" && <Fact k="业绩额">{itemValue(amount.text, "USDT", amount.state)}</Fact>}
        <Fact k="客户入金">{itemValue(inflow.text, "USDT", inflow.state)}</Fact>
        {withInflow && <Fact k="入金人数">{itemValue(withInflow.text, "人", withInflow.state)}</Fact>}
        <Fact k="客户提现">{itemValue(withdrawal.text, "USDT", withdrawal.state)}</Fact>
        {withWithdrawal && <Fact k="提现人数">{itemValue(withWithdrawal.text, "人", withWithdrawal.state)}</Fact>}
      </Facts>
      <Facts>
        {board !== "firstPayment" && <Fact k="首充人数">{itemValue(first.text, "人", first.state)}</Fact>}
        {newlyBound && <Fact k="新增绑定">{itemValue(newlyBound.text, "人", newlyBound.state)}</Fact>}
        {board !== "customers" && <Fact k="当前绑定客户">{itemValue(bound.text, "人", bound.state)}</Fact>}
      </Facts>
    </div>
    {pending.length > 0 && <Notice tone="progress" title={board === "netContribution" ? "这位客服的成绩还没核完" : "部分成绩还没核完"}>「—」不是 0。</Notice>}
  </>;
}
