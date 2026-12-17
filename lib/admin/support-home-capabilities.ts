import { useAdminAuth } from "@/lib/store/admin-auth";
import { supportRequest } from "./m-support-client";
import { usersRequest } from "./user360-client";

const features = ["B310", "B311", "B312", "B313", "B314", "B315", "B316", "B317"] as const;
export type SupportHomeCapability = typeof features[number];
export type CapabilityStatus = "supported" | "unsupported" | "failed";
export type Capabilities = Readonly<Partial<Record<SupportHomeCapability, CapabilityStatus>>>;

// 只在请求、校验和展示整条链都已接好后加入。后端声明并不授予读权。
const wired: readonly SupportHomeCapability[] = ["B316"];
export function capabilityStatus(feature: SupportHomeCapability, signals?: Capabilities): CapabilityStatus {
  return wired.includes(feature) ? signals?.[feature] ?? "failed" : "unsupported";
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

export async function readCapabilities(scope: "support" | "c1", signal?: AbortSignal): Promise<Capabilities> {
  const { session } = useAdminAuth.getState();
  const grants = scope === "support" ? ["service_m1_read", "service_m3_read"] : ["user_c1_read", "user_c1hub_read"];
  if (!grants.some(code => session?.authorities.includes(code))) return {};
  const timeout = AbortSignal.timeout(30_000);
  const init = { signal: signal ? AbortSignal.any([signal, timeout]) : timeout };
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

export async function readGrowthCapability(scope: "support" | "c1", signal?: AbortSignal) {
  return capabilityStatus("B316", await readCapabilities(scope, signal));
}
