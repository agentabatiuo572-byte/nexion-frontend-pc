import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";
import { preserveUserFundAmounts } from "@/lib/admin/user-latest-funds-contract";
import { cookies } from "next/headers";
import { phoneUserRoute } from "@/lib/admin/phone-replacement-routes";
import { paymentPasswordRoute } from "@/lib/admin/payment-password-routes";
import { ADMIN_TOKEN_COOKIE, requirePasswordChangeCleared } from "@/lib/admin/require-password-change-cleared";
import { readMaskedCustomerPhone } from "@/lib/admin/customer-phone";

const brotliJson = promisify(brotliCompress);
const gzipJson = promisify(gzip);
const BACKEND_BASE_URL = process.env.NEXION_BACKEND_URL || "http://127.0.0.1:8110";
const IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";
const ACTIVE_SUMMARY_PATH = "/api/admin/users/active-summary";
const PRESENCE_SUMMARY_PATH = "/api/admin/users/presence-summary";

type RouteContext = {
  params: Promise<{ path?: string[] }>;
};

function jsonError(status: number, message: string) {
  return Response.json({ code: status, message, data: null }, { status });
}

function isNonEmpty(value: string | undefined) {
  return !!value && value.trim().length > 0;
}

function isC1ReadPath(parts: string[]) {
  if (parts.length === 2 && parts[0] === "team-stats" && parts[1] === "profiles") return true;
  if (parts.length === 2 && parts[0] === "team-stats" && parts[1] === "capabilities") return true;
  if (parts[0] === "profiles" && /^[Uu]?[0-9]+$/.test(parts[1] ?? "") && (
    parts.length === 3 && (parts[2] === "team-members" || parts[2] === "team-analysis")
    || parts.length === 4 && parts[2] === "360" && parts[3] === "team-stats"
  )) return true;
  return (parts.length === 1 && parts[0] === "presence-summary") || (parts[0] === "profiles" && isNonEmpty(parts[1]) && (
    parts.length === 3 && ["fund-summary", "flows", "login-devices", "invitees"].includes(parts[2])
    || parts.length === 4 && parts[2] === "sponsor-change" && ["candidate", "preview"].includes(parts[3])
  ));
}

function robotRouteMethods(parts: string[]): string[] | undefined {
  const [, subject, resource, action, target] = parts;
  const isId = (value: string | undefined) => /^[1-9]\d*$/.test(value ?? "");
  const isReference = (value: string | undefined) => isNonEmpty(value) && value !== "." && value !== "..";

  if (parts.length === 1) return ["GET", "POST"];
  if (parts.length === 2) {
    if (subject === "options" || isId(subject) || /^U\d+$/.test(subject)) return ["GET"];
    if (subject === "status") return ["POST"];
  }
  if (parts.length === 3) {
    if (subject === "pending" && resource === "counts") return ["GET"];
    if (subject === "status" && resource === "preview") return ["POST"];
    if (["withdrawals", "ambassador-applications"].includes(subject) && resource === "pending") return ["GET"];
  }
  if (parts.length === 4) {
    if (subject === "devices" && isId(resource) && action === "daily-earning") return ["PATCH"];
    if (subject === "withdrawals" && isReference(resource) && ["arrive", "return"].includes(action)) return ["POST"];
    if (subject === "ambassador-applications" && isId(resource) && ["approve", "reject"].includes(action)) return ["POST"];
  }
  if (!isId(subject)) return;
  if (parts.length === 3) {
    if (["profile", "sponsor", "support-agent"].includes(resource)) return ["PATCH"];
    if (["avatar", "passwords", "balance", "rank", "f3-legs"].includes(resource)) return ["POST"];
    if (["bills", "team", "orders", "withdrawals", "payout-accounts", "ambassador-applications", "logs"].includes(resource)) return ["GET"];
    if (resource === "devices") return ["GET", "POST"];
  }
  if (parts.length === 4) {
    if (resource === "sessions" && action === "revoke"
      || resource === "phone" && action === "reassign"
      || resource === "phone-notice" && action === "ack"
      || resource === "rank" && ["preview", "auto"].includes(action)
      || resource === "earnings" && action === "backfill") return ["POST"];
    if (resource === "team" && action === "tree") return ["GET"];
    if (resource === "payout-accounts" && action === "bank-card") return ["PUT"];
  }
  if (parts.length === 5 && resource === "orders" && isReference(action) && target === "refund") return ["POST"];
  if (parts.length === 5 && resource === "payout-accounts" && action === "addresses"
    && ["USDT-BEP20", "USDT-ERC20"].includes(target)) return ["PUT"];
}

