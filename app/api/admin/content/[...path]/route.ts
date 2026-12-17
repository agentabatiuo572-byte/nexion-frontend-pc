import { cookies } from "next/headers";
import { gzip } from "node:zlib";
import { promisify } from "node:util";
import { ADMIN_TOKEN_COOKIE, requirePasswordChangeCleared } from "@/lib/admin/require-password-change-cleared";
import { avatarResponse, takeAvatarSize } from "@/lib/admin/avatar-thumbnail";
import { boundedUpload } from "@/lib/admin/support-image-proxy";
import { paymentPasswordSupportRoute } from "@/lib/admin/payment-password-routes";
import { EXPECTED_ADMIN_ID_HEADER } from "@/lib/admin/support-self-contract";

const BACKEND_BASE_URL = process.env.NEXION_BACKEND_URL || "http://127.0.0.1:8110";
const IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";
const gzipJson = promisify(gzip);
const DEFAULT_UPLOAD_TRANSPORT_MAX_BYTES = 32 * 1024 * 1024;
// 20 MB 的 PDF 加上表单字段与 multipart 边界。
const TRUST_DOCUMENT_UPLOAD_MAX_BYTES = 21 * 1024 * 1024;

type RouteContext = {
  params: Promise<{ path?: string[] }>;
};

function jsonError(status: number, message: string) {
  return Response.json({ code: status, message, data: null }, { status });
}

function isSafePart(value: string | undefined) {
  return !!value && value.trim().length > 0 && !value.includes("..") && !value.includes("/") && !value.includes("\\");
}

function backendPath(parts: string[]) {
  if (!parts.length) return null;
  const allowedHeads = new Set([
    "conversations",
    "tickets",
    "knowledge",
    "session-templates",
    "support-agents",
    "support-workbench",
    "templates",
    "nova",
    "copy-ab",
    "campaigns",
    "trust-disclosure",
    "i18n-learning",
    "how-it-works",
    "privacy-policy",
    "trust-documents",
    "website",
    "important-notices",
  ]);
  if (!allowedHeads.has(parts[0])) return null;
  if (parts.some((part) => !isSafePart(part))) return null;
  return `/api/admin/content/${parts.map((part) => encodeURIComponent(part)).join("/")}`;
}

