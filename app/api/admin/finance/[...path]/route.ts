import { cookies } from "next/headers";
import { avatarResponse, takeAvatarSize } from "@/lib/admin/avatar-thumbnail";
import { ADMIN_TOKEN_COOKIE, requirePasswordChangeCleared } from "@/lib/admin/require-password-change-cleared";
import { cregisExceptionRoute } from "@/lib/admin/cregis-exception-routes";
import { readMaskedCustomerPhone } from "@/lib/admin/customer-phone";

const BACKEND_BASE_URL = process.env.NEXION_BACKEND_URL || "http://127.0.0.1:8110";
const IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";

type RouteContext = {
  params: Promise<{ path?: string[] }>;
};

function jsonError(status: number, message: string) {
  return Response.json({ code: status, message, data: null }, { status });
}

function isText(value: string | undefined) {
  return !!value && value.trim().length > 0;
}

function backendPath(parts: string[]) {
  if (parts.length === 2 && parts[0] === "channels" && parts[1] === "overview") {
    return "/api/admin/finance/channels/overview";
  }
  if (parts.length === 3 && parts[0] === "users" && parts[2] === "avatar"
      && /^[1-9][0-9]{0,18}$/.test(parts[1])) {
    return `/api/admin/finance/users/${parts[1]}/avatar`;
  }
  if (parts.length === 1 && ["purchase-payment-policy", "purchase-payment-records"].includes(parts[0])) {
    return `/api/admin/finance/${parts[0]}`;
  }
  if (parts[0] === "purchase-payment-records" && /^[A-Za-z0-9_-]{1,100}$/.test(parts[1] ?? "")
    && (parts.length === 2 || parts.length === 3 && ["revalidate-deliver", "refund-closeout"].includes(parts[2]))) {
    return `/api/admin/finance/${parts.join("/")}`;
  }
  const exceptionRoute = cregisExceptionRoute(parts);
  if (exceptionRoute) return exceptionRoute.path;
  if (parts.length === 2 && parts[0] === "cregis" && parts[1] === "exceptions") {
    return "/api/admin/finance/cregis/exceptions";
  }
  if (parts.length === 2 && parts[0] === "cregis" && parts[1] === "deposits") {
    return "/api/admin/finance/cregis/deposits";
  }
  if (parts.length === 3 && parts[0] === "cregis" && parts[1] === "addresses" && parts[2] === "provision") {
    return "/api/admin/finance/cregis/addresses/provision";
  }
  if (parts[0] === "cregis") {
    if (parts.length === 3 && ["review-evidence", "risk-alerts"].includes(parts[1])
        && /^[1-9][0-9]*$/.test(parts[2])) {
      return `/api/admin/finance/cregis/${parts[1]}/${parts[2]}`;
    }
    if (parts.length === 4 && parts[1] === "review-cases" && parts[2] === "before"
        && /^[1-9][0-9]*$/.test(parts[3])) {
      return `/api/admin/finance/cregis/review-cases/before/${parts[3]}`;
    }
    if (parts.length === 2 && ["reconciliation", "review-cases", "switch-cases"].includes(parts[1])) {
      return `/api/admin/finance/cregis/${parts[1]}`;
    }
    if (parts.length === 3 && parts[1] === "reconciliation" && parts[2] === "run") {
      return "/api/admin/finance/cregis/reconciliation/run";
    }
    if (parts.length === 3 && parts[1] === "switches" && parts[2] === "emergency-off") {
      return "/api/admin/finance/cregis/switches/emergency-off";
    }
    if (parts.length === 4 && ["review-cases", "switch-cases"].includes(parts[1])
        && /^[0-9]+$/.test(parts[2]) && parts[3] === "decision") {
      return `/api/admin/finance/cregis/${parts[1]}/${parts[2]}/decision`;
    }
  }
  if (parts.length === 2 && parts[0] === "vietqr" && ["overview", "orders", "config", "receipt-evidence"].includes(parts[1])) {
    return `/api/admin/finance/vietqr/${parts[1]}`;
  }
  if (parts.length === 4 && parts[0] === "vietqr" && parts[1] === "orders"
      && /^VQR-[A-Za-z0-9]+$/.test(parts[2]) && parts[3] === "manual-credit") {
    return `/api/admin/finance/vietqr/orders/${parts[2]}/manual-credit`;
  }
  if (parts.length === 1 && parts[0] === "fx-quote") {
    return "/api/admin/finance/fx-quote";
  }
  if (parts.length === 2 && parts[0] === "fx-quote" && parts[1] === "preflight") {
    return "/api/admin/finance/fx-quote/preflight";
  }
  if (parts.length === 2 && parts[0] === "payout-vnd" && ["config", "channel"].includes(parts[1])) {
    return `/api/admin/finance/payout-vnd/${parts[1]}`;
  }
  if (parts.length === 2 && parts[0] === "topup" && ["overview", "flows"].includes(parts[1])) {
    return `/api/admin/finance/topup/${parts[1]}`;
  }
  if (parts.length === 4 && parts[0] === "topup" && parts[1] === "channels" && isText(parts[2]) && ["enabled", "fee", "max-amount"].includes(parts[3])) {
    return `/api/admin/finance/topup/channels/${encodeURIComponent(parts[2])}/${parts[3]}`;
  }
  if (parts.length === 4 && parts[0] === "topup" && parts[1] === "reconciliation" && isText(parts[2]) && parts[3] === "writeoff") {
    return `/api/admin/finance/topup/reconciliation/${encodeURIComponent(parts[2])}/writeoff`;
  }
  if (parts.length === 1 && parts[0] === "withdrawal-params") {
    return "/api/admin/finance/withdrawal-params";
  }
  if (parts.length === 1 && parts[0] === "withdrawals") {
    return "/api/admin/finance/withdrawals";
  }
  if (parts.length === 2 && parts[0] === "withdrawals" && parts[1] === "address-users") {
    return "/api/admin/finance/withdrawals/address-users";
  }
  if (parts.length === 3 && parts[0] === "withdrawals" && parts[1] === "development" && parts[2] === "capabilities") {
    return "/api/admin/finance/withdrawals/development/capabilities";
  }
  if (parts.length === 4 && parts[0] === "withdrawals" && parts[1] === "development"
      && isText(parts[2]) && parts[3] === "simulate-cooldown-expiry") {
    return `/api/admin/finance/withdrawals/development/${encodeURIComponent(parts[2])}/simulate-cooldown-expiry`;
  }
  if (parts.length === 2 && parts[0] === "withdrawals" && isText(parts[1])) {
    return `/api/admin/finance/withdrawals/${encodeURIComponent(parts[1])}`;
  }
  if (parts.length === 3 && parts[0] === "withdrawals" && isText(parts[1]) && parts[2] === "bank") {
    return `/api/admin/finance/withdrawals/${encodeURIComponent(parts[1])}/bank`;
  }
  if (parts.length === 3 && parts[0] === "withdrawals" && isText(parts[1]) && parts[2] === "cregis") {
    return `/api/admin/finance/withdrawals/${encodeURIComponent(parts[1])}/cregis`;
  }
  if (parts.length === 4 && parts[0] === "withdrawals" && isText(parts[1])
      && parts[2] === "cregis" && parts[3] === "recover") {
    return `/api/admin/finance/withdrawals/${encodeURIComponent(parts[1])}/cregis/recover`;
  }
  if (parts.length === 4 && parts[0] === "withdrawals" && /^WD-[A-Za-z0-9]{1,60}$/.test(parts[1])
      && parts[2] === "bank" && parts[3] === "requery") {
    return `/api/admin/finance/withdrawals/${encodeURIComponent(parts[1])}/bank/requery`;
  }
  if (parts.length === 3 && parts[0] === "withdrawals" && isText(parts[1]) && parts[2] === "review") {
    return `/api/admin/finance/withdrawals/${encodeURIComponent(parts[1])}/review`;
  }
  // D2: B239
  if (parts.length === 3 && parts[0] === "withdrawals" && isText(parts[1]) && parts[2] === "late-conflict-review") {
    return `/api/admin/finance/withdrawals/${encodeURIComponent(parts[1])}/late-conflict-review`;
  }
  return null;
}

