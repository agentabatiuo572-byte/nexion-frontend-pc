"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { guardedFetch } from "@/lib/admin/error-messages";
import { avatarProxyRoute } from "@/lib/admin/account-avatar-contract";
import { D1_USER_AVATAR_PATH } from "@/lib/admin/d1-user-identity";
import { isSupportSessionExpired, parseSupportApiEnvelope, readSupportResponseText } from "@/lib/admin/m-support-client";
export const advisorAvatarPath = (adminId: number, customerId?: string) => `/api/admin/content/support-agents/${adminId}/avatar${customerId ? "?customerId="+encodeURIComponent(customerId) : ""}`;
export const customerAvatarPath = (customerId: string) => `/api/admin/content/support-workbench/customers/${encodeURIComponent(customerId)}/avatar`;

const TTL = 10 * 60 * 1000;
const LIMIT = 128;
const missing = new Map<string, number>();
type AvatarEntry = {
  key: string; users: number; controller: AbortController; result: Promise<string>;
  url?: string; expires: number;
};
const entries = new Set<AvatarEntry>();

function dispose(entry: AvatarEntry) {
  if (!entries.delete(entry)) return;
  entry.controller.abort();
  if (entry.url) URL.revokeObjectURL(entry.url);
}

useAdminAuth.subscribe((state, previous) => {
  if (state.authEpoch === previous.authEpoch) return;
  missing.clear();
  entries.forEach(dispose);
});

function prune() {
  const now = Date.now();
  for (const entry of entries) {
    if (!entry.users && (entry.expires <= now || entries.size > LIMIT)) dispose(entry);
  }
  for (const [key, expires] of missing) if (expires <= now || missing.size > LIMIT) missing.delete(key);
}

function startAvatar(key: string, load: (signal: AbortSignal) => Promise<Blob | null>): AvatarEntry {
  const controller = new AbortController();
  const result = load(controller.signal).then(blob => {
    if (controller.signal.aborted) return "";
    if (!blob) {
      missing.set(key, Date.now() + TTL);
      dispose(entry);
      prune();
      return "";
    }
    entry.url = URL.createObjectURL(blob);
    entry.expires = Date.now() + TTL;
    return entry.url;
  }).catch(error => {
    dispose(entry);
    throw error;
  });
  const entry: AvatarEntry = { key, controller, result, users: 0, expires: Infinity };
  entries.add(entry);
  return entry;
}

/** Only a dedicated avatar version can replace the board snapshot in the cache key.
 * Keep the complete signed-off query for the request and for older, unversioned rows. */
export function avatarCacheKey(epoch: number, source: string, version?: number) {
  if (version !== undefined && source.startsWith("/api/admin/content/support-workbench/leaderboard/")) {
    const [path, query] = source.split("?");
    const params = new URLSearchParams(query);
    params.delete("expectedVersion");
    source = `${path}?${params}`;
  }
  return `${epoch}:${version ?? ""}:${source}`;
}

/** The complete validated URL (including customer/scope), version and epoch identify a read. */
export function acquireAvatar(key: string, load: (signal: AbortSignal) => Promise<Blob | null>) {
  prune();
  if (missing.has(key)) return { result: Promise.resolve(""), release() {} };
  const now = Date.now();
  const entry = Array.from(entries).find(item => item.key === key && item.expires > now) ?? startAvatar(key, load);
  entry.users++;
  return {
    result: entry.result,
    release() {
      entry.users--;
      // An effect replacement in the same commit can take over an in-flight read.
      queueMicrotask(() => {
        if (!entry.users && !entry.url) dispose(entry);
        prune();
      });
    },
  };
}

async function fetchAvatar(url: string, signal: AbortSignal, allowWebp: boolean) {
  const r = await guardedFetch(url, { credentials: "same-origin", cache: "no-store", signal });
  const imageTypes = allowWebp ? ["image/jpeg", "image/png", "image/webp"] : ["image/jpeg", "image/png"];
  if (!r.ok || !imageTypes.includes((r.headers.get("Content-Type") ?? "").split(";")[0].toLowerCase())) {
    try { parseSupportApiEnvelope(r.status, await readSupportResponseText(r), false); }
    catch (error) { if (isSupportSessionExpired(error)) throw error; }
    if (r.status === 404) return null;
    throw new Error("avatar unavailable");
  }
  return r.blob();
}

