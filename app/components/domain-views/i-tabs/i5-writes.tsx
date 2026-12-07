"use client";

/**
 * 法律条款与风险披露的写入路：三个页签共用。做法同提现审核：先把原操作存好再发（OP-92）；确定失败丢号，留在确认框；
 * 结果未知保号，关框，转成页面上方的待确认，这个对象确认前不能再操作（OP-93）；重试只发存下来的原操作（OP-94）。
 *
 * 恢复能力按接口实际情况写（OP-95）：
 * - 审批类能按命令号查原提案；披露草稿和地区能查原回执，查无后用同一命令号重试；
 * - 法律条款和隐私政策接口不收命令号，只比对修订号：原操作已生效时，重试会被当成改动冲突拒绝，不会写两次。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { Button, Fact, Facts, Fold, Modal, Notice, ReleaseModal, StatusTag, type StateTone } from "@/app/components/rd";
import { createA2CommandKey, fetchA2ProposalByKey, isA2OutcomeUncertainError } from "@/lib/admin/a2-client";
import { nextRecoveryDeadline } from "@/lib/admin/abe-recovery-access";
import { displayAdminError } from "@/lib/admin/error-messages";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { checkDisclosureDraftReadback, DisclosureReadbackPending, type IContentActions } from "@/lib/admin/i-client";
import type { ToastKind } from "@/lib/store/ui";
import { saveLegalTermsDraft, transitionLegalTerms, type LegalTermsVersion } from "@/lib/admin/legal-terms-client";
import { isOutcomeUnknownError } from "@/lib/admin/outcome-classification";
import { createPendingMutationStore, isRetryExpired, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import type { ProposeSpec } from "@/lib/admin/propose-or-execute";
import { updatePrivacyPolicyAdmin, type PublishedContentDocument } from "@/lib/admin/published-content-client";
import { usePropose } from "@/lib/admin/use-propose";
import { useReach } from "@/lib/nav/use-reach";
import { pageNavigation, registerNavigationGuard, type LeaveIntent, type PageDeparture, type PageNavigation } from "@/lib/nav/leave-navigation";
import type { ActionConfirmReq, ICtx } from "./types";
import type { LegacyHistoryCursor } from "@/lib/nav/legacy-history";
import { canInvestigateECommand, eCommandClosureOffer, eCommandSettled, type ECommandEvidence } from "@/lib/admin/e-command-investigation";
import type { FundInvestigationOutcome } from "@/lib/admin/fund-command-investigation";
import { queryOriginalCommand, type OriginalCommandRoute } from "@/lib/admin/original-command-query";
import { FundClosureModal, fundRecoveryStatus, settledText } from "../fund-command-check";
import { OPEN_RESULT_LABELS, RecoveryPanel, businessCodeOf, closureLine, foundReceiptNext, receiptFact, recoveryTitle, type RecoveryItem } from "../recovery-panel";
import { replayRejectedFact, RETRY_REJECTED_STATUS } from "@/lib/admin/retry-rejected";
import { EXPIRED_PROPOSAL_NOT_FOUND_LINE, recoveryNext } from "@/lib/admin/recovery-next";
import { usePendingReplayDeadline } from "../design-kit";
import { CLOSURE_KEPT_TEXT } from "../direct-recovery-copy";

type LegalDraftBody = Parameters<typeof saveLegalTermsDraft>[0];
type ContentCall =
  | { fn: "createI5Jurisdiction"; args: [{ code: string; name: string }, string] }
  | { fn: "updateI5Jurisdiction"; args: [string, { name: string; expectedRevision: number }, string] }
  | { fn: "createI5DisclosureVersion"; args: [string, Record<string, unknown>, string] }
  | { fn: "updateI5DisclosureVersion"; args: [string, string, Record<string, unknown>, string] }
  | { fn: "deleteI5DisclosureVersion"; args: [string, string, number, string, string] };

export type I5Op =
  | { kind: "a2"; spec: ProposeSpec }
  | { kind: "content"; call: ContentCall }
  | { kind: "legal-save"; body: LegalDraftBody }
  | { kind: "legal-transition"; action: "publish" | "revoke"; row: LegalTermsVersion; reason: string }
  | { kind: "privacy"; document: Pick<PublishedContentDocument, "version" | "status" | "locales" | "revision">; reason: string };

/** target 是这条操作锁住的对象：`jur:CN`、`gate`、`legal:en:GLOBAL`、`privacy`。 */
export type I5Write = { target: string; label: string; op: I5Op };
/** 保存明确拒绝的状态与原因；旧 rejected 布尔值不能证明原重试得到结论。 */
/** 后台已确认写入、页面还没读到同样的内容：说做成了什么、下一步点哪里，不写「写入」「读回」。 */
const readbackLine = (readback: DisclosureReadbackPending["readback"]) => "deleted" in readback
  ? `草稿已删除，列表里还没核对到 ${readback.version} 消失。点「查询原操作」再核对。`
  : `草稿已保存，还没核对到 ${readback.version} 的内容。点「查询原操作」再核对。`;
