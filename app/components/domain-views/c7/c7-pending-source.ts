"use client";

import { useRouter } from "next/navigation";
import { isPendingCommandOwnedBy, isRetryExpired } from "@/lib/admin/pending-mutation-store";
import { requestPageDeparture } from "@/lib/nav/leave-navigation";
import {
  c7CanAttemptReplay, c7CanWrite, c7IsSending, c7NeedsPasswords, c7RetryBlocked, dismissC7Command, queryC7Command,
  readC7RetryData, settleC7Readback,
  submitC7Command, useC7CommandJournal, type C7Original, type C7Reopen,
} from "./c7-command";
import type { C7PendingAction, C7PendingItem } from "./c7-pending-bar";
import { readC7CommandData } from "./c7-recovery-read";
import { c7DetailPath, c7IsStale, C7_LIST_PATH, C7_PENDING_PATH, C7_TEXT } from "./c7-text";

export type C7PendingScope = { page: "list" } | { page: "pending"; userIds: readonly number[] } | { page: "detail"; userId: number };

type PendingOptions = {
  onReadback?: Parameters<typeof queryC7Command>[1];
  onRejected?: Parameters<typeof queryC7Command>[2];
  onReopen?: (request: C7Reopen) => void;
  onReplay?: (original: C7Original, value: unknown, key: string) => void;
  retryBlocked?: string;
  onRetryRead?: () => Promise<unknown>;
};

const DONE = "原操作已成功。";
const RELEASE_NOTE = "只解除锁定，不重新提交，也不进操作记录。";
const VERIFY = `先到「操作记录」按操作编号核对，再点「核实后解除」。${RELEASE_NOTE}`;
/** 补历史收益（画板 14 ⑤⑧）：可能已补了一部分。 */
const VERIFY_BACKFILL = `可能已补了一部分日期。${VERIFY}`;
const VERIFY_BACKFILL_RETRY = `先到「操作记录」按操作编号核实这次补没补，再点「核实后解除」。${RELEASE_NOTE}`;
/** 新建：新机器人还没有详情页，到列表或「操作记录与审批」按操作编号核对。 */
const VERIFY_CREATE = `先到机器人列表核对有没有建成，或到「操作记录与审批」按操作编号核对，再点「核实后解除」。${RELEASE_NOTE}`;
const VERIFY_CREATED = `按原昵称和上级没有找到这台新机器人；先到机器人列表核对，或到「操作记录与审批」按操作编号核对，再点「核对无误，解除」。${RELEASE_NOTE}`;
const EXPIRED_CREATE = "已超过 24 小时，不能再重试，请到机器人列表核对，或到「操作记录与审批」按操作编号核对。";
const RETRY = "查不到不等于没执行；按原操作重试用同一个操作编号，不会重复执行。";
const RETRY_BACKFILL = "查不到不等于没执行；按原操作重试用同一个操作编号，不会重复补。";
const READBACK_FAILED = "操作已成功，最新状态暂时读不到。";

// Same-tab route handoff. The request, identifiers and draft stay out of the URL.
let routedReopen: { path: string; request: C7Reopen } | undefined;
export function takeC7RoutedReopen(path: string) {
  if (routedReopen?.path !== path) return;
  const { request } = routedReopen;
  routedReopen = undefined;
  if (isPendingCommandOwnedBy(request.original) && c7CanWrite()) return request;
}

