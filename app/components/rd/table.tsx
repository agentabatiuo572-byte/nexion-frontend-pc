"use client";

/**
 * 表格（CP-35、CP-85）。结构件写法，默认 6 列（含操作列），每格最多两行，表头不排序。
 *
 * const columns = useTableColumns("d2-queue", [
 *   { key: "no", label: "提现单", locked: "第一列不能关" },
 *   { key: "user", label: "用户" },
 *   { key: "amount", label: "金额" },
 *   { key: "risk", label: "风险", locked: "风险列不能收走" },
 *   { key: "status", label: "状态" },
 *   { key: "action", label: "操作", locked: "操作列不能关" },
 *   { key: "chain", label: "收款链", extra: true },   // extra：默认不显示，进「显示更多列」
 * ]);
 *
 * <Panel title="待审核提现" flush actions={<ColumnPicker columns={columns} />}>
 *   <Table label="待审核提现">
 *     <thead><tr>
 *       <Th sticky="start">提现单 · 时间</Th>
 *       <Th icon={User} tone="users">用户</Th>
 *       <Th align="right" icon={Coins} tone="money">金额（USDT）</Th>
 *       {columns.isVisible("chain") && <Th>收款链</Th>}
 *       <Th sticky="end">操作</Th>
 *     </tr></thead>
 *     <tbody>
 *       {rows.map((row) => (
 *         <Tr key={row.id} selected={row.id === current} onOpen={() => open(row.id)}>
 *           <Td sticky="start"><Cell mono main={row.no} sub={row.time} title={row.no} /></Td>
 *           <Td align="right"><Cell num main="12,480.00" sub="到账 12,417.60" /></Td>
 *           <Td sticky="end"><Button size="sm" onClick={…}>放行</Button></Td>
 *         </Tr>
 *       ))}
 *     </tbody>
 *   </Table>
 * </Panel>
 *
 * - 可点的行传 onOpen：Tab 能到，Enter、Space 打开，行内按钮、链接、输入不触发（ST-06、OP-06）。
 * - 详情开着时给当前行传 selected：抽屉浮在列表上，这一行保持高亮，抽屉关上才取消（PG-63）。
 *   要一直标出来的行传 mark：带单号进来命中的行 "hit"，对不上要核查的行 "danger"。它不滚动、不表示已打开，选中时底色不变，选中只靠首格的点。
 * - 内容能横向滚时固定列自带影子；行的焦点环画在格子上，固定列也看得全。
 *   上一条下一条切到视口外的行时自动滚过去。默认列按列表占满宽度定，不给抽屉留宽度。
 * - 对齐按 ST-02：文字、状态左对齐，金额、数量、百分比 align="right"；操作列传 sticky="end"，默认右对齐，贴表格右边，窄屏也看得全。空值写「—」。
 * - 最后一列不是操作列、也要贴右边线时（详情页的记录表），这一列的 Th 和 Td 都传 fit：收到内容宽，空白交给前面的列，左边多留 24px（PRD §5A 两端对齐）。
 * - 加载用 <TableLoading columns={n} />；空和失败用 <TableMessage columns={n}>…</TableMessage> 放表体，
 *   失败传 role="alert" 自动渲染成和 BlockState 一致的错误卡，可选传 title="…加载失败"；不写「暂无数据」（T09）。
 * - 列选择只影响显示，不影响导出列和读取请求（ST-03）。按账号和表格记在 localStorage。
 */
import { Fragment, isValidElement, useCallback, useEffect, useMemo, useRef, useState, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode, type TdHTMLAttributes, type ThHTMLAttributes } from "react";
import * as Popover from "@radix-ui/react-popover";
import * as Tooltip from "@radix-ui/react-tooltip";
import { Columns3, ShieldAlert, type LucideIcon } from "lucide-react";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { BlockState, InlineRetry } from "./block-state";
import { Button, IconTip } from "./button";
import { Explain } from "./explain";
import Link from "next/link";
import type { DomainTone } from "./tone";

const INTERACTIVE = "a, button, input, select, textarea, label, summary, [role='button'], [role='checkbox'], [role='menuitem'], [role='combobox']";

