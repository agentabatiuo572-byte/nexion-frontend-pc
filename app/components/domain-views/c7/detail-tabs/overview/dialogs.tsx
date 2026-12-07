"use client";

/**
 * 概览页签的写操作（画板 04 ②～⑧、13 ①②）：改资料抽屉和它的确认框、更换头像、重置登录密码和支付密码、踢下线、停用或恢复一个。
 * 输入的密码只在这个框的状态里，不进浏览器存储（PRD 第 6 节）。// audit-ok:password：给机器人模拟账号设密码是 PRD 第 2、6 节定的功能。
 */
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { PenLine } from "lucide-react";
import { Button, Change, CheckGroup, Check, Drawer, Fact, Facts, Field, Fold, Input, Select, Textarea } from "@/app/components/rd";
import { LeaveDialog, useLeaveGuard } from "@/app/components/domain-views/i-tabs/i5-writes";
import { INTERFACE_LANGUAGES, robotReceiptScope, type RobotDetail, type RobotProfileRequest, type RobotTag } from "@/lib/admin/robots-api";
import { businessStamp, formatBusinessDateTimeInput, parseBusinessDateTimeInput, parseBusinessTime } from "@/lib/admin/business-time";
import { C7Confirm, C7RobotName, type C7ConfirmError } from "../../c7-confirm";
import { toast } from "@/lib/store/ui";
import type { InterfaceLanguageCode } from "@/lib/admin/platform-experience-client";
import { c7CommandError, restoreC7AvatarFile, saveC7AvatarFile, useC7CommandDialog, type C7Operation, type C7Reopen } from "../../c7-command";
import type { C7DetailReloadOptions } from "../../c7-detail-context";
import { C7_TEXT } from "../../c7-text";
import { c7KickedToast, C7_OVERVIEW_TEXT as T, C7_TAG_LABEL } from "./text";

export interface OverviewDialogProps {
  detail: RobotDetail;
  returnFocus?: () => HTMLElement | null;
  onClose: () => void;
  reload: (options?: C7DetailReloadOptions) => Promise<boolean>;
  writeBlocked?: string;
  recovery?: C7Reopen;
}

export function overviewCommandMeta(detail: RobotDetail, object: string) {
  const { userId, userNo, nickname } = detail;
  return { targets: [{ userId, userNo, nickname }], origin: { page: "detail" as const, tab: "overview" as const }, object } satisfies Omit<C7Operation, "kind" | "args" | "scope">;
}

export function useOverviewWrite({ onClose, reload, writeBlocked, recovery }: OverviewDialogProps) {
  const command = useC7CommandDialog(onClose);
  return {
    ...command,
    initialNote: recovery?.original.args.body.operationNote,
    retry: recovery?.mode === "retry" ? recovery.original : undefined,
    writeBlocked,
    done(message?: string) {
      onClose();
      if (message) toast.success(message);
      void reload();
    },
  };
}

const robotFact = (detail: RobotDetail) => ({ label: T.robot, value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> });
const languageName = (code: string) => INTERFACE_LANGUAGES.find((language) => language.code === code)?.zhName ?? code;
const TAGS: readonly RobotTag[] = ["DEMO", "TRAINING", "TEST"];
const tagsText = (tags: readonly RobotTag[]) => tags.length ? TAGS.filter((tag) => tags.includes(tag)).map((tag) => C7_TAG_LABEL[tag]).join("、") : "—";
/** 越南业务日（UTC+7）的 YYYY-MM-DD，和最早购买日比（PRD 6.3 日期口径）。 */
const vietnamDay = (timestamp: number) => new Date(timestamp + 7 * 3_600_000).toISOString().slice(0, 10);

/** 头像：有图用图，没图写昵称里第一个字（去掉「演示-」这类前缀）。 */
export function C7Avatar({ url, nickname }: { url?: string | null; nickname: string }) {
  if (url) return <img className="c7-overview-avatar" src={url} alt="" />;
  const name = nickname.includes("-") ? nickname.slice(nickname.indexOf("-") + 1) : nickname;
  return <span className="c7-overview-avatar" aria-hidden>{Array.from(name.trim() || nickname)[0] ?? ""}</span>;
}

/* ───────── 改资料（画板 04 ②③） ───────── */