export function useSupportAvatar(path: string | null | undefined, size: number, version?: number, original?: boolean) {
  const epoch = useAdminAuth(s => s.authEpoch);
  const thumbnail = !original && size <= 96;
  const source = path && thumbnail ? `${path}${path.includes("?") ? "&" : "?"}size=${size <= 48 ? 96 : 192}` : path;
  const key = avatarCacheKey(epoch, source ?? "", version);
  const [photo, setPhoto] = useState<{ key: string; url?: string; failed?: boolean }>();
  const [retry, setRetry] = useState(0);
  const url = photo?.key === key && photo.url, failed = photo?.key === key && photo.failed;
  useEffect(() => {
    setPhoto(undefined);
    if (!path || !source || epoch !== useAdminAuth.getState().authEpoch) return;
    const platform = path.startsWith("/api/admin/platform/") && !/[?#]/.test(path) ? avatarProxyRoute(path.slice("/api/admin/platform/".length).split("/"), "GET") : null;
    const finance = D1_USER_AVATAR_PATH.test(path);
    // The leaderboard client already checked the query against the authorized row and snapshot.
    const leaderboard = /^\/api\/admin\/content\/support-workbench\/leaderboard\/\d+\/avatar\?[^#]+$/.test(path);
    if (!platform?.read && !finance && !leaderboard && !/^\/api\/admin\/content\/(support-agents\/\d+\/avatar(?:\?customerId=\d+)?|support-workbench\/customers\/\d+\/avatar)$/.test(path)) { setPhoto({ key, failed: true }); return; }
    let active = true;
    const lease = acquireAvatar(key, signal => fetchAvatar(source, signal, thumbnail || finance || path.includes("/support-workbench/customers/")));
    lease.result.then(url => {
      if (active) setPhoto({ key, url });
    }).catch(error => {
      if (active && !isSupportSessionExpired(error)) setPhoto({ key, failed: true });
    });
    return () => { active = false; lease.release(); };
  }, [path, source, thumbnail, epoch, key, retry]);
  function retryAvatar() {
    missing.delete(key);
    for (const item of entries) if (item.key === key && item.url) item.expires = 0;
    setPhoto(undefined);
    setRetry(n => n + 1);
  }
  return { url, failed, retryAvatar, onError: () => setPhoto({ key, failed: true }) };
}

/** readOnly：只读展示（旁边已有名字）。整个头像读屏隐藏，读不到图只露首字、不出重试，首字底用中性色、在选中行上也看得见。不传时和原来一样。
 *  placeholder：没有图时圆里放它，代替首字（比如没有名字时放人形图标）；不传照旧写首字。 */
export function SupportAvatar({ name, path, version, size = 34, original, readOnly, placeholder }: { name: string; path?: string; version?: number; size?: number; original?: boolean; readOnly?: boolean; placeholder?: ReactNode }) {
  const { url, failed, retryAvatar, onError } = useSupportAvatar(path, size, version, original);
  return <span className="support-avatar" aria-hidden={readOnly || undefined} style={{display:"inline-flex",gap:4,alignItems:"center",flexShrink:0}}>{url?<img src={url} alt={`${name}头像`} width={size} height={size} style={{width:size,height:size,objectFit:"cover",borderRadius:"50%"}} onError={onError}/>:<span aria-label={`${name}姓名占位`} style={{width:size,height:size,borderRadius:"50%",display:"inline-grid",placeItems:"center",background:readOnly?"var(--rd-control)":"var(--v5-brand-soft)",color:readOnly?"var(--rd-text-2)":"var(--v5-ink)",...(readOnly?{boxShadow:"inset 0 0 0 1px var(--rd-line-strong)"}:null),fontSize:14}}>{placeholder ?? (name.trim().slice(0,1)||"?")}</span>}{failed&&!readOnly&&<button type="button" className="l-btn sm" aria-label={`重试${name}头像`} onClick={retryAvatar}>重试</button>}</span>;
}