/** 表格的横向滚动区：能用键盘滚，两侧还有内容时标出来。Table 自带；只有自己排格子的表（客服首页的网格表）才单独用。 */
export function TableScroll({ label, rowFocus, children }: { label: string; rowFocus?: boolean; children: ReactNode }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // 两侧还有内容时写 data-more-start、data-more-end，固定列据此带影子（antd 固定列）。
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    const update = () => {
      const max = box.scrollWidth - box.clientWidth;
      box.toggleAttribute("data-more-start", box.scrollLeft > 1);
      box.toggleAttribute("data-more-end", box.scrollLeft < max - 1);
      const style = getComputedStyle(box);
      const viewW = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (viewW > 0) box.style.setProperty("--rd-table-view-w", `${viewW}px`);
    };
    update();
    box.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => {
      box.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, []);
  return <div ref={scrollRef} className="rd-table-scroll" role="region" aria-label={label} tabIndex={rowFocus ? undefined : 0}>{children}</div>;
}

/** rowFocus：行本身是一组单选，Tab 只停在当前行，滚动区不再占一个停靠点。
 *  density="compact"：单元格上下 6、左右 5，只给 1440 不收列就放不下的表用（C1 用户列表），默认不变。 */
export function Table({ label, rowFocus, density, children, className, ...rest }: HTMLAttributes<HTMLTableElement> & { label: string; rowFocus?: boolean; density?: "compact" }) {
  return (
    <TableScroll label={label} rowFocus={rowFocus}>
      <table {...rest} data-density={density} className={className ? `rd-table ${className}` : "rd-table"}>{children}</table>
    </TableScroll>
  );
}

