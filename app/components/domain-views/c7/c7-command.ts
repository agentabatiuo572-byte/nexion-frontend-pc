"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { formatAdminApiError } from "@/lib/admin/error-messages";
import { createPendingMutationStore, isPendingCommandOwnedBy, isRetryExpired, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import * as api from "@/lib/admin/robots-api";
import { UsersRequestError, usersErrorStatus } from "@/lib/admin/user360-client";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import type { C7ConfirmError, C7ConfirmPhase } from "./c7-confirm";
import type { C7DetailTab } from "./c7-detail-context";
import { C7_TEXT } from "./c7-text";

type Passwords = { loginPassword?: string; paymentPin?: string };
type PasswordKind = "loginPassword" | "paymentPin";
type Public<T> = Omit<T, keyof Passwords>;
type AvatarFile = { name: string; type: string; data: string };

export function restoreC7AvatarFile(file: AvatarFile) {
  const bytes = Uint8Array.from(atob(file.data.slice(file.data.indexOf(",") + 1)), (byte) => byte.charCodeAt(0));
  return new File([bytes], file.name, { type: file.type });
}

export function saveC7AvatarFile(file: File): Promise<AvatarFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, type: file.type, data: String(reader.result) });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// The arguments here are the saved original. Passwords travel in the separate, transient argument.
const commands = {
  CREATE: (args: { body: Public<api.CreateRobotRequest> }, key: string, secrets: Passwords) =>
    api.createRobot({ ...args.body, loginPassword: secrets.loginPassword ?? "", paymentPin: secrets.paymentPin ?? "" }, key),
  PROFILE: (args: { userId: number; body: api.RobotProfileRequest }, key: string) => api.updateRobotProfile(args.userId, args.body, key),
  AVATAR: (args: { userId: number; body: api.RobotOperationNote & { file: AvatarFile } }, key: string) =>
    api.uploadRobotAvatar(args.userId, { ...args.body, file: restoreC7AvatarFile(args.body.file) }, key),
  PASSWORDS: (args: { userId: number; password: PasswordKind; body: api.RobotOperationNote }, key: string, secrets: Passwords) => {
    const value = secrets[args.password] ?? "";
    return api.resetRobotPasswords(args.userId, args.password === "loginPassword"
      ? { ...args.body, loginPassword: value } : { ...args.body, paymentPin: value }, key);
  },
  SESSIONS_REVOKE: (args: { userId: number; body: api.RobotOperationNote }, key: string) => api.revokeRobotSessions(args.userId, key, args.body),
  PHONE_REASSIGN: (args: { userId: number; body: api.RobotOperationNote }, key: string) => api.reassignRobotPhone(args.userId, key, args.body),
  STATUS: (args: { body: api.RobotStatusRequest }, key: string) => api.setRobotStatus(args.body, key),
  BALANCE: (args: { userId: number; body: api.RobotBalanceRequest }, key: string) => api.adjustRobotBalance(args.userId, args.body, key),
  RANK: (args: { userId: number; body: api.RobotRankRequest }, key: string) => api.setRobotRank(args.userId, args.body, key),
  RANK_AUTO: (args: { userId: number; body: api.RobotOperationNote }, key: string) => api.restoreRobotAutoRank(args.userId, key, args.body),
  DEVICES_GRANT: (args: { userId: number; body: api.RobotGrantDevicesRequest }, key: string) => api.grantRobotDevices(args.userId, args.body, key),
  DEVICE_DAILY_EARNING: (args: { deviceId: number; body: api.RobotDailyEarningRequest }, key: string) => api.updateRobotDailyEarning(args.deviceId, args.body, key),
  EARNINGS_BACKFILL: (args: { userId: number; body: api.RobotBackfillRequest }, key: string) => api.backfillRobotEarnings(args.userId, args.body, key),
  SPONSOR: (args: { userId: number; body: api.RobotSponsorRequest }, key: string) => api.updateRobotSponsor(args.userId, args.body, key),
  F3_LEG: (args: { userId: number; body: api.RobotTeamLegRequest }, key: string) => api.assignRobotTeamLeg(args.userId, args.body, key),
  ORDER_REFUND: (args: { userId: number; orderNo: string; body: api.RobotOperationNote }, key: string) =>
    api.refundRobotOrder(args.userId, args.orderNo, key, args.body),
  WITHDRAWAL_ARRIVE: (args: { withdrawalNo: string; body: api.RobotOperationNote }, key: string) =>
    api.markRobotWithdrawalArrived(args.withdrawalNo, key, args.body),
  WITHDRAWAL_RETURN: (args: { withdrawalNo: string; body: api.RobotOperationNote }, key: string) =>
    api.returnRobotWithdrawal(args.withdrawalNo, key, args.body),
  PAYOUT_ADDRESS: (args: { userId: number; network: api.RobotPayoutNetwork; body: api.RobotPayoutAddressRequest }, key: string) =>
    api.putRobotPayoutAddress(args.userId, args.network, args.body, key),
  PAYOUT_BANK_CARD: (args: { userId: number; body: api.RobotBankCardRequest }, key: string) => api.putRobotBankCard(args.userId, args.body, key),
  AMBASSADOR_APPROVE: (args: { applicationId: number; body: api.RobotOperationNote }, key: string) =>
    api.approveRobotAmbassadorApplication(args.applicationId, key, args.body),
  AMBASSADOR_REJECT: (args: { applicationId: number; body: api.RobotOperationNote }, key: string) =>
    api.rejectRobotAmbassadorApplication(args.applicationId, key, args.body),
  SUPPORT_AGENT: (args: { userId: number; body: api.RobotSupportAgentRequest }, key: string) => api.updateRobotSupportAgent(args.userId, args.body, key),
};

