"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { pageNavigation, registerNavigationGuard, type LeaveIntent, type PageDeparture, type PageNavigation } from "@/lib/nav/leave-navigation";
import type { LegacyHistoryCursor } from "@/lib/nav/legacy-history";

/** 列表和详情的入口通过它换编辑对象，先过编辑器的未保存保护。 */
export type EditorSwitch = { attempt: (next: () => void, intent?: LeaveIntent) => void };
export type LeaveSaveContinuation = (() => void) & { cancel?: () => void };

type HistoryEntry = { key: string; index: number; sameDocument: boolean };
type HistoryTraversal = Event & {
  navigationType: string;
  destination: HistoryEntry & { sameDocument: boolean };
};
type BrowserNavigation = EventTarget & {
  currentEntry: HistoryEntry | null;
  entries: () => HistoryEntry[];
  traverseTo: (key: string) => { finished: Promise<unknown> };
};
type LeaveSave = { blocked?: string; run: (saved: () => void) => void };
type LeaveDecision = {
  resume: PageDeparture;
  cancel: () => void;
  discardOthers: () => void;
  saveOthers: (saved: () => void) => void;
  saveBlocked?: string;
  intent?: LeaveIntent;
};
type LeaveOptions = {
  pathOnly?: boolean;
  allowOverModal?: () => boolean;
  discard?: () => void;
  getSave?: () => LeaveSave | undefined;
};
type LeaveEditor = LeaveOptions & { ask: (decision: LeaveDecision) => void };

const leaveEditors = new Set<LeaveEditor>();
let stopLeaveGuard: (() => void) | undefined;

function leaveModalBlocksNavigation(editor = [...leaveEditors].at(-1)) {
  return !!editor && !!document.querySelector('.rd-modal[data-state="open"]') && !editor.allowOverModal?.();
}

function askToLeave(resume: () => void, intent?: LeaveIntent, cancel = () => {}) {
  const editors = [...leaveEditors];
  const editor = editors.pop();
  if (!editor) { resume(); return; }
  if (leaveModalBlocksNavigation(editor)) { cancel(); return; }
  const saves = editors.flatMap(other => other.getSave?.() ?? []);
  const saveNext = (index: number, saved: () => void) => {
    const save = saves[index];
    if (save) save.run(() => saveNext(index + 1, saved));
    else saved();
  };
  editor.ask({
    resume: Object.assign(resume, { cancel }),
    cancel,
    discardOthers: () => editors.forEach(other => other.discard?.()),
    saveOthers: saved => saveNext(0, saved),
    saveBlocked: saves.find(save => save.blocked)?.blocked,
    intent,
  });
}

type HistoryBridge = {
  base: string;
  extra: string;
  active: boolean;
  stopSkipping: () => void;
  consumed?: boolean;
  releasing?: Promise<void>;
};
let historyBridge: HistoryBridge | undefined;
let resumingDocumentBack = false;

function warnAboutUnsavedChanges(event: BeforeUnloadEvent) {
  if (resumingDocumentBack) return;
  event.preventDefault();
  event.returnValue = "";
}

function armDocumentBack(navigation: BrowserNavigation): HistoryBridge | undefined {
  const entry = navigation.currentEntry;
  if (!entry) return;
  const entries = navigation.entries();
  const previous = entries[entry.index - 1];
  const forward = entries[entry.index + 1];
  if (!previous || previous.sameDocument) return;
  if (historyBridge?.base === entry.key && forward?.key === historyBridge.extra) return historyBridge;
  if (forward) return;

  // A real cross-document Back cannot be canceled. Add a same-document step
  // only at the end of the visible history, with no Forward entry to replace.
  window.history.pushState(window.history.state, "", window.location.href);
  const extra = navigation.currentEntry;
  if (!extra || extra.key === entry.key) return;
  const bridge: HistoryBridge = {
    base: entry.key,
    extra: extra.key,
    active: false,
    stopSkipping: () => window.removeEventListener("popstate", skipDormant, true),
  };
  historyBridge = bridge;
  const skipDormant = (event: PopStateEvent) => {
    if (bridge.active || navigation.currentEntry?.key !== bridge.extra) return;
    event.stopImmediatePropagation();
    window.history.back();
  };
  window.addEventListener("popstate", skipDormant, true);
  return bridge;
}