export function useC7PendingItems(scope: C7PendingScope, {
  onReadback = (original, replayed) => readC7CommandData(original, "succeeded", replayed),
  onRejected, onReopen, onReplay, retryBlocked, onRetryRead,
}: PendingOptions = {}) {
  const router = useRouter();
  const { originals, observations } = useC7CommandJournal();
  const matches = (row: C7Original) => {
    if (scope.page === "detail") return row.targets.some((target) => target.userId === scope.userId);
    if (row.origin.page === scope.page) return true;
    if (scope.page === "pending") return row.targets.some((target) => scope.userIds.includes(target.userId));
    return row.kind === "CREATE";
  };
  const visible = new Map<string, C7Original>();
  for (const { original } of observations) if (matches(original)) visible.set(original.commandKey, original);
  for (const original of originals) if (matches(original)) visible.set(original.commandKey, original);
  const items: C7PendingItem[] = [];
  const links: Record<string, string> = {};
  for (const [key, original] of visible) {
    const observation = observations.find((item) => item.original.commandKey === key);
    const base = {
      key, commandKey: key, createdAt: original.createdAt,
      object: scope.page !== "detail" && original.origin.page !== "list" && original.targets.length === 1
        ? `${original.targets[0].nickname} · ${original.object}` : original.object,
    };
    if (c7IsSending(original)) continue;
    if (observation?.state === "querying") {
      items.push({ ...base, state: "querying" });
    } else if (original.review === "failed" || original.review === "retry-rejected") {
      const line = original.kind === "CREATE" ? VERIFY_CREATE
        : original.kind !== "EARNINGS_BACKFILL" ? VERIFY : original.review === "failed" ? VERIFY_BACKFILL : VERIFY_BACKFILL_RETRY;
      items.push({ ...base, state: original.review, line, hideLogs: original.kind === "CREATE" });
    } else if (original.review === "verify-succeeded") {
      items.push({ ...base, state: "succeeded", line: VERIFY_CREATED });
    } else if (original.review === "succeeded" || observation?.state === "succeeded") {
      items.push({
        ...base, state: "succeeded", line: observation?.line ?? (original.review ? READBACK_FAILED : DONE),
        needsReadback: original.review === "succeeded",
      });
    } else if (observation?.state === "rejected") {
      items.push({ ...base, state: "rejected", line: observation.line ?? "", reopenMissing: observation.reopenMissing, backfillSummary: observation.backfillSummary });
      if (observation.detailHref && scope.page !== "detail") links[key] = observation.detailHref;
    } else if (observation?.state === "not-found") {
      if (isRetryExpired(original)) items.push({ ...base, state: "expired", ...(original.kind === "CREATE" ? { line: EXPIRED_CREATE } : {}) });
      else {
        const blocked = retryBlocked ?? c7RetryBlocked(original);
        items.push({
          ...base, state: "not-found", line: c7IsStale(blocked) ? C7_TEXT.retryStale : original.kind === "EARNINGS_BACKFILL" ? RETRY_BACKFILL : RETRY,
          canRetry: c7CanAttemptReplay(original), retryBlocked: blocked,
        });
      }
    } else if (!observation && isRetryExpired(original)) {
      items.push({ ...base, state: "expired", ...(original.kind === "CREATE" ? { line: EXPIRED_CREATE } : {}) });
    } else {
      items.push({ ...base, state: observation?.state ?? "unknown", line: observation ? undefined : original.unknownLine });
    }
  }

  function reopen(request: C7Reopen) {
    const { origin, targets } = request.original;
    const pending = origin.page === "pending" && scope.page !== "pending";
    const detail = origin.page === "detail" && scope.page === "pending" && targets[0];
    if (!pending && !detail) { onReopen?.(request); return; }
    const path = detail ? c7DetailPath(detail.userNo) : C7_PENDING_PATH;
    const tab = origin.tab;
    requestPageDeparture(() => {
      routedReopen = { path, request };
      router.push(tab ? `${path}?tab=${tab}` : path);
    }, "leave");
  }

  function onAction(item: C7PendingItem, action: C7PendingAction) {
    const original = visible.get(item.key);
    if (!original) return;
    switch (action) {
      case "query": void queryC7Command(original, onReadback, onRejected); break;
      case "release": dismissC7Command(original, original.review === "verify-succeeded"); break;
      case "dismiss": dismissC7Command(original, false); break;
      case "readback": void settleC7Readback(original, onReadback); break;
      case "retry-read":
        void Promise.all([onRetryRead?.(), readC7RetryData(original)]);
        break;
      case "verify-release": dismissC7Command(original, true); break;
      case "reconfirm":
        if (c7CanWrite() && item.state === "rejected" && !item.reopenMissing) reopen({ original, mode: "reconfirm" });
        break;
      case "retry":
        if (retryBlocked || c7RetryBlocked(original) || !c7CanAttemptReplay(original)) break;
        if (c7NeedsPasswords(original)) {
          reopen({ original, mode: "retry" });
          break;
        }
        void submitC7Command(original, { retry: original }).then(async (result) => {
          if (result.state !== "succeeded") return;
          onReplay?.(original, result.value, result.commandKey);
          await settleC7Readback(original, onReadback, result.value);
        });
        break;
      case "open-logs":
        if (original.targets[0]) router.push(`${c7DetailPath(original.targets[0].userNo)}?tab=logs`);
        else router.push(C7_LIST_PATH);
        break;
    }
  }

  const refreshRetries = () => Promise.all(items.filter((item) => item.state === "not-found" && item.canRetry)
    .map((item) => readC7RetryData(visible.get(item.key)!)));
  return { items, links, onAction, originals, refreshRetries, locked: scope.page === "detail" && originals.some(matches) };
}