type I5Pending = PendingMutationRecord & I5Write & { readback?: DisclosureReadbackPending["readback"]; rejection?: { status: number; reasonCode?: string; backendMessage?: string } };
type I5Outcome = FundInvestigationOutcome & { expiredProposalNotFound?: true };

function rejectionFact(rejection: NonNullable<I5Pending["rejection"]>) {
  return `拒绝原因：${replayRejectedFact(rejection.reasonCode ?? rejection.backendMessage, rejection.backendMessage ?? rejection.reasonCode)}`;
}

/** The saved call identifies the original HTTP route; the server supplies its scope and hash. */
function i5OriginalRoute(record: I5Pending): OriginalCommandRoute | undefined {
  if (record.op.kind === "a2") return { originalMethod: "POST", originalPath: "/api/admin/platform/audit/operations", readAuthority: "content_i5_read" };
  if (record.op.kind !== "content") return undefined;
  const { call } = record.op;
  const base = "/api/admin/content/trust-disclosure/disclosures";
  switch (call.fn) {
    case "createI5Jurisdiction": return { originalMethod: "POST", originalPath: `${base}/jurisdictions`, readAuthority: "content_i5_read" };
    case "updateI5Jurisdiction": return { originalMethod: "PATCH", originalPath: `${base}/jurisdictions/${encodeURIComponent(call.args[0])}`, readAuthority: "content_i5_read" };
    case "createI5DisclosureVersion": return { originalMethod: "POST", originalPath: `${base}/${encodeURIComponent(call.args[0])}/versions`, readAuthority: "content_i5_read" };
    case "updateI5DisclosureVersion": case "deleteI5DisclosureVersion": return {
      originalMethod: call.fn === "deleteI5DisclosureVersion" ? "DELETE" : "PATCH",
      originalPath: `${base}/${encodeURIComponent(call.args[0])}/versions/${encodeURIComponent(call.args[1])}`, readAuthority: "content_i5_read",
    };
  }
}

const pendingWrites = createPendingMutationStore<I5Pending>({
  storageKey: "nexion-admin-i5-disclosure-commands-v1",
  // 过期后不能再用原号重试，记录不删，对象继续锁住（OP-96）。
  retainExpiredRecords: true,
  isValidRecord: (record) => typeof record.target === "string" && typeof record.label === "string" && typeof record.op === "object" && record.op !== null,
});

export const WRITE_LOCKED = "这一项有一次操作结果未知，先到页面上方处理";
export const CONFLICT_TEXT = "这项刚被别人改过。";
/** 查询成功、记录还没了结时展开处的一句：记录还在，这一项先不能改；下一步写在行上。 */
const REPLAY_REJECTED_NEXT = "重试被明确拒绝；核对原因后可以解除。";
const KEPT_NOTE = "已查询，记录继续保留；这一项暂时不能修改。";

const PROPOSAL_STATUS: Record<string, string> = { pending: "待审批", approved: "已批准", rejected: "已驳回", withdrawn: "已撤回", expired: "已过期" };

function dispatch(write: I5Write, key: string, actions: IContentActions, propose: (spec: ProposeSpec) => Promise<unknown>): Promise<unknown> {
  const { op } = write;
  if (op.kind === "a2") return propose({ ...op.spec, commandKey: key });
  if (op.kind === "legal-save") return saveLegalTermsDraft(op.body);
  if (op.kind === "legal-transition") return transitionLegalTerms(op.action, op.row, op.reason);
  if (op.kind === "privacy") return updatePrivacyPolicyAdmin(op.document, op.reason);
  const { call } = op;
  switch (call.fn) {
    case "createI5Jurisdiction": return actions.createI5Jurisdiction(...call.args, key);
    case "updateI5Jurisdiction": return actions.updateI5Jurisdiction(...call.args, key);
    case "createI5DisclosureVersion": return actions.createI5DisclosureVersion(...call.args, key);
    case "updateI5DisclosureVersion": return actions.updateI5DisclosureVersion(...call.args, key);
    case "deleteI5DisclosureVersion": return actions.deleteI5DisclosureVersion(...call.args, key);
  }
}

