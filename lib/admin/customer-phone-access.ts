"use client";

import { useEffect } from "react";
import { create } from "zustand";
import { adminAuthActivityAllowed, adminAuthLifecycleEpoch } from "@/lib/admin/auth-lifecycle";
import { isAdminAuthFailure, resetAdminSession } from "@/lib/admin/auth-session";
import { displayAdminReadError, guardedFetch } from "@/lib/admin/error-messages";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { CUSTOMER_PHONE_LISTS, type CustomerPhoneAccess, type CustomerPhoneList } from "./customer-phone";

const listKeys = new Set<string>(CUSTOMER_PHONE_LISTS);
function isListKey(value: unknown): value is CustomerPhoneList {
  return typeof value === "string" && listKeys.has(value);
}

const sessionExpired = { status: "session-expired" } as const;

export async function fetchCustomerPhoneAccess(): Promise<CustomerPhoneAccess> {
  const epoch = adminAuthLifecycleEpoch();
  try {
    const response = await guardedFetch("/api/admin/customer-phone/access", { cache: "no-store" });
    if (epoch !== adminAuthLifecycleEpoch()) return sessionExpired;
    if (response.status === 404) return { status: "unavailable" };

    const result = await response.json().catch(() => null) as {
      code?: unknown; message?: unknown; data?: { full?: unknown; search?: unknown };
    } | null;
    if (epoch !== adminAuthLifecycleEpoch()) return sessionExpired;
    const reasonCode = typeof result?.code === "string" ? result.code
      : typeof result?.message === "string" ? result.message : undefined;
    if (response.status === 403 && reasonCode === "ADMIN_RBAC_RULE_MISSING") return { status: "unavailable" };
    if (isAdminAuthFailure(response.status, reasonCode)
        || (response.status === 403 && reasonCode === "ADMIN_PASSWORD_CHANGE_REQUIRED")) {
      resetAdminSession();
      return sessionExpired;
    }
    if (!response.ok) throw new Error(reasonCode ?? "CUSTOMER_PHONE_ACCESS_BACKEND_UNAVAILABLE");

    const { full, search } = result?.data ?? {};
    if (result?.code !== 0 || typeof full !== "boolean" || !Array.isArray(search) || !search.every(isListKey)) {
      throw new Error("CUSTOMER_PHONE_ACCESS_RESPONSE_INVALID");
    }
    return { status: "ready", full, search: new Set(search) };
  } catch (error) {
    if (epoch !== adminAuthLifecycleEpoch() || !adminAuthActivityAllowed()) return sessionExpired;
    return { status: "failed", error: displayAdminReadError(error) };
  }
}

type AccessRead = { epoch: number; access: CustomerPhoneAccess | null };
const useAccessRead = create<{ read: AccessRead | null }>(() => ({ read: null }));

function activeEpoch(state: ReturnType<typeof useAdminAuth.getState>) {
  return state.isAuthenticated && !state.logoutPending && !state.logoutUnknown && adminAuthActivityAllowed()
    ? state.authEpoch : null;
}

useAdminAuth.subscribe((state) => {
  const { read } = useAccessRead.getState();
  if (read && read.epoch !== activeEpoch(state)) useAccessRead.setState({ read: null });
});

function readAccess(epoch: number, retry = false) {
  if (activeEpoch(useAdminAuth.getState()) !== epoch) return;
  const current = useAccessRead.getState().read;
  if (current?.epoch === epoch && (!retry || current.access?.status !== "failed")) return;

  const pending = { epoch, access: null };
  useAccessRead.setState({ read: pending });
  void fetchCustomerPhoneAccess().then((access) => {
    if (useAccessRead.getState().read === pending && activeEpoch(useAdminAuth.getState()) === epoch) {
      useAccessRead.setState({ read: { epoch, access } });
    }
  });
}

/** All opted-in pages share one read per authenticated session and its explicit retry. */
export function useCustomerPhoneAccess(enabled = true) {
  const epoch = useAdminAuth(activeEpoch);
  const read = useAccessRead((state) => state.read);
  useEffect(() => {
    if (enabled && epoch !== null) readAccess(epoch);
  }, [enabled, epoch]);

  const access = enabled && epoch !== null && read?.epoch === epoch ? read.access : null;
  return { access, epoch, retry: () => { if (enabled && epoch !== null) readAccess(epoch, true); } };
}