/**
 * 离开带有跨文档返回桥接（armDocumentBack）的草稿页时，先消费桥接槽位再跳转；
 * 避免编辑器卸载时 releaseBridge(false) 的 traverseTo(bridge.base) 触发 popstate 取消正在进行的 router.push。
 */
export function resumePageNavigation(navigate: PageNavigation) {
  const bridge = historyBridge;
  if (bridge?.releasing) {
    void bridge.releasing.then(() => navigate());
    return;
  }
  const { navigation } = window as Window & { navigation?: BrowserNavigation };
  if (bridge?.active && navigation?.currentEntry?.key === bridge.extra) {
    // The draft added this slot. Use it for the destination so leaving does not
    // race a traversal back to the source entry, which remains in history.
    bridge.consumed = true;
    bridge.stopSkipping();
    historyBridge = undefined;
    navigate(true);
    return;
  }
  navigate();
}

function guardHistory(navigation: BrowserNavigation) {
  let restoring: { key: string; ask: () => void } | undefined;
  let allowed: string | undefined;

  const traverse = (key: string, onError: () => void) => {
    void navigation.traverseTo(key).finished.catch(onError);
  };

  const bridge = armDocumentBack(navigation);
  let leaveAfterBridge = false;
  if (bridge) {
    bridge.active = true;
    if (navigation.currentEntry?.key !== bridge.extra) {
      const url = window.location.href;
      const state = window.history.state;
      restoring = { key: bridge.extra, ask: () => window.history.replaceState(state, "", url) };
      traverse(bridge.extra, () => { restoring = undefined; });
    }
  }
  const leaveFromBase = () => {
    resumingDocumentBack = true;
    window.addEventListener("pageshow", () => { resumingDocumentBack = false; }, { once: true });
    window.history.back();
  };
  const releaseBridge = (leave: boolean) => {
    if (!bridge || bridge.consumed) return;
    // A save may close the editor before its readback finishes and calls resume.
    if (leave && navigation.currentEntry?.key === bridge.base && !bridge.active) {
      leaveFromBase();
      return;
    }
    leaveAfterBridge ||= leave;
    if (bridge.releasing) return;
    if (navigation.currentEntry?.key !== bridge.extra) {
      bridge.active = false;
      return;
    }
    let released!: () => void;
    bridge.releasing = new Promise<void>((resolve) => { released = resolve; });
    const finishRelease = () => {
      bridge.releasing = undefined;
      released();
    };
    const url = window.location.href;
    const state = window.history.state;
    const returnToBase = (event: PopStateEvent) => {
      if (navigation.currentEntry?.key !== bridge.base) return;
      event.stopImmediatePropagation();
      window.removeEventListener("popstate", returnToBase, true);
      bridge.active = false;
      window.history.replaceState(state, "", url);
      if (leaveAfterBridge) leaveFromBase();
      finishRelease();
    };
    window.addEventListener("popstate", returnToBase, true);
    allowed = bridge.base;
    traverse(bridge.base, () => {
      window.removeEventListener("popstate", returnToBase, true);
      bridge.active = false;
      finishRelease();
    });
  };

  const onNavigate = (event: Event) => {
    const { navigationType, destination } = event as HistoryTraversal;
    if (navigationType !== "traverse" || !destination.sameDocument) return;
    if (allowed === destination.key) { allowed = undefined; return; }
    if (restoring?.key === destination.key) return;
    const origin = navigation.currentEntry;
    if (!origin || leaveEditors.size === 0) return;

    const ask = () => askToLeave(() => {
      if (bridge?.extra === origin.key && bridge.base === destination.key) {
        releaseBridge(true);
        return;
      }
      allowed = destination.key;
      traverse(destination.key, () => { if (allowed === destination.key) allowed = undefined; });
    });

    if (event.cancelable) {
      event.preventDefault();
      ask();
    } else {
      // Browser Back may commit before it can be intercepted. Hide both popstates
      // from the app router and return to the exact entry with the open editor.
      restoring = { key: origin.key, ask };
    }
  };
  const onPop = (event: PopStateEvent) => {
    if (!restoring) return;
    event.stopImmediatePropagation();
    const pending = restoring;
    if (navigation.currentEntry?.key === pending.key) {
      restoring = undefined;
      pending.ask();
    } else {
      traverse(pending.key, () => { if (restoring === pending) restoring = undefined; });
    }
  };
  navigation.addEventListener("navigate", onNavigate);
  window.addEventListener("popstate", onPop, true);
  return () => {
    navigation.removeEventListener("navigate", onNavigate);
    window.removeEventListener("popstate", onPop, true);
    releaseBridge(false);
  };
}