export type C7CommandKind = keyof typeof commands;
type CommandResult<K extends C7CommandKind> = Awaited<ReturnType<(typeof commands)[K]>>;
type CommandArgs<K extends C7CommandKind> = Parameters<(typeof commands)[K]>[0];

type CommandMeta = {
  scope: api.RobotReceiptScope;
  targets: api.RobotRef[];
  origin: { page: "list" } | { page: "detail"; tab: C7DetailTab } | { page: "pending"; tab: "withdrawals" | "ambassadors" };
  object: string;
  unknownLine?: string;
  rowLock?: string;
  /** Non-secret UI input needed to reopen a rejected draft. */
  draft?: unknown;
};

export type C7Operation<K extends C7CommandKind = C7CommandKind> =
  { [P in K]: CommandMeta & { kind: P; args: CommandArgs<P> } }[K];

export type C7Original<K extends C7CommandKind = C7CommandKind> = C7Operation<K> & PendingMutationRecord & {
  review?: "failed" | "retry-rejected" | "succeeded";
};
export type C7Reopen<K extends C7CommandKind = C7CommandKind> = { original: C7Original<K>; mode: "reconfirm" | "retry" };

const storageKey = "nexion-c7-pending-mutations";
const store = createPendingMutationStore<C7Original>({
  storageKey,
  retainExpiredRecords: true,
  isValidRecord: (row) => Object.hasOwn(commands, row.kind) && row.scope === row.fingerprint
    && typeof row.args === "object" && Array.isArray(row.targets) && typeof row.object === "string",
});

// The existing journal is tab-scoped. Keep its serialized records across tab closure without
// altering the shared store's behavior for any other family.
let restored = false;
function restoreJournal() {
  if (restored || typeof window === "undefined") return;
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (saved !== null) window.sessionStorage.setItem(storageKey, saved);
    restored = true;
  } catch { /* Save still requires both storage writes to succeed before sending. */ }
}

function mirrorRecord(commandKey: string, record?: C7Original) {
  const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as Record<string, C7Original>;
  if (record) saved[commandKey] = record;
  else delete saved[commandKey];
  if (Object.keys(saved).length) window.localStorage.setItem(storageKey, JSON.stringify(saved));
  else window.localStorage.removeItem(storageKey);
}

type Observation = { state: "querying" | "processing" | "not-found" | "query-failed" | "succeeded" | "rejected"; original: C7Original; line?: string };
const observations = new Map<string, Observation>();
const sending = new Set<string>();
const listeners = new Set<() => void>();
let revision = 0;

