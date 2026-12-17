import { cookies } from "next/headers";
import { requirePasswordChangeCleared } from "@/lib/admin/require-password-change-cleared";
import { GET as emergency } from "@/app/api/admin/emergency/[...path]/route";
import { GET as users } from "@/app/api/admin/users/[...path]/route";

// Call the existing proxies in this request's cookie context (including C2 masking).
// Never pass the caller's query or an arbitrary path through to the backend.
const sources = {
  j1: [emergency, "kill-switches/alerts"],
  j2: [emergency, "geo-block/alerts"],
  j3: [emergency, "tamper/config-alerts"],
  c2: [users, "account-actions/alerts"],
} as const;

export async function GET(request: Request) {
  const passwordChangeBlocked = requirePasswordChangeCleared(await cookies());
  if (passwordChangeBlocked) return passwordChangeBlocked;
  if (request.method !== "GET") return new Response(null, { status: 405 });
  const url = new URL(request.url);
  const keys = [...new Set(url.searchParams.get("sources")?.split(","))];
  if (!keys.length || keys.some(key => !Object.hasOwn(sources, key))) {
    return new Response(null, { status: 400 });
  }
  url.search = "";
  const read = new Request(url);
  const encoder = new TextEncoder();
  // One line per completed read, so a slow source never holds up the other three.
  const stream = new ReadableStream({
    async start(controller) {
      await Promise.all(keys.map(async key => {
        const [proxy, path] = sources[key as keyof typeof sources];
        let status = 503;
        let body = "";
        try {
          const response = await proxy(read, { params: Promise.resolve({ path: path.split("/") }) });
          body = await response.text();
          status = response.status;
        } catch {
          // A proxy failure belongs to this source alone.
        }
        controller.enqueue(encoder.encode(JSON.stringify({ key, status, body }) + "\n"));
      }));
      controller.close();
    },
  });
  return new Response(stream, { headers: {
    "Content-Type": "application/x-ndjson",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
  } });
}