/** control 是勾选这类控件列，不是数据列，不算进默认 6 列。 */
export function Th({ align, sticky, control, fit, icon: Icon, tone, children, ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { align?: "left" | "right"; sticky?: "start" | "end"; control?: boolean; fit?: boolean; icon?: LucideIcon; tone?: DomainTone }) {
  return (
    <th {...rest} {...(fit ? { "data-fit": "end" } : null)} scope={rest.scope ?? "col"} data-cp={control ? undefined : "column"} data-control={control ? "" : undefined} data-align={align ?? (sticky === "end" ? "right" : undefined)} data-sticky={sticky}>
      <span className="rd-th-inner">
        {Icon && <span className="rd-th-icon" data-tone={tone ?? "system"}><Icon size={13} strokeWidth={1.9} aria-hidden /></span>}
        {children}
      </span>
    </th>
  );
}

/** grow：这一列占满剩下的宽度，里面的 Cell 放不下才省略（长文本列，比如理由）。一张表最多一列。fit：见文件头，和这一列的 Th 一起传。 */
export function Td({ align, sticky, grow, fit, children, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { align?: "left" | "right"; sticky?: "start" | "end"; grow?: boolean; fit?: boolean }) {
  return <td {...rest} {...(fit ? { "data-fit": "end" } : null)} data-align={align ?? (sticky === "end" ? "right" : undefined)} data-sticky={sticky} data-grow={grow ? "" : undefined}>{children}</td>;
}

/** mark 是常亮的行标记，和打开详情的 selected 无关：hit 是带单号进来定位到的行，danger 是对不上要核查的行。 */
export function Tr({ selected, mark, onOpen, children, onClick, onKeyDown, ...rest }: HTMLAttributes<HTMLTableRowElement> & { selected?: boolean; mark?: "hit" | "danger"; onOpen?: () => void }) {
  const rowRef = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (selected) rowRef.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const fromControl = (event: MouseEvent<HTMLTableRowElement> | KeyboardEvent<HTMLTableRowElement>) =>
    event.target instanceof Element && event.target !== event.currentTarget && event.target.closest(INTERACTIVE) !== null;
  return (
    <tr
      {...rest}
      ref={rowRef}
      tabIndex={rest.tabIndex ?? (onOpen ? 0 : undefined)}
      aria-current={selected ? "true" : undefined}
      data-selected={selected ? "" : undefined}
      data-mark={mark}
      data-clickable={onOpen ? "" : undefined}
      onClick={(event) => {
        onClick?.(event);
        if (onOpen && !event.defaultPrevented && !fromControl(event)) onOpen();
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (!onOpen || event.defaultPrevented || fromControl(event)) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen();
        }
      }}
    >
      {children}
    </tr>
  );
}

/** 一格两行：第一行主值，第二行弱化。长文本单行省略，title 给全文（可以用换行分两行写），只是显示截断（ST-04）；页面把第一行限成两行（line-clamp）时，两行放不下也算截断。单号这类不能截短的传 full（TX-28）。
 *  主值里只有一段文字省略、后面还跟着图标按钮时，给那段文字加 rd-cell-clip，量它。
 *  mono 只给单号、哈希、地址（等宽字体）；金额、数量、日期传 num（Inter 等宽数字，VS-52）。
 *  传了 title 又真被切掉时，格子能用 Tab 聚焦，聚焦时气泡写全文；鼠标走原生 title。 */
export function Cell({ main, sub, mono, num, title, full }: { main: ReactNode; sub?: ReactNode; mono?: boolean; num?: boolean; title?: string; full?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  const [focused, setFocused] = useState(false);
  /** Esc 或点外面收起后，这次聚焦不再显示；焦点离开再回来才重新显示（WCAG 1.4.13 可关闭，CP-45）。
   *  Radix 在格子的祖先滚动时也会关提示，Tab 聚焦把格子滚进视野的那次滚动也算；滚动不算用户收起，焦点还在就继续显示（BUG-1060）。 */
  const [dismissed, setDismissed] = useState(false);
  /** 格子里自己有按钮或链接时，焦点落在它上面就显示全文，格子不再多一个 Tab 停靠点。 */
  const [ownControl, setOwnControl] = useState(false);
  useEffect(() => {
    const box = ref.current;
    if (!title || !box) return;
    setOwnControl(!!box.querySelector("a[href], button"));
    // 第一行是省略的按钮时（.rd-cell-link），量按钮本身；只有一段文字省略时（.rd-cell-clip），量那段。
    const measure = () => setCut([...box.children, ...box.querySelectorAll(".rd-cell-link, .rd-cell-clip")].some((line) => line.scrollWidth > line.clientWidth + 1
      || getComputedStyle(line).webkitLineClamp !== "none" && line.scrollHeight > line.clientHeight + 1));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [title, main, sub]);
  const cell = (
    <span ref={ref} className="rd-cell" data-mono={mono ? "" : undefined} data-num={num ? "" : undefined} data-full={full ? "" : undefined} title={title}
      tabIndex={cut && !ownControl ? 0 : undefined} onFocus={() => { setFocused(true); setDismissed(false); }} onBlur={() => setFocused(false)}>
      <span className="rd-cell-main">{main}</span>
      {sub !== undefined && sub !== null && <span className="rd-cell-sub">{sub}</span>}
    </span>
  );
  if (!title) return cell;
  return (
    <Tooltip.Provider>
      <Tooltip.Root open={cut && focused && !dismissed} onOpenChange={(open) => { if (!open && window.event?.type !== "scroll") setDismissed(true); }}>
        {/* 这个提示只跟焦点开（open 由 focused 控制）。焦点和指针都不走 Radix 自己的打开：它会发「有提示打开」的广播，把格子里按钮自己的提示关掉（I07）；指针移过格子不走 Radix 的悬停计时：不然 700ms 后它会发「有提示打开」的广播，把格子里按钮悬停开着的提示关掉（BUG-885 复现位，WCAG 1.4.13）。 */}
        <Tooltip.Trigger asChild onPointerMove={(event) => event.preventDefault()} onFocus={(event) => event.preventDefault()}>{cell}</Tooltip.Trigger>
        {/* 格子提示只跟焦点开（鼠标走原生 title），按键盘提示处理、不接指针：盖住旁边的按钮也不挡鼠标那一下（BUG-885）。 */}
        <Tooltip.Portal><Tooltip.Content className="rd-tip rd-cell-tip" data-keyboard="" sideOffset={6}>{title}</Tooltip.Content></Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

/**
 * 表格里的图标格（状态、邀请人这类用图标表示的值）：图标自己能用 Tab 聚焦，读屏读 label。after 是跟在图标后面的短文字，不在提示里。
 * 能打开时传 href（链接）或 onActivate（按钮）：它是动作，悬停和聚焦出按钮提示（tip，CP-29），点它不触发整行（OP-06）。
 * 不能打开时 tip 是解释（状态的意思、邀请人为什么点不开）：图标本身就是全站提示的入口（CP-38、CP-45），悬停、点击、Enter 都能打开，
 * 点击和键盘打开的把焦点交给气泡，Esc 关闭回到图标，点外面也关；外观仍是图标格，不加问号。
 */
export function IconCell({ label, tip, icon, tone, href, onActivate, after }: { label: string; tip: ReactNode; icon: ReactNode; tone?: string; href?: string; onActivate?: () => void; after?: ReactNode }) {
  if (!href && !onActivate) {
    // 解释的气泡挂在页面最外层，点它、在里面按键仍会冒泡到行上：只在图标和气泡这一段截住，不打开整行（OP-06）；点 after 照常打开。
    return (
      <span className="rd-icon-cell-wrap">
        <span className="rd-icon-cell-tip" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
          <Explain label={label} content={tip}><span className="rd-icon-cell" data-tone={tone}>{icon}</span></Explain>
        </span>
        {after}
      </span>
    );
  }
  const face = href
    ? <Link className="rd-icon-cell" data-tone={tone} data-open="" href={href} prefetch={false} aria-label={label} onClick={(event) => event.stopPropagation()}>{icon}</Link>
    : <button type="button" className="rd-icon-cell" data-tone={tone} data-open="" aria-label={label} onClick={(event) => { event.stopPropagation(); onActivate?.(); }}>{icon}</button>;
  return <span className="rd-icon-cell-wrap"><IconTip label={tip}>{face}</IconTip>{after}</span>;
}

export function TableLoading({ columns, rows = 6 }: { columns: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, row) => (
        <tr key={row} aria-hidden>
          {Array.from({ length: columns }, (_, column) => <td key={column}><span className="rd-skeleton" /></td>)}
        </tr>
      ))}
    </>
  );
}

function containsBlockState(node: ReactNode): boolean {
  if (node === null || node === undefined || typeof node === "boolean" || typeof node === "string" || typeof node === "number") return false;
  if (Array.isArray(node)) return node.some(containsBlockState);
  if (!isValidElement<{ children?: ReactNode }>(node)) return false;
  if (node.type === BlockState) return true;
  return containsBlockState(node.props.children);
}

function splitAlertChildren(children: ReactNode): { detail: ReactNode[]; actions: ReactNode[] } {
  const flat: ReactNode[] = [];
  const walk = (node: ReactNode) => {
    if (node === null || node === undefined || typeof node === "boolean") return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (isValidElement<{ children?: ReactNode }>(node) && node.type === Fragment) { walk(node.props.children); return; }
    flat.push(node);
  };
  walk(children);
  const actions: ReactNode[] = [];
  while (flat.length > 0) {
    const last = flat[flat.length - 1];
    if (typeof last === "string" && last.trim() === "") { flat.pop(); continue; }
    if (isValidElement(last) && (last.type === Button || last.type === InlineRetry || last.type === "button")) {
      actions.unshift(flat.pop());
      continue;
    }
    break;
  }
  while (flat.length > 0 && typeof flat[flat.length - 1] === "string" && (flat[flat.length - 1] as string).trim() === "") {
    flat.pop();
  }
  return { detail: flat, actions };
}

export function TableMessage({ columns, role, title, children }: { columns: number; role?: "status" | "alert"; title?: ReactNode; children: ReactNode }) {
  if (role === "alert" && !containsBlockState(children)) {
    const { detail, actions } = splitAlertChildren(children);
    return (
      <tr>
        <td colSpan={columns}>
          <div className="rd-table-message">
            <div className="rd-block-state" data-state="error" data-module-health-state="error" role="alert">
              <ShieldAlert className="rd-block-state-icon" size={16} strokeWidth={1.9} aria-hidden />
              <div className="rd-block-state-body">
                {title && <div className="rd-block-state-title">{title}</div>}
                {detail.length > 0 && <div className="rd-block-state-detail">{detail.map((item, index) => <Fragment key={index}>{item}</Fragment>)}</div>}
              </div>
              {actions.length > 0 && <div className="rd-block-state-action">{actions.map((item, index) => <Fragment key={index}>{item}</Fragment>)}</div>}
            </div>
          </div>
        </td>
      </tr>
    );
  }
  return <tr><td colSpan={columns}><div className="rd-table-message" role={role}>{children}</div></td></tr>;
}

export interface TableColumn {
  key: string;
  label: string;
  /** 默认不显示，进「显示更多列」。 */
  extra?: boolean;
  /** 不能关的列写原因：第一列、操作列、风险和阻断列（DP-03）。 */
  locked?: string;
  /** 后端尚未开放的列：在选列面板里照常列出，附「暂未开放」徽章且不可勾选。 */
  unavailable?: boolean | string;
  /** 可选分组名：传入时「显示更多列」弹层按组显示。 */
  group?: string;
}

export interface TableColumns {
  all: readonly TableColumn[];
  extraSelected: number;
  isVisible: (key: string) => boolean;
  custom: boolean;
  setVisible: (keys: readonly string[]) => void;
  toggle: (key: string) => void;
  reset: () => void;
}

function storageKey(adminId: number | undefined, tableId: string) {
  return `nexion-admin-table-columns-v1:${adminId ?? "anonymous"}:${tableId}`;
}

function defaultHidden(columns: readonly TableColumn[]) {
  return columns.filter((column) => column.extra && !column.locked && !column.unavailable).map((column) => column.key);
}

function presetHidden(columns: readonly TableColumn[], visible: readonly string[]) {
  return columns.filter(column => !column.locked && !column.unavailable && !visible.includes(column.key)).map(column => column.key);
}

function readSelection(key: string, columns: readonly TableColumn[]) {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
    // 原数组是手动勾选的隐藏列。整组选择另存可见列，手动选到同一组也仍是「自定义」。
    const preset = saved && typeof saved === "object" && "preset" in saved ? saved.preset : undefined;
    const keys = preset ?? saved;
    const known = new Set(columns.filter(column => !column.locked).map(column => column.key));
    if (Array.isArray(keys) && keys.every(item => typeof item === "string" && known.has(item))) {
      const hidden = preset ? presetHidden(columns, keys) : keys.filter(key => !columns.some(column => column.key === key && column.unavailable));
      return { hidden, custom: !preset };
    }
  } catch { /* 没有可用的本地记忆。 */ }
  return { hidden: defaultHidden(columns), custom: false };
}

/** temporaryVisible 只在进入这张表时替代记忆；手动调列、选组合或恢复默认才改记忆。 */
export function useTableColumns(tableId: string, columns: readonly TableColumn[], temporaryVisible?: readonly string[]): TableColumns {
  const adminId = useAdminAuth((state) => state.session?.adminId);
  const key = storageKey(adminId, tableId);
  const [{ hidden, custom }, setSelection] = useState(() => ({ hidden: defaultHidden(columns), custom: false }));
  // 列定义每次渲染都可能重建；入口组合是稳定的列键数组，等能力确认后才可能生效。
  useEffect(() => setSelection(temporaryVisible
    ? { hidden: presetHidden(columns, temporaryVisible), custom: false }
    : readSelection(key, columns)), [key, temporaryVisible]);
  const save = useCallback((next: string[], preset?: readonly string[]) => {
    setSelection({ hidden: next, custom: !preset });
    try {
      window.localStorage.setItem(key, JSON.stringify(preset ? { preset } : next));
    } catch {
      // 存不下时本次会话仍按用户选择显示，下次回到默认列。
    }
  }, [key]);
  return useMemo(() => ({
    all: columns,
    extraSelected: columns.filter((column) => column.extra && !column.unavailable && !hidden.includes(column.key)).length,
    isVisible: (column: string) => !columns.some((item) => item.key === column && item.unavailable) && !hidden.includes(column),
    custom,
    setVisible: (keys: readonly string[]) => {
      const visible = columns.filter(column => !column.locked && !column.unavailable && keys.includes(column.key)).map(column => column.key);
      save(presetHidden(columns, visible), visible);
    },
    toggle: (column: string) => {
      if (columns.some(item => item.key === column && !item.locked && !item.unavailable)) {
        save(hidden.includes(column) ? hidden.filter(item => item !== column) : [...hidden, column]);
      }
    },
    reset: () => {
      setSelection({ hidden: defaultHidden(columns), custom: false });
      try {
        window.localStorage.removeItem(key);
      } catch {
        // 同上，只影响下次打开。
      }
    },
  }), [columns, hidden, custom, key, save]);
}

/** 「显示更多列 · 已选 {n}」，没选时只写「显示更多列」。Esc 收起回到按钮。 */
export function ColumnPicker({
  columns,
  title,
  sub,
  groupHints,
  groupNotes,
  showLockedAsNote = false,
  disabled = false,
}: {
  columns: TableColumns;
  title?: string;
  sub?: string;
  groupHints?: Readonly<Record<string, string>>;
  /** 可选组级说明：排在组名行下方（如客户统计「累计 USDT，不随月份、统计规则、币种变」）。 */
  groupNotes?: Readonly<Record<string, ReactNode>>;
  /** 为 true 时，锁定列不在选项列表里占勾选行，改为底部一行「固定显示：…」。 */
  showLockedAsNote?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  const extraSelected = columns.all.filter((column) => column.extra && !column.unavailable && columns.isVisible(column.key)).length;
  const lockedColumns = columns.all.filter((column) => Boolean(column.locked));
  const listColumns = showLockedAsNote ? columns.all.filter((column) => !column.locked) : columns.all;
  const hasGroups = listColumns.some((column) => Boolean(column.group));
  const groups = useMemo(() => {
    if (!hasGroups) return [];
    const grouped: { name: string; items: TableColumn[] }[] = [];
    for (const column of listColumns) {
      const name = column.group ?? "";
      const bucket = grouped.find((item) => item.name === name);
      if (bucket) bucket.items.push(column);
      else grouped.push({ name, items: [column] });
    }
    return grouped;
  }, [hasGroups, listColumns]);
  const renderOption = (column: TableColumn) => {
    const isUnavailable = Boolean(column.unavailable);
    const isDisabled = Boolean(column.locked) || isUnavailable;
    const soonText = typeof column.unavailable === "string" ? column.unavailable : "暂未开放";
    return (
      <label
        key={column.key}
        className="rd-col-option"
        data-locked={column.locked ? "" : undefined}
        data-unavailable={isUnavailable ? "" : undefined}
        title={column.locked ?? (isUnavailable ? `${column.label}（${soonText}）` : undefined)}
      >
        <input
          type="checkbox"
          checked={!isUnavailable && columns.isVisible(column.key)}
          disabled={isDisabled}
          onChange={() => { if (!isDisabled) columns.toggle(column.key); }}
        />
        <span className="rd-col-option-label">{column.label}</span>
        {isUnavailable && <span className="rd-col-soon">{soonText}</span>}
      </label>
    );
  };
  return (
    <Popover.Root open={open && !disabled} onOpenChange={(next) => { if (!disabled) setOpen(next); }}>
      <Popover.Trigger asChild>
        <Button variant="ghost" size="sm" disabled={disabled} icon={<Columns3 size={14} aria-hidden />} aria-expanded={open && !disabled}>
          {extraSelected > 0 ? `显示更多列 · 已选 ${extraSelected}` : "显示更多列"}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className={hasGroups || title ? "rd-pop rd-col-pop" : "rd-pop"} align="end" sideOffset={6} collisionPadding={12}>
          {title && <h3 className="rd-col-title">{title}</h3>}
          {sub && <p className="rd-col-sub">{sub}</p>}
          {/* 键盘焦点循环回到被滚出去的选项时（Radix 聚焦不滚动），把它滚进来；鼠标点半露的选项不滚，免得按下后列表移动、这次点击落空。 */}
          <div className="rd-col-list" role="group" aria-label="选择显示的列" onFocus={(event) => { if (event.target.matches(":focus-visible")) event.target.scrollIntoView({ block: "nearest" }); }}>
            {hasGroups ? groups.map((group) => (
              <div key={group.name || "__default"} className="rd-col-group">
                {group.name && (
                  <div className="rd-col-group-hd">
                    <span>{group.name}</span>
                    {groupHints?.[group.name] && <span className="rd-col-group-hint">{groupHints[group.name]}</span>}
                  </div>
                )}
                {group.name && groupNotes?.[group.name] && (
                  <p className="rd-col-group-note">{groupNotes[group.name]}</p>
                )}
                {group.items.map(renderOption)}
              </div>
            )) : listColumns.map(renderOption)}
          </div>
          {showLockedAsNote && lockedColumns.length > 0 && (
            <p className="rd-col-fixed">固定显示：{lockedColumns.map((column) => column.label).join("、")}</p>
          )}
          <div className="rd-col-foot" data-start={hasGroups || title ? "" : undefined}>
            <Button variant="ghost" size="sm" onClick={columns.reset}>恢复默认</Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
