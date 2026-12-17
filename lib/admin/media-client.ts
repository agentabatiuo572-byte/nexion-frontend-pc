import type { H4UploadTarget } from "./h4-mutations";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import { isDeterministicRejection, isIdempotencyOutcomeOpen } from "@/lib/admin/outcome-classification";

interface ApiResult<T> {
  code: number;
  message?: string;
  data?: T;
}

export interface UploadedAsset {
  assetId: string;
  objectKey: string;
  bucket?: string | null;
  contentType?: string | null;
  sizeBytes?: number | null;
  previewUrl: string;
  expiresAt?: string | null;
  domain?: string | null;
  usage?: string | null;
}

function sameOriginPreview(asset: UploadedAsset): UploadedAsset {
  return {
    ...asset,
    previewUrl: `/api/admin/media/uploads/${encodeURIComponent(asset.assetId)}/content`,
  };
}

let requestSeq = 0;

function idempotencyKey(prefix: string) {
  requestSeq = (requestSeq + 1) % 1_000_000;
  return `${prefix}-${Date.now()}-${requestSeq}`;
}

async function mediaRequest<T>(path: string, init?: RequestInit & { idempotencyPrefix?: string }) {
  const headers = new Headers(init?.headers);
  if (init?.idempotencyPrefix) {
    headers.set("Idempotency-Key", idempotencyKey(init.idempotencyPrefix));
  }

  const response = await guardedFetch(`/api/admin/media${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  const result = (await response.json().catch(() => null)) as ApiResult<T> | null;

  if (!response.ok || !result || result.code !== 0) {
    throw new Error(formatAdminApiError(result?.message, `MEDIA_REQUEST_FAILED_${response.status}`));
  }

  return result.data as T;
}

export async function uploadAdminMedia(
  file: File,
  options: { domain: string; usage: string; entityType?: string; entityId?: string; operator?: string; uploadTarget?: H4UploadTarget },
) {
  const body = new FormData();
  body.append("file", file);

  const params = new URLSearchParams({
    domain: options.domain,
    usage: options.usage,
  });
  if (options.entityType) {
    params.set("entityType", options.entityType);
  }
  if (options.entityId) {
    params.set("entityId", options.entityId);
  }
  if (options.operator) {
    params.set("operator", options.operator);
  }

  if (options.domain === "growth" && ["promotion-banner", "promotion-evidence"].includes(options.usage)) {
    const { uploadH4Media } = await import("./h4-mutations");
    return sameOriginPreview(await uploadH4Media(file, params, options.uploadTarget));
  }
  return sameOriginPreview(await mediaRequest<UploadedAsset>(`/uploads?${params.toString()}`, {
    method: "POST",
    body,
    idempotencyPrefix: "admin-media-upload",
  }));
}

/** 结果未知时带原号重试（后端按号去重，落地过就返回原凭证）；明确拒绝时换号重传（OP-94、OP-113）。 */
export const d1ReceiptEvidenceKey = () => idempotencyKey("d1-vietqr-receipt-evidence");

export async function uploadD1VietQrReceiptEvidence(file: File, key = d1ReceiptEvidenceKey()) {
  const body = new FormData();
  body.append("file", file);
  const headers = new Headers({
    "Idempotency-Key": key,
  });
  const response = await guardedFetch("/api/admin/finance/vietqr/receipt-evidence", {
    method: "POST",
    body,
    headers,
    cache: "no-store",
  });
  const result = (await response.json().catch(() => null)) as ApiResult<UploadedAsset> | null;
  if (!response.ok || !result || result.code !== 0) {
    // rejected：服务端明确拒绝，没有留下凭证，可以用同一文件换号重传；其余结果未知，只能带原号重试（OP-113、OP-94）。
    throw Object.assign(new Error(formatAdminApiError(
      result?.message,
      `VIETQR_RECEIPT_EVIDENCE_UPLOAD_FAILED_${response.status}`,
    )), { rejected: !!result && response.status !== 408 && response.headers.get("X-Nexion-Upstream-Outcome") !== "unknown"
      && isDeterministicRejection(response.status, result.code) && !isIdempotencyOutcomeOpen(result.message) });
  }
  return result.data as UploadedAsset;
}

export async function refreshAdminMediaPreviewUrl(assetId: string, signal?: AbortSignal) {
  return sameOriginPreview(await mediaRequest<UploadedAsset>(`/uploads/${encodeURIComponent(assetId)}/preview-url`, {
    method: "GET", signal,
  }));
}
