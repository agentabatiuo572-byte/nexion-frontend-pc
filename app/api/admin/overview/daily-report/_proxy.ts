import { cookies } from "next/headers";
import { ADMIN_TOKEN_COOKIE, requirePasswordChangeCleared } from "@/lib/admin/require-password-change-cleared";

const backend = process.env.NEXION_BACKEND_URL || "http://127.0.0.1:8110";
const timeout = Math.min(30_000, Math.max(1_000, Number(process.env.NEXION_BACKEND_TIMEOUT_MS) || 10_000));

export async function proxyDailyReport(request: Request, suffix = "") {
  const jar = await cookies();
  const blocked = requirePasswordChangeCleared(jar);
  if (blocked) return blocked;
  const token = jar.get(ADMIN_TOKEN_COOKIE)?.value;
  if (!token) return Response.json({ code: 401, message: "ADMIN_AUTH_REQUIRED", data: null }, { status: 401 });

  const write = request.method !== "GET";
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  const key = request.headers.get("Idempotency-Key");
  if (write && key) headers.set("Idempotency-Key", key);
  const hasBody = request.method === "POST" || request.method === "PUT";
  if (hasBody) headers.set("Content-Type", "application/json");
  const unavailable = () => Response.json({ code: 503, message: "DAILY_REPORT_UNAVAILABLE", data: null }, {
    status: 503,
    headers: { "Cache-Control": "no-store", ...(write ? { "X-Nexion-Upstream-Outcome": "unknown" } : {}) },
  });

  try {
    const upstream = await fetch(`${backend}/api/admin/overview/daily-report${suffix}${new URL(request.url).search}`, {
      method: request.method,
      headers,
      body: hasBody ? await request.text() : undefined,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]),
    });
    if (upstream.status >= 300 && upstream.status < 400) return unavailable();
    const outcome = upstream.headers.get("X-Nexion-Upstream-Outcome");
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: {
        "Content-Type": "application/json", "Cache-Control": "no-store",
        ...(outcome || (write && upstream.status >= 500) ? { "X-Nexion-Upstream-Outcome": outcome ?? "unknown" } : {}),
      },
    });
  } catch {
    return unavailable();
  }
}
