"use client";

import { parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { guardedFetch, UNMAPPED_ADMIN_ERROR_TEXT } from "@/lib/admin/error-messages";
import { isDeterministicRejection, isIdempotencyOutcomeOpen, OutcomeUnknownError } from "./outcome-classification";
import { createPendingMutationStore, ORIGINAL_UNKNOWN_TEXT, type PendingMutationRecord } from "./pending-mutation-store";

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
  snapshot?: WebsiteDynamicConfig;
  actor: string;
  actorIdentity?: AdminIdentity | null;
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

type WebsiteMutation =
  | { kind: "publish"; version: number; config: WebsiteDynamicConfig; reason: string }
  | { kind: "rollback"; version: number; targetVersion: number; reason: string }
  | { kind: "upload"; skuId: string; locale: WebsiteLocale; slot: "std" | "wide"; name: string; size: number; type: string; sha256: string };

export type WebsiteCommand = PendingMutationRecord & { operation: WebsiteMutation };
const commands = createPendingMutationStore<WebsiteCommand>({
  storageKey: "nexion-i8-commands-v1", retainExpiredRecords: true,
  isValidRecord: ({ operation }) => operation?.kind === "upload" || operation?.kind === "publish" || operation?.kind === "rollback",
});
export const pendingWebsiteCommands = () => commands.list();

export function hasWebsiteConfig(config?: WebsiteDynamicConfig): config is WebsiteDynamicConfig {
  return !!config?.clock && !!config.stats && Array.isArray(config.enabledLocales) && !!config.skuOverrides
    && !!config.brandHistory && !!config.announcement && !!config.faqs && !!config.seo;
}

function isOverview(data: WebsiteOverviewResponse) {
  if (!(Number.isSafeInteger(data?.version) && data.version > 0 && Array.isArray(data.revisions)
    && Array.isArray(data.synced?.e1ActiveSkus) && !!data.synced.h9Stats && hasWebsiteConfig(data.config))) return false;
  try {
    for (const revision of data.revisions) revision.actorIdentity = parseAdminIdentity(revision.actorIdentity);
    return true;
  } catch { return false; }
}

/** 写前落盘；只有可读的拒绝或有效成功回包才能结清。上传只存文件指纹，不重发二进制。 */
async function writeWebsite<T>(operation: WebsiteMutation, path: string, init: RequestInit, valid: (data: T) => boolean): Promise<T> {
  const fingerprint = operation.kind === "upload" ? `${operation.skuId}:${operation.locale}:${operation.slot}` : "config";
  if (commands.get("config") || commands.get(fingerprint) || operation.kind !== "upload" && commands.list().length) throw new Error(ORIGINAL_UNKNOWN_TEXT);
  const commandKey = `i8-${crypto.randomUUID()}`;
  commands.remember(fingerprint, commandKey, { operation });
  if (!commands.isDurablyStored(fingerprint, commandKey)) {
    commands.forget(fingerprint, commandKey);
    throw new Error("I8_COMMAND_STORAGE_UNAVAILABLE");
  }
  const response = await guardedFetch(path, {
    ...init, headers: { ...init.headers, "Idempotency-Key": commandKey }, signal: AbortSignal.timeout(45_000),
  }).catch(() => { throw new OutcomeUnknownError(ORIGINAL_UNKNOWN_TEXT); });
  const payload: ApiEnvelope<T> | null = await response.json().catch(() => null);
  if (!payload || typeof payload.code !== "number" || response.status >= 500 || response.status === 408
    || payload.code >= 500 && payload.code < 600 || payload.code === 408
    || response.headers.get("X-Nexion-Upstream-Outcome")?.toLowerCase() === "unknown" || isIdempotencyOutcomeOpen(payload.message)) {
    throw new OutcomeUnknownError(ORIGINAL_UNKNOWN_TEXT);
  }
  if (isDeterministicRejection(response.status, payload.code)) {
    commands.forget(fingerprint, commandKey);
    throw new Error(payload.message || UNMAPPED_ADMIN_ERROR_TEXT);
  }
  if (!response.ok || payload.code !== 0 || !valid(payload.data)) throw new OutcomeUnknownError(ORIGINAL_UNKNOWN_TEXT);
  commands.forget(fingerprint, commandKey);
  return payload.data;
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
  const data = await parseJson<WebsiteOverviewResponse>(res);
  if (!isOverview(data)) throw new Error("I8_RESPONSE_INVALID");
  return data;
}

export async function saveWebsiteConfig(
  version: number,
  config: WebsiteDynamicConfig,
  reason: string,
): Promise<WebsiteOverviewResponse> {
  return writeWebsite<WebsiteOverviewResponse>({ kind: "publish", version, config, reason }, "/api/admin/content/website/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ config, reason }),
  }, data => isOverview(data) && data.version > version);
}

