"use client";

import { permName } from "@/lib/admin/rbac-labels";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Copy, KeyRound, LockKeyhole, LogOut, MonitorSmartphone, RefreshCw, ShieldCheck, Smartphone, TriangleAlert, UserRound } from "lucide-react";
import { ListTime, BlockState, Button, Cell, Change, Conclusion, ConfigList, ConfigRow, Decision, Drawer, Explain, Fact, Facts, Fold, IconButton, Input, JudgmentPoints, ListBand, Modal, Notice, PageHeader, PageTabs, Pager, Panel, ReleaseBody, StatusTag, Table, TableLoading, TableMessage, Td, Th, Tr, useReleaseCheck, useTabIds } from "@/app/components/rd";
import { useVerifiedRelease, VerifiedReleaseButton } from "../verified-release";
import { userNicknameText, platformSessionDeviceText } from "@/lib/admin/brand-copy";
import { businessClock, businessZone, businessZoneText, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { formatAccountStatus } from "@/lib/admin/c1-detail-display";
import { currentAdminOperator } from "@/lib/admin/current-operator";
import {
  c5UserLookupQuery, customerFilterMode, customerFilterUrlValue, customerFilterLostFromUrl,
  customerPhoneUnavailableReason, CUSTOMER_FILTER_URL_MARKER, CUSTOMER_FILTER_NOT_RETAINED, CUSTOMER_PHONE_ACCESS_UNREAD,
  isPossibleCustomerPhone, isPhoneKeyword, parseCustomerFilter,
} from "@/lib/admin/customer-phone";
import { useCustomerPhoneAccess } from "@/lib/admin/customer-phone-access";
import { getCustomerPhonePageGuide } from "@/lib/admin/page-guides";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { canReadOwnRecoveryProposal, nextRecoveryDeadline } from "@/lib/admin/abe-recovery-access";
import { c5CommandRecords, prepareC5Command, submitC5Command, forgetC5Command, isCompleteC5Command, type C5CommandKind, type C5Pending } from "@/lib/admin/c5-security-commands";
import { canProposeSessionRevocation, listSessionRevocationApprovals, pendingSessionRevocationApproval, proposeSessionRevocation, sessionRevocationRecovery, sessionRevocationStatus } from "@/lib/admin/session-revocation-approval";
import { fetchUserProfilesPage, fetchUserSecurityOverview, type User360Profile, type UserCredentialParam, type UserSecurityOverview, type UserSecurityUserRow, type UserSession } from "@/lib/admin/user360-client";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { sessionTimeAnomaly } from "@/lib/admin/session-time";
import { useReach } from "@/lib/nav/use-reach";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { pendingPaymentPolicy, paymentReleaseRecords, type PendingPaymentRelease } from "@/lib/admin/payment-password-client";
import { pendingPhoneCommands, modelLockCommandRecords } from "@/lib/admin/phone-replacement-client";
import { PaymentPasswordPanel } from "./payment-password-panel";
import { PhoneReplacementPanel } from "./phone-replacement-panel";
import type { PhoneReadAccess, UpdatePhoneReadAccess } from "./phone-model-lock-section";
import type { CCtx } from "./types";
import { CustomerCell, CustomerFilterNotice, CustomerPhone, CustomerText } from "../customer-cell";

const TABS = ["security", "credentials", "payment", "phone"] as const;
type Tab = typeof TABS[number];
const text = (value: unknown, fallback = "—") => value == null || value === "" ? fallback : String(value);
const count = (value: unknown) => value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
const time = (value: unknown) => formatBusinessTimeCompact(value == null ? null : String(value), "—");
const userIdOf = (row?: UserSecurityUserRow | null) => row?.userId == null ? "" : String(row.userId);
const userLabel = (row?: UserSecurityUserRow | null) => { if (!row) return "未选择用户"; const name = userNicknameText(text(row.nickname, ""), row.phoneMasked); return name ? `${name} · ${text(row.userNo)}` : text(row.userNo); };
const maskSessionId = (id: string) => id.length <= 10 ? `${id.slice(0, 3)}•••${id.slice(-2)}` : `${id.slice(0, 6)}••••${id.slice(-4)}`;
const sessionLabel = (state: unknown) => ({ ACTIVE: "活跃", REVOKED: "已撤销", EXPIRED: "已过期" }[String(state)] ?? "未知");
// 类型未确认的锁：后端给的原因是一句内部规则，按锁的来源写；截止时间是北京时间存的，去掉秒、按业务时区写。
const lockReasonText = (row: UserSecurityUserRow) => row.lockKind === "UNKNOWN" ? "连续输错" : text(row.lockReason);
const lockUntilText = (row: UserSecurityUserRow) => { const at = /^锁定至 (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/.exec(text(row.lockLeft)); return at ? time(`${at[1]}T${at[2]}+08:00`) : text(row.lockLeft); };
const lockLabel = (row?: UserSecurityUserRow | null) => !row ? "未确认" : row.lockKind === "SHORT" ? "短时锁定" : row.lockKind === "LONG" ? "长时锁定" : row.lockKind === "NONE" || row.locked === false ? "未锁定" : row.lockLabel ? "类型未确认" : "未确认";  // 认不出的锁类型不把后端原文当标签（C5 页规「类型未确认」，BUG-841）
/** 「登录锁定」「锁定类型」字段里只写区分的词（TX-40）：短时、长时、无；句子里仍用 lockLabel 的全称。 */
const lockValue = (row?: UserSecurityUserRow | null) => ({ 短时锁定: "短时", 长时锁定: "长时", 未锁定: "无", 类型未确认: "未确认" } as Record<string, string>)[lockLabel(row)] ?? lockLabel(row);
const PARAM_HELP: Record<string, { what: string; when: string; effect: string; where: string }> = {
  accessTtl: { what: "单个访问令牌的有效时长", when: "后续签发令牌时采用", effect: "不改写已签发的令牌", where: "本页登录与改号规则" },
  refreshTtl: { what: "长期登录刷新的期限", when: "后续创建刷新会话时采用", effect: "不改写已有会话的期限", where: "本页登录与改号规则" },
  sessionIdle: { what: "无活跃会话的有效天数", when: "下次请求或会话检查时采用", effect: "按新的空闲期判断，不承诺即时推送下线", where: "App 安全设置的设备列表与登录门禁" },
  phoneChangeWindowDays: { what: "统计个人改号次数的窗口", when: "下一次改号资格检查时采用", effect: "不清除已使用次数，与手机换机分开统计", where: "App 安全设置的更改手机号摘要" },
  phoneChangeMaxCount: { what: "统计期内个人改号次数的上限", when: "下一次改号资格检查时采用", effect: "不清除已使用次数，只改变后续资格", where: "App 安全设置的更改手机号摘要" },
  stepUpDays: { what: "敏感操作二次验证的兼容窗口", when: "只读兼容值，本页不能调整", effect: "不代表已核实用户身份", where: "后台会话相关能力" },
};

const initialPhoneReadAccess: PhoneReadAccess = { phoneDenied: false, modelLocksDenied: false };
/** 搜索框说明按 C1_PROFILES 的条件模式写（PRD 第 6、8、9、11 条）：能按手机号查时完整号码交给系统查；否则只写原有的本机转换查找，不提按手机号查。 */
const SEARCH_EXPLAIN_LOCAL = "可搜用户编码、昵称、邀请码或完整手机号。完整手机号在浏览器里加密后再查，不发送原号。";
const SEARCH_EXPLAIN_PHONE = "可搜手机号（完整号或末尾至少 4 位）、用户编码、昵称或邀请码。纯数字同时按用户编码和手机号查；手机号不写进网址。";

export function C5Security({ ctx }: { ctx: CCtx }) {
  const session = useAdminAuth(state => state.session), epoch = useAdminAuth(state => state.authEpoch);
  const rights = session?.authorities ?? [], owner = session?.adminId ?? 0;
  const canRead = rights.includes("user_c5_read"), canFind = rights.includes("user_c1_read");
  const canRevokeOne = rights.includes("user_c5_session_revoke_one");
  const canRevokeAll = canProposeSessionRevocation(rights);
  const canQueryRevocation = canReadOwnRecoveryProposal(rights);
  const canReset = rights.includes("user_c5_password_reset"), canDisable = rights.includes("user_c5_2fa_disable"), canConfig = rights.includes("user_c5_write");
  const canUnlock = (row: UserSecurityUserRow) => (row.lockKind === "SHORT" || row.lockKind === "LONG")
    && rights.includes(row.lockKind === "LONG" ? "user_c5_unlock_long" : "user_c5_unlock_short")
    && (row.lockKind === "LONG" ? ["superadmin", "risk"].includes(session?.role ?? "") : ["superadmin", "risk", "support", "supportlead"].includes(session?.role ?? ""));
  const reach = useReach(), params = useSearchParams();
  const focus = (params?.get("userCode") ?? "").trim().toUpperCase();
  const tab = TABS.includes(params?.get("tab") as Tab) ? params!.get("tab") as Tab : "security";
  const [overview, setOverview] = useState<UserSecurityOverview | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [profile, setProfile] = useState<User360Profile | null>(null);
  const [initialLookup] = useState(() => params?.get("lookup") ?? "");
  const [lookup, setLookup] = useState(customerFilterUrlValue(initialLookup) ?? "");
  const { access: phoneAccess } = useCustomerPhoneAccess();
  const phoneSearch = customerFilterMode(phoneAccess, "C1_PROFILES") === "phone-or-user-code";
  const [lookupApplied, setLookupApplied] = useState(() => {
    const value = customerFilterUrlValue(initialLookup) ?? "";
    return { value, query: value ? { userId: value.slice(1) } : {}, epoch, usesFullPhoneSearch: false };
  });
  const [customerNotice, setCustomerNotice] = useState(customerFilterLostFromUrl(initialLookup) ? CUSTOMER_FILTER_NOT_RETAINED : "");
  const [requiresLookup, setRequiresLookup] = useState(false);
  const lostLookup = !!lookupApplied.value && (lookupApplied.epoch !== epoch || (lookupApplied.usesFullPhoneSearch && !phoneSearch));
  const notice = customerNotice || (phoneAccess?.status === "failed" ? CUSTOMER_PHONE_ACCESS_UNREAD : "");
  // 框里的号码被拒时描边（ST-19）：只认现在提示的就是这个输入的拒绝原因，读取失败、条件没保留不算。
  const lookupParsed = phoneSearch && isPossibleCustomerPhone(lookup.trim()) ? parseCustomerFilter(lookup.trim(), phoneAccess, "C1_PROFILES") : null;
  const lookupRefused = !!lookupParsed && !lookupParsed.ok && customerNotice === lookupParsed.reason;
  const lookupNotice = notice ? <p className="rd-filter-notice" role="alert"><CustomerFilterNotice reason={notice} /></p> : null;
  const [pendingAll, setPendingAll] = useState(false);
  const revocationRelease = useVerifiedRelease(ctx.toast);
  const [revocationNotes, setRevocationNotes] = useState<Record<string, string>>({});
  const [users, setUsers] = useState<User360Profile[]>([]), [usersLoading, setUsersLoading] = useState(true), [usersError, setUsersError] = useState("");
  const [userPage, setUserPage] = useState(1), [userSize, setUserSize] = useState(20), [userTotal, setUserTotal] = useState(0), [userRetry, setUserRetry] = useState(0);
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(10), [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(false), [locksOpen, setLocksOpen] = useState(false), [shownLock, setShownLock] = useState<UserSecurityUserRow | null>(null), [shownSession, setShownSession] = useState<string | null>(null);
  const [pendingTick, setPendingTick] = useState(0), [recovery, setRecovery] = useState<C5Pending | null>(null), [release, setRelease] = useState(false), [recoveryMessage, setRecoveryMessage] = useState("");
  const releaseCheck = useReleaseCheck(release && recovery?.commandKey);
  const [paymentRecovery, setPaymentRecovery] = useState<PendingPaymentRelease | null>(null);
  const [shownPaymentRecord, setShownPaymentRecord] = useState<string | null>(null);
  const [phoneReadByAccount, setPhoneReadByAccount] = useState<Record<string, PhoneReadAccess>>({});
  const [modelLocksTarget, setModelLocksTarget] = useState<string | null>(null);
  const generation = useRef(0), selectedRef = useRef(focus), mutation = useRef(false);
  selectedRef.current = focus;
  const ids = useTabIds();
  const setUrl = useCallback((changes: Record<string, string | null>, hash?: string) => {
    const url = new URL(window.location.href);
    const params = url.searchParams;
    for (const [key, value] of Object.entries(changes)) {
      if (params.get(key) === value) continue;
      if (value) params.set(key, value);
      else params.delete(key);
    }
    url.hash = hash ?? "";
    // Let Next synchronize useSearchParams without starting an RSC navigation.
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, []);
  const refreshPending = useCallback(() => setPendingTick(value => value + 1), []);
  useEffect(() => { window.addEventListener("nexion-c5-pending-updated", refreshPending); window.addEventListener("nexion-payment-security-updated", refreshPending); return () => { window.removeEventListener("nexion-c5-pending-updated", refreshPending); window.removeEventListener("nexion-payment-security-updated", refreshPending); }; }, [refreshPending]);
  useEffect(() => {
    if (window.location.hash === "#payment-password-panels") { setUrl({ tab: "payment" }, "#payment-password-panels"); }
  }, []);
  useEffect(() => { if (tab === "payment" && !loading && window.location.hash === "#payment-password-panels") document.getElementById("payment-password-panels")?.scrollIntoView({ block: "start" }); }, [tab, loading]);
  useEffect(() => { setShownSession(null); setShownLock(null); setProfile(null); setOverview(null); setPage(1); setModelLocksTarget(null); }, [focus, epoch]);
  const [readAt, setReadAt] = useState<number | null>(null);
  useEffect(() => { if (overview) setReadAt(Date.now()); }, [overview]);
  const load = useCallback(async () => {
    setShownLock(null); setLocksOpen(false);
    if (!canRead) { setOverview(null); setLoading(false); return false; }
    const id = ++generation.current;
    setLoading(true); setOverview(null); setError("");
    try {
      const result = await fetchUserSecurityOverview({ userKey: focus || undefined, pageNum: page, pageSize });
      if (id !== generation.current) return false;
      if (focus && ![String(result.selectedUser?.userId), String(result.selectedUser?.userNo)].includes(focus)) throw new Error("读到的用户与当前选择不符，请重新选择。");
      setOverview(result); return true;
    } catch (failure) { if (id === generation.current) { setError(displayAdminReadError(failure)); if (failure instanceof Error && "status" in failure && [401, 403].includes(Number(failure.status))) { setProfile(null); announcePermissionDenied(); } } return false; }
    finally { if (id === generation.current) setLoading(false); }
  }, [focus, page, pageSize, epoch, canRead]);
  useEffect(() => { void load(); return () => { generation.current++; }; }, [load]);
  useEffect(() => {
    if (!lostLookup) return;
    setLookup("");
    setLookupApplied({ value: "", query: {}, epoch, usesFullPhoneSearch: false });
    setRequiresLookup(true);
    setUserPage(1);
    setCustomerNotice(lookupApplied.epoch !== epoch ? CUSTOMER_FILTER_NOT_RETAINED : customerPhoneUnavailableReason(phoneAccess, "C5"));
  }, [lostLookup, epoch, lookupApplied.epoch, phoneAccess]);
  useEffect(() => {
    const value = lookup.trim();
    if (lostLookup || value === lookupApplied.value) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      if (phoneSearch && isPossibleCustomerPhone(value)) {
        const parsed = parseCustomerFilter(value, phoneAccess, "C1_PROFILES");
        if (!parsed.ok) { setCustomerNotice(parsed.reason); return; }
      }
      try {
        const query = value ? await c5UserLookupQuery(value, phoneAccess) : {};
        if (!live) return;
        setLookupApplied({ value, query, epoch, usesFullPhoneSearch: phoneSearch && isPhoneKeyword(value) });
        setUserPage(1);
        setRequiresLookup(false);
        setCustomerNotice("");
      } catch (failure) {
        if (live) setCustomerNotice(displayAdminReadError(failure));
      }
    }, 300);
    return () => { live = false; window.clearTimeout(timer); };
  }, [lookup, lookupApplied.value, lostLookup, phoneSearch, phoneAccess, epoch]);
  useEffect(() => {
    const url = new URL(window.location.href);
    const value = lostLookup ? "" : lookupApplied.value;
    const safe = customerFilterUrlValue(value) ?? (isPossibleCustomerPhone(value) ? CUSTOMER_FILTER_URL_MARKER : "");
    if (safe) url.searchParams.set("lookup", safe);
    else url.searchParams.delete("lookup");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [lookupApplied.value, lostLookup]);
  useEffect(() => {
    if (!canRead || !canFind || lostLookup || requiresLookup) {
      setUsers([]); setUsersLoading(false); setUsersError(""); setUserTotal(0);
      return;
    }
    let cancelled = false;
    setUsersLoading(true); setUsers([]); setUsersError("");
    void fetchUserProfilesPage({ ...lookupApplied.query, pageNum: userPage, pageSize: userSize })
      .then(result => { if (!cancelled) { setUsers(result.records); setUserTotal(result.total); } })
      .catch(failure => { if (!cancelled) { setUsersError(displayAdminReadError(failure)); setUserTotal(0); } })
      .finally(() => { if (!cancelled) setUsersLoading(false); });
    return () => { cancelled = true; };
  }, [lookupApplied, lostLookup, requiresLookup, userPage, userSize, userRetry, epoch, canRead, canFind]);
  const selectedUser = overview?.selectedUser ?? null, userId = userIdOf(selectedUser);
  const phoneReadKey = `${owner}:${userId}`;
  const modelLocksOpened = useCallback(() => setModelLocksTarget(null), []);
  const phoneReadAccess = phoneReadByAccount[phoneReadKey] ?? initialPhoneReadAccess;
  const setPhoneReadAccess = useCallback<UpdatePhoneReadAccess>((update) => {
    setPhoneReadByAccount(accounts => {
      const current = accounts[phoneReadKey] ?? initialPhoneReadAccess;
      const next = update(current);
      return next === current ? accounts : { ...accounts, [phoneReadKey]: next };
    });
  }, [phoneReadKey]);
  const selectedForFocus = selectedUser && focus && (focus === userId || focus === selectedUser.userNo) ? selectedUser : null;
  const matchingProfile = canFind && selectedForFocus?.userNo && profile?.userNo === selectedForFocus.userNo ? profile : null;
  const selectedIdentity = selectedForFocus ? { ...matchingProfile, ...selectedForFocus } : null;
  const selectedName = userNicknameText(text(selectedIdentity?.nickname, ""), selectedIdentity?.phoneMasked);
  useEffect(() => {
    if (!userId || !canFind || profile && profile.userNo === selectedUser?.userNo) return;
    let live = true;
    void fetchUserProfilesPage({ userId, pageNum: 1, pageSize: 20 }).then(result => {
      if (live) setProfile(result.records.find(row => row.userNo === selectedUser?.userNo) ?? null);
    }).catch(() => { if (live) setProfile(null); });
    return () => { live = false; };
  }, [userId, selectedUser?.userNo, canFind, epoch]);
  const commandRecords = useMemo(() => owner && canRead ? c5CommandRecords(owner) : [], [owner, canRead, pendingTick]);
  const pending = commandRecords.filter(row => !row.rejection);
  const logoutPending = useMemo(() => owner && canRead ? listSessionRevocationApprovals(owner) : [], [owner, canRead, pendingTick]);
  useEffect(() => {
    const next = nextRecoveryDeadline(logoutPending);
    if (next === undefined) return;
    const timer = window.setTimeout(refreshPending, Math.max(1, next - Date.now()));
    return () => window.clearTimeout(timer);
  }, [logoutPending, refreshPending]);
  const policyPending = owner ? pendingPaymentPolicy(owner) : null;
  const paymentRecords = owner && canRead ? paymentReleaseRecords(owner).filter(row => row.portKey === `global:${row.userId}`
    && !(tab === "payment" && (params?.get("paymentTab") !== "exceptions" ? !row.rejection && row.userId === userId : row.recordId === shownPaymentRecord))) : [];
  const phonePending = owner && userId && !phoneReadAccess.phoneDenied ? pendingPhoneCommands(owner, userId) : [];
  const modelRecords = owner && userId && !phoneReadAccess.phoneDenied && !phoneReadAccess.modelLocksDenied ? modelLockCommandRecords(owner, userId) : [];
  const modelReceiptDenied = modelRecords.some(row => row.receiptReadDenied);
  const modelPending = modelRecords.filter(row => !row.rejection && !row.receiptReadDenied);
  const userBlocked = (id: string) => busy ? "正在提交，请稍候" : pending.some(row => !isCompleteC5Command(row) || row.userId === id) || logoutPending.some(row => row.userId === id) ? "此用户有结果未知的原操作，请先核对" : undefined;
  const sessions = overview?.sessions?.records ?? [], selectedSession = sessions.find(row => row.refreshTokenId === shownSession);
  const lockedUsers = overview?.lockedUsers ?? [], credentials = overview?.credentialParams ?? [];
  const activeCount = count(overview?.selectedActiveSessionCount), shortCount = count(overview?.stats?.lockedShort), longCount = count(overview?.stats?.lockedLong);
  const lockCount = shortCount !== null && longCount !== null ? shortCount + longCount : null;
  const rawReturn = params?.get("returnTo") ?? "";
  const back = /^\/(?!\/)/.test(rawReturn) && !/[\\\u0000-\u001f]/.test(rawReturn) && reach(rawReturn) ? { href: rawReturn, label: rawReturn.startsWith("/users/search/") ? "返回用户详情" : rawReturn.startsWith("/service/sessions") ? "返回原会话" : rawReturn.startsWith("/users/search") ? "返回用户列表" : "返回来源页面" } : null;

  function clearSelection(next: string) {
    generation.current++; setLookup(next); setPage(1); setOverview(null); setProfile(null); setShownSession(null); setShownLock(null);
    if (params?.has("userCode")) setUrl({ userCode: null });
  }
  function choose(row: User360Profile) {
    const code = text(row.userNo, "").toUpperCase();
    if (!code) return;
    generation.current++; setOverview(null); setProfile(row); setPage(1); setPicker(false); setShownSession(null); setShownLock(null); setUrl({ userCode: code });
  }
  async function perform(original: Parameters<typeof prepareC5Command>[0]) {
    if (mutation.current) return false;
    mutation.current = true; setBusy(true);
    let row: C5Pending | undefined;
    try {
      row = prepareC5Command(original); refreshPending();
      await submitC5Command(row);
      if (await load()) { forgetC5Command(row); ctx.toast(original.kind === "revoke-one" ? "该设备已下线" : original.kind === "password-reset" ? "已要求用户下次登录完成密码重设" : original.kind === "disable-2fa" ? "两步验证已关闭" : original.kind === "unlock" ? "登录锁定已解除，请核对账户及密码重置要求" : "登录与改号规则已更新"); }
      else ctx.toast("操作已完成，但页面没能刷新。请查看原操作并读取现在的值核对。", "warn");
      return true;
    } catch (failure) {
      if (!row) throw failure;
      if (failure instanceof Error && "status" in failure && [401, 403].includes(Number(failure.status))) { setOverview(null); setProfile(null); setShownSession(null); setShownLock(null); announcePermissionDenied(); }
      const rejected = c5CommandRecords(owner).find(command => command.commandKey === row?.commandKey)?.rejection;
      ctx.toast(rejected ?? "原操作已保留，请到页面上方核对结果。", "warn"); return true;
    } finally { mutation.current = false; setBusy(false); refreshPending(); }
  }
  function begin(kind: C5CommandKind, row: UserSecurityUserRow, device?: UserSession) {
    const id = userIdOf(row), target = kind === "revoke-one" ? text(device?.refreshTokenId, "") : id;
    if (!id || !target || userBlocked(id)) return;
    const unlockKind = row.lockKind === "LONG" ? "LONG" : "SHORT";
    const label = kind === "revoke-one" ? "退出该设备" : kind === "password-reset" ? "要求重置登录密码" : kind === "disable-2fa" ? "关闭两步验证" : `解除${unlockKind === "LONG" ? "长" : "短"}锁`;
    const effect = kind === "revoke-one" ? "该设备立即下线。" : kind === "password-reset" ? "全部设备下线，下次登录须由用户设置新密码。" : kind === "disable-2fa" ? "关闭后，登录不再受两步验证保护。" : "清除登录失败次数；账户冻结、封禁或待重置密码要求仍可能阻止登录。";
    ctx.openActionConfirm({ briefKind: "security", action: `${label} · ${userLabel(row)}`, title: label, detail: effect, reasonMin: 8, reasonMax: 200, confirmLabel: `确认${kind === "password-reset" ? "要求重置密码" : label}`, confirmTone: kind === "revoke-one" || kind === "disable-2fa" ? "danger" : "primary", effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      facts: <Facts><Fact k="用户"><CustomerText row={selectedIdentity && userIdOf(row) === userId ? selectedIdentity : row} /></Fact>{device ? <><Fact k="设备">{platformSessionDeviceText(text(device.deviceName))}</Fact><Fact k="设备编号">{maskSessionId(target)}</Fact><Fact k="IP">{text(device.clientIpMasked)}</Fact><Fact k="最近活跃">{time(device.lastActiveAt ?? device.issuedAt)}</Fact></> : <>{kind === "disable-2fa" && <Fact k="两步验证"><Change from="已开启" to="已关闭" /></Fact>}<Fact k="登录锁定">{lockValue(row)}</Fact><Fact k="密码重置">{row.passwordResetRequired ? "待用户重置" : "无"}</Fact>{kind === "unlock" && <><Fact k="登录失败">{text(row.loginFailCount)} 次</Fact><Fact k="锁定原因">{text(row.lockReason)}</Fact></>}</>}</Facts>,
      statedBrief: { impact: effect, check: kind === "revoke-one" ? "提交时检查该设备状态与单台退出权限" : "提交时检查当前用户状态、精确权限与本人核验声明" },
      reasonPlaceholder: "例如：已核实用户与设备，并根据工单说明处置依据",
      ...(kind === "revoke-one" ? {} : { businessForm: { kind: "identity-verify" as const, subject: `${userLabel(row)} · ${label}`, presentation: "authorization-and-declaration" as const, serverVerification: { channel: "管理员权限", ticket: kind === "password-reset" ? "要求重置登录密码权限" : kind === "disable-2fa" ? "关闭两步验证权限" : `解除${unlockKind === "LONG" ? "长" : "短"}锁权限`, verifiedAt: "提交时检查", verifiedBy: currentAdminOperator(), expiresAt: "仅本次" } } }),
      run: (reason, _value, evidence) => {
        const operator = currentAdminOperator(), body = kind === "revoke-one" ? { reason, operator } : { reason, operator, operatorConfirmed: evidence?.ack === "true", lockKind: kind === "unlock" ? unlockKind : null };
        return perform({ owner, kind, userId: id, userNo: text(row.userNo), label: `${label} · ${userLabel(row)}`, target, method: "POST", path: kind === "revoke-one" ? `/api/admin/users/sessions/${encodeURIComponent(target)}/revoke` : `/api/admin/users/profiles/${id}/security/${kind === "unlock" ? "unlock" : kind}`, body: JSON.stringify(body), reason, operator, operatorConfirmed: evidence?.ack === "true", ...(kind === "unlock" ? { lockKind: unlockKind } : {}) });
      },
    });
  }
  function revokeAll() {
    if (!session || !selectedUser || !canRevokeAll) return;
    ctx.openActionConfirm({ briefKind: "security", action: `退出全部设备 · ${userLabel(selectedUser)}`, title: "退出全部设备", detail: "提交后由另一位超级管理员批准，以批准时在线设备为准。", completionCopy: "批准后生效；提交审批不会立即退出设备。", reasonMin: 8, reasonMax: 200, effect: <StatusTag tone="progress" filled>批准后生效</StatusTag>, confirmLabel: "提交全部设备登出审批",
      facts: <Facts><Fact k="用户"><CustomerText row={selectedIdentity ?? selectedUser} /></Fact><Fact k="当前在线设备">{activeCount ?? "—"}</Fact></Facts>, statedBrief: { impact: "另一位超级管理员批准后，退出该用户批准时的全部在线设备", check: "提交时检查退出全部设备和发起审批两项权限" },
      run: async reason => {
        setBusy(true);
        try {
          await proposeSessionRevocation(session, userId, userLabel(selectedUser), reason);
          ctx.toast("已提交，等待审批后执行");
        } catch (error) {
          if (!pendingSessionRevocationApproval(owner, userId)) throw error;
          ctx.toast("原操作已保留，请在页面上方查询原操作。", "warn");
        } finally {
          setBusy(false);
          refreshPending();
        }
      },
    });
  }
  async function recoverRevocation(row: ReturnType<typeof listSessionRevocationApprovals>[number], retry: boolean) {
    if (!session || mutation.current || (retry ? sessionRevocationRecovery.state(row).replayBlock : !canQueryRevocation)) return;
    mutation.current = true;
    setBusy(true);
    const note = (message: string) => setRevocationNotes(current => ({ ...current, [row.commandKey]: message }));
    try {
      const ticket = retry ? await sessionRevocationRecovery.retry(row) : (await sessionRevocationRecovery.query(session, row))?.ticket;
      if (ticket) { note(""); ctx.toast(`审批单 ${ticket.id} · ${sessionRevocationStatus[ticket.status]}`); }
      else if (ticket === null) note("没有查到原审批单，原操作记录保留。");
    } catch (failure) {
      note(retry ? `重试没有成功。${displayAdminError(failure)}` : `原审批单加载失败。${displayAdminReadError(failure)}`);
    } finally {
      mutation.current = false;
      setBusy(false);
      refreshPending();
    }
  }
  function adjust(param: UserCredentialParam) {
    if (!param.key || param.readOnly || !canConfig || pending.some(row => row.kind === "credential")) return;
    const help = PARAM_HELP[param.key];
    ctx.openActionConfirm({ briefKind: "config", action: `调整账户安全规则 · ${text(param.name)}`, title: `调整${text(param.name)}`, detail: help?.effect ?? text(param.note), reasonMin: 8, reasonMax: 200, confirmLabel: `确认调整${text(param.name)}`, statedBrief: { impact: help?.when ?? "按系统当前配置生效", check: "提交时检查整数范围、配置版本和规则修改权限" },
      edit: { kind: "number", current: text(param.value).match(/\d+/)?.[0] ?? "", unit: text(param.unit, ""), min: Number(param.min), max: Number(param.max), step: 1, disallowCurrent: true, hint: `允许 ${text(param.min)}–${text(param.max)} ${text(param.unit, "")}，整数` },
      run: (reason, value) => { if (!value || !Number.isSafeInteger(Number(param.version))) return false; const operator = currentAdminOperator(), version = Number(param.version); return perform({ owner, kind: "credential", userId: "", userNo: "", label: `调整${text(param.name)}`, target: param.key!, path: `/api/admin/users/security/credential-params/${param.key}`, method: "PATCH", body: JSON.stringify({ value, reason, operator, expectedVersion: version }), reason, operator, value, version }); },
    });
  }
  async function recover(retry: boolean) {
    if (!recovery || mutation.current) return;
    mutation.current = true; setBusy(true); setRecoveryMessage("");
    try {
      if (retry) await submitC5Command(recovery);
      const refreshed = recovery.userId && selectedRef.current !== recovery.userNo ? await fetchUserSecurityOverview({ userKey: recovery.userNo || recovery.userId, pageNum: 1, pageSize: 10 }) : await load();
      const latest = c5CommandRecords(owner).find(row => row.commandKey === recovery.commandKey);
      if (refreshed && latest?.returned) { forgetC5Command(latest); setRecovery(null); ctx.toast("原操作已有结果，页面已刷新"); }
      else { setRecovery(latest ?? recovery); setRecoveryMessage("已读取现在的值。现在的值说明不了原操作成没成，记录继续保留。"); }
    } catch (failure) { setRecovery(c5CommandRecords(owner).find(row => row.commandKey === recovery.commandKey) ?? recovery); setRecoveryMessage(displayAdminError(failure)); }
    finally { mutation.current = false; setBusy(false); refreshPending(); }
  }
  // 用户一格两行：昵称 / 用户编码，悬停看手机号（PRD 第 4 条），原来单独的「手机号」列并进这一格。
  const userTable = <><Table aria-label="用户列表" label="用户列表" className="c5-users"><thead><tr><Th>用户</Th><Th className="c5-ucol c5-ucol-status">账户状态</Th><Th className="c5-ucol c5-ucol-2fa">两步验证</Th><Th className="c5-ucol c5-ucol-time">最近登录</Th><Th className="c5-ucol c5-ucol-time">注册时间</Th><Th sticky="end">操作</Th></tr></thead><tbody>
    {usersLoading ? <TableLoading columns={6} /> : usersError ? <TableMessage columns={6}><BlockState compact state="error" title="用户列表加载失败" detail={usersError} onRetry={() => setUserRetry(value => value + 1)} /></TableMessage> : !users.length ? <TableMessage columns={6}>{lookupApplied.value ? "没有找到用户，换个关键词试试" : "暂无用户"}</TableMessage> : users.map(row => { const status = formatAccountStatus(row.status); return <Tr key={text(row.id ?? row.userNo)} onOpen={() => choose(row)}><Td><CustomerCell row={row} /></Td><Td className="c5-ucol">{row.status ? <StatusTag tone={status.tone} icon={status.icon}>{status.label}</StatusTag> : "—"}</Td><Td className="c5-ucol">{row.twoFactorEnabled === true ? "已开启" : row.twoFactorEnabled === false ? "已关闭" : "—"}</Td><Td className="c5-ucol"><Cell num main={<ListTime value={row.lastLoginAt} />} /></Td><Td className="c5-ucol"><Cell num main={<ListTime value={row.registeredAt} />} /></Td><Td sticky="end"><Button size="sm" disabled={busy} onClick={() => choose(row)}>查看安全信息</Button></Td></Tr>; })}
  </tbody></Table>{userTotal > 0 && <Pager label="用户" total={userTotal} page={userPage} pageSize={userSize} sizes={[20, 50, 100, 200]} loading={usersLoading} onPage={setUserPage} onPageSize={size => { setUserSize(size); setUserPage(1); }} />}</>;
  if (!canRead) return <><PageHeader pageId="C5" align="summary" title="安全与登录设备" /><BlockState state="denied" title="当前没有查看权限" detail="恢复读取权限后，可以继续查询结果未知的操作。" /></>;
  return <div className="c5-workbench">
    <PageHeader pageId="C5" align="summary" title="安全与登录设备" guideContent={getCustomerPhonePageGuide("C5", customerFilterMode(phoneAccess, "C1_PROFILES"))} summary="先选用户，再处理登录、支付密码或手机换机。" back={back && <Link href={back.href}>{back.label}</Link>} meta={<span className="rd-toolbar">{readAt !== null && <span>{`${businessClock(readAt)} 加载（${businessZone().label}）`}<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span>}<Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={loading} disabledReason={busy ? "正在提交，请稍候" : undefined} onClick={() => void load()}>刷新</Button></span>} readOnly={!rights.some(code => code.startsWith("user_c5_") && code !== "user_c5_read") && !canRevokeAll ? `你只能查看；修改需要「${permName("user_c5_password_reset")}」等权限` : undefined} />
    {!canFind && <Notice tone="warn">查找用户还要「查找用户与查看资料」的读取权限，请联系权限管理员核对授权。</Notice>}
    {!focus && !picker && <Panel title="选择用户" explain={phoneSearch ? SEARCH_EXPLAIN_PHONE : SEARCH_EXPLAIN_LOCAL}><div className="c5-search"><Input aria-label="搜索用户" aria-invalid={lookupRefused || undefined} data-search value={lookup} disabled={busy || !canFind} onChange={event => clearSelection(event.target.value)} placeholder={phoneSearch ? "手机号 / 用户编码 / 昵称 / 邀请码" : "用户编码 / 昵称 / 邀请码 / 手机号"} /></div>{lookupNotice}</Panel>}
    {focus && <Panel title={<span className="c5-identity"><span><strong>{selectedName || text(selectedForFocus?.userNo, focus)}</strong><span className="c5-identity-meta">{selectedName && <span className="cust-num" data-mono>{text(selectedForFocus?.userNo, focus)}</span>}<span>{selectedIdentity ? <CustomerPhone row={selectedIdentity} /> : "手机号未读取"}</span>{matchingProfile?.status ? <StatusTag tone={matchingProfile.status === "ACTIVE" ? "ok" : "warn"}>{formatAccountStatus(matchingProfile.status).label}</StatusTag> : <span>账户状态未读取</span>}</span></span></span>} actions={<Button disabled={busy} onClick={() => setPicker(true)}>更换用户</Button>}>
      <div className="c5-login-band" aria-label="用户登录安全状态"><div><LockKeyhole size={16} /><span>登录锁定</span><strong data-tone={selectedUser?.locked ? "warn" : undefined}>{loading ? "读取中" : lockValue(selectedUser)}</strong>{selectedUser && <small className="c5-login-fails">登录失败 {text(selectedUser.loginFailCount)} 次</small>}</div><div><ShieldCheck size={16} /><span>两步验证</span><strong>{loading ? "读取中" : selectedUser ? selectedUser.twoFactorEnabled ? "已开启" : "已关闭" : "未确认"}</strong></div><div><KeyRound size={16} /><span>密码重置</span><strong data-tone={selectedUser?.passwordResetRequired ? "warn" : undefined}>{loading ? "读取中" : selectedUser ? selectedUser.passwordResetRequired ? "待用户重置" : "无" : "未确认"}</strong></div></div>
    </Panel>}
    {(() => {
      // 页面上方的待确认：一笔时是一条提示；多笔时并成一块，每笔一行，各自的入口不变，不把页签挤到下面很远。
      const items: { key: string; title: ReactNode; meta: ReactNode; action: ReactNode; timed?: boolean }[] = [
        ...commandRecords.map(row => ({ key: row.commandKey, timed: true, title: row.label ?? "旧登录处置结果未知", action: <Button size="sm" disabled={busy} onClick={() => { setRecovery(row); setRelease(false); setRecoveryMessage(""); }}>查看原操作</Button>, meta: <span>{row.userNo || "原对象见恢复记录"} · <ListTime value={row.createdAt} /> · {row.rejection ? "已明确拒绝" : row.returned ? "操作已返回，页面尚未刷新" : row.expiresAt <= Date.now() ? "已过 24 小时，只能读取现在的值核对" : "结果未知"}</span> })),
        ...logoutPending.map(row => {
          const state = sessionRevocationRecovery.state(row);
          return {
            key: row.commandKey, timed: true, title: `全部设备登出审批${row.ticketId ? "待审批" : "结果未知"} · ${row.label}`,
            action: <><Button size="sm" disabledReason={busy ? "正在处理" : !canQueryRevocation ? "当前账号无法查询原审批单" : undefined} onClick={() => void recoverRevocation(row, false)}>查询原操作</Button>
              {!state.replayBlock && <Button size="sm" disabled={busy} onClick={() => void recoverRevocation(row, true)}>按原操作重试</Button>}
              {state.replayRejection && !row.ticketId && <VerifiedReleaseButton disabled={busy} onClick={() => revocationRelease.ask({ operation: "退出全部设备", target: row.label, createdAt: row.createdAt, getSnapshot: sessionRevocationRecovery.releaseSnapshot(row), release: () => { const released = sessionRevocationRecovery.release(row); refreshPending(); return released; } })} />}</>,
            meta: <span><ListTime value={row.createdAt} /> · {state.expired && "已超过 24 小时，不能再重试。"}{row.ticketId && `审批单 ${row.ticketId} · ${sessionRevocationStatus.pending}。`}{state.replayRejection ? `重试被拒：${displayAdminError(new Error(state.replayRejection))}` : revocationNotes[row.commandKey] || !row.ticketId && "可能已建审批单"}<Explain label="技术信息" content={<>操作编号 <span data-mono className="rd-keep">{row.commandKey}</span></>} /></span>,
          };
        }),
        ...(policyPending && (tab !== "payment" || params?.get("paymentTab") === "exceptions") ? [{ key: "payment-policy", title: "支付密码规则调整结果未知", action: <Button size="sm" onClick={() => setUrl({ tab: "payment", paymentTab: "policy" })}>查询原操作</Button>, meta: "原调整记录已保留，请先核对结果。" }] : []),
        ...paymentRecords.map(row => ({ key: row.commandKey, title: `支付密码解除${row.rejection ? "已拒绝" : "结果未知"} · ${row.userId === userId ? userLabel(selectedUser) : `user:${row.userId}`}`, action: <Button size="sm" onClick={() => { setPaymentRecovery(row); setUrl({ tab: "payment", paymentTab: "exceptions" }); }}>查询原操作</Button>, meta: <>原记录 {row.recordId} · {row.rejection ? "已保留拒绝详情。" : "只能查询原操作。"}</> })),
        ...((phonePending.length > 0 || modelPending.length > 0) && tab !== "phone" ? [{ key: "phone", title: `手机处置结果未知 · ${userLabel(selectedUser)}`, action: <Button size="sm" onClick={() => setUrl({ tab: "phone" })}>查询原操作</Button>, meta: <>{phonePending.length + modelPending.length} 项操作结果未知，先查询原操作。</> }] : []),
        // 回执读不到的原解除只说记录还在、详情读不到（中性，不露原理由）；还有读得到的拒绝记录时先说拒绝。
        ...((modelReceiptDenied || modelRecords.some(row => row.rejection)) && tab !== "phone" ? [(() => {
          const rejected = modelRecords.some(row => row.rejection && !row.receiptReadDenied);
          return { key: "model-rejection", title: `${rejected ? "机型锁解除已拒绝" : "原解除记录已保留"} · ${userLabel(selectedUser)}`, action: <Button size="sm" onClick={() => { setModelLocksTarget(phoneReadKey); setUrl({ tab: "phone" }); }}>{rejected ? "查看原解除记录" : "查看手机机型锁"}</Button>, meta: rejected ? "已保留拒绝详情。" : "结果详情现在读不到。" };
        })()] : []),
      ];
      const hasRejections = commandRecords.some(row => row.rejection) || paymentRecords.some(row => row.rejection) || items.some(item => item.key === "model-rejection");
      const itemLabel = hasRejections ? "操作记录" : "结果未知的操作";
      // 行上的提交时间按业务时区，时区在标题旁写一次（TX-25），只在露出的行有时间时写。
      const zoneTag = (rows: typeof items) => rows.some(item => item.timed) && <span className="fund-rows-zone">时间为{businessZone().label}</span>;
      if (items.length === 1) return <Notice tone="warn" title={<>{items[0].title}{zoneTag(items)}</>} action={items[0].action}>{items[0].meta}</Notice>;
      // 多于三条时默认只露三条，提示不把页签和正事挤出首屏。
      const shownItems = pendingAll ? items : items.slice(0, 3);
      return items.length > 1 && <Notice tone="warn" title={<>{`${items.length} 项${hasRejections ? "操作记录" : "操作结果未知"}`}{zoneTag(shownItems)}</>}><ul className="c5-pending-list" aria-label={itemLabel}>{shownItems.map(item => <li key={item.key}><span className="c5-pending-what"><strong>{item.title}</strong><span>{item.meta}</span></span>{item.action}</li>)}</ul>
        {items.length > 3 && <Button size="sm" variant="ghost" aria-expanded={pendingAll} onClick={() => setPendingAll(value => !value)}>{pendingAll ? "只看前 3 条" : `展开全部 ${items.length} 条`}</Button>}</Notice>;
    })()}
    <PageTabs ids={ids} label="安全管理内容" value={tab} onChange={value => setUrl({ tab: value })} items={[{ value: "security", label: "用户安全处置", disabled: busy }, { value: "credentials", label: "登录与改号规则", disabled: busy }, { value: "payment", label: "支付密码", disabled: busy }, { value: "phone", label: "手机换机", disabled: busy }]} />
    <div {...ids.panel(tab)} className="rd-tab-pane">
      {error && <BlockState state="error" title="登录安全信息加载失败" detail={error} onRetry={() => void load()} />}
      {tab === "security" && <>
        <Conclusion state={error ? "warn" : selectedUser?.locked || selectedUser?.passwordResetRequired ? "warn" : "neutral"} icon={ShieldCheck}>{loading ? "正在加载登录安全信息" : !focus ? "先选择用户，查看登录设备与安全状态" : selectedUser?.locked ? `${lockLabel(selectedUser)}，请核对本人身份后处置` : selectedUser?.passwordResetRequired ? "待用户重置密码，解除登录锁也不会取消此要求" : selectedUser ? "登录未锁定，其他限制以账户与支付状态为准" : "该用户安全状态未确认"}</Conclusion>
        <ListBand label="安全概况" mode="summary" items={[
          { key: "activeSessions", label: "在线设备（全平台）", dot: "neutral", value: count(overview?.stats?.activeSessions)?.toLocaleString("en-US") ?? "—", unit: overview ? "台" : undefined, explain: { label: "在线设备（全平台）的说明", content: "全平台当前活跃的登录设备，不是这位用户的。" } },
          { key: "twoFactorRate", label: "两步验证开启率", dot: "neutral", value: count(overview?.stats?.twoFactorRatePct) ?? "—", unit: overview ? "%" : undefined, explain: { label: "两步验证开启率的说明", content: "全平台的开启比例；看不到样本数，不作风险判断" } },
          { key: "locks", label: "锁定中账户", dot: lockCount ? "warn" : "neutral", tone: lockCount ? "warn" : "neutral", value: lockCount ?? "—", unit: lockCount === null ? undefined : "个", sub: overview ? undefined : loading ? "读取中" : "未读取", onSelect: lockCount ? () => setLocksOpen(true) : undefined, openLabel: "查看锁定账户 · 最多 5 条" },
          { key: "tokenReuse", label: "今日异常登录", dot: "neutral", value: count(overview?.stats?.tokenReuseToday) ?? "—", unit: overview ? "次" : undefined, explain: { label: "今日异常登录的说明", content: "今日登录凭证复用的次数，不是异常用户数。" } },
        ]} />
        {overview && <div className="c5-context-line">{lockCount ? <Button variant="ghost" size="sm" onClick={() => setLocksOpen(true)}>查看锁定账户 · 最多 5 条</Button> : "当前统计未见登录锁定"}<Button variant="ghost" size="sm" onClick={() => setUrl({ tab: "payment", paymentTab: "exceptions" })}>查看支付密码异常</Button></div>}
        {!focus ? !picker && <Panel title="候选用户" sub={usersLoading ? "读取中" : `${userTotal} 位用户`} flush>{userTable}</Panel> : <Panel title="登录设备" sub={`${activeCount ?? "—"} 台在线 · ${businessZoneText()}`} flush actions={selectedUser && <div className="c5-actions">{canRevokeAll && <Button size="sm" disabledReason={userBlocked(userId) ?? (activeCount === null ? "在线设备尚未确认" : activeCount === 0 ? "当前没有在线设备" : undefined)} onClick={revokeAll}>退出全部设备</Button>}{canRevokeAll && <StatusTag tone="progress" filled>批准后生效</StatusTag>}</div>}>
          <Table aria-label="用户登录设备" label="用户登录设备" className="c5-sessions"><thead><tr><Th>设备</Th><Th className="c5-ip-col">IP</Th><Th>状态</Th><Th>最近活跃</Th><Th sticky="end">操作</Th></tr></thead><tbody>{loading ? <TableLoading columns={5} /> : !sessions.length ? <TableMessage columns={5} title={error ? "登录设备加载失败" : undefined}>{error ? "设备记录尚未确认，请重新加载" : "该用户暂无登录记录"}</TableMessage> : sessions.map(device => <Tr key={text(device.refreshTokenId)} selected={device.refreshTokenId === shownSession} onOpen={() => setShownSession(text(device.refreshTokenId))}><Td><Cell main={platformSessionDeviceText(text(device.deviceName))} sub={maskSessionId(text(device.refreshTokenId))} title={platformSessionDeviceText(text(device.deviceName))} /></Td><Td className="c5-ip-col"><Cell mono main={text(device.clientIpMasked)} /></Td><Td><StatusTag tone={device.status === "ACTIVE" ? "ok" : "done"} icon={device.status === "ACTIVE" ? CheckCircle2 : undefined}>{sessionLabel(device.status)}</StatusTag></Td><Td>{sessionTimeAnomaly(device) ? <span className="c5-time-anomaly">时间异常 · 查看详情</span> : <Cell num main={<ListTime value={device.lastActiveAt ?? device.issuedAt} />} />}</Td><Td sticky="end">{canRevokeOne && device.status === "ACTIVE" ? <Button size="sm" disabledReason={userBlocked(userId)} onClick={() => selectedUser && begin("revoke-one", selectedUser, device)}>退出该设备</Button> : <Button size="sm" variant="ghost" onClick={() => setShownSession(text(device.refreshTokenId))}>查看详情</Button>}</Td></Tr>)}</tbody></Table>
          {overview?.sessions && Number(overview.sessions.total) > 0 && <Pager label="用户登录设备" total={Number(overview.sessions.total)} page={page} pageSize={pageSize} sizes={[5, 10, 20, 50]} loading={loading} onPage={setPage} onPageSize={size => { setPageSize(size); setPage(1); }} />}
          {selectedUser && (canDisable || canReset || ["SHORT", "LONG"].includes(String(selectedUser.lockKind)) && canUnlock(selectedUser)) && <div className="c5-account-actions"><span>账户安全处置<Explain label="账户安全处置的说明" rows={[{ k: "范围", v: "登录密码、两步验证、登录锁和支付密码分别管理" }]} /></span><div className="c5-actions">{canDisable && <Button disabledReason={userBlocked(userId) ?? (!selectedUser.twoFactorEnabled ? "两步验证尚未开启" : undefined)} onClick={() => begin("disable-2fa", selectedUser)}>关闭两步验证</Button>}{canReset && <Button disabledReason={userBlocked(userId) ?? (selectedUser.passwordResetRequired ? "已要求用户下次登录重置密码" : undefined)} onClick={() => begin("password-reset", selectedUser)}>密码重置</Button>}{["SHORT", "LONG"].includes(String(selectedUser.lockKind)) && canUnlock(selectedUser) && <Button disabledReason={userBlocked(userId)} onClick={() => begin("unlock", selectedUser)}>解除{selectedUser.lockKind === "LONG" ? "长" : "短"}锁</Button>}</div></div>}
        </Panel>}
      </>}
      {tab === "credentials" && <Panel title="登录安全与更换手机号限制" explain="更换登录手机号与更换手机设备分开统计。发现登录凭证复用时，系统会撤销相关登录会话。">{loading ? <BlockState state="loading" title="正在加载规则…" /> : !credentials.length ? <BlockState state="error" title="当前规则尚未确认" onRetry={() => void load()} /> : <ConfigList label="登录与改号规则">{credentials.map(param => <ConfigRow key={text(param.key)} name={text(param.name)} {...PARAM_HELP[text(param.key)]} note={text(param.note)} value={text(param.value)} sub={param.readOnly ? "只能查看" : undefined} action={canConfig && !param.readOnly ? <Button size="sm" disabledReason={busy ? "正在提交" : pending.some(row => row.kind === "credential" || !isCompleteC5Command(row)) ? "先核对原规则调整结果" : count(param.version) === null ? "规则版本未读取" : undefined} onClick={() => adjust(param)}>调整</Button> : undefined} />)}</ConfigList>}</Panel>}
      <div hidden={tab !== "payment"}><PaymentPasswordPanel key={`payment:${owner}:${epoch}`} userId={userId || null} userLabel={userLabel(selectedUser)} active={tab === "payment"} recovery={paymentRecovery?.owner === owner ? paymentRecovery : null} onRecoveryClose={() => setPaymentRecovery(null)} onRecordChange={setShownPaymentRecord} onPendingChange={refreshPending} onBusyChange={setBusy} /></div>
      <div hidden={tab !== "phone"}><PhoneReplacementPanel active={tab === "phone"} userCode={text(selectedUser?.userNo, "")} key={`phone:${owner}:${epoch}:${userId}`} userId={userId || null} userLabel={userLabel(selectedUser)} readAccess={phoneReadAccess} setReadAccess={setPhoneReadAccess} onModelLocksOpened={modelLocksTarget === phoneReadKey ? modelLocksOpened : undefined} onPendingChange={refreshPending} onBusyChange={setBusy} /></div>
    </div>
    {picker && <Drawer open onClose={() => setPicker(false)} title="更换用户" icon={UserRound} explain={phoneSearch ? SEARCH_EXPLAIN_PHONE : SEARCH_EXPLAIN_LOCAL}><div className="c5-search"><Input data-search aria-label="搜索用户" aria-invalid={lookupRefused || undefined} value={lookup} onChange={event => clearSelection(event.target.value)} placeholder={phoneSearch ? "手机号 / 用户编码 / 昵称 / 邀请码" : "用户编码 / 昵称 / 邀请码 / 手机号"} /></div>{lookupNotice}{userTable}</Drawer>}
    {tab === "security" && selectedSession && <Drawer open onClose={() => setShownSession(null)} title="登录设备详情" sub={maskSessionId(text(selectedSession.refreshTokenId))} icon={MonitorSmartphone} nav={{ hasPrev: sessions.indexOf(selectedSession) > 0, hasNext: sessions.indexOf(selectedSession) < sessions.length - 1, onPrev: () => setShownSession(text(sessions[sessions.indexOf(selectedSession) - 1]?.refreshTokenId)), onNext: () => setShownSession(text(sessions[sessions.indexOf(selectedSession) + 1]?.refreshTokenId)) }} footer={<Decision primary={canRevokeOne && <Button variant="danger-outline" disabledReason={userBlocked(userId) ?? (selectedSession.status !== "ACTIVE" ? "只有活跃设备可以退出" : undefined)} onClick={() => selectedUser && begin("revoke-one", selectedUser, selectedSession)}>退出该设备</Button>} />}>
      <JudgmentPoints rows={[{ label: "用户", value: selectedUser ? <CustomerText row={selectedIdentity ?? selectedUser} /> : userLabel(selectedUser), icon: UserRound }, { label: "设备", value: platformSessionDeviceText(text(selectedSession.deviceName)) }, { label: "状态", value: sessionLabel(selectedSession.status) }, { label: "最近活跃", value: time(selectedSession.lastActiveAt ?? selectedSession.issuedAt), state: sessionTimeAnomaly(selectedSession) ? "warn" : undefined, reason: sessionTimeAnomaly(selectedSession) ? "时间记录有误" : undefined }]} /><Facts><Fact k="IP">{text(selectedSession.clientIpMasked)}</Fact><Fact k="登录时间">{time(selectedSession.issuedAt)}</Fact><Fact k="过期时间">{time(selectedSession.expiresAt)}</Fact><Fact k="下线时间">{time(selectedSession.revokedAt)}</Fact><Fact k="时区">{businessZoneText()}</Fact></Facts><Fold title="技术详情" summary="原始时间与遮罩编号"><Facts><Fact k="设备编号">{maskSessionId(text(selectedSession.refreshTokenId))}</Fact>{(["issuedAt", "lastActiveAt", "expiresAt", "revokedAt"] as const).map(key => <Fact key={key} k={key}>{text(selectedSession[key])}</Fact>)}</Facts></Fold>
    </Drawer>}
    {tab === "security" && locksOpen && !shownLock && <Drawer open onClose={() => setLocksOpen(false)} title="锁定账户" sub="最多 5 条 · 按输错次数排序" icon={LockKeyhole}><Table aria-label="被锁定的账户" label="被锁定的账户" className="c5-locks"><thead><tr><Th>用户</Th><Th>锁定类型</Th><Th>原因</Th><Th sticky="end">操作</Th></tr></thead><tbody>{lockedUsers.map(row => <Tr key={userIdOf(row)} onOpen={() => setShownLock(row)}><Td><CustomerCell row={row} /></Td><Td><StatusTag tone="warn">{row.lockKind === "UNKNOWN" ? "未确认" : lockValue(row)}</StatusTag></Td><Td><Cell main={lockReasonText(row)} title={lockReasonText(row)} /></Td><Td sticky="end">{canUnlock(row) ? <Button size="sm" disabledReason={userBlocked(userIdOf(row))} onClick={() => begin("unlock", row)}>解锁</Button> : <Button variant="ghost" size="sm" onClick={() => setShownLock(row)}>查看详情</Button>}</Td></Tr>)}{!lockedUsers.length && <TableMessage columns={4}>当前可见范围没有锁定账户</TableMessage>}</tbody></Table></Drawer>}
    {tab === "security" && shownLock && <Drawer open onClose={() => setShownLock(null)} title="登录锁定详情" sub={text(shownLock.userNo)} icon={LockKeyhole} footer={<Decision others={<Button onClick={() => setShownLock(null)}>返回列表</Button>} primary={canUnlock(shownLock) && <Button disabledReason={userBlocked(userIdOf(shownLock))} onClick={() => begin("unlock", shownLock)}>解除{shownLock.lockKind === "LONG" ? "长" : "短"}锁</Button>} />}><JudgmentPoints rows={[{ label: "用户", value: <CustomerText row={shownLock} /> }, { label: "登录锁定", value: lockValue(shownLock), state: "warn" }, { label: "输错次数", value: `${text(shownLock.loginFailCount)} 次` }, { label: "密码重置", value: shownLock.passwordResetRequired ? "待用户重置" : "无" }]} /><Facts><Fact k="原因">{lockReasonText(shownLock)}</Fact><Fact k="锁定至">{lockUntilText(shownLock)}</Fact><Fact k="时区">{businessZoneText()}</Fact>{shownLock.lockKind === "UNKNOWN" && <Fact k="解除">到期自动解除，这里不能提前解除</Fact>}</Facts></Drawer>}
    {revocationRelease.dialog}
    {recovery && commandRecords.some(row => row.commandKey === recovery.commandKey) && <Modal title={release ? "解除原操作记录" : "核对原登录操作"} icon={ShieldCheck} onClose={() => { setRecovery(null); setRelease(false); }} busy={busy} dirty={releaseCheck.verified} footer={<Decision others={<Button onClick={() => { if (release) setRelease(false); else setRecovery(null); }}>返回</Button>} primary={release ? <Button variant="primary" disabledReason={releaseCheck.reason} onClick={() => { forgetC5Command(recovery); setRecovery(null); setRelease(false); refreshPending(); }}>确认解除</Button> : recovery.rejection ? <Button onClick={() => setRelease(true)}>核实后解除</Button> : <><Button disabled={busy} onClick={() => void recover(false)}>读取现在的值</Button>{isCompleteC5Command(recovery) && !recovery.returned && !recovery.rejection && recovery.expiresAt > Date.now() && <Button variant="primary" disabledReason={!rights.includes(recovery.kind === "credential" ? "user_c5_write" : recovery.kind === "revoke-one" ? "user_c5_session_revoke_one" : recovery.kind === "password-reset" ? "user_c5_password_reset" : recovery.kind === "disable-2fa" ? "user_c5_2fa_disable" : recovery.lockKind === "LONG" ? "user_c5_unlock_long" : "user_c5_unlock_short") ? "当前缺少原操作权限" : undefined} onClick={() => void recover(true)}>按原操作重试</Button>}</>} />}>
      {release ? <ReleaseBody label={recovery.label ?? "旧登录操作"} explain={recovery.rejection}>{releaseCheck.check}</ReleaseBody> : <><Facts><Fact k="原对象">{recovery.label ?? "旧登录处置（缺少原对象快照）"}</Fact><Fact k="发起时间">{time(new Date(recovery.createdAt).toISOString())}</Fact><Fact k="操作编号"><span data-mono>{recovery.commandKey}</span><IconButton aria-label="复制操作编号" onClick={() => void navigator.clipboard.writeText(recovery.commandKey).then(() => ctx.toast("已复制操作编号"), () => ctx.toast("复制失败，请手动复制", "warn"))}><Copy size={14} /></IconButton></Fact>{recovery.reason && <Fact k="原理由">{recovery.reason}</Fact>}{recovery.version !== undefined && <Fact k="原版本">{recovery.version}</Fact>}{recovery.value && <Fact k="原新值">{recovery.value}</Fact>}</Facts>{!recovery.rejection && <Notice tone="warn">{!isCompleteC5Command(recovery) ? "旧记录缺少完整原请求，只能读取现在的值核对；记录继续保留。" : recovery.expiresAt <= Date.now() ? "原请求已超过 24 小时，不能再重试；记录继续保留。" : recovery.returned ? "操作已返回，页面还没刷新，请点「读取现在的值」核对。" : "按原操作重试只用原对象、原内容和原理由。现在的值说明不了原操作成没成。"}</Notice>}{recovery.rejection && <Notice tone="danger" title="原操作已明确拒绝">{recovery.rejection}{recovery.rejectionCode && <> · <span data-mono>{recovery.rejectionCode}</span></>}</Notice>}{recoveryMessage && recoveryMessage !== recovery.rejection && <Notice tone="warn">{recoveryMessage}</Notice>}</>}
    </Modal>}
  </div>;
}
