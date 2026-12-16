import { useAdminAuth } from "@/lib/store/admin-auth";
import { discoverECommand, investigateECommand, type ECommandEvidence, type ECommandInvestigation, type ECommandLocator, type ECommandParseOptions } from "./e-command-investigation";
import { formatAdminApiError } from "./error-messages";
import type { PendingMutationRecord } from "./pending-mutation-store";

export type FundCommandOrigin = Omit<ECommandLocator, "commandKey"> & {
  bankOperator?: ECommandParseOptions["bankOperator"];
  readAuthority: "finance_d1_read" | "finance_d2_read" | "finance_d3_read" | "device_e4_read" | "emergency_j1_read" | "emergency_j2_read" | "emergency_j3_read" | "emergency_j4_read" | "risk_k1_read" | "bi_l1_read" | "finance_d5_read" | "finance_d6_read" | "finance_d7_read" | "content_i1_read" | "content_i2_read" | "content_i3_read" | "content_i6_read"
    | "network_f1_read" | "network_f2_read" | "network_f3_read" | "network_f4_read" | "network_f5_read"
    | "bi_l2_read" | "bi_l3_read" | "bi_l4_read" | "bi_l5_read" | "bi_l7_read" | "platform_a3_read" | "platform_a4_read" | "user_c1hub_read" | "user_c2_read" | "service_m4_read"
    | "content_i4_read" | "content_i5_read" | "content_i7_read" | "growth_h4_read" | "growth_h9_read";
};
export type FundCommandRecord = PendingMutationRecord & { commandOrigin?: FundCommandOrigin };
export type FundInvestigationOutcome = { receipt: ECommandInvestigation | null } | { error: string; backendMessage?: string };
/** D1 原样重试只接受本条命令最近一次明确查无的结果。无出处的旧记录沿用原恢复能力。 */
export function d1RetryQueryBlock(record?: FundCommandRecord, missingCommandKey?: string) {
  return record?.commandOrigin && record.commandKey !== missingCommandKey ? "先查询原操作，查不到再重试" : undefined;
}
export type FundInvestigationAccess = {
  canRead: boolean; canSubmit: boolean; requiredRole: "superadmin";
  requiredAuthorities: string[]; proposalReadAnyOf?: string[]; unavailableReason?: "MISSING_ORIGIN" | "UNSUPPORTED_SCOPE";
};

/** Persisted with the first request, never reconstructed using a later operator. */
export function fundCommandOrigin(originalMethod: FundCommandOrigin["originalMethod"], originalPath: string, readAuthority: FundCommandOrigin["readAuthority"]): FundCommandOrigin {
  return { originalMethod, originalPath, readAuthority, originalAdminId: String(useAdminAuth.getState().session?.adminId ?? "") };
}

export function fundInvestigationAccess(record: FundCommandRecord): FundInvestigationAccess {
  const session = useAdminAuth.getState().session;
  const origin = record.commandOrigin;
  const requiredAuthorities: string[] = ["platform_a2_unknown_investigate", ...(origin ? [origin.readAuthority] : [])];
  const proposal = origin?.originalPath === "/api/admin/platform/audit/operations";
  const proposalRead = !proposal || !!session?.authorities.some(code => ["platform_a2_read", "platform_a2_proposal_create"].includes(code));
  const unavailableReason = !origin ? "MISSING_ORIGIN" as const
    : /\/(?:cregis\/recover|bank\/requery)$/.test(origin.originalPath) ? "UNSUPPORTED_SCOPE" as const : undefined;
  const investigator = session?.role === "superadmin" && session.authorities.includes("platform_a2_unknown_investigate");
  const businessRead = !!origin && !!session?.authorities.includes(origin.readAuthority);
  return { requiredRole: "superadmin", requiredAuthorities, ...(proposal ? { proposalReadAnyOf: ["platform_a2_read", "platform_a2_proposal_create"] } : {}), unavailableReason,
    canRead: !unavailableReason && businessRead && proposalRead && (String(session?.adminId) === origin?.originalAdminId || !!investigator),
    canSubmit: !unavailableReason && businessRead && proposalRead && !!investigator };
}

/** Server-owned scope/hash/targets are discovered from the saved original locator. */
export async function checkFundCommand(record: FundCommandRecord, evidence?: ECommandEvidence, options?: ECommandParseOptions): Promise<ECommandInvestigation | null> {
  const access = fundInvestigationAccess(record);
  if (access.unavailableReason) throw new Error(formatAdminApiError(access.unavailableReason === "MISSING_ORIGIN"
    ? "INVESTIGATION_LEGACY_ORIGIN_UNPROVEN_REMAINS_LOCKED" : "INVESTIGATION_SCOPE_UNSUPPORTED", "INVESTIGATION_RECEIPT_UNREADABLE"));
  const origin = record.commandOrigin!;
  // Persistence is an untrusted boundary; malformed legacy metadata cannot bind another command.
  if (typeof origin.originalAdminId !== "string" || !/^[1-9]\d*$/.test(origin.originalAdminId) || !["POST", "PUT", "PATCH", "DELETE"].includes(origin.originalMethod)
    || typeof origin.originalPath !== "string" || !origin.originalPath.startsWith("/api/admin/")) throw new Error(formatAdminApiError("INVESTIGATION_ORIGINAL_LOCATOR_INVALID", "INVESTIGATION_RECEIPT_UNREADABLE"));
  if (evidence ? !access.canSubmit : !access.canRead) {
    const backendMessage = "COMMAND_INVESTIGATION_FORBIDDEN";
    throw Object.assign(new Error(formatAdminApiError(backendMessage, backendMessage)), { backendMessage });
  }
  const locator = { ...origin, commandKey: record.commandKey };
  const receiptOptions = origin.bankOperator ? { ...options, bankOperator: origin.bankOperator } : options;
  if (evidence) return investigateECommand(record, locator, evidence, origin.readAuthority, receiptOptions);
  return discoverECommand(locator, receiptOptions);
}

export { eCommandSettled as fundCommandSettled, eCommandResult as fundCommandResult,
  eCommandBatchResolved as fundCommandBatchResolved, eCommandCanConcludeRejected as fundCommandCanConcludeRejected } from "./e-command-investigation";
export type { ECommandEvidence as FundCommandEvidence, ECommandInvestigation as FundCommandInvestigation, ECommandBatch as FundCommandBatch } from "./e-command-investigation";
