"use client";

import { outcomeStaysUnknown } from "@/lib/admin/outcome-classification";
import { useCallback, useEffect, useRef, useState } from "react";
import { isAdminAuthFailure, resetAdminSession } from "@/lib/admin/auth-session";
import { displayAdminReadError, formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import { assertB3Dashboard } from "@/lib/admin/b34-overview-contract";
import { fileNameFromContentDisposition } from "@/lib/admin/download-filename";

interface ApiResult<T> {
  code: number;
  message?: string;
  data?: T;
}

export type B3Filters = { cohort: string; phase: string; ref: string };
export const SMALL_SAMPLE_LABEL = "样本过小";

export interface B3Stage {
  key: "register" | "purchase" | "repurchase" | "withdraw";
  stage: string;
  event: string;
  suppressed?: true;
  distinctUsers: number | null;
  previousUsers: number | null;
  cvrFromPrev: number | null;
  momDelta: number | null;
  lifecycleLabel: string;
  kpiTarget: string | null;
  color: string;
  source: string;
}

export interface B3AuxMetrics {
  suppressed?: true;
  suppressedMetrics?: string[];
  storeViewRate: number | null;
  storeViewNumerator: number | null;
  storeViewDenominator: number | null;
  purchaseFromStoreRate: number | null;
  purchaseFromStoreNumerator: number | null;
  purchaseFromStoreDenominator: number | null;
  day0AccessRate: number | null;
  day0Numerator: number | null;
  day0Denominator: number | null;
  day0Target: number;
  day0WindowSeconds: number;
  day7Retention: number | null;
  day7Numerator: number | null;
  day7Denominator: number | null;
  day7Target: number;
  day7Mature: boolean;
}

export interface B3TrendPoint {
  cohort: string;
  suppressed?: true;
  distinctUsers: number | null;
  cvrFromPrev: number | null;
}

export interface B3DailyFirstPurchasePoint {
  date: string;
  suppressed?: true;
  registeredUsers: number | null;
  firstPurchaseUsers: number | null;
  conversionPct: number | null;
}

export interface B3PurchaseChannel {
  channel: string;
  suppressed?: true;
  firstPurchaseUsers: number | null;
  sharePct: number | null;
}

export interface B3Dashboard {
  available: boolean;
  reason?: string;
  message?: string;
  generatedAt: string;
  filters: B3Filters;
  filterOptions: { cohorts: string[]; phases: string[]; refs: string[] };
  stages: B3Stage[];
  auxMetrics: B3AuxMetrics;
  trend: B3TrendPoint[];
  dailyFirstPurchaseTargetPct: number;
  dailyFirstPurchase: B3DailyFirstPurchasePoint[];
  purchaseChannels: B3PurchaseChannel[];
  savedViews: Array<Record<string, unknown>>;
  crossDomainLinks: Array<{ label: string; href: string }>;
  sources: string[];
  sourceStatement: string;
}

export class B3OutcomeUnknownError extends Error {
  constructor(public readonly commandKey: string) {
    super("视图保存结果未知，可能已经生效。请先刷新核对；按原操作重试不会重复保存。");
    this.name = "B3OutcomeUnknownError";
  }
}

function idempotencyKey(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function query(filters: B3Filters, extra?: Record<string, string>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, ...extra })) {
    if (value && value !== "ALL") params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

async function json<T>(response: Response, fallback: string, commandKey?: string): Promise<T> {
  const result = (await response.json().catch(() => null)) as ApiResult<T> | null;
  if (!response.ok || !result || result.code !== 0 || result.data == null) {
    if (isAdminAuthFailure(response.status, result?.message)) resetAdminSession();
    // unknown 头只是增强信号,不再是唯一保险丝:5xx / 响应不可读同样归结果未知
    // (统一口径见 outcome-classification.ts)。
    if (commandKey && (response.headers.get("X-Nexion-Upstream-Outcome")?.toLowerCase() === "unknown"
      || outcomeStaysUnknown(response.status, result?.code))) {
      throw new B3OutcomeUnknownError(commandKey);
    }
    throw Object.assign(new Error(formatAdminApiError(result?.message, fallback)), {
      httpStatus: response.status,
      apiCode: result?.code,
      reasonCode: result?.message,
    });
  }
  return result.data;
}

/** 带命令号的写请求:传输层失败必须归「结果未知」,不能让裸 TypeError 冒到页面被当确定失败。 */
async function writeFetch(url: string, init: RequestInit, commandKey: string) {
  try {
    return await guardedFetch(url, init);
  } catch {
    throw new B3OutcomeUnknownError(commandKey);
  }
}

export async function readB3Dashboard(response: Response): Promise<B3Dashboard> {
  const data = await json<unknown>(response, "B3_FUNNEL_LOAD_FAILED");
  assertB3Dashboard(data);
  return data as unknown as B3Dashboard;
}

export async function fetchB3Dashboard(filters: B3Filters, stage = "purchase", signal?: AbortSignal): Promise<B3Dashboard> {
  return readB3Dashboard(await guardedFetch(`/api/admin/funnel${query(filters, { stage })}`, { cache: "no-store", signal }));
}

export async function saveB3View(
  name: string,
  filters: B3Filters,
  granularity = "WEEK",
  comparison = "PREVIOUS",
  commandKey = idempotencyKey("b3-view"),
) {
  const response = await writeFetch("/api/admin/funnel/view", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": commandKey },
    body: JSON.stringify({ name, ...filters, granularity, comparison }),
    cache: "no-store",
  }, commandKey);
  return json<{ saved: Record<string, unknown>; replayed: boolean }>(
    response,
    "B3_VIEW_SAVE_FAILED",
    commandKey,
  );
}

