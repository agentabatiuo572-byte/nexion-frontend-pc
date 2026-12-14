import { cookies } from "next/headers";
import { ADMIN_TOKEN_COOKIE, requirePasswordChangeCleared } from "@/lib/admin/require-password-change-cleared";
import { allowedPromotionRoute, isPromotionHead } from "@/lib/admin/promotion-routes";
import { H6_EXPORT_HEADERS, H6_HEAD } from "@/lib/admin/h6-contract";

const BACKEND_BASE_URL = process.env.NEXION_BACKEND_URL || "http://127.0.0.1:8110";
const IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";

type RouteContext = {
  params: Promise<{ path?: string[] }>;
};

function jsonError(status: number, message: string) {
  return Response.json({ code: status, message, data: null }, { status });
}

function isNonEmpty(value: string | undefined) {
  return !!value && value.trim().length > 0;
}

function backendPath(parts: string[], method: string) {
  if (!parts.length) return null;
  if (parts[0] === H6_HEAD && method !== "GET" && method !== "POST") return null;
  if (parts.join("/") === "public-stats/app-display") return method === "GET" ? "/api/admin/growth/public-stats/app-display" : null;
  if (parts[0] === "device-rank-config") return parts.length === 1 && (method === "GET" || method === "PATCH") ? "/api/admin/growth/device-rank-config" : null;
  if (isPromotionHead(parts[0])) return allowedPromotionRoute(parts, method) ? `/api/admin/growth/${parts.map(encodeURIComponent).join("/")}` : null;
  const allowedHeads = new Set([
    "phases",
    "rhythm",
    "trials",
    "quest-events",
    "event-rules",
    "genesis-raffle",
    "check-in",
    "earn-milestones",
    H6_HEAD,
    "withdraw-gate",
    "vouchers",
    "referral-rewards",
    // H9 对外公布数据(前端首页平台规模与排名口径的后台单源)。
    "public-stats",
  ]);
  if (!allowedHeads.has(parts[0])) return null;
  if (parts.some((part) => !isNonEmpty(part) || part.includes("..") || part.includes("/") || part.includes("\\"))) {
    return null;
  }
  return `/api/admin/growth/${parts.map((part) => encodeURIComponent(part)).join("/")}`;
}

async function proxy(request: Request, context: RouteContext) {
  const { path = [] } = await context.params;
  if (path[0] === "referral-rewards" && path[1] === "acceptance") {
    return jsonError(410, "SANDBOX_RUNTIME_RETIRED");
  }
  const targetPath = backendPath(path, request.method);

  if (!targetPath) {
    return jsonError(404, "GROWTH_ROUTE_NOT_FOUND");
  }

  const passwordChangeBlocked = requirePasswordChangeCleared(await cookies());
  if (passwordChangeBlocked) return passwordChangeBlocked;
  const token = (await cookies()).get(ADMIN_TOKEN_COOKIE)?.value;
  if (!token) {
    return jsonError(401, "ADMIN_AUTH_REQUIRED");
  }

  const sourceUrl = new URL(request.url);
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
  try {
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      body: hasBody ? await request.text() : undefined,
      cache: "no-store",
    });
    if (upstream.ok && request.method === "POST" && path.length === 4
      && path[0] === H6_HEAD && path[1] === "batches" && path[3] === "exports") {
      const responseHeaders = new Headers({
        "Content-Type": upstream.headers.get("Content-Type") || "application/json",
        "Cache-Control": "no-store",
      });
      for (const name of Object.values(H6_EXPORT_HEADERS)) {
        const value = upstream.headers.get(name);
        if (value !== null) responseHeaders.set(name, value);
      }
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    }
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("Content-Type") || "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return jsonError(503, "GROWTH_BACKEND_UNAVAILABLE");
  }
}

export async function GET(request: Request, context: RouteContext) {
  return proxy(request, context);
}

export async function PATCH(request: Request, context: RouteContext) {
  return proxy(request, context);
}

export async function PUT(request: Request, context: RouteContext) {
  return proxy(request, context);
}

export async function POST(request: Request, context: RouteContext) {
  return proxy(request, context);
}

export async function DELETE(request: Request, context: RouteContext) {
  return proxy(request, context);
}