interface ProfileDraft { nickname: string; language: string; tags: RobotTag[]; remark: string; registeredAt: string }

function draftOf(detail: RobotDetail): ProfileDraft {
  return {
    nickname: detail.nickname,
    language: detail.language,
    tags: TAGS.filter((tag) => detail.tags.includes(tag)),
    remark: detail.remark ?? "",
    registeredAt: formatBusinessDateTimeInput(parseBusinessTime(detail.registeredAt)),
  };
}

export function C7ProfileDrawer(props: OverviewDialogProps) {
  const { detail, onClose, recovery } = props;
  const command = useOverviewWrite(props);
  const initial = useMemo(() => draftOf(detail), [detail]);
  const [draft, setDraft] = useState(() => {
    if (recovery?.original.kind !== "PROFILE") return initial;
    const { registeredAt, ...fields } = recovery.original.args.body;
    return {
      ...initial, ...fields,
      registeredAt: registeredAt ? formatBusinessDateTimeInput(parseBusinessTime(registeredAt)) : initial.registeredAt,
    };
  });
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [confirming, setConfirming] = useState(false);
  const saveRef = useRef<HTMLButtonElement>(null);
  const set = <K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const leave = (key: keyof ProfileDraft) => () => setTouched((current) => ({ ...current, [key]: true }));

  const changed = (Object.keys(initial) as (keyof ProfileDraft)[]).filter((key) => key === "tags"
    ? initial.tags.join() !== draft.tags.join()
    : key === "nickname" || key === "remark" ? initial[key].trim() !== draft[key].trim() : initial[key] !== draft[key]);
  const now = Date.now();
  const registered = draft.registeredAt ? parseBusinessDateTimeInput(draft.registeredAt) : NaN;
  const errors: Partial<Record<keyof ProfileDraft, string>> = {};
  if (!draft.nickname.trim()) errors.nickname = "昵称不能空，填 App 里显示的名字";
  if (!Number.isFinite(registered)) errors.registeredAt = "填注册时间";
  else if (registered > now) errors.registeredAt = `不能晚于现在（${businessStamp(now)}）`;
  else if (detail.earliestPurchasedAt && vietnamDay(registered) > detail.earliestPurchasedAt) errors.registeredAt = `注册那天晚于最早购买日 ${detail.earliestPurchasedAt}，改到这天或更早`;
  const shown = (key: keyof ProfileDraft) => touched[key] ? errors[key] : undefined;
  const dirty = changed.length > 0;
  const leaveGuard = useLeaveGuard(dirty, onClose, undefined, undefined, command.phase === "submitting");
  const save = () => {
    if (props.writeBlocked || !changed.length) return;
    if (Object.keys(errors).length) { setTouched({ nickname: true, registeredAt: true }); return; }
    setConfirming(true);
  };

  return (
    <>
      <Drawer open onClose={leaveGuard.askClose} onPointerDownOutside={leaveGuard.keepDraftForLeaveLink} title={T.editProfile} icon={PenLine} tone="role-other" busy={command.phase === "submitting"} keepOnControls={dirty}
        sub={<>{detail.nickname} <span data-mono="">{detail.userNo}</span></>}
        footer={(
          <div className="rd-decision">
            <Button variant="secondary" onClick={leaveGuard.askClose}>{C7_TEXT.cancel}</Button>
            <span className="rd-decision-spacer" />
            <Button ref={saveRef} variant="primary" disabledReason={props.writeBlocked ?? (changed.length ? undefined : "还没有改动")} onClick={save}>{T.save}</Button>
          </div>
        )}>
        <div className="c7-overview-form">
          <Field label={T.nickname} required error={shown("nickname")}>
            <Input value={draft.nickname} placeholder={T.nicknamePlaceholder} maxLength={32} onChange={(event) => set("nickname", event.target.value)} onBlur={leave("nickname")} />
          </Field>
          <Field label={T.language} required>
            <Select aria-label={T.language} value={draft.language} onChange={(value) => set("language", value)}
              options={INTERFACE_LANGUAGES.map((language) => ({ value: language.code, label: language.zhName }))} />
          </Field>
          <CheckGroup legend={<>{T.tags}<span className="rd-form-hint">{T.optional}</span></>}>
            {TAGS.map((tag) => (
              <Check key={tag} label={C7_TAG_LABEL[tag]} checked={draft.tags.includes(tag)}
                onChange={(event) => set("tags", TAGS.filter((item) => item === tag ? event.target.checked : draft.tags.includes(item)))} />
            ))}
          </CheckGroup>
          <Field label={T.remark} hint={T.optional}>
            <Textarea rows={2} maxLength={200} value={draft.remark} onChange={(event) => set("remark", event.target.value)} />
          </Field>
          <Field label={T.registeredAt} required hint="北京时间" error={shown("registeredAt")}
            help={shown("registeredAt") ? undefined : detail.earliestPurchasedAt
              ? `按越南时间（UTC+7）算，注册那天不能晚于最早购买日 ${detail.earliestPurchasedAt}`
              : `不能晚于现在（${businessStamp(now)}）`}>
            <Input type="datetime-local" step={60} value={draft.registeredAt} onChange={(event) => set("registeredAt", event.target.value)} onBlur={leave("registeredAt")} />
          </Field>
        </div>
      </Drawer>
      {confirming && (
        <C7ProfileConfirm detail={detail} initial={initial} draft={draft} changed={changed} command={command}
          returnFocus={() => saveRef.current} onClose={() => {
            if (command.phase === "unknown") onClose();
            else { command.clear(); setConfirming(false); }
          }} />
      )}
      <LeaveDialog guard={leaveGuard} />
    </>
  );
}

