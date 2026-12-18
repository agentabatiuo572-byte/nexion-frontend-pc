import { cookies } from "next/headers";
import { gzip } from "node:zlib";
import { promisify } from "node:util";
import { ADMIN_TOKEN_COOKIE, requirePasswordChangeCleared } from "@/lib/admin/require-password-change-cleared";
import { avatarResponse, takeAvatarSize } from "@/lib/admin/avatar-thumbnail";
import { boundedUpload } from "@/lib/admin/support-image-proxy";
import { avatarProxyRoute, avatarGender, avatarKey, selfAvatarSaveInput } from "@/lib/admin/account-avatar-contract";
import { EXPECTED_ADMIN_ID_HEADER } from "@/lib/admin/support-self-contract";

const BACKEND_BASE_URL = process.env.NEXION_BACKEND_URL || "http://127.0.0.1:8110";
const IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";
const UPSTREAM_TIMEOUT_MS = Math.min(30_000, Math.max(1_000, Number(process.env.NEXION_BACKEND_TIMEOUT_MS) || 10_000));

type RouteContext = {
  params: Promise<{ path?: string[] }>;
};

function jsonError(status: number, message: string, headers?: HeadersInit) {
  return Response.json({ code: status, message, data: null }, { status, headers });
}

function isNonEmpty(value: string | undefined) {
  return !!value && value.trim().length > 0;
}

function isAuditOperationRead(parts: string[]) {
  if (parts.length !== 3 || parts[0] !== "audit" || parts[1] !== "operations") return false;
  const id = parts[2];
  return id === "pending-summary" || (id.length <= 64 && /^WO-[A-Z0-9]+(?:-[A-Z0-9]+)*$/i.test(id));
}

