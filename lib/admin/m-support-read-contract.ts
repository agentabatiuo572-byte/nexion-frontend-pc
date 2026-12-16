import { adminAccountIdentity, adminIdentityFromOptionalParts, adminIdentityFromParts, parseAdminIdentity, type AdminIdentity } from "./admin-identity";
import { isAdminAuthFailure } from "./auth-session.ts";

export type MTicketAssigneeCandidate = {
  adminId: number;
  name: string;
};

export type MSupportAgentFailureKind = "none" | "auth" | "permission" | "malformed" | "unavailable";

export function supportContractMalformed(field: string): never {
  throw new Error(`SUPPORT_CONTRACT_MALFORMED:${field}`);
}

export type SupportTransferTarget = Record<string, unknown> & { targetNameIdentity?: AdminIdentity | null };
export type M1SupportAgentOverviewPayload = {
  agents: Record<string, unknown>[];
  advisorAssignments: Record<string, unknown>[];
  transferTargets: SupportTransferTarget[];
};

export class MContentReadError extends Error {
  readonly status: number;
  readonly apiCode: number | undefined;
  readonly backendMessage: string | undefined;
  /** Error payload `data`, e.g. the current holder returned with 409 SUPPORT_SESSION_BUSY. */
  readonly data: unknown;

  constructor(
    status: number,
    apiCode: number | undefined,
    backendMessage: string | undefined,
    message: string,
    data?: unknown,
  ) {
    super(message);
    this.name = "MContentReadError";
    this.status = status;
    this.apiCode = apiCode;
    this.backendMessage = backendMessage;
    this.data = data;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isPositiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) > 0;
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

// Strict support projections also reject undeclared fields inside a person reference.
export function strictSupportIdentity(value: unknown) {
  if (isRecord(value) && Object.keys(value).some(key => !["account", "displayName", "alias"].includes(key))) {
    supportContractMalformed("identity.unexpectedField");
  }
  return parseAdminIdentity(value);
}

// B309 supplies the login separately from the email; older rosters have neither account nor identity.
export function supportRosterAccount(name: string, row: Record<string, unknown>) {
  if (row.agentAccount != null && typeof row.agentAccount !== "string") supportContractMalformed("agentAccount");
  const agentAccount = row.agentAccount?.trim() || undefined;
  const identity = adminIdentityFromParts(name, agentAccount ?? "", row.alias);
  return { agentAccount, nameIdentity: agentAccount ? identity : undefined };
}

export function supportTransferTarget(row: Record<string, unknown>): SupportTransferTarget {
  if (row.targetType !== "agent" || row.username === undefined && row.alias === undefined) return row;
  if (!isNonEmptyString(row.targetName)) supportContractMalformed("targetName");
  return { ...row, targetNameIdentity: adminAccountIdentity(row.targetName, row.username, row.alias) };
}

export function customerAgentIdentity(row: Record<string, unknown>) {
  if (row.agentAlias === undefined) return parseAdminIdentity(row.agentIdentity);
  if (row.agentIdentity !== undefined) supportContractMalformed("agentIdentity");
  return adminIdentityFromOptionalParts(row.agentName, row.agentAccount, row.agentAlias);
}

export type ProfileNote = Record<string, unknown> & { authorIdentity?: AdminIdentity | null };
export type ProfilePeople = Record<string, unknown> & {
  service?: { status?: unknown; data?: (Record<string, unknown> & { agentIdentity?: AdminIdentity | null }) | null };
  annotations?: { status?: unknown; data?: (Record<string, unknown> & { notes?: ProfileNote[] }) | null };
};

// Both the workbench and conversation detail return these permission-scoped groups.
export function parseProfilePeople(groups: Record<string, unknown>): ProfilePeople {
  const { service, annotations } = groups;
  if (isRecord(service) && service.status === "READY" && isRecord(service.data)) {
    service.data.agentIdentity = customerAgentIdentity(service.data);
  }
  if (isRecord(annotations) && annotations.status === "READY" && isRecord(annotations.data) && Array.isArray(annotations.data.notes)) {
    for (const note of annotations.data.notes) {
      if (isRecord(note)) note.authorIdentity = parseAdminIdentity(note.authorIdentity);
    }
  }
  return groups;
}

// The legacy conversation model does not expose the rest of the profile groups.
export function conversationProfilePeople(groups: Record<string, unknown>): ProfilePeople | undefined {
  const { service, annotations } = parseProfilePeople(groups);
  const agentIdentity = service?.status === "READY" ? service.data?.agentIdentity : undefined;
  const notes = annotations?.status === "READY" ? annotations.data?.notes : undefined;
  const authors = Array.isArray(notes) ? notes.flatMap(note => note?.authorIdentity === undefined
    ? [] : [{ id: note.id, authorIdentity: note.authorIdentity }]) : [];
  if (agentIdentity === undefined && !authors.length) return undefined;
  return {
    ...(agentIdentity !== undefined && { service: { data: { agentIdentity } } }),
    ...(authors.length > 0 && { annotations: { data: { notes: authors } } }),
  };
}

export type SupportWriteEntity = Record<string, unknown> & {
  ownerAgentIdentity?: AdminIdentity | null;
  authorIdentity?: AdminIdentity | null;
  updatedByIdentity?: AdminIdentity | null;
};
// Other commands can return scalar JSON. Only entity fields are interpreted here.
type SupportWriteValue = SupportWriteEntity | string | number | boolean | null;
export type SupportWriteData = SupportWriteValue | SupportWriteValue[];

/** Successful M3 command bodies, including batch receipts, carry the original entity at the root. */
export function parseSupportWriteIdentities<T>(data: T): T & (SupportWriteData | undefined) {
  for (const row of Array.isArray(data) ? data : [data]) {
    if (!isRecord(row)) continue;
    if ("ownerAgentIdentity" in row) row.ownerAgentIdentity = parseAdminIdentity(row.ownerAgentIdentity);
    if ("authorIdentity" in row) row.authorIdentity = parseAdminIdentity(row.authorIdentity);
    if ("updatedByIdentity" in row) row.updatedByIdentity = parseAdminIdentity(row.updatedByIdentity);
  }
  return data as T & (SupportWriteData | undefined);
}

function isStringArray(value: unknown, allowEmpty: boolean): value is string[] {
  return Array.isArray(value)
    && (allowEmpty || value.length > 0)
    && value.every((item) => isNonEmptyString(item));
}

function isM1ServiceTypes(value: unknown): value is string[] {
  return isStringArray(value, false)
    && value.every((item) => item === "support" || item === "advisor")
    && new Set(value).size === value.length;
}

function m1OverviewMalformed(): never {
  throw new Error("M1_SUPPORT_AGENT_OVERVIEW_MALFORMED");
}

export function parseM1SupportAgentOverview(value: unknown): M1SupportAgentOverviewPayload {
  if (!isRecord(value)
    || !Array.isArray(value.agents)
    || !Array.isArray(value.advisorAssignments)
    || !Array.isArray(value.transferTargets)) {
    return m1OverviewMalformed();
  }
  const agents = value.agents;
  if (!agents.every((agentValue) => {
    if (!isRecord(agentValue) || !isPositiveSafeInteger(agentValue.adminId)) return false;
    const adminId = agentValue.adminId;
    return agentValue.id === String(adminId)
      && isNonEmptyString(agentValue.name)
      && typeof agentValue.email === "string"
      && isNonEmptyString(agentValue.adminRole)
      && (agentValue.status === "enabled" || agentValue.status === "disabled")
      && (agentValue.seatType === "MANAGER" || agentValue.seatType === "DEDICATED" || agentValue.seatType === "GENERAL")
      && isNonEmptyString(agentValue.position)
      && isM1ServiceTypes(agentValue.serviceTypes)
      && isStringArray(agentValue.tags, true)
      && (agentValue.maxConcurrent === null || isNonNegativeSafeInteger(agentValue.maxConcurrent))
      && typeof agentValue.enabled === "boolean"
      && typeof agentValue.assignmentEligible === "boolean"
      && (!agentValue.assignmentEligible || (agentValue.status === "enabled" && agentValue.enabled))
      && typeof agentValue.transferable === "boolean"
      && typeof agentValue.busy === "boolean"
      && isNonNegativeSafeInteger(agentValue.assignedUserCount)
      && isPositiveSafeInteger(agentValue.version)
      && isNonEmptyString(agentValue.updatedAt);
  })) return m1OverviewMalformed();

  const agentIds = agents.map((agent) => Number(agent.adminId));
  if (new Set(agentIds).size !== agents.length) {
    return m1OverviewMalformed();
  }
  const agentsById = new Map(agentIds.map((adminId, index) => [adminId, agents[index]]));

  const assignments = value.advisorAssignments;
  if (!assignments.every((assignment) => isRecord(assignment)
    && isPositiveSafeInteger(assignment.id)
    && isPositiveSafeInteger(assignment.agentAdminId)
    && agentsById.has(assignment.agentAdminId)
    && isPositiveSafeInteger(assignment.userId)
    && isNonEmptyString(assignment.status))) {
    return m1OverviewMalformed();
  }
  if (new Set(assignments.map((assignment) => assignment.id)).size !== assignments.length) {
    return m1OverviewMalformed();
  }

  const targets = value.transferTargets;
  if (!targets.every((target) => {
    if (!isRecord(target)
      || target.targetType !== "agent"
      || !isNonEmptyString(target.targetId)
      || !/^\d+$/.test(target.targetId)
      || !isNonEmptyString(target.targetName)
      || !isNonEmptyString(target.position)
      || !isM1ServiceTypes(target.serviceTypes)) return false;
    const agent = agentsById.get(Number(target.targetId));
    return Boolean(agent)
      && agent!.enabled === true
      && agent!.assignmentEligible === true
      && agent!.transferable === true
      && agent!.busy === false
      && target.targetName === agent!.name
      && target.position === agent!.position
      && JSON.stringify(target.serviceTypes) === JSON.stringify(agent!.serviceTypes);
  })) return m1OverviewMalformed();
  const expectedTargetIds = agents
    .filter((agent) => agent.assignmentEligible === true && agent.transferable === true && agent.busy === false)
    .map((agent) => String(agent.adminId));
  const targetIds = targets.map((target) => String(target.targetId));
  if (new Set(targetIds).size !== targets.length
    || expectedTargetIds.length !== targetIds.length
    || expectedTargetIds.some((id) => !targetIds.includes(id))) {
    return m1OverviewMalformed();
  }
  return { agents, advisorAssignments: assignments, transferTargets: targets.map(supportTransferTarget) };
}

export function parseMContentApiEnvelope<T>(status: number, text: string, requireData: boolean): T {
  const httpOk = status >= 200 && status < 300;
  let rawPayload: unknown;
  try {
    rawPayload = text ? JSON.parse(text) : null;
  } catch {
    if (!httpOk) throw new MContentReadError(status, undefined, undefined, `CONTENT_API_${status}`);
    throw new Error("CONTENT_API_MALFORMED_RESPONSE");
  }
  if (!isRecord(rawPayload)) {
    if (!httpOk) throw new MContentReadError(status, undefined, undefined, `CONTENT_API_${status}`);
    throw new Error("CONTENT_API_MALFORMED_RESPONSE");
  }
  const code = Number.isSafeInteger(rawPayload.code) ? Number(rawPayload.code) : undefined;
  const backendMessage = typeof rawPayload.message === "string" ? rawPayload.message : undefined;
  if (!httpOk || isAdminAuthFailure(status, backendMessage) || (code !== undefined && code >= 400)) {
    throw new MContentReadError(status, code, backendMessage, `CONTENT_API_${status}`, rawPayload.data);
  }
  if (code !== 0 || (requireData && !Object.prototype.hasOwnProperty.call(rawPayload, "data"))) {
    throw new Error("CONTENT_API_MALFORMED_RESPONSE");
  }
  return rawPayload.data as T;
}

export function parseTicketAssigneeCandidates(value: unknown): MTicketAssigneeCandidate[] {
  if (!Array.isArray(value)) throw new Error("M2_TICKET_ASSIGNEE_CANDIDATES_MALFORMED");
  const candidates = value.map((valueRow) => {
    if (!valueRow || typeof valueRow !== "object" || Array.isArray(valueRow)) {
      throw new Error("M2_TICKET_ASSIGNEE_CANDIDATES_MALFORMED");
    }
    const row = valueRow as Record<string, unknown>;
    const keys = Object.keys(row);
    if (keys.length !== 2 || keys.some((key) => key !== "adminId" && key !== "name")) {
      throw new Error("M2_TICKET_ASSIGNEE_CANDIDATES_MALFORMED");
    }
    if (!Number.isSafeInteger(row.adminId) || Number(row.adminId) <= 0
      || typeof row.name !== "string" || row.name.trim().length === 0) {
      throw new Error("M2_TICKET_ASSIGNEE_CANDIDATES_MALFORMED");
    }
    return { adminId: Number(row.adminId), name: row.name.trim() };
  });
  if (new Set(candidates.map((candidate) => candidate.adminId)).size !== candidates.length) {
    throw new Error("M2_TICKET_ASSIGNEE_CANDIDATES_MALFORMED");
  }
  return candidates;
}

export function isRetryableM1SupportAgentAbort(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "AbortError";
}

export function classifySupportAgentFailure(error: unknown): Exclude<MSupportAgentFailureKind, "none"> {
  if (error instanceof MContentReadError && (error.status === 401 || error.apiCode === 401)) return "auth";
  if (error instanceof MContentReadError && (error.status === 403 || error.apiCode === 403)) return "permission";
  if (error instanceof MContentReadError && (error.status >= 500 || error.apiCode === 500)) return "unavailable";
  if (error instanceof Error && (
    error.message === "M1_SUPPORT_AGENT_OVERVIEW_MALFORMED"
    || error.message === "ADMIN_IDENTITY_INVALID" || error.message.startsWith("SUPPORT_CONTRACT_MALFORMED:")
    || error.message === "CONTENT_API_MALFORMED_RESPONSE"
  )) return "malformed";
  return "unavailable";
}

export async function loadWithBoundedAbortRetry<T>(
  loader: () => Promise<T>,
  maxAttempts: number,
): Promise<T> {
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) {
    throw new Error("M1_SUPPORT_AGENT_RETRY_BOUND_INVALID");
  }
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await loader();
    } catch (error) {
      lastError = error;
      if (isRetryableM1SupportAgentAbort(error) && attempt < maxAttempts) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}
