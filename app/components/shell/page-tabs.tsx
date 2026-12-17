"use client";

/**
 * 页面标签栏（设计说明「页面标签栏」、规范增补 PG-64、CP-92 草稿）。顶栏下面一行 40 高，列出这次会话打开的页面。
 *
 * 只管样子和交互：标签、右键菜单、「已打开 N」下拉、长名字的悬停全文、键盘和读屏、关闭后焦点落在哪。
 * 标签有哪些、叫什么、点了去哪、关了以后怎样，全由调用方给（tabs、currentKey 和回调）。
 *
 * - 整栏是导航区，标签是链接，当前标签 aria-current="page"；不用 tablist（和页内页签 CP-23 分开）。
 * - 标签之间只有一个 Tab 停点：当前标签，没有当前标签时是固定标签；方向键、Home、End 移动，Enter 打开，Delete 关闭，Shift+F10 或菜单键打开菜单。
 * - × 不进 Tab 顺序；关闭回调返回 "done" 后组件按「焦点落点」挪焦点，返回 "cancelled"（离开确认里选了继续编辑）时不动，焦点由确认框还给触发它的控件；
 *   从「已打开」里发起的，那一行已随列表收起，焦点回「已打开」按钮（OP-46）。
 * - 菜单和下拉在顶栏层（低于抽屉、弹窗、确认框），焦点离开或点外面就收起；悬停全文在悬停说明层（CP-12）。都挂在 body 上，不被横向滚动区裁切。
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, LoaderCircle, X, type LucideIcon } from "lucide-react";
import type { DomainTone } from "@/app/components/rd/tone";
import "./page-tabs.css";
import { usePagePrefetch } from "./use-page-prefetch";

/** 标签栏上给运营看、给读屏读的文字（文案表一到六节），一字不改。 */
export const PAGE_TABS_TEXT = {
  region: "页面标签",
  openCount: (n: number) => `已打开 ${n}`,
  openTitle: "已打开的页面",
  pinnedRow: "固定",
  openFoot: "最多 10 个标签，固定标签不算",
  refresh: "刷新",
  refreshNote: "用当前网址重新打开此页",
  close: "关闭",
  closeOthers: "关闭其他标签",
  closeRight: "关闭右侧标签",
  closeAll: "关闭全部标签",
  pinnedCannotClose: "固定标签不能关闭",
  noOthers: "没有其他可关闭的标签",
  noRight: "右侧没有标签",
  noneClosable: "没有可关闭的标签",
  closeTab: (full: string) => `关闭「${full}」`,
  menuLabel: (full: string) => `「${full}」的操作`,
  /** 详情标签的类型名：固定，不跟菜单改名（PG-12 增补）。 */
  userDetail: "用户详情",
  customerProfile: "完整客户档案",
  robotDetail: "机器人详情",
  robotPending: "机器人待处理",
  /** 提示条（文案表第五节），用现有的轻提示，放得下就一行，长页面名放不下时换行。 */
  limitClosed: (full: string) => `页面标签已满 10 个，已关闭最久没看的「${full}」`,
  revoked: (page: string) => `当前账号已没有「${page}」的查看权限，标签已关闭`,
  revokedMany: (first: string, n: number) => `当前账号已没有「${first}」等 ${n} 个页面的查看权限，这些标签已关闭`,
} as const;

export interface PageTabItem {
  /** 标签身份：菜单页是路径，详情页是路径带对象编号。 */
  key: string;
  /** 标签记住的网址，点标签打开它。 */
  href: string;
  /** 菜单名，或详情的类型名（用户详情、完整客户档案）。放不下时只省略这一段。 */
  label: string;
  /** 详情标签的用户编码，写在名字后面，从不省略。 */
  code?: string;
  /** 本账号这次读回的昵称：只放悬停全文和「已打开」第二行；读取中、读取失败、被拒都不给。 */
  nickname?: string;
  /** 所属域：图标、域色、「已打开」第二行。 */
  domainName: string;
  icon: LucideIcon;
  tone: DomainTone;
  /** 固定标签（这个账号的落地页），只有一个、在最左、不能关。 */
  pinned?: boolean;
  /** 标签菜单「刷新」重新打开的过程中：图标转圈。 */
  busy?: boolean;
}