function backendPath(parts: string[]) {
  if (parts[0] === "app-updates") {
    if (parts.length === 1) return "/api/admin/platform/app-updates";
    if (parts.join("/") === "app-updates/android/apk") return "/api/admin/platform/app-updates/android/apk";
    if (parts.length === 3 && ["android", "ios"].includes(parts[1])
      && ["save", "submit", "withdraw", "reject", "approve", "publish", "restore"].includes(parts[2])) {
      return `/api/admin/platform/app-updates/${parts[1]}/${parts[2]}`;
    }
    return null;
  }
  // Avatar methods and the reserved self namespace are handled before generic A1 routes.
  if (parts[0] === "accounts" && (parts[1] === "self" || parts[1] === "avatar-assets" || parts[2] === "avatar")) return null;
  if (parts.length === 2 && parts[0] === "ops-dashboard" && parts[1] === "summary") {
    return "/api/admin/ops-dashboard/summary";
  }
  if (parts.length === 2 && parts[0] === "config" && parts[1] === "overview") {
    return "/api/admin/platform/config/overview";
  }
  if (parts.length === 2 && parts[0] === "config" && parts[1] === "experience") {
    return "/api/admin/platform/config/experience";
  }
  if (parts.length === 2 && parts[0] === "config" && parts[1] === "operating-languages") {
    return "/api/admin/platform/config/operating-languages";
  }
  // R-1: A3 业务时区 (GET for every console; PUT and POST cancel are super-admin only on the backend).
  if (parts.length === 1 && parts[0] === "business-calendar") {
    return "/api/admin/platform/business-calendar";
  }
  if (parts.length === 2 && parts[0] === "business-calendar" && parts[1] === "cancel") {
    return "/api/admin/platform/business-calendar/cancel";
  }
  if (parts.length === 1 && parts[0] === "params-registry") {
    return "/api/admin/platform/params-registry";
  }
  if (parts.length === 1 && parts[0] === "config") {
    return "/api/admin/platform/config";
  }
  if (parts.length === 2 && parts[0] === "flags" && parts[1] === "runtime") {
    return "/api/admin/platform/flags/runtime";
  }
  if (parts.length === 2 && parts[0] === "events" && parts[1] === "overview") {
    return "/api/admin/platform/events/overview";
  }
  // Audited recovery is deliberately a single-event read/command pair. Do not
  // add an outbox collection route: the backend is the authority for DEAD
  // state, original-row identity, and the narrow H3 event-type allowlist.
  if (parts.length === 4 && parts[0] === "events" && parts[1] === "outbox"
      && isNonEmpty(parts[2]) && parts[3] === "redrive-preview") {
    return `/api/admin/platform/events/outbox/${encodeURIComponent(parts[2])}/redrive-preview`;
  }
  if (parts.length === 4 && parts[0] === "events" && parts[1] === "outbox"
      && isNonEmpty(parts[2]) && parts[3] === "redrive") {
    return `/api/admin/platform/events/outbox/${encodeURIComponent(parts[2])}/redrive`;
  }
  if (parts.length === 3 && parts[0] === "events" && parts[1] === "retention-runs" && parts[2] === "latest") {
    return "/api/admin/platform/events/retention-runs/latest";
  }
  if (parts.length === 2 && parts[0] === "events" && parts[1] === "retention-runs") {
    return "/api/admin/platform/events/retention-runs";
  }
  if (parts.length === 3 && parts[0] === "events" && parts[1] === "params" && isNonEmpty(parts[2])) {
    return `/api/admin/platform/events/params/${encodeURIComponent(parts[2])}`;
  }
  if (parts.length === 3 && parts[0] === "events" && parts[1] === "schema-registrations" && parts[2] === "properties") {
    return "/api/admin/platform/events/schema-registrations/properties";
  }
  if (parts.length === 3 && parts[0] === "events" && parts[1] === "schema-registrations" && isNonEmpty(parts[2])) {
    return `/api/admin/platform/events/schema-registrations/${encodeURIComponent(parts[2])}`;
  }
  if (parts.length === 2 && parts[0] === "events" && (parts[1] === "schema-registrations" || parts[1] === "domain-extension-batches")) {
    return `/api/admin/platform/events/${parts[1]}`;
  }
  if (parts.length === 4 && parts[0] === "events" && parts[1] === "schema-registrations"
      && isNonEmpty(parts[2]) && parts[3] === "lifecycle") {
    return `/api/admin/platform/events/schema-registrations/${encodeURIComponent(parts[2])}/lifecycle`;
  }
  if (parts.length === 2 && parts[0] === "accounts" && parts[1] === "overview") {
    return "/api/admin/platform/accounts/overview";
  }
  if (parts.length === 1 && parts[0] === "accounts") {
    return "/api/admin/platform/accounts";
  }
  if (parts.length === 2 && parts[0] === "accounts" && isNonEmpty(parts[1])) {
    return `/api/admin/platform/accounts/${encodeURIComponent(parts[1])}`;
  }
  if (parts.length === 3 && parts[0] === "accounts" && isNonEmpty(parts[1]) && (parts[2] === "role" || parts[2] === "status" || parts[2] === "alias")) {
    return `/api/admin/platform/accounts/${encodeURIComponent(parts[1])}/${parts[2]}`;
  }
  if (parts.length === 3 && parts[0] === "accounts" && isNonEmpty(parts[1]) && parts[2] === "profile") {
    return `/api/admin/platform/accounts/${encodeURIComponent(parts[1])}/profile`;
  }
  if (parts.length === 3 && parts[0] === "accounts" && isNonEmpty(parts[1]) && parts[2] === "reset-2fa") {
    return `/api/admin/platform/accounts/${encodeURIComponent(parts[1])}/reset-2fa`;
  }
  if (parts.length === 4 && parts[0] === "accounts" && isNonEmpty(parts[1]) && parts[2] === "password" && parts[3] === "reset") {
    return `/api/admin/platform/accounts/${encodeURIComponent(parts[1])}/password/reset`;
  }
  if (parts.length === 4 && parts[0] === "accounts" && isNonEmpty(parts[1]) && parts[2] === "sessions" && parts[3] === "revoke") {
    return `/api/admin/platform/accounts/${encodeURIComponent(parts[1])}/sessions/revoke`;
  }
  if (parts.length === 5
      && parts[0] === "accounts"
      && isNonEmpty(parts[1])
      && parts[2] === "sessions"
      && isNonEmpty(parts[3])
      && parts[4] === "revoke") {
    return `/api/admin/platform/accounts/${encodeURIComponent(parts[1])}/sessions/${encodeURIComponent(parts[3])}/revoke`;
  }
  if (parts.length === 3 && parts[0] === "accounts" && parts[1] === "security-baselines" && isNonEmpty(parts[2])) {
    return `/api/admin/platform/accounts/security-baselines/${encodeURIComponent(parts[2])}`;
  }
  if (parts.length === 4 && parts[0] === "rbac" && parts[1] === "actions" && isNonEmpty(parts[2]) && parts[3] === "grants") {
    return `/api/admin/platform/rbac/actions/${encodeURIComponent(parts[2])}/grants`;
  }
  if (parts.length === 2 && parts[0] === "rbac" && parts[1] === "actions") {
    return "/api/admin/platform/rbac/actions";
  }
  if (parts.length >= 1 && parts[0] === "audit") {
    if (isAuditOperationRead(parts)) {
      return `/api/admin/platform/audit/operations/${encodeURIComponent(parts[2])}`;
    }
    if (parts.length === 4 && parts[1] === "operations" && parts[2] === "proposals" && parts[3] === "by-idempotency-key") {
      return "/api/admin/platform/audit/operations/proposals/by-idempotency-key";
    }
    // 🔴 `retention-preview` 必须在列(zentao #201):A2 客户端请求
    //    /api/admin/platform/audit/retention-preview,白名单漏掉它时代理回
    //    PLATFORM_ROUTE_NOT_FOUND,页面把「自己漏放行」显示成「清理范围读取失败」
    //    并永久禁用清理按钮。服务端该端点早已存在(OpsAuditController#retentionPreview)。
    if (parts.length === 2 && ["overview", "logs", "exports", "reason-policy", "retention-runs", "retention-preview"].includes(parts[1])) {
      return `/api/admin/platform/audit/${parts[1]}`;
    }
    if (parts.length === 3 && parts[1] === "retention-runs" && parts[2] === "latest") {
      return "/api/admin/platform/audit/retention-runs/latest";
    }
    if (parts.length === 2 && parts[1] === "operations") {
      return "/api/admin/platform/audit/operations";
    }
    if (parts.length === 4 && parts[1] === "logs" && parts[2] === "trace" && isNonEmpty(parts[3])) {
      return `/api/admin/platform/audit/logs/trace/${encodeURIComponent(parts[3])}`;
    }
    if (parts.length === 4 && parts[1] === "operations" && isNonEmpty(parts[2])
        && (parts[3] === "approve" || parts[3] === "reject" || parts[3] === "withdraw")) {
      return `/api/admin/platform/audit/operations/${encodeURIComponent(parts[2])}/${parts[3]}`;
    }
    if (parts.length === 3 && parts[1] === "mechanism-params" && isNonEmpty(parts[2])) {
      return `/api/admin/platform/audit/mechanism-params/${encodeURIComponent(parts[2])}`;
    }
    if (parts.length === 3 && parts[1] === "stats" && ["summary", "actions", "services", "users"].includes(parts[2])) {
      return `/api/admin/platform/audit/stats/${parts[2]}`;
    }
  }
  if (parts.length === 2 && parts[0] === "roles" && parts[1] === "overview") {
    return "/api/admin/platform/roles/overview";
  }
  if (parts.length === 1 && parts[0] === "roles") {
    return "/api/admin/platform/roles";
  }
  if (parts.length === 2 && parts[0] === "roles" && isNonEmpty(parts[1])) {
    return `/api/admin/platform/roles/${encodeURIComponent(parts[1])}`;
  }
  if (parts.length === 3 && parts[0] === "roles" && isNonEmpty(parts[1]) && parts[2] === "grants") {
    return `/api/admin/platform/roles/${encodeURIComponent(parts[1])}/grants`;
  }
  if (parts.length === 2 && parts[0] === "menus" && parts[1] === "overview") {
    return "/api/admin/platform/menus/overview";
  }
  if (parts.length === 1 && parts[0] === "menus") {
    return "/api/admin/platform/menus";
  }
  if (parts.length === 2 && parts[0] === "menus" && isNonEmpty(parts[1])) {
    return `/api/admin/platform/menus/${encodeURIComponent(parts[1])}`;
  }
  if (parts.length === 1 && parts[0] === "permissions") {
    return "/api/admin/platform/permissions";
  }
  if (parts.length === 2 && parts[0] === "permissions" && isNonEmpty(parts[1])) {
    return `/api/admin/platform/permissions/${encodeURIComponent(parts[1])}`;
  }
  return null;
}

