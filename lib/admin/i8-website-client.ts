"use client";

import { guardedFetch, UNMAPPED_ADMIN_ERROR_TEXT } from "@/lib/admin/error-messages";

export const WEBSITE_LOCALES = ["en", "vi", "zh", "es", "pt", "fr", "de", "ja", "ko"] as const;
export type WebsiteLocale = (typeof WEBSITE_LOCALES)[number];

export interface WebsiteMilestone {
  date: string;
  title: string;
  desc: string;
}

export interface WebsiteBrandHistoryLocale {
  eyebrow: string;
  title: string;
  body: string;
  milestones: WebsiteMilestone[];
}

export interface WebsiteSkuLocaleOverride {
  tagline?: string;
  stdImageUrl?: string;
  wideImageUrl?: string;
}

export interface WebsiteSkuOverride {
  visible?: boolean;
  multiplierDisplay?: string;
  i18n?: Record<string, WebsiteSkuLocaleOverride>;
}

export interface WebsiteFaqItem {
  q: string;
  a: string;
}

export interface WebsiteDynamicConfig {
  enabledLocales: string[];
  clock: {
    enabled: boolean;
    timeZone: string;
    label: string;
    format: "12h" | "24h";
  };
  stats: {
    syncDevicesFromH9: boolean;
    syncJobsFromH9: boolean;
    activeDevices: number;
    activeJobs: number;
    nodes: number;
    countries: string;
    uptime: number;
    asOf: string;
  };
  skuOverrides: Record<string, WebsiteSkuOverride>;
  brandHistory: {
    enabled: boolean;
    placement: string;
    i18n: Record<string, WebsiteBrandHistoryLocale>;
  };
  announcement: {
    enabled: boolean;
    href?: string;
    i18n: Record<string, string>;
  };
  faqs: {
    i18n: Record<string, WebsiteFaqItem[]>;
  };
  seo: {
    contactEmail: string;
  };
}

export interface WebsiteSyncedSku {
  skuId: string;
  name: string;
  priceUsd: number;
  hashRate: string;
  status: string;
}

export interface WebsiteRevision {
  version: number;
  summary: string;
  actor: string;
  updatedAt: string;
}

export interface WebsiteOverviewResponse {
  version: number;
  updatedAt: string;
  updatedBy: string;
  supportedLocales: string[];
  synced: {
    e1ActiveSkus: WebsiteSyncedSku[];
    e1OffShelfCount: number;
    a3Downloads: Record<string, { url: string; enabled: boolean }>;
    h9Stats: { activeDevices?: number; activeJobs?: number };
    i5LegalStatus: string;
    j2GeoStatus: string;
  };
  config: WebsiteDynamicConfig;
  revisions: WebsiteRevision[];
}

export interface WebsiteUploadedImage {
  assetId: string;
  objectKey: string;
  contentType: string;
  sizeBytes: number;
  previewUrl: string;
  publicUrl: string;
}

interface ApiEnvelope<T> {
  code: number;
  message?: string;
  data: T;
}

async function parseJson<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (!response.ok || !payload || payload.code !== 0) {
    throw new Error(payload?.message || UNMAPPED_ADMIN_ERROR_TEXT);
  }
  return payload.data;
}

export async function fetchWebsiteOverview(): Promise<WebsiteOverviewResponse> {
  const res = await guardedFetch("/api/admin/content/website/overview", {
    method: "GET",
    cache: "no-store",
  });
  return parseJson<WebsiteOverviewResponse>(res);
}

export async function saveWebsiteConfig(
  config: WebsiteDynamicConfig,
  reason: string,
): Promise<WebsiteOverviewResponse> {
  const res = await guardedFetch("/api/admin/content/website/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ config, reason }),
  });
  return parseJson<WebsiteOverviewResponse>(res);
}

export async function rollbackWebsiteConfig(
  targetVersion: number,
  reason: string,
): Promise<WebsiteOverviewResponse> {
  const res = await guardedFetch("/api/admin/content/website/rollback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetVersion, reason }),
  });
  return parseJson<WebsiteOverviewResponse>(res);
}

export async function uploadWebsiteSkuImage(
  file: File,
  skuId: string,
  locale: string,
  slot: "std" | "wide",
): Promise<WebsiteUploadedImage> {
  const form = new FormData();
  form.append("file", file);
  const qs = new URLSearchParams({ skuId, locale, slot });
  const res = await guardedFetch(`/api/admin/content/website/media?${qs.toString()}`, {
    method: "POST",
    headers: { "Idempotency-Key": `i8-sku-${skuId}-${locale}-${slot}-${Date.now()}` },
    body: form,
  });
  return parseJson<WebsiteUploadedImage>(res);
}
