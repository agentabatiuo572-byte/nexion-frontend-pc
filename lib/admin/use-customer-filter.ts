"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useCustomerPhoneAccess } from "./customer-phone-access";
import {
  CUSTOMER_CODE_FILTER_NOT_RETAINED, CUSTOMER_FILTER_ACCESS_UNREAD, CUSTOMER_FILTER_NOT_RETAINED, CUSTOMER_FILTER_URL_MARKER, CUSTOMER_PHONE_ACCESS_UNREAD,
  customerFilterLostFromUrl, customerFilterMode, customerFilterUrlValue, customerPhoneUnavailableReason,
  isPhoneKeyword, parseCustomerFilter, type CustomerListQuery, type CustomerPhoneList,
} from "./customer-phone";

type Applied = { value: string; epoch: number | null; phone: boolean; restored?: boolean };

export function useCustomerFilter(list: CustomerPhoneList, urlKey = "customer", enabled = true, legacyCode?: string) {
  const urlValue = useSearchParams()?.get(urlKey);
  const { access, epoch } = useCustomerPhoneAccess(enabled);
  const mode = customerFilterMode(access, list);
  const [applied, setApplied] = useState<Applied>(() => ({
    value: legacyCode ?? customerFilterUrlValue(urlValue ?? "") ?? "",
    epoch, phone: false, restored: true,
  }));
  const [draft, setDraft] = useState(applied.value);
  const [lostOnEntry] = useState(() => !legacyCode && customerFilterLostFromUrl(urlValue));
  const [notice, setNotice] = useState(lostOnEntry ? CUSTOMER_FILTER_NOT_RETAINED : "");
  const [draftRefused, setDraftRefused] = useState(false);
  const [requiresSubmit, setRequiresSubmit] = useState(false);

  const sessionChanged = !!applied.value && !applied.restored && applied.epoch !== epoch;
  const phoneLost = applied.phone && mode !== "phone-or-user-code";
  // A numeric ID applied in ID-only mode would become an ID/phone union.
  const searchChanged = !applied.phone && mode === "phone-or-user-code" && isPhoneKeyword(applied.value);
  const result = parseCustomerFilter(applied.value, access, list);
  const waitingForAccess = applied.restored && !!applied.value && !access && mode === "none";
  const invalid = !waitingForAccess && (sessionChanged || phoneLost || searchChanged || !result.ok);
  const invalidReason = result.ok ? undefined : result.reason;
  const userId = result.ok ? result.params.userId : undefined;
  const customer = result.ok ? result.params.customer : undefined;
  const params = useMemo<CustomerListQuery | null>(() =>
    waitingForAccess || invalid || requiresSubmit || access?.status === "session-expired" ? null : { userId, customer },
  [waitingForAccess, invalid, requiresSubmit, access?.status === "session-expired", userId, customer]);

  useEffect(() => {
    if (!invalid || !enabled) return;
    setApplied({ value: "", phone: false, epoch });
    setDraft("");
    setDraftRefused(false);
    setRequiresSubmit(!applied.restored);
    setNotice(sessionChanged || searchChanged ? (applied.phone ? CUSTOMER_FILTER_NOT_RETAINED : CUSTOMER_CODE_FILTER_NOT_RETAINED)
      : phoneLost ? customerPhoneUnavailableReason(access) : invalidReason ?? "");
  }, [invalid, enabled, epoch, applied.restored, applied.phone, sessionChanged, phoneLost, searchChanged, access, invalidReason]);

  const value = invalid ? "" : applied.value;
  const safeValue = value ? customerFilterUrlValue(value) ?? CUSTOMER_FILTER_URL_MARKER : "";
  useEffect(() => {
    if (!enabled) return;
    const url = new URL(window.location.href);
    if (safeValue) url.searchParams.set(urlKey, safeValue);
    else url.searchParams.delete(urlKey);
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [enabled, safeValue, urlKey]);

  function validate() {
    const value = draft.trim();
    const parsed = parseCustomerFilter(value, access, list);
    if (!parsed.ok) {
      setDraftRefused(true);
      return null;
    }
    return { value, phone: mode === "phone-or-user-code" && isPhoneKeyword(value), params: parsed.params };
  }

  function apply(next: NonNullable<ReturnType<typeof validate>>) {
    setApplied({ value: next.value, phone: next.phone, epoch });
    setRequiresSubmit(false);
    setDraftRefused(false);
    setNotice("");
  }

  function clear() {
    setDraft("");
    apply({ value: "", phone: false, params: {} });
  }

  const draftResult = draftRefused ? parseCustomerFilter(draft, access, list) : null;
  const refusal = draftResult && !draftResult.ok ? draftResult.reason : undefined;
  return {
    access, mode, draft, value, params, lostOnEntry, changed: draft.trim() !== value || requiresSubmit,
    notice: refusal || notice || (access?.status === "failed" ? (mode === "none" ? CUSTOMER_FILTER_ACCESS_UNREAD : CUSTOMER_PHONE_ACCESS_UNREAD) : ""),
    refused: !!refusal,
    setDraft: (value: string) => {
      setDraft(value);
      setDraftRefused(false);
    },
    validate, apply, clear,
  };
}

export function customerFilterChip(filter: ReturnType<typeof useCustomerFilter>, onRemove?: () => void) {
  return filter.value ? [{
    key: "customer",
    label: `${filter.mode === "phone-or-user-code" ? "手机号 / 用户编码" : "用户编码"}：${filter.value}`,
    onRemove: () => { filter.clear(); onRemove?.(); },
  }] : [];
}
