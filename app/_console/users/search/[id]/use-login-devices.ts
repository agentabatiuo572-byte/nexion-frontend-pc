"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { fetchUserLoginDevices, type UserPage } from "@/lib/admin/user360-client";
import { teamReadFailure } from "@/lib/admin/team-members-client";
import type { UserLoginDevice } from "@/lib/admin/user-presence-contract";

export type LoginDevicesLoadState =
  | { status: "hidden"; forbidden?: boolean }
  | { status: "loading" }
  | { status: "error"; detail: string }
  | { status: "ready"; page: UserPage<UserLoginDevice> };

const PAGE_PARAM = "loginDevicesPage";
const SIZE_PARAM = "loginDevicesPageSize";
export const LOGIN_DEVICE_PAGE_SIZES = [10, 20, 50] as const;

export function loginDevicesPagination(params: Pick<URLSearchParams, "get"> | null) {
  const page = Number(params?.get(PAGE_PARAM));
  const size = LOGIN_DEVICE_PAGE_SIZES.find((value) => String(value) === params?.get(SIZE_PARAM));
  return {
    pageNum: Number.isSafeInteger(page) && page > 0 ? page : 1,
    pageSize: size ?? LOGIN_DEVICE_PAGE_SIZES[0],
  };
}

export function setLoginDevicesPagination(params: URLSearchParams, pageNum: number, pageSize: number) {
  if (pageNum === 1) params.delete(PAGE_PARAM);
  else params.set(PAGE_PARAM, String(pageNum));
  if (pageSize === LOGIN_DEVICE_PAGE_SIZES[0]) params.delete(SIZE_PARAM);
  else params.set(SIZE_PARAM, String(pageSize));
}

export function changeLoginDevicesPage(pageNum: number, pageSize: number) {
  const url = new URL(window.location.href);
  setLoginDevicesPagination(url.searchParams, pageNum, pageSize);
  window.history.replaceState(null, "", url);
}

export function useLoginDevices({ scope, userKey, pageNum, pageSize, reloadTick, onOutOfScope }: {
  scope: string | null;
  userKey: string;
  pageNum: number;
  pageSize: number;
  reloadTick: number;
  onOutOfScope: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    scope: string;
    pageNum: number;
    pageSize: number;
    attempt: number;
    reloadTick: number;
    state: LoginDevicesLoadState;
  } | null>(null);
  const requestKey = scope === null ? null : `${scope}|${pageNum}|${pageSize}|${attempt}|${reloadTick}`;
  const currentRequest = useRef(requestKey);
  currentRequest.current = requestKey;

  const [reading, setReading] = useState(false);
  useLayoutEffect(() => {
    if (scope === null) return;
    setReading(true);
    const controller = new AbortController();
    const active = () => currentRequest.current === requestKey && !controller.signal.aborted;
    const finish = (state: LoginDevicesLoadState) => setResult({ scope, pageNum, pageSize, attempt, reloadTick, state });
    void fetchUserLoginDevices(userKey, { pageNum, pageSize }, controller.signal).then((read) => {
      if (!active()) return;
      if (read.kind !== "ready") {
        finish({ status: "hidden", forbidden: read.kind === "forbidden" });
        return;
      }
      const lastPage = Math.max(1, Math.ceil(read.page.total / read.page.pageSize));
      if (pageNum > lastPage) changeLoginDevicesPage(lastPage, pageSize);
      else finish({ status: "ready", page: read.page });
    }).catch((error: unknown) => {
      if (!active()) return;
      const { kind } = teamReadFailure(error);
      if (kind === "out-of-scope" || kind === "user-missing") onOutOfScope();
      else finish({ status: "error", detail: displayAdminReadError(error) });
    }).finally(() => { if (active()) setReading(false); });
    return () => controller.abort();
  }, [scope, userKey, pageNum, pageSize, attempt, reloadTick, requestKey, onOutOfScope]);

  const previous = result?.scope === scope ? result : null;
  const samePage = previous?.pageNum === pageNum && previous.pageSize === pageSize;
  const refreshing = samePage && (reading || previous.attempt !== attempt || previous.reloadTick !== reloadTick);
  const retrying = refreshing && previous.state.status === "error";
  const priorPage = previous?.state.status === "ready" ? previous.state.page : null;
  const loadingPage = !samePage && priorPage !== null && priorPage.total > 0;
  let state: LoginDevicesLoadState = { status: scope === null ? "hidden" : "loading" };
  if (samePage) state = previous.state;
  else if (loadingPage) state = { status: "ready", page: { ...priorPage, pageNum, pageSize } };
  return { state, retrying, loadingPage, refreshing, retry: () => setAttempt((value) => value + 1) };
}
