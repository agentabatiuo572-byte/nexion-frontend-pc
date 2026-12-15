import { useEffectEvent, useLayoutEffect, useState } from "react";
import { displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { isSupportFundDenial, isSupportSessionExpired, supportCustomerNotFound } from "@/lib/admin/m-support-client";
import { supportEnhancements } from "@/lib/admin/m-support-enhancements";
import { GIFT_CLAIMS_PAGE_SIZE } from "@/lib/admin/m-support-gift-codes";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import type { M3GiftAttemptsState, M3GiftClaimsState } from "./m3-gift-codes";

function writePage(page: number) {
  const url = new URL(window.location.href);
  const before = url.href;
  if (page === 1) {
    if (!url.searchParams.has("giftPage") && !url.searchParams.has("giftPageSize")) return;
    url.searchParams.delete("giftPage");
    url.searchParams.delete("giftPageSize");
  } else {
    url.searchParams.set("giftPage", String(page));
    url.searchParams.set("giftPageSize", String(GIFT_CLAIMS_PAGE_SIZE));
  }
  if (before !== url.href) window.history.replaceState(null, "", url);
}

function readFailure(cause: unknown) {
  return supportContractReadError(cause) ?? displayAdminReadError(cause);
}

export function useM3GiftCodes({
  customerId, authorization, requestStamp, isCurrent, onDenied,
}: {
  customerId: string;
  authorization: string | null;
  requestStamp: string;
  isCurrent: () => boolean;
  onDenied: (cause: unknown) => void;
}) {
  const [query, setQuery] = useState<{ owner: string; page: number } | null>(null);
  const [claims, setClaims] = useState<M3GiftClaimsState>({ status: "loading" });
  const [attempts, setAttempts] = useState<M3GiftAttemptsState>({ status: "loading" });
  const [claimsRetry, retryClaims] = useState(0);
  const [attemptsRetry, retryAttempts] = useState(0);
  const page = query?.owner === authorization ? query.page : undefined;

  // 旧资料卸载先撤销自己的分页参数，下一位客户不能继承。浏览器重载可从网址恢复。
  useLayoutEffect(() => {
    setClaims({ status: "loading" });
    setAttempts({ status: "loading" });
    if (!authorization) { setQuery(null); return; }
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("giftPage") ?? "";
    const initial = /^[1-9]\d*$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : 1;
    setQuery({ owner: authorization, page: initial });
    writePage(initial);
    const path = window.location.pathname;
    return () => { if (path === window.location.pathname) writePage(1); };
  }, [authorization]);

  function changePage(next: number) {
    if (!authorization || !Number.isSafeInteger(next) || next < 1) return;
    writePage(next);
    setQuery({ owner: authorization, page: next });
  }

  const handleDenial = useEffectEvent((cause: unknown) => {
    if (!isCurrent() || isSupportSessionExpired(cause)) return true;
    // 同资金读取，只接受精确范围 404 或 403，缺路由是本路读取失败。
    if (!isSupportFundDenial(cause)) return false;
    onDenied(cause);
    if (!supportCustomerNotFound(cause)) announcePermissionDenied({ silent: true });
    return true;
  });

  // 各路独立取消。快照重读保留最近一次成功结果，翻页只留下已知总数。
  useLayoutEffect(() => {
    if (!page || !isCurrent()) return;
    const controller = new AbortController();
    const { signal } = controller;
    setClaims(previous => {
      if (!previous.data) return { status: "loading" };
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
  }, [customerId, requestStamp, page, claimsRetry]);

  const ready = Boolean(page);
  useLayoutEffect(() => {
    if (!ready || !isCurrent()) return;
    const controller = new AbortController();
    const { signal } = controller;
    setAttempts(previous => previous.data ? { ...previous, refreshing: true } : { status: "loading" });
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

  if (!ready) return null;
  const onRetryClaims = () => retryClaims(n => n + 1);
  const onRetryAttempts = () => retryAttempts(n => n + 1);
  return {
    claims, attempts, onClaimsPageChange: changePage, onRetryClaims, onRetryAttempts,
    onRefresh: () => { onRetryClaims(); onRetryAttempts(); },
  };
}