function sanitizePhoneMasked(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitizePhoneMasked);
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      key === "phoneMasked" ? readMaskedCustomerPhone(entry) : sanitizePhoneMasked(entry),
    ]),
  );
}

function backendPath(parts: string[]) {
  if (parts.length === 1 && parts[0] === "presence-summary") return PRESENCE_SUMMARY_PATH;
  if (parts.length === 2 && parts[0] === "team-stats" && parts[1] === "profiles") return "/api/admin/users/team-stats/profiles";
  if (parts.length === 2 && parts[0] === "team-stats" && parts[1] === "capabilities") return "/api/admin/users/team-stats/capabilities";
  if (isC1ReadPath(parts)) return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/${parts.slice(2).join("/")}`;
  const paymentPassword = paymentPasswordRoute(parts);
  if (paymentPassword) return paymentPassword.path;
  const phone = phoneUserRoute(parts);
  if (phone) return phone.path;
  if (parts.length === 5 && parts[0] === "profiles" && isNonEmpty(parts[1])
      && parts[2] === "notifications" && /^[1-9]\d*$/.test(parts[3]) && ["time-evidence", "time-correction"].includes(parts[4])) {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/notifications/${parts[3]}/${parts[4]}`;
  }
  if (parts.length === 1 && parts[0] === "overview") {
    return "/api/admin/users/overview";
  }
  if (parts.length === 1 && parts[0] === "active-summary") {
    return ACTIVE_SUMMARY_PATH;
  }
  if (parts.length === 2 && parts[0] === "account-actions" && parts[1] === "overview") {
    return "/api/admin/users/account-actions/overview";
  }
  if (parts.length === 2 && parts[0] === "account-actions" && parts[1] === "accounts") {
    return "/api/admin/users/account-actions/accounts";
  }
  if (parts.length === 2 && parts[0] === "account-actions" && parts[1] === "alerts") {
    return "/api/admin/users/account-actions/alerts";
  }
  if (parts.length === 1 && parts[0] === "account-deletions") {
    return "/api/admin/users/account-deletions";
  }
  if (parts.length === 2 && parts[0] === "account-deletions" && isNonEmpty(parts[1])) {
    return `/api/admin/users/account-deletions/${encodeURIComponent(parts[1])}`;
  }
  if (parts.length === 3 && parts[0] === "account-deletions" && isNonEmpty(parts[1])
      && ["review", "block", "complete", "cancel"].includes(parts[2])) {
    return `/api/admin/users/account-deletions/${encodeURIComponent(parts[1])}/${parts[2]}`;
  }
  if (parts.length === 3 && parts[0] === "account-actions" && parts[1] === "accounts" && isNonEmpty(parts[2])) {
    return `/api/admin/users/account-actions/accounts/${encodeURIComponent(parts[2])}`;
  }
  if (parts.length === 4 && parts[0] === "account-actions" && parts[1] === "accounts" && isNonEmpty(parts[2]) && parts[3] === "context") {
    return `/api/admin/users/account-actions/accounts/${encodeURIComponent(parts[2])}/context`;
  }
  if (parts.length === 2 && parts[0] === "security" && parts[1] === "overview") {
    return "/api/admin/users/security/overview";
  }
  if (parts.length === 2 && parts[0] === "security" && parts[1] === "credential-params") {
    return "/api/admin/users/security/credential-params";
  }
  if (parts.length === 3 && parts[0] === "security" && parts[1] === "credential-params" && isNonEmpty(parts[2])) {
    return `/api/admin/users/security/credential-params/${encodeURIComponent(parts[2])}`;
  }
  if (parts.length === 2 && parts[0] === "registration-risk" && parts[1] === "overview") {
    return "/api/admin/users/registration-risk/overview";
  }
  if (parts.length === 3 && parts[0] === "registration-risk" && parts[1] === "params" && isNonEmpty(parts[2])) {
    return `/api/admin/users/registration-risk/params/${encodeURIComponent(parts[2])}`;
  }
  if (parts.length === 1 && parts[0] === "account-lists") {
    return "/api/admin/users/account-lists";
  }
  if (parts.length === 1 && parts[0] === "profiles") {
    return "/api/admin/users/profiles";
  }
  if (parts.length === 2 && parts[0] === "profiles" && parts[1] === "export") {
    return "/api/admin/users/profiles/export";
  }
  if (parts.length === 1 && parts[0] === "sessions") {
    return "/api/admin/users/sessions";
  }
  if (parts.length === 1 && parts[0] === "asset-adjustments") {
    return "/api/admin/users/asset-adjustments";
  }
  if (parts.length === 2 && parts[0] === "asset-adjustments" && parts[1] === "overview") {
    return "/api/admin/users/asset-adjustments/overview";
  }
  if (parts.length === 2 && parts[0] === "asset-adjustments" && parts[1] === "accounts") {
    return "/api/admin/users/asset-adjustments/accounts";
  }
  if (parts.length === 2 && parts[0] === "asset-adjustments" && isNonEmpty(parts[1])) {
    return `/api/admin/users/asset-adjustments/${encodeURIComponent(parts[1])}`;
  }
  if (parts.length === 3 && parts[0] === "asset-adjustments" && isNonEmpty(parts[1]) && ["approve", "reject", "reverse", "withdraw"].includes(parts[2])) {
    return `/api/admin/users/asset-adjustments/${encodeURIComponent(parts[1])}/${parts[2]}`;
  }
  if (parts.length === 3 && parts[0] === "account-lists" && isNonEmpty(parts[1]) && parts[2] === "remove") {
    return `/api/admin/users/account-lists/${encodeURIComponent(parts[1])}/remove`;
  }
  if (parts.length === 3 && parts[0] === "impersonations" && isNonEmpty(parts[1]) && parts[2] === "terminate") {
    return `/api/admin/users/impersonations/${encodeURIComponent(parts[1])}/terminate`;
  }
  if (parts.length === 3 && parts[0] === "profiles" && isNonEmpty(parts[1]) && parts[2] === "360") {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/360`;
  }
  if (parts.length === 3 && parts[0] === "profiles" && isNonEmpty(parts[1]) && parts[2] === "payment-methods") {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/payment-methods`;
  }
  if (
    parts.length === 5 && parts[0] === "profiles" && isNonEmpty(parts[1]) && parts[2] === "payment-methods" &&
    isNonEmpty(parts[3]) && (parts[4] === "unbind" || parts[4] === "rebind-notification")
  ) {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/payment-methods/${encodeURIComponent(parts[3])}/${parts[4]}`;
  }
  if (parts.length === 4 && parts[0] === "profiles" && isNonEmpty(parts[1]) && parts[2] === "nickname" && parts[3] === "reset") {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/nickname/reset`;
  }
  if (parts.length === 3 && parts[0] === "profiles" && isNonEmpty(parts[1]) && parts[2] === "status") {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/status`;
  }
  if (parts.length === 3 && parts[0] === "profiles" && isNonEmpty(parts[1]) && parts[2] === "impersonations") {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/impersonations`;
  }
  if (parts.length === 3 && parts[0] === "profiles" && isNonEmpty(parts[1]) && parts[2] === "asset-adjustments") {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/asset-adjustments`;
  }
  if (parts.length === 3 && parts[0] === "profiles" && isNonEmpty(parts[1]) && parts[2] === "asset-adjustment-requests") {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/asset-adjustment-requests`;
  }
  if (parts.length === 3 && parts[0] === "profiles" && isNonEmpty(parts[1]) && parts[2] === "asset-adjustment-context") {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/asset-adjustment-context`;
  }
  if (parts.length === 4 && parts[0] === "profiles" && isNonEmpty(parts[1]) && parts[2] === "sessions" && parts[3] === "revoke-all") {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/sessions/revoke-all`;
  }
  if (
    parts.length === 5 && parts[0] === "profiles" && isNonEmpty(parts[1]) && parts[2] === "security" &&
    parts[3] === "sessions" && parts[4] === "revoke-all"
  ) {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/security/sessions/revoke-all`;
  }
  if (parts.length === 4 && parts[0] === "profiles" && isNonEmpty(parts[1]) && parts[2] === "security" && parts[3] === "password-reset") {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/security/password-reset`;
  }
  if (
    parts.length === 4 && parts[0] === "profiles" && isNonEmpty(parts[1]) && parts[2] === "security" &&
    (parts[3] === "disable-2fa" || parts[3] === "unlock")
  ) {
    return `/api/admin/users/profiles/${encodeURIComponent(parts[1])}/security/${parts[3]}`;
  }
  if (parts.length === 3 && parts[0] === "sessions" && isNonEmpty(parts[1]) && parts[2] === "revoke") {
    return `/api/admin/users/sessions/${encodeURIComponent(parts[1])}/revoke`;
  }
  return null;
}