/** 回调的结果：done 已经做完（标签集合已更新）；cancelled 离开确认里选了继续编辑或取消。 */
export type PageTabOutcome = "done" | "cancelled";

export interface PageTabsProps {
  tabs: PageTabItem[];
  /** 当前标签；直接打开无权页面时没有当前标签。 */
  currentKey?: string;
  /** 点标签、「已打开」里点一行：打开它记住的网址。链接点击若已被离开保护接走，不会再调用。 */
  onOpen: (key: string) => Promise<PageTabOutcome>;
  onClose: (key: string) => Promise<PageTabOutcome>;
  onCloseOthers: (key: string) => Promise<PageTabOutcome>;
  onCloseRight: (key: string) => Promise<PageTabOutcome>;
  onCloseAll: (key: string) => Promise<PageTabOutcome>;
  /** 只对当前标签：在同一网址重新打开这页。 */
  onRefresh: (key: string) => Promise<PageTabOutcome>;
}

const fullName = (tab: PageTabItem) => (tab.code ? `${tab.label} · ${tab.code}` : tab.label);
const hoverText = (tab: PageTabItem) => (tab.nickname ? `${fullName(tab)} · ${tab.nickname}` : fullName(tab));
const FADE = 32;
const EDGE = 8;

/** 标签条能停的位置：最左、滚到底，和每个标签左边再让出渐隐的 32。停在这里时渐隐里只落前一个标签的 × 那一列，首个看得见的标签不切到字（S-10）。 */
const stopsOf = (el: HTMLElement) => {
  const max = el.scrollWidth - el.clientWidth;
  const starts = [...(el.firstElementChild as HTMLElement).children].map((item) => (item as HTMLElement).offsetLeft - FADE).filter((start) => start > 0 && start < max);
  return max > 0 ? [0, ...starts, max] : [0];
};
/** 尾部补白：让滚到底的位置也落在标签边界上。只按现在的标签和栏宽算（宽度取最后一个标签的右边，不含补白），标签增删、改宽、栏宽变了，旧补白跟着收回；放得下时没有补白。 */
const fitEnd = (el: HTMLElement) => {
  const list = el.firstElementChild as HTMLElement;
  const last = list.lastElementChild as HTMLElement | null;
  const max = last ? last.offsetLeft + last.offsetWidth - el.clientWidth : 0;
  const to = max > 0 ? [...list.children].map((item) => (item as HTMLElement).offsetLeft - FADE).find((start) => start >= max) ?? max : max;
  list.style.paddingRight = to > max ? `${to - max}px` : "";
};
/** 停回边界：dir > 0 往右找下一个，否则往左找上一个；已经在边界上（差不到 1px）不动。 */
const restOn = (el: HTMLElement, dir: number, smooth: boolean) => {
  const pos = el.scrollLeft;
  const stops = stopsOf(el);
  if (stops.some((stop) => Math.abs(stop - pos) < 1)) return;
  const to = dir > 0 ? stops.find((stop) => stop > pos) : stops.filter((stop) => stop < pos).at(-1);
  if (to === undefined) return;
  el.scrollTo({ left: to, behavior: smooth && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto" });
};

type MenuState = { key: string; x: number; y: number; keyboard: boolean };
type FocusTarget = { key: string } | { current: true } | { pinned: true } | { row: string } | null;
/** 关闭以后要挪去的焦点。放在模块里：跨路由组时外壳会重挂，新挂的标签栏接着落焦点。 */
let pendingFocus: FocusTarget = null;

export function PageTabs({ tabs, currentKey, onOpen, onClose, onCloseOthers, onCloseRight, onCloseAll, onRefresh }: PageTabsProps) {
  const prefetch = usePagePrefetch();
  const rootRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const allRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [allOpen, setAllOpen] = useState<{ keyboard: boolean } | null>(null);
  const [tip, setTip] = useState<{ key: string; x: number; y: number } | null>(null);
  const [fade, setFade] = useState<"start" | "end" | "both" | undefined>();
  /** 手动横滚：最后一次滚动的方向和位置，停下 150ms 后按这个方向停回边界。 */
  const scrolling = useRef({ at: 0, dir: 0, timer: 0 });
  const tipId = useId();
  const openTitleId = useId();
  const openId = useId();

  const pinned = tabs.filter((tab) => tab.pinned);
  const rest = tabs.filter((tab) => !tab.pinned);
  const stopKey = tabs.some((tab) => tab.key === currentKey) ? currentKey : pinned[0]?.key;

  const tabMain = (key: string) => rootRef.current?.querySelector<HTMLAnchorElement>(`.rd-ptab[data-key="${CSS.escape(key)}"] .rd-ptab-main`);

  // 关闭、批量关闭做完以后挪焦点（设计说明「焦点落点」）。回调先更新标签再返回，两边都试一次。
  const applyFocus = useCallback(() => {
    const target = pendingFocus;
    if (!target) return;
    let el: HTMLElement | null | undefined;
    if ("current" in target) el = currentKey ? tabMain(currentKey) : undefined;
    else if ("pinned" in target) el = pinned[0] ? tabMain(pinned[0].key) : undefined;
    else if ("key" in target) el = tabMain(target.key);
    // 下拉被离开确认框收起时，焦点落到这一项的标签（关当前页时就是新的当前标签）。
    else el = openRef.current ? openRef.current.querySelector<HTMLButtonElement>(`[data-row="${CSS.escape(target.row)}"]`) : tabMain(target.row);
    if (!el) return;
    pendingFocus = null;
    el.focus();
  }, [currentKey, pinned]);
  useEffect(applyFocus, [applyFocus, tabs]);
  const settle = (outcome: PageTabOutcome, target: FocusTarget) => {
    if (outcome !== "done") return;
    pendingFocus = target;
    window.requestAnimationFrame(applyFocus);
  };

  /** 关掉一个标签后焦点去留下的邻居：右边优先，没有就左边的能关的标签，再没有就固定标签。 */
  const neighbourOf = (key: string): FocusTarget => {
    const index = rest.findIndex((tab) => tab.key === key);
    const next = rest[index + 1] ?? rest[index - 1];
    return next ? { key: next.key } : { pinned: true };
  };
  const closeTab = async (key: string) => {
    const wasCurrent = key === currentKey;
    const target = wasCurrent ? { current: true as const } : neighbourOf(key);
    settle(await onClose(key), target);
  };

  // ---------- 横向滚动、竖向滚轮也横移、两端渐隐、当前标签滚进来、停在标签边界 ----------
  const measureFade = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const start = el.scrollLeft > 1;
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setFade(start && end ? "both" : start ? "start" : end ? "end" : undefined);
  }, []);
  const revealTab = useCallback((key: string | undefined) => {
    const el = scrollRef.current;
    const tab = key ? el?.querySelector<HTMLElement>(`.rd-ptab[data-key="${CSS.escape(key)}"]`) : null;
    if (!el || !tab) return;
    const left = tab.offsetLeft;
    const right = left + tab.offsetWidth;
    if (left < el.scrollLeft + FADE) el.scrollLeft = Math.max(0, left - FADE);
    // 往右滚时停在第一个能把它整个让出右侧渐隐的边界；都不够时滚到底（到底没有右侧渐隐，尾部补白保证那里也是边界）。
    else if (right > el.scrollLeft + el.clientWidth - FADE) el.scrollLeft = stopsOf(el).find((stop) => stop >= right - el.clientWidth + FADE) ?? el.scrollWidth - el.clientWidth;
  }, []);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // React 的 onWheel 是被动监听，拦不住页面滚动；这里自己挂。
    const onWheel = (event: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      el.scrollLeft += event.deltaY;
    };
    let width = el.clientWidth;
    // 栏宽变了（窗口、「已打开 N」变宽）或标签变宽变窄（详情标签读回编码）：重算尾部补白、停回边界；栏宽变了再把当前标签滚进来。
    const observer = new ResizeObserver(() => {
      fitEnd(el);
      restOn(el, -1, false);
      if (el.clientWidth !== width) {
        width = el.clientWidth;
        revealTab(currentKey);
      }
      measureFade();
    });
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener("wheel", onWheel);
    };
  }, [currentKey, measureFade, revealTab]);
  // 增删标签、换当前标签：先按新的标签重算尾部补白、停回边界（往左找，左边的标签不被推出去），再把当前标签滚进来。
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) {
      fitEnd(el);
      restOn(el, -1, false);
    }
    revealTab(currentKey);
    measureFade();
  }, [currentKey, tabs.length, revealTab, measureFade]);

  // ---------- 菜单、下拉、悬停全文：收起的时机 ----------
  const closePops = useCallback(() => {
    setMenu(null);
    setAllOpen(null);
  }, []);
  useEffect(() => {
    if (!menu && !allOpen) return;
    const inside = (node: EventTarget | null) => node instanceof Node && !!(menuRef.current?.contains(node) || openRef.current?.contains(node) || (allOpen && allRef.current?.contains(node)));
    // 点外面收起，焦点交给被点的控件；焦点被抽屉、弹窗、命令面板拿走时同样收起（CP-12）。
    const onPointer = (event: PointerEvent) => { if (!inside(event.target)) closePops(); };
    const onFocus = (event: FocusEvent) => { if (!inside(event.target)) closePops(); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      const back = menu ? tabMain(menu.key) : allRef.current;
      closePops();
      back?.focus();
    };
    const onResize = () => closePops();
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onResize);
    };
  }, [menu, allOpen, closePops]);
  // 跨过 640 断点时收起开着的菜单和下拉（标签栏在窄屏不显示）。
  useEffect(() => {
    const media = window.matchMedia("(max-width: 640px)");
    const onChange = () => { closePops(); setTip(null); };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [closePops]);

  // ---------- 右键菜单 ----------
  const openMenu = (key: string, keyboard: boolean) => {
    const tab = rootRef.current?.querySelector<HTMLElement>(`.rd-ptab[data-key="${CSS.escape(key)}"]`);
    if (!tab) return;
    const rect = tab.getBoundingClientRect();
    setTip(null);
    setAllOpen(null);
    setMenu({ key, x: rect.left, y: rect.bottom, keyboard });
  };
  // 贴着标签下沿、和标签左边对齐；靠右放不下时往左移，不出屏。
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!menu || !el) return;
    const max = window.innerWidth - EDGE - el.offsetWidth;
    if (menu.x > max) el.style.left = `${Math.max(EDGE, max)}px`;
    el.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus();
  }, [menu]);
  const menuTab = menu ? tabs.find((tab) => tab.key === menu.key) : undefined;
  const runMenu = async (action: "refresh" | "close" | "others" | "right" | "all") => {
    if (!menuTab) return;
    const key = menuTab.key;
    setMenu(null);
    // 焦点先回到这个标签：之后弹出的离开确认取消时，焦点回到这里（OP-46）。
    tabMain(key)?.focus();
    if (action === "refresh") onRefresh(key);
    else if (action === "close") settle(await onClose(key), neighbourOf(key));
    else if (action === "others") settle(await onCloseOthers(key), { key });
    else if (action === "right") settle(await onCloseRight(key), { key });
    else settle(await onCloseAll(key), { pinned: true });
  };
  const menuKeys = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : event.key === "ArrowDown" ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
    items[next].focus();
  };

  // ---------- 标签上的键盘 ----------
  const tabKeys = (event: ReactKeyboardEvent<HTMLAnchorElement>, tab: PageTabItem) => {
    const list = [...(rootRef.current?.querySelectorAll<HTMLAnchorElement>(".rd-ptab-main") ?? [])];
    const index = list.indexOf(event.currentTarget);
    const go = (el: HTMLAnchorElement | undefined) => {
      if (!el) return;
      event.preventDefault();
      el.focus();
      revealTab(el.closest<HTMLElement>(".rd-ptab")?.dataset.key);
    };
    if (event.key === "ArrowRight") go(list[(index + 1) % list.length]);
    else if (event.key === "ArrowLeft") go(list[(index - 1 + list.length) % list.length]);
    else if (event.key === "Home") go(list[0]);
    else if (event.key === "End") go(list[list.length - 1]);
    else if (event.key === "Delete") {
      if (tab.pinned) return;
      event.preventDefault();
      void closeTab(tab.key);
    } else if ((event.key === "F10" && event.shiftKey) || event.key === "ContextMenu") {
      event.preventDefault();
      openMenu(tab.key, true);
    }
  };
  const tabClick = (event: ReactMouseEvent<HTMLAnchorElement>, tab: PageTabItem) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setTip(null);
    onOpen(tab.key);
  };

  // ---------- 长名字、详情昵称的悬停全文（ST-04） ----------
  const showTip = (tab: PageTabItem, el: HTMLElement) => {
    const label = el.querySelector<HTMLElement>(".rd-ptab-label > span");
    const cut = !!label && label.scrollWidth > label.clientWidth + 1;
    if (!cut && !tab.nickname) return;
    const rect = el.getBoundingClientRect();
    setTip({ key: tab.key, x: rect.left, y: rect.bottom + 6 });
  };
  const tipTab = tip && !menu ? tabs.find((tab) => tab.key === tip.key) : undefined;

  // ---------- 「已打开」下拉 ----------
  useLayoutEffect(() => {
    if (!allOpen?.keyboard) return;
    const rows = openRef.current;
    (rows?.querySelector<HTMLElement>("[data-current] .rd-tabbar-row-main") ?? rows?.querySelector<HTMLElement>(".rd-tabbar-row-main"))?.focus();
  }, [allOpen]);
  const allRect = allOpen ? allRef.current?.getBoundingClientRect() : undefined;
  const rootRect = allOpen ? rootRef.current?.getBoundingClientRect() : undefined;
  /** 「已打开」里切换或关闭被离开确认拦下、选了继续编辑：发起的那一行已随列表收起，焦点回「已打开」按钮（CP-92、OP-46）。
   *  结果在确认框卸下之前就返回了，等下一帧框卸下再落；那一行还在（没弹确认、列表没收起）时焦点本来就在那里，不动。 */
  const backToAll = (outcome: PageTabOutcome, from: HTMLElement) => {
    if (outcome !== "cancelled") return;
    window.requestAnimationFrame(() => { if (!from.isConnected) allRef.current?.focus(); });
  };
  const closeRow = async (tab: PageTabItem, from: HTMLElement) => {
    const index = tabs.findIndex((item) => item.key === tab.key);
    const lastClosable = rest.length === 1;
    const next = tabs[index + 1] ?? tabs[index - 1];
    const outcome = await onClose(tab.key);
    if (outcome !== "done") { backToAll(outcome, from); return; }
    if (lastClosable) {
      // 关到只剩固定标签：下拉收起，焦点到固定标签。
      setAllOpen(null);
      settle(outcome, { pinned: true });
    } else settle(outcome, next ? { row: next.key } : null);
  };
  const rowKeys = (event: ReactKeyboardEvent<HTMLUListElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(".rd-tabbar-row-main")];
    const index = rows.indexOf(document.activeElement as HTMLElement);
    rows[event.key === "ArrowDown" ? (index + 1) % rows.length : (index - 1 + rows.length) % rows.length]?.focus();
  };

  const renderTab = (tab: PageTabItem) => {
    const current = tab.key === currentKey;
    const Icon = tab.busy ? LoaderCircle : tab.icon;
    const full = fullName(tab);
    const tipOpen = tipTab?.key === tab.key;
    return (
      <div
        key={tab.key}
        className="rd-ptab"
        data-key={tab.key}
        data-tone={tab.tone}
        data-pinned={tab.pinned ? "" : undefined}
        data-current={current ? "" : undefined}
        data-hover={menu?.key === tab.key ? "" : undefined}
        data-busy={tab.busy ? "" : undefined}
        onContextMenu={(event) => { event.preventDefault(); openMenu(tab.key, false); }}
        onMouseDown={(event) => { if (event.button === 1 && !tab.pinned) event.preventDefault(); }}
        onAuxClick={(event) => {
          if (event.button !== 1 || tab.pinned) return;
          event.preventDefault();
          void closeTab(tab.key);
        }}
        onMouseEnter={(event) => { showTip(tab, event.currentTarget); prefetch(tab.href); }}
        onMouseLeave={() => setTip(null)}
      >
        <a
          className="rd-ptab-main"
          href={tab.href}
          tabIndex={tab.key === stopKey ? 0 : -1}
          aria-current={current ? "page" : undefined}
          aria-busy={tab.busy || undefined}
          aria-describedby={tipOpen ? tipId : undefined}
          onClick={(event) => tabClick(event, tab)}
          onKeyDown={(event) => tabKeys(event, tab)}
          onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) showTip(tab, event.currentTarget.parentElement!); }}
          onBlur={() => setTip(null)}
        >
          <span className="rd-ptab-icon"><Icon size={14} aria-hidden /></span>
          <span className="rd-ptab-text">
            <span className="rd-ptab-label" data-text={tab.label}><span>{tab.label}</span></span>
            {tab.code && <><span className="rd-ptab-sep">·</span><span className="rd-ptab-code">{tab.code}</span></>}
          </span>
        </a>
        {!tab.pinned && (
          <button type="button" className="rd-ptab-x" tabIndex={-1} aria-label={PAGE_TABS_TEXT.closeTab(full)} onClick={() => void closeTab(tab.key)}>
            <X size={14} aria-hidden />
          </button>
        )}
      </div>
    );
  };

  const menuItems = menuTab ? (() => {
    const index = rest.findIndex((tab) => tab.key === menuTab.key);
    const others = rest.filter((tab) => tab.key !== menuTab.key).length;
    const right = menuTab.pinned ? rest.length : rest.length - index - 1;
    return {
      refresh: menuTab.key === currentKey,
      close: menuTab.pinned ? PAGE_TABS_TEXT.pinnedCannotClose : undefined,
      others: others ? undefined : PAGE_TABS_TEXT.noOthers,
      right: right ? undefined : PAGE_TABS_TEXT.noRight,
      all: rest.length ? undefined : PAGE_TABS_TEXT.noneClosable,
    };
  })() : undefined;
  const menuItem = (action: "close" | "others" | "right" | "all", label: string, reason: string | undefined) => (
    <button type="button" role="menuitem" className="rd-menu-item" aria-disabled={reason ? true : undefined} onClick={() => { if (!reason) void runMenu(action); }}>
      {label}
      {reason && <span className="rd-menu-reason">{reason}</span>}
    </button>
  );

  return (
    <nav ref={rootRef} className="rd-tabbar" aria-label={PAGE_TABS_TEXT.region} data-solo={rest.length ? undefined : ""}>
      <div className="rd-tabbar-pin">{pinned.map(renderTab)}</div>
      <div
        ref={scrollRef}
        className="rd-tabbar-scroll"
        data-fade={fade}
        onScroll={(event) => {
          measureFade();
          setTip(null);
          // 手动横滚（滚轮、触控板、拖动）停下后停回标签边界，按最后滚动的方向找，首个看得见的标签不切到字（S-10）。
          const el = event.currentTarget;
          const memo = scrolling.current;
          if (el.scrollLeft !== memo.at) memo.dir = el.scrollLeft - memo.at;
          memo.at = el.scrollLeft;
          window.clearTimeout(memo.timer);
          memo.timer = window.setTimeout(() => restOn(el, memo.dir, true), 150);
        }}
      >
        <div className="rd-tabbar-list">{rest.map(renderTab)}</div>
      </div>
      {rest.length > 0 && (
        <button
          ref={allRef}
          type="button"
          className="rd-tabbar-all"
          aria-haspopup="dialog"
          aria-expanded={!!allOpen}
          aria-controls={allOpen ? openId : undefined}
          onClick={(event) => { setMenu(null); setTip(null); setAllOpen((open) => (open ? null : { keyboard: event.detail === 0 })); }}
        >
          {PAGE_TABS_TEXT.openCount(rest.length)}
          <ChevronDown size={14} aria-hidden />
        </button>
      )}

      {menu && menuTab && menuItems && createPortal(
        <div ref={menuRef} className="rd-pop rd-menu rd-tabbar-pop" role="menu" aria-label={PAGE_TABS_TEXT.menuLabel(fullName(menuTab))} style={{ left: menu.x, top: menu.y }} onKeyDown={menuKeys}>
          {menuItems.refresh && (
            <button type="button" role="menuitem" className="rd-menu-item" onClick={() => void runMenu("refresh")}>
              {PAGE_TABS_TEXT.refresh}
              <span className="rd-tabbar-desc">{PAGE_TABS_TEXT.refreshNote}</span>
            </button>
          )}
          {menuItem("close", PAGE_TABS_TEXT.close, menuItems.close)}
          <div className="rd-tabbar-sep" role="separator" />
          {menuItem("others", PAGE_TABS_TEXT.closeOthers, menuItems.others)}
          {menuItem("right", PAGE_TABS_TEXT.closeRight, menuItems.right)}
          {menuItem("all", PAGE_TABS_TEXT.closeAll, menuItems.all)}
        </div>,
        document.body,
      )}

      {allOpen && allRect && rootRect && createPortal(
        <div ref={openRef} id={openId} className="rd-pop rd-tabbar-pop rd-tabbar-open" role="dialog" aria-labelledby={openTitleId} style={{ top: rootRect.bottom + 4, right: Math.max(EDGE, window.innerWidth - allRect.right) }}>
          <p id={openTitleId} className="rd-tabbar-caption">{PAGE_TABS_TEXT.openTitle}</p>
          <ul className="rd-tabbar-rows" onKeyDown={rowKeys}>
            {tabs.map((tab) => {
              const current = tab.key === currentKey;
              const Icon = tab.icon;
              return (
                <li key={tab.key} className="rd-tabbar-row" data-tone={tab.tone} data-current={current ? "" : undefined}>
                  <button type="button" className="rd-tabbar-row-main" data-row={tab.key} aria-current={current ? "page" : undefined}
                    onMouseEnter={() => prefetch(tab.href)}
                    onClick={(event) => { const from = event.currentTarget; setAllOpen(null); void onOpen(tab.key).then((outcome) => backToAll(outcome, from)); }}>
                    <span className="rd-ptab-icon"><Icon size={14} aria-hidden /></span>
                    <span className="rd-tabbar-row-name">{fullName(tab)}</span>
                    {current && <span className="rd-tabbar-row-dot" aria-hidden />}
                    <span className="rd-tabbar-row-domain">{tab.pinned ? PAGE_TABS_TEXT.pinnedRow : tab.nickname || tab.domainName}</span>
                  </button>
                  {tab.pinned
                    ? <span className="rd-tabbar-row-pad" aria-hidden />
                    : <button type="button" className="rd-ptab-x" aria-label={PAGE_TABS_TEXT.closeTab(fullName(tab))} onClick={(event) => void closeRow(tab, event.currentTarget)}><X size={14} aria-hidden /></button>}
                </li>
              );
            })}
          </ul>
          <p className="rd-tabbar-caption rd-tabbar-foot">{PAGE_TABS_TEXT.openFoot}</p>
        </div>,
        document.body,
      )}

      {tipTab && tip && createPortal(
        <div id={tipId} className="rd-tip rd-tabbar-tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>{hoverText(tipTab)}</div>,
        document.body,
      )}
    </nav>
  );
}
