"use client";

/**
 * 新建机器人抽屉（画板 03，PRD §2、§6.2）。列表页头「新建机器人」和团队页签「给它建下级」共用：
 * 打开方式统一走 useC7CreateEntry().openCreate({ sponsor })；给它建下级时传当前机器人（RobotDetail 直接传），
 * 上级、专属客服、用途标签按它预填，可改（PRD §6.3「给它建下级」）。
 *
 * - 字段一项一行（540 宽抽屉，OP-12 多字段一件事用抽屉；VS-104 要填的字段名强、选填写「选填」）。
 * - 校验：刚打开不报，离开字段后报，点过「创建机器人」全部亮出；填错时错误顶替帮助那一行（OP-15、VS-103、VS-107）。
 * - 「创建机器人」叠出确认框，抽屉不关，取消回到表单（OP-31）；确认框用 C7Confirm（立即生效，EX-19）。
 * - 有填过的内容时，×、取消、Esc、点空白先问「放弃这次新建？」（OP-46，画板 03 ③）；导航离开和刷新走共用离开确认，按触发写（OP-29）。
 * - 结果未知后「按原操作重试」（画板 14 ⑪）：不开表单，只开重填两个密码的框，其他内容和操作备注只读（OP-94）。
 * - 密码只在内存里，不进浏览器存储；输入框标 autoComplete="new-password"（PRD §7）。
 */
// audit-ok:password  建号时由运营给机器人（模拟账号）设登录密码和支付密码（PRD §2、§6.2），不是给真人设密码。
import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, ShieldCheck } from "lucide-react";
import {
  Button, Check, CheckGroup, Decision, Drawer, Fact, Facts, Field, Fold, Input, Modal, SearchSelect, Select, Textarea, type SearchOption,
} from "@/app/components/rd";
import { useToast } from "@/app/components/domain-views/design-kit";
import { LeaveDialog, useLeaveGuard } from "@/app/components/domain-views/i-tabs/i5-writes";
import { formatAdminApiError } from "@/lib/admin/error-messages";
import { businessStamp, businessZone, formatBusinessDateTimeInput, parseBusinessDateTimeInput, parseBusinessTime } from "@/lib/admin/business-time";
import {
  fetchRobotOptions, fetchRobots, INTERFACE_LANGUAGES, robotReceiptScope,
  type CreateRobotRequest, type RobotDetail, type RobotRef, type RobotTag,
} from "@/lib/admin/robots-api";
import type { InterfaceLanguageCode } from "@/lib/admin/platform-experience-client";
import { C7Confirm, type C7ConfirmError } from "./c7-confirm";
import { c7CommandError, useC7CommandDialog, type C7Reopen } from "./c7-command";
import { C7_TEXT } from "./c7-text";
import "./c7-create-drawer.css";

/** 「给它建下级」传当前机器人：上级预填为它，有专属客服、用途标签的一并预填（PRD §6.3）。RobotDetail 可以直接传。 */
export type C7CreateSponsor = RobotRef & { supportAgent?: { id: number; name: string }; tags?: readonly RobotTag[] };

export interface C7CreateDrawerProps {
  /** 预填的上级（团队页签「给它建下级」传当前机器人）；列表页头打开时不传。 */
  sponsor?: C7CreateSponsor;
  recovery?: C7Reopen<"CREATE">;
  writeBlocked?: string;
  onClose: () => void;
  /** 建成后（读回详情）交给外框，外框跳到它的详情页。 */
  onCreated: (userNo: string) => void;
}

