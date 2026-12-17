import { createPendingMutationStore, type PendingMutationRecord } from "./pending-mutation-store";

export type MaintenancePayload = { customerId: string; assignmentId: string; enabled: boolean; reason: string; expectedVersion: number };
export type MaintenanceRecord = PendingMutationRecord & { actorId: number; payload: MaintenancePayload };

/** 今日概览和工作台共用原记录；查询和解除仍在工作台。 */
export const maintenanceCommands = createPendingMutationStore<MaintenanceRecord>({
  storageKey: "nexion-admin-m-maintenance-v1",
  ttlMs: Math.floor(Number.MAX_SAFE_INTEGER / 2),
  retainExpiredRecords: true,
  isValidRecord: (row) => Boolean(Number.isSafeInteger(row.actorId) && row.payload?.customerId && row.payload.assignmentId && row.payload.reason),
});