function publish() {
  revision++;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function c7Originals() {
  restoreJournal();
  return store.list();
}

export function c7Observations() {
  return [...observations.values()].filter(({ original }) => isPendingCommandOwnedBy(original));
}

export function useC7CommandJournal() {
  const owner = useAdminAuth((state) => state.session?.adminId);
  useSyncExternalStore(subscribe, () => revision, () => 0);
  return { originals: owner ? c7Originals() : [], observations: owner ? c7Observations() : [] };
}

export function c7RowLock(originals: readonly C7Original[], userId: number) {
  const original = originals.find((row) => row.targets.some((target) => target.userId === userId));
  return original ? original.rowLock ?? C7_TEXT.writeLocked : undefined;
}

export function c7CanWrite() {
  const auth = useAdminAuth.getState();
  return auth.isAuthenticated && !auth.logoutPending && !auth.logoutUnknown
    && !auth.session?.passwordChangeRequired && !!auth.session?.authorities.includes("user_c7_write");
}

export function c7CommandError(code: string, title: string, text?: string): C7ConfirmError {
  return {
    title,
    text: text ?? formatAdminApiError(code, "", "write"),
    final: code === "ROBOT_PHONE_RANGE_EXHAUSTED" || code === "ROBOT_PENDING_ALREADY_DECIDED"
      || code === "ROBOT_NOT_FOUND" || code === "ADMIN_AUTH_REQUIRED" || code === "FORBIDDEN",
  };
}

export function isC7Unknown(error: unknown) {
  if (!(error instanceof UsersRequestError)) return true;
  const status = usersErrorStatus(error);
  return status === undefined || status < 400 || status >= 500;
}

type SendResult<T> =
  | { state: "succeeded"; value: T; commandKey: string }
  | { state: "rejected"; code: string; text?: string }
  | { state: "unknown" | "blocked" | "denied" };

function forget(original: C7Original) {
  if (!isPendingCommandOwnedBy(original)) return;
  store.forget(original.scope, original.commandKey);
  try { mirrorRecord(original.commandKey); } catch { /* Keep the tab journal authoritative if the mirror is unavailable. */ }
}

function storeReview(original: C7Original, review: C7Original["review"]) {
  if (store.updateMetadata(original.scope, original.commandKey, { review })) {
    try { mirrorRecord(original.commandKey, { ...original, review }); } catch { /* The tab retains the review state. */ }
  }
}

function activeOriginal(commandKey: string) {
  return c7Originals().find((row) => row.commandKey === commandKey);
}

export function c7IsSending(original: C7Original) {
  return sending.has(original.commandKey);
}

export function noteC7ReplaySuccess(original: C7Original, refreshed: boolean | void) {
  if (refreshed === true && activeOriginal(original.commandKey)?.review === "succeeded") forget(original);
  observations.set(original.commandKey, {
    original, state: "succeeded", line: refreshed === true ? "已刷新最新数据。" : undefined,
  });
  publish();
}

export function c7NeedsPasswords(original: C7Original) {
  return original.kind === "CREATE" || original.kind === "PASSWORDS";
}

export function c7CanReplay(original: C7Original) {
  return c7CanWrite() && isPendingCommandOwnedBy(original) && !!activeOriginal(original.commandKey)
    && !sending.has(original.commandKey) && !isRetryExpired(original) && !original.review
    && observations.get(original.commandKey)?.state === "not-found";
}

export async function submitC7Command<K extends C7CommandKind>(
  operation: C7Operation<K>,
  options: { passwords?: Passwords; retry?: C7Original; writeBlocked?: string } = {},
): Promise<SendResult<CommandResult<K>>> {
  const { passwords = {}, retry, writeBlocked } = options;
  if (!c7CanWrite() || writeBlocked) return { state: "blocked" };
  const input = (retry ?? operation) as C7Operation;
  if (input.kind === "CREATE" && (!passwords.loginPassword || !passwords.paymentPin)) return { state: "blocked" };
  if (input.kind === "PASSWORDS" && !passwords[input.args.password]) return { state: "blocked" };
  const existing = c7Originals();
  let original: C7Original;
  if (retry) {
    if (!c7CanReplay(retry) || retry.kind !== operation.kind) return { state: "blocked" };
    original = retry;
  } else {
    if (existing.some((row) => (operation.kind === "CREATE" && row.kind === "CREATE") || operation.targets.some((target) =>
      row.targets.some((locked) => locked.userId === target.userId)))) return { state: "blocked" };
    const key = api.newRobotCommandKey();
    try {
      store.remember(operation.scope, key, operation);
      const saved = activeOriginal(key);
      if (!saved || !store.isDurablyStored(operation.scope, key)) throw new Error("A3_ORIGINAL_STORAGE_FAILED");
      mirrorRecord(key, saved);
      original = saved;
    } catch {
      store.forget(operation.scope, key);
      return { state: "rejected", code: "A3_ORIGINAL_STORAGE_FAILED" };
    }
  }

  const key = original.commandKey;
  sending.add(key);
  observations.delete(key);
  publish();
  try {
    // The union is serialized and restored as one discriminated object.
    const run = commands[original.kind] as (args: typeof original.args, key: string, passwords: Passwords) => Promise<CommandResult<K>>;
    const value = await run(original.args, key, passwords);
    if (retry && !c7NeedsPasswords(original)) storeReview(original, "succeeded");
    else forget(original);
    return { state: "succeeded", value, commandKey: key };
  } catch (error) {
    if (isC7Unknown(error)) return { state: "unknown" };
    const rejection = error as UsersRequestError;
    const status = usersErrorStatus(rejection);
    if (status === 401 || status === 403) {
      if (!retry) forget(original);
      if (status === 403) announcePermissionDenied();
      return { state: "denied" };
    }
    if (retry) storeReview(original, "retry-rejected");
    else forget(original);
    return { state: "rejected", code: rejection.code ?? "", text: rejection.message };
  } finally {
    sending.delete(key);
    publish();
  }
}

type Readback = (original: C7Original) => boolean | void | Promise<boolean | void>;
type RejectionReadback = (original: C7Original, receipt: Extract<api.RobotReceipt, { state: "REJECTED" }>, reason: string) =>
  string | undefined | Promise<string | undefined>;

export async function queryC7Command(original: C7Original, readback?: Readback, readRejection?: RejectionReadback) {
  const key = original.commandKey;
  if (!activeOriginal(key) || sending.has(key) || original.review || observations.get(key)?.state === "querying") return;
  const observe = (state: Observation["state"], line?: string) => {
    observations.set(key, { original, state, line });
    publish();
  };
  observe("querying");
  try {
    const receipt = await api.fetchRobotReceipt(original.scope, key, original.commandOwnerId!);
    if (!activeOriginal(key)) return;
    switch (receipt.state) {
      case "SUCCEEDED": {
        const refreshed = await readback?.(original);
        if (refreshed !== true) storeReview(original, "succeeded");
        else forget(original);
        observe("succeeded", refreshed === true ? "已刷新最新数据。" : undefined);
        break;
      }
      case "REJECTED": {
        const reason = formatAdminApiError(receipt.businessMessage, receipt.businessMessage, "write");
        let line: string | undefined;
        try {
          if (readRejection) line = await readRejection(original, receipt, reason);
          else await readback?.(original);
        } catch { /* The receipt still establishes the rejection if its readback fails. */ }
        forget(original);
        observe("rejected", line ?? reason);
        break;
      }
      case "FAILED":
        storeReview(original, "failed");
        observations.delete(key);
        publish();
        break;
      case "NOT_FOUND": observe("not-found"); break;
      case "PROCESSING":
      case "UNKNOWN": observe("processing"); break;
    }
  } catch {
    if (activeOriginal(key)) observe("query-failed");
  }
}

export function updateC7Rejection(original: C7Original, line: string) {
  const observation = observations.get(original.commandKey);
  if (observation?.state !== "rejected") return;
  observations.set(original.commandKey, { ...observation, line });
  publish();
}

export function completeC7Readback(matches: (original: C7Original) => boolean) {
  for (const original of c7Originals()) {
    if (original.review !== "succeeded" || !matches(original)) continue;
    forget(original);
    observations.set(original.commandKey, { original, state: "succeeded", line: "已刷新最新数据。" });
    publish();
  }
}

export function dismissC7Command(original: C7Original, verified: boolean) {
  const current = activeOriginal(original.commandKey);
  if (current) {
    if (!verified || (current.review !== "failed" && current.review !== "retry-rejected")) return;
    forget(current);
  }
  observations.delete(original.commandKey);
  publish();
}

export function useC7CommandDialog(onDenied: () => void) {
  const [phase, setPhase] = useState<C7ConfirmPhase>("idle");
  const [error, setError] = useState<C7ConfirmError>();
  const busy = useRef(false);

  async function submit<K extends C7CommandKind>(
    prepare: C7Operation<K> | (() => Promise<C7Operation<K>>),
    options: {
      title: string;
      writeBlocked?: string;
      passwords?: Passwords;
      retry?: C7Original;
      onSuccess: (value: CommandResult<K>, key: string) => void;
      onRejected?: (code: string, text?: string) => C7ConfirmError | Promise<C7ConfirmError>;
    },
  ) {
    if (busy.current) return;
    busy.current = true;
    setPhase("submitting");
    setError(undefined);
    try {
      const operation = typeof prepare === "function" ? await prepare() : prepare;
      const result = await submitC7Command(operation, options);
      if (result.state === "succeeded") options.onSuccess(result.value, result.commandKey);
      else if (result.state === "denied") onDenied();
      else if (result.state === "rejected") setError(await (options.onRejected?.(result.code, result.text)
        ?? c7CommandError(result.code, options.title, result.text)));
      setPhase(result.state === "unknown" ? "unknown" : "idle");
    } catch {
      setPhase("idle");
      setError(c7CommandError("A3_ORIGINAL_STORAGE_FAILED", options.title));
    } finally {
      busy.current = false;
    }
  }

  return { phase, error, submit, clear: () => { setPhase("idle"); setError(undefined); } };
}