/** 画板 copy.md「## 03」的文字；copy 里没有的（标 + 的）列在 ui-c7create 报告里。 */
const T = {
  title: "新建机器人",
  nickname: "昵称",
  language: "语言",
  supportAgent: "专属客服",
  loginPassword: "登录密码",
  loginPasswordHelp: "8–64 位，含字母和数字；不能有 6 个及以上连续相同的字符，不能是常见弱密码",
  loginPasswordPlaceholder: "输入登录密码",
  paymentPin: "支付密码",
  paymentPinHelp: "6 位数字，不能是 6 位相同或连续的数字",
  paymentPinPlaceholder: "输入支付密码",
  sponsor: "上级机器人",
  sponsorHelp: "只能选机器人；不选就没有上级",
  sponsorPlaceholder: "搜索机器人的昵称或用户编码",
  tags: "用途标签",
  registeredAt: "注册时间",
  registeredAtHelp: "可以回填，不能晚于现在",
  registeredAtPlaceholder: "不填就是现在",
  remark: "备注",
  remarkPlaceholder: "只给后台看",
  optional: "选填",
  cancel: "取消",
  submit: "创建机器人",
  confirmTitle: (nickname: string) => `新建机器人「${nickname}」`,
  confirmImpact: "系统在 +84 专用号段分配手机号，生成固定验证码和邀请码；建好后自动打开它的详情页。",
  confirmLabel: "确认创建",
  factSponsor: "上级",
  none: "无",
  now: "现在",
  leaveTitle: "放弃这次新建？",
  leaveText: "填过的内容不会保存，密码也要重新输入。",
  leaveDiscard: "放弃新建",
  leaveStay: "继续填写",
  created: (nickname: string) => `已创建机器人「${nickname}」`,
  // + copy 里没有、这次补的字（报告 DETAILS 逐条列出状态）
  nicknameRequired: "填写昵称",
  supportAgentPlaceholder: "选择专属客服",
  supportAgentRequired: "选择专属客服",
  loading: "正在加载…",
  optionsFailed: "专属客服和用途标签没读到",
  retry: "重试",
  loginPasswordRequired: "填写登录密码",
  loginPasswordLength: "要 8–64 位，含字母和数字",
  loginPasswordMix: "要同时含字母和数字，8–64 位",
  loginPasswordRepeat: "不能有 6 个及以上连续相同的字符",
  paymentPinRequired: "填写支付密码",
  paymentPinFormat: "要填 6 位数字",
  paymentPinSimple: "不能是 6 位相同或连续的数字，比如 111111、123456",
  sponsorEmpty: "没有匹配的机器人",
  sponsorFailed: "搜索失败",
  registeredAtFormat: "按「2026-12-07 10:30」的格式填",
  registeredAtFuture: (now: string) => `不能晚于现在（${now}）`,
  blockedMissing: "先填完带 * 的项",
  blockedInvalid: "有填错的项，按字段下的提示改",
  blockedOptions: "专属客服名单还没读到",
  rejectedTitle: "没有创建",
  backToForm: "返回修改",
  // 按原操作重试（画板 14 ⑪）：copy 原句开头「页面刷新过」不总成立（密码类每次重试都要重填）；
  // 「不一样会被拒绝」也不总成立（查不到不等于没执行，只有后端已有这条记录时才 409，PRD §6），按真实原因写。
  retryImpact: "密码不会保存在浏览器里，要重新输入两个密码；其他内容按原操作发送，用同一个操作编号，不会重复创建。",
  retryLoginPlaceholder: "重新输入刚才填的登录密码",
  retryPinPlaceholder: "重新输入刚才填的支付密码",
  retryBlocked: "先重新输入两个密码",
} as const;

const TAG_LABEL: Record<RobotTag, string> = { DEMO: "演示", TRAINING: "培训", TEST: "测试" };
const DEFAULT_LANGUAGE: InterfaceLanguageCode = "vi";
const TIME_FORMAT = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/;
/** 这几个拒绝能回到抽屉里改对应的字段（OP-81：框内错误，不关，保留输入）。号段用完改不了，只能取消。 */
const FIELD_REJECTIONS = new Set(["ROBOT_LANGUAGE_INVALID", "ROBOT_SPONSOR_NOT_ROBOT", "ROBOT_SUPPORT_AGENT_INVALID", "ROBOT_DATE_IN_FUTURE",
  "USER_NEW_PASSWORD_POLICY_REJECTED", "PAYMENT_PASSWORD_TOO_SIMPLE", "PAYMENT_PASSWORD_INVALID"]);