function guardLegacyHistory(cursor: LegacyHistoryCursor) {
  let restoring: { origin: number; destination: number } | undefined;
  let allowed: number | undefined;
  cursor.onTraverse = (event, origin, destination) => {
    if (allowed === destination) { allowed = undefined; return; }
    if (restoring && destination === restoring.origin) {
      event.stopImmediatePropagation();
      const { destination: target } = restoring;
      restoring = undefined;
      askToLeave(() => {
        allowed = target;
        window.history.go(target - destination);
      });
    } else if (destination !== origin) {
      event.stopImmediatePropagation();
      restoring = { origin, destination };
      window.history.go(origin - destination);
    }
  };
  return () => { cursor.onTraverse = undefined; };
}

/** Links, the command palette and in-document history use the same draft decision. */
export function useNavigationLeaveGuard(active: boolean, onLeave: (decision: LeaveDecision) => void, options?: LeaveOptions) {
  const router = useRouter();
  const latest = useRef({ onLeave, options });
  latest.current = { onLeave, options };
  const pathOnly = options?.pathOnly;
  useEffect(() => {
    if (!active) return;
    const editor: LeaveEditor = {
      pathOnly,
      ask: decision => latest.current.onLeave(decision),
      allowOverModal: () => latest.current.options?.allowOverModal?.() ?? false,
      discard: () => latest.current.options?.discard?.(),
      getSave: () => latest.current.options?.getSave?.(),
    };
    leaveEditors.add(editor);
    stopLeaveGuard ??= guardNavigation(router);
    return () => {
      leaveEditors.delete(editor);
      if (leaveEditors.size === 0) {
        stopLeaveGuard?.();
        stopLeaveGuard = undefined;
      }
    };
  }, [active, pathOnly, router]);
}

function guardNavigation(router: ReturnType<typeof useRouter>) {
  const { navigation, nexionHistoryCursor } = window as Window & {
    navigation?: BrowserNavigation;
    nexionHistoryCursor?: LegacyHistoryCursor;
  };
  const stopHistory = navigation ? guardHistory(navigation) : nexionHistoryCursor && guardLegacyHistory(nexionHistoryCursor);
  const ask = (navigate: PageNavigation, intent?: LeaveIntent, cancel?: () => void) =>
    askToLeave(() => {
      if (intent === "refresh") navigate();
      else resumePageNavigation(navigate);
    }, intent, cancel);
  const unregister = registerNavigationGuard(ask, leaveModalBlocksNavigation);
  const intercept = (event: MouseEvent) => {
    const link = leaveLink(event);
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    ask(pageNavigation(router, `${link.pathname}${link.search}${link.hash}`));
  };
  document.addEventListener("click", intercept, true);
  window.addEventListener("beforeunload", warnAboutUnsavedChanges);
  return () => {
    unregister();
    stopHistory?.();
    document.removeEventListener("click", intercept, true);
    window.removeEventListener("beforeunload", warnAboutUnsavedChanges);
  };
}

