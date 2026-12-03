"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { guardedFetch } from "@/lib/admin/error-messages";
import { avatarProxyRoute } from "@/lib/admin/account-avatar-contract";
import { D1_USER_AVATAR_PATH } from "@/lib/admin/d1-user-identity";
import { isSupportSessionExpired, parseSupportApiEnvelope, readSupportResponseText } from "@/lib/admin/m-support-client";
export const advisorAvatarPath = (adminId: number, customerId?: string) => `/api/admin/content/support-agents/${adminId}/avatar${customerId ? "?customerId="+encodeURIComponent(customerId) : ""}`;
export const customerAvatarPath = (customerId: string) => `/api/admin/content/support-workbench/customers/${encodeURIComponent(customerId)}/avatar`;
// M-5: a 404 means "no avatar"; remember it for a while so every list render doesn't ask again.
const MISSING_TTL_MS = 10 * 60 * 1000;
const missing = new Map<string, number>();
/** readOnly：只读展示（旁边已有名字）。整个头像读屏隐藏，读不到图只露首字、不出重试，首字底用中性色、在选中行上也看得见。不传时和原来一样。
 *  placeholder：没有图时圆里放它，代替首字（比如没有名字时放人形图标）；不传照旧写首字。 */
export function SupportAvatar({ name, path, version, size = 34, readOnly, placeholder }: { name: string; path?: string; version?: number; size?: number; readOnly?: boolean; placeholder?: ReactNode }) {
  const epoch = useAdminAuth(s=>s.authEpoch);
  const [url, setUrl] = useState(""), [failed, setFailed] = useState(false), [retry, setRetry] = useState(0);
  useEffect(()=>{
    const controller = new AbortController(); let objectUrl = ""; setUrl(""); setFailed(false);
    if (!path) return;
    const platform = path.startsWith("/api/admin/platform/") && !/[?#]/.test(path) ? avatarProxyRoute(path.slice("/api/admin/platform/".length).split("/"), "GET") : null;
    const finance = D1_USER_AVATAR_PATH.test(path);
    if (!platform?.read && !finance && !/^\/api\/admin\/content\/(support-agents\/\d+\/avatar(?:\?customerId=\d+)?|support-workbench\/customers\/\d+\/avatar)$/.test(path)) { setFailed(true); return; }
    const missKey = `${epoch}:${version ?? ""}:${path}`;
    if ((missing.get(missKey) ?? 0) > Date.now()) return;
    guardedFetch(path, { credentials:"same-origin", cache:"no-store", signal:controller.signal }).then(async r=>{
      const imageTypes = finance || path.includes("/support-workbench/customers/") ? ["image/jpeg", "image/png", "image/webp"] : ["image/jpeg", "image/png"];
      if (!r.ok || !imageTypes.includes((r.headers.get("Content-Type") ?? "").split(";")[0].toLowerCase())) {
        try { parseSupportApiEnvelope(r.status, await readSupportResponseText(r), false); }
        catch (error) { if (isSupportSessionExpired(error)) return; }
        if (r.status === 404) { missing.set(missKey, Date.now() + MISSING_TTL_MS); return; }
        throw new Error("avatar unavailable");
      }
      const blob=await r.blob(); if(controller.signal.aborted)return;
      objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);
    }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>{controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[path,version,epoch,retry]);
  return <span className="support-avatar" aria-hidden={readOnly || undefined} style={{display:"inline-flex",gap:4,alignItems:"center",flexShrink:0}}>{url?<img src={url} alt={`${name}头像`} width={size} height={size} style={{width:size,height:size,objectFit:"cover",borderRadius:"50%"}} onError={()=>{setUrl("");setFailed(true);}}/>:<span aria-label={`${name}姓名占位`} style={{width:size,height:size,borderRadius:"50%",display:"inline-grid",placeItems:"center",background:readOnly?"var(--rd-control)":"var(--v5-brand-soft)",color:readOnly?"var(--rd-text-2)":"var(--v5-ink)",...(readOnly?{boxShadow:"inset 0 0 0 1px var(--rd-line-strong)"}:null),fontSize:14}}>{placeholder ?? (name.trim().slice(0,1)||"?")}</span>}{failed&&!readOnly&&<button type="button" className="l-btn sm" aria-label={`重试${name}头像`} onClick={()=>setRetry(n=>n+1)}>重试</button>}</span>;
}
