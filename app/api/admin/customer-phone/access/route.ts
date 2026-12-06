import { cookies } from "next/headers";
import { ADMIN_TOKEN_COOKIE, requirePasswordChangeCleared } from "@/lib/admin/require-password-change-cleared";

const BACKEND_BASE_URL = process.env.NEXION_BACKEND_URL || "http://127.0.0.1:8110";
const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { ...NO_STORE, Allow: "GET" } });

  const jar = await cookies();
  const blocked = requirePasswordChangeCleared(jar);
  if (blocked) return blocked;
  const token = jar.get(ADMIN_TOKEN_COOKIE)?.value;
  if (!token) {
    return Response.json({ code: 401, message: "ADMIN_AUTH_REQUIRED", data: null }, { status: 401, headers: NO_STORE });
  }

  try {
    const upstream = await fetch(`${BACKEND_BASE_URL}/api/admin/customer-phone/access`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]),
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { ...NO_STORE, "Content-Type": upstream.headers.get("Content-Type") ?? "application/json" },
    });
  } catch {
    return Response.json({ code: 503, message: "CUSTOMER_PHONE_ACCESS_BACKEND_UNAVAILABLE", data: null }, {
      status: 503, headers: NO_STORE,
    });
  }
}
