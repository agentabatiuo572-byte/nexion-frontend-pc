import { useEffectEvent, useLayoutEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { supportEnhancements } from "@/lib/admin/m-support-enhancements";
import { GIFT_CLAIMS_PAGE_SIZE, readGiftPage, setGiftPage } from "@/lib/admin/m-support-gift-codes";
import type { M3GiftAttemptsState, M3GiftClaimsState } from "./m3-gift-codes";

function writePage(customerId: string, page: number) {
  const url = new URL(window.location.href);
  const before = url.href;
  setGiftPage(url.searchParams, customerId, page);
  if (before !== url.href) window.history.replaceState(null, "", url);
}

function readFailure(cause: unknown) {
  return supportContractReadError(cause) ?? displayAdminReadError(cause);
}

export function useM3GiftCodes({
  customerId, authorization, requestStamp, isRobot, isCurrent, onDenied,
}: {
  customerId: string;
  authorization: string | null;
  requestStamp: string;
  isRobot: boolean;
  isCurrent: () => boolean;
  onDenied: (cause: unknown) => boolean;
}) {
  const params = useSearchParams();
  const [query, setQuery] = useState<{ owner: string; page: number } | null>(null);
  const [claims, setClaims] = useState<M3GiftClaimsState>({ status: "loading" });
  const [attempts, setAttempts] = useState<M3GiftAttemptsState>({ status: "loading" });
  const [claimsRetry, retryClaims] = useState(0);
  const [attemptsRetry, retryAttempts] = useState(0);
  const page = query?.owner === authorization ? query.page : undefined;

  // 网址只恢复同一客户的页码，不打开抽屉。机器人没有兑换或失败记录。
  useLayoutEffect(() => {
    if (!page || isRobot) {
      setClaims(isRobot
        ? { status: "ready", data: { records: [], total: 0, page: 1, pageSize: GIFT_CLAIMS_PAGE_SIZE } }
        : { status: "loading" });
      setAttempts(isRobot
        ? { status: "ready", data: { records: [], lockedUntil: null } }
        : { status: "loading" });
    }
    if (!authorization) { setQuery(null); return; }
    const saved = readGiftPage(params);
    const initial = !isRobot && saved?.customerId === customerId ? saved.page : 1;
    setQuery({ owner: authorization, page: initial });
    writePage(customerId, initial);
    const path = window.location.pathname;
    // A tab switch commits its address after the old layout cleanup.
    return () => queueMicrotask(() => {
      if (path === location.pathname && readGiftPage(new URLSearchParams(location.search))?.customerId === customerId) writePage(customerId, 1);
    });
  }, [authorization, customerId, isRobot]);

  function changePage(next: number) {
    if (!authorization || !Number.isSafeInteger(next) || next < 1) return;
    writePage(customerId, next);
    setQuery({ owner: authorization, page: next });
  }

  const handleDenial = useEffectEvent((cause: unknown) => !isCurrent() || onDenied(cause));

  // 各路独立取消。快照重读保留最近一次成功结果，翻页只留下已知总数。
  useLayoutEffect(() => {
    if (isRobot || !page || !isCurrent()) return;
    const controller = new AbortController();
    const { signal } = controller;
    setClaims(previous => {
      // 没有旧数据时，读取失败后的重试留着失败卡片，只把重试按钮置为忙。
      if (!previous.data) return previous.status === "error" ? { ...previous, refreshing: true } : { status: "loading" };
      if (previous.paging || previous.data.page !== page) {
        return { status: "ready", data: { ...previous.data, records: [], page }, paging: true };
      }
      return { ...previous, refreshing: true };
    });
    supportEnhancements.giftCodes(customerId, page, signal).then(data => {
      if (signal.aborted || !isCurrent()) return;
      const last = Math.max(1, Math.ceil(data.total / data.pageSize));
      if (page > last) { changePage(last); return; }
      setClaims({ status: "ready", data });
    }).catch(cause => {
      if (signal.aborted || handleDenial(cause)) return;
      const error = readFailure(cause);
      setClaims(previous => previous.data?.evaluatedAt && !previous.paging
        ? { status: "ready", data: previous.data, error } : { status: "error", error });
    });
    return () => controller.abort();
  }, [customerId, requestStamp, isRobot, page, claimsRetry]);

  const ready = Boolean(page) && !isRobot;
  useLayoutEffect(() => {
    if (!ready || !isCurrent()) return;
    const controller = new AbortController();
    const { signal } = controller;
    setAttempts(previous => previous.data || previous.status === "error" ? { ...previous, refreshing: true } : { status: "loading" });
    supportEnhancements.giftCodeAttempts(customerId, signal).then(data => {
      if (!signal.aborted && isCurrent()) setAttempts({ status: "ready", data });
    }).catch(cause => {
      if (signal.aborted || handleDenial(cause)) return;
      const error = readFailure(cause);
      setAttempts(previous => previous.data?.evaluatedAt
        ? { status: "ready", data: previous.data, error } : { status: "error", error });
    });
    return () => controller.abort();
  }, [customerId, requestStamp, ready, attemptsRetry]);

  if (!page) return null;
  const onRetryClaims = () => retryClaims(n => n + 1);
  const onRetryAttempts = () => retryAttempts(n => n + 1);
  return {
    claims, attempts, onClaimsPageChange: changePage, onRetryClaims, onRetryAttempts,
  };
}
