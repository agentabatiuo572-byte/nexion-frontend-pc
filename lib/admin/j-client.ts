import { parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { GIFT_CODE_GATE, hasCompleteGateKeys, type J1GateKey } from "./j1-gates";
import { isDeterministicRejection, isIdempotencyOutcomeOpen, outcomeStaysUnknown } from "@/lib/admin/outcome-classification";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import { currentAdminOperator } from "@/lib/admin/current-operator";
import { createPendingMutationStore, createPendingRecovery, createSlotAttemptStore, isRetryExpired, ORIGINAL_UNKNOWN_TEXT, RETRY_EXPIRED_TEXT, type SlotAttemptRecord } from "@/lib/admin/pending-mutation-store";
import { explicitRejectionCode, isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { parseExportMaskingHeader, type ExportMasking } from "@/lib/admin/export-masking";
import { AdminAuthEpochChangedError, adminAuthActivityAllowed, adminAuthLifecycleEpoch } from "@/lib/admin/auth-lifecycle";
import { resetAdminSession } from "@/lib/admin/auth-session";
import { RETRY_REJECTED_TEXT } from "@/lib/admin/retry-rejected";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { createA2OperationProposal, fetchA2ProposalByKey, isA2OutcomeUncertainError, type A2OperationRow } from "@/lib/admin/a2-client";
import { canCreateRecoveryProposal } from "./abe-recovery-access";
import { checkFundCommand, fundCommandOrigin, fundCommandSettled, type FundCommandOrigin, type FundCommandEvidence } from "./fund-command-investigation";
import { discoverECommand, investigateECommand, type ECommandInvestigation } from "./e-command-investigation";

import { fetchDirectCommandReceipt } from "./direct-command-receipt";

type ApiResult<T> = {
  code?: number;
  message?: string;
  data?: T;
};

function idempotencyKey() {
  return `j-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createJEmergencyCommandKey() {
  return idempotencyKey();
}

export function canRequestJ1Restore(authorities: readonly string[]) {
  return authorities.includes("emergency_j1_gate_resume") && canCreateRecoveryProposal(authorities);
}

export type J2CommandContext = { overview: GeoBlockOverview; label: string };
export type J2CommandBody = {
  reason: string; operator: string; triggerBasis?: string;
  status?: "blocked" | "limited"; countries?: string[]; expectedCountries?: string[];
  mode?: "derived" | "explicit"; expectedMode?: "derived" | "explicit";
  source?: string; expectedSource?: string;
};
export type J2PendingCommand = SlotAttemptRecord & {
  geo: { path: string; method: string; body: string; context: J2CommandContext; commandOrigin?: FundCommandOrigin };
};
export type J3ConfigBody = {
  threshold: number; feedK4: boolean; expectedThreshold: number; expectedFeedK4: boolean;
  operator: string; reason: string;
};
export type J3PendingCommand = SlotAttemptRecord & {
  tamper: { path: "/tamper/alert-config"; method: "PUT"; body: string; input: J3ConfigBody; context: TamperAlertConfig; commandOrigin?: FundCommandOrigin };
};
type J3ReportInput = { window: TamperReport["window"]; operator: string; reason: string; masked?: boolean };
type J3ReportAttempt = SlotAttemptRecord & { input: J3ReportInput; maskingConflict?: true };
export type J4CommandContext =
  | { kind: "create"; fields: Record<string, string> }
  | { kind: "update"; playbook: Playbook; fields: Record<string, string> }
  | { kind: "drill"; playbook: Playbook }
  | { kind: "execute"; playbook: Playbook; emergency: boolean; fields: Record<string, string> }
  | { kind: "cancel" | "resume" | "rollback"; execution: SopExecution };
type J4ProposalInput = Parameters<typeof createA2OperationProposal>[0];
export type J4PendingCommand = SlotAttemptRecord & {
  sop: { path: string; method: string; body: string; context: J4CommandContext; commandOrigin?: FundCommandOrigin };
};
export type J4PendingProposal = SlotAttemptRecord & {
  sopProposal: { body: string; context: Extract<J4CommandContext, { kind: "execute" }>; accepted: boolean };
};
type EmergencyPendingCommand = SlotAttemptRecord & Pick<J3ReportAttempt, "maskingConflict"> & {
  geo?: J2PendingCommand["geo"]; tamper?: J3PendingCommand["tamper"];
  sop?: J4PendingCommand["sop"]; sopProposal?: J4PendingProposal["sopProposal"];
};
const J3_CONFIG_SLOT = "PUT /tamper/alert-config";
const J3_REPORT_PATH = "/tamper/reports";
const J3_REPORT_SLOT = `POST ${J3_REPORT_PATH}`;

function readJ3ReportInput(body: string): J3ReportInput | undefined {
  try {
    const input = JSON.parse(body) as Partial<J3ReportInput> | null;
    if (input && (input.window === "24h" || input.window === "7d" || input.window === "30d")
      && typeof input.operator === "string" && typeof input.reason === "string"
      && (input.masked === undefined || typeof input.masked === "boolean")) return input as J3ReportInput;
  } catch { return undefined; }
}
const isJ2WriteSlot = (slot: string) => /^(?:PUT \/geo-block\/(?:country-lists\/(?:blocked|limited)|endpoints\/[^/]+|edge-judge)|POST \/geo-block\/emergency-blocks)$/.test(slot);
const isJ2CountrySlot = (slot: string) => /^PUT \/geo-block\/countries\/[^/]+$/.test(slot);
const isJ4WriteSlot = (slot: string) => /^(?:POST \/sop\/playbooks|PUT \/sop\/playbooks\/[^/]+|POST \/sop\/playbooks\/[^/]+\/(?:drills|executions\/[^/]+\/(?:cancel|resume|rollback)))$/.test(slot);
export const j4ProposalSlot = (code: string) => `J4 PROPOSE ${code}`;
const isJ4Slot = (slot: string) => isJ4WriteSlot(slot) || slot.startsWith("J4 PROPOSE ");
// One instance owns every J emergency slot, including J4 proposals.
const emergencyCommands = createPendingMutationStore<EmergencyPendingCommand>({
  storageKey: "nexion-admin-j-emergency-commands-v1",
  retainExpiredRecords: (record) => isJ2WriteSlot(record.fingerprint) || isJ2CountrySlot(record.fingerprint)
    || record.fingerprint === J3_CONFIG_SLOT || record.fingerprint === J3_REPORT_SLOT || isJ4Slot(record.fingerprint),
  isValidRecord: (record) => {
    if (typeof record.inputFingerprint !== "string" || !record.inputFingerprint) return false;
    if (record.fingerprint === J3_REPORT_SLOT) {
      const input = readJ3ReportInput(record.inputFingerprint);
      return !!input && (record.maskingConflict === undefined || record.maskingConflict === true && input.masked !== false);
    }
    if (record.sop || record.sopProposal) {
      try {
        const saved = record.sop ?? record.sopProposal!;
        if (saved.body !== record.inputFingerprint) return false;
        const input = JSON.parse(saved.body);
        if (!input || typeof input !== "object" || Array.isArray(input)
          || typeof input.reason !== "string" || !input.reason.trim() || typeof input.operator !== "string") return false;
        const context = saved.context;
        if ("fields" in context && (!context.fields || Object.values(context.fields).some((value) => typeof value !== "string"))) return false;
        if (context.kind === "create" || context.kind === "update") {
          if (!["name", "scene", "owner", "sla", "emergencyTrack", "actionSeq", "notifyCampaignNo", "notifyTemplate", "rollback", "drillRequired"].every((key) => typeof context.fields[key] === "string")) return false;
          if (input.name !== context.fields.name.trim() || input.actionSeq !== context.fields.actionSeq
            || input.scene !== context.fields.scene || input.owner !== context.fields.owner || input.sla !== context.fields.sla
            || input.emergencyTrack !== (context.fields.emergencyTrack === "true")
            || input.notifyCampaignNo !== context.fields.notifyCampaignNo || input.notifyTemplate !== context.fields.notifyTemplate
            || input.rollback !== context.fields.rollback || input.drillRequired !== true) return false;
        }
        if ("playbook" in context) context.playbook = normalizeSopPlaybook(context.playbook);
        if ("execution" in context) context.execution = normalizeSopExecution(context.execution);
        if (record.sopProposal) {
          if (context.kind !== "execute" || typeof context.fields.triggerBasis !== "string" || typeof context.fields.triggerContext !== "string"
            || context.playbook.seq.some((_, index) => context.fields[`stepConfirm.${index}`] !== "true")
            || !Array.isArray(input.command?.params?.stepConfirmations)
            || input.command.params.stepConfirmations.length !== context.playbook.seq.length
            || input.command.params.stepConfirmations.some((confirmation: J4StepConfirmationInput, index: number) =>
              confirmation.step !== index + 1 || confirmation.domain !== context.playbook.seq[index].dom
              || confirmation.ref !== (context.playbook.seq[index].ref || "") || confirmation.confirmed !== true)
            || input.command.params.triggerBasis !== context.fields.triggerBasis || input.command.params.triggerContext !== context.fields.triggerContext) return false;
          return context.kind === "execute" && typeof record.sopProposal.accepted === "boolean"
            && record.fingerprint === j4ProposalSlot(context.playbook.code)
            && input.obj === context.playbook.code && input.sourceDomain === "J4"
            && input.command?.domain === "J" && input.command.op === "j4_playbook_execute"
            && input.command.params?.code === context.playbook.code
            && input.command.params.emergency === context.emergency
            && input.target?.domain === "J" && input.target.type === "playbook" && input.target.id === context.playbook.code;
        }
        const command = record.sop!;
        const origin = command.commandOrigin;
        if (origin !== undefined && (origin.originalMethod !== command.method || origin.originalPath !== `/api/admin/emergency${command.path}`
          || origin.readAuthority !== "emergency_j4_read" || typeof origin.originalAdminId !== "string" || !/^[1-9]\d*$/.test(origin.originalAdminId))) return false;
        if (context.kind === "update" && input.version !== context.playbook.version) return false;
        if ("execution" in context && !context.execution.executionId) return false;
        const code = "playbook" in context ? context.playbook.code : "execution" in context ? context.execution.code : "";
        const expected = context.kind === "create" ? "POST /sop/playbooks"
          : context.kind === "update" ? `PUT /sop/playbooks/${encodeURIComponent(code)}`
            : context.kind === "drill" ? `POST /sop/playbooks/${encodeURIComponent(code)}/drills`
              : "execution" in context ? `POST /sop/playbooks/${encodeURIComponent(code)}/executions/${encodeURIComponent(context.execution.executionId!)}/${context.kind}` : "";
        return record.fingerprint === expected && `${command.method} ${command.path}` === expected && isJ4WriteSlot(expected);
      } catch { return false; }
    }
    if (record.tamper) {
      try {
        const { path, method, body, input, context } = record.tamper;
        if (record.fingerprint !== J3_CONFIG_SLOT || path !== "/tamper/alert-config" || method !== "PUT"
          || body !== record.inputFingerprint || JSON.stringify(input) !== body
          || !Number.isInteger(input.threshold) || input.threshold < 1 || input.threshold > 100
          || !Number.isInteger(input.expectedThreshold) || input.expectedThreshold < 1 || input.expectedThreshold > 100
          || typeof input.feedK4 !== "boolean" || typeof input.expectedFeedK4 !== "boolean"
          || typeof input.reason !== "string" || input.reason.trim().length < 8 || input.reason.length > 200
          || typeof input.operator !== "string") return false;
        const alertConfig = normalizeTamperAlertConfig(context);
        if (alertConfig.threshold === null || alertConfig.threshold !== input.expectedThreshold || alertConfig.feedK4 !== input.expectedFeedK4) return false;
        const origin = record.tamper.commandOrigin;
        if (origin !== undefined && (origin.originalMethod !== "PUT" || origin.originalPath !== "/api/admin/emergency/tamper/alert-config"
          || origin.readAuthority !== "emergency_j3_read" || typeof origin.originalAdminId !== "string" || !/^[1-9]\d*$/.test(origin.originalAdminId))) return false;
        record.tamper.context = alertConfig;
        return true;
      } catch { return false; }
    }
    if (!record.geo) return true;
    try {
      const { path, method, body, context } = record.geo;
      if (`${method} ${path}` !== record.fingerprint || !isJ2WriteSlot(record.fingerprint)
        || typeof body !== "string" || body !== record.inputFingerprint
        || typeof context.label !== "string") return false;
      const origin = record.geo.commandOrigin;
      if (origin !== undefined && (origin.originalMethod !== method || origin.originalPath !== `/api/admin/emergency${path}`
        || origin.readAuthority !== "emergency_j2_read" || typeof origin.originalAdminId !== "string" || !/^[1-9]\d*$/.test(origin.originalAdminId))) return false;
      const input = JSON.parse(body);
      if (!input || typeof input !== "object" || Array.isArray(input)
        || typeof input.reason !== "string" || typeof input.operator !== "string"
        || input.triggerBasis !== undefined && typeof input.triggerBasis !== "string") return false;
      const overview = normalizeGeo(context.overview);
      if (path.endsWith("edge-judge")) {
        if (typeof input.source !== "string" || typeof input.expectedSource !== "string"
          || !overview.edge.sources.some((source) => source.value === input.source)) return false;
      } else {
        const codes = (value: unknown): value is string[] => Array.isArray(value)
          && value.every((cc) => typeof cc === "string" && /^[A-Z]{2}$/.test(cc));
        if (!codes(input.countries)) return false;
        if (path.includes("country-lists/")) {
          if (input.status !== path.split("/").at(-1) || !codes(input.expectedCountries)) return false;
        } else if (path.includes("endpoints/")) {
          if (!["derived", "explicit"].includes(input.mode) || !["derived", "explicit"].includes(input.expectedMode)
            || !codes(input.expectedCountries)
            || !overview.endpoints.some((entry) => entry.key === decodeURIComponent(path.split("/").at(-1)!))) return false;
        } else if (!input.countries.length || typeof input.triggerBasis !== "string") return false;
      }
      context.overview = overview;
      return true;
    } catch { return false; }
  },
});
const emergencyAttempts = createSlotAttemptStore({
  storageKey: "nexion-admin-j-emergency-commands-v1",
}, emergencyCommands);

export const listJ2PendingCommands = () => emergencyCommands.list().filter((record): record is J2PendingCommand => !!record.geo);
// Old J2 records lack the reason/body: preserve them for read-only investigation.
export const listJ2LegacyCommands = () => emergencyCommands.list().filter((record) => isJ2WriteSlot(record.fingerprint) && !record.geo);
// The single-country API has no current page action; expose its retained read-only records to the data layer.
export const listJ2CountryCommands = () => emergencyCommands.list().filter((record) => isJ2CountrySlot(record.fingerprint));
export const getJ2PendingCommand = (slot: string) => listJ2PendingCommands().find((record) => record.fingerprint === slot);
export const getJ3PendingCommand = () => emergencyCommands.list().find((record): record is J3PendingCommand => !!record.tamper);
export const getJ3LegacyCommand = () => emergencyCommands.list().find((record) => record.fingerprint === J3_CONFIG_SLOT && !record.tamper);
export const listJ4PendingCommands = () => emergencyCommands.list().filter((record): record is J4PendingCommand => !!record.sop
  && (!record.sop.commandOrigin || record.sop.commandOrigin.originalAdminId === String(useAdminAuth.getState().session?.adminId)));
export const listJ4PendingProposals = () => emergencyCommands.list().filter((record): record is J4PendingProposal => !!record.sopProposal);
export const listJ4LegacyCommands = () => emergencyCommands.list().filter((record) => isJ4WriteSlot(record.fingerprint) && !record.sop);
export const getJ4PendingCommand = (slot: string) => listJ4PendingCommands().find((record) => record.fingerprint === slot);
export const getJ4PendingProposal = (code: string) => listJ4PendingProposals().find((record) => record.fingerprint === j4ProposalSlot(code));

export const J4_TARGET_AUTHORITY: Record<string, string> = {
  J1: "emergency_j1_gate_kill", J2: "emergency_j2_emergency_block", C2: "user_c2_account_freeze",
  K1: "risk_k1_cluster_freeze", I3: "content_i3_write", I5: "content_i5_disclosure_publish",
};

export function j4CanWrite(context: J4CommandContext, grants: readonly string[]) {
  if (context.kind === "create" || context.kind === "update" || context.kind === "drill") return grants.includes("emergency_j4_write");
  if (!grants.includes("emergency_j4_playbook_execute")) return false;
  if (context.kind === "rollback") return grants.includes("emergency_j1_gate_resume");
  return context.kind !== "execute" || (grants.includes("platform_a2_write") || grants.includes("platform_a2_proposal_create"))
    && context.playbook.seq.every(step => !!J4_TARGET_AUTHORITY[step.dom] && grants.includes(J4_TARGET_AUTHORITY[step.dom]));
}

function j2WriteAuthority(path: string) {
  if (path.includes("country-lists/")) return "emergency_j2_country_manage";
  if (path.includes("endpoints/")) return "emergency_j2_write";
  return path.endsWith("edge-judge") ? "emergency_j2_edge_source_manage" : "emergency_j2_emergency_block";
}

export const jEmergencyRecovery = createPendingRecovery(emergencyCommands, {
  capability: record => record.fingerprint === J3_REPORT_SLOT ? "replay"
    : record.geo || record.tamper || record.sop || record.sopProposal ? "receipt" : "readback",
  hasApproval: record => !!record.sopProposal?.accepted,
  canReplay: record => {
    const auth = useAdminAuth.getState(), grants = auth.session?.authorities;
    if (!auth.isAuthenticated || auth.logoutPending || auth.logoutUnknown || auth.session?.passwordChangeRequired || !grants) return false;
    if (record.fingerprint === J3_REPORT_SLOT) return !record.maskingConflict && grants.includes("emergency_j3_export");
    const context = record.sop?.context ?? record.sopProposal?.context;
    if (context) return !record.sopProposal?.accepted && j4CanWrite(context, grants);
    if (record.geo) return grants.includes(j2WriteAuthority(record.geo.path));
    return !!record.tamper && grants.includes("emergency_j3_alert_config");
  },
  explicitRejectionCode,
});

export function jEmergencyRetryBlocked(record: SlotAttemptRecord) {
  const state = jEmergencyRecovery.state(record);
  if (state.replayRejection) return RETRY_REJECTED_TEXT;
  if (state.expired) return RETRY_EXPIRED_TEXT;
  return state.replayBlock ? "请查询原操作" : undefined;
}

export function retryJ4Command(record: J4PendingCommand) {
  return jEmergencyRecovery.replay(record, async saved => {
    if (!saved.sop) throw new Error("EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE");
    await apiRequest(saved.sop.path, { method: saved.sop.method, headers: { "Idempotency-Key": saved.commandKey }, body: saved.sop.body }, undefined, undefined, saved.sop.context, saved.commandKey);
  });
}

function validateJ4ProposalTicket(row: A2OperationRow, record: J4PendingProposal) {
  // 111e00cd ticketMetadata returns the persisted command op for all command tickets.
  // Mine is set by the authenticated maker lookup, not inferred from display names.
  if (!row.id || !row.mine || row.obj !== record.sopProposal.context.playbook.code
    || row.operationCode !== "j4_playbook_execute" || row.type !== "sos"
    || !["pending", "approved", "rejected", "withdrawn", "expired"].includes(row.rawStatus ?? "")) {
    throw new EmergencyOutcomeUncertainError(formatAdminApiError("J4_PROPOSAL_RECEIPT_INVALID", "J4_PROPOSAL_RECEIPT_INVALID"));
  }
  return row;
}

export async function queryJ4Proposal(record: J4PendingProposal) {
  const result = await jEmergencyRecovery.query(record, async saved => {
    if (!saved.sopProposal) throw new Error("EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE");
    const row = await fetchA2ProposalByKey(saved.commandKey, true);
    if (!row) {
      if (saved.sopProposal.accepted) throw new Error("J4_PROPOSAL_STATUS_UNAVAILABLE");
      return { conclusion: "not-found", row } as const;
    }
    validateJ4ProposalTicket(row, { ...saved, sopProposal: saved.sopProposal });
    return { conclusion: row.status === "pending" ? "unknown" : row.status === "approved" ? "succeeded" : "not-executed", row } as const;
  });
  if (!result) return null;
  if (result.row?.status === "pending") emergencyCommands.remember(record.fingerprint, record.commandKey, { ...record, sopProposal: { ...record.sopProposal, accepted: true } });
  else if (result.row) jEmergencyRecovery.settleFromQuery(record, result.conclusion);
  return result.row;
}

export async function submitJ4Proposal(input: J4ProposalInput, commandKey: string, context: Extract<J4CommandContext, { kind: "execute" }>, observe?: (record: J4PendingProposal, row: A2OperationRow) => void) {
  if (getJ4PendingProposal(context.playbook.code)) throw new Error("J4_ORIGINAL_PENDING");
  const slot = j4ProposalSlot(context.playbook.code);
  const body = JSON.stringify(input);
  emergencyCommands.remember(slot, commandKey, { inputFingerprint: body, sopProposal: { body, context, accepted: false } });
  if (!emergencyCommands.isDurablyStored(slot, commandKey)) {
    emergencyCommands.forget(slot, commandKey);
    throw new Error("EMERGENCY_IDEMPOTENCY_STORE_UNAVAILABLE");
  }
  const original = getJ4PendingProposal(context.playbook.code)!;
  await sendJ4Proposal(original, false);
  const row = await queryJ4Proposal(original);
  if (row) observe?.(original, row);
  return row;
}

async function sendJ4Proposal(original: J4PendingProposal, recovering: boolean) {
  const { commandKey, fingerprint: slot } = original;
  if (!j4CanWrite(original.sopProposal.context, useAdminAuth.getState().session?.authorities ?? [])) throw new Error("ACCESS_DENIED");
  if (isRetryExpired(original)) throw new Error(RETRY_EXPIRED_TEXT);
  try {
    const row = await createA2OperationProposal(JSON.parse(original.sopProposal.body), commandKey, true);
    validateJ4ProposalTicket(row, original);
  } catch (error) {
    const failure = error as { status?: number; backendMessage?: string } | null;
    const rejected = !isA2OutcomeUncertainError(error) && !isEmergencyOutcomeUncertain(error)
        && !isIdempotencyOutcomeOpen(failure?.backendMessage)
        && isDeterministicRejection(failure?.status ?? 0);
    if (!recovering && rejected) emergencyCommands.forget(slot, commandKey);
    throw error;
  }
  // A replayed create receipt is historical. Persist acceptance, then query current status.
  emergencyCommands.remember(slot, commandKey, { ...original, sopProposal: { ...original.sopProposal, accepted: true } });
}

export async function retryJ4Proposal(record: J4PendingProposal) {
  await jEmergencyRecovery.replay(record, saved => {
    if (!saved.sopProposal) throw new Error("EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE");
    return sendJ4Proposal({ ...saved, sopProposal: saved.sopProposal }, true);
  });
  return queryJ4Proposal(record);
}

export function retryJ3Command(record: J3PendingCommand) {
  return jEmergencyRecovery.replay(record, async saved => {
    if (!saved.tamper) throw new Error("EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE");
    await apiRequest(saved.tamper.path, { method: saved.tamper.method, headers: { "Idempotency-Key": saved.commandKey }, body: saved.tamper.body }, undefined, saved.tamper.context, undefined, saved.commandKey);
  });
}

async function queryEmergency(record: SlotAttemptRecord, authority: FundCommandOrigin["readAuthority"], scope: (saved: EmergencyPendingCommand) => string | undefined, evidence?: FundCommandEvidence) {
  const result = await jEmergencyRecovery.query(record, async saved => {
    const origin = saved.geo?.commandOrigin ?? saved.tamper?.commandOrigin ?? saved.sop?.commandOrigin;
    const actorId = useAdminAuth.getState().session?.adminId;
    if (!actorId) throw new Error("ADMIN_AUTH_REQUIRED");
    const [method, path] = saved.fingerprint.split(" ");
    const locator = { commandKey: saved.commandKey, originalMethod: method as "PUT" | "POST",
      originalPath: `/api/admin/emergency${path}`, originalAdminId: String(actorId) };
    const receipt: ECommandInvestigation | null = origin ? await checkFundCommand({ ...saved, commandOrigin: origin }, evidence)
      : evidence ? await investigateECommand(saved, locator, evidence, authority) : await discoverECommand(locator);
    if (fundCommandSettled(receipt)) return { receipt, conclusion: receipt?.originalStatus === "CONFIRMED_NOT_EXECUTED" ? "not-executed"
      : receipt?.originalStatus === "CONFIRMED_REJECTED" ? "rejected" : "succeeded" } as const;
    const exactScope = !receipt && !evidence ? scope(saved) : undefined;
    const status = exactScope ? await fetchDirectCommandReceipt(exactScope.toUpperCase().replace(/[^A-Z0-9_.:-]/g, "_"), saved.commandKey, actorId) : undefined;
    return { receipt, conclusion: status === "NOT_FOUND" ? "not-found" : "unknown" } as const;
  });
  if (!result) return null;
  jEmergencyRecovery.settleFromQuery(record, result.conclusion);
  return result.receipt;
}

/** The older shared-journal record has no request snapshot and can only be settled by its receipt. */
export function settleJ3LegacyCommand(record: SlotAttemptRecord, receipt: ECommandInvestigation) {
  const saved = getJ3LegacyCommand();
  if (saved?.commandKey !== record.commandKey || saved.commandOwnerId !== receipt.originalAdminId
    || receipt.commandKey !== record.commandKey || receipt.scope !== "J3_ALERT_CONFIG"
    || receipt.originalMethod !== "PUT" || receipt.originalPath !== "/api/admin/emergency/tamper/alert-config" || !fundCommandSettled(receipt)) return;
  emergencyCommands.forget(saved.fingerprint, saved.commandKey);
}
export function queryJ3Command(record: SlotAttemptRecord, evidence?: FundCommandEvidence) {
  return queryEmergency(record, "emergency_j3_read", saved => saved.tamper ? "J3_ALERT_CONFIG" : undefined, evidence);
}

export function getJ3ReportAttempt(): J3ReportAttempt | undefined {
  const record = emergencyCommands.list().find(row => row.fingerprint === J3_REPORT_SLOT);
  if (!record) return;
  const input = readJ3ReportInput(record.inputFingerprint);
  if (input) return { ...record, input };
}

export function retryJ3Report(original: J3ReportAttempt) {
  return jEmergencyRecovery.replay(original, saved => sendJ3Report(saved.inputFingerprint, saved.commandKey, saved.commandKey));
}

export function getJ3ReportReleaseSnapshot(original: J3ReportAttempt) {
  const saved = getJ3ReportAttempt();
  if (saved?.commandKey !== original.commandKey) return;
  const state = jEmergencyRecovery.state(original);
  if (state.busy || state.replayBlock === "missing") return;
  if (saved.maskingConflict || state.replayRejection) return JSON.stringify(saved);
}

export function releaseJ3ReportAfterReview(original: J3ReportAttempt) {
  if (!getJ3ReportReleaseSnapshot(original)) return false;
  return jEmergencyRecovery.settleAcknowledged(original);
}

export function isJ3ExportSessionCurrent(adminId: number | undefined, authEpoch: number) {
  const auth = useAdminAuth.getState();
  return adminId !== undefined && auth.session?.adminId === adminId && auth.authEpoch === authEpoch
    && auth.isAuthenticated && !auth.logoutPending && !auth.logoutUnknown && adminAuthActivityAllowed()
    && auth.session.authorities.includes("emergency_j3_export");
}

export function retryJ2Command(record: J2PendingCommand) {
  return jEmergencyRecovery.replay(record, async saved => {
    if (!saved.geo) throw new Error("EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE");
    await apiRequest(saved.geo.path, { method: saved.geo.method, headers: { "Idempotency-Key": saved.commandKey }, body: saved.geo.body }, saved.geo.context, undefined, undefined, saved.commandKey);
  });
}

export function queryJ2Command(record: SlotAttemptRecord, evidence?: FundCommandEvidence) {
  return queryEmergency(record, "emergency_j2_read", saved => {
    if (!saved.geo) return;
    const { path } = saved.geo;
    const key = decodeURIComponent(path.split("/").at(-1)!);
    if (path.includes("/country-lists/")) return `J2_COUNTRY_LIST:${key}`;
    if (path.includes("/endpoints/")) return `J2_ENDPOINT:${key}`;
    return path.endsWith("/edge-judge") ? "J2_EDGE_SOURCE" : "J2_EMERGENCY_BLOCK";
  }, evidence);
}

export function queryJ4Command(record: SlotAttemptRecord, evidence?: FundCommandEvidence) {
  return queryEmergency(record, "emergency_j4_read", saved => {
    const context = saved.sop?.context;
    if (!context) return;
    if (context.kind === "create") return "J4_PLAYBOOK_CREATE";
    if (context.kind === "drill" || context.kind === "update") return `J4_PLAYBOOK_${context.kind.toUpperCase()}:${context.playbook.code}`;
    if ("execution" in context) return `J4_PLAYBOOK_${context.kind.toUpperCase()}:${context.execution.executionId}`;
  }, evidence);
}

function emergencyInputFingerprint(body: BodyInit | null | undefined) {
  if (typeof body !== "string") return body == null ? "" : String(body);
  try {
    const parsed = JSON.parse(body) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return body;
    const canonical = { ...(parsed as Record<string, unknown>) };
    // Legacy non-J2 callers retain their existing fingerprint behavior.
    // J2 uses the complete saved body, including reason and operator.
    delete canonical.reason;
    delete canonical.operator;
    return JSON.stringify(canonical);
  } catch {
    return body;
  }
}

export class EmergencyOutcomeUncertainError extends Error {
  constructor(message = "应急控制服务返回了无法确认的内容") {
    super(message);
    this.name = "EmergencyOutcomeUncertainError";
  }
}

export function isEmergencyOutcomeUncertain(error: unknown) {
  return error instanceof EmergencyOutcomeUncertainError
    || (error instanceof Error && error.name === "EmergencyOutcomeUncertainError");
}

async function apiRequest<T>(path: string, options?: RequestInit & {
  readResponseHeaders?: (headers: Headers) => void;
  assertResponseSession?: () => void;
}, geoContext?: J2CommandContext, tamperContext?: TamperAlertConfig, sopContext?: J4CommandContext, replayKey?: string): Promise<T> {
  const { readResponseHeaders, assertResponseSession, ...init } = options ?? {};
  const headers = new Headers(init.headers);
  const method = (init.method ?? "GET").toUpperCase();
  const isWrite = method !== "GET" && method !== "HEAD";
  const writeSlot = `${method} ${path}`;
  const isJ1AutoRuleWrite = method === "PATCH" && path.startsWith("/kill-switches/auto-rules/");
  const isJ2Write = isWrite && isJ2WriteSlot(writeSlot);
  const isJ3Config = isWrite && writeSlot === J3_CONFIG_SLOT;
  const isJ3Report = writeSlot === J3_REPORT_SLOT;
  const isJ4Write = isWrite && isJ4WriteSlot(writeSlot);
  let isOriginalRetry = false;
  const inputFingerprint = emergencyInputFingerprint(init?.body);
  if (init?.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (isWrite) {
    const providedCommandKey = headers.get("Idempotency-Key");
    if (isJ2Write) {
      if (listJ2LegacyCommands().some((record) => record.fingerprint === writeSlot)) {
        throw new EmergencyOutcomeUncertainError(formatAdminApiError("EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE", "EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE"));
      }
      const saved = getJ2PendingCommand(writeSlot);
      isOriginalRetry = !!saved;
      if (saved && replayKey !== saved.commandKey) throw new Error(ORIGINAL_UNKNOWN_TEXT);
      if (saved && isRetryExpired(saved)) throw new Error(RETRY_EXPIRED_TEXT);
      if (saved && (saved.commandKey !== providedCommandKey || saved.geo.body !== init?.body)) {
        throw new EmergencyOutcomeUncertainError("原操作结果未知，请按原操作重试或查询原操作");
      }
      if (!saved) {
        if (!geoContext || typeof init?.body !== "string") throw new Error("EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE");
        const commandKey = providedCommandKey || idempotencyKey();
        emergencyCommands.remember(writeSlot, commandKey, { inputFingerprint: init.body, geo: { path, method, body: init.body, context: geoContext,
          commandOrigin: fundCommandOrigin(method as "PUT" | "POST", `/api/admin/emergency${path}`, "emergency_j2_read") } });
        headers.set("Idempotency-Key", commandKey);
      }
      const original = getJ2PendingCommand(writeSlot)!;
      if (!emergencyCommands.isDurablyStored(writeSlot, original.commandKey)) {
        if (!saved) emergencyCommands.forget(writeSlot, original.commandKey);
        throw new Error(saved ? "EMERGENCY_ORIGINAL_RETRY_STORAGE_UNAVAILABLE" : "EMERGENCY_IDEMPOTENCY_STORE_UNAVAILABLE");
      }
    } else if (isJ3Config) {
      if (getJ3LegacyCommand()) throw new EmergencyOutcomeUncertainError(formatAdminApiError("EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE", "EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE"));
      const saved = getJ3PendingCommand();
      isOriginalRetry = !!saved;
      if (saved && replayKey !== saved.commandKey) throw new Error(ORIGINAL_UNKNOWN_TEXT);
      if (saved && isRetryExpired(saved)) throw new Error(RETRY_EXPIRED_TEXT);
      if (saved && (saved.commandKey !== providedCommandKey || saved.tamper.body !== init?.body)) {
        throw new EmergencyOutcomeUncertainError("原操作结果未知，请按原操作重试或查询原操作");
      }
      if (!saved) {
        if (!tamperContext || typeof init?.body !== "string") throw new Error("EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE");
        const commandKey = providedCommandKey || idempotencyKey();
        emergencyCommands.remember(writeSlot, commandKey, {
          inputFingerprint: init.body,
          tamper: { path: "/tamper/alert-config", method: "PUT", body: init.body, input: JSON.parse(init.body), context: tamperContext,
            commandOrigin: fundCommandOrigin("PUT", "/api/admin/emergency/tamper/alert-config", "emergency_j3_read") },
        });
        headers.set("Idempotency-Key", commandKey);
      }
      const original = getJ3PendingCommand();
      if (!original || !emergencyCommands.isDurablyStored(writeSlot, original.commandKey)) {
        if (!saved) emergencyCommands.forget(writeSlot, headers.get("Idempotency-Key")!);
        throw new Error(saved ? "EMERGENCY_ORIGINAL_RETRY_STORAGE_UNAVAILABLE" : "EMERGENCY_IDEMPOTENCY_STORE_UNAVAILABLE");
      }
    } else if (isJ4Write) {
      if (listJ4LegacyCommands().some((record) => record.fingerprint === writeSlot)) throw new EmergencyOutcomeUncertainError(formatAdminApiError("EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE", "EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE"));
      const saved = getJ4PendingCommand(writeSlot);
      isOriginalRetry = !!saved;
      if (saved && replayKey !== saved.commandKey) throw new Error(ORIGINAL_UNKNOWN_TEXT);
      if (saved && isRetryExpired(saved)) throw new Error(RETRY_EXPIRED_TEXT);
      if (saved && (saved.commandKey !== providedCommandKey || saved.sop.body !== init?.body)) throw new EmergencyOutcomeUncertainError("原操作结果未知，请按原操作重试或查询原操作");
      const commandKey = providedCommandKey || idempotencyKey();
      if (!saved) {
        if (!sopContext || typeof init?.body !== "string") throw new Error("EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE");
        emergencyCommands.remember(writeSlot, commandKey, { inputFingerprint: init.body, sop: { path, method, body: init.body, context: sopContext,
          commandOrigin: fundCommandOrigin(method as "PUT" | "POST", `/api/admin/emergency${path}`, "emergency_j4_read") } });
      }
      if (!emergencyCommands.isDurablyStored(writeSlot, commandKey)) {
        if (!saved) emergencyCommands.forget(writeSlot, commandKey);
        throw new Error(saved ? "EMERGENCY_ORIGINAL_RETRY_STORAGE_UNAVAILABLE" : "EMERGENCY_IDEMPOTENCY_STORE_UNAVAILABLE");
      }
      headers.set("Idempotency-Key", commandKey);
    } else if (isJ3Report) {
      const saved = getJ3ReportAttempt();
      if (saved ? replayKey !== saved.commandKey || providedCommandKey !== saved.commandKey || saved.inputFingerprint !== init.body : replayKey) {
        throw new Error("EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE");
      }
      const commandKey = providedCommandKey || idempotencyKey();
      if (!saved) emergencyCommands.remember(writeSlot, commandKey, { inputFingerprint: String(init.body ?? "") });
      if (!emergencyCommands.isDurablyStored(writeSlot, commandKey)) {
        if (!saved) emergencyCommands.forget(writeSlot, commandKey);
        throw new Error(saved ? "EMERGENCY_ORIGINAL_RETRY_STORAGE_UNAVAILABLE" : "EMERGENCY_IDEMPOTENCY_STORE_UNAVAILABLE");
      }
      headers.set("Idempotency-Key", commandKey);
    } else {
      const fingerprint = inputFingerprint;
      const saved = emergencyAttempts.list().find(record => record.fingerprint === writeSlot && record.inputFingerprint === fingerprint);
      const commandKey = emergencyAttempts.resolve(
        writeSlot,
        fingerprint,
        () => providedCommandKey || idempotencyKey(),
      );
      if (!emergencyAttempts.isDurablyStored(writeSlot, fingerprint, commandKey)) {
        if (!saved) emergencyAttempts.forget(writeSlot);
        throw new Error(saved ? "EMERGENCY_ORIGINAL_RETRY_STORAGE_UNAVAILABLE" : "EMERGENCY_IDEMPOTENCY_STORE_UNAVAILABLE");
      }
      headers.set("Idempotency-Key", commandKey);
    }
  }
  let res: Response;
  try {
    res = await guardedFetch(`/api/admin/emergency${path}`, {
      ...init,
      headers,
      cache: "no-store",
    });
  } catch {
    const message = "无法连接应急控制服务，未收到执行结果";
    throw isWrite
      ? new EmergencyOutcomeUncertainError(message)
      : new Error("无法连接应急控制服务，请检查网络后重试");
  }
  if (isJ3Report && res.status === 401) {
    assertResponseSession?.();
    resetAdminSession();
    throw new AdminAuthEpochChangedError();
  }
  let text: string;
  try {
    text = await res.text();
  } catch {
    const message = "应急控制服务连接中断，没收到完整的执行结果";
    throw isWrite ? new EmergencyOutcomeUncertainError(message) : new Error("应急控制服务连接中断，没有读到完整数据，请稍后重试");
  }
  assertResponseSession?.();
  let payload: ApiResult<T> = {};
  try {
    payload = text ? (JSON.parse(text) as ApiResult<T>) : {};
  } catch {
    const message = `应急控制服务返回了无法确认的内容（HTTP ${res.status}）`;
    if (isWrite) throw new EmergencyOutcomeUncertainError(message);
    throw new Error(path === "/sop/playbooks" ? "J4_RESPONSE_INVALID" : `${message}，请稍后重试。`);
  }
  if ((isJ1AutoRuleWrite || isJ4Write || path === "/sop/playbooks" || path.startsWith("/tamper/")) && (!payload || typeof payload !== "object" || Array.isArray(payload)
    || typeof payload.code !== "number" || payload.message !== undefined && typeof payload.message !== "string")) {
    throw isWrite ? new EmergencyOutcomeUncertainError("应急控制服务返回了无法确认的内容") : new Error(path.startsWith("/sop/") ? "J4_RESPONSE_INVALID" : "J3_RESPONSE_INVALID");
  }
  const requestFailed = !res.ok || (isWrite
    ? payload.code !== 0
    : payload.code !== undefined && payload.code >= 400);
  if ((isJ2Write || isJ3Config || isJ4Write) && (requestFailed || res.headers.get("X-Nexion-Upstream-Outcome") === "unknown")) {
    const error = Object.assign(new Error(formatAdminApiError(payload.message, `EMERGENCY_API_${res.status}`)), {
      status: res.ok && typeof payload.code === "number" ? payload.code : res.status,
      reasonCode: payload.message,
      unknownOutcome: res.headers.get("X-Nexion-Upstream-Outcome") === "unknown",
    });
    const partialExecution = isJ4Write && payload.message?.startsWith("J4_EXECUTION_PARTIAL:");
    const rejected = !partialExecution && (isOriginalRetry ? isExplicitRejection(error)
      : !error.unknownOutcome && !isIdempotencyOutcomeOpen(payload.message)
        && isDeterministicRejection(res.status, payload.code));
    if (res.status !== 401 && (payload.code === 401 || payload.message === "ADMIN_AUTH_REQUIRED")) {
      useAdminAuth.getState().signOut();
    }
    if (rejected) {
      if (!isOriginalRetry) emergencyCommands.forget(writeSlot, headers.get("Idempotency-Key")!);
      throw error;
    }
    // 5xx 的通用中文是给读取失败写的（请稍后重新加载）；写入没收到确定结果时换成结果未知的说法。
    throw Object.assign(new EmergencyOutcomeUncertainError(res.status >= 500 ? "结果未知：没收到确定结果，原操作可能已经生效。请查询原操作，或按原操作重试。" : error.message), { reasonCode: payload.message });
  }
  if (isWrite && (res.headers.get("X-Nexion-Upstream-Outcome") === "unknown"
    || (requestFailed && (outcomeStaysUnknown(res.status, payload.code) || isIdempotencyOutcomeOpen(payload.message)
      || (isJ1AutoRuleWrite || isJ3Report) && (payload.code ?? res.status) >= 500
      || isJ3Report && (res.status === 408 || payload.code === 408))))) {
    // unknown 头只是增强信号,不再是唯一保险丝:5xx 同样归结果未知,让调用方看到「结果未确认」
    // 而不是「失败」——冠失败会诱导运营换渠道重做,而应急止血动作(kill-switch / 地域封锁)
    // 重复执行的代价极高。
    throw new EmergencyOutcomeUncertainError(
      "应急控制服务连接在提交后中断，结果未知",
    );
  }
  if (requestFailed) {
    // The recovery caller still needs the saved J3 report to record a replay rejection.
    if (isWrite && (!isJ3Report || !replayKey)) emergencyAttempts.forget(writeSlot);
    if (isWrite && res.status !== 401 && (payload.code === 401 || payload.message === "ADMIN_AUTH_REQUIRED")) {
      useAdminAuth.getState().signOut();
    }
    const status = (isJ1AutoRuleWrite || isJ3Report) && res.ok ? payload.code ?? res.status : res.status;
    throw Object.assign(new Error(formatAdminApiError(payload.message, `EMERGENCY_API_${res.status}`, isWrite ? "write" : "read")), { status, reasonCode: payload.message });
  }
  if (isJ4Write) {
    // A successful J4 response is a complete sopOverview, not an empty acknowledgement.
    try { normalizeSop(payload.data); }
    catch { throw new EmergencyOutcomeUncertainError(formatAdminApiError("J4_RESPONSE_INVALID", "J4_RESPONSE_INVALID")); }
  }
  if (isJ2Write || isJ3Config || isJ4Write) emergencyCommands.forget(writeSlot, headers.get("Idempotency-Key")!);
  // The J3 report remains pending until its caller validates the result.
  else if (isWrite && !isJ3Report) emergencyAttempts.forget(writeSlot);
  readResponseHeaders?.(res.headers);
  return payload.data as T;
}

async function contentApiRequest<T>(path: string): Promise<T> {
  const res = await guardedFetch(`/api/admin/content${path}`, {
    cache: "no-store",
  });
  const text = await res.text();
  let payload: ApiResult<T> = {};
  try {
    payload = text ? (JSON.parse(text) as ApiResult<T>) : {};
  } catch {
    throw new Error(`读到的内容无法识别（HTTP ${res.status}），请稍后重试。`);
  }
  if (!res.ok || (payload.code !== undefined && payload.code >= 400)) {
    throw new Error(formatAdminApiError(payload.message, `CONTENT_API_${res.status}`, "read"));
  }
  return payload.data as T;
}

function withReason<T extends Record<string, unknown>>(body: T, reason: string, operator = currentAdminOperator()) {
  return { ...body, operator: operator || currentAdminOperator(), reason };
}

function rows<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function requiredRows<T>(value: unknown, field: string): T[] {
  if (!Array.isArray(value)) {
    throw new Error(`J_DOMAIN_FIELD_REQUIRED:${field}`);
  }
  return value as T[];
}

function requiredRecordRows(value: unknown, field: string) {
  return requiredRows<unknown>(value, field).map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`J_DOMAIN_FIELD_REQUIRED:${field}.${index}`);
    }
    return item as Record<string, unknown>;
  });
}

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function str(value: unknown, fallback = "") {
  return typeof value === "string" ? value : value == null ? fallback : String(value);
}

function num(value: unknown, fallback = 0) {
  if (typeof value === "number") return value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function requiredNum(value: unknown, field: string) {
  const parsed = typeof value === "number"
    ? value
    : typeof value === "string" && /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value.trim())
      ? Number(value.trim())
      : Number.NaN;
  if (!Number.isFinite(parsed)) {
    throw new Error(`J_DOMAIN_FIELD_REQUIRED:${field}`);
  }
  return parsed;
}

function bool(value: unknown, fallback = false) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value === "true" || value === "enabled" || value === "on";
  return fallback;
}

function requiredBool(value: unknown, field: string) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "1", "on", "enabled", "enable"].includes(normalized)) return true;
    if (["false", "0", "off", "disabled", "disable"].includes(normalized)) return false;
  }
  throw new Error(`J_DOMAIN_FIELD_REQUIRED:${field}`);
}

function requiredText(value: unknown, field: string) {
  const normalized = str(value).trim();
  if (!normalized) throw new Error(`J_DOMAIN_FIELD_REQUIRED:${field}`);
  return normalized;
}

/** 暂不可用的业务开关。代码都留着，以后恢复这项，删掉对应这一行就行。 */
export const UNAVAILABLE_GATES: Record<string, { note: string; detail: string }> = {
  staking: { note: "App 已下线质押功能", detail: "App 已下线质押功能，这一项暂不可用。" },
};

/** 业务开关的显示顺序（产品 2026-11-07）：提现、试用、兑换、创世节点、礼品码、质押；暂不可用的永远排最后。紧急停用开关和今日概览都按它排。 */
const GATE_DISPLAY_ORDER: readonly string[] = ["withdraw", "trial", "exchange", "genesis", GIFT_CODE_GATE.key, "staking"];
export const byGateDisplayOrder = (a: string, b: string) =>
  Number(!!UNAVAILABLE_GATES[a]) - Number(!!UNAVAILABLE_GATES[b]) || GATE_DISPLAY_ORDER.indexOf(a) - GATE_DISPLAY_ORDER.indexOf(b);

const J1_EMERGENCY_SLA_IDS = ["autoConfirmMins", "recoverGate"] as const;
const J1_AUTO_RULE_IDS = ["withdrawSurge", "maturityGap", "tamperCluster", "regulatoryDirective"] as const;
const J1_GATE_SEMANTICS: Record<string, { coveragePrecheckRequired: boolean; coverageImpactCategory: "immediate" | "delayed" | "none" }> = {
  withdraw: { coveragePrecheckRequired: true, coverageImpactCategory: "immediate" },
  staking: { coveragePrecheckRequired: true, coverageImpactCategory: "delayed" },
  genesis: { coveragePrecheckRequired: true, coverageImpactCategory: "immediate" },
  exchange: { coveragePrecheckRequired: true, coverageImpactCategory: "immediate" },
  trial: { coveragePrecheckRequired: false, coverageImpactCategory: "none" },
  [GIFT_CODE_GATE.key]: GIFT_CODE_GATE,
};

function contractError(field: string): never {
  throw new Error(`收到的数据不完整（字段：${field}），请刷新重试；一直出现请联系值班人员。`);
}

function strArray(value: unknown) {
  return Array.isArray(value) ? value.map((item) => str(item)).filter(Boolean) : [];
}

function requiredStringArray(value: unknown, field: string) {
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => typeof item !== "string")) {
    contractError(field);
  }
  const values = value as string[];
  if (!values.some((item) => item.trim())) {
    contractError(field);
  }
  return values;
}

function requiredStringArrayAllowEmpty(value: unknown, field: string) {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) {
    contractError(field);
  }
  return value as string[];
}

function exactRowIds(rows: Record<string, unknown>[], expectedIds: readonly string[], field: string) {
  const ids = rows.map((row, index) => requiredText(row.id, `${field}.${index}.id`));
  if (ids.length !== expectedIds.length
    || new Set(ids).size !== expectedIds.length
    || expectedIds.some((id) => !ids.includes(id))) {
    contractError(`${field}.ids`);
  }
  return ids;
}

export type JGate = {
  key: J1GateKey;
  name: string;
  cap: string;
  desc: string;
  enabled: boolean;
  on: boolean;
  status: string;
  coveragePrecheckRequired: boolean;
  coverageImpactCategory: string;
  amplifies: boolean;
  lastChange: string;
  emergency: boolean;
};

export type EmergencySlaRow = {
  id: string;
  k: string;
  d: string;
  v: string;
  unit: string;
  kind: "number" | "text";
  editable?: boolean;
};

export type AutoRuleRow = {
  id: string;
  nm: string;
  tag: string;
  icon: string;
  cond: string[];
  thrK: string;
  thr: string;
  kind: "number" | "text";
  unit: string;
  mode: "automatic" | "advisory" | "manual";
  adjustable: boolean;
  thresholdSource?: "DEFAULT" | "CONFIGURED";
  refNote?: string;
  refTitle?: string;
  autoDisableCondition?: {
    metric: "bankRunRatioPct" | "reconciliationGapUsdt";
    comparator: ">=" | ">";
    actualThreshold: number;
    target: "withdraw" | "exchange";
    action: "autoDisable";
  };
  tamperAdvisory?: {
    metric: "tamperAccountEventCount";
    comparator: ">=";
    actualThreshold: number | null;
    window: "24h";
    scope: "PER_ACCOUNT";
    target: "account";
    action: "advisory";
    classification: "TAMPER_ACCOUNT_MONITOR";
    autoDisable: false;
    available: boolean;
    unknownReason: "TAMPER_ALERT_THRESHOLD_INVALID" | null;
  };
  manualDisableContract?: {
    manualDisable: true;
    autoDisable: false;
    command: string;
    permission: string;
    requiredInputs: string[];
    requiredHeaders: string[];
    conditionalInputs: string[];
  };
};

export type KillSwitchStats = {
  liveGateCount: number;
  killedGateCount: number;
  emergencyGateCount: number;
  coverageBlockedCount: number;
};

export type AutoConfirmationRow = {
  key: string;
  name: string;
  incidentId: string;
  ruleId: string;
  signalValue: number;
  threshold: number;
  triggeredAt: string;
  dueAt: string;
  overdue: boolean;
};

export type KillSwitchOverview = {
  activeGateCount: number;
  activeGates: JGate[];
  retiredGates: Record<string, unknown>[];
  coverage: { coverageRatio: number; redlinePct: number; yellowLinePct: number; valuationReliable: boolean; recoveryAllowedByServer: boolean };
  stats: KillSwitchStats;
  emergencySla: EmergencySlaRow[];
  autoRules: AutoRuleRow[];
  autoConfirmations: AutoConfirmationRow[];
  sources: string[];
};

export type GeoCountry = { cc: string; name: string; reason: string; status: string; operator: string; operatorIdentity?: AdminIdentity | null; updatedAt: string; activeUsers: number; walletUsdt: string };
export type GeoCountryOption = { value: string; label: string; source: string; activeUsers: number; walletUsdt: string };
export type GeoEdgeSourceOption = { value: string; label: string; description: string; healthy: boolean; healthStatus: string; sampleCount: number };
export type GeoRecentChange = { action: string; resourceType: string; resourceId: string; operator: string; operatorIdentity?: AdminIdentity | null; reason: string; beforeValue: string; afterValue: string; createdAt: string };
export type GeoEndpoint = {
  key: string;
  ep: string;
  endpoint: string;
  label: string;
  biz: string;
  domain: string;
  countries: string[];
  geo: string[];
  source: string;
  src: string;
  sourceLabel: string;
  sourceDescription: string;
  srcDesc: string;
  hits: number;
  configurable: boolean;
};
export type GeoHit = { cc: string; name: string; nm: string; count: number; ct: number };
export type GeoHitSummary = {
  domain: "J2"; window: "ROLLING_24H"; available: true;
  windowStart: string; capturedAt: string; totalBlockedEvents: number; countryCount: number;
  source: string[]; sourceFields: string[]; definition: string;
  coverage: "recorded_geo_block_events_only"; uniqueUsers: false; allAccessProof: false;
};

/** Separate from the overview's top-20 sum; local database times stay unconverted. */
export async function fetchJ2GeoHitSummary(signal?: AbortSignal): Promise<GeoHitSummary> {
  const row = rec(await apiRequest<unknown>("/geo-block/hit-summary", { signal }));
  if (row.domain !== "J2" || row.window !== "ROLLING_24H" || row.available !== true
    || row.coverage !== "recorded_geo_block_events_only" || row.uniqueUsers !== false || row.allAccessProof !== false) {
    throw new Error("J_DOMAIN_FIELD_REQUIRED:geo.hitSummary");
  }
  const count = (key: string) => {
    const value = requiredNum(row[key], `geo.hitSummary.${key}`);
    if (!Number.isSafeInteger(value) || value < 0) throw new Error(`J_DOMAIN_FIELD_REQUIRED:geo.hitSummary.${key}`);
    return value;
  };
  return { domain: "J2", window: "ROLLING_24H", available: true,
    windowStart: requiredText(row.windowStart, "geo.hitSummary.windowStart"), capturedAt: requiredText(row.capturedAt, "geo.hitSummary.capturedAt"),
    totalBlockedEvents: count("totalBlockedEvents"), countryCount: count("countryCount"),
    source: requiredStringArray(row.source, "geo.hitSummary.source"), sourceFields: requiredStringArray(row.sourceFields, "geo.hitSummary.sourceFields"),
    definition: requiredText(row.definition, "geo.hitSummary.definition"), coverage: "recorded_geo_block_events_only", uniqueUsers: false, allAccessProof: false };
}
/** Individual refused requests, distinct from country settings and command receipts. */
export type GeoHitDetail = {
  id: number; recordedAt: string; countryCode: string; countryName: string;
  endpointKey: string | null; source: string | null; userNo: string | null; eventCount: number;
};
export type GeoHitDetailPage = { total: number; pageNum: number; pageSize: number; records: GeoHitDetail[] };
export type GeoHitDetailQuery = { countryCode?: string; endpointKey?: string; pageNum?: number; pageSize?: number };

export async function fetchJ2GeoHitDetails(query: GeoHitDetailQuery = {}, signal?: AbortSignal): Promise<GeoHitDetailPage> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined) search.set(key, String(value));
  const data = rec(await apiRequest<unknown>(`/geo-block/hits${search.size ? `?${search}` : ""}`, { signal }));
  const count = (value: unknown, field: string, min = 0) => {
    const result = requiredNum(value, `geo.hitDetails.${field}`);
    if (!Number.isSafeInteger(result) || result < min) throw new Error(`J_DOMAIN_FIELD_REQUIRED:geo.hitDetails.${field}`);
    return result;
  };
  const total = count(data.total, "total"), pageNum = count(data.pageNum, "pageNum", 1), pageSize = count(data.pageSize, "pageSize", 1);
  if (pageSize > 100) throw new Error("J_DOMAIN_FIELD_REQUIRED:geo.hitDetails.pageSize");
  const records = requiredRecordRows(data.records, "geo.hitDetails.records").map((row, index): GeoHitDetail => {
    const optionalText = (key: "endpointKey" | "source" | "userNo") => {
      const value = row[key];
      if (value == null) return null;
      if (typeof value !== "string") throw new Error(`J_DOMAIN_FIELD_REQUIRED:geo.hitDetails.records.${index}.${key}`);
      return value;
    };
    return { id: count(row.id, `records.${index}.id`, 1),
      recordedAt: requiredText(row.recordedAt, `geo.hitDetails.records.${index}.recordedAt`),
      countryCode: requiredText(row.countryCode, `geo.hitDetails.records.${index}.countryCode`),
      countryName: requiredText(row.countryName, `geo.hitDetails.records.${index}.countryName`),
      endpointKey: optionalText("endpointKey"), source: optionalText("source"), userNo: optionalText("userNo"),
      eventCount: count(row.eventCount, `records.${index}.eventCount`) };
  });
  if (records.length > pageSize || records.length > total) throw new Error("J_DOMAIN_FIELD_REQUIRED:geo.hitDetails.records");
  return { total, pageNum, pageSize, records };
}

export type GeoEdgeMetric = { key: string; k: string; value: string; v: string; tone: string };
export type GeoBlockOverview = {
  blocked: GeoCountry[];
  limited: GeoCountry[];
  countries: GeoCountry[];
  countryOptions: GeoCountryOption[];
  endpoints: GeoEndpoint[];
  hits: GeoHit[];
  edge: { source: string; sourceKnown: boolean; sources: GeoEdgeSourceOption[]; healthy: boolean; healthStatus: string; metrics: GeoEdgeMetric[] };
  recentChanges: GeoRecentChange[];
  stats: Record<string, unknown> & { totalHits: number };
  sources: string[];
};

export type TamperTrendWindow = { points: number[]; pts: number[]; max: number; labels: string[] };
export type TamperTrend = Record<"24h" | "7d" | "30d", TamperTrendWindow>;
export type TamperPath = {
  id: string;
  name: string;
  nm: string;
  description: string;
  desc: string;
  count: number;
  ct: number;
  accounts: number;
  acct: number;
  color: string;
};
export type TamperAccount = {
  userCode: string;
  userNo: string;
  count: number;
  cnt: number;
  k4: string;
  last: string;
  lastOccurredAt: string;
  paths: string[];
  cluster: string;
  fedToK4: boolean;
  b5Triggered: boolean;
  alertState: "flagged" | "escalated";
};
export type TamperAccountPage = {
  page: number;
  pageSize: number;
  total: number | null;
  pages: number | null;
  hasPrev: boolean;
  hasNext: boolean;
};
export type TamperAlertConfig = {
  threshold: number;
  label: string;
  feedK4: boolean;
  effectiveThreshold: number;
  effectiveLabel: string;
  sevenDayAlertAccounts: number;
  sevenDayPreviewByThreshold: Record<string, number>;
};
export type TamperOverview = {
  window: "24h" | "7d" | "30d";
  hasData: boolean;
  stats: Record<string, unknown>;
  trend: TamperTrend;
  paths: TamperPath[];
  accounts: TamperAccount[];
  accountPage: TamperAccountPage;
  coverage: {
    status: "partial" | "complete";
    registeredCount: number;
    activeCount: number;
    registeredPaths: string[];
    activePaths: string[];
    missingPaths: string[];
  };
  alertConfig: TamperAlertConfig | {
    available: false;
    unknownReason: "TAMPER_ALERT_THRESHOLD_INVALID";
    threshold: null;
    label: null;
    feedK4: boolean;
    effectiveThreshold: null;
    effectiveLabel: null;
    sevenDayAlertAccounts: null;
    sevenDayPreviewByThreshold: Record<string, number>;
  };
  sources: string[];
};
export type TamperReport = {
  reportId: string;
  window: "24h" | "7d" | "30d";
  masked: boolean | undefined;
  masking: ExportMasking | undefined;
  maskingFallback: boolean;
  status: string;
  filename: string;
  contentType: string;
  contentBase64: string;
  eventCount: number;
  accountCount: number;
};

export type J4StepImpact = {
  available: false;
  reason: "NO_AUTHORITATIVE_IMPACT_COUNT" | "TARGET_SCOPE_ONLY" | "NOTIFICATION_COUNT_ONLY";
  scope: {
    type: "killswitch" | "country" | "user" | "cluster" | "campaign" | "disclosure" | "unknown";
    value: string;
    targetUserCount?: number;
  };
  estimatedUsers: null;
  actualAffectedUsers: null;
  actualNotifications: number | null;
};
export type PlaybookStep = { domain: string; dom: string; action: string; ax: string; approve: boolean; ref?: string | null; impact?: J4StepImpact };
export type Playbook = {
  code: string;
  name: string;
  scene: string;
  emergency: boolean;
  emer: boolean;
  sla: string;
  state: "active" | "todo" | string;
  owner: string;
  lastDrill: string;
  sequence: PlaybookStep[];
  seq: PlaybookStep[];
  notifyCampaignNo?: string;
  notifyTemplate?: string;
  rollback?: string;
  drillRequired?: boolean;
  draft?: boolean;
  version?: string;
  executionReady?: boolean;
  drillFresh?: boolean;
  drillEvidence?: boolean;
  campaignReady?: boolean;
  readinessReason?: string;
};
export type SopExecution = {
  timestamp: string;
  ts: string;
  code: string;
  name: string;
  trigger: string;
  trig: string;
  mode: string;
  steps: string[];
  operator: string;
  operatorIdentity?: AdminIdentity | null;
  roleGate: string;
  executionId?: string;
  executionGeneration?: number;
  rollbackStatus?: string;
  rollbackAt?: string;
  rollbackReason?: string;
  notificationDispatch: Record<string, unknown>;
  domainActions: Array<Record<string, unknown> & { impact?: J4StepImpact }>;
  rollbackActions: Array<Record<string, unknown>>;
  reversible: boolean;
};

export type J4StepConfirmationInput = {
  step: number;
  domain: string;
  ref: string;
  confirmed: true;
};
export type J4ActionOption = {
  value: string;
  domain: string;
  action: string;
  ref: string | null;
  approve: boolean;
  description: string;
  parameterLabel?: string;
  parameterPlaceholder?: string;
  label: string;
  searchText: string;
};
export type J4RollbackOption = {
  value: string;
  label: string;
  scene: string;
  riskLevel: string;
  plan: string;
  searchText: string;
};
export type SopOverview = {
  contractVersion: string;
  stats: Record<string, unknown>;
  scenes: string[];
  actionOptions: J4ActionOption[];
  rollbackOptions: J4RollbackOption[];
  playbooks: Playbook[];
  executions: SopExecution[];
  sources: string[];
};

export type JNotifyTemplateOption = {
  value: string;
  label: string;
  campaignNo: string;
  name: string;
  tier: string;
  audience: string;
  status: string;
  meta: string;
  searchText: string;
};

export type J4PlaybookCreateInput = {
  name: string;
  scene?: string;
  owner?: string;
  sla?: string;
  emergencyTrack?: boolean;
  actionSeq?: string;
  notifyCampaignNo?: string;
  notifyTemplate?: string;
  rollback?: string;
  drillRequired?: boolean;
};

export type J4PlaybookUpdateInput = Partial<J4PlaybookCreateInput> & {
  summary?: string;
  version: string;
};

export type JEmergencyData = {
  killSwitch?: KillSwitchOverview;
  geoBlock?: GeoBlockOverview;
  tamper?: TamperOverview;
  sop?: SopOverview;
  notifyTemplates?: JNotifyTemplateOption[];
  notifyTemplatesError?: string;
};

export type JEmergencyActions = {
  reloadJEmergency: () => Promise<JEmergencyData>;
  toggleJ1KillSwitch: (key: string, enabled: boolean, reason: string, context?: { triggerBasis?: string; dispositionPlan?: string }, commandKey?: string) => Promise<void>;
  emergencyDisableJ1: (keys: string[], reason: string, operator?: string, context?: { triggerBasis: string; regulatoryContext: string; dispositionPlan?: string }, commandKey?: string) => Promise<void>;
  updateJ1Sla: (paramKey: string, value: string, expectedValue: string, reason: string, commandKey?: string) => Promise<void>;
  updateJ1AutoRule: (ruleId: string, value: string, expectedValue: string, reason: string, commandKey?: string) => Promise<string>;
  confirmJ1AutoTrigger: (key: string, incidentId: string, decision: "keep_disabled" | "recommend_restore", reason: string, commandKey?: string) => Promise<void>;
  updateJ2Country: (countryCode: string, status: "blocked" | "limited" | "allowed", expectedStatus: "blocked" | "limited" | "allowed", triggerBasis: string | undefined, reason: string, commandKey?: string) => Promise<void>;
  replaceJ2CountryList: (status: "blocked" | "limited", countries: string[], expectedCountries: string[], triggerBasis: string | undefined, reason: string, commandKey?: string, context?: J2CommandContext) => Promise<void>;
  updateJ2Endpoint: (endpointKey: string, mode: "explicit" | "derived", countries: string[], expectedMode: "explicit" | "derived", expectedCountries: string[], reason: string, commandKey?: string, context?: J2CommandContext) => Promise<void>;
  updateJ2EdgeJudge: (source: string, expectedSource: string, reason: string, commandKey?: string, context?: J2CommandContext) => Promise<void>;
  emergencyBlockJ2: (countries: string[], triggerBasis: string, reason: string, commandKey?: string, context?: J2CommandContext) => Promise<void>;
  loadJ3TamperPage: (window: "24h" | "7d" | "30d", page: number, pageSize: number) => Promise<TamperOverview>;
  updateJ3AlertConfig: (threshold: number, feedK4: boolean, expectedThreshold: number, expectedFeedK4: boolean, reason: string, commandKey?: string, context?: TamperAlertConfig) => Promise<void>;
  createJ3Report: (window: TamperReport["window"], reason: string, commandKey?: string, masked?: boolean) => Promise<TamperReport>;
  createJ4Playbook: (body: J4PlaybookCreateInput, reason: string, commandKey?: string, context?: J4CommandContext) => Promise<void>;
  updateJ4Playbook: (code: string, body: J4PlaybookUpdateInput, reason: string, commandKey?: string, context?: J4CommandContext) => Promise<void>;
  drillJ4Playbook: (code: string, reason: string, commandKey?: string, context?: J4CommandContext) => Promise<void>;
  executeJ4Playbook: (
    code: string,
    emergency: boolean,
    reason: string,
    confirmation: { triggerBasis: string; triggerContext: string; stepConfirmations: J4StepConfirmationInput[] },
    commandKey?: string,
  ) => Promise<void>;
  cancelJ4Playbook: (code: string, executionId: string, reason: string, commandKey?: string, context?: J4CommandContext) => Promise<void>;
  resumeJ4Playbook: (code: string, executionId: string, reason: string, commandKey?: string, context?: J4CommandContext) => Promise<void>;
  rollbackJ4Playbook: (code: string, executionId: string, reason: string, commandKey?: string, context?: J4CommandContext) => Promise<void>;
};

function normalizeKillSwitch(raw: unknown): KillSwitchOverview {
  const data = rec(raw);
  const coverage = rec(data.coverage);
  const activeGateCount = requiredNum(data.activeGateCount, "killSwitch.activeGateCount");
  const rawGates = requiredRows<Record<string, unknown>>(data.activeGates, "killSwitch.activeGates");
  if (activeGateCount !== rawGates.length) {
    contractError("killSwitch.activeGates.count");
  }
  const activeGates = rawGates.map((gate, index) => {
    const key = requiredText(gate.key, `killSwitch.activeGates.${index}.key`) as J1GateKey;
    const enabled = requiredBool(gate.enabled, `killSwitch.activeGates.${index}.enabled`);
    const on = requiredBool(gate.on, `killSwitch.activeGates.${index}.on`);
    const status = requiredText(gate.status, `killSwitch.activeGates.${index}.status`);
    const coveragePrecheckRequired = requiredBool(gate.coveragePrecheckRequired, `killSwitch.activeGates.${index}.coveragePrecheckRequired`);
    const coverageImpactCategory = requiredText(gate.coverageImpactCategory, `killSwitch.activeGates.${index}.coverageImpactCategory`);
    const amplifies = requiredBool(gate.amplifies, `killSwitch.activeGates.${index}.amplifies`);
    const emergency = requiredBool(gate.emergency, `killSwitch.activeGates.${index}.emergency`);
    const expected = J1_GATE_SEMANTICS[key];
    if (key === GIFT_CODE_GATE.key && (gate.key !== GIFT_CODE_GATE.key
      || gate.configKey !== GIFT_CODE_GATE.configKey || gate.name !== GIFT_CODE_GATE.name
      || gate.amplifies !== GIFT_CODE_GATE.amplifies || gate.coveragePrecheckRequired !== GIFT_CODE_GATE.coveragePrecheckRequired
      || gate.coverageImpactCategory !== GIFT_CODE_GATE.coverageImpactCategory
      || gate.enabled !== enabled || gate.on !== on || gate.status !== status || gate.emergency !== emergency)) {
      contractError(`killSwitch.activeGates.${index}`);
    }
    if (!expected
      || on !== enabled
      || status !== (enabled ? "enabled" : "disabled")
      || !["immediate", "delayed", "none"].includes(coverageImpactCategory)
      || coveragePrecheckRequired !== amplifies
      || coveragePrecheckRequired !== expected.coveragePrecheckRequired
      || coverageImpactCategory !== expected.coverageImpactCategory
      || (emergency && enabled)) {
      contractError(`killSwitch.activeGates.${index}`);
    }
    return {
      key,
      name: requiredText(gate.name, `killSwitch.activeGates.${index}.name`),
      cap: requiredText(gate.cap, `killSwitch.activeGates.${index}.cap`),
      desc: requiredText(gate.desc, `killSwitch.activeGates.${index}.desc`),
      enabled,
      on,
      status,
      coveragePrecheckRequired,
      coverageImpactCategory,
      amplifies,
      lastChange: str(gate.lastChange),
      emergency,
    };
  });
  if (!hasCompleteGateKeys(activeGates.map((gate) => gate.key))) {
    contractError("killSwitch.activeGates.keys");
  }
  const coverageRatio = requiredNum(coverage.coverageRatio, "coverage.coverageRatio");
  const redlinePct = requiredNum(coverage.redlinePct, "coverage.redlinePct");
  const yellowLinePct = requiredNum(coverage.yellowLinePct, "coverage.yellowLinePct");
  const valuationReliable = requiredBool(coverage.valuationReliable, "coverage.valuationReliable");
  const recoveryAllowedByServer = requiredBool(coverage.recoveryAllowedByServer, "coverage.recoveryAllowedByServer");
  if (coverageRatio < 0 || redlinePct < 0 || yellowLinePct < 0 || yellowLinePct <= redlinePct) {
    contractError("coverage.thresholds");
  }
  const stats = rec(data.stats);
  const liveGateCount = requiredNum(stats.liveGateCount, "killSwitch.stats.liveGateCount");
  const killedGateCount = requiredNum(stats.killedGateCount, "killSwitch.stats.killedGateCount");
  const emergencyGateCount = requiredNum(stats.emergencyGateCount, "killSwitch.stats.emergencyGateCount");
  const coverageBlockedCount = requiredNum(stats.coverageBlockedCount, "killSwitch.stats.coverageBlockedCount");
  if (liveGateCount !== activeGates.filter((gate) => gate.enabled).length
    || killedGateCount !== activeGates.filter((gate) => !gate.enabled).length
    || emergencyGateCount !== activeGates.filter((gate) => gate.emergency).length
    || ![liveGateCount, killedGateCount, emergencyGateCount, coverageBlockedCount].every(Number.isInteger)
    || coverageBlockedCount < 0) {
    contractError("killSwitch.stats");
  }
  const autoConfirmations = requiredRows<Record<string, unknown>>(
    data.autoConfirmations,
    "killSwitch.autoConfirmations",
  ).map((row, index) => {
    const key = requiredText(row.key, `killSwitch.autoConfirmations.${index}.key`);
    const gate = activeGates.find((candidate) => candidate.key === key);
    if (!gate || gate.enabled || !gate.emergency) {
      contractError(`killSwitch.autoConfirmations.${index}.gateState`);
    }
    return {
      key,
      name: requiredText(row.name, `killSwitch.autoConfirmations.${index}.name`),
      incidentId: requiredText(row.incidentId, `killSwitch.autoConfirmations.${index}.incidentId`),
      ruleId: requiredText(row.ruleId, `killSwitch.autoConfirmations.${index}.ruleId`),
      signalValue: requiredNum(row.signalValue, `killSwitch.autoConfirmations.${index}.signalValue`),
      threshold: requiredNum(row.threshold, `killSwitch.autoConfirmations.${index}.threshold`),
      triggeredAt: requiredText(row.triggeredAt, `killSwitch.autoConfirmations.${index}.triggeredAt`),
      dueAt: requiredText(row.dueAt, `killSwitch.autoConfirmations.${index}.dueAt`),
      overdue: requiredBool(row.overdue, `killSwitch.autoConfirmations.${index}.overdue`),
    };
  });
  if (new Set(autoConfirmations.map((row) => row.key)).size !== autoConfirmations.length) {
    contractError("killSwitch.autoConfirmations.keys");
  }
  const emergencySlaRows = requiredRecordRows(
    data.emergencySla,
    "killSwitch.emergencySla",
  );
  const emergencySlaIds = exactRowIds(
    emergencySlaRows,
    J1_EMERGENCY_SLA_IDS,
    "killSwitch.emergencySla",
  );
  const emergencySla = emergencySlaRows.map((row, index) => {
    const id = emergencySlaIds[index];
    const value = requiredText(row.v, `killSwitch.emergencySla.${index}.v`);
    const kind = requiredText(row.kind, `killSwitch.emergencySla.${index}.kind`);
    const editable = requiredBool(row.editable, `killSwitch.emergencySla.${index}.editable`);
    const unit = requiredText(row.unit, `killSwitch.emergencySla.${index}.unit`);
    const numericValue = requiredNum(value, `killSwitch.emergencySla.${index}.v`);
    if (kind !== "number"
      || (id === "autoConfirmMins"
        && (!editable || unit !== "分钟" || !Number.isInteger(numericValue) || numericValue < 10 || numericValue > 120))
      || (id === "recoverGate"
        && (editable || unit !== "%" || numericValue < 0 || numericValue !== redlinePct))) {
      contractError(`killSwitch.emergencySla.${index}.semantics`);
    }
    requiredText(row.source, `killSwitch.emergencySla.${index}.source`);
    return {
      id,
      k: requiredText(row.k, `killSwitch.emergencySla.${index}.k`),
      d: requiredText(row.d, `killSwitch.emergencySla.${index}.d`),
      v: value,
      unit,
      kind: "number" as const,
      editable,
    };
  });
  const autoRuleRows = requiredRecordRows(data.autoRules, "killSwitch.autoRules");
  const autoRuleIds = exactRowIds(autoRuleRows, J1_AUTO_RULE_IDS, "killSwitch.autoRules");
  const expectedRuleSemantics: Record<string, {
    kind: "number" | "text";
    mode: "automatic" | "advisory" | "manual";
    adjustable: boolean;
  }> = {
    withdrawSurge: { kind: "number", mode: "automatic", adjustable: false },
    maturityGap: { kind: "number", mode: "automatic", adjustable: true },
    tamperCluster: { kind: "number", mode: "advisory", adjustable: false },
    regulatoryDirective: { kind: "text", mode: "manual", adjustable: false },
  };
  const autoRules = autoRuleRows.map<AutoRuleRow>((row, index) => {
    const id = autoRuleIds[index];
    const expected = expectedRuleSemantics[id];
    const kind = requiredText(row.kind, `killSwitch.autoRules.${index}.kind`);
    const mode = requiredText(row.mode, `killSwitch.autoRules.${index}.mode`);
    const adjustable = requiredBool(row.adjustable, `killSwitch.autoRules.${index}.adjustable`);
    const threshold = requiredText(row.thr, `killSwitch.autoRules.${index}.thr`);
    if (!expected || kind !== expected.kind || mode !== expected.mode || adjustable !== expected.adjustable) {
      contractError(`killSwitch.autoRules.${index}.semantics`);
    }
    const { thresholdSource } = row;
    if (thresholdSource !== undefined && thresholdSource !== "DEFAULT" && thresholdSource !== "CONFIGURED") {
      contractError(`killSwitch.autoRules.${index}.thresholdSource`);
    }
    requiredText(row.configKey, `killSwitch.autoRules.${index}.configKey`);
    let autoDisableCondition: AutoRuleRow["autoDisableCondition"];
    let tamperAdvisory: AutoRuleRow["tamperAdvisory"];
    const { action, metric, comparator, target } = row;
    if (action === "autoDisable") {
      const withdraw = id === "withdrawSurge" && metric === "bankRunRatioPct" && comparator === ">=" && target === "withdraw";
      const exchange = id === "maturityGap" && metric === "reconciliationGapUsdt" && comparator === ">" && target === "exchange";
      if (!withdraw && !exchange) contractError(`killSwitch.autoRules.${index}.condition`);
      autoDisableCondition = { action, metric, comparator, target,
        actualThreshold: requiredNum(row.actualThreshold, `killSwitch.autoRules.${index}.actualThreshold`) };
    } else if (action === "advisory") {
      const { window, scope, classification, autoDisable } = row;
      const available = requiredBool(row.available, `killSwitch.autoRules.${index}.available`);
      const unknownReason = available ? null : "TAMPER_ALERT_THRESHOLD_INVALID";
      if (id !== "tamperCluster" || metric !== "tamperAccountEventCount" || comparator !== ">=" || target !== "account"
        || window !== "24h" || scope !== "PER_ACCOUNT" || classification !== "TAMPER_ACCOUNT_MONITOR" || autoDisable !== false
        || row.unknownReason !== unknownReason || (!available && row.actualThreshold !== null)) {
        contractError(`killSwitch.autoRules.${index}.advisory`);
      }
      const actualThreshold = available ? requiredNum(row.actualThreshold, `killSwitch.autoRules.${index}.actualThreshold`) : null;
      tamperAdvisory = { action, metric, comparator, target, window, scope, classification, autoDisable, available, unknownReason, actualThreshold };
    } else if (action !== undefined) {
      contractError(`killSwitch.autoRules.${index}.action`);
    }
    if (kind === "number" && !autoDisableCondition && !tamperAdvisory) {
      requiredNum(threshold.replaceAll(",", ""), `killSwitch.autoRules.${index}.thr`);
    }
    let manualDisableContract: AutoRuleRow["manualDisableContract"];
    if (row.manualDisable !== undefined) {
      const field = `killSwitch.autoRules.${index}.manualDisable`;
      if (id !== "regulatoryDirective" || row.manualDisable !== true || row.autoDisable !== false) {
        contractError(field);
      }
      manualDisableContract = {
        manualDisable: row.manualDisable,
        autoDisable: row.autoDisable,
        command: requiredText(row.manualDisableCommand, `${field}.command`),
        permission: requiredText(row.manualDisablePermission, `${field}.permission`),
        requiredInputs: requiredStringArray(row.manualDisableRequiredInputs, `${field}.requiredInputs`),
        requiredHeaders: requiredStringArray(row.manualDisableRequiredHeaders, `${field}.requiredHeaders`),
        conditionalInputs: requiredStringArray(row.manualDisableConditionalInputs, `${field}.conditionalInputs`),
      };
    }
    return {
      id,
      nm: requiredText(row.nm, `killSwitch.autoRules.${index}.nm`),
      tag: requiredText(row.tag, `killSwitch.autoRules.${index}.tag`),
      icon: requiredText(row.icon, `killSwitch.autoRules.${index}.icon`),
      cond: requiredStringArray(row.cond, `killSwitch.autoRules.${index}.cond`),
      thrK: requiredText(row.thrK, `killSwitch.autoRules.${index}.thrK`),
      thr: threshold,
      kind: expected.kind,
      unit: str(row.unit),
      mode: expected.mode,
      adjustable,
      thresholdSource,
      refNote: str(row.refNote),
      refTitle: str(row.refTitle),
      autoDisableCondition,
      tamperAdvisory,
      manualDisableContract,
    };
  });
  return {
    activeGateCount,
    activeGates: [...activeGates].sort((a, b) => byGateDisplayOrder(a.key, b.key)),
    retiredGates: rows<Record<string, unknown>>(data.retiredGates),
    coverage: {
      coverageRatio,
      redlinePct,
      yellowLinePct,
      valuationReliable,
      recoveryAllowedByServer,
    },
    stats: (() => {
      return {
        liveGateCount,
        killedGateCount,
        emergencyGateCount,
        coverageBlockedCount,
      };
    })(),
    emergencySla,
    autoRules,
    autoConfirmations,
    sources: strArray(data.sources),
  };
}

/** The backend serializes BigDecimal amounts as decimal strings; keep every digit. */
function requiredDecimalText(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^-?\d+(?:\.\d+)?$/.test(value)) {
    throw new Error(`J_DOMAIN_FIELD_REQUIRED:${field}`);
  }
  return value;
}

function normalizeGeo(raw: unknown): GeoBlockOverview {
  const data = rec(raw);
  const edge = rec(data.edge);
  const normalizeCountries = (value: unknown, field: string) => requiredRecordRows(value, field).map((row, index) => ({
    cc: requiredText(row.cc, `${field}.${index}.cc`),
    name: requiredText(row.name, `${field}.${index}.name`),
    reason: str(row.reason),
    status: requiredText(row.status, `${field}.${index}.status`),
    operator: str(row.operator),
    operatorIdentity: parseAdminIdentity(row.operatorIdentity),
    updatedAt: str(row.updatedAt),
    activeUsers: requiredNum(row.activeUsers, `${field}.${index}.activeUsers`),
    walletUsdt: requiredDecimalText(row.walletUsdt, `${field}.${index}.walletUsdt`),
  }));
  const countryOptionsRaw = requiredRecordRows(data.countryOptions, "geo.countryOptions");
  if (countryOptionsRaw.length === 0) contractError("geo.countryOptions.empty");
  const edgeSourcesRaw = requiredRecordRows(edge.sources, "geo.edge.sources");
  if (edgeSourcesRaw.length === 0) contractError("geo.edge.sources.empty");
  return {
    blocked: normalizeCountries(data.blocked, "geo.blocked"),
    limited: normalizeCountries(data.limited, "geo.limited"),
    countries: normalizeCountries(data.countries, "geo.countries"),
    countryOptions: countryOptionsRaw.map((row, index) => ({
      value: requiredText(row.value, `geo.countryOptions.${index}.value`),
      label: requiredText(row.label, `geo.countryOptions.${index}.label`),
      source: requiredText(row.source, `geo.countryOptions.${index}.source`),
      activeUsers: requiredNum(row.activeUsers, `geo.countryOptions.${index}.activeUsers`),
      walletUsdt: requiredDecimalText(row.walletUsdt, `geo.countryOptions.${index}.walletUsdt`),
    })),
    endpoints: requiredRows<Record<string, unknown>>(data.endpoints, "geo.endpoints").map((row, index) => {
      const endpoint = str(row.endpoint);
      const countries = strArray(row.countries);
      const source = str(row.source);
      return {
        key: str(row.key),
        ep: endpoint,
        endpoint,
        label: str(row.label),
        biz: str(row.biz),
        domain: str(row.domain),
        countries,
        geo: countries,
        source,
        src: source,
        sourceLabel: str(row.sourceLabel),
        sourceDescription: str(row.sourceDescription),
        srcDesc: str(row.sourceDescription),
        hits: requiredNum(row.hits, `geo.endpoints.${index}.hits`),
        configurable: requiredBool(row.configurable, `geo.endpoints.${index}.configurable`),
      };
    }),
    hits: requiredRows<Record<string, unknown>>(data.hits, "geo.hits").map((row, index) => ({
      cc: str(row.cc),
      name: str(row.name),
      nm: str(row.name),
      count: requiredNum(row.count, `geo.hits.${index}.count`),
      ct: requiredNum(row.count, `geo.hits.${index}.count`),
    })),
    edge: {
      source: str(edge.source),
      sourceKnown: requiredBool(edge.sourceKnown, "geo.edge.sourceKnown"),
      sources: edgeSourcesRaw.map((row, index) => ({
        value: requiredText(row.value, `geo.edge.sources.${index}.value`),
        label: requiredText(row.label, `geo.edge.sources.${index}.label`),
        description: requiredText(row.description, `geo.edge.sources.${index}.description`),
        healthy: requiredBool(row.healthy, `geo.edge.sources.${index}.healthy`),
        healthStatus: requiredText(row.healthStatus, `geo.edge.sources.${index}.healthStatus`),
        sampleCount: requiredNum(row.sampleCount, `geo.edge.sources.${index}.sampleCount`),
      })),
      healthy: requiredBool(edge.healthy, "geo.edge.healthy"),
      healthStatus: requiredText(edge.healthStatus, "geo.edge.healthStatus"),
      metrics: requiredRows<Record<string, unknown>>(edge.metrics, "geo.edge.metrics").map((row) => ({
        key: str(row.key),
        k: str(row.key),
        value: str(row.value),
        v: str(row.value),
        tone: str(row.tone),
      })),
    },
    recentChanges: requiredRows<Record<string, unknown>>(data.recentChanges, "geo.recentChanges").map((row) => ({
      action: str(row.action),
      resourceType: str(row.resourceType),
      resourceId: str(row.resourceId),
      operator: str(row.operator),
      operatorIdentity: parseAdminIdentity(row.operatorIdentity),
      reason: str(row.reason),
      beforeValue: str(row.beforeValue),
      afterValue: str(row.afterValue),
      createdAt: str(row.createdAt),
    })),
    stats: { ...rec(data.stats), totalHits: requiredNum(rec(data.stats).totalHits, "geo.stats.totalHits") },
    sources: strArray(data.sources),
  };
}

function normalizeTrendWindow(value: unknown, field: string): TamperTrendWindow {
  const row = rec(value);
  const points = requiredRows<unknown>(row.points, `${field}.points`)
    .map((item, index) => requiredNum(item, `${field}.points.${index}`));
  return { points, pts: points, max: requiredNum(row.max, `${field}.max`), labels: strArray(row.labels) };
}

function normalizeTamper(raw: unknown): TamperOverview {
  const data = rec(raw);
  const trend = rec(data.trend);
  const alertConfig = normalizeTamperAlertConfig(data.alertConfig);
  const accountPage = rec(data.accountPage);
  const thresholdUnavailable = alertConfig.threshold === null;
  if (thresholdUnavailable && (accountPage.total !== null || accountPage.pages !== null)) contractError("accountPage.thresholdUnavailable");
  const coverage = rec(data.coverage);
  const window = requiredText(data.window, "tamper.window");
  if (window !== "24h" && window !== "7d" && window !== "30d") contractError("tamper.window");
  return {
    window,
    hasData: requiredBool(data.hasData, "tamper.hasData"),
    stats: rec(data.stats),
    trend: {
      "24h": normalizeTrendWindow(trend["24h"], "trend.24h"),
      "7d": normalizeTrendWindow(trend["7d"], "trend.7d"),
      "30d": normalizeTrendWindow(trend["30d"], "trend.30d"),
    },
    paths: requiredRows<Record<string, unknown>>(data.paths, "tamper.paths").map((row, index) => ({
      id: str(row.id),
      name: str(row.name),
      nm: str(row.name),
      description: str(row.description),
      desc: str(row.description),
      count: requiredNum(row.count, `tamper.paths.${index}.count`),
      ct: requiredNum(row.count, `tamper.paths.${index}.count`),
      accounts: requiredNum(row.accounts, `tamper.paths.${index}.accounts`),
      acct: requiredNum(row.accounts, `tamper.paths.${index}.accounts`),
      color: str(row.color),
    })),
    accounts: requiredRows<Record<string, unknown>>(data.accounts, "tamper.accounts").map((row, index) => {
      const userCode = str(row.userCode, str(row.userNo));
      if (row.fedToK4 == null) throw new Error("J3_RISK_SCORE_RECEIPT_UNAVAILABLE");
      if (row.b5Triggered == null) throw new Error("J3_RISK_ALERT_RECEIPT_UNAVAILABLE");
      return {
        userCode,
        userNo: userCode,
        count: requiredNum(row.count, `tamper.accounts.${index}.count`),
        cnt: requiredNum(row.count, `tamper.accounts.${index}.count`),
        k4: str(row.k4),
        last: str(row.last),
        lastOccurredAt: (() => {
          const value = requiredText(row.lastOccurredAt, `tamper.accounts.${index}.lastOccurredAt`);
          if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) contractError(`tamper.accounts.${index}.lastOccurredAt`);
          return value;
        })(),
        paths: strArray(row.paths),
        cluster: str(row.cluster),
        fedToK4: requiredBool(row.fedToK4, `tamper.accounts.${index}.fedToK4`),
        b5Triggered: requiredBool(row.b5Triggered, `tamper.accounts.${index}.b5Triggered`),
        alertState: (() => {
          const value = requiredText(row.alertState, `tamper.accounts.${index}.alertState`);
          if (value !== "flagged" && value !== "escalated") contractError(`tamper.accounts.${index}.alertState`);
          return value;
        })(),
      };
    }),
    accountPage: {
      page: requiredNum(accountPage.page, "accountPage.page"),
      pageSize: requiredNum(accountPage.pageSize, "accountPage.pageSize"),
      total: thresholdUnavailable ? null : requiredNum(accountPage.total, "accountPage.total"),
      pages: thresholdUnavailable ? null : requiredNum(accountPage.pages, "accountPage.pages"),
      hasPrev: requiredBool(accountPage.hasPrev, "accountPage.hasPrev"),
      hasNext: requiredBool(accountPage.hasNext, "accountPage.hasNext"),
    },
    coverage: (() => {
      const status = requiredText(coverage.status, "coverage.status");
      if (status !== "partial" && status !== "complete") contractError("coverage.status");
      const registeredCount = requiredNum(coverage.registeredCount, "coverage.registeredCount");
      const activeCount = requiredNum(coverage.activeCount, "coverage.activeCount");
      const registeredPaths = requiredStringArray(coverage.registeredPaths, "coverage.registeredPaths");
      const activePaths = requiredStringArrayAllowEmpty(coverage.activePaths, "coverage.activePaths");
      const missingPaths = requiredStringArrayAllowEmpty(coverage.missingPaths, "coverage.missingPaths");
      if (!Number.isInteger(registeredCount) || !Number.isInteger(activeCount)
        || registeredCount !== registeredPaths.length || activeCount !== activePaths.length
        || missingPaths.length !== registeredCount - activeCount
        || (status === "complete") !== (activeCount === registeredCount)) {
        contractError("coverage.consistency");
      }
      return { status, registeredCount, activeCount, registeredPaths, activePaths, missingPaths };
    })(),
    alertConfig,
    sources: strArray(data.sources),
  };
}

function normalizeTamperAlertConfig(raw: unknown): TamperOverview["alertConfig"] {
  const alertConfig = rec(raw);
  const feedK4 = requiredBool(alertConfig.feedK4, "alertConfig.feedK4");
  const rawPreview = rec(alertConfig.sevenDayPreviewByThreshold);
  const previewEntries = Object.entries(rawPreview);
  const expectedKeys = Array.from({ length: 100 }, (_, index) => String(index + 1));
  if (previewEntries.length !== expectedKeys.length
    || expectedKeys.some((key) => !Object.prototype.hasOwnProperty.call(rawPreview, key))) {
    contractError("alertConfig.sevenDayPreviewByThreshold.keys");
  }
  const sevenDayPreviewByThreshold = Object.fromEntries(previewEntries.map(([key, value]) => {
    const count = requiredNum(value, `alertConfig.sevenDayPreviewByThreshold.${key}`);
    if (!Number.isInteger(count) || count < 0) contractError(`alertConfig.sevenDayPreviewByThreshold.${key}`);
    return [key, count];
  }));
  if (alertConfig.available === false) {
    if (alertConfig.unknownReason !== "TAMPER_ALERT_THRESHOLD_INVALID"
      || [alertConfig.threshold, alertConfig.label, alertConfig.effectiveThreshold, alertConfig.effectiveLabel, alertConfig.sevenDayAlertAccounts]
        .some(value => value !== null)) contractError("alertConfig.thresholdUnavailable");
    return {
      available: false, unknownReason: alertConfig.unknownReason,
      threshold: null, label: null, effectiveThreshold: null, effectiveLabel: null, sevenDayAlertAccounts: null,
      feedK4, sevenDayPreviewByThreshold,
    };
  }
  const threshold = requiredNum(alertConfig.threshold, "alertConfig.threshold");
  const effectiveThreshold = requiredNum(alertConfig.effectiveThreshold, "alertConfig.effectiveThreshold");
  const sevenDayAlertAccounts = requiredNum(alertConfig.sevenDayAlertAccounts, "alertConfig.sevenDayAlertAccounts");
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100
    || !Number.isInteger(effectiveThreshold) || effectiveThreshold < threshold
    || !Number.isInteger(sevenDayAlertAccounts) || sevenDayAlertAccounts < 0
    || sevenDayPreviewByThreshold[String(threshold)] !== sevenDayAlertAccounts) {
    contractError("alertConfig.consistency");
  }
  return {
    threshold,
    label: requiredText(alertConfig.label, "alertConfig.label"),
    feedK4,
    effectiveThreshold,
    effectiveLabel: requiredText(alertConfig.effectiveLabel, "alertConfig.effectiveLabel"),
    sevenDayAlertAccounts,
    sevenDayPreviewByThreshold,
  };
}

export class J3ReportMaskingConflictError extends Error {
  constructor() {
    super("J3_REPORT_MASKING_CONFLICT");
    this.name = "J3ReportMaskingConflictError";
  }
}

function normalizeTamperReport(raw: unknown, input: J3ReportInput, headerMasking: ExportMasking | undefined): TamperReport {
  const data = rec(raw);
  const masked = typeof data.masked === "boolean" ? data.masked : undefined;
  if (input.masked !== false && (headerMasking === "NONE" || masked === false)) {
    throw new J3ReportMaskingConflictError();
  }
  const window = requiredText(data.window, "tamperReport.window");
  if (window !== "24h" && window !== "7d" && window !== "30d") contractError("tamperReport.window");
  const status = requiredText(data.status, "tamperReport.status");
  const filename = requiredText(data.filename, "tamperReport.filename");
  const contentType = requiredText(data.contentType, "tamperReport.contentType");
  const contentBase64 = requiredText(data.contentBase64, "tamperReport.contentBase64");
  if (window !== input.window || (input.masked !== false && masked !== true)
    || status !== "READY" || !filename.toLowerCase().endsWith(".csv")
    || !contentType.toLowerCase().startsWith("text/csv")
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(contentBase64) || contentBase64.length % 4 !== 0) {
    contractError("tamperReport.invariants");
  }
  const recordMasking = masked === true ? "MASKED" : masked === false ? "NONE" : undefined;
  const masking = headerMasking === recordMasking ? recordMasking : undefined;
  return {
    reportId: requiredText(data.reportId, "tamperReport.reportId"),
    window,
    masked,
    masking,
    maskingFallback: input.masked === false && masking !== "NONE",
    status,
    filename,
    contentType,
    contentBase64,
    eventCount: requiredNum(data.eventCount, "tamperReport.eventCount"),
    accountCount: requiredNum(data.accountCount, "tamperReport.accountCount"),
  };
}

export function isJ3ExportMaskingForbidden(error: unknown) {
  const failure = error as { status?: number; reasonCode?: string } | undefined;
  return failure?.status === 403 && failure.reasonCode === "EXPORT_UNMASKED_FORBIDDEN";
}

async function sendJ3Report(body: string, commandKey: string, replayKey?: string): Promise<TamperReport> {
  const { session, authEpoch } = useAdminAuth.getState();
  const lifecycleEpoch = adminAuthLifecycleEpoch();
  const assertSession = () => {
    if (lifecycleEpoch !== adminAuthLifecycleEpoch() || !isJ3ExportSessionCurrent(session?.adminId, authEpoch)) {
      throw new AdminAuthEpochChangedError();
    }
  };
  assertSession();
  const input = readJ3ReportInput(body);
  if (!input) throw new Error("EMERGENCY_ORIGINAL_REQUEST_UNAVAILABLE");
  let headerMasking: ExportMasking | undefined;
  try {
    const raw = await apiRequest<unknown>(J3_REPORT_PATH, {
      method: "POST",
      headers: { "Idempotency-Key": commandKey },
      body,
      readResponseHeaders: headers => { headerMasking = parseExportMaskingHeader(headers); },
      assertResponseSession: assertSession,
    }, undefined, undefined, undefined, replayKey);
    assertSession();
    let report: TamperReport;
    try {
      report = normalizeTamperReport(raw, input, headerMasking);
    } catch (error) {
      if (error instanceof J3ReportMaskingConflictError) throw error;
      throw new EmergencyOutcomeUncertainError();
    }
    emergencyCommands.forget(J3_REPORT_SLOT, commandKey);
    return report;
  } catch (error) {
    assertSession();
    if (error instanceof J3ReportMaskingConflictError) {
      const saved = emergencyCommands.list().find(record => record.fingerprint === J3_REPORT_SLOT && record.commandKey === commandKey);
      if (saved) emergencyCommands.remember(J3_REPORT_SLOT, commandKey, { ...saved, maskingConflict: true });
    } else if (replayKey && isJ3ExportMaskingForbidden(error)) {
      emergencyCommands.markReplayRejected(J3_REPORT_SLOT, commandKey, "EXPORT_UNMASKED_FORBIDDEN");
    } else if (!replayKey && typeof (error as { status?: number })?.status === "number") {
      emergencyCommands.forget(J3_REPORT_SLOT, commandKey);
    }
    throw error;
  }
}

/** 6c8eb9ae/91adf9aa: counts describe target members or notifications, never affected users.
 * An absent contract is the legacy backend, distinct from an explicit unavailable impact. */
function normalizeJ4StepImpact(value: unknown): J4StepImpact | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) contractError("sop.step.impact");
  const row = value as Record<string, unknown>;
  if (!row.scope || typeof row.scope !== "object" || Array.isArray(row.scope)) contractError("sop.step.impact.scope");
  const scope = row.scope as Record<string, unknown>;
  if (row.available !== false || row.estimatedUsers !== null || row.actualAffectedUsers !== null
    || typeof row.reason !== "string" || !["NO_AUTHORITATIVE_IMPACT_COUNT", "TARGET_SCOPE_ONLY", "NOTIFICATION_COUNT_ONLY"].includes(row.reason)
    || typeof scope.type !== "string" || !["killswitch", "country", "user", "cluster", "campaign", "disclosure", "unknown"].includes(scope.type)
    || typeof scope.value !== "string"
    || scope.targetUserCount !== undefined && (typeof scope.targetUserCount !== "number" || !Number.isSafeInteger(scope.targetUserCount) || scope.targetUserCount < 0)
    || row.actualNotifications !== null && (typeof row.actualNotifications !== "number" || !Number.isSafeInteger(row.actualNotifications) || row.actualNotifications < 0)) {
    contractError("sop.step.impact");
  }
  return {
    available: false,
    reason: row.reason as J4StepImpact["reason"],
    scope: { type: scope.type as J4StepImpact["scope"]["type"], value: scope.value,
      ...(scope.targetUserCount !== undefined ? { targetUserCount: scope.targetUserCount as number } : {}) },
    estimatedUsers: null,
    actualAffectedUsers: null,
    actualNotifications: row.actualNotifications as number | null,
  };
}

function normalizeSopPlaybook(raw: unknown): Playbook {
  const row = rec(raw);
  const sequence = requiredRecordRows(row.sequence, "sop.playbook.sequence").map((step) => ({
    domain: requiredText(step.domain, "sop.step.domain"),
    dom: requiredText(step.domain, "sop.step.domain"),
    action: str(step.action),
    ax: str(step.action),
    approve: requiredBool(step.approve, "sop.step.approve"),
    ref: step.ref == null ? null : str(step.ref),
    impact: normalizeJ4StepImpact(step.impact),
  }));
  const emergency = requiredBool(row.emergency, "sop.playbook.emergency");
  return {
    code: requiredText(row.code, "sop.playbook.code"),
    name: requiredText(row.name, "sop.playbook.name"),
    scene: requiredText(row.scene, "sop.playbook.scene"),
    emergency,
    emer: emergency,
    sla: requiredText(row.sla, "sop.playbook.sla"),
    state: str(row.state, "todo"),
    owner: str(row.owner),
    lastDrill: str(row.lastDrill),
    sequence,
    seq: sequence,
    notifyCampaignNo: str(row.notifyCampaignNo),
    notifyTemplate: str(row.notifyTemplate),
    rollback: str(row.rollback),
    drillRequired: requiredBool(row.drillRequired, "sop.playbook.drillRequired"),
    draft: requiredBool(row.draft, "sop.playbook.draft"),
    version: str(row.version) || undefined,
    executionReady: row.executionReady == null ? undefined : requiredBool(row.executionReady, "sop.playbook.executionReady"),
    drillFresh: row.drillFresh == null ? undefined : requiredBool(row.drillFresh, "sop.playbook.drillFresh"),
    drillEvidence: row.drillEvidence == null ? undefined : requiredBool(row.drillEvidence, "sop.playbook.drillEvidence"),
    campaignReady: row.campaignReady == null ? undefined : requiredBool(row.campaignReady, "sop.playbook.campaignReady"),
    readinessReason: str(row.readinessReason),
  };

}

function normalizeSopExecution(raw: unknown): SopExecution {
  const row = rec(raw);
  const executionGeneration = row.executionGeneration;
  if (executionGeneration !== undefined && (typeof executionGeneration !== "number"
    || !Number.isSafeInteger(executionGeneration) || executionGeneration < 0)) contractError("sop.execution.executionGeneration");
  return {
    timestamp: requiredText(row.timestamp, "sop.execution.timestamp"),
    ts: requiredText(row.timestamp, "sop.execution.timestamp"),
    code: requiredText(row.code, "sop.execution.code"),
    name: str(row.name),
    trigger: str(row.trigger),
    trig: str(row.trigger),
    mode: requiredText(row.mode, "sop.execution.mode"),
    steps: requiredStringArrayAllowEmpty(row.steps, "sop.execution.steps"),
    operator: str(row.operator),
    operatorIdentity: parseAdminIdentity(row.operatorIdentity),
    roleGate: str(row.roleGate),
    executionId: str(row.executionId),
    executionGeneration,
    rollbackStatus: str(row.rollbackStatus),
    rollbackAt: str(row.rollbackAt),
    rollbackReason: str(row.rollbackReason),
    notificationDispatch: rec(row.notificationDispatch),
    domainActions: requiredRecordRows(row.domainActions, "sop.execution.domainActions").map((action) => ({
      ...action, impact: normalizeJ4StepImpact(action.impact),
    })),
    rollbackActions: row.rollbackActions == null ? [] : requiredRecordRows(row.rollbackActions, "sop.execution.rollbackActions"),
    reversible: requiredBool(row.reversible, "sop.execution.reversible"),
  };
}

function normalizeSop(raw: unknown): SopOverview {
  const data = rec(raw);
  const actionOptions = requiredRecordRows(data.actionOptions, "sop.actionOptions").map((row) => {
    const domain = str(row.domain).toUpperCase();
    const ref = row.ref == null ? null : str(row.ref);
    const canonical = ref === "withdraw"
      ? { action: "熔断提现通道", description: "暂停用户提现，用于挤兑或对账缺口止血" }
      : ref === "genesis"
        ? { action: "熔断 Genesis 交易", description: "暂停创世节点交易或转让市场入口" }
        : ref === "campaign-notify"
          ? { action: "发送通知模板", description: "使用已排期的通知活动通知用户、法务、财务或超管" }
          : { action: str(row.action), description: str(row.description) };
    const { action, description } = canonical;
    const actionLabel = ref === "withdraw" ? "暂停提现通道" : ref === "genesis" ? "暂停创世节点交易" : action;
    const label = `${domain} · ${actionLabel}`;
    return {
      value: str(row.value, ref ? `${domain}:${ref}` : `${domain}:${action}`),
      domain,
      action,
      ref,
      approve: bool(row.approve, domain !== "I3"),
      description,
      parameterLabel: str(row.parameterLabel) || undefined,
      parameterPlaceholder: str(row.parameterPlaceholder) || undefined,
      label,
      searchText: [domain, action, ref, description, label, row.parameterLabel].filter(Boolean).join(" ").toLowerCase(),
    };
  }).filter((item) => (item.domain === "J1" && ["withdraw", "genesis"].includes(item.ref ?? ""))
    || (item.domain === "J2" && item.ref === "geo-block:{target}")
    || (item.domain === "C2" && item.ref === "user-freeze:{target}")
    || (item.domain === "K1" && item.ref === "cluster-freeze:{target}")
    || (item.domain === "I3" && item.ref === "campaign-notify")
    || (item.domain === "I5" && item.ref === "disclosure-publish:{target}"));
  const rollbackOptions = requiredRecordRows(data.rollbackOptions, "sop.rollbackOptions").map((row) => {
    const label = str(row.label, str(row.value));
    const scene = str(row.scene, "通用");
    const riskLevel = str(row.riskLevel, "MEDIUM");
    const plan = str(row.plan);
    return {
      value: str(row.value, label),
      label,
      scene,
      riskLevel,
      plan,
      searchText: [label, scene, riskLevel, plan].filter(Boolean).join(" ").toLowerCase(),
    };
  }).filter((item) => item.value === "root-cause-standard");
  return {
    contractVersion: requiredText(data.contractVersion, "sop.contractVersion"),
    stats: rec(data.stats),
    scenes: requiredStringArrayAllowEmpty(data.scenes, "sop.scenes"),
    actionOptions,
    rollbackOptions,
    playbooks: requiredRecordRows(data.playbooks, "sop.playbooks").map(normalizeSopPlaybook),
    executions: requiredRecordRows(data.executions, "sop.executions").map(normalizeSopExecution),
    sources: strArray(data.sources),
  };
}

function normalizeNotifyTemplates(raw: unknown): JNotifyTemplateOption[] {
  const data = rec(raw);
  const priority: Record<string, number> = { critical: 0, high: 1, normal: 2, low: 3 };
  return requiredRecordRows(data.campaigns, "sop.notifyTemplates.campaigns")
    .map((row) => {
      const campaignNo = str(row.id, str(row.campaignNo));
      const name = str(row.name, campaignNo);
      const tier = str(row.tier, "normal");
      const audience = str(row.audience);
      const status = str(row.status, "draft");
      const schedule = str(row.schedule);
      const label = [name, tier, audience].filter(Boolean).join(" · ");
      const meta = [campaignNo, status, schedule].filter(Boolean).join(" · ");
      const searchText = [campaignNo, name, tier, audience, status, schedule, label, meta]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return {
        value: campaignNo,
        label,
        campaignNo,
        name,
        tier,
        audience,
        status,
        meta,
        searchText,
      };
    })
    .filter((item) => item.campaignNo && item.status === "scheduled")
    .sort((a, b) => (priority[a.tier] ?? 9) - (priority[b.tier] ?? 9) || a.name.localeCompare(b.name));
}

export async function fetchJTamperOverview(window: "24h" | "7d" | "30d" = "24h", accountPage = 1, accountPageSize = 5): Promise<TamperOverview> {
  const params = new URLSearchParams({
    window: window,
    accountPage: String(accountPage),
    accountPageSize: String(accountPageSize),
  });
  return apiRequest(`/tamper/overview?${params.toString()}`).then(normalizeTamper);
}

export async function fetchJ4NotifyTemplateOptions(): Promise<JNotifyTemplateOption[]> {
  const data = await contentApiRequest("/campaigns/overview");
  try {
    return normalizeNotifyTemplates(data);
  } catch (error) {
    throw new Error("收到的通知活动候选数据不完整，已停止显示。请重试。", { cause: error });
  }
}

export async function fetchJEmergencyOverviews(tab: "J1" | "J2" | "J3" | "J4",
  j3Window: "24h" | "7d" | "30d" = "24h",
  j3AccountPage = 1,
  j3AccountPageSize = 5,
): Promise<JEmergencyData> {
  switch (tab) {
    case "J1":
      return { killSwitch: await apiRequest("/kill-switches").then(normalizeKillSwitch) };
    case "J2":
      return { geoBlock: await apiRequest("/geo-block").then(normalizeGeo) };
    case "J3":
      return { tamper: await fetchJTamperOverview(j3Window, j3AccountPage, j3AccountPageSize) };
    case "J4": {
      const data = await apiRequest("/sop/playbooks");
      try {
        return { sop: normalizeSop(data) };
      } catch (error) {
        throw new Error("J4_RESPONSE_INVALID", { cause: error });
      }
    }
  }
}

export const jEmergencyActions: Omit<JEmergencyActions, "reloadJEmergency"> = {
  toggleJ1KillSwitch: (key, enabled, reason, context, commandKey) => apiRequest(`/kill-switches/${encodeURIComponent(key)}`, { method: "PUT", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ enabled: enabled ? "enabled" : "disabled", ...context }, reason)) }).then(() => undefined),
  emergencyDisableJ1: (keys, reason, operator, context, commandKey) => apiRequest("/kill-switches/emergency-disable", { method: "POST", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ keys, ...context }, reason, operator)) }).then(() => undefined),
  updateJ1Sla: (paramKey, value, expectedValue, reason, commandKey) => apiRequest(`/kill-switches/emergency-sla/${encodeURIComponent(paramKey)}`, { method: "PATCH", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ value, expectedValue }, reason)) }).then(() => undefined),
  updateJ1AutoRule: async (ruleId, value, expectedValue, reason, commandKey) => {
    const response = await apiRequest<unknown>(`/kill-switches/auto-rules/${encodeURIComponent(ruleId)}`, {
      method: "PATCH",
      headers: commandKey ? { "Idempotency-Key": commandKey } : undefined,
      body: JSON.stringify(withReason({ value, expectedValue }, reason)),
    });
    const updated = rec(rec(response).updated);
    if (updated.ruleId !== ruleId || typeof updated.value !== "string") throw new EmergencyOutcomeUncertainError();
    return updated.value;
  },
  confirmJ1AutoTrigger: (key, incidentId, decision, reason, commandKey) => apiRequest(`/kill-switches/auto-confirmations/${encodeURIComponent(key)}`, { method: "POST", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ incidentId, decision }, reason)) }).then(() => undefined),
  updateJ2Country: (countryCode, status, expectedStatus, triggerBasis, reason, commandKey) => apiRequest(`/geo-block/countries/${encodeURIComponent(countryCode)}`, { method: "PUT", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ status, expectedStatus, triggerBasis }, reason)) }).then(() => undefined),
  replaceJ2CountryList: (status, countries, expectedCountries, triggerBasis, reason, commandKey, context) => apiRequest(`/geo-block/country-lists/${encodeURIComponent(status)}`, { method: "PUT", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ status, countries, expectedCountries, triggerBasis }, reason)) }, context).then(() => undefined),
  updateJ2Endpoint: (endpointKey, mode, countries, expectedMode, expectedCountries, reason, commandKey, context) => apiRequest(`/geo-block/endpoints/${encodeURIComponent(endpointKey)}`, { method: "PUT", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ mode, countries, expectedMode, expectedCountries }, reason)) }, context).then(() => undefined),
  updateJ2EdgeJudge: (source, expectedSource, reason, commandKey, context) => apiRequest("/geo-block/edge-judge", { method: "PUT", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ source, expectedSource }, reason)) }, context).then(() => undefined),
  emergencyBlockJ2: (countries, triggerBasis, reason, commandKey, context) => apiRequest("/geo-block/emergency-blocks", { method: "POST", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ countries, triggerBasis }, reason)) }, context).then(() => undefined),
  loadJ3TamperPage: fetchJTamperOverview,
  updateJ3AlertConfig: (threshold, feedK4, expectedThreshold, expectedFeedK4, reason, commandKey, context) => apiRequest("/tamper/alert-config", { method: "PUT", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ threshold, feedK4, expectedThreshold, expectedFeedK4 }, reason)) }, undefined, context).then(() => undefined),
  createJ3Report: (window, reason, commandKey, masked) => sendJ3Report(JSON.stringify(withReason({ window, masked }, reason)), commandKey ?? idempotencyKey()),
  createJ4Playbook: (body, reason, commandKey, context) => apiRequest("/sop/playbooks", { method: "POST", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason(body, reason)) }, undefined, undefined, context).then(() => undefined),
  updateJ4Playbook: (code, body, reason, commandKey, context) => apiRequest(`/sop/playbooks/${encodeURIComponent(code)}`, { method: "PUT", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason(body, reason)) }, undefined, undefined, context).then(() => undefined),
  drillJ4Playbook: (code, reason, commandKey, context) => apiRequest(`/sop/playbooks/${encodeURIComponent(code)}/drills`, { method: "POST", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({}, reason)) }, undefined, undefined, context).then(() => undefined),
  executeJ4Playbook: (code, emergency, reason, confirmation, commandKey) => apiRequest(`/sop/playbooks/${encodeURIComponent(code)}/executions`, { method: "POST", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ emergency, ...confirmation }, reason)) }).then(() => undefined),
  cancelJ4Playbook: (code, executionId, reason, commandKey, context) => apiRequest(`/sop/playbooks/${encodeURIComponent(code)}/executions/${encodeURIComponent(executionId)}/cancel`, { method: "POST", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ emergency: false }, reason)) }, undefined, undefined, context).then(() => undefined),
  resumeJ4Playbook: (code, executionId, reason, commandKey, context) => apiRequest(`/sop/playbooks/${encodeURIComponent(code)}/executions/${encodeURIComponent(executionId)}/resume`, { method: "POST", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ emergency: false }, reason)) }, undefined, undefined, context).then(() => undefined),
  rollbackJ4Playbook: (code, executionId, reason, commandKey, context) => apiRequest(`/sop/playbooks/${encodeURIComponent(code)}/executions/${encodeURIComponent(executionId)}/rollback`, { method: "POST", headers: commandKey ? { "Idempotency-Key": commandKey } : undefined, body: JSON.stringify(withReason({ emergency: false }, reason)) }, undefined, undefined, context).then(() => undefined),
};