function leaveLink(event: Event) {
  if (event instanceof MouseEvent && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
  if (!link || link.origin !== window.location.origin || link.target === "_blank") return;
  const samePath = link.pathname === window.location.pathname;
  const guarded = [...leaveEditors].some(({ pathOnly }) => pathOnly
    ? !samePath && (!link.target || link.target === "_self") && !link.hasAttribute("download")
    : !samePath || link.search !== window.location.search);
  if (guarded) return link;
}

/** A page link gets its leave decision on click, before a drawer can ask to close itself. */
export function keepDraftForLeaveLink(event: CustomEvent<{ originalEvent: Event }>) {
  if (leaveLink(event.detail.originalEvent)) event.preventDefault();
}

/**
 * 有未保存内容时拦离开（OP-29）：侧栏、面包屑在点击捕获阶段拦截；命令面板走共用跳转请求；关窗口走浏览器提示；
 * 抽屉不挡列表，换草稿、新建、看别的版本要走 switcher，不能绕过这个框。
 */
export function useLeaveGuard(dirty: boolean, close: () => void, switcher?: RefObject<EditorSwitch | null>, hasUnsavedAfterSave?: () => boolean, preparingSave = false) {
  const [phase, setPhase] = useState<"editing" | "asking" | "saving">("editing");
  const asking = phase === "asking";
  const nextAction = useRef<(() => void) | null>(null);
  const switchIntent = useRef<LeaveIntent | undefined>(undefined);
  const navigation = useRef<LeaveDecision | null>(null);
  const save = useRef<LeaveSave | undefined>(undefined);
  useNavigationLeaveGuard(dirty || preparingSave || phase === "saving", decision => {
    if (asking || nextAction.current || preparingSave) { decision.cancel(); return; }
    navigation.current = decision;
    nextAction.current = decision.resume;
    setPhase("asking");
  }, { discard: close, getSave: () => save.current });
  useEffect(() => {
    if (!switcher) return;
    switcher.current = { attempt: (next, intent) => {
      if (asking || nextAction.current || preparingSave) return;
      if (dirty) { nextAction.current = next; switchIntent.current = intent; setPhase("asking"); }
      else { close(); next(); }
    } };
    return () => { switcher.current = null; };
  }, [asking, dirty, close, preparingSave, switcher]);
  const resetDecision = () => {
    navigation.current = null;
    nextAction.current = null;
    switchIntent.current = undefined;
    setPhase("editing");
  };
  const stay = () => { navigation.current?.cancel(); resetDecision(); };
  return {
    asking,
    keepDraftForLeaveLink,
    otherSaveBlocked: navigation.current?.saveBlocked,
    intent: navigation.current?.intent ?? switchIntent.current,
    registerSave: (action: LeaveSave | undefined) => { save.current = action; },
    /** 普通关闭：只关这个编辑器，不带上次要去的地方。 */
    askClose: () => { if (asking || nextAction.current || preparingSave) return; if (dirty) setPhase("asking"); else close(); },
    stay,
    discard: () => {
      const next = nextAction.current;
      navigation.current?.discardOthers();
      resetDecision();
      close();
      next?.();
    },
    /** 只有保存有了确定的成功结果，才继续这次导航。 */
    startSave: (retainSave = false): LeaveSaveContinuation => {
      const next = nextAction.current;
      const decision = navigation.current;
      const ownsTarget = retainSave && next !== null;
      if (ownsTarget) setPhase("saving");
      else resetDecision();
      const cancel = () => {
        decision?.cancel();
        if (ownsTarget && nextAction.current === next) resetDecision();
      };
      const saved = () => {
        if (ownsTarget && nextAction.current !== next) return;
        // 保存成功后另一份草稿还没存（A3 两类内容）：不直接走，重新问一次（A3QI-F03）。
        if (hasUnsavedAfterSave?.()) {
          navigation.current = decision;
          nextAction.current = next;
          setPhase("asking");
          return;
        }
        const continueNavigation = () => { if (ownsTarget) resetDecision(); next?.(); };
        if (decision) decision.saveOthers(continueNavigation);
        else continueNavigation();
      };
      return Object.assign(saved, { cancel });
    },
  };
}