/**
 * 展开后的说明：这条操作能怎么恢复，只写接口真有的（OP-95），只补行上那句没说的。
 */
function recoveryText(op: I5Op, canQuery: boolean, next: Pick<ReturnType<typeof recoveryNext>, "kind" | "canRetry">): string | undefined {
  if (next.kind === "rejected" || next.kind === "expired") return undefined;
  if (op.kind === "a2") return canQuery ? "审批单可能已经建好，批准前不会执行。可以先查询原操作。" : "审批单可能已经建好，批准前不会执行。这个账号查不了原审批单，请能看操作记录的同事核查。";
  if (op.kind === "content") return next.canRetry ? "重试发的是原内容，系统认得出是同一次提交，不会重复执行。"
    : next.kind === "query" ? "查询只读取，不会重发；明确查不到原操作，才能按原操作重试。" : undefined;
  return next.canRetry ? "按原操作重试不会写两次：已生效的话，重试会被拒。" : undefined;
}

/** 合并结果里要给人看的两类位置（路径）：别人改了的、两边都改了留下自己的。 */
export type MergeReport = { theirs: string[][]; clashes: string[][] };
export type Merged<T> = { value: T; report: MergeReport };

const sameJson = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
/** 段落和章节按自己的编号对齐：增删段落后下标不再对应同一段。 */
const itemId = (item: unknown) => isRecord(item) ? String(item.id ?? item.key ?? item.no ?? "") : "";
const byItemId = (list: unknown[]) => new Map(list.map((item) => [itemId(item), item]));
const distinctIds = (list: unknown[]) => list.every(itemId) && byItemId(list).size === list.length;

function merge(base: unknown, mine: unknown, latest: unknown, path: string[], report: MergeReport): unknown {
  if (sameJson(mine, latest)) return mine;
  if (sameJson(mine, base)) { report.theirs.push(path); return latest; }
  if (sameJson(latest, base)) return mine;
  const baseList = Array.isArray(base) ? base : [];
  if (Array.isArray(mine) && Array.isArray(latest) && [baseList, mine, latest].every(distinctIds)) {
    const [baseItems, mineItems, latestItems] = [byItemId(baseList), byItemId(mine), byItemId(latest)];
    const ids = [...latestItems.keys(), ...[...mineItems.keys()].filter((id) => !latestItems.has(id))];
    return ids.map((id) => merge(baseItems.get(id), mineItems.get(id), latestItems.get(id), [...path, id], report)).filter((item) => item !== undefined);
  }
  if (isRecord(mine) && isRecord(latest)) {
    const baseRecord = isRecord(base) ? base : {};
    const keys = new Set([...Object.keys(latest), ...Object.keys(mine)]);
    return Object.fromEntries([...keys].flatMap((key) => {
      const value = merge(baseRecord[key], mine[key], latest[key], [...path, key], report);
      return value === undefined ? [] : [[key, value]];
    }));
  }
  report.clashes.push(path);
  return mine;
}

/**
 * 别人改过时三方合并（OP-97）：base 是打开时读到的，mine 是表单，latest 是刚读到的。
 * 只有自己改了的留自己的，只有别人改了的取最新；同一处两边都改了留自己的，写进 clashes 让人核对，不悄悄盖掉别人的。
 */
export function mergeEdits<T>(base: T, mine: T, latest: T): Merged<T> {
  const report: MergeReport = { theirs: [], clashes: [] };
  return { value: merge(base, mine, latest, [], report) as T, report };
}

/** 「读取最新」之后写在编辑器最上面：别人改了哪、哪里两边都改了要核对（OP-97 第 2 步）。name 把路径换成人话，内部字段返回空。 */
export function MergeNotice({ report, name, title = "已读取最新内容，你的修改还在", children }: { report: MergeReport | null; name: (path: string[]) => string | null; title?: string; children?: ReactNode }) {
  if (!report) return null;
  const names = (paths: string[][]) => [...new Set(paths.flatMap((path) => name(path) ?? []))].join("、");
  const theirs = names(report.theirs);
  const clashes = names(report.clashes);
  return (
    <Notice tone="warn" title={title}>
      {theirs ? `别人改了：${theirs}，已换成最新。` : clashes ? "" : "别人这次没有改这里的内容。"}
      {clashes && ` 这几处你和别人都改了，现在是你的版本，请核对：${clashes}。`}
      {children}
    </Notice>
  );
}