const PROFILE_LABEL: Record<keyof ProfileDraft, string> = { nickname: T.nickname, language: T.language, tags: T.tags, remark: T.remark, registeredAt: T.registeredAt };

function profileValue(key: keyof ProfileDraft, draft: ProfileDraft) {
  if (key === "language") return languageName(draft.language);
  if (key === "tags") return tagsText(draft.tags);
  if (key === "registeredAt") return draft.registeredAt.replace("T", " ");
  return draft[key].trim() || "—";
}

/** 这次改动对 App 的影响（OP-53、OP-146）：只改后台看的写「App 里不变」，改了 App 看得到的写会变什么。 */
function profileImpact(changed: readonly (keyof ProfileDraft)[], draft: ProfileDraft) {
  const backend = changed.filter((key) => key === "tags" || key === "remark" || key === "registeredAt");
  const dateNote = changed.includes("registeredAt") ? T.registeredNote : "";
  const app = [
    changed.includes("nickname") ? "App 里显示新昵称" : "",
    changed.includes("language") ? `App 界面换成${languageName(draft.language)}` : "",
  ].filter(Boolean);
  if (!app.length) {
    if (!backend.length) return undefined;
    if (backend.length === 1 && backend[0] === "remark") return T.remarkOnly;
    if (backend.length === 1 && backend[0] === "registeredAt") return T.registeredOnly;
    const names = backend.map((key) => PROFILE_LABEL[key]).join("和");
    return `${backend.length === 1 ? `只改了${names}，${names}只给后台看，App 里不变。` : `只改了${names}，只给后台看，App 里不变。`}${dateNote}`;
  }
  const tail = backend.length ? `；${backend.map((key) => PROFILE_LABEL[key]).join("和")}只给后台看` : "";
  return `${app.join("，")}${tail}。${dateNote}`;
}