async function proxy(request: Request, context: RouteContext) {
  const { path = [] } = await context.params;
  // These are real I2 resource keys, not retired sandbox endpoints. Keep every other path guard.
  const novaResourceKey = path[0] === "nova" && ["channels", "templates"].includes(path[1])
    && (path.length === 3 || path.length === 4 && path[3] === "status") && /^[A-Za-z0-9_-]{2,64}$/.test(path[2]);
  // I6's registered message/course identifiers may contain these substrings. Only the identifier segment is exempt.
  const i6ResourceKey = path[0] === "i18n-learning" && (path[1] === "messages"
    && /^[a-zA-Z0-9_.-]+$/.test(path[2] ?? "")
    && (path.length === 3 || path.length === 4 && ["draft", "publish", "versions"].includes(path[3])
      || path.length === 6 && path[3] === "versions" && /^v[1-9][0-9]{0,8}$/i.test(path[4]) && path[5] === "rollback")
    || path[1] === "courses" && /^[a-z0-9][a-z0-9-]{2,80}$/.test(path[2] ?? "")
    && (path.length === 3 || path.length === 4 && ["draft", "publish", "archive", "reward", "versions"].includes(path[3])
      || path.length === 5 && path[3] === "versions" && (/^v[1-9][0-9]{0,8}$/i.test(path[4]) || request.method === "GET" && path[4] === "next")
      || path.length === 6 && path[3] === "versions" && /^v[1-9][0-9]{0,8}$/i.test(path[4]) && ["publish", "rollback"].includes(path[5])));
  if (path.some((part, index) => !((novaResourceKey || i6ResourceKey) && index === 2)
    && (part.toLowerCase().includes("acceptance") || part.toLowerCase().includes("sandbox")))) {
    return jsonError(410, "SANDBOX_RETIRED");
  }
  const targetPath = backendPath(path);
  if (!targetPath) return jsonError(404, "CONTENT_ROUTE_NOT_FOUND");
  // bcf0125b: the existing trust-disclosure whitelist includes this I4 read.
  // Authorization remains the backend's content_i4_read check, using the session token below.
  if (path.length === 2 && path[0] === "trust-disclosure" && path[1] === "published-snapshot" && request.method !== "GET") {
    return jsonError(405, "METHOD_NOT_ALLOWED");
  }
  if (path[0] === "support-workbench" && path[1] === "customers" && path[3] === "payment-password") {
    const payment = paymentPasswordSupportRoute(path);
    if (!payment) return jsonError(404, "CONTENT_ROUTE_NOT_FOUND");
    if (!payment.methods.includes(request.method)) return jsonError(405, "METHOD_NOT_ALLOWED");
  }
  // 信任中心资料文件上传：PDF 上限 20 MB，用自己的上限与错误码，不借用客服附件的配置。
  const documentUpload = request.method === "POST" && path.length === 2 && path[0] === "trust-documents";
  const websiteMediaUpload = request.method === "POST" && path.length === 2 && path[0] === "website" && path[1] === "media";
  const attachmentUpload = request.method === "POST"
    && (path.length === 2 && path[0] === "conversations" && path[1] === "attachments"
      || path.length === 3 && path[0] === "support-workbench" && path[1] === "bulk" && path[2] === "attachments"
      || documentUpload
      || websiteMediaUpload);
  // 信任中心资料文件（PDF）预览：二进制原样转发，不能按文本读。
  const performanceFile = request.method === "GET" && path.length === 4 && path[0] === "support-workbench"
    && path[1] === "performance-exports" && /^[1-9]\d*$/.test(path[2]) && path[3] === "file";
  const documentContent = request.method === "GET" && path.length === 3 && path[0] === "trust-documents" && path[2] === "file";
  const publicLeaderboardAvatar = request.method === "GET" && path.length === 4 && path[0] === "support-workbench"
    && path[1] === "leaderboard" && /^[1-9]\d*$/.test(path[2]) && path[3] === "avatar";
  const avatarContent = request.method === "GET" && (path.length === 3 && path[0] === "support-agents" && path[2] === "avatar"
    || path.length === 4 && path[0] === "support-workbench" && path[1] === "customers" && path[3] === "avatar"
    || publicLeaderboardAvatar);
  const websiteMediaRead = request.method === "GET" && path.length === 2 && path[0] === "website" && path[1] === "media";
  const attachmentContent = request.method === "GET"
    && (path.length === 4 && path[0] === "conversations" && path[1] === "attachments" && path[3] === "content"
      || avatarContent
      || websiteMediaRead);

  const passwordChangeBlocked = requirePasswordChangeCleared(await cookies());
  if (passwordChangeBlocked) return passwordChangeBlocked;
  const token = (await cookies()).get(ADMIN_TOKEN_COOKIE)?.value;
  if (!token) return jsonError(401, "ADMIN_AUTH_REQUIRED");

  const sourceUrl = new URL(request.url);
  const size = avatarContent ? takeAvatarSize(sourceUrl) : undefined;
  if (size === null) return jsonError(422, "AVATAR_COMMAND_INVALID");
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  const contentType = request.headers.get("Content-Type");
  const idempotencyKey = request.headers.get(IDEMPOTENCY_KEY_HEADER);
  if (contentType) headers.set("Content-Type", contentType);
  if (idempotencyKey) headers.set(IDEMPOTENCY_KEY_HEADER, idempotencyKey);
  if ((request.method === "GET" || request.method === "POST") && path.join("/") === "support-agents/self/invite-code") {
    const expectedAdminId = request.headers.get(EXPECTED_ADMIN_ID_HEADER);
    if (expectedAdminId) headers.set(EXPECTED_ADMIN_ID_HEADER, expectedAdminId);
  }
  if (performanceFile) {
    const downloadToken = request.headers.get("X-Download-Token");
    if (downloadToken) headers.set("X-Download-Token", downloadToken);
  }
  if (attachmentContent) {
    const range = request.headers.get("Range");
    if (range) headers.set("Range", range);
  }

  let uploadBody: ArrayBuffer | undefined;
  if (attachmentUpload) {
    // Transport safety ceiling; the backend attachment policy is the product limit.
    const maxBytes = documentUpload ? TRUST_DOCUMENT_UPLOAD_MAX_BYTES
      : process.env.NEXION_SUPPORT_ATTACHMENT_PROXY_MAX_BYTES === undefined
        ? DEFAULT_UPLOAD_TRANSPORT_MAX_BYTES : Number(process.env.NEXION_SUPPORT_ATTACHMENT_PROXY_MAX_BYTES);
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) return jsonError(503, "CONTENT_ATTACHMENT_LIMIT_UNCONFIGURED");
    const tooLarge = documentUpload ? "TRUST_DOCUMENT_TOO_LARGE" : "CONTENT_ATTACHMENT_TOO_LARGE";
    const declaredSize = Number(request.headers.get("Content-Length"));
    if (Number.isFinite(declaredSize) && declaredSize > maxBytes) return jsonError(413, tooLarge);
    const read = await boundedUpload(request, maxBytes).catch(() => undefined);
    if (read === undefined) return jsonError(503, documentUpload ? "TRUST_DOCUMENT_UPLOAD_INTERRUPTED" : "CONTENT_ATTACHMENT_UPLOAD_INTERRUPTED");
    if (!read) return jsonError(413, tooLarge);
    uploadBody = read;
  }

  try {
    request.signal.throwIfAborted();
    const started = performance.now();
    const upstream = await fetch(`${BACKEND_BASE_URL}${targetPath}${sourceUrl.search}`, {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD"
        ? undefined : attachmentUpload ? uploadBody : await request.text(),
      cache: "no-store",
      redirect: "manual",
      // PDF 预览的计时覆盖整个下载过程，给到 120 秒，避免慢网络下大文件被截断。
      signal: documentContent ? AbortSignal.any([request.signal, AbortSignal.timeout(120_000)])
        : attachmentContent || attachmentUpload ? AbortSignal.any([request.signal, AbortSignal.timeout(45_000)]) : request.signal,
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return jsonError(502, "CONTENT_BACKEND_REDIRECT_BLOCKED");
    }
    const upstreamType = upstream.headers.get("Content-Type") || "application/json";
    if (!attachmentContent && upstreamType.includes("text/event-stream") && upstream.body) {
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          "Content-Type": upstreamType,
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }
    if (performanceFile) {
      const responseHeaders = new Headers({ "Content-Type": upstreamType, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      const disposition = upstream.headers.get("Content-Disposition");
      if (disposition) responseHeaders.set("Content-Disposition", disposition);
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    }
    if (documentContent) {
      if (!upstream.ok) {
        const failure = await upstream.json().catch(() => null) as { message?: unknown } | null;
        const code = typeof failure?.message === "string" && /^[A-Z][A-Z0-9_]{2,80}$/.test(failure.message) ? failure.message : "TRUST_DOCUMENT_READ_FAILED";
        return jsonError(upstream.status, code);
      }
      if (!upstream.body || upstreamType.split(";")[0].toLowerCase() !== "application/pdf") return jsonError(502, "TRUST_DOCUMENT_TYPE_INVALID");
      const responseHeaders = new Headers({ "Content-Type": "application/pdf", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      const disposition = upstream.headers.get("Content-Disposition");
      if (disposition) responseHeaders.set("Content-Disposition", disposition);
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    }
    if (publicLeaderboardAvatar && (!upstream.ok || upstreamType.split(";")[0].toLowerCase() === "application/json")) {
      // M6 needs the actual permission, environment or version verdict, including
      // method-security failures carried by an HTTP 200 JSON envelope.
      return new Response(await upstream.text(), {
        status: upstream.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    if (attachmentContent) {
      if (!upstream.ok) return jsonError(upstream.status, "CONTENT_ATTACHMENT_READ_FAILED");
      if (!upstream.body) return jsonError(502, "CONTENT_ATTACHMENT_EMPTY");
      if (!["image/jpeg", "image/png", "image/webp"].includes(upstreamType.split(";")[0].toLowerCase())) {
        return jsonError(502, "CONTENT_ATTACHMENT_TYPE_INVALID");
      }
      if (avatarContent) {
        const limit = Number(process.env.NEXION_SUPPORT_ATTACHMENT_PROXY_MAX_BYTES ?? DEFAULT_UPLOAD_TRANSPORT_MAX_BYTES);
        if (!Number.isSafeInteger(limit) || limit <= 0) return jsonError(503, "CONTENT_ATTACHMENT_LIMIT_UNCONFIGURED");
        if (!(path[0]==="support-workbench" && !publicLeaderboardAvatar?["image/jpeg","image/png","image/webp"]:["image/jpeg","image/png"]).includes(upstreamType.split(";")[0].toLowerCase())) return jsonError(502, "CONTENT_ATTACHMENT_TYPE_INVALID");
        const bytes = await boundedUpload(upstream, limit);
        if (!bytes || !bytes.byteLength) return jsonError(502, "CONTENT_ATTACHMENT_EMPTY");
        return avatarResponse(bytes, upstreamType, upstream.status, size);
      }
      const reader = upstream.body.getReader();
      let first = await reader.read();
      while (!first.done && first.value.byteLength === 0) first = await reader.read();
      if (first.done) return jsonError(502, "CONTENT_ATTACHMENT_EMPTY");
      const imageBody = new ReadableStream<Uint8Array>({
        start(controller) { controller.enqueue(first.value); },
        async pull(controller) {
          try {
            const chunk = await reader.read();
            if (chunk.done) controller.close(); else controller.enqueue(chunk.value);
          } catch (error) { controller.error(error); }
        },
        cancel(reason) { return reader.cancel(reason); },
      });
      const responseHeaders = new Headers({
        "Content-Type": upstreamType,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      for (const name of ["Content-Range", "Accept-Ranges", "Content-Disposition"]) {
        const value = upstream.headers.get(name);
        if (value) responseHeaders.set(name, value);
      }
      return new Response(imageBody, { status: upstream.status, headers: responseHeaders });
    }
    if (request.method === "GET" && upstream.status === 200 && upstreamType.includes("application/json") &&
        ["/api/admin/content/conversations/inbox", "/api/admin/content/conversations/inbox/previews",
          "/api/admin/content/support-workbench/analytics", "/api/admin/content/support-agents",
          "/api/admin/content/knowledge/overview"].includes(targetPath)) {
      const bytes = new Uint8Array(await upstream.arrayBuffer());
      const headers = new Headers({ "Content-Type": upstreamType, "Cache-Control": "no-store", Vary: "Accept-Encoding",
        "Server-Timing": `upstream;dur=${(performance.now() - started).toFixed(1)}` });
      const outcome = upstream.headers.get("X-Nexion-Upstream-Outcome");
      if (outcome) headers.set("X-Nexion-Upstream-Outcome", outcome);
      if (bytes.length > 2048 && /(?:^|,)\s*gzip\s*(?:;\s*q=1(?:\.0{0,3})?\s*)?(?:,|$)/i.test(request.headers.get("Accept-Encoding") ?? "")) {
        headers.set("Content-Encoding", "gzip");
        return new Response(new Uint8Array(await gzipJson(bytes, { level: 1 })), { headers });
      }
      return new Response(bytes, { headers });
    }
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: {
        "Content-Type": upstreamType,
        "Cache-Control": "no-store",
        ...(upstream.headers.get("X-Nexion-Upstream-Outcome") ? { "X-Nexion-Upstream-Outcome": upstream.headers.get("X-Nexion-Upstream-Outcome")! } : {}),
      },
    });
  } catch {
    return jsonError(503, "CONTENT_BACKEND_UNAVAILABLE");
  }
}

export async function GET(request: Request, context: RouteContext) {
  return proxy(request, context);
}

export async function POST(request: Request, context: RouteContext) {
  return proxy(request, context);
}

export async function PATCH(request: Request, context: RouteContext) {
  return proxy(request, context);
}

export async function PUT(request: Request, context: RouteContext) {
  return proxy(request, context);
}

export async function DELETE(request: Request, context: RouteContext) {
  return proxy(request, context);
}
