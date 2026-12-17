import { useEffect, useRef } from "react";
import { create } from "zustand";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { supportRequest } from "./m-support-client";
import { usersRequest } from "./user360-client";

const features = ["B310", "B311", "B312", "B313", "B314", "B315", "B316", "B317"] as const;
export type SupportHomeCapability = typeof features[number];
export type CapabilityStatus = "supported" | "unsupported" | "failed";
export type Capabilities = Readonly<Partial<Record<SupportHomeCapability, CapabilityStatus>>>;

// 只在请求、校验和展示整条链都已接好后加入。后端声明并不授予读权。
const wired: readonly SupportHomeCapability[] = ["B310", "B311", "B312", "B313", "B314", "B315", "B316", "B317"];
export function capabilityStatus(feature: SupportHomeCapability, signals?: Capabilities): CapabilityStatus {
  return wired.includes(feature) ? signals?.[feature] ?? "failed" : "unsupported";
}

export function deviceColumnUnavailable(status?: CapabilityStatus) {
  if (!status) return "正在加载…";
  return status === "supported" ? undefined : status === "unsupported" ? "暂未开放" : "读取失败";
}

export function parseCapabilities(value: unknown, scope: "support" | "c1"): Capabilities {
  const row = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const result: Partial<Record<SupportHomeCapability, CapabilityStatus>> = {};
  for (const key of features) {
    if (scope === "c1" && key !== "B316") continue;
    const status = row[key];
    result[key] = status === "supported" || status === "unsupported" ? status : "failed";
  }
  return result;
}

type Scope = "support" | "c1";
type CapabilityRead = { epoch: number; data?: Capabilities; pending?: Promise<Capabilities> };
const useReads = create<Partial<Record<Scope, CapabilityRead>>>(() => ({}));

async function fetchCapabilities(scope: Scope): Promise<Capabilities> {
  const init = { signal: AbortSignal.timeout(30_000) };
  try {
    const data = scope === "support"
      ? await supportRequest("/support-workbench/capabilities", value => value, init)
      : await usersRequest<unknown>("/team-stats/capabilities", init);
    return parseCapabilities(data, scope);
  } catch {
    // 不探测业务接口，缺键、超时、拒读和旧路由都不是明确的 unsupported。
    return {};
  }
}

// authEpoch 在切账号、退出和授权变化时递增。共用请求由自身超时控制，不随某个页面卸载而取消。
function readCapabilities(scope: Scope, retry = false): Promise<Capabilities> {
  const { session, authEpoch: epoch } = useAdminAuth.getState();
  const grants = scope === "support" ? ["service_m1_read", "service_m3_read"] : ["user_c1_read", "user_c1hub_read"];
  if (!grants.some(code => session?.authorities.includes(code))) return Promise.resolve({});
  const cached = useReads.getState()[scope];
  const current = cached?.epoch === epoch ? cached : undefined;
  if (current?.pending) return current.pending;
  const data = current?.data;
  if (data && (!retry || !wired.some(key => (scope === "support" || key === "B316") && capabilityStatus(key, data) === "failed"))) return Promise.resolve(data);
  const pending = fetchCapabilities(scope).then(result => {
    if (useAdminAuth.getState().authEpoch === epoch) useReads.setState({ [scope]: { epoch, data: result } });
    return result;
  });
  useReads.setState({ [scope]: { epoch, data, pending } });
  return pending;
}

export async function readFirstPaymentCapability() {
  return capabilityStatus("B313", await readCapabilities("support"));
}

export async function readGrowthCapability(scope: Scope, retry = false) {
  return capabilityStatus("B316", await readCapabilities(scope, retry));
}

export function currentGrowthCapability(scope: Scope) {
  const cached = useReads.getState()[scope];
  if (cached?.epoch === useAdminAuth.getState().authEpoch && cached.data) return capabilityStatus("B316", cached.data);
}

export function useCapabilitySnapshot(scope: Scope) {
  const epoch = useAdminAuth(state => state.authEpoch);
  const cached = useReads(state => state[scope]);
  return cached?.epoch === epoch ? cached : undefined;
}

export function useCapabilities(scope: Scope, enabled: boolean, refreshKey = 0) {
  const epoch = useAdminAuth(state => state.authEpoch);
  const cached = useCapabilitySnapshot(scope);
  const current = enabled ? cached : undefined;
  const previous = useRef(refreshKey);
  useEffect(() => {
    if (enabled) void readCapabilities(scope, previous.current !== refreshKey);
    previous.current = refreshKey;
  }, [scope, enabled, epoch, refreshKey]);
  const data = current?.data;
  return { data, growth: data && capabilityStatus("B316", data), retrying: !!current?.pending,
    onRetry: () => { if (enabled) void readCapabilities(scope, true); } };
}
