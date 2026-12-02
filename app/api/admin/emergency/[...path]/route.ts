import { cookies } from "next/headers";
import { ADMIN_TOKEN_COOKIE, requirePasswordChangeCleared } from "@/lib/admin/require-password-change-cleared";

const BACKEND_BASE_URL = process.env.NEXION_BACKEND_URL || "http://127.0.0.1:8110";
const IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";

type RouteContext = {
  params: Promise<{ path?: string[] }>;
};

function jsonError(status: number, message: string, headers?: HeadersInit) {
  return Response.json({ code: status, message, data: null }, { status, headers });
}

function isSafePart(value: string | undefined) {
  return !!value && value.trim().length > 0 && !value.includes("..") && !value.includes("/") && !value.includes("\\");
}

function backendPath(parts: string[], method: string) {
  if (!parts.length) return null;
  if (parts.join("/") === "geo-block/hit-summary") return method === "GET" ? "/api/admin/emergency/geo-block/hit-summary" : null;
  const allowedHeads = new Set(["kill-switches", "geo-block", "tamper", "sop"]);
  if (!allowedHeads.has(parts[0])) return null;
  if (parts.some((part) => !isSafePart(part))) return null;
  return `/api/admin/emergency/${parts.map((part) => encodeURIComponent(part)).join("/")}`;
}

async function proxy(request: Request, context: RouteContext) {
  const { path = [] } = await context.params;
  const targetPath = backendPath(path, request.method);
  if (!targetPath) return jsonError(404, "EMERGENCY_ROUTE_NOT_FOUND");

  const passwordChangeBlocked = requirePasswordChangeCleared(await cookies());
  if (passwordChangeBlocked) return passwordChangeBlocked;
  const token = (await cookies()).get(ADMIN_TOKEN_COOKIE)?.value;
  if (!token) return jsonError(401, "ADMIN_AUTH_REQUIRED");

  const sourceUrl = new URL(request.url);
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  const contentType = request.headers.get("Content-Type");
  const idempotencyKey = request.headers.get(IDEMPOTENCY_KEY_HEADER);
  if (contentType) headers.set("Content-Type", contentType);
  if (idempotencyKey) headers.set(IDEMPOTENCY_KEY_HEADER, idempotencyKey);

  try {
    const upstream = await fetch(`${BACKEND_BASE_URL}${targetPath}${sourceUrl.search}`, {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : await request.text(),
      cache: "no-store",
    });
    const responseHeaders = new Headers({
      "Content-Type": upstream.headers.get("Content-Type") || "application/json",
      "Cache-Control": "no-store",
    });
    const upstreamOutcome = upstream.headers.get("X-Nexion-Upstream-Outcome");
    if (upstreamOutcome) {
      responseHeaders.set("X-Nexion-Upstream-Outcome", upstreamOutcome);
    }
    const exportMasking = upstream.headers.get("X-Export-Masking");
    if (targetPath === "/api/admin/emergency/tamper/reports" && exportMasking) {
      responseHeaders.set("X-Export-Masking", exportMasking);
    }
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    // The upstream may have committed a write before the connection broke.
    // Mark this explicitly so mutating clients reuse the original idempotency key.
    return jsonError(503, "EMERGENCY_BACKEND_UNAVAILABLE", {
      "X-Nexion-Upstream-Outcome": "unknown",
    });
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
