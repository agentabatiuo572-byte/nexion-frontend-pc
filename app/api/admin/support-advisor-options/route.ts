import { cookies } from "next/headers";
import { ADMIN_TOKEN_COOKIE, requirePasswordChangeCleared } from "@/lib/admin/require-password-change-cleared";

const BACKEND_BASE_URL = process.env.NEXION_BACKEND_URL || "http://127.0.0.1:8110";

function jsonError(status: number, message: string) {
  return Response.json({ code: status, message, data: null }, { status });
}

export async function GET(request: Request) {
  const jar = await cookies();
  const blocked = requirePasswordChangeCleared(jar);
  if (blocked) return blocked;
  const token = jar.get(ADMIN_TOKEN_COOKIE)?.value;
  if (!token) return jsonError(401, "ADMIN_AUTH_REQUIRED");

  try {
    const upstream = await fetch(`${BACKEND_BASE_URL}/api/admin/support-advisor-options`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      redirect: "manual",
      signal: request.signal,
    });
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("Content-Type") || "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return jsonError(503, "SUPPORT_ADVISOR_OPTIONS_BACKEND_UNAVAILABLE");
  }
}
