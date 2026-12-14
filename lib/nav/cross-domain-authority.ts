import { requiredReadAuthority } from "@/lib/admin/cross-domain-authority";

/** Navigation-only targets do not extend B5's backend alert allowlist. */
export function navigationReadAuthority(path: string) {
  return path.split(/[?#]/, 1)[0] === "/platform/audit" ? "platform_a2_read" : requiredReadAuthority(path);
}