let confirmationSequence = 0;

/** 确认框里被冲突拒绝时框不关、理由留着，写「这项刚被别人改过。」和「读取最新」。 */
export function withConflict(ctx: Pick<ICtx, "openActionConfirm" | "closeActionConfirm">, request: ActionConfirmReq, readLatest: () => void): ActionConfirmReq {
  const wrapped: ActionConfirmReq = {
    ...request,
    formKey: request.formKey ?? ++confirmationSequence,
    run: async (...args) => {
      try {
        return await request.run(...args);
      } catch (cause) {
        if (displayAdminError(cause) !== CONFLICT_TEXT) throw cause;
        ctx.openActionConfirm({ ...wrapped, blockedReason: <>{CONFLICT_TEXT} <Button size="sm" onClick={() => { ctx.closeActionConfirm(); readLatest(); }}>读取最新</Button></> });
        return false;
      }
    },
  };
  return wrapped;
}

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

/** saveName 是保存按钮的完整名字（「保存并立即生效」这类不带「后继续」的，OP-29）；不传时是「{saveLabel}后继续」。
 * intent 是这次为什么问：离开（切页面标签、关当前标签、侧栏和链接跳转、页头返回）或刷新（页内刷新、标签菜单「刷新」）；
 * 不传时用这次导航请求带来的，再没有就是离开（OP-29 增补）。
 * description 替换正文（H9 别的模块也有草稿时列出模块）；不传 onSave 时不给保存项。 */