export async function rollbackWebsiteConfig(
  version: number,
  targetVersion: number,
  reason: string,
): Promise<WebsiteOverviewResponse> {
  return writeWebsite<WebsiteOverviewResponse>({ kind: "rollback", version, targetVersion, reason }, "/api/admin/content/website/rollback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetVersion, reason }),
  }, data => isOverview(data) && data.version > version);
}

export async function uploadWebsiteSkuImage(
  file: File,
  skuId: string,
  locale: WebsiteLocale,
  slot: "std" | "wide",
): Promise<WebsiteUploadedImage> {
  const form = new FormData();
  form.append("file", file);
  const qs = new URLSearchParams({ skuId, locale, slot });
  const bytes = await file.arrayBuffer().catch(() => { throw new Error("UPLOAD_READ_FAILED"); });
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const sha256 = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  return writeWebsite<WebsiteUploadedImage>({ kind: "upload", skuId, locale, slot, name: file.name, type: file.type, size: file.size, sha256 },
    `/api/admin/content/website/media?${qs.toString()}`, { method: "POST", body: form },
    data => !!data?.objectKey && data.publicUrl === `/api/content/website/media?objectKey=${data.objectKey}` && data.sizeBytes === file.size);
}

/** 上传审计有原命令号。发布和回滚只有版本，没有命令号，不能从现状推断原操作成功。 */
export async function queryWebsiteUpload(record: WebsiteCommand) {
  const op = record.operation;
  if (op.kind !== "upload" || commands.get(record.fingerprint) !== record.commandKey) return;
  const resourceId = `${op.skuId}_${op.locale}_${op.slot}`;
  const query = new URLSearchParams({ action: "ADMIN_MEDIA_UPLOADED", resourceType: "website_sku", resourceId, limit: "500" });
  const res = await guardedFetch(`/api/admin/platform/audit/logs?${query}`, { cache: "no-store", signal: AbortSignal.timeout(12_000) });
  const rows = await parseJson<Array<{ action: string; resourceType: string; resourceId: string; result: string; detailJson: string }>>(res);
  if (!Array.isArray(rows)) throw new Error("I8_RESPONSE_INVALID");
  for (const row of rows) {
    if (row?.action !== "ADMIN_MEDIA_UPLOADED" || row.resourceType !== "website_sku" || row.resourceId !== resourceId || row.result !== "SUCCESS") continue;
    let detail: { idempotencyKey?: unknown; sizeBytes?: unknown; usage?: unknown; domain?: unknown } | null;
    try { detail = JSON.parse(row.detailJson); } catch { continue; }
    if (detail?.idempotencyKey !== record.commandKey || detail.sizeBytes !== op.size || detail.domain !== "content" || detail.usage !== "website-sku-image") continue;
    // AuditLogSanitizer 遮蔽了 objectKey。只能确认上传，不把审计字段当成可发布的图片地址。
    commands.forget(record.fingerprint, record.commandKey);
    return true;
  }
}