export async function exportB3Cohort(filters: B3Filters) {
  const response = await guardedFetch(`/api/admin/funnel/export${query(filters)}`, { cache: "no-store" });
  const contentType = response.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
  if (!response.ok || contentType !== "text/csv" || response.headers.get("X-Nexion-Upstream-Outcome")?.toLowerCase() === "unknown") {
    const result = (await response.json().catch(() => null)) as ApiResult<unknown> | null;
    if (isAdminAuthFailure(result?.code === 401 ? 401 : response.status, result?.message)) resetAdminSession();
    throw new Error(formatAdminApiError(result?.message, "B3_EXPORT_FAILED"));
  }
  const blob = await response.blob();
  return { blob, fileName: fileNameFromContentDisposition(response.headers.get("Content-Disposition"), "b3-funnel.csv") };
}

export function useB3Funnel(filters: B3Filters, stage: string, enabled = true) {
  const key = query(filters, { stage });
  const [read, setRead] = useState<{ key: string; data: B3Dashboard | null; loading: boolean; error: string | null }>();
  const [filterOptions, setFilterOptions] = useState<B3Dashboard["filterOptions"]>();
  const request = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    if (!enabled) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setRead(previous => ({ key, data: previous?.key === key ? previous.data : null, loading: true, error: null }));
    try {
      const data = await fetchB3Dashboard(filters, stage, controller.signal);
      if (controller.signal.aborted) return;
      setRead({ key, data, loading: false, error: null });
      setFilterOptions(data.filterOptions);
    } catch (value) {
      if (controller.signal.aborted) return;
      setRead({ key, data: null, loading: false, error: displayAdminReadError(value) });
    }
  }, [filters.cohort, filters.phase, filters.ref, stage, enabled, key]);

  useEffect(() => {
    void reload();
    return () => request.current?.abort();
  }, [reload]);

  // 筛选变化后的第一帧就停止使用旧结果，选项仍可用于继续切换。
  const current = enabled && read?.key === key ? read : undefined;
  return { data: current?.data ?? null, loading: current?.loading ?? true, error: current?.error ?? null, filterOptions, reload };
}