export function LeaveDialog({ guard, saveLabel, saveName = `${saveLabel}后继续`, saveBlocked, retainSave, intent, description, onSave }: {
  guard: Pick<ReturnType<typeof useLeaveGuard>, "asking" | "stay" | "discard" | "startSave">
    & Partial<Pick<ReturnType<typeof useLeaveGuard>, "otherSaveBlocked" | "registerSave" | "intent">>;
  saveLabel?: string; saveName?: string; saveBlocked?: string; intent?: LeaveIntent;
  description?: string;
  /** The editor calls saved or cancel when its save continuation settles. */
  retainSave?: boolean;
  onSave?: (saved: LeaveSaveContinuation) => void;
}) {
  guard.registerSave?.(onSave ? { blocked: saveBlocked, run: onSave } : undefined);
  saveBlocked ??= guard.otherSaveBlocked;
  const stayButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  // 弹窗先聚焦外框，等它聚焦完再落到保存按钮；现在不能保存时落到「继续编辑」（CP-69）。
  useEffect(() => {
    if (!guard.asking) return;
    const timer = window.setTimeout(() => (!onSave || saveBlocked ? stayButton : saveButton).current?.focus(), 0);
    return () => window.clearTimeout(timer);
    // 只在打开时定一次，之后焦点归操作人。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guard.asking]);
  if (!guard.asking) return null;
  const refresh = (intent ?? guard.intent) === "refresh";
  return (
    <Modal title="有未保存的修改" icon={ShieldCheck} onClose={guard.stay} footer={<>
      {/* 危险和主按钮分开放：放弃靠左，继续编辑和保存靠右，和决定区同一种排法（DP-40、VS-25、OP-150）。 */}
      <Button className="rd-leave-discard" variant="danger-outline" onClick={guard.discard}>{refresh ? "放弃改动并刷新" : "放弃改动并离开"}</Button>
      <Button ref={stayButton} onClick={guard.stay}>继续编辑</Button>
      {onSave && <Button ref={saveButton} variant="primary" disabledReason={saveBlocked} onClick={() => onSave(guard.startSave(retainSave))}>{saveName}</Button>}
    </>}><p>{description ?? (refresh ? "刷新后这次的修改不会保留。" : "离开后这次的修改不会保留。")}</p>
      {/* 保存按钮不能点时原因常显，不只放在悬停提示里（OP-126）。 */}
      {onSave && saveBlocked && <Notice tone="warn">现在不能保存：{saveBlocked.replace(/[。.]$/, "")}。</Notice>}</Modal>
  );
}

export function useI5Writes({ actions, toast, has, onSettled, onReadBack }: {
  actions: IContentActions;
  toast: (message: string, kind?: ToastKind) => void;
  has: (authority: string) => boolean;
  /** 一次写入有了结果（成功或转成待确认）后，读回对应的数据。 */
  onSettled: (write: I5Write) => Promise<unknown> | void;
  /** 读回原操作的对象，返回写在待确认条上的一句话。 */
  onReadBack: (write: I5Write) => Promise<string>;
}) {
  const propose = usePropose();
  const reach = useReach();
  const [pending, setPending] = useState<I5Pending[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [recovering, setRecovering] = useState("");
  const [releasing, setReleasing] = useState<I5Pending | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, I5Outcome>>({});
  const [closing, setClosing] = useState<I5Pending | null>(null);
  const sync = useCallback(() => setPending(pendingWrites.list()), []);
  useEffect(() => sync(), [sync]);
  usePendingReplayDeadline(nextRecoveryDeadline(pending));

  const canQuery = has("platform_a2_read");
  const canWrite = ({ target, op }: I5Write) => {
    if (op.kind === "a2") return has("content_i5_read") && (has("platform_a2_write") || has("platform_a2_proposal_create"))
      && has(target === "gate" ? "content_i5_gate_adjust" : "content_i5_disclosure_publish");
    if (op.kind === "content") return has("content_i5_read") && has("content_i5_write");
    return has("content_legal_terms_read") && has(op.kind === "legal-transition" ? "content_legal_terms_publish" : "content_legal_terms_write");
  };
  const nextOf = (record: I5Pending, outcome = outcomes[record.commandKey]) => {
    const receiptBased = record.op.kind === "a2" || record.op.kind === "content";
    const notFound = outcome && "receipt" in outcome && outcome.receipt === null;
    const canQueryOriginal = record.op.kind !== "a2" || canQuery;
    const expired = isRetryExpired(record);
    const writable = !record.readback && canWrite(record);
    const next = recoveryNext({
      expired,
      conclusion: notFound ? "not-found" : "unknown",
      replayBlock: isExplicitRejection(record.rejection) ? "replay-rejected"
        : !writable || !canQueryOriginal ? "unavailable"
          : receiptBased && !notFound ? "needs-not-found" : undefined,
    });
    const block = next.kind === "rejected" ? REPLAY_REJECTED_NEXT
      : !canQueryOriginal ? "这个账号查不了原审批单，请能看操作记录的同事核查"
        : next.kind !== "query" ? next.block : !outcome ? next.block
          : "error" in outcome ? "查询没有成功，请重新查询原操作" : "已查到原回执，不能按原操作重试";
    return { ...next, block, offer: !expired && writable };
  };

  const note = (record: I5Pending, text: string) => setNotes((current) => ({ ...current, [record.commandKey]: text }));
  /** 发一条已存好的操作。"done" 已成功；"unknown" 已转成待确认；确定失败抛出。 */
  const execute = async (write: I5Write, scope: string, key: string, retained: boolean): Promise<"done" | "unknown"> => {
    try {
      await dispatch(write, key, actions, async (spec) => {
        // 失败写在确认框里，结果未知转成待确认条，都不再弹同一句；只有提交成功才提示。
        await propose(() => undefined, spec);
        toast("已提交，等待审批后执行", "success");
      });
    } catch (cause) {
      const unknown = isA2OutcomeUncertainError(cause) || isOutcomeUnknownError(cause);
      if (!unknown && !retained) pendingWrites.forget(scope);
      if (cause instanceof DisclosureReadbackPending) pendingWrites.remember(scope, key, { ...write, readback: cause.readback });
      sync();
      if (!unknown) throw cause;
      toast(cause instanceof DisclosureReadbackPending ? readbackLine(cause.readback) : "结果未知，不要重复操作。到页面上方核对原操作。", "warn");
      await onSettled(write);
      return "unknown";
    }
    pendingWrites.forget(scope);
    sync();
    await onSettled(write);
    return "done";
  };

  /** 新操作。对象有待确认时不发，也不碰存下的原操作（OP-93、OP-94）。 */
  const send = async (write: I5Write) => {
    if (pendingWrites.list().some((record) => record.target === write.target)) throw new Error(WRITE_LOCKED);
    const scope = `${write.target}|${write.label}`;
    const key = createA2CommandKey("i5");
    pendingWrites.remember(scope, key, write);
    if (!pendingWrites.isDurablyStored(scope, key)) {
      pendingWrites.forget(scope, key);
      throw new Error("浏览器存不下这次操作，没有提交。换一个窗口再试。");
    }
    return execute(write, scope, key, false);
  };

  /** 只发存下的原操作：同命令号、同内容（OP-94）。过期不发，记录留着。 */
  const retry = async (record: I5Pending) => {
    if (recovering || !nextOf(record).canRetry) return;
    if (!pendingWrites.isDurablyStored(record.fingerprint, record.commandKey)) {
      note(record, "这次操作的记录没存住，不能再重试，请到操作记录与审批核对。");
      return;
    }
    note(record, "");
    pendingWrites.remember(record.fingerprint, record.commandKey, { target: record.target, label: record.label, op: record.op, rejection: undefined });
    sync();
    setRecovering(record.commandKey);
    try {
      if (record.op.kind === "a2") {
        let original;
        try { original = await fetchA2ProposalByKey(record.commandKey, true); }
        catch (cause) {
          const error = displayAdminError(cause);
          setOutcomes(all => ({ ...all, [record.commandKey]: { error } }));
          note(record, `查询没有成功：${error} 记录继续保留，这次没有重试。`);
          return;
        }
        if (original) {
          pendingWrites.forget(record.fingerprint, record.commandKey);
          sync();
          toast(`查到原审批单，${PROPOSAL_STATUS[original.status]}。进度到「操作记录与审批」看。`, "info");
          await onSettled(record);
          return;
        }
      }
      setOutcomes(({ [record.commandKey]: _outcome, ...remaining }) => remaining);
      if (await execute({ target: record.target, label: record.label, op: record.op }, record.fingerprint, record.commandKey, true) === "done") toast("原操作已完成，请核对最新内容", "success");
    } catch (cause) {
      const refusal = isExplicitRejection(cause) ? cause as { status: number; reasonCode?: string; backendMessage?: string } : undefined;
      if (!refusal) note(record, `重试没有成功：${displayAdminError(cause)} 原操作结果仍未知，记录继续保留。`);
      pendingWrites.remember(record.fingerprint, record.commandKey, { target: record.target, label: record.label, op: record.op,
        rejection: refusal && { status: refusal.status, reasonCode: refusal.reasonCode, backendMessage: refusal.backendMessage } });
      sync();
    } finally {
      setRecovering("");
    }
  };

  const queryInvestigation = async (saved: I5Pending, evidence?: ECommandEvidence) => {
    const record = pendingWrites.list().find(row => row.commandKey === saved.commandKey);
    const route = record && i5OriginalRoute(record);
    if (!record || !route) throw new Error("INVESTIGATION_ORIGINAL_LOCATOR_INVALID");
    const receipt = await queryOriginalCommand(record, route, String(record.commandOwnerId), evidence);
    setOutcomes(all => ({ ...all, [record.commandKey]: { receipt } }));
    return receipt;
  };
  const queryContent = async (record: I5Pending) => {
    setRecovering(record.commandKey);
    try {
      if (record.readback && "deleted" in record.readback) {
        await checkDisclosureDraftReadback(record.readback);
        pendingWrites.forget(record.fingerprint, record.commandKey);
        sync();
        await onSettled(record);
        toast("原操作已完成，请核对最新内容", "success");
        return;
      }
      const receipt = await queryInvestigation(record);
      if (eCommandSettled(receipt)) {
        toast(settledText({ status: receipt!.originalStatus }), "success");
        pendingWrites.forget(record.fingerprint, record.commandKey); sync();
        await onSettled(record);
        return;
      }
      // 查到了但还没了结（仍未知、没有查到、记为失败等）：行上的标签和句子已按查到的换掉；这里换掉上一次「查询没有成功」的话。
      note(record, KEPT_NOTE);
    } catch (cause) {
      setOutcomes(all => ({ ...all, [record.commandKey]: { error: displayAdminError(cause) } }));
      // 行上已写「记录保留，稍后再查」，这里只补原因（DT-12）。
      note(record, `查询没有成功：${displayAdminError(cause)}`);
    } finally { setRecovering(""); }
  };

  /** 过期后原号明确查无，才能人工解除这条提案记录（R1-提案过期）。 */
  const check = async (record: I5Pending) => {
    setRecovering(record.commandKey);
    if (outcomes[record.commandKey]?.expiredProposalNotFound) {
      setOutcomes(({ [record.commandKey]: _previous, ...remaining }) => remaining);
    }
    try {
      const original = await fetchA2ProposalByKey(record.commandKey, true);
      if (!original) {
        if (isRetryExpired(record)) {
          setOutcomes(all => ({ ...all, [record.commandKey]: { receipt: null, expiredProposalNotFound: true } }));
          note(record, "");
          return;
        }
        const receipt = await queryInvestigation(record);
        if (eCommandSettled(receipt)) {
          toast(settledText({ status: receipt!.originalStatus }), "success");
          pendingWrites.forget(record.fingerprint, record.commandKey); sync();
          await onSettled(record);
          return;
        }
        note(record, "没查到原审批单，记录继续保留。");
        return;
      }
      pendingWrites.forget(record.fingerprint, record.commandKey);
      sync();
      toast(`查到原审批单，${PROPOSAL_STATUS[original.status]}。进度到「操作记录与审批」看。`, "info");
      await onSettled(record);
    } catch (cause) {
      const error = displayAdminError(cause);
      setOutcomes(all => ({ ...all, [record.commandKey]: { error } }));
      note(record, `查询没有成功：${error}`);
    } finally {
      setRecovering("");
    }
  };

  /** 读回只给现在的事实，状态可能是别人改的，不算原操作的回执，待确认继续保留（OP-95）。 */
  const readBack = async (record: I5Pending) => {
    setRecovering(record.commandKey);
    try {
      note(record, `${await onReadBack(record)} 也可能是别人改的，记录继续保留。`);
    } catch (cause) {
      note(record, `查询没有成功：${displayAdminError(cause)} 记录继续保留。`);
    } finally {
      setRecovering("");
    }
  };

  const release = (record: I5Pending) => {
    pendingWrites.forget(record.fingerprint, record.commandKey);
    sync();
    setReleasing(null);
    toast("已解除原操作记录，后台的结果和锁定不变", "success");
  };

  const auditHref = "/platform/audit?domain=I";
  /** 这一行的标签和结论：查过原结果的用共用面板的叫法；走审批的没查过说「可能已经提交」；重试被明确拒绝的说可以解除。 */
  const statusOf = (record: I5Pending, outcome: I5Outcome | undefined, next: ReturnType<typeof nextOf>): { tone: StateTone; label: string; line: string; more?: string } => {
    if (record.readback) return { tone: "warn", label: "deleted" in record.readback ? "已删除" : "已保存", line: readbackLine(record.readback) };
    if (outcome?.expiredProposalNotFound) return { tone: "warn", label: "已过期", line: EXPIRED_PROPOSAL_NOT_FOUND_LINE };
    if (next.kind === "rejected") return { tone: "danger", label: RETRY_REJECTED_STATUS.label, line: REPLAY_REJECTED_NEXT };
    const expired = next.kind === "expired";
    if (record.op.kind === "a2" && !outcome) return { tone: "warn" as const, label: expired ? "已过期" : "结果未知",
      line: expired ? "超过 24 小时不能再重试，先查询原操作。" : canQuery ? "可能已经提交，先查询原操作。" : "可能已经提交，这个账号查不了原结果，到操作记录与审批核对。" };
    // 法律条款、隐私政策查不了原回执，行上的按钮是「读取当前条款／政策」，下一步按这个按钮写（OP-95 丙档、OP-152）。
    if (record.op.kind !== "a2" && record.op.kind !== "content") {
      const read = record.op.kind === "privacy" ? "读取当前政策" : "读取当前条款";
      return { tone: "warn" as const, label: expired ? "已过期" : "结果未知", line: expired ? `超过 24 小时不能再重试，先「${read}」核对。` : `可能已经生效，先「${read}」核对。` };
    }
    const canClose = canInvestigateECommand("content_i5_read");
    const shown = fundRecoveryStatus({ outcome, expired, canRetry: next.canRetry, canQuery: true, canClose });
    if (outcome && "error" in outcome) return { ...shown, more: outcome.error };
    if (!expired && outcome) {
      const receipt = outcome.receipt;
      if (next.kind === "not-found") return { ...shown, line: "查不到不等于没执行，可以按原操作重试。" };
      if (receipt?.originalStatus === "PROCESSING") return { ...shown, line: "稍后再查，执行完才有结论。" };
      const offer = eCommandClosureOffer(outcome, expired);
      if (receipt?.originalStatus === "UNKNOWN" && canClose) {
        return { ...shown, line: closureLine(offer, receipt, canClose) ?? "系统也没有结果，请按证据核查结案。" };
      }
      const receiptNext = foundReceiptNext(receipt, canClose && offer.conclusions.length > 0);
      if (receiptNext) return { ...shown, line: receiptNext };
    }
    return shown;
  };
  let open = 0;
  const items: RecoveryItem[] = pending.map((record) => {
    const outcome = outcomes[record.commandKey];
    const expired = record.expiresAt <= Date.now();
    const next = nextOf(record, outcome);
    const shown = statusOf(record, outcome, next);
    const expiredProposalNotFound = canQuery && outcome?.expiredProposalNotFound;
    const fact = next.kind === "rejected" && record.rejection ? rejectionFact(record.rejection) : "";
    const help = !record.readback && (!outcome || "error" in outcome || next.canRetry) ? recoveryText(record.op, canQuery, next) : undefined;
    if (next.kind === "rejected" || OPEN_RESULT_LABELS.includes(shown.label)) open += 1;
    const code = businessCodeOf(outcome);
    return { key: record.commandKey, createdAt: record.createdAt, object: record.label,
      tag: <StatusTag tone={shown.tone} explain={shown.more}>{shown.label}</StatusTag>, line: shown.line,
      note: [fact, notes[record.commandKey]].filter(Boolean).join(" ") || undefined,
      actions: <>
        {record.op.kind === "a2" && canQuery && <Button size="sm" disabled={!!recovering} onClick={() => void check(record)}>查询原操作</Button>}
        {record.op.kind === "content" && <Button size="sm" disabled={!!recovering} onClick={() => void queryContent(record)}>查询原操作</Button>}
        {canInvestigateECommand("content_i5_read") && eCommandClosureOffer(outcome, expired).conclusions.length > 0 && <Button size="sm" variant="danger-outline" disabled={!!recovering} onClick={() => setClosing(record)}>核查结案</Button>}
        {(record.op.kind === "legal-save" || record.op.kind === "legal-transition" || record.op.kind === "privacy") && <Button size="sm" disabled={!!recovering} onClick={() => void readBack(record)}>{record.op.kind === "privacy" ? "读取当前政策" : "读取当前条款"}</Button>}
        {next.offer && <Button size="sm" disabled={!!recovering} disabledReason={next.block} onClick={() => void retry(record)}>按原操作重试</Button>}
        {(next.kind === "rejected" || expiredProposalNotFound && !recovering) && <Button size="sm" disabled={!!recovering} onClick={() => setReleasing(record)}>核实后解除</Button>}
      </>,
      detail: help && <p>{help}</p>,
      // 技术信息和商品管理、设备管理、算力配置同一种样子：底部折叠，摘要不露编号（OP-154、DT-22）。
      tech: <Fold inset title="技术信息" summary={code === undefined ? "操作编号" : "操作编号和业务码"}><Facts>
        <Fact k="操作编号"><span data-mono>{record.commandKey}</span></Fact>
        {code !== undefined && <Fact k="业务码">{String(code)}</Fact>}
      </Facts></Fold> };
  });
  const notices: ReactNode = <RecoveryPanel items={items} title={recoveryTitle(pending.length - open, 0, 0, open)} explainLabel="结果未知怎么处理" explain="提交时没收到确定结果：直接修改的可能已经生效，提交审批的可能已经建了审批单。请按每条记录上的提示核对；有结果前，相关内容不能再修改。"
    foot={reach(auditHref, "platform_a2_read") ? <Link className="rd-link" href={auditHref} prefetch={false}>到操作记录与审批核对</Link> : undefined} />;

  const releaseModal = <>
    {closing && <FundClosureModal label={closing.label} createdAt={closing.createdAt}
      offer={eCommandClosureOffer(outcomes[closing.commandKey], closing.expiresAt <= Date.now())}
      facts={<Fact k="系统记录">{receiptFact(((outcome) => outcome && "receipt" in outcome ? outcome.receipt : null)(outcomes[closing.commandKey]), "记录保留")}</Fact>}
      onClose={() => setClosing(null)} onSubmit={async evidence => {
        const record = closing;
        const receipt = await queryInvestigation(record, evidence);
        setClosing(null);
        if (eCommandSettled(receipt)) {
          toast(settledText({ status: receipt!.originalStatus }), "success");
          pendingWrites.forget(record.fingerprint, record.commandKey); sync();
          await onSettled(record);
        } else toast(CLOSURE_KEPT_TEXT, "warn");
      }} />}
    {releasing && <ReleaseModal label={releasing.label} explain={releasing.rejection && rejectionFact(releasing.rejection)}
      onCancel={() => setReleasing(null)} onConfirm={() => release(releasing)} />}
  </>;

  const lockedTargets = new Set(pending.map((record) => record.target));
  return { send, notices, releaseModal, isLocked: (target: string) => lockedTargets.has(target), unconfirmed: (match: (target: string) => boolean) => pending.filter((record) => match(record.target)).length };
}

export type I5Writes = ReturnType<typeof useI5Writes>;
