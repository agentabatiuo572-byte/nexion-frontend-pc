import { explicitRejectionCode, isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { guardedFetch, formatAdminApiError } from "@/lib/admin/error-messages";
import { outcomeStaysUnknown } from "@/lib/admin/outcome-classification";
import { createPendingMutationStore, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { createA2CommandKey } from "@/lib/admin/a2-client";
import { parsePhoneOverview, parsePhonePage, parsePhoneReceipt, phoneLabels, record, validPhoneRequest, type PhoneCommand, type PhoneRequest, type PhoneReceipt, type PhoneVerification } from "@/lib/admin/phone-replacement-contract";
export class PhoneApiError extends Error {
    constructor(message: string, readonly status: number, readonly unknownOutcome = false, readonly fieldErrors: Record<string, string> = {}, readonly reasonCode = "") { super(message); }
}
class PhoneOutcomeUnknownError extends PhoneApiError {
    constructor(status: number, reasonCode = "") { super("提交结果暂不确定，请查询原操作，不要重新提交。", status, true, {}, reasonCode); }
}
class PhoneReadResponseError extends PhoneApiError {
    constructor() { super("收到的数据不完整，已停止显示。请重新查询。", 502); }
}
async function request(path: string, body?: unknown, key?: string): Promise<unknown> {
    let response: Response;
    try {
        response = await guardedFetch(path, { method: body === undefined ? "GET" : "POST", cache: "no-store",
            headers: body === undefined ? undefined : { "Content-Type": "application/json", "Idempotency-Key": key! },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    }
    catch {
        throw new PhoneApiError(body === undefined ? "网络连接失败，请检查网络后重试。" : "提交结果暂不确定，请查询原操作，不要重新提交。", 0, body !== undefined);
    }
    const result: unknown = await response.json().catch(() => null);
    // classification-ok: Validate the API envelope grammar; failure classification below uses the shared predicate.
    const validEnvelope = record(result) && Number.isInteger(result.code) && (result.code === 0 || (Number(result.code) >= 400 && Number(result.code) <= 599));
    if (!response.ok || !record(result) || result.code !== 0) {
        const reasonCode = record(result) && typeof result.message === "string" ? result.message : "";
        const apiCode = record(result) && typeof result.code === "number" ? result.code : null;
        if (body !== undefined && (response.headers.get("X-Nexion-Upstream-Outcome") === "unknown" || !validEnvelope
            || outcomeStaysUnknown(response.status, apiCode) || (apiCode !== null && apiCode !== 0 && outcomeStaysUnknown(apiCode)))) {
            throw new PhoneOutcomeUnknownError(response.ok && apiCode !== null ? apiCode : response.status, reasonCode);
        }
        const data = record(result) && record(result.data) ? result.data : null;
        const reason = typeof data?.reason === "string" && !/^[A-Z_\d:]+$/.test(data.reason) ? data.reason : null;
        const code = reasonCode;
        throw new PhoneApiError(reason ?? phoneLabels[code] ?? formatAdminApiError(code, response.status === 403 ? "当前权限或账号范围不允许访问，请返回选择其他账号。"
                : response.status === 401 ? "管理会话已失效，请重新登录。" : "请求未完成，请刷新后核实当前状态。", body === undefined ? "read" : "write"), response.ok && record(result) && typeof result.code === "number" ? result.code : response.status, false, record(data?.fieldErrors) ? data.fieldErrors as Record<string, string> : {}, code);
    }
    if (result.data == null) {
        if (body !== undefined) throw new PhoneOutcomeUnknownError(502);
        throw new PhoneReadResponseError();
    }
    return result.data;
}
const accountPath = (userId: string) => {
    if (!/^[1-9]\d*$/.test(userId))
        throw new Error("请先选择有效账号。");
    return `/api/admin/users/profiles/${userId}`;
};
const segment = (value: string) => encodeURIComponent(value);
export async function fetchPhoneOverview(userId: string) { return parsePhoneOverview(await request(`${accountPath(userId)}/phone-binding`)); }
export async function fetchPhoneRequests(userId: string, page = 1, size = 10) {
    const result = parsePhonePage<PhoneRequest>(await request(`${accountPath(userId)}/phone-replacement-requests?pageNum=${page}&pageSize=${size}`));
    if (!result.items.every(row => validPhoneRequest(row) && String(row.userId) === userId))
        throw new Error("申请记录与当前账号不匹配，请重新查询。");
    return result;
}
export async function fetchPhoneHistory(userId: string, kind: "SUCCESS" | "REQUEST" | "GRANT", page = 1, size = 10) {
    return parsePhonePage<Record<string, unknown>>(await request(`${accountPath(userId)}/phone-replacements?kind=${kind}&pageNum=${page}&pageSize=${size}`));
}
export async function fetchPhoneOperation(input: {
    operationId: string;
} | {
    commandType: string;
    idempotencyKey: string;
}): Promise<PhoneReceipt | null> {
    const suffix = "operationId" in input ? segment(input.operationId) : `by-idempotency-key?${new URLSearchParams(input)}`;
    try {
        return parsePhoneReceipt(await request(`/api/admin/phone-replacement-operations/${suffix}`));
    }
    catch (failure) {
        if (failure instanceof PhoneApiError && failure.status === 404)
            return null;
        throw failure;
    }
}
function verification(raw: unknown): PhoneVerification {
    if (!record(raw) || typeof raw.evidenceRef !== "string" || typeof raw.requestId !== "string" || typeof raw.supportRef !== "string"
        || typeof raw.verifiedBy !== "number" || typeof raw.verifiedAt !== "number")
        throw new PhoneReadResponseError();
    return raw as unknown as PhoneVerification;
}
export interface PendingPhoneCommand extends PendingMutationRecord {
    owner: number;
    userId: string;
    type: PhoneCommand;
    target: string;
    body: Record<string, unknown>;
    supportRef?: string;
    label?: string;
    userNo?: string;
}
const pending = createPendingMutationStore<PendingPhoneCommand>({ storageKey: "nexion-admin-phone-commands-v1", retainExpiredRecords: true,
    isValidRecord: row => Number.isSafeInteger(row.owner) && /^[1-9]\d*$/.test(row.userId)
        && ["PHONE_VERIFY", "PHONE_GRANT_ISSUE", "PHONE_REQUEST_CLOSE", "PHONE_GRANT_REVOKE"].includes(row.type)
        && typeof row.target === "string" && record(row.body) });
export function pendingPhoneCommands(owner: number, userId: string) { return pending.list().filter(row => row.owner === owner && row.userId === userId); }
export function preparePhoneCommand(owner: number, userId: string, type: PhoneCommand, target: string, body: Record<string, unknown>, context?: { supportRef?: string; label?: string; userNo?: string }) {
    if (pendingPhoneCommands(owner, userId).length)
        throw new Error("这个账号有一个操作结果还没确认，请先查询结果。");
    const key = createA2CommandKey("phone");
    const fingerprint = `${owner}|${userId}|${type}|${key}`;
    pending.remember(fingerprint, key, { owner, userId, type, target, body, ...context });
    if (!pending.isDurablyStored(fingerprint, key)) {
        pending.forget(fingerprint, key);
        throw new Error("浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。");
    }
    return pending.list().find(row => row.commandKey === key)!;
}
export function forgetPhoneCommand(row: PendingPhoneCommand) { pending.forget(row.fingerprint, row.commandKey); }
function commandPath(row: PendingPhoneCommand) {
    const prefix = accountPath(row.userId);
    if (row.type === "PHONE_GRANT_ISSUE")
        return `${prefix}/phone-replacement-grants`;
    if (row.type === "PHONE_GRANT_REVOKE")
        return `${prefix}/phone-replacement-grants/${segment(row.target)}/revoke`;
    return `${prefix}/phone-replacement-requests/${segment(row.target)}/${row.type === "PHONE_VERIFY" ? "verify" : "close"}`;
}
export async function submitPhoneCommand(row: PendingPhoneCommand): Promise<PhoneReceipt | PhoneVerification> {
    try {
        const data = await request(commandPath(row), row.body, row.commandKey);
        let result: PhoneReceipt | PhoneVerification;
        try {
            result = row.type === "PHONE_VERIFY" ? verification(data) : parsePhoneReceipt(data);
        }
        catch {
            throw new PhoneApiError("结果未知，请先查询原操作，不要重新提交。", 502, true);
        }
        matchPhoneResult(row, result);
        if (!("status" in result) || result.status !== "PENDING")
            forgetPhoneCommand(row);
        return result;
    }
    catch (failure) {
        // Only explicit rejection permits a new, freshly confirmed command. Transport/5xx retains evidence indefinitely.
        if (isExplicitRejection(failure))
            forgetPhoneCommand(row);
        throw failure;
    }
}
export async function recoverPhoneCommand(row: PendingPhoneCommand): Promise<PhoneReceipt | PhoneVerification | null> {
    let result: PhoneReceipt | PhoneVerification | null;
    if (row.type === "PHONE_VERIFY") {
        try {
            result = verification(await request(`${accountPath(row.userId)}/phone-replacement-verifications/by-idempotency-key?${new URLSearchParams({ idempotencyKey: row.commandKey })}`));
        }
        catch (failure) {
            if (failure instanceof PhoneApiError && failure.status === 404)
                return null;
            throw failure;
        }
    }
    else
        result = await fetchPhoneOperation({ commandType: row.type, idempotencyKey: row.commandKey });
    if (result) matchPhoneResult(row, result);
    if (result && (!("status" in result) || result.status !== "PENDING"))
        forgetPhoneCommand(row);
    return result;
}
function matchPhoneResult(row: PendingPhoneCommand, result: PhoneReceipt | PhoneVerification) {
    if ("evidenceRef" in result) {
        if (row.type !== "PHONE_VERIFY" || result.requestId !== row.target || result.verifiedBy !== row.owner
            || row.supportRef && result.supportRef !== row.supportRef) throw new PhoneOutcomeUnknownError(502);
    } else {
        if (result.commandType !== row.type) throw new PhoneOutcomeUnknownError(502);
        if (result.status === "SUCCEEDED") {
            const value = result.originalResult;
            if (!value || !result.auditRef || (row.type === "PHONE_GRANT_REVOKE" ? value.grantId !== row.target
                : value.requestId !== (row.type === "PHONE_GRANT_ISSUE" ? row.body.requestId : row.target))
                || value.userId != null && String(value.userId) !== row.userId) throw new PhoneOutcomeUnknownError(502);
        }
        if (result.status === "FAILED" && !result.auditRef) throw new PhoneOutcomeUnknownError(502);
    }
}
/** One installation's locked phone model, for C5 support. */
export interface PhoneModelLock {
    installationId: string; revision: number; platform: string | null; lockedModel: string | null; lockedChip: string | null; reportedModel: string | null;
    held: boolean; released: boolean; releasable: boolean; calibrationStatus: string | null; activationStatus: string | null; updatedAt: number | null;
}
function parseModelLock(value: unknown): PhoneModelLock {
    const text = (field: unknown) => field === null || field === undefined || typeof field === "string";
    if (!record(value) || typeof value.installationId !== "string" || !Number.isSafeInteger(value.revision)
        || typeof value.held !== "boolean" || typeof value.released !== "boolean" || typeof value.releasable !== "boolean"
        || ![value.platform, value.lockedModel, value.lockedChip, value.reportedModel, value.calibrationStatus, value.activationStatus].every(text)
        || !(value.updatedAt === null || value.updatedAt === undefined || Number.isSafeInteger(value.updatedAt)))
        throw new PhoneApiError("机型锁数据异常，请刷新。", 502);
    return value as unknown as PhoneModelLock;
}
export async function fetchPhoneModelLocks(userId: string): Promise<PhoneModelLock[]> {
    const value = await request(`${accountPath(userId)}/phone-model-locks`);
    if (!Array.isArray(value)) throw new PhoneApiError("机型锁数据异常，请刷新。", 502);
    return value.map(parseModelLock);
}
export interface PendingModelLockCommand extends PendingMutationRecord {
    owner: number; userId: string; installationId: string; label?: string; userNo?: string; lock: PhoneModelLock; returned?: boolean;
    receiptSupported?: true;
    receiptReadDenied?: true;
    rejection?: string;
    rejectionCode?: string;
    path: string; body: { reason: string; confirmed: true; expectedRevision: number };
}
const modelCommands = createPendingMutationStore<PendingModelLockCommand>({
    storageKey: "nexion-admin-c5-model-lock-commands-v1", retainExpiredRecords: true,
    isValidRecord: row => Number.isSafeInteger(row.owner) && typeof row.userId === "string"
        && typeof row.installationId === "string" && record(row.lock) && record(row.body) && typeof row.path === "string",
});
export function modelLockCommandRecords(owner: number, userId: string) { return modelCommands.list().filter(row => row.owner === owner && row.userId === userId); }
export function modelLockCommandBlocks(row: PendingModelLockCommand, installationId: string) {
    return row.installationId === installationId;
}
export async function submitModelLockCommand(owner: number, userId: string, lock: PhoneModelLock, reason: string, context?: { label: string; userNo: string }) {
    if (modelLockCommandRecords(owner, userId).some(row => modelLockCommandBlocks(row, lock.installationId))) throw new Error("此安装有机型锁处置待核实，请先核对原解除结果。");
    const commandKey = createA2CommandKey("phone-model-lock"), fingerprint = `${owner}|${userId}|${lock.installationId}`;
    const original = { owner, userId, installationId: lock.installationId, lock, ...context, receiptSupported: true as const,
        path: `${accountPath(userId)}/phone-model-locks/${segment(lock.installationId)}/release`,
        body: { reason: reason.trim(), confirmed: true as const, expectedRevision: lock.revision } };
    modelCommands.remember(fingerprint, commandKey, original);
    if (!modelCommands.isDurablyStored(fingerprint, commandKey)) { modelCommands.forget(fingerprint, commandKey); throw new Error("浏览器无法保存原请求，尚未提交解除。"); }
    let result: PhoneModelLock;
    try {
        result = await sendModelLockCommand({ ...original, fingerprint, commandKey });
    } catch (failure) {
        if (isExplicitRejection(failure)) modelCommands.forget(fingerprint, commandKey);
        throw failure;
    }
    modelCommands.remember(fingerprint, commandKey, { ...original, returned: true });
    return result;
}

export async function retryModelLockCommand(row: PendingModelLockCommand): Promise<PhoneModelLock> {
    const saved = modelLockCommandRecords(row.owner, row.userId).find(original => original.commandKey === row.commandKey);
    if (!saved?.receiptSupported || saved.receiptReadDenied || saved.expiresAt <= Date.now() || saved.returned || saved.rejection) throw new Error("这条原记录不能重发，请查询原解除结果或读回核对。");
    let result: PhoneModelLock;
    try {
        result = await sendModelLockCommand(saved);
    } catch (failure) {
        const rejectionCode = explicitRejectionCode(failure);
        if (rejectionCode) modelCommands.remember(saved.fingerprint, saved.commandKey, { ...saved, rejectionCode, rejection: failure instanceof Error ? failure.message : "原操作已被明确拒绝" });
        throw failure;
    }
    modelCommands.forget(row.fingerprint, row.commandKey);
    return result;
}

/** Both sends reuse the saved request, including its original revision. */
async function sendModelLockCommand(row: Omit<PendingModelLockCommand, "createdAt" | "expiresAt">): Promise<PhoneModelLock> {
    const result = parseModelLock(await request(row.path, row.body, row.commandKey));
    if (result.installationId !== row.installationId || !result.released) throw new PhoneOutcomeUnknownError(502);
    return result;
}

export function forgetModelLockCommand(row: PendingModelLockCommand) { modelCommands.forget(row.fingerprint, row.commandKey); }

export function isModelLockReceiptDenied(failure: unknown): boolean {
    return failure instanceof PhoneApiError && failure.status === 403 && failure.reasonCode === "PHONE_MODEL_LOCK_RELEASE_RECEIPT_FORBIDDEN";
}

export async function recoverModelLockCommand(row: PendingModelLockCommand): Promise<"succeeded" | "not-executed" | "not-found" | "unknown"> {
    if (!row.receiptSupported) throw new Error("这条原记录来自早期版本，查不了原结果，只能读取现在的安装状态，原记录继续保留。");
    let value: unknown;
    try {
        value = await request(`${row.path.replace(/\/release$/, "/release-receipt")}?${new URLSearchParams({ commandKey: row.commandKey })}`);
    } catch (failure) {
        if (failure instanceof PhoneApiError && failure.status === 404 && failure.reasonCode === "PHONE_MODEL_LOCK_RELEASE_NOT_FOUND") return "not-found";
        if (isModelLockReceiptDenied(failure)) modelCommands.updateMetadata(row.fingerprint, row.commandKey, { receiptReadDenied: true });
        throw failure;
    }
    if (!record(value) || value.commandKey !== row.commandKey || String(value.userId) !== row.userId
        || value.installationId !== row.installationId || typeof value.status !== "string") throw new PhoneOutcomeUnknownError(502);
    if (["FAILED", "CONFIRMED_NOT_EXECUTED"].includes(value.status)) {
        modelCommands.forget(row.fingerprint, row.commandKey);
        return "not-executed";
    }
    if (row.receiptReadDenied && (value.status === "PROCESSING" || value.status === "UNKNOWN") && value.response === null) {
        modelCommands.updateMetadata(row.fingerprint, row.commandKey, { receiptReadDenied: undefined });
    }
    if (!["SUCCEEDED", "CONFIRMED_SUCCEEDED"].includes(value.status)) return "unknown";
    const result = parseModelLock(value.response);
    if (result.installationId !== row.installationId || !result.released) throw new PhoneOutcomeUnknownError(502);
    modelCommands.forget(row.fingerprint, row.commandKey);
    return "succeeded";
}

export function settleReturnedModelLockCommands(owner: number, userId: string) { for (const row of modelLockCommandRecords(owner, userId)) if (row.returned && !row.rejection) modelCommands.forget(row.fingerprint, row.commandKey); }