function C7ProfileConfirm({ detail, initial, draft, changed, command, returnFocus, onClose }:
  Pick<OverviewDialogProps, "detail" | "returnFocus" | "onClose"> & {
    initial: ProfileDraft; draft: ProfileDraft; changed: (keyof ProfileDraft)[]; command: ReturnType<typeof useOverviewWrite>;
  }) {
  const facts = [
    robotFact(detail),
    ...changed.map((key) => ({ label: PROFILE_LABEL[key], value: <Change from={profileValue(key, initial)} to={profileValue(key, draft)} /> })),
    ...(changed.length < 5 ? [{ label: T.otherProfile, value: T.unchanged }] : []),
  ];
  return (
    <C7Confirm adjust title={`改「${detail.nickname}」的资料`} impact={profileImpact(changed, draft)} facts={facts} confirmLabel={T.profileConfirm}
      phase={command.phase} error={command.error} blockedReason={command.writeBlocked} initialNote={command.initialNote}
      returnFocus={returnFocus} onCancel={onClose}
      onConfirm={(note) => {
        const body: RobotProfileRequest = { operationNote: note };
        if (changed.includes("nickname")) body.nickname = draft.nickname.trim();
        if (changed.includes("language")) body.language = draft.language as InterfaceLanguageCode;
        if (changed.includes("tags")) body.tags = draft.tags;
        if (changed.includes("remark")) body.remark = draft.remark.trim();
        if (changed.includes("registeredAt")) body.registeredAt = new Date(parseBusinessDateTimeInput(draft.registeredAt)).toISOString();
        void command.submit<"PROFILE">({
          ...overviewCommandMeta(detail, T.editProfile), kind: "PROFILE", scope: robotReceiptScope("PROFILE", detail.userId),
          args: { userId: detail.userId, body },
        }, { title: "没有改资料", writeBlocked: command.writeBlocked, onSuccess: () => command.done("已改资料") });
      }} />
  );
}

/* ───────── 更换头像（画板 04 ④⑤） ───────── */