async function proxy(request: Request, context: RouteContext) {
  const { path = [] } = await context.params;
  if (isAuditOperationRead(path) && request.method !== "GET") return jsonError(405, "METHOD_NOT_ALLOWED");
  if (path[0] === "app-updates" && request.method !== (path.length === 1 ? "GET" : "POST")) return jsonError(405, "METHOD_NOT_ALLOWED");
  if (path.join("/") === "audit/operations/proposals/by-idempotency-key" && request.method !== "GET") return jsonError(405, "METHOD_NOT_ALLOWED");
  if (path.join("/") === "config/operating-languages" && request.method !== "GET") return jsonError(405, "METHOD_NOT_ALLOWED");
  const diagnostics = path.length === 2 && path[0] === "events" && ["outbox-diagnostics", "outbox-dead-letters"].includes(path[1]);
  if (diagnostics && request.method !== "GET") return jsonError(405, "METHOD_NOT_ALLOWED");
  const avatarRoute = avatarProxyRoute(path, request.method);
  const targetPath = diagnostics ? `/api/admin/platform/events/${path[1]}` : avatarRoute?.targetPath ?? backendPath(path);

  if (!targetPath) {
    return jsonError(404, "PLATFORM_ROUTE_NOT_FOUND");
  }

  const passwordChangeBlocked = requirePasswordChangeCleared(await cookies());
  if (passwordChangeBlocked) return passwordChangeBlocked;
  const token = (await cookies()).get(ADMIN_TOKEN_COOKIE)?.value;
  if (!token) {
    return jsonError(401, "ADMIN_AUTH_REQUIRED");
  }

  const sourceUrl = new URL(request.url);
  const size = avatarRoute?.read ? takeAvatarSize(sourceUrl) : undefined;
  if (size === null || (avatarRoute && sourceUrl.search)) return jsonError(422, "AVATAR_COMMAND_INVALID");
  const targetUrl = `${BACKEND_BASE_URL}${targetPath}${sourceUrl.search}`;
  const headers = new Headers({
    Authorization: `Bearer ${token}`,
  });
  const contentType = request.headers.get("Content-Type");
  const idempotencyKey = request.headers.get(IDEMPOTENCY_KEY_HEADER);
  if (contentType) {
    headers.set("Content-Type", contentType);
  }
  if (idempotencyKey) {
    headers.set(IDEMPOTENCY_KEY_HEADER, idempotencyKey);
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  if (avatarRoute && hasBody) {
    try { avatarKey(idempotencyKey ?? ""); } catch { return jsonError(422, "AVATAR_COMMAND_INVALID"); }
  }
  if (avatarRoute?.self && (hasBody || request.method === "GET" && path.join("/") === "accounts/self/avatar")) {
    const expectedAdminId = request.headers.get(EXPECTED_ADMIN_ID_HEADER);
    if (expectedAdminId) headers.set(EXPECTED_ADMIN_ID_HEADER, expectedAdminId);
  }
  const apkUpload = path.join("/") === "app-updates/android/apk";
  if (apkUpload && (!contentType?.toLowerCase().startsWith("multipart/form-data;") || sourceUrl.search)) {
    return jsonError(415, "请选择 APK 文件");
  }
  const avatarUpload = avatarRoute?.upload === true;
  const avatarRead = avatarRoute?.read === true;
  const maxBytes = process.env.NEXION_SUPPORT_ATTACHMENT_PROXY_MAX_BYTES === undefined ? 32 * 1024 * 1024 : Number(process.env.NEXION_SUPPORT_ATTACHMENT_PROXY_MAX_BYTES);
  if ((avatarUpload || avatarRead) && (!Number.isSafeInteger(maxBytes) || maxBytes <= 0)) return jsonError(503, "PLATFORM_AVATAR_LIMIT_UNCONFIGURED");
  let rawBody: string | ArrayBuffer | undefined;
  try {
    if (apkUpload) {
      const body = await boundedUpload(request, 65 * 1024 * 1024);
      if (body === null) return jsonError(413, "APK 须小于等于 64 MB");
      rawBody = body;
    } else if (avatarUpload) {
      const body = await boundedUpload(request, maxBytes);
      if (body === null) return jsonError(413, "PLATFORM_AVATAR_TOO_LARGE");
      rawBody = body;
    } else {
      rawBody = hasBody ? await request.text() : undefined;
      if (avatarRoute && hasBody) {
        try {
          avatarKey(idempotencyKey ?? "");
          if (request.method === "POST" && path.at(-1) === "default") {
            const input = JSON.parse(rawBody as string);
            if (!input || Object.keys(input).length !== 2 || !Object.keys(input).every(key => ["avatarGender", "clientUploadId"].includes(key))) throw new Error();
            avatarGender(input.avatarGender); avatarKey(input.clientUploadId);
          } else if (avatarRoute.self && request.method === "PATCH") selfAvatarSaveInput(JSON.parse(rawBody as string));
          else if (request.method === "DELETE" && rawBody?.trim()) throw new Error();
        } catch { return jsonError(422, "AVATAR_COMMAND_INVALID"); }
      }
    }
  } catch { return jsonError(503, "PLATFORM_AVATAR_UPLOAD_INTERRUPTED"); }
  try {
    request.signal.throwIfAborted();
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      // Node fetch assigns text/plain to an empty string body.  Preserve an absent
      // command as absent so Spring can apply its required=false/validation path.
      body: rawBody ? rawBody : undefined,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(apkUpload ? 60_000 : UPSTREAM_TIMEOUT_MS)]),
    });
    if (upstream.status >= 300 && upstream.status < 400) return jsonError(502, "PLATFORM_BACKEND_REDIRECT_BLOCKED");
    if (avatarRead) {
      if (!upstream.ok) return jsonError(upstream.status, "PLATFORM_AVATAR_READ_FAILED");
      const mime = upstream.headers.get("Content-Type")?.split(";")[0].toLowerCase();
      if (!mime || !["image/jpeg", "image/png"].includes(mime)) return jsonError(502, "PLATFORM_AVATAR_TYPE_INVALID");
      const body = await boundedUpload(upstream, maxBytes);
      if (!body || !body.byteLength) return jsonError(502, "PLATFORM_AVATAR_CONTENT_INVALID");
      return avatarResponse(body, mime, upstream.status, size);
    }
    const responseHeaders = new Headers({
      "Content-Type": upstream.headers.get("Content-Type") || "application/json",
      "Cache-Control": "no-store",
    });
    // 回抄上游的「结果未知」标记(finance / risk / users / janus 四个 proxy 同款)。
    // 不回抄时,后端用「200 或 4xx + 该头」表达未知的场景在客户端恒判成确定性失败 → 弃命令号
    // → 重试铸新号 → 同一笔资金动作两张待确认票。A2 全域(E 28 处 + H8 结算 + i3/i4/k1/k2)走这条 proxy。
    const upstreamOutcome = upstream.headers.get("X-Nexion-Upstream-Outcome");
    if (upstreamOutcome) {
      responseHeaders.set("X-Nexion-Upstream-Outcome", upstreamOutcome);
    }
    const contentDisposition = upstream.headers.get("Content-Disposition");
    const contentLength = upstream.headers.get("Content-Length");
    if (contentDisposition) {
      responseHeaders.set("Content-Disposition", contentDisposition);
    }
    if (contentLength) {
      responseHeaders.set("Content-Length", contentLength);
    }
    const exportMasking = upstream.headers.get("X-Export-Masking");
    if (path.join("/") === "audit/exports" && exportMasking) {
      responseHeaders.set("X-Export-Masking", exportMasking);
    }
    if (request.method === "GET" && path.join("/") === "audit/overview" && upstream.status === 200) {
      responseHeaders.set("Vary", "Accept-Encoding");
      // fetch decodes the upstream body; its encoded length no longer applies.
      if (upstream.headers.has("Content-Encoding")) responseHeaders.delete("Content-Length");
      const encodings = (request.headers.get("Accept-Encoding") ?? "").toLowerCase().split(",").map(item => item.trim());
      const gzipOffer = encodings.find(item => /^gzip(?:\s*;|$)/.test(item)) ?? encodings.find(item => /^\*(?:\s*;|$)/.test(item));
      if (gzipOffer && !/;\s*q\s*=\s*0(?:\.0*)?\s*$/.test(gzipOffer)) {
        // Preserve the original JSON bytes, including high-precision monetary values.
        const compressed = await promisify(gzip)(new Uint8Array(await upstream.arrayBuffer()), { level: 1 });
        responseHeaders.delete("Content-Length");
        responseHeaders.set("Content-Encoding", "gzip");
        return new Response(new Uint8Array(compressed), { headers: responseHeaders });
      }
    }
    return new Response(await upstream.arrayBuffer(), {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return jsonError(503, timedOut ? "PLATFORM_BACKEND_TIMEOUT" : "PLATFORM_BACKEND_UNAVAILABLE",
      hasBody ? { "X-Nexion-Upstream-Outcome": "unknown" } : undefined);
  }
}

export async function GET(request: Request, context: RouteContext) {
  return proxy(request, context);
}

export async function POST(request: Request, context: RouteContext) {
  return proxy(request, context);
}

export async function PUT(request: Request, context: RouteContext) {
  return proxy(request, context);
}

export async function PATCH(request: Request, context: RouteContext) {
  return proxy(request, context);
}

export async function DELETE(request: Request, context: RouteContext) {
  return proxy(request, context);
}
