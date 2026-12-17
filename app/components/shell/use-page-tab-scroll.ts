"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import { tabPath, updatePageTabRecord } from "@/lib/nav/page-tab-record";

type TabVisit = { adminId: number; key: string; href: string; scroll?: number; visit: number };

const loadingContent = '[data-page-entering], [data-page-module-loading], [data-page-refreshing], [data-state="loading"], [aria-busy="true"], .rd-skeleton';
const explicitScroll = "nexion:explicit-page-scroll";

export function prioritizeExplicitPageScroll(target: Element) {
  target.dispatchEvent(new Event(explicitScroll, { bubbles: true }));
}

export function usePageTabScroll(
  main: RefObject<HTMLElement | null>,
  current: RefObject<TabVisit | undefined>,
  adminId: number | undefined,
  visit: number,
  revision: number | undefined,
  onReopened: () => void,
) {
  const reopened = useRef(onReopened);
  reopened.current = onReopened;
  const active = useRef<{ visit: TabVisit; top: number } | undefined>(undefined);
  const remember = (capture = true) => {
    const position = active.current;
    if (!position) return;
    const { adminId, key, href } = position.visit;
    if (capture && current.current === position.visit) position.top = main.current?.scrollTop ?? position.top;
    const top = position.top;
    updatePageTabRecord(adminId, entries => entries.map(entry => entry.key === key && entry.href === href
      ? { ...entry, scroll: top } : entry));
  };

  useLayoutEffect(() => {
    const pane = main.current;
    const entry = current.current;
    if (!pane || !entry || entry.adminId !== adminId) return;
    const position = { visit: entry, top: 0 };
    active.current = position;
    const recordScroll = () => {
      // 保留页已切到较短的内容，旧监听可能先于 Next 的路径更新收到浏览器自动归零的滚动事件。
      if (tabPath(location.pathname) === tabPath(entry.href)) position.top = pane.scrollTop;
    };
    const onPageHide = () => remember();
    pane.addEventListener("scroll", recordScroll, { passive: true });
    window.addEventListener("pagehide", onPageHide);

    const desired = entry.scroll ?? 0;
    const hash = new URL(entry.href, window.location.origin).hash.slice(1);
    let stopped = false;
    let userScrolled = false;
    let frame: number | undefined;
    let settledHeight: number | undefined;
    const content = pane.firstElementChild;
    const apply = () => {
      if (stopped || frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (stopped) return;
        const loading = [...pane.querySelectorAll(loadingContent)].some(element =>
          element.getClientRects().length && !element.closest("details:not([open])"));
        if (loading) {
          settledHeight = undefined;
          return;
        }
        const height = pane.scrollHeight;
        if (settledHeight !== height) {
          settledHeight = height;
          apply();
          return;
        }
        if (!userScrolled) {
          if (hash) {
            let id = hash;
            try { id = decodeURIComponent(hash); } catch { /* Invalid escapes cannot identify another anchor. */ }
            // Another retained page may have the same anchor.
            const anchor = [...pane.querySelectorAll(`#${CSS.escape(id)}`)].find(element => element.getClientRects().length);
            anchor?.scrollIntoView({ block: "start" });
          } else {
            pane.scrollTop = Math.min(desired, height - pane.clientHeight);
          }
        }
        recordScroll();
        stop();
        reopened.current();
      });
    };
    const recordInput = () => { userScrolled = true; };
    const recordKey = (event: KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) recordInput();
    };
    const recordScrollbar = (event: PointerEvent) => {
      if (event.target === pane) recordInput();
    };
    const resize = new ResizeObserver(apply);
    const mutations = new MutationObserver(apply);
    const stop = () => {
      stopped = true;
      if (frame !== undefined) cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
      pane.removeEventListener("wheel", recordInput);
      pane.removeEventListener("touchmove", recordInput);
      pane.removeEventListener("keydown", recordKey);
      pane.removeEventListener("pointerdown", recordScrollbar);
      pane.removeEventListener(explicitScroll, recordInput);
    };
    if (!hash) pane.scrollTop = 0;
    if (content) resize.observe(content);
    mutations.observe(pane, { subtree: true, childList: true, attributes: true,
      attributeFilter: ["data-state", "data-page-entering", "data-page-module-loading", "data-page-refreshing", "aria-busy", "class", "hidden", "open"] });
    pane.addEventListener("wheel", recordInput, { passive: true });
    pane.addEventListener("touchmove", recordInput, { passive: true });
    pane.addEventListener("keydown", recordKey);
    pane.addEventListener("pointerdown", recordScrollbar);
    pane.addEventListener(explicitScroll, recordInput);
    apply();
    return () => {
      remember(false);
      active.current = undefined;
      stop();
      pane.removeEventListener("scroll", recordScroll);
      window.removeEventListener("pagehide", onPageHide);
    };
    // A visit changes only when entering a page. In-place query changes update its address.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminId, main, visit, revision]);

  return { remember };
}
