"use client";
import { useListSize, usePagerSnapshot } from "@/app/components/rd/use-list-size";
import { useCallback, useEffect, useRef, useState } from "react";
import { Clock3, Inbox, RefreshCw, ShieldCheck, Smartphone } from "lucide-react";
import { ListTime, BlockState, Button, Cell, Change, Check, CheckGroup, Decision, Drawer, Fact, Facts, Field, Fold, IconButton, Input, Modal, Notice, Panel, Segments, Select, StatusTag, Table, TableLoading, TableMessage, Td, Textarea, Th, Tr } from "@/app/components/rd";
import { focusFrame } from "@/app/components/rd/block-state";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { businessZone, businessZoneText, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { PhoneApiError, fetchPhoneOverview, fetchPhoneRequests, fetchPhoneHistory, fetchPhoneOperation, pendingPhoneCommands, modelLockCommandRecords, preparePhoneCommand, submitPhoneCommand, recoverPhoneCommand, type PendingPhoneCommand } from "@/lib/admin/phone-replacement-client";
import { PHONE_GRANT, PHONE_REVOKE, phoneLabel, phoneStatusHint, phoneStatusLabel, phoneCommandAllowed, record, type PhoneBinding, type PhoneCommand, type PhoneOverview, type PhonePage, type PhoneRequest, type PhoneReceipt, type PhoneVerification } from "@/lib/admin/phone-replacement-contract";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { PhoneFacts, PhoneIdentifier, PhoneReceiptView, phoneTime } from "../phone-replacement-receipt";
import { TechInfo } from "../recovery-panel";

const historyReceiptTypes = ["PHONE_GRANT_ISSUE", "PHONE_REQUEST_CLOSE", "PHONE_GRANT_REVOKE"];
import { PhoneModelLockSection, type PhoneReadAccess, type UpdatePhoneReadAccess } from "./phone-model-lock-section";
import { statusCell } from "./types";

type BindingConflict = {
    originalBinding: PhoneBinding;
    originalRequest: PhoneRequest;
    latest?: { binding: PhoneBinding | null; request?: PhoneRequest };
    readError?: string;
};

function isPendingPhoneRequest(request: PhoneRequest | undefined, overview: PhoneOverview | null): request is PhoneRequest {
    return !!request && !!overview?.eligibility.binding && request.status === "PENDING"
        && request.bindingVersion === overview.eligibility.binding.bindingVersion && request.expiresAt > overview.eligibility.serverNow;
}

function grantRequirements(overview: PhoneOverview | null, request: PhoneRequest | undefined, verification: PhoneVerification | null, owner: number, waiveCount: boolean, waiveInterval: boolean) {
    if (!overview || !isPendingPhoneRequest(request, overview)) return "请选择有效的待处理申请";
    if (request.supportLinkStatus !== "LINKED" || !request.supportRef || verification?.requestId !== request.requestId
        || verification.supportRef !== request.supportRef || verification.verifiedBy !== owner) return "先核实本申请的关联客服记录";
    if (!(waiveCount || waiveInterval)) return "至少选择一项豁免";
    if (!overview.eligibility.historyComplete && !waiveCount) return "历史次数未知，须选择次数豁免";
    if (overview.eligibility.binding?.changedAt == null && !waiveInterval) return "绑定时间未知，须选择间隔豁免";
    if ((overview.eligibility.grant ?? overview.pendingRequest?.grant)?.status === "ACTIVE") return "已有有效特批，不能叠加";
}

export function PhoneReplacementPanel({ userId, userLabel, userCode, active = true, readAccess, setReadAccess, onModelLocksOpened, onPendingChange, onBusyChange }: {
    onPendingChange?: () => void; onBusyChange?: (busy: boolean) => void;
    onModelLocksOpened?: () => void;
    active?: boolean;
    userCode: string;
    userId: string | null;
    userLabel: string;
    readAccess: PhoneReadAccess;
    setReadAccess: UpdatePhoneReadAccess;
}) {
    const session = useAdminAuth(s => s.session);
    const epoch = useAdminAuth(s => s.authEpoch);
    if (!session?.authorities.includes("user_c5_read")) return null;
    if (!userId) return <Panel title="手机绑定与换机特批" icon={Smartphone}><BlockState state="empty" title="先选择用户，再查看手机绑定与换机申请" /></Panel>;
    return <AccountPhonePanel key={`${session.adminId}:${epoch}:${userId}`} active={active} userId={userId} userLabel={userLabel} userCode={userCode} owner={session.adminId} rights={session.authorities} readAccess={readAccess} setReadAccess={setReadAccess} onModelLocksOpened={onModelLocksOpened} onPendingChange={onPendingChange} onBusyChange={onBusyChange} />;
}
function AccountPhonePanel({ userId, userLabel, userCode, active, owner, rights, readAccess, setReadAccess, onModelLocksOpened, onPendingChange, onBusyChange }: {
    onPendingChange?: () => void; onBusyChange?: (busy: boolean) => void;
    onModelLocksOpened?: () => void;
    userCode: string;
    active: boolean;
    userId: string;
    userLabel: string;
    owner: number;
    rights: string[];
    readAccess: PhoneReadAccess;
    setReadAccess: UpdatePhoneReadAccess;
}) {
    const canGrant = rights.includes(PHONE_GRANT), canRevoke = rights.includes(PHONE_REVOKE);
    const [overview, setOverview] = useState<PhoneOverview | null>(null);
    const [requests, setRequests] = useState<PhonePage<PhoneRequest> | null>(null);
    const requestSize = useListSize(10, () => setRequestPage(1));
    const historySize = useListSize(10, () => setPage(1));
    const [requestPage, setRequestPage] = useState(1);
    const [selected, setSelected] = useState<string>("");
    const [kind, setKind] = useState<"SUCCESS" | "REQUEST" | "GRANT">("SUCCESS");
    const [page, setPage] = useState(1);
    const [history, setHistory] = useState<PhonePage<Record<string, unknown>> | null>(null);
    const [historyError, setHistoryError] = useState("");
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);
    const [loading, setLoading] = useState(true);
    const [historyLoading, setHistoryLoading] = useState(true);
    const [denied, setDenied] = useState(false);
    const [verification, setVerification] = useState<PhoneVerification | null>(null);
    const [waiveCount, setWaiveCount] = useState(false);
    const [waiveInterval, setWaiveInterval] = useState(false);
    const [reason, setReason] = useState("");
    const [confirmed, setConfirmed] = useState(false);
    /** 后端明确拒绝这次提交：原因写在确认框里，框不关，理由和勾选保留（OP-81、OP-82）。 */
    const [confirmError, setConfirmError] = useState("");
    const [bindingConflict, setBindingConflict] = useState<BindingConflict | null>(null);
    const [confirm, setConfirm] = useState<{
        type: PhoneCommand;
        target: string;
        label: string;
    } | null>(null);
    const [receiptIndependent, setReceiptIndependent] = useState(false);
    const [receipt, setReceipt] = useState<PhoneReceipt | null>(null);
    const [pendingRows, setPendingRows] = useState<PendingPhoneCommand[]>([]);
    const [lookup, setLookup] = useState("");
    const [lookupType, setLookupType] = useState<PhoneCommand>(canGrant ? "PHONE_GRANT_ISSUE" : "PHONE_GRANT_REVOKE");
    const [lookupMode, setLookupMode] = useState("id");
    const live = useRef(true), mutation = useRef(false), generation = useRef(0), historyGeneration = useRef(0);
    const requireRequestSelection = useRef(false);
    const [detail, setDetail] = useState<"" | "requests" | "models" | "history">("");
    const workspace = useRef<HTMLDivElement>(null);
    const [historyRow, setHistoryRow] = useState<Record<string, unknown> | null>(null);
    const selection = requests?.items.find(row => row.requestId === selected) ?? (overview?.pendingRequest?.request.requestId === selected ? overview.pendingRequest.request : undefined);
    const modelLocksDenied = denied || readAccess.phoneDenied || readAccess.modelLocksDenied;
    useEffect(() => {
        if (!active || !onModelLocksOpened) return;
        if (!modelLocksDenied) {
            if (detail !== "models") {
                setDetail("models");
                return;
            }
            const heading = workspace.current?.querySelector<HTMLElement>('[aria-label="手机机型锁"] > .rd-panel-head > .rd-panel-title');
            if (heading && focusFrame(heading)) heading.closest<HTMLElement>('[aria-label="手机机型锁"]')?.scrollIntoView({ block: "nearest" });
        }
        onModelLocksOpened();
    }, [active, detail, modelLocksDenied, onModelLocksOpened]);
    useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
    const syncPending = useCallback(() => { setPendingRows(pendingPhoneCommands(owner, userId)); onPendingChange?.(); }, [owner, userId, onPendingChange]);
    const fail = useCallback((failure: unknown, accountRead = false, write = false) => {
        if (!live.current)
            return;
        const accountUnavailable = accountRead && failure instanceof PhoneApiError && failure.status === 404;
        if (accountUnavailable || failure instanceof PhoneApiError && [401, 403].includes(failure.status)) {
            if (accountRead) setReadAccess(current => current.phoneDenied ? current : { ...current, phoneDenied: true });
            generation.current++;
            historyGeneration.current++;
            if (failure instanceof PhoneApiError && failure.status === 403) announcePermissionDenied();
            setDenied(true);
            setLoading(false);
            setHistoryLoading(false);
            setOverview(null);
            setRequests(null);
            setHistory(null);
            setReceipt(null);
            setVerification(null);
            setConfirm(null);
            setPendingRows([]);
            setMessage("");
            setHistoryError("");
        }
        setError(accountUnavailable ? "当前账号不存在或不在可访问范围，请重新选择账号。" : failure instanceof Error ? (write ? displayAdminError : displayAdminReadError)(failure) : "请求未完成，请重新查询。");
    }, [setReadAccess]);
    const load = useCallback(async () => {
        const id = ++generation.current;
        setLoading(true);
        setError("");
        setOverview(null);
        setRequests(null);
        setVerification(null);
        try {
            const [summary, rows] = await Promise.all([fetchPhoneOverview(userId), fetchPhoneRequests(userId, requestPage, requestSize.pageSize)]);
            if (!live.current || id !== generation.current)
                return;
            setReadAccess(current => current.phoneDenied ? { ...current, phoneDenied: false } : current);
            setOverview(summary);
            setRequests(rows);
            setSelected(current => rows.items.some(r => r.requestId === current) || requireRequestSelection.current ? current : summary.pendingRequest?.request.requestId ?? "");
            syncPending();
        }
        catch (failure) {
            if (id === generation.current)
                fail(failure, true);
        }
        finally {
            if (live.current && id === generation.current)
                setLoading(false);
        }
    }, [userId, requestPage, requestSize.pageSize, syncPending, fail, setReadAccess]);
    const loadHistory = useCallback(async () => {
        const id = ++historyGeneration.current;
        setHistoryLoading(true);
        setHistory(null);
        setHistoryError("");
        try {
            const data = await fetchPhoneHistory(userId, kind, page, historySize.pageSize);
            if (live.current && id === historyGeneration.current)
                setHistory(data);
        }
        catch (failure) {
            if (live.current && id === historyGeneration.current) {
                setHistoryError(displayAdminReadError(failure));
                if (failure instanceof PhoneApiError && [401, 403, 404].includes(failure.status))
                    fail(failure, true);
            }
        }
        finally {
            if (live.current && id === historyGeneration.current)
                setHistoryLoading(false);
        }
    }, [userId, kind, page, historySize.pageSize, fail]);
    useEffect(() => { live.current = true; syncPending(); void load(); return () => { live.current = false; generation.current++; }; }, [load]);
    useEffect(() => { void loadHistory(); return () => { historyGeneration.current++; }; }, [loadHistory]);
    function acceptResult(result: PhoneReceipt | PhoneVerification | null, independent = false) {
        setReceipt(null);
        if (!result) {
            setMessage("暂未查到原操作，结果仍待核实。请保留原记录，稍后继续查询；不要重新提交。");
            return;
        }
        if ("evidenceRef" in result) {
            setVerification(result);
            setMessage("原核实记录已确认。请核对豁免项，再明确签发。");
        }
        else {
            setReceiptIndependent(independent);
            setReceipt(result);
            setMessage(result.status === "PENDING" ? "原操作仍在处理中，请稍后查询。" : "已取得原操作结果，请分别核对当前状态。");
        }
    }
    async function recover(row: PendingPhoneCommand) {
        if (mutation.current || !phoneCommandAllowed(row.type, rights))
            return;
        mutation.current = true;
        setBusy(true);
        setError("");
        setReceipt(null);
        setMessage("");
        try {
            const result = await recoverPhoneCommand(row);
            if (live.current) {
                acceptResult(result);
                syncPending();
                if (result && "status" in result) {
                    void load();
                    void loadHistory();
                }
            }
        }
        catch (failure) {
            // 查询只读：查到的结果和原操作对不上时原操作仍未知，用读取口吻写下一步，不说「不要重新提交」（OP-84、OP-93）。
            if (live.current && failure instanceof PhoneApiError && failure.unknownOutcome)
                setError("还没有原操作的确定结果，请保留原操作继续核对。");
            else
                fail(failure);
        }
        finally {
            mutation.current = false;
            if (live.current)
                setBusy(false);
        }
    }
    function begin(type: PhoneCommand, target: string, label: string) {
        if (!phoneCommandAllowed(type, rights) || busy || loading || pendingRows.length || !overview)
            return;
        setConfirm({ type, target, label });
        setConfirmed(false);
        setConfirmError("");
        setBindingConflict(null);
        setError("");
    }
    function closeConfirmation() {
        setConfirm(null);
        if (!bindingConflict) return;
        setBindingConflict(null);
        setReason("");
        setConfirmed(false);
        if (!bindingConflict.latest) void load();
    }
    async function reloadBindingConflict() {
        if (!bindingConflict || bindingConflict.latest || mutation.current) return;
        const conflict = bindingConflict;
        const id = ++generation.current;
        mutation.current = true;
        setBusy(true);
        setBindingConflict({ ...conflict, readError: undefined });
        try {
            const [summary, rows] = await Promise.all([fetchPhoneOverview(userId), fetchPhoneRequests(userId, requestPage, requestSize.pageSize)]);
            if (!live.current || id !== generation.current) return;
            const originalId = conflict.originalRequest.requestId;
            const currentRequest = summary.pendingRequest?.request;
            const request = rows.items.find(row => row.requestId === originalId) ?? (currentRequest?.requestId === originalId ? currentRequest : undefined);
            const binding = summary.eligibility.binding;
            setOverview(summary);
            setRequests(rows);
            setReason("");
            setConfirmed(false);
            // BINDING_VERSION_CHANGED invalidates the original application for signing.
            setVerification(null);
            setBindingConflict({ ...conflict, readError: undefined, latest: { binding, request } });
        } catch (failure) {
            if (!live.current || id !== generation.current) return;
            if (failure instanceof PhoneApiError && [401, 403, 404].includes(failure.status)) {
                fail(failure, true);
                return;
            }
            setBindingConflict({ ...conflict, readError: displayAdminReadError(failure) });
        } finally {
            mutation.current = false;
            if (live.current) setBusy(false);
        }
    }
    async function submit() {
        if (mutation.current || !confirm || bindingConflict || !confirmed || reason.trim().length < 8 || reason.trim().length > 200 || !overview || !phoneCommandAllowed(confirm.type, rights))
            return;
        if (confirm.type === "PHONE_GRANT_ISSUE" && (selection?.requestId !== confirm.target || grantInputBlock))
            return;
        mutation.current = true;
        setBusy(true);
        setError("");
        setConfirmError("");
        setReceipt(null);
        setMessage("");
        const body: Record<string, unknown> = { reason: reason.trim(), confirmed: true };
        if (confirm.type === "PHONE_GRANT_ISSUE")
            Object.assign(body, { requestId: selection!.requestId, expectedBindingVersion: selection!.bindingVersion, waiveCount, waiveInterval, evidenceRef: verification!.evidenceRef });
        try {
            const attempt = preparePhoneCommand(owner, userId, confirm.type, confirm.target, body, { label: userLabel, userNo: userCode, supportRef: selection?.supportRef ?? undefined });
            syncPending();
            const result = await submitPhoneCommand(attempt);
            if (!live.current)
                return;
            setConfirm(null);
            setReason("");
            acceptResult(result);
            syncPending();
            if (!("evidenceRef" in result)) {
                void load();
                void loadHistory();
            }
        }
        catch (failure) {
            // 明确拒绝：原命令已放下，框不关、输入保留。401/403 照旧关框清理；其余（结果未知等）转待核实条。
            if (live.current && confirm.type === "PHONE_GRANT_ISSUE" && failure instanceof PhoneApiError && failure.status === 409 && failure.reasonCode === "BINDING_VERSION_CHANGED" && isExplicitRejection(failure)) {
                syncPending();
                requireRequestSelection.current = true;
                setBindingConflict({ originalBinding: overview.eligibility.binding!, originalRequest: selection! });
            }
            else if (live.current && isExplicitRejection(failure) && !(failure instanceof PhoneApiError && [401, 403].includes(failure.status))) {
                syncPending();
                setConfirmError(displayAdminError(failure));
            }
            else {
                fail(failure, false, true);
                if (live.current) {
                    syncPending();
                    setConfirm(null);
                }
            }
        }
        finally {
            mutation.current = false;
            if (live.current)
                setBusy(false);
        }
    }
    async function query(input?: string) {
        if (mutation.current || !(canGrant || canRevoke) || (!input && !lookup.trim()))
            return;
        mutation.current = true;
        setBusy(true);
        setError("");
        setReceipt(null);
        setMessage("");
        try {
            const result = await fetchPhoneOperation(input || lookupMode === "id" ? { operationId: input || lookup.trim() } : { commandType: lookupType, idempotencyKey: lookup.trim() });
            if (live.current) {
                acceptResult(result, !input);
            }
        }
        catch (failure) {
            fail(failure);
        }
        finally {
            mutation.current = false;
            if (live.current)
                setBusy(false);
        }
    }
    const modelRecords = modelLocksDenied ? [] : modelLockCommandRecords(owner, userId);
    const requestPager = usePagerSnapshot(requests?.items.length ? { page: requests.pageNum, size: requests.pageSize } : null, loading, userId);
    const historyPager = usePagerSnapshot(history?.items.length ? { page: history.pageNum, size: history.pageSize } : null, historyLoading, userId);
    const blocked = busy || loading || denied || !!confirm || pendingRows.length > 0;
    const usableRequest = isPendingPhoneRequest(selection, overview);
    const activeGrant = overview?.eligibility.grant ?? overview?.pendingRequest?.grant;
    const grantInputBlock = grantRequirements(overview, selection, verification, owner, waiveCount, waiveInterval);
    const grantBlock = blocked ? "先完成当前操作或查询原操作" : grantInputBlock;
    const conflictBlock = bindingConflict && (bindingConflict.readError ? "最新的绑定和申请加载失败，先重试" : "先加载最新的绑定和申请");
    // 绑定冲突在同一个确认框里走完（OP-97）：读到最新、原申请已不能签时，框里只留结论、差异和「取消」，不再画过期的对象和理由框。
    const conflictFinal = !!bindingConflict?.latest;
    const conflictReading = !!bindingConflict && !bindingConflict.latest && busy;
    const conflictPhase = !bindingConflict ? "" : conflictFinal ? "final" : bindingConflict.readError ? "failed" : conflictReading ? "reading" : "conflict";
    const conflictBox = useRef<HTMLDivElement>(null);
    // 原申请已不能签时，页上的「确认一次授权」换成带原因的灰按钮（换了节点），关框后焦点仍交回这个触发按钮，读得到不能签的原因（OP-46）。
    const grantTrigger = useRef<HTMLButtonElement>(null);
    // 冲突出现、读失败、读到最新时，焦点交给框里的这一块：确认按钮换成不可点、「加载最新」读完卸下，焦点都不能掉出框（OP-46）。读取中焦点留在转圈的按钮上。
    useEffect(() => { if (conflictPhase && conflictPhase !== "reading") conflictBox.current?.focus(); }, [conflictPhase]);
    // 框里冲突这一块的话：先说这次没有签发，读到最新后说能不能接着签、下一步去哪（OP-97、OP-152）。「被别人改过」用橙黄，不用红（VS-107）。
    const conflictView = bindingConflict && (!bindingConflict.latest
        ? bindingConflict.readError
            ? { title: "最新的绑定和申请加载失败", body: bindingConflict.readError, action: "重试" }
            : { title: "手机绑定已变化，这次没有签发", body: "先加载最新的绑定和申请，再决定是否签发。", action: "加载最新" }
        : { title: bindingConflict.latest.request ? "原申请已失效，不能签发" : "原申请没读到，不能签发", body: "取消后点「选择换机申请」另选申请，核实关联记录后再签发。" });
    // 读到最新后别人改了什么：已经生效的变化，新值用正文色（Change settled），只列变了的绑定项。
    const conflictLatest = bindingConflict?.latest;
    const conflictInstall = bindingConflict && conflictLatest ? [bindingConflict.originalBinding.installationId, conflictLatest.binding?.installationId ?? "尚未绑定手机"] : [];
    const conflictTime = bindingConflict && conflictLatest ? [phoneTime(bindingConflict.originalBinding.changedAt), phoneTime(conflictLatest.binding?.changedAt)] : [];
    const conflictStatus = bindingConflict && conflictLatest ? [phoneStatusLabel(bindingConflict.originalRequest.status), conflictLatest.request ? phoneStatusLabel(conflictLatest.request.status) : "没读到"] : [];
    const conflictDiff = bindingConflict && conflictLatest && <Facts>
      <Fact k="用户">{userLabel}</Fact>
      <Fact k="原申请"><span data-mono>{bindingConflict.originalRequest.requestNo}</span></Fact>
      <Fact k="申请状态">{conflictStatus[0] === conflictStatus[1] ? conflictStatus[1] : <Change from={conflictStatus[0]} to={conflictStatus[1]} settled />}</Fact>
      {conflictInstall[0] !== conflictInstall[1] && <Fact k="绑定安装"><Change from={<span data-mono>{conflictInstall[0]}</span>} to={<span data-mono>{conflictInstall[1]}</span>} settled /></Fact>}
      {conflictTime[0] !== conflictTime[1] && <Fact k="最近绑定时间"><Change from={conflictTime[0]} to={conflictTime[1]} settled /></Fact>}
    </Facts>;
    // 确认框里的对象写运营在申请记录里看到的申请编号（和回执详情同名）；撤销时写这条特批来自哪张申请（本页读到时）和特批号。内部的申请标识和绑定版本不常显（TX-16、OP-154）。
    const confirmRequestId = confirm?.type === "PHONE_GRANT_REVOKE" ? activeGrant?.grantId === confirm.target ? activeGrant.requestId : undefined : confirm?.target;
    const confirmRequest = confirmRequestId ? requests?.items.find(row => row.requestId === confirmRequestId) ?? (overview?.pendingRequest?.request.requestId === confirmRequestId ? overview.pendingRequest.request : undefined) : undefined;
    const confirmLabel = confirm?.type === "PHONE_VERIFY" ? "确认核实关联记录" : confirm?.type === "PHONE_REQUEST_CLOSE" ? "不予授予并关闭申请" : confirm?.type === "PHONE_GRANT_REVOKE" ? "确认撤销授权" : "确认一次授权";
    return <div ref={workspace} className="c5-phone-workspace" data-proof="c5-phone-replacement" aria-label="手机绑定与一次性特批">
      {error && <Notice tone="warn">{error}</Notice>}
      {message && !denied && <Notice tone="progress">{message}</Notice>}
      {pendingRows.length > 0 && <Notice tone="warn" title="提交结果待核实" actionBelow action={pendingRows.filter(row => phoneCommandAllowed(row.type, rights)).map(row => <Button key={row.commandKey} size="sm" loading={busy} onClick={() => void recover(row)}>查询原操作结果</Button>)}>
        {pendingRows.filter(row => phoneCommandAllowed(row.type, rights)).map(row => <Fold key={row.commandKey} title={phoneLabel(row.type)} summary={<>{row.label ?? userLabel} · <ListTime value={row.createdAt} /></>}><Facts><Fact k="原确认对象">{row.target}</Fact><Fact k="原操作标识">{row.commandKey}</Fact><Fact k="恢复方式">{row.expiresAt <= Date.now() ? "已过 24 小时，保留记录，仅查询" : "只查询原操作，不重新提交"}</Fact></Facts><PhoneFacts value={row.body} /></Fold>)}
        {pendingRows.some(row => !phoneCommandAllowed(row.type, rights)) && <span>恢复原处置权限后查询，原记录继续保留。</span>}
      </Notice>}
      {/* 明细收起时的入口：读得到的原记录先说结果未知或已拒绝；只剩回执读不到的，只说记录还在、详情读不到，不露原理由（C5 重构说明「2026-11-12 后端同步」：403 保留记录、收起原理由）。 */}
      {detail !== "models" && modelRecords.length > 0 && (() => {
        const readable = modelRecords.filter(row => !row.receiptReadDenied);
        return <Notice tone="warn" title={readable.some(row => !row.rejection) ? "机型锁解除结果未知" : readable.length ? "机型锁解除已拒绝" : "原解除记录已保留"} action={<Button size="sm" onClick={() => setDetail("models")}>查看手机机型锁</Button>}>{readable.length ? "原解除记录已保留，请展开核对原解除结果。" : "结果详情现在读不到，可以查看机型锁现在的值。"}</Notice>;
      })()}
      <Panel title="手机绑定与换机条件" icon={Smartphone} sub={businessZoneText()} explain="处理更换手机设备的申请，与更改登录手机号分开统计。特批只放宽次数或间隔，仍由用户回 App 主动确认。" actions={<IconButton aria-label="刷新手机绑定与换机申请" disabled={busy || loading || !!confirm || denied} onClick={() => { void load(); void loadHistory(); }}><RefreshCw size={16} /></IconButton>}>
        {denied ? <BlockState state="denied" title="暂时无法查看此用户" detail="请重新选择用户或登录后再试。" /> : loading ? <BlockState state="loading" title="正在加载手机与申请状态" /> : !overview ? <BlockState state="error" title="手机信息未能加载" onRetry={() => void load()} /> : <>
          <div className="c5-phone-summary">
            <Facts><Fact k="手机绑定">{overview.eligibility.binding ? "已绑定" : "未绑定"}</Fact><Fact k="绑定安装"><span data-mono>{overview.eligibility.binding?.installationId ?? "—"}</span></Fact><Fact k="最近绑定时间">{phoneTime(overview.eligibility.binding?.changedAt)}</Fact></Facts>
            <Facts><Fact k="换机资格"><StatusTag tone={overview.eligibility.canReplace ? "ok" : "warn"}>{overview.eligibility.canReplace ? "可更换" : "暂不能更换"}</StatusTag></Fact><Fact k="统计期内已换机">{overview.eligibility.usedCount == null ? "待核实" : `${overview.eligibility.usedCount} 次`}</Fact><Fact k="剩余可换次数">{overview.eligibility.remainingCount == null ? "待核实" : `${overview.eligibility.remainingCount} 次`}</Fact><Fact k="最早可更换时间">{phoneTime(overview.eligibility.nextAllowedAt)}</Fact></Facts>
          </div>
          {overview.eligibility.binding && <Fold title="绑定技术详情" summary={`绑定版本 ${overview.eligibility.binding.bindingVersion}`}><PhoneFacts value={overview.eligibility.binding} /></Fold>}
          {!overview.eligibility.historyComplete && <Notice tone="warn">历史次数待核实，不按零次计算。</Notice>}
          {overview.executionPauseReason && <Notice tone="warn" title="手机执行已暂停">{phoneLabel(overview.executionPauseReason)}</Notice>}
          {!overview.eligibility.canReplace && <Notice tone="warn" title="暂不能更换手机">{overview.eligibility.blockedReasons.length ? <ul className="c5-blocked-reasons">{overview.eligibility.blockedReasons.map((value, index) => <li key={`${value}:${index}`}>{phoneLabel(value)}</li>)}</ul> : "请核对当前绑定状态和换机条件。"}</Notice>}
          {overview.eligibility.canReplace && <Notice tone="ok">已满足换机条件，需由用户在 App 中确认更换。</Notice>}
        </>}
      </Panel>
      {!denied && overview && <>
        <Panel aria-label="待处理换机申请" title="当前换机申请" icon={Inbox} sub={selection?.requestNo} actions={<Button size="sm" disabled={busy || loading || !!confirm} onClick={() => setDetail(detail === "requests" ? "" : "requests")}>选择换机申请</Button>}>
          {!selection ? <BlockState state="empty" title="暂无选中的换机申请" detail="可从申请记录选择一条，核对后再处置。" /> : <>
            <Facts><Fact k="目标安装"><span data-mono>{selection.targetInstallationId}</span></Fact><Fact k="申请状态"><StatusTag tone={selection.status === "PENDING" ? "warn" : "done"} explain={phoneStatusHint(selection.status)}>{statusCell(phoneStatusLabel(selection.status))}</StatusTag></Fact><Fact k="客服关联">{phoneLabel(selection.supportLinkStatus)}</Fact><Fact k="客服会话引用">{selection.supportRef ?? "未关联"}</Fact><Fact k="申请到期">{phoneTime(selection.expiresAt)}</Fact></Facts>
            {canGrant && <>
              <CheckGroup legend="本次特批范围" explain="特批有效 24 小时，仅可使用一次。不会直接绑定或激活手机；不能解除禁换、账户限制、风险暂停、校准或条款要求。"><Check checked={waiveCount} disabled={blocked || !usableRequest} onChange={event => setWaiveCount(event.target.checked)} label="豁免次数限制" /><Check checked={waiveInterval} disabled={blocked || !usableRequest} onChange={event => setWaiveInterval(event.target.checked)} label="豁免间隔限制" /></CheckGroup>
              {!overview.eligibility.historyComplete && <Notice tone="warn">历史次数未知，须勾选次数豁免；未知标记继续保留。</Notice>}
              {overview.eligibility.binding?.changedAt == null && <Notice tone="warn">原绑定时间未知，须勾选间隔豁免。</Notice>}
              <div className="rd-toolbar" data-end=""><span className="rd-toolbar-note">{verification?.requestId === selected ? `已核实 · ${phoneTime(verification.verifiedAt)}` : "签发前先核实关联客服记录"}</span><Button variant="danger-outline" disabledReason={blocked ? "先核对当前操作" : !usableRequest ? "仅有效待处理申请可以关闭" : undefined} onClick={() => begin("PHONE_REQUEST_CLOSE", selection.requestId, "不予授予并关闭申请")}>不予授予</Button><Button disabledReason={blocked ? "先核对当前操作" : !usableRequest ? "申请已到期或不在待处理状态" : selection.supportLinkStatus !== "LINKED" ? "先关联客服记录" : undefined} onClick={() => begin("PHONE_VERIFY", selection.requestId, "核实关联记录")}>核实关联记录</Button><Button ref={grantTrigger} variant="primary" disabledReason={grantBlock} onClick={() => begin("PHONE_GRANT_ISSUE", selected, "授予一次换机特批")}>确认一次授权</Button></div>
            </>}
            <Fold title="申请技术详情" summary="理由、版本与核实记录"><PhoneFacts value={selection} />{verification && <PhoneFacts value={verification} />}</Fold>
          </>}
        </Panel>
        {!activeGrant && <div className="c5-context-line">暂无有效特批</div>}
        {activeGrant && <Panel aria-label="当前换机特批" title="当前换机特批" icon={ShieldCheck} sub={businessZoneText()} actions={canRevoke && <Button variant="danger-outline" size="sm" disabledReason={blocked ? "先核对当前操作" : activeGrant.status !== "ACTIVE" ? "只有仍有效的特批可以撤销" : undefined} onClick={() => begin("PHONE_GRANT_REVOKE", activeGrant.grantId, "撤销一次换机特批")}>撤销授权</Button>}>
          <Facts><Fact k="授权状态"><StatusTag tone={activeGrant.status === "ACTIVE" ? "ok" : "done"} explain={phoneStatusHint(activeGrant.status)}>{statusCell(phoneStatusLabel(activeGrant.status))}</StatusTag></Fact><Fact k="有效期至">{phoneTime(activeGrant.expiresAt)}</Fact><Fact k="剩余使用次数">{activeGrant.remainingUses == null ? "待核实" : `${activeGrant.remainingUses} 次`}</Fact><Fact k="次数豁免">{activeGrant.waiveCount ? "是" : "否"}</Fact><Fact k="间隔豁免">{activeGrant.waiveInterval ? "是" : "否"}</Fact></Facts><Fold title="查看特批详情" summary={activeGrant.grantId}><PhoneFacts value={activeGrant} /></Fold>
        </Panel>}
        {overview.pendingOperations.map(row => <Notice key={row.operationId} tone="warn" title="正在处理的操作" action={(canGrant || canRevoke) && <Button size="sm" disabled={busy} onClick={() => void query(row.operationId)}>查询原操作</Button>}>{phoneLabel(row.commandType)} · <ListTime value={row.submittedAt} /></Notice>)}
      </>}
      {!denied && <>
        <div className="c5-detail-switch" aria-label="手机明细"><Button aria-pressed={detail === "requests"} onClick={() => setDetail(detail === "requests" ? "" : "requests")}>申请记录</Button><Button aria-pressed={detail === "models"} onClick={() => setDetail(detail === "models" ? "" : "models")}>手机机型锁</Button><Button aria-pressed={detail === "history"} onClick={() => setDetail(detail === "history" ? "" : "history")}>成功换机与特批历史</Button></div>
        {detail === "requests" && <Panel title="申请记录" sub={requestPager ? `第 ${requestPager.page} 页 · 每页 ${requestPager.size} 条 · ${businessZoneText()}` : businessZoneText()} flush><Table aria-label="换机申请" label="换机申请" className="c5-phone-requests"><thead><tr><Th>申请</Th><Th>目标安装</Th><Th>状态</Th><Th sticky="end">操作</Th></tr></thead><tbody>{loading ? <TableLoading columns={4} /> : requests?.items.map(row => <Tr key={row.requestId} selected={row.requestId === selected}><Td><Cell main={<PhoneIdentifier value={row.requestNo} />} sub={<ListTime value={row.createdAt} />} title={row.requestNo} /></Td><Td><Cell mono main={<PhoneIdentifier value={row.targetInstallationId} />} title={row.targetInstallationId} /></Td><Td><StatusTag tone={row.status === "PENDING" ? "warn" : "done"} explain={phoneStatusHint(row.status)}>{statusCell(phoneStatusLabel(row.status))}</StatusTag></Td><Td sticky="end"><Button size="sm" disabled={blocked} onClick={() => { setSelected(row.requestId); setVerification(null); setWaiveCount(false); setWaiveInterval(false); setDetail(""); }}>选择申请</Button></Td></Tr>)}{!loading && !requests?.items.length && <TableMessage columns={4}>{error ? "申请尚未确认，请刷新" : "本页暂无换机申请"}</TableMessage>}</tbody></Table>{requestPager && <div className="rd-pager" data-list-pager="" data-list-label="换机申请"><span className="rd-pager-range">第 {requestPager.page} 页 · 共 — 条</span><div className="rd-pager-tools"><span className="rd-pager-size"><Select aria-label="换机申请每页条数" value={String(requestPager.size)} disabled={blocked} onChange={value => requestSize.onPageSize(Number(value))} options={requestSize.sizes.map(size => ({ value: String(size), label: `${size} 条/页` }))} /></span><Button size="sm" aria-label="换机申请 上一页" disabled={blocked || requestPage === 1} onClick={() => setRequestPage(value => value - 1)}>上一页申请</Button><Button size="sm" aria-label="换机申请 下一页" disabled={blocked || !requests?.hasMore} onClick={() => setRequestPage(value => value + 1)}>下一页申请</Button></div></div>}</Panel>}
        {detail === "models" && <PhoneModelLockSection active={active} userId={userId} userCode={userCode} userLabel={userLabel} rights={rights} readAccess={readAccess} setReadAccess={setReadAccess} onPendingChange={onPendingChange} onBusyChange={onBusyChange} />}
        {detail === "history" && <Panel aria-label="换机与处置历史" title="换机与处置历史" icon={Clock3} sub={businessZoneText()} actions={<Segments label="记录类型" value={kind} onChange={value => { setKind(value); setPage(1); }} items={[{ value: "SUCCESS", label: "成功换机" }, { value: "REQUEST", label: "申请记录" }, { value: "GRANT", label: "特批记录" }]} />} flush>
          {historyError && <BlockState state="error" title="历史记录未能读取" detail={historyError} onRetry={() => void loadHistory()} retryLabel="重试历史查询" />}
          <Table aria-label="换机历史" label="换机历史" className="c5-phone-history"><thead><tr><Th>记录</Th><Th>对象</Th><Th>状态</Th><Th sticky="end">操作</Th></tr></thead><tbody>{historyLoading ? <TableLoading columns={4} /> : history?.items.map((row, index) => { const objectId = kind === "SUCCESS" ? row.sourceId : row.targetInstallationId; return <Tr key={index} selected={historyRow === row} onOpen={() => setHistoryRow(row)}><Td><Cell main={<PhoneIdentifier value={String(row.requestNo ?? row.grantId ?? row.operationId ?? row.requestId ?? "换机记录")} />} sub={<ListTime value={row.createdAt ?? row.issuedAt ?? row.committedAt} />} title={String(row.requestNo ?? row.grantId ?? row.operationId ?? row.requestId ?? "")} /></Td><Td>{objectId != null && <Cell mono main={<PhoneIdentifier value={String(objectId)} />} title={String(objectId)} />}</Td><Td><StatusTag tone={row.status === "PENDING" ? "warn" : row.status === "ACTIVE" ? "ok" : "done"} explain={phoneStatusHint(row.status)}>{row.status ? statusCell(phoneStatusLabel(row.status)) : kind === "SUCCESS" ? "换机成功" : "—"}</StatusTag></Td><Td sticky="end"><Button size="sm" onClick={() => setHistoryRow(row)}>查看详情</Button></Td></Tr>; })}{!historyLoading && !history?.items.length && <TableMessage columns={4}>{historyError ? "历史记录尚未确认" : "本页暂无此类记录"}</TableMessage>}</tbody></Table>{!historyError && historyPager && <div className="rd-pager" data-list-pager="" data-list-label="换机历史"><span className="rd-pager-range">第 {historyPager.page} 页 · 共 — 条</span><div className="rd-pager-tools"><span className="rd-pager-size"><Select aria-label="换机历史每页条数" value={String(historyPager.size)} disabled={historyLoading} onChange={value => historySize.onPageSize(Number(value))} options={historySize.sizes.map(size => ({ value: String(size), label: `${size} 条/页` }))} /></span><Button size="sm" aria-label="换机历史 上一页" disabled={historyLoading || page === 1} onClick={() => setPage(value => value - 1)}>上一页历史</Button><Button size="sm" aria-label="换机历史 下一页" disabled={historyLoading || !history?.hasMore} onClick={() => setPage(value => value + 1)}>下一页历史</Button></div></div>}
        </Panel>}
        {overview && <Fold title="换机规则与登录设备" summary={`策略版本 ${overview.eligibility.policy.policyVersion ?? "待核实"}`}><Panel plain title="当前换机规则"><PhoneFacts value={overview.eligibility.policy} /></Panel><Panel plain title="登录设备">{overview.sessions.length ? overview.sessions.map((row, index) => <Fold key={index} title={row.sessionGroup === "APP" ? "手机应用" : "网页版"} summary={`${row.sessionCount} 条登录记录`}><Facts><Fact k="设备标识">{row.installationId || "—"}</Fact><Fact k="最近活跃">{formatBusinessTimeCompact(row.lastActiveAt)}</Fact><Fact k="应用版本">{row.appSessionVersion ?? "不适用"}</Fact><Fact k="手机执行">{row.executionSupported ? "支持" : "不支持"}</Fact></Facts></Fold>) : <BlockState state="empty" title="暂无有效登录记录" />}</Panel></Fold>}
        {(canGrant || canRevoke) && <Fold title="查询此前操作结果" summary="操作号或原操作标识" explain="只读查询，不会重新提交。可能查到其他用户的结果，须按申请号或特批号核对。"><div className="c5-query-grid"><Field label="查询方式"><Select aria-label="查询方式" value={lookupMode} onChange={setLookupMode} options={[{ value: "id", label: "操作号" }, { value: "key", label: "原操作标识" }]} /></Field>{lookupMode === "key" && <Field label="操作类型"><Select aria-label="操作类型" value={lookupType} onChange={value => setLookupType(value as PhoneCommand)} options={(["PHONE_GRANT_ISSUE", "PHONE_REQUEST_CLOSE", "PHONE_GRANT_REVOKE"] as PhoneCommand[]).filter(value => phoneCommandAllowed(value, rights)).map(value => ({ value, label: phoneLabel(value) }))} /></Field>}<Field label={lookupMode === "id" ? "原操作号" : "当前操作者的原操作标识"}><Input aria-label="原操作查询标识" value={lookup} maxLength={128} onChange={event => setLookup(event.target.value)} /></Field></div><div className="rd-toolbar" data-end=""><Button disabledReason={busy ? "正在查询" : !lookup.trim() ? "填写原操作号或原操作标识" : undefined} onClick={() => void query()}>只读查询</Button></div></Fold>}
      </>}
      {active && confirm && <Modal title={confirm.label} icon={ShieldCheck} tone={confirm.type === "PHONE_REQUEST_CLOSE" || confirm.type === "PHONE_GRANT_REVOKE" ? "danger" : "neutral"} sub={conflictFinal ? businessZoneText() : <StatusTag tone="progress" filled>立即生效</StatusTag>} busy={busy} returnFocus={conflictFinal ? () => grantTrigger.current : undefined} inputScope={conflictFinal ? "final" : undefined} onClose={closeConfirmation} footer={<Decision others={<Button disabled={busy} onClick={closeConfirmation}>取消</Button>} primary={!conflictFinal && <Button variant={confirm.type === "PHONE_REQUEST_CLOSE" || confirm.type === "PHONE_GRANT_REVOKE" ? "danger" : "primary"} loading={busy} disabledReason={conflictBlock || (confirm.type === "PHONE_GRANT_ISSUE" ? grantInputBlock : undefined) || (reason.trim().length < 8 || reason.trim().length > 200 ? "填写 8–200 字的理由" : !confirmed ? "先核对对象与操作影响" : undefined)} onClick={() => void submit()}>{confirmLabel}</Button>} />}>
        {conflictView && <div ref={conflictBox} tabIndex={-1} className="rd-stack c5-binding-conflict">
          <div className="rd-confirm-alert" role="alert"><Notice tone="warn" title={conflictView.title} action={conflictView.action && <Button size="sm" loading={conflictReading} onClick={() => void reloadBindingConflict()}>{conflictView.action}</Button>}>{conflictView.body}</Notice></div>
          {conflictDiff}
        </div>}
        {!conflictFinal && <>
          <Facts><Fact k="用户">{userLabel}</Fact>{confirmRequest && <Fact k="申请编号"><span data-mono>{confirmRequest.requestNo}</span></Fact>}{confirm.type === "PHONE_GRANT_REVOKE" && <><Fact k="特批号"><span data-mono>{confirm.target}</span></Fact>{activeGrant?.grantId === confirm.target && <Fact k="有效期至">{phoneTime(activeGrant.expiresAt)}（{businessZone().label}）</Fact>}</>}{confirm.type === "PHONE_GRANT_ISSUE" && <><Fact k="目标安装"><span data-mono>{selection?.targetInstallationId}</span></Fact><Fact k="次数豁免">{waiveCount ? "是" : "否"}</Fact><Fact k="间隔豁免">{waiveInterval ? "是" : "否"}</Fact><Fact k="有效范围">24 小时、一次使用，须用户回 App 主动确认</Fact></>}{confirm.type === "PHONE_VERIFY" && <Fact k="客服会话引用">{selection?.supportRef}</Fact>}</Facts>
          <Notice tone="warn">{confirm.type === "PHONE_VERIFY" ? "请人工核对申请与关联客服会话。核实不会发送客服消息。" : confirm.type === "PHONE_REQUEST_CLOSE" ? "关闭申请后，不向此申请签发特批。" : confirm.type === "PHONE_GRANT_REVOKE" ? "仅撤销仍有效且未使用的授权，不能撤回已完成的换机。" : "仅豁免所选次数或间隔限制，不直接绑定或激活手机。"}</Notice>
          <Field label="操作理由" required hint="至少 8 字" error={reason && (reason.trim().length < 8 || reason.trim().length > 200) ? "请填写 8–200 字的理由" : undefined}><Textarea value={reason} disabled={busy || !!conflictBlock} onChange={event => setReason(event.target.value)} rows={3} count={`${reason.trim().length}/200`} /></Field><Check checked={confirmed} disabled={busy || !!conflictBlock} onChange={event => setConfirmed(event.target.checked)} label="我已核对用户、对象及上述影响，明确确认此操作" />
          {confirm.type === "PHONE_GRANT_ISSUE" && selection && <TechInfo rows={[{ k: "绑定版本", v: selection.bindingVersion }]} />}
        </>}
        {confirmError && <Notice tone="danger" title="提交没有成功">{confirmError}</Notice>}
      </Modal>}
      {active && historyRow && <Drawer open onClose={() => setHistoryRow(null)} title="换机历史详情" sub={businessZoneText()} icon={Clock3}><PhoneFacts value={historyRow} />{Array.isArray(historyRow.operations) && historyRow.operations.filter(record).map((operation, index) => <Fold key={index} title="关联原操作" summary={String(operation.operationId ?? "未记录")}><PhoneFacts value={operation} />{(canGrant || canRevoke) && typeof operation.operationId === "string" && historyReceiptTypes.includes(String(operation.commandType)) && <Button size="sm" onClick={() => { setHistoryRow(null); void query(String(operation.operationId)); }}>查看原操作结果</Button>}</Fold>)}{typeof historyRow.operationId === "string" && historyReceiptTypes.includes(String(historyRow.commandType)) && (canGrant || canRevoke) && <Button size="sm" onClick={() => { const id = String(historyRow.operationId); setHistoryRow(null); void query(id); }}>查看原操作结果</Button>}</Drawer>}
      {active && receipt && <Drawer open onClose={() => setReceipt(null)} title="原操作结果" sub={businessZoneText()} icon={ShieldCheck}>{receiptIndependent && <Notice tone="warn">这条结果可能属于其他账号，不代表当前选中的账号，请按申请号或特批号核对。</Notice>}<PhoneReceiptView receipt={receipt} /></Drawer>}
    </div>;
}
