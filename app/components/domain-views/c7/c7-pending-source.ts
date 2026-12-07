"use client";

import { useRouter } from "next/navigation";
import { isRetryExpired } from "@/lib/admin/pending-mutation-store";
import {
  c7CanReplay, c7CanWrite, c7IsSending, c7NeedsPasswords, dismissC7Command, noteC7ReplaySuccess, queryC7Command,
  submitC7Command, useC7CommandJournal, type C7Original, type C7Reopen,
} from "./c7-command";
import type { C7PendingAction, C7PendingItem } from "./c7-pending-bar";
import { c7DetailPath, C7_LIST_PATH } from "./c7-text";

export type C7PendingScope = { page: "list" } | { page: "pending" } | { page: "detail"; userId: number };

type PendingOptions = {
  onReadback?: Parameters<typeof queryC7Command>[1];
  onRejected?: Parameters<typeof queryC7Command>[2];
  onReopen?: (request: C7Reopen) => void;
  onReplay?: (original: C7Original, value: unknown, key: string) => void;
};

const DONE = "原操作已成功。";
const VERIFY = "先到「操作记录」按操作编号核对，再点「核实后解除」。解除不发请求，不进操作记录。";
const RETRY = "查不到不等于没执行；按原操作重试用同一个操作编号。";

export function useC7PendingItems(scope: C7PendingScope, { onReadback, onRejected, onReopen, onReplay }: PendingOptions = {}) {
  const router = useRouter();
  const { originals, observations } = useC7CommandJournal();
  const matches = (row: C7Original) => scope.page === "detail"
    ? row.targets.some((target) => target.userId === scope.userId)
    : row.origin.page === scope.page || (scope.page === "list" && row.kind === "CREATE");
  const visible = new Map<string, C7Original>();
  for (const { original } of observations) if (matches(original)) visible.set(original.commandKey, original);
  for (const original of originals) if (matches(original)) visible.set(original.commandKey, original);
  const items: C7PendingItem[] = [];
  for (const [key, original] of visible) {
    const observation = observations.find((item) => item.original.commandKey === key);
    const base = {
      key, commandKey: key, createdAt: original.createdAt,
      object: scope.page !== "detail" && original.origin.page !== "list" && original.targets.length === 1
        ? `${original.targets[0].nickname} · ${original.object}` : original.object,
    };
    if (c7IsSending(original)) continue;
    if (original.review === "failed" || original.review === "retry-rejected") {
      items.push({ ...base, state: original.review, line: VERIFY });
    } else if (original.review === "succeeded" || observation?.state === "succeeded") {
      items.push({ ...base, state: "succeeded", line: observation?.line ?? DONE });
    } else if (observation?.state === "rejected") {
      items.push({ ...base, state: "rejected", line: observation.line ?? "" });
    } else if (observation?.state === "not-found") {
      if (isRetryExpired(original)) items.push({ ...base, state: "expired" });
      else items.push({ ...base, state: "not-found", line: RETRY, canRetry: c7CanReplay(original) });
    } else {
      items.push({ ...base, state: observation?.state ?? "unknown", line: observation ? undefined : original.unknownLine });
    }
  }

  function onAction(item: C7PendingItem, action: C7PendingAction) {
    const original = visible.get(item.key);
    if (!original) return;
    switch (action) {
      case "query": void queryC7Command(original, onReadback, onRejected); break;
      case "release":
        if (original.review === "succeeded") {
          void Promise.resolve(onReadback?.(original)).then((refreshed) => noteC7ReplaySuccess(original, refreshed));
        }
        else dismissC7Command(original, false);
        break;
      case "verify-release": dismissC7Command(original, true); break;
      case "reconfirm":
        if (c7CanWrite() && item.state === "rejected") onReopen?.({ original, mode: "reconfirm" });
        break;
      case "retry":
        if (!c7CanReplay(original)) break;
        if (c7NeedsPasswords(original)) {
          onReopen?.({ original, mode: "retry" });
          break;
        }
        void submitC7Command(original, { retry: original }).then(async (result) => {
          if (result.state !== "succeeded") return;
          onReplay?.(original, result.value, result.commandKey);
          const refreshed = await onReadback?.(original);
          noteC7ReplaySuccess(original, refreshed);
        });
        break;
      case "open-logs":
        if (original.targets[0]) router.push(`${c7DetailPath(original.targets[0].userNo)}?tab=logs`);
        else router.push(C7_LIST_PATH);
        break;
    }
  }

  return { items, onAction, originals, locked: scope.page === "detail" && originals.some(matches) };
}