type Form = {
  nickname: string;
  language: InterfaceLanguageCode | "";
  supportAgentId: string;
  loginPassword: string;
  paymentPin: string;
  sponsorText: string;
  sponsor: RobotRef | null;
  tags: RobotTag[];
  registeredAt: string;
  remark: string;
};
type FieldKey = "nickname" | "language" | "supportAgentId" | "loginPassword" | "paymentPin" | "registeredAt";
type Options = Awaited<ReturnType<typeof fetchRobotOptions>>;

function initialForm(sponsor?: C7CreateSponsor): Form {
  return {
    nickname: "", language: DEFAULT_LANGUAGE, supportAgentId: sponsor?.supportAgent ? String(sponsor.supportAgent.id) : "",
    loginPassword: "", paymentPin: "", sponsorText: sponsor?.nickname ?? "",
    sponsor: sponsor ? { userId: sponsor.userId, userNo: sponsor.userNo, nickname: sponsor.nickname } : null,
    tags: sponsor?.tags ? [...sponsor.tags] : [], registeredAt: "", remark: "",
  };
}

/** PRD §2 登录密码规则（同真实用户）；常见弱密码和「不含手机号」由后端判（建号时还没号码，PRD §9）。 */
function loginPasswordProblem(value: string) {
  if (!value) return T.loginPasswordRequired;
  if (value.length < 8 || value.length > 64) return T.loginPasswordLength;
  if (!/[a-z]/i.test(value) || !/\d/.test(value)) return T.loginPasswordMix;
  if (/(.)\1{5}/.test(value)) return T.loginPasswordRepeat;
  return undefined;
}

/** 支付密码：6 位数字，不能 6 位相同，不能升序或降序连续（后端 PAYMENT_PASSWORD_TOO_SIMPLE 同口径，OP-16）。 */
function paymentPinProblem(value: string) {
  if (!value) return T.paymentPinRequired;
  if (!/^\d{6}$/.test(value)) return T.paymentPinFormat;
  const digits = [...value].map(Number);
  const steps = digits.slice(1).map((digit, index) => digit - digits[index]);
  if (steps.every((step) => step === 0) || steps.every((step) => step === 1) || steps.every((step) => step === -1)) return T.paymentPinSimple;
  return undefined;
}

