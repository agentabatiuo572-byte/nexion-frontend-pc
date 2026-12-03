import { supportReaderScope } from "./session-role";
import type { AdminSession } from "@/lib/store/admin-auth";

export function advisorScopeCapabilities(
  session: Pick<AdminSession, "role" | "supportReadModes" | "supportScopedReader" | "authorities"> | null | undefined,
) {
  const scope = supportReaderScope(session?.supportScopedReader, session?.supportReadModes);
  const canReadD1 = session?.authorities.includes("finance_d1_read") ?? false;
  const canReadD2 = session?.authorities.includes("finance_d2_read") ?? false;
  const canReadE4 = session?.authorities.includes("device_e4_read") ?? false;
  const canReadAdvisorOptions = canReadD1 || canReadD2 || canReadE4;
  // B216 can ship before B215. Keep the advisor control's eligibility in that
  // session format without using it to enable the D1/D2 scoped view.
  const modes = session?.supportReadModes;
  const legacyAdvisorScope = session?.supportScopedReader === undefined
    && session?.role !== "superadmin" && session?.role !== "super" && !modes?.includes("ALL")
    && (session?.role === "support" || modes?.some((mode) => mode === "MANAGED" || mode === "PERSONAL"));
  const advisorScope = scope ?? supportReaderScope(legacyAdvisorScope, modes);
  const canFilterByAdvisor = advisorScope !== "PERSONAL";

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
      canReadOptions: canReadAdvisorOptions,
      d1: canReadD1 && canFilterByAdvisor,
      d2: canReadD2 && canFilterByAdvisor,
      e4: canReadE4 && canFilterByAdvisor,
      allowUnbound: advisorScope === null && canReadAdvisorOptions,
    },
  };
}