async function proxy(request: Request, context: RouteContext) {
  const { path = [] } = await context.params;
  if (isC1ReadPath(path) && request.method !== "GET") return jsonError(405, "METHOD_NOT_ALLOWED");
  const isRobotRoute = path[0] === "robots";
  const robotMethods = isRobotRoute ? robotRouteMethods(path) : undefined;
  if (robotMethods && !robotMethods.includes(request.method)) return jsonError(405, "METHOD_NOT_ALLOWED");
  const targetPath = isRobotRoute
    ? robotMethods && `/api/admin/users/${path.map(encodeURIComponent).join("/")}`
    : backendPath(path);
  const phone = phoneUserRoute(path);
  if (phone && request.method !== phone.method) return jsonError(405, "METHOD_NOT_ALLOWED");
  const paymentPassword = paymentPasswordRoute(path);
  if (paymentPassword && !paymentPassword.methods.includes(request.method)) return jsonError(405, "METHOD_NOT_ALLOWED");

  if (!targetPath) {
    return jsonError(404, "USERS_ROUTE_NOT_FOUND");
  }

  const passwordChangeBlocked = requirePasswordChangeCleared(await cookies());
  if ((targetPath === ACTIVE_SUMMARY_PATH || targetPath.endsWith("/time-evidence")) && request.method !== "GET") {
    return jsonError(405, "METHOD_NOT_ALLOWED");
  }
  if (targetPath.endsWith("/time-correction") && request.method !== "POST") {
    return jsonError(405, "METHOD_NOT_ALLOWED");
  }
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
    const requestBody = hasBody ? (isRobotRoute ? await request.arrayBuffer() : await request.text()) : undefined;
    const started = performance.now();
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      body: requestBody,
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    const responseHeaders = new Headers({
      "Content-Type": upstream.headers.get("Content-Type") || "application/json",
      "Cache-Control": "no-store",
    });
    const disposition = upstream.headers.get("Content-Disposition");
    if (disposition) {
      responseHeaders.set("Content-Disposition", disposition);
    }
    if (upstream.ok && targetPath === "/api/admin/users/profiles/export") {
      for (const header of ["X-Export-Masking", "X-Export-Row-Count"]) {
        const value = upstream.headers.get(header);
        if (value !== null) responseHeaders.set(header, value);
      }
    }
    const outcome = upstream.headers.get("X-Nexion-Upstream-Outcome");
    if (outcome) responseHeaders.set("X-Nexion-Upstream-Outcome", outcome);
    const body = await upstream.arrayBuffer();
    const upstreamMs = performance.now() - started;
    if (
      !isRobotRoute && upstream.ok &&
      responseHeaders.get("Content-Type")?.includes("application/json") &&
      targetPath.startsWith("/api/admin/users/")
    ) {
      try {
        const text = new TextDecoder().decode(body);
        const detail360 = request.method === "GET" && /^\/api\/admin\/users\/profiles\/[^/]+\/360(?:\/team-stats)?$/.test(targetPath);
        const exact = detail360 ? preserveUserFundAmounts(text)
          : request.method === "GET" && (targetPath === "/api/admin/users/profiles" || targetPath === "/api/admin/users/team-stats/profiles")
            ? text.replace(/("(?:walletUsdt|walletNex)"\s*:\s*)(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=\s*[,}])/g, '$1"$2"') : text;
        const sanitized = sanitizePhoneMasked(JSON.parse(exact));
        // Only compress successful C1 team reads, after masking and money normalization.
        if (request.method === "GET" && (
          targetPath === "/api/admin/users/team-stats/profiles" ||
          /^\/api\/admin\/users\/profiles\/[Uu]?\d+\/(?:team-members|360\/team-stats)$/.test(targetPath)
        )) {
          responseHeaders.append("Vary", "Accept-Encoding");
          const encodings = request.headers.get("Accept-Encoding") ?? "";
          const useBr = detail360 && /(?:^|,)\s*br\s*(?:;\s*q=1(?:\.0{0,3})?\s*)?(?:,|$)/i.test(encodings);
          if (useBr || /(?:^|,)\s*gzip\s*(?:;\s*q=1(?:\.0{0,3})?\s*)?(?:,|$)/i.test(encodings)) {
            const json = JSON.stringify(sanitized);
            const compressed = useBr
              ? await brotliJson(json, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })
              : await gzipJson(json, { level: detail360 ? 6 : 1 });
            responseHeaders.set("Server-Timing", `upstream;dur=${upstreamMs.toFixed(1)}, transform;dur=${(performance.now() - started - upstreamMs).toFixed(1)}`);
            responseHeaders.set("Content-Encoding", useBr ? "br" : "gzip");
            return new Response(new Uint8Array(compressed), { status: upstream.status, headers: responseHeaders });
          }
        }
        return new Response(JSON.stringify(sanitized), {
          status: upstream.status,
          headers: responseHeaders,
        });
      } catch {
        return jsonError(502, "USERS_RESPONSE_INVALID");
      }
    }
    return new Response(body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    const response = jsonError(503, "USERS_BACKEND_UNAVAILABLE");
    if (hasBody) response.headers.set("X-Nexion-Upstream-Outcome", "unknown");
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

export async function PUT(request: Request, context: RouteContext) {
  const { path = [] } = await context.params;
  if (path[0] !== "robots") return new Response(null, { status: 405 });
  return proxy(request, context);
}

export async function OPTIONS(_request: Request, context: RouteContext) {
  const { path = [] } = await context.params;
  if (isC1ReadPath(path)) return jsonError(405, "METHOD_NOT_ALLOWED");
  if (path[0] === "robots") {
    const methods = robotRouteMethods(path);
    if (!methods) return jsonError(404, "USERS_ROUTE_NOT_FOUND");
    return new Response(null, { status: 204, headers: { Allow: [...methods, "OPTIONS"].join(", ") } });
  }
  return new Response(null, { status: 204, headers: { Allow: "GET, HEAD, OPTIONS, PATCH, POST" } });
}