const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp"];
const AVATAR_MAX = 2 * 1024 * 1024;
const fileSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB`;

export function C7AvatarConfirm(props: OverviewDialogProps) {
  const { detail, returnFocus, onClose, recovery } = props;
  const command = useOverviewWrite(props);
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const [problem, setProblem] = useState<string>();
  useEffect(() => () => { if (picked) URL.revokeObjectURL(picked.url); }, [picked]);

  useEffect(() => {
    if (recovery?.original.kind !== "AVATAR") return;
    const file = restoreC7AvatarFile(recovery.original.args.body.file);
    setPicked({ file, url: URL.createObjectURL(file) });
  }, [recovery]);

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".") + 1).toUpperCase() : "";
    setPicked(null);
    if (!AVATAR_TYPES.includes(file.type)) { setProblem(`${file.name} 是 ${ext || "别的格式"}，换一张 PNG、JPEG 或 WebP`); return; }
    if (file.size > AVATAR_MAX) { setProblem(`${file.name} 有 ${fileSize(file.size)}，超过 2 MB，换一张小一点的`); return; }
    const url = URL.createObjectURL(file);
    const probe = new Image();
    probe.onload = () => { setProblem(undefined); setPicked({ file, url }); };
    probe.onerror = () => { URL.revokeObjectURL(url); setProblem(`${file.name} 打不开，换一张 PNG、JPEG 或 WebP`); };
    probe.src = url;
  };

  const facts = [robotFact(detail), ...(picked ? [
    { label: T.avatar, value: <Change from={<C7Avatar url={detail.avatarUrl} nickname={detail.nickname} />} to={<img className="c7-overview-avatar" src={picked.url} alt={T.avatarNew} />} /> },
    { label: T.avatarFile, value: `${picked.file.name} · ${fileSize(picked.file.size)}` },
  ] : [])];
  return (
    <C7Confirm adjust title={`更换「${detail.nickname}」的头像`} impact={T.avatarImpact} facts={facts} confirmLabel={T.avatarConfirm}
      blockedReason={props.writeBlocked ?? (picked ? undefined : "先选一张图片")}
      phase={command.phase} error={command.error} initialNote={command.initialNote} returnFocus={returnFocus} onCancel={onClose}
      onConfirm={(note) => {
        if (!picked) return;
        void command.submit<"AVATAR">(async () => ({
          ...overviewCommandMeta(detail, T.changeAvatar), kind: "AVATAR", scope: robotReceiptScope("AVATAR", detail.userId),
          args: { userId: detail.userId, body: { file: await saveC7AvatarFile(picked.file), operationNote: note } },
        }), { title: "没有更换头像", writeBlocked: props.writeBlocked, onSuccess: () => command.done("已更换头像") });
      }}>
      <div className="rd-form-field">
        <div className="c7-overview-pick">
          <Button variant="secondary" onClick={() => input.current?.click()}>{picked ? T.avatarRepick : T.avatarPick}</Button>
          <span className="c7-overview-aux" id="c7-avatar-rule">{T.avatarRule}</span>
          <input ref={input} type="file" hidden accept={AVATAR_TYPES.join(",")} aria-describedby="c7-avatar-rule" onChange={choose} />
        </div>
        {problem && <div className="rd-form-error" role="alert">{problem}</div>}
      </div>
    </C7Confirm>
  );
}

/* ───────── 重置登录密码、支付密码（画板 04 ⑥⑦） ───────── */

function loginProblem(value: string, phone: string | null) {
  if (value.length < 8 || value.length > 64 || !/[A-Za-z]/.test(value) || !/\d/.test(value)) return "要 8–64 位，含字母和数字";
  if (/(.)\1{5}/.test(value)) return "有 6 个及以上连续相同的字符，换一个";
  if (phone && value.includes(phone)) return "含手机号，换一个";
  return undefined;
}

function pinProblem(value: string) {
  if (!/^\d{6}$/.test(value)) return "要 6 位数字";
  const digits = Array.from(value, Number);
  const step = digits[1] - digits[0];
  if ((step === 0 || step === 1 || step === -1) && digits.every((digit, index) => index === 0 || digit - digits[index - 1] === step)) return "不能是 6 位相同或连续的数字，换一个";
  return undefined;
}

/** 结果未知后「按原操作重试」的重填框（画板 14 ⑫）：新密码要重新输入，操作备注只读（OP-94）。
 * copy 原句开头「页面刷新过」不总成立；「不一样会被拒绝」也不总成立（查不到不等于没执行，只有后端已有记录时才 409，PRD §6），按真实原因写。 */
const RETRY_TEXT = {
  loginImpact: "密码不会保存在浏览器里，要按原来填的重新输入新密码；用同一个操作编号，不会重复重置。",
  pinImpact: "密码不会保存在浏览器里，要按原来填的重新输入新支付密码；用同一个操作编号，不会重复重置。",
  loginPlaceholder: "重新输入刚才填的新登录密码",
  pinPlaceholder: "重新输入刚才填的新支付密码",
  loginBlocked: "先重新输入新登录密码",
  pinBlocked: "先重新输入新支付密码",
} as const;

export function C7PasswordConfirm(props: OverviewDialogProps & { kind: "login" | "pin" }) {
  const { kind, detail, returnFocus, onClose, writeBlocked } = props;
  const command = useOverviewWrite(props);
  const [value, setValue] = useState("");
  const [left, setLeft] = useState(false);
  const login = kind === "login";
  const problem = value ? (login ? loginProblem(value, detail.phoneFull) : pinProblem(value)) : undefined;
  const shownProblem = left ? problem : undefined;
  const object = login ? T.resetLogin : T.resetPin;
  const password = login ? "loginPassword" : "paymentPin";
  const retry = command.retry;
  const title = `重置「${detail.nickname}」的${login ? T.loginPassword : T.paymentPin}`;
  const retryNote = retry?.args.body.operationNote;
  return (
    <C7Confirm adjust title={retry ? C7_TEXT.retryTitle(title) : title}
      impact={retry ? (login ? RETRY_TEXT.loginImpact : RETRY_TEXT.pinImpact) : login ? T.loginImpact : T.pinImpact}
      facts={[robotFact(detail), ...(retryNote ? [{ label: C7_TEXT.noteLabel, value: retryNote }] : [])]}
      confirmLabel={retry ? C7_TEXT.retryConfirm : T.resetConfirm} withNote={!retry}
      blockedReason={writeBlocked ?? (!value ? (retry ? (login ? RETRY_TEXT.loginBlocked : RETRY_TEXT.pinBlocked) : login ? T.loginBlocked : T.pinBlocked) : problem)}
      phase={command.phase} error={command.error} initialNote={command.initialNote} returnFocus={returnFocus} onCancel={onClose}
      onConfirm={(note) => {
        if (!value || problem) return;
        void command.submit<"PASSWORDS">({
          ...overviewCommandMeta(detail, object), kind: "PASSWORDS", scope: robotReceiptScope("PASSWORDS", detail.userId),
          args: { userId: detail.userId, password, body: { operationNote: note } },
        }, {
          title: "没有重置密码", retry, writeBlocked, passwords: { [password]: value },
          onSuccess: () => command.done(login ? "已重置登录密码" : "已重置支付密码"),
          onRejected: (code, text) => {
            const error = c7CommandError(code, `没有${object}`, text);
            return { ...error, final: !!command.retry || error.final };
          },
        });
      }}>
      <Field label={login ? T.newLogin : T.newPin} required error={shownProblem} help={shownProblem ? undefined : login ? T.loginRule : T.pinRule}>
        <Input type="password" autoComplete="new-password" inputMode={login ? undefined : "numeric"} maxLength={login ? 64 : 6}
          placeholder={retry ? (login ? RETRY_TEXT.loginPlaceholder : RETRY_TEXT.pinPlaceholder) : login ? T.newLoginPlaceholder : T.newPinPlaceholder} value={value}
          onChange={(event) => setValue(event.target.value)} onBlur={() => setLeft(true)} />
      </Field>
      {retry && (
        <Fold inset title={C7_TEXT.tech} summary={C7_TEXT.commandKey}>
          <Facts><Fact k={C7_TEXT.commandKey}><span data-mono="">{retry.commandKey}</span></Fact></Facts>
        </Fold>
      )}
    </C7Confirm>
  );
}

/* ───────── 踢下线（画板 04 ⑧） ───────── */

export function C7KickConfirm(props: OverviewDialogProps) {
  const { detail, returnFocus, onClose, writeBlocked } = props;
  const command = useOverviewWrite(props);
  return (
    <C7Confirm title={`让「${detail.nickname}」下线`} impact={T.kickImpact} facts={[robotFact(detail)]} confirmLabel={T.kickConfirm}
      phase={command.phase} error={command.error} blockedReason={writeBlocked} initialNote={command.initialNote}
      returnFocus={returnFocus} onCancel={onClose}
      onConfirm={(note) => {
        void command.submit<"SESSIONS_REVOKE">({
          ...overviewCommandMeta(detail, T.kick), kind: "SESSIONS_REVOKE", scope: robotReceiptScope("SESSIONS_REVOKE", detail.userId),
          args: { userId: detail.userId, body: { operationNote: note } },
        }, { title: "没有踢下线", writeBlocked, onSuccess: ({ revokedSessions }) => { c7KickedToast(revokedSessions); command.done(); } });
      }} />
  );
}

/* ───────── 停用、恢复一个（画板 13 ①②，单个用 C7Confirm） ───────── */

export function C7StatusConfirm(props: OverviewDialogProps) {
  const { detail, returnFocus, onClose, writeBlocked, recovery } = props;
  const command = useOverviewWrite(props);
  const [resultError, setResultError] = useState<C7ConfirmError>();
  const disabling = recovery?.original.kind === "STATUS"
    ? recovery.original.args.body.action === "DISABLE" : detail.status === "ENABLED";
  const label = disabling ? T.disable : T.enable;
  const already = disabling ? detail.status === "DISABLED" : detail.status === "ENABLED";
  return (
    <C7Confirm title={`${label}「${detail.nickname}」`} impact={disabling ? T.disableImpact : T.enableImpact}
      facts={[robotFact(detail), { label: T.status, value: <Change from={disabling ? T.enabled : T.disabled} to={disabling ? T.disabled : T.enabled} /> }]}
      confirmLabel={disabling ? T.disableConfirm : T.enableConfirm}
      phase={command.phase} error={command.error ?? resultError} initialNote={command.initialNote}
      blockedReason={writeBlocked ?? (already ? (disabling ? T.disabled : T.enabled) : undefined)}
      returnFocus={returnFocus} onCancel={onClose}
      onConfirm={(note) => {
        const body = { userIds: [detail.userId], action: disabling ? "DISABLE" as const : "ENABLE" as const, operationNote: note };
        void command.submit<"STATUS">({
          ...overviewCommandMeta(detail, label), kind: "STATUS", scope: robotReceiptScope("STATUS", body),
          args: { body },
        }, { title: `没有${label}`, writeBlocked, onSuccess: ({ succeeded, failed }) => {
          if (failed.length) {
            setResultError({ ...c7CommandError(failed[0].code, `没有${label}`), final: true });
            void props.reload();
          } else command.done(succeeded.length ? (disabling ? T.disabled : T.enabled) : undefined);
        } });
      }} />
  );
}