/** 注册时间按业务时区（北京时间）读，返回时间戳；没填是 null（后端按现在）。 */
function registeredAtValue(value: string): number | null | undefined {
  const text = value.trim();
  if (!text) return null;
  const match = TIME_FORMAT.exec(text);
  if (!match) return undefined;
  const timestamp = parseBusinessDateTimeInput(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}`);
  return Number.isFinite(timestamp) ? timestamp : undefined;
}

function problems(form: Form, now: number): Partial<Record<FieldKey, string>> {
  const time = registeredAtValue(form.registeredAt);
  return {
    nickname: form.nickname.trim() ? undefined : T.nicknameRequired,
    supportAgentId: form.supportAgentId ? undefined : T.supportAgentRequired,
    loginPassword: loginPasswordProblem(form.loginPassword),
    paymentPin: paymentPinProblem(form.paymentPin),
    registeredAt: time === undefined ? T.registeredAtFormat : time !== null && time > now ? T.registeredAtFuture(businessStamp(now)) : undefined,
  };
}

/** 确认后交给接口的内容（impl-c7cmd 发请求时用；registeredAt 带时区偏移）。 */
function createRequest(form: Form, note: string): CreateRobotRequest {
  const time = registeredAtValue(form.registeredAt);
  return {
    nickname: form.nickname.trim(),
    language: form.language as InterfaceLanguageCode,
    loginPassword: form.loginPassword,
    paymentPin: form.paymentPin,
    supportAgentId: Number(form.supportAgentId),
    ...(form.sponsor ? { sponsorUserId: form.sponsor.userId } : {}),
    ...(form.tags.length ? { tags: form.tags } : {}),
    ...(form.remark.trim() ? { remark: form.remark.trim() } : {}),
    ...(time ? { registeredAt: new Date(time).toISOString() } : {}),
    ...(note.trim() ? { operationNote: note.trim() } : {}),
  };
}

type Phase = "form" | "confirm";

export function C7CreateDrawer({ sponsor, onClose, onCreated, recovery, writeBlocked }: C7CreateDrawerProps) {
  const [form, setForm] = useState<Form>(() => {
    const initial = initialForm(sponsor);
    if (!recovery) return initial;
    const body = recovery.original.args.body;
    const savedSponsor = recovery.original.draft as RobotRef | undefined;
    return {
      ...initial, nickname: body.nickname, language: body.language, supportAgentId: String(body.supportAgentId),
      sponsor: savedSponsor ?? null, sponsorText: savedSponsor?.nickname ?? "", tags: body.tags ?? [], remark: body.remark ?? "",
      registeredAt: body.registeredAt ? formatBusinessDateTimeInput(parseBusinessTime(body.registeredAt)).replace("T", " ") : "",
    };
  });
  const initial = useRef(form);
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [phase, setPhase] = useState<Phase>("form");
  const command = useC7CommandDialog(onClose);
  const confirmPhase = command.phase;
  const [rejection, setRejection] = useState<string | null>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [optionsFailed, setOptionsFailed] = useState(false);
  const [optionsKey, setOptionsKey] = useState(0);
  const [sponsorOptions, setSponsorOptions] = useState<SearchOption[]>([]);
  const [sponsorFor, setSponsorFor] = useState<string | null>(null);
  const [sponsorFailed, setSponsorFailed] = useState(false);
  const [sponsorKey, setSponsorKey] = useState(0);
  const sponsorRetryRef = useRef(false);
  const [, toast] = useToast();
  const submitButton = useRef<HTMLButtonElement>(null);

  // 打开时读一次表单选项（客服、用途标签）；读取失败给重试（ST-34、ST-35）。
  useEffect(() => {
    const controller = new AbortController();
    setOptionsFailed(false);
    fetchRobotOptions(controller.signal).then(
      (result) => { if (!controller.signal.aborted) setOptions(result); },
      () => { if (!controller.signal.aborted) setOptionsFailed(true); },
    );
    return () => controller.abort();
  }, [optionsKey]);

  // 上级候选：300ms 防抖、丢弃迟到响应、清空输入时清掉旧结果（ST-29、ST-27）。
  const keyword = form.sponsorText.trim();
  const sponsorSettled = !!form.sponsor && form.sponsor.nickname === form.sponsorText;
  useEffect(() => {
    if (!keyword) {
      sponsorRetryRef.current = false;
      setSponsorOptions([]);
      setSponsorFor(null);
      setSponsorFailed(false);
      return;
    }
    if (sponsorSettled) {
      sponsorRetryRef.current = false;
      return;
    }
    const controller = new AbortController();
    const immediate = sponsorRetryRef.current;
    sponsorRetryRef.current = false;
    setSponsorFailed(false);
    const queryText = form.sponsorText;
    const timer = window.setTimeout(() => {
      fetchRobots({ keyword, pageNum: 1, pageSize: 10 }, controller.signal).then((page) => {
        if (controller.signal.aborted) return;
        setSponsorOptions(page.records.map((row) => ({ value: String(row.userId), label: row.nickname, extra: row.userNo })));
        setSponsorFor(queryText);
      }, () => {
        if (controller.signal.aborted) return;
        setSponsorFailed(true);
        setSponsorFor(queryText);
      });
    }, immediate ? 0 : 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [keyword, sponsorSettled, sponsorKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = Date.now();
  const issues = problems(form, now);
  const shown = (key: FieldKey) => (submitted || touched[key]) ? issues[key] : undefined;
  const touch = (key: FieldKey) => () => setTouched((current) => current[key] ? current : { ...current, [key]: true });
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => ({ ...current, [key]: value }));
  const missing = !form.nickname.trim() || !form.supportAgentId || !form.loginPassword || !form.paymentPin;
  const invalid = Object.values(issues).some(Boolean);
  const retry = recovery?.mode === "retry" ? recovery.original : undefined;
  const blockedReason = writeBlocked ?? (!options ? T.blockedOptions : missing ? (retry ? T.retryBlocked : T.blockedMissing) : invalid ? T.blockedInvalid : undefined);
  // 上级搜索框里只打了字、没选中的不算填过（rd：搜索框不算填内容）；选中的上级算。
  const comparable = (value: Form) => JSON.stringify({ ...value, sponsorText: "" });
  const dirty = comparable(form) !== comparable(initial.current);
  const tags = options?.tags ?? (["DEMO", "TRAINING", "TEST"] as RobotTag[]);
  const supportAgentName = options?.supportAgents.find((agent) => String(agent.id) === form.supportAgentId)?.name
    ?? (sponsor?.supportAgent && String(sponsor.supportAgent.id) === form.supportAgentId ? sponsor.supportAgent.name : undefined);
  const supportAgentOptions = useMemo(() => {
    const list = options?.supportAgents.map((agent) => ({ value: String(agent.id), label: agent.name })) ?? [];
    // 预填的客服不在名单里（已停用）时照样显示，提交时后端按 ROBOT_SUPPORT_AGENT_INVALID 拒（OP-81）。
    if (form.supportAgentId && supportAgentName && !list.some((option) => option.value === form.supportAgentId)) list.unshift({ value: form.supportAgentId, label: supportAgentName });
    return list;
  }, [options, form.supportAgentId, supportAgentName]);
  const timeValue = registeredAtValue(form.registeredAt);
  // 已选的上级还在框里（预填或刚选中）：候选就是它自己，不再搜索。
  const sponsorList: SearchOption[] = sponsorSettled && form.sponsor ? [{ value: String(form.sponsor.userId), label: form.sponsor.nickname, extra: form.sponsor.userNo }] : keyword ? sponsorOptions : [];

  const leaveGuard = useLeaveGuard(dirty, onClose, undefined, undefined, confirmPhase === "submitting");
  // 抽屉自己关（×、取消、Esc、点空白）问画板 03 ③ 那句；导航离开和刷新用共用离开确认，按触发换字（OP-29）。
  const [closing, setClosing] = useState(false);
  const leave = () => { if (confirmPhase === "submitting" || leaveGuard.asking) return; setClosing(true); leaveGuard.askClose(); };
  const stay = () => { setClosing(false); leaveGuard.stay(); };
  const backToForm = () => { setRejection(null); command.clear(); setPhase("form"); };
  // impl-c7cmd 建成后（读回 RobotDetail）调这一句：提示「已创建机器人「…」」，外框跳到它的详情页（画板 03 ④）。
  const succeeded = (detail: Pick<RobotDetail, "nickname" | "userNo">) => { toast(T.created(detail.nickname), "success"); onCreated(detail.userNo); };

  const facts = [
    { label: T.nickname, value: form.nickname.trim() },
    { label: T.language, value: INTERFACE_LANGUAGES.find((language) => language.code === form.language)?.zhName ?? "—" },
    { label: T.supportAgent, value: supportAgentName ?? "—" },
    { label: T.factSponsor, value: form.sponsor ? <>{form.sponsor.nickname} <span data-mono="" className="rd-weak">{form.sponsor.userNo}</span></> : T.none },
    { label: T.tags, value: form.tags.length ? form.tags.map((tag) => TAG_LABEL[tag]).join("、") : T.none },
    { label: T.registeredAt, value: timeValue ? `${businessStamp(timeValue)}（${businessZone().label}）` : T.now },
    ...(form.remark.trim() ? [{ label: T.remark, value: form.remark.trim() }] : []),
  ];
  const submit = (note: string) => {
    if (blockedReason) return;
    const { loginPassword, paymentPin, ...body } = createRequest(form, note);
    void command.submit<"CREATE">({
      kind: "CREATE", scope: robotReceiptScope("CREATE"), args: { body },
      origin: sponsor ? { page: "detail", tab: "team" } : { page: "list" },
      targets: sponsor ? [{ userId: sponsor.userId, userNo: sponsor.userNo, nickname: sponsor.nickname }] : [],
      object: T.confirmTitle(body.nickname), draft: form.sponsor ?? undefined,
    }, {
      title: T.rejectedTitle, retry, writeBlocked, passwords: { loginPassword, paymentPin }, onSuccess: succeeded,
      onRejected: (code, text) => {
        setRejection(code || null);
        return c7CommandError(code, T.rejectedTitle, text);
      },
    });
  };
  const passwordFields = (
    <>
      <Field label={T.loginPassword} required help={shown("loginPassword") ? undefined : T.loginPasswordHelp} error={shown("loginPassword")}>
        {(control) => <Input {...control} type="password" autoComplete="new-password" placeholder={retry ? T.retryLoginPlaceholder : T.loginPasswordPlaceholder} maxLength={64}
          value={form.loginPassword} onBlur={touch("loginPassword")} onChange={(event) => set("loginPassword", event.target.value)} />}
      </Field>
      <Field label={T.paymentPin} required help={shown("paymentPin") ? undefined : T.paymentPinHelp} error={shown("paymentPin")}>
        {(control) => <Input {...control} type="password" autoComplete="new-password" inputMode="numeric" maxLength={6} placeholder={retry ? T.retryPinPlaceholder : T.paymentPinPlaceholder}
          value={form.paymentPin} onBlur={touch("paymentPin")} onChange={(event) => set("paymentPin", event.target.value)} />}
      </Field>
    </>
  );

  const rejectionError: C7ConfirmError | undefined = rejection ? {
    title: T.rejectedTitle,
    text: formatAdminApiError(rejection, "", "write"),
    final: !!retry || rejection === "ROBOT_PHONE_RANGE_EXHAUSTED" || rejection === "ROBOT_NOT_FOUND",
    action: FIELD_REJECTIONS.has(rejection) && !retry ? <Button size="sm" onClick={backToForm}>{T.backToForm}</Button> : undefined,
  } : undefined;

  return (
    <>
      <Drawer open={!retry} title={T.title} icon={Plus} busy={confirmPhase === "submitting"} keepOnControls={dirty} onPointerDownOutside={leaveGuard.keepDraftForLeaveLink} onClose={leave}
        footer={<Decision others={<Button onClick={leave}>{T.cancel}</Button>}
          primary={<Button ref={submitButton} variant="primary" disabledReason={blockedReason} onBlockedClick={() => setSubmitted(true)}
            onClick={() => { if (blockedReason) return; command.clear(); setRejection(null); setPhase("confirm"); }}>{T.submit}</Button>} />}>
        <div className="c7-create-form">
          {optionsFailed && (
            <p className="c7-create-options-failed" role="alert">
              {T.optionsFailed}<Button size="sm" variant="ghost" onClick={() => setOptionsKey((key) => key + 1)}>{T.retry}</Button>
            </p>
          )}
          <Field label={T.nickname} required error={shown("nickname")}>
            {(control) => <Input {...control} value={form.nickname} onBlur={touch("nickname")} onChange={(event) => set("nickname", event.target.value)} />}
          </Field>
          <Field label={T.language} required>
            <Select aria-label={T.language} required value={form.language} onChange={(value) => set("language", value as InterfaceLanguageCode)}
              options={INTERFACE_LANGUAGES.map((language) => ({ value: language.code, label: language.zhName }))} />
          </Field>
          <Field label={T.supportAgent} required error={shown("supportAgentId")}>
            <Select aria-label={T.supportAgent} required value={form.supportAgentId} disabled={!options && !supportAgentName}
              placeholder={options || supportAgentName ? T.supportAgentPlaceholder : optionsFailed ? T.supportAgentPlaceholder : T.loading}
              onChange={(value) => { set("supportAgentId", value); touch("supportAgentId")(); }} options={supportAgentOptions} />
          </Field>
          {passwordFields}
          <Field label={T.sponsor} hint={T.optional} help={T.sponsorHelp}>
            {(control) => <SearchSelect {...control} aria-label={T.sponsor} placeholder={T.sponsorPlaceholder} value={form.sponsorText}
              onChange={(value) => {
                setForm((current) => ({
                  ...current,
                  sponsorText: value,
                  sponsor: current.sponsor && current.sponsor.nickname === value ? current.sponsor : null,
                }));
                setSponsorFailed(false);
              }}
              options={sponsorList} selected={form.sponsor ? String(form.sponsor.userId) : undefined}
              optionsFor={sponsorSettled || !keyword ? form.sponsorText : sponsorFor} empty={T.sponsorEmpty}
              error={sponsorFailed ? T.sponsorFailed : undefined} onRetry={() => { sponsorRetryRef.current = true; setSponsorFor(null); setSponsorFailed(false); setSponsorKey((key) => key + 1); }}
              onSelect={(value) => {
                const option = sponsorList.find((item) => item.value === value);
                if (!option) return;
                const picked = { userId: Number(value), userNo: String(option.extra), nickname: String(option.label) };
                setForm((current) => ({ ...current, sponsor: picked, sponsorText: picked.nickname }));
              }} />}
          </Field>
          <CheckGroup legend={<>{T.tags}<span className="rd-form-hint">{T.optional}</span></>}>
            {tags.map((tag) => (
              <Check key={tag} label={TAG_LABEL[tag]} checked={form.tags.includes(tag)}
                onChange={(event) => set("tags", event.target.checked ? tags.filter((item) => item === tag || form.tags.includes(item)) : form.tags.filter((item) => item !== tag))} />
            ))}
          </CheckGroup>
          <Field label={T.registeredAt} hint={`${T.optional} · ${businessZone().label}`} help={shown("registeredAt") ? undefined : T.registeredAtHelp} error={shown("registeredAt")}>
            {(control) => <Input {...control} inputMode="numeric" placeholder={T.registeredAtPlaceholder} maxLength={16}
              value={form.registeredAt} onBlur={touch("registeredAt")} onChange={(event) => set("registeredAt", event.target.value)} />}
          </Field>
          <Field label={T.remark} hint={T.optional}>
            {(control) => <Textarea {...control} rows={3} placeholder={T.remarkPlaceholder} value={form.remark} onChange={(event) => set("remark", event.target.value)} />}
          </Field>
        </div>
      </Drawer>

      {phase === "confirm" && !retry && (
        <C7Confirm
          title={T.confirmTitle(form.nickname.trim())}
          impact={T.confirmImpact}
          facts={facts}
          confirmLabel={T.confirmLabel}
          phase={confirmPhase}
          error={rejectionError ?? command.error}
          initialNote={recovery?.original.args.body.operationNote}
          blockedReason={writeBlocked}
          returnFocus={() => submitButton.current}
          // 结果未知时「关闭」连抽屉一起关：密码不留在页面上，列表的待确认条接着核对（OP-93、PRD §7）。
          onCancel={() => { if (confirmPhase === "unknown") onClose(); else backToForm(); }}
          onConfirm={submit}
        />
      )}

      {retry && (
        <C7Confirm
          title={C7_TEXT.retryTitle(T.confirmTitle(form.nickname.trim()))}
          impact={T.retryImpact}
          facts={[...facts, ...(retry.args.body.operationNote ? [{ label: C7_TEXT.noteLabel, value: retry.args.body.operationNote }] : [])]}
          confirmLabel={C7_TEXT.retryConfirm}
          phase={confirmPhase}
          error={rejectionError ?? command.error}
          withNote={false}
          blockedReason={blockedReason}
          onCancel={onClose}
          onConfirm={() => submit("")}>
          {optionsFailed && (
            <p className="c7-create-options-failed" role="alert">
              {T.optionsFailed}<Button size="sm" variant="ghost" onClick={() => setOptionsKey((key) => key + 1)}>{T.retry}</Button>
            </p>
          )}
          {passwordFields}
          <Fold inset title={C7_TEXT.tech} summary={C7_TEXT.commandKey}>
            <Facts><Fact k={C7_TEXT.commandKey}><span data-mono="">{retry.commandKey}</span></Fact></Facts>
          </Fold>
        </C7Confirm>
      )}

      {leaveGuard.asking && (closing ? (
        <Modal title={T.leaveTitle} icon={ShieldCheck} onClose={stay} footer={<>
          {/* 放弃靠左、继续填写靠右，和决定区同一种排法（DP-40、VS-25）。 */}
          <Button className="rd-leave-discard" variant="danger-outline" onClick={leaveGuard.discard}>{T.leaveDiscard}</Button>
          <Button variant="primary" onClick={stay}>{T.leaveStay}</Button>
        </>}>
          <p>{T.leaveText}</p>
        </Modal>
      ) : <LeaveDialog guard={leaveGuard} />)}
    </>
  );
}

