import { supportReaderScope } from "./session-role";
import type { AdminSession } from "@/lib/store/admin-auth";

export function advisorScopeCapabilities(
  session: Pick<AdminSession, "role" | "supportReadModes" | "supportScopedReader" | "authorities"> | null | undefined,
) {
  const scope = supportReaderScope(session?.role, session?.supportReadModes, session?.supportScopedReader);
  const canReadD1 = session?.authorities.includes("finance_d1_read") ?? false;
  const canReadD2 = session?.authorities.includes("finance_d2_read") ?? false;
  const canReadE4 = session?.authorities.includes("device_e4_read") ?? false;
  const canFilterByAdvisor = scope !== "PERSONAL";

  return {
    scope,
    d1: {
      orderPayments: canReadD1,
      bankOrders: canReadD1,
      topupFlows: canReadD1,
      usdtDeposits: canReadD1,
      platformData: canReadD1 && scope === null,
    },
    d2: {
      list: canReadD2,
      detail: canReadD2,
      addressUsers: canReadD2,
      platformData: canReadD2 && scope === null,
    },
    // Apply this restriction on top of the page's existing precise action permissions.
    d1d2ReadOnly: scope !== null,
    advisorFilter: {
      d1: canReadD1 && canFilterByAdvisor,
      d2: canReadD2 && canFilterByAdvisor,
      e4: canReadE4 && canFilterByAdvisor,
      allowUnbound: scope === null && (canReadD1 || canReadD2 || canReadE4),
    },
  };
}