async function proxy(request: Request, context: RouteContext) {
  const { path = [] } = await context.params;
  const fxPreflight = path.length === 2 && path[0] === "fx-quote" && path[1] === "preflight";
  if (fxPreflight && request.method !== "POST") return jsonError(405, "FX_PREFLIGHT_METHOD_NOT_ALLOWED");
  if ((path[0] === "purchase-payment-policy" && !["GET", "PATCH"].includes(request.method))
    || (path[0] === "purchase-payment-records" && !(path.length === 3 ? request.method === "POST" : request.method === "GET"))) {
    return jsonError(405, "PURCHASE_PAYMENT_METHOD_NOT_ALLOWED");
  }
  const exceptionRoute = cregisExceptionRoute(path);
  if (exceptionRoute && !exceptionRoute.methods.includes(request.method)) {
    return jsonError(405, "CREGIS_EXCEPTION_METHOD_NOT_ALLOWED");
  }
  const targetPath = backendPath(path);

  if (!targetPath) {
    return jsonError(404, "FINANCE_ROUTE_NOT_FOUND");
  }
  if (targetPath === "/api/admin/finance/channels/overview" && request.method !== "GET") {
    return jsonError(405, "FINANCE_CHANNELS_METHOD_NOT_ALLOWED");
  }
  if (targetPath === "/api/admin/finance/withdrawals/address-users" && request.method !== "GET") {
    return jsonError(405, "WITHDRAWAL_ADDRESS_USERS_METHOD_NOT_ALLOWED");
  }
  // D2: B239
  if (path.length === 3 && path[0] === "withdrawals" && path[2] === "late-conflict-review" && request.method !== "POST") {
    return jsonError(405, "WITHDRAWAL_LATE_CONFLICT_REVIEW_METHOD_NOT_ALLOWED");
  }
  if (path[0] === "withdrawals" && path[2] === "cregis"
      && ((path.length === 3 && !["GET", "HEAD"].includes(request.method))
        || (path.length === 4 && request.method !== "POST"))) {
    return jsonError(405, "CREGIS_RECOVERY_METHOD_NOT_ALLOWED");
  }
  if (path[0] === "vietqr" && path[1] === "orders"
      && ((path.length === 2 && !["GET", "HEAD"].includes(request.method))
        || (path.length === 4 && request.method !== "POST"))) {
    return jsonError(405, "VIETQR_ORDER_METHOD_NOT_ALLOWED");
  }

  const customerAvatar = path[0] === "users" && path[2] === "avatar";
  if (customerAvatar && request.method !== "GET") {
    return jsonError(405, "AVATAR_METHOD_NOT_ALLOWED");
  }

  const passwordChangeBlocked = requirePasswordChangeCleared(await cookies());
  if (passwordChangeBlocked) return passwordChangeBlocked;
  const token = (await cookies()).get(ADMIN_TOKEN_COOKIE)?.value;
  if (!token) {
    return jsonError(401, "ADMIN_AUTH_REQUIRED");
  }

  const sourceUrl = new URL(request.url);
  const size = customerAvatar ? takeAvatarSize(sourceUrl) : undefined;
  if (size === null) return jsonError(422, "AVATAR_COMMAND_INVALID");
  const targetUrl = `${BACKEND_BASE_URL}${targetPath}${sourceUrl.search}`;
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  const contentType = request.headers.get("Content-Type");
  const idempotencyKey = request.headers.get(IDEMPOTENCY_KEY_HEADER);
  if (contentType) headers.set("Content-Type", contentType);
  if (idempotencyKey) headers.set(IDEMPOTENCY_KEY_HEADER, idempotencyKey);

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  try {
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      signal: customerAvatar ? AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    const responseHeaders = new Headers({
      "Content-Type": upstream.headers.get("Content-Type") || "application/json",
      "Cache-Control": "no-store",
    });
    if (customerAvatar && upstream.ok) {
      const mime = responseHeaders.get("Content-Type") ?? "";
      if (!["image/png", "image/jpeg", "image/webp"].includes(mime)) {
        return jsonError(502, "CUSTOMER_AVATAR_UNAVAILABLE");
      }
      if (size) return avatarResponse(await upstream.arrayBuffer(), mime, upstream.status, size);
      responseHeaders.set("X-Content-Type-Options", "nosniff");
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    }
    const outcome = upstream.headers.get("X-Nexion-Upstream-Outcome");
    if (outcome) responseHeaders.set("X-Nexion-Upstream-Outcome", outcome);
    let body = await upstream.text();
    if (path[0] === "withdrawals" && body && responseHeaders.get("Content-Type")?.includes("application/json")) {
      // Older D2 projections may put an unmasked short number in phoneMasked.
      try {
        let changed = false;
        const data = JSON.parse(body, (key, value: unknown) => {
          if (key !== "phoneMasked") return value;
          const masked = readMaskedCustomerPhone(value);
          changed ||= masked !== value;
          return masked;
        });
        if (changed) body = JSON.stringify(data);
      } catch {
        return Response.json({ code: 502, message: "D2_RESPONSE_INVALID", data: null }, {
          status: 502, headers: { "Cache-Control": "no-store" },
        });
      }
    }
    return new Response(body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    const response = jsonError(503, "FINANCE_BACKEND_UNAVAILABLE");
    if (hasBody && !fxPreflight) response.headers.set("X-Nexion-Upstream-Outcome", "unknown");
    return response;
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
