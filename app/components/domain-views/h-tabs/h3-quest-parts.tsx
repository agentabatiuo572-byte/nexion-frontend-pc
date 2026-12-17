"use client";

/**
 * H3 用户任务管理的展示件：任务卡、首日时间线、每周奖励算式、阶段倍率格、App 上的样子、结果未知逐条提醒。
 * 只排版：数据由页面按后端读模型传进来，不发请求、不判权限、不改请求内容。
 */
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Archive, CircleAlert, CircleCheck, CircleHelp, CircleSlash, Clock3, CornerDownRight, Hourglass, Lock, Smartphone } from "lucide-react";
import { AdminIdentityInline, adminIdentityFullText, Button, Explain, ListTime, MoreMenu, Segments, StatusTag, type MoreMenuItem } from "@/app/components/rd";
import type { AdminIdentity } from "@/lib/admin/admin-identity";
import { nexGridBrandText } from "@/lib/admin/brand-copy";
import { TASK_CATEGORY_LABELS, isH3RoiMission, legacyAssetText } from "@/lib/admin/config-help/h3-task";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import type { H3QuestEventBinding } from "@/lib/admin/h-client";
import { h3Decimal, h3HasConfigValue, h3MissionEnableRefusal, type H3PendingApproval, type H3PendingMissionCreation, type H3TaskContract } from "@/lib/admin/h3-contract";
import { amountDisplay } from "@/lib/format";

export type QuestTask = Record<string, any>;

// 叫法表放在 lib/admin/config-help/h3-task.ts，A2 审批单也用；这里照旧导出，H3 各文件的引用不变。
export { TASK_CATEGORY_LABELS, legacyAssetText };

export type { H3Model } from "@/lib/admin/h3-contract";

// ===== 选项表：照旧页面原样 =====
export const TASK_CATEGORY_OPTIONS = ["wallet", "explore", "recommend", "identity", "social"];

// 只暴露 Java OpsGrowthController 已接受的规范事件，避免运营手填 JSON 或拼接事件名。
export const H3_BINDING_EVENT_PRODUCERS: Record<string, H3QuestEventBinding["producer"]> = {
  "checkout.started": "ORDER",
  H8_REFERRAL_REWARD_SETTLED: "REFERRAL",
  LEARNING_COURSE_COMPLETED: "LEARNING",
  "admin.device_activated": "DEVICE",
  COMMISSION_UNLOCKED: "COMMISSION",
  H3_STOREFRONT_THREE_PRODUCTS_VIEWED: "SYSTEM",
  H3_GENESIS_SECONDARY_MARKET_VIEWED: "SYSTEM",
  H3_COMPUTE_COMPLETED_50: "SYSTEM",
  H3_REFERRAL_REGISTERED: "SYSTEM",
  H3_EXCHANGE_COMPLETED: "SYSTEM",
  H3_DAY_ONE_PROFILE_SAVED: "SYSTEM",
  H3_DAY_ONE_CARD_BOUND: "SYSTEM",
  H3_DAY_ONE_EARN_PAGE_VIEWED: "SYSTEM",
  H3_DAY_ONE_STORE_PAGE_VIEWED: "SYSTEM",
  H3_DAY_ONE_S1_ROI_VIEWED: "SYSTEM",
};
export const H3_BINDING_EVENT_OPTIONS = Object.keys(H3_BINDING_EVENT_PRODUCERS);
export const H3_BINDING_EVENT_LABELS: Record<string, string> = {
  "checkout.started": "开始下单",
  H8_REFERRAL_REWARD_SETTLED: "邀请奖励结算",
  LEARNING_COURSE_COMPLETED: "学习课程完成",
  "admin.device_activated": "设备激活",
  COMMISSION_UNLOCKED: "团队奖励解锁",
  H3_STOREFRONT_THREE_PRODUCTS_VIEWED: "浏览3个不同商品",
  H3_GENESIS_SECONDARY_MARKET_VIEWED: "查看创世节点转让市场",
  H3_COMPUTE_COMPLETED_50: "完成50笔已验证AI任务",
  H3_REFERRAL_REGISTERED: "有效邀请注册",
  H3_EXCHANGE_COMPLETED: "完成一次兑换",
  H3_DAY_ONE_PROFILE_SAVED: "保存个人资料（新手任务）",
  H3_DAY_ONE_CARD_BOUND: "绑定支付卡（需服务商确认）",
  H3_DAY_ONE_EARN_PAGE_VIEWED: "查看收益页（新手任务）",
  H3_DAY_ONE_STORE_PAGE_VIEWED: "查看商城页（新手任务）",
  H3_DAY_ONE_S1_ROI_VIEWED: "查看 UVELBox S1 收益估算（新手任务）",
};
export const H3_BINDING_USER_FIELDS = ["user_id", "inviter_user_id"];
export const H3_BINDING_USER_FIELD_LABELS: Record<string, string> = {
  user_id: "事件发生用户",
  inviter_user_id: "邀请人",
};
const PRODUCER_LABELS: Record<string, string> = { ORDER: "订单", REFERRAL: "邀请", LEARNING: "学习", DEVICE: "设备", COMMISSION: "团队奖励", SYSTEM: "系统" };
function bindingLookup<T>(labels: Record<string, T>, value: string): T | undefined {
  return Object.hasOwn(labels, value) ? labels[value] : undefined;
}
export const producerText = (producer: string) => bindingLookup(PRODUCER_LABELS, producer) ?? "来源待核对";
export const bindingUserFieldText = (field: string) => bindingLookup(H3_BINDING_USER_FIELD_LABELS, field) ?? "归属待核对";
export const bindingEventProducer = (eventType: string) => bindingLookup(H3_BINDING_EVENT_PRODUCERS, eventType);
export const bindingEventLabel = (eventType: string) => bindingLookup(H3_BINDING_EVENT_LABELS, eventType);

// ===== 取值小工具：照旧页面原样 =====
export function text(value: unknown, fallback = "-") {
  if (value == null || value === "") return fallback;
  return String(value);
}

export function cleanPhaseKey(value: string) {
  return value.replace(/\s*当前\s*/g, "").trim();
}

export function numericValue(value: unknown) {
  if (typeof value === "number") return value;
  const parsed = Number(String(value ?? "").replace(/[^\d.-]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function boolValue(value: unknown) {
  return value === true || value === "true" || value === 1 || value === "1";
}

export function casExpected(value: string) {
  const normalized = value.trim();
  return !normalized || normalized === "-" ? "__MISSING__" : normalized;
}

export function contractForTask(task: QuestTask, contracts: H3TaskContract[] | undefined): H3TaskContract {
  // Mission codes are stable across legacy numeric projections and reordering.
  // A missing contract must stay missing, never borrow the adjacent task's facts.
  if (task.taskCode) return contracts?.find((item) => (item.missionCode ?? item.taskKey) === task.taskCode) ?? {};
  return task.id == null ? {} : contracts?.find((item) => String(item.taskId) === String(task.id)) ?? {};
}

export function taskTitleText(value: string) {
  const branded = nexGridBrandText(value);
  return ({
    "Start your first order": "开始首笔订单", "Complete a qualified referral": "完成一次符合条件的邀请",
    "Complete a learning course": "完成一门课程", "Activate a device": "激活一台设备",
    "查看 UVELBox S1 ROI": "查看 UVELBox S1 预计收益", "购入 Genesis 创世节点": "购入创世节点",
    "锁仓 USDT $1,000+ 进入 365 天 Staking": "锁定不少于 1,000 USDT，参与 365 天质押",
    "扩展硬件 fleet · 加购一台": "扩充设备 · 加购一台", "首台 UVELBox · 止血 $7/天": "首台 UVELBox · 每日收益 7 美元",
  } as Record<string, string>)[branded] ?? branded;
}

// ===== 显示用的数：不舍入，不把空当 0 =====
/** 从「50 UVT」「1.1×」里取出原样的十进制数；没有数字时返回 null。 */
export function decimalOf(value: unknown): string | null {
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : null;
  const match = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(String(value ?? "").replace(/,/g, ""));
  return match ? h3Decimal(match[0]) : null;
}

/** 十进制精确相乘，不经过浮点，不舍入；去掉末尾补的 0。 */
export function mulDecimal(...values: Array<string | null>): string | null {
  if (values.some((value) => value == null || !/^-?\d+(?:\.\d+)?$/.test(value))) return null;
  let digits = BigInt(1);
  let scale = 0;
  for (const value of values as string[]) {
    const [whole, frac = ""] = value.replace("-", "").split(".");
    digits *= BigInt(whole + frac) * BigInt(value.startsWith("-") ? -1 : 1);
    scale += frac.length;
  }
  const negative = digits < BigInt(0);
  const raw = (negative ? -digits : digits).toString().padStart(scale + 1, "0");
  const whole = raw.slice(0, raw.length - scale);
  const frac = raw.slice(raw.length - scale).replace(/0+$/, "");
  return `${negative ? "-" : ""}${BigInt(whole).toLocaleString("en-US")}${frac ? `.${frac}` : ""}`;
}

/** 十进制精确相加（奖励合计），同样不舍入。 */
export function sumDecimal(values: string[]): string | null {
  if (values.length === 0) return null;
  const scale = Math.max(...values.map((value) => (value.split(".")[1] ?? "").length));
  let total = BigInt(0);
  for (const value of values) {
    if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
    const [whole, frac = ""] = value.split(".");
    total += BigInt(whole + frac.padEnd(scale, "0"));
  }
  const raw = total.toString().padStart(scale + 1, "0");
  return scale ? `${raw.slice(0, raw.length - scale)}.${raw.slice(raw.length - scale)}`.replace(/\.?0+$/, "") : raw;
}

/** 金额按全站写法（amountDisplay）：千分位、去掉末尾 0、整数不写小数点，不舍入；编号不走这里。 */
export function amountText(value: string | null) {
  if (value == null) return null;
  if (value.includes(",")) return value;
  const decimal = h3Decimal(value);
  return decimal === null ? value : amountDisplay(decimal);
}

/** 首日三档奖励「全额 / 宽限 / 0 UVT」。读不懂时返回 null，页面照原文显示。 */
export function parseTriReward(value: unknown): { full: string; grace: string } | null {
  const match = /^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*\/\s*0(?:\.0+)?\s*(?:UVT)?\s*$/i.exec(String(value ?? ""));
  return match ? { full: match[1], grace: match[2] } : null;
}


// ===== 任务状态 =====
export type TaskStatus = "active" | "paused" | "archived";
export const taskStatusOf = (task: QuestTask): TaskStatus | "unknown" => {
  const status = text(task.status, "");
  return status === "active" || status === "paused" || status === "archived" ? status : "unknown";
};
/** 生效中但完成判定是「未绑定」：App 会下发，用户却做不完。 */
export const taskUnbound = (task: QuestTask) => text(task.completionType, "unbound") === "unbound";
export const activeUnbound = (task: QuestTask) => taskStatusOf(task) === "active" && taskUnbound(task);
/** 已下线的质押类每周任务（f85e1742）：后端存的仍是已停用，只是不能再启用。按 h3-contract 的同一判断认，不按名字猜。 */
export const taskRetired = (task: QuestTask) => taskStatusOf(task) === "paused" && Boolean(h3MissionEnableRefusal(text(task.taskKind, ""), text(task.taskCode, "")));
export const RETIRED_NOTE = "质押类已下线";

/** labelled：前面已经有「状态」二字（状态列、判断要点的状态行），认不出的状态只写「未知」（TX-32、TX-40）。 */
export function TaskStatusTag({ task, labelled }: { task: QuestTask; labelled?: boolean }) {
  const status = taskStatusOf(task);
  if (status === "active") return <StatusTag tone="ok" icon={CircleCheck} explain="已启用：之后注册的用户（新手任务）、之后发布的每周任务里会有它。已经发给用户的那一份不受影响。">已启用</StatusTag>;
  if (status === "paused") return <StatusTag tone="neutral" icon={CircleSlash} explain={taskRetired(task)
    ? "已停用：质押类每周任务已下线，不能再启用；改名称、奖励和归档照常。已经发给用户的那一份照旧。"
    : "已停用：之后注册和之后发布的每周任务里没有它；已经发给用户的那一份照旧。新建的任务也是这个状态。"}>已停用</StatusTag>;
  if (status === "archived") return <StatusTag tone="done" icon={Archive} explain="已归档：不能再启用，名称、类别和文字不能改；奖励仍可维护。归档后才能删除。">已归档</StatusTag>;
  return <StatusTag tone="warn" icon={CircleAlert} explain="系统给的状态这页不认识，请联系值班人员核对。">{labelled ? "未知" : "状态未知"}</StatusTag>;
}

export function unknownTag(kind: "direct" | "approval") {
  return <StatusTag tone="warn" icon={CircleHelp} explain={kind === "direct"
    ? "提交时没收到确定结果，可能已经生效。可以查询原操作；24 小时内也可以按原操作重试，不会重复执行。"
    : "提交时没收到确定结果，可能已经建了审批单。先查询原操作；明确查不到、没过 24 小时才能按原操作重试，不会建第二张。"}>结果未知</StatusTag>;
}

export function pendingTag(approver = "另一位超级管理员", note = "批准前什么都不变；审批结束前这页不能再改这一项。") {
  return <StatusTag tone="warn" icon={Clock3} explain={`等${approver}在「操作记录与审批」批准。${note}`}>待审批</StatusTag>;
}

// ===== 后端读回的待审批：读得出申请写申请内容、谁、什么时候；读不出的叫「审批锁定」，不叫待审批 =====
/** 提交人和时间（业务时区写在同一处）；后端没给的不写。 */
export function submittedText(submittedBy: string | null, submittedAt: string | null, zone = true, submittedByIdentity?: AdminIdentity | null) {
  const who = submittedByIdentity ? adminIdentityFullText(submittedByIdentity, submittedBy ?? "") : submittedBy;
  const at = submittedAt ? formatBusinessTimeCompact(submittedAt, "—") : null;
  if (!who && !at) return "";
  return `${[who, at].filter(Boolean).join(" · ")} 提交${at && zone ? `（${businessZone().label}）` : ""}`;
}

function SubmittedTextNode({ by, byIdentity, at, zone = true }: { by: string | null; byIdentity?: AdminIdentity | null; at: string | null; zone?: boolean }) {
  const time = at ? formatBusinessTimeCompact(at, "—") : null;
  const hasWho = Boolean(by || byIdentity);
  if (!hasWho && !time) return null;
  return <>{hasWho && <AdminIdentityInline identity={byIdentity} fallback={by} />}{hasWho && time && " · "}{time} 提交{time && zone ? `（${businessZone().label}）` : ""}</>;
}

/** 待审批行和申请新建列表里的提交人和时间：时间按列表短格式（ST-76），悬停看到分钟；时区写法同 submittedText。 */
function SubmittedLine({ by, byIdentity, at, zone = true }: { by: string | null; byIdentity?: AdminIdentity | null; at: string | null; zone?: boolean }) {
  const hasWho = Boolean(by || byIdentity);
  if (!hasWho && !at) return null;
  return <>{hasWho && <AdminIdentityInline identity={byIdentity} fallback={by} />}{hasWho && at && " · "}{at && <ListTime value={at} />} 提交{at && zone && `（${businessZone().label}）`}</>;
}

/** 已核实的申请摘要中，提交时的原值为空表示第一次设置。 */
export function pendingChangeText(approval: H3PendingApproval, format: (value: string) => string) {
  const after = approval.proposedValue == null ? "—" : format(approval.proposedValue);
  if (!h3HasConfigValue(approval.currentValue)) return `第一次设置，申请改成 ${after}。`;
  return `提交时是 ${format(approval.currentValue)}，申请改成 ${after}。`;
}

/** 待审批标签：说明里写申请内容、谁什么时候提交、单号；单号只在这里。 */
export function backendPendingTag(approval: H3PendingApproval | H3PendingMissionCreation, change: ReactNode, auditHref?: string) {
  return <StatusTag tone="warn" icon={Clock3} explain={<>
    <p>{change}</p>
    <p><SubmittedTextNode by={approval.submittedBy} byIdentity={approval.submittedByIdentity} at={approval.submittedAt} /></p>
    <p>等另一位超级管理员批准；批准前什么都不变，这一项不能再改。</p>
    {approval.ticketId && <p className="h3-pending-ticket">审批单号 <span data-mono="">{approval.ticketId}</span></p>}
    {auditHref && <p><Link className="rd-link" href={auditHref} prefetch={false}>看审批单</Link></p>}
  </>}>待审批</StatusTag>;
}

export const LOCKED_NOTE = "有一张没结束的审批，读不出申请内容。到「操作记录与审批」按这一项核对；审批结束前不能改。";
export function lockedTag(note = LOCKED_NOTE) {
  return <StatusTag tone="warn" icon={Lock} explain={note}>审批锁定</StatusTag>;
}

/** 一项配置的待审批或审批锁定，排成一行：标签、申请改成什么、谁什么时候、去审批单。 */
export function H3PendingLine({ approval, format, auditHref, label }: { approval: H3PendingApproval; format: (value: string) => string; auditHref?: string; label?: ReactNode }) {
  if (approval.ticketId == null) {
    return <span className="h3-pending" data-kind="locked">
      {label && <span className="h3-pending-label">{label}</span>}
      {lockedTag()}
      <span>读不出申请内容</span>
      {auditHref && <Link className="rd-link" href={auditHref} prefetch={false}>去核对 →</Link>}
    </span>;
  }
  // 现在的值就在这一项旁边，行里只写申请改成什么；提交时的原值放说明里。
  const after = approval.proposedValue == null ? "—" : format(approval.proposedValue);
  return <span className="h3-pending" data-kind="pending">
    {label && <span className="h3-pending-label">{label}</span>}
    {backendPendingTag(approval, pendingChangeText(approval, format))}
    <span>申请改成 <b className="h3-pending-change">{after}</b></span>
    <span className="h3-pending-who"><SubmittedLine by={approval.submittedBy} byIdentity={approval.submittedByIdentity} at={approval.submittedAt} /></span>
    {auditHref && <Link className="rd-link" href={auditHref} prefetch={false}>看审批单</Link>}
  </span>;
}

/** 申请新建、还没批准的任务：不是正式任务，不做成任务卡；奖励没给就是「—」。 */
export function H3CreationList({ rows, typeLabel, auditHref, routeLabels }: {
  rows: H3PendingMissionCreation[];
  typeLabel: (type: string | null) => string;
  auditHref: (code: string | null) => string | undefined;
  routeLabels: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  if (rows.length === 0) return null;
  const shown = open ? rows : rows.slice(0, 3);
  return <section className="h3-creating" aria-label="申请新建、等批准的任务">
    <div className="h3-sub-head">
      <h3>{`申请新建 · ${rows.length} 个等批准`}</h3>
      <Explain label="申请新建的任务是什么" content={<>
        <p>奖励大于 0 的新任务要另一位超级管理员批准才建好；批准前任务不存在，不在下面的任务里，同一个编号也不能再提交。</p>
        <p>批准后建好的任务是已停用，绑定完成条件后再启用。</p>
      </>} />
      <span className="h3-creating-zone">{`提交时间为${businessZone().label}`}</span>
    </div>
    <ul className="h3-creating-list">
      {shown.map((row, index) => {
        const reward = row.rewardPoints == null ? "—" : `${amountText(String(row.rewardPoints))} UVT`;
        const href = auditHref(row.missionCode);
        const route = row.actionRoute ? routeLabels[row.actionRoute] ?? row.actionRoute : undefined;
        return <li key={row.ticketId ?? `${row.missionCode}-${index}`}>
          <span className="h3-creating-state">{backendPendingTag(row, <>新建「{row.missionName ?? "—"}」，奖励 {reward}</>)}</span>
          <span className="h3-creating-name"><b>{row.missionName ?? "—"}</b><span data-mono="">{row.missionCode ?? "—"}</span></span>
          <span className="h3-creating-facts">{`${typeLabel(row.missionType)} · 奖励 ${reward}`}{route && ` · 点「去完成」跳到 ${route}`}</span>
          <span className="h3-pending-who"><SubmittedLine by={row.submittedBy} byIdentity={row.submittedByIdentity} at={row.submittedAt} zone={false} /></span>
          <span className="h3-creating-go">{href && <Link className="rd-link" href={href} prefetch={false}>看审批单</Link>}</span>
        </li>;
      })}
    </ul>
    {rows.length > 3 && <button type="button" className="rd-link h3-creating-more" onClick={() => setOpen(!open)}>{open ? "收起" : `展开其余 ${rows.length - 3} 个`}</button>}
  </section>;
}

/** 申请已建单，但这次没查到审批进度：只能查询，不会重发。 */
export function acknowledgedTag() {
  return <StatusTag tone="neutral" icon={Clock3} explain="申请已建单，这次没查到审批进度。点「查询原操作」再查；不会重发。">已建单</StatusTag>;
}

export function expiredTag() {
  return <StatusTag tone="neutral" icon={Hourglass}>已过期</StatusTag>;
}

// ===== 任务卡 =====
export type TaskCardProps = {
  task: QuestTask;
  name: string;
  routeLabel?: string;
  completion: { text: string; hasEvent: boolean };
  reward: ReactNode;
  rewardNote?: ReactNode;
  localeGaps: string[];
  pending?: ReactNode;
  selected?: boolean;
  onOpen: () => void;
  primary?: ReactNode;
  menu?: MoreMenuItem[];
};

export function eventTypeText(eventType: string) {
  return bindingEventLabel(eventType) ?? "无法识别的事件";
}

export function bindingEventText(binding: Pick<H3QuestEventBinding, "eventType">) {
  return eventTypeText(binding.eventType);
}

export function taskCompletionEvents(task: QuestTask) {
  return task.completionType === "event" ? text(task.completionEvent, "").split(", ").filter(Boolean) : [];
}

export function taskCompletionEventText(task: QuestTask) {
  return taskCompletionEvents(task).map(eventTypeText).join("、");
}

export function TaskCard({ task, name, routeLabel, completion, reward, rewardNote, localeGaps, pending, selected, onOpen, primary, menu }: TaskCardProps) {
  const status = taskStatusOf(task);
  const warn = activeUnbound(task);
  const route = text(task.href, "");
  return (
    <article className="h3-card" data-selected={selected ? "" : undefined} data-warn={warn ? "" : undefined} data-dim={status === "archived" ? "" : undefined} aria-label={name}>
      <header className="h3-card-head">
        <div className="h3-card-tags">
          <TaskStatusTag task={task} />
          <span className="h3-chip">{TASK_CATEGORY_LABELS[text(task.category, "").toLowerCase()] ?? "其他类别"}</span>
          {pending}
        </div>
        <h3 className="h3-card-title">
          <button type="button" className="h3-card-open" onClick={onOpen} aria-label={`看任务详情：${name}`}>{name}</button>
        </h3>
        <span className="h3-card-code" data-mono="" aria-hidden="true">&nbsp;</span>
      </header>
      <dl className="h3-card-facts">
        <div data-warn={warn ? "" : undefined}>
          <dt>做了什么算完成</dt>
          <dd>{completion.hasEvent
            ? completion.text
            : warn
              ? <span className="h3-card-alert"><CircleAlert size={14} aria-hidden />{completion.text}</span>
              : <span className="h3-card-muted">{completion.text}</span>}</dd>
        </div>
        <div>
          <dt>点「去完成」跳到</dt>
          <dd>{route ? routeLabel ?? <span data-mono="">{route}</span> : "—"}</dd>
        </div>
        <div>
          <dt>奖励</dt>
          <dd className="h3-card-reward">{reward}{rewardNote && <small>{rewardNote}</small>}</dd>
        </div>
        <div>
          <dt>三语名称</dt>
          <dd>{status === "archived" ? "归档后不能改" : localeGaps.length === 0 ? "英文、中文、越南语都已填写" : `缺${localeGaps.join("、")}`}</dd>
        </div>
      </dl>
      {(primary || (menu && menu.length > 0)) && (
        <footer className="h3-card-actions">
          {primary && taskRetired(task) ? <span className="h3-card-primary">{primary}<span className="h3-card-muted">{RETIRED_NOTE}</span></span> : primary}
          {menu && menu.length > 0 && <MoreMenu label={`${name} 的更多操作`} items={menu} />}
        </footer>
      )}
    </article>
  );
}

// ===== 首日时间线 =====
export function DayOneTimeline({ triReward, eligibilityHours }: { triReward: string; eligibilityHours: string }) {
  const tri = parseTriReward(legacyAssetText(triReward).text);
  const hours = /^\d+$/.test(eligibilityHours.trim()) ? Number(eligibilityHours.trim()) : null;
  const grace = hours != null && hours > 24;
  const amount = (value: string | undefined, fallback: string) => value != null
    ? <><b>{amountText(value)}</b><span>UVT</span></>
    : <b data-empty="">{fallback}</b>;
  const unset = h3HasConfigValue(triReward) ? "读不懂" : "未配置";
  return (
    <figure className="h3-timeline" aria-label={`新手任务奖励时间线，按领取时刻：注册后 24 小时内全额${tri ? ` ${tri.full} UVT` : ""}，${grace ? `到注册后 ${hours} 小时宽限${tri ? ` ${tri.grace} UVT` : ""}，` : ""}之后过期`}>
      <div className="h3-timeline-track" data-grace={grace ? String(Math.min(Math.max(Math.round((hours! - 24) / 24), 1), 6)) : "0"}>
        <div className="h3-tl-seg" data-kind="full">
          <span className="h3-tl-tick">注册</span>
          <i aria-hidden />
          <span className="h3-tl-name">全额</span>
          <span className="h3-tl-amount">{amount(tri?.full, unset)}</span>
          <span className="h3-tl-note">注册 24 小时内领</span>
        </div>
        {grace && (
          <div className="h3-tl-seg" data-kind="grace">
            <span className="h3-tl-tick">24 小时</span>
            <i aria-hidden />
            <span className="h3-tl-name">宽限</span>
            <span className="h3-tl-amount">{amount(tri?.grace, unset)}</span>
            <span className="h3-tl-note">{`注册 ${hours} 小时内领`}</span>
          </div>
        )}
        <div className="h3-tl-seg" data-kind="expired">
          <span className="h3-tl-tick">{hours == null ? "完成期限 —" : grace ? `${hours} 小时` : "24 小时"}</span>
          <i aria-hidden />
          <span className="h3-tl-name">过期</span>
          <span className="h3-tl-amount"><b data-empty="">0</b><span>UVT</span></span>
          <span className="h3-tl-note">不能再完成和领取</span>
        </div>
      </div>
      <figcaption className="h3-timeline-cap">
        按领取时离注册多久分档，全额时限固定 24 小时
        <Explain label="奖励档位怎么算" content={<>
          <p>用户注册时，系统给他定下这一份新手任务：任务、完成条件、名称、类别、跳转、三档奖励、任务加成和完成期限都按那一刻的设置，之后改设置不影响他。</p>
          <p>做完全部任务才能领。按领取那一刻算：注册后不到 24 小时领拿全额；之后、完成期限到之前领拿宽限奖励；到了完成期限就过期，不能领取。做完了没及时领，会落到后一档。</p>
          <p>全额和宽限可以设成一样多，不一定「变少」。{hours == null ? "完成期限这次没读到。" : ""}</p>
        </>} />
      </figcaption>
    </figure>
  );
}

// ===== 每周奖励算式 =====
export type FormulaRow = { key: string; label: ReactNode; base: string | null; baseNote: ReactNode; result: string | null; missing?: ReactNode };

export function WeeklyFormula({ rows, h1, h1Phase, weekly, weeklyPhase, h1Link }: {
  rows: FormulaRow[];
  h1: string | null;
  h1Phase: string;
  weekly: string | null;
  weeklyPhase: string;
  h1Link: ReactNode;
}) {
  const factor = (value: string | null, unit?: string) => value == null ? <b data-empty="">—</b> : <b>{value}{unit && <span>{unit}</span>}</b>;
  return (
    <div className="h3-formula" role="table" aria-label="每周奖励怎么算">
      <div className="h3-formula-row" role="row" data-head="">
        <span role="columnheader" />
        <span role="columnheader">基础奖励</span>
        <span role="columnheader" aria-hidden />
        <span role="columnheader">任务加成</span>
        <span role="columnheader" aria-hidden />
        <span role="columnheader">每周阶段倍率</span>
        <span role="columnheader" aria-hidden />
        <span role="columnheader">乘积</span>
      </div>
      {rows.map((row) => (
        <div className="h3-formula-row" role="row" key={row.key}>
          <span role="rowheader" className="h3-formula-label">{row.label}</span>
          <span role="cell" className="h3-formula-cell">{row.base == null ? <b data-empty="">—</b> : <b>{amountText(row.base)}<span>UVT</span></b>}<small>{row.baseNote}</small></span>
          <span className="h3-formula-op" aria-hidden>×</span>
          <span role="cell" className="h3-formula-cell">{factor(h1, " 倍")}<small>{h1Phase ? `${h1Phase} · ` : ""}只读{h1Link}</small></span>
          <span className="h3-formula-op" aria-hidden>×</span>
          <span role="cell" className="h3-formula-cell">{factor(weekly, "×")}<small>{weeklyPhase ? `${weeklyPhase} 的值` : "—"}</small></span>
          <span className="h3-formula-op" aria-hidden>=</span>
          <span role="cell" className="h3-formula-cell" data-result="">{row.result == null ? <b data-empty="">—</b> : <b>{row.result}<span>UVT</span></b>}<small>{row.missing ?? "下一次每周发布时冻结"}</small></span>
        </div>
      ))}
    </div>
  );
}

// ===== 阶段倍率格 =====
export function PhaseStrip({ items, currentPhase, action, mark }: {
  items: Array<{ p: string; mult: string | null }>;
  currentPhase: string;
  action?: (phase: string, mult: string | null) => ReactNode;
  /** 这一阶段有待审批或审批锁定时的标签；详情在倍率格下面那一行。 */
  mark?: (phase: string) => ReactNode;
}) {
  return (
    <ol className="h3-phases" aria-label="每周阶段倍率">
      {items.map((item) => {
        const phase = cleanPhaseKey(item.p);
        const mult = h3HasConfigValue(item.mult) ? item.mult : null;
        const value = decimalOf(mult);
        const current = phase === currentPhase;
        const flag = mark?.(phase);
        return (
          <li key={item.p} className="h3-phase" data-current={current ? "" : undefined} data-locked={flag ? "" : undefined}>
            <span className="h3-phase-key">{phase}{current && <span className="h3-phase-mark">现在</span>}{flag}</span>
            <span className="h3-phase-value" data-empty={mult == null ? "" : undefined}>{value == null ? mult ?? "—" : <>{value}<span>×</span></>}</span>
            {action?.(phase, item.mult)}
          </li>
        );
      })}
    </ol>
  );
}

// ===== App 上的样子 =====
export type PreviewTask = {
  key: string;
  names: Record<"en" | "zh" | "vi", string>;
  source: string;
  category: string;
  routeLabel: string;
  /** Undefined when a product target's availability could not be confirmed. */
  targetUnavailable?: boolean;
  reward?: string | null;
};
export type PreviewLocale = "zh" | "en" | "vi";

/** 预览金额按 App 首页每周任务的写法（App lib/amount-display.ts 的 formatAmount）：四舍五入到两位小数，不加千分位（mulDecimal 带的千分位先去掉）。只改显示，按字符串算不丢精度。 */
function appAmount(value: string) {
  const match = value.trim().replace(/,/g, "").match(/^(\d+)(?:\.(\d*))?$/);
  if (!match) return value;
  const [, whole, fraction = ""] = match;
  const digits = (whole + fraction.slice(0, 2).padEnd(2, "0")).split("").map(Number);
  if ((fraction[2] ?? "0") >= "5") {
    let at = digits.length - 1;
    while (at >= 0 && digits[at] === 9) { digits[at] = 0; at -= 1; }
    if (at < 0) digits.unshift(1); else digits[at] += 1;
  }
  const text = digits.join("").replace(/^0+(?=\d{3})/, "");
  return `${text.slice(0, -2)}.${text.slice(-2)}`;
}

function previewName(task: PreviewTask, locale: PreviewLocale) {
  // 后端回退顺序：请求的语言 → 英文 → 原名（AppGrowthEngagementService.questState）。
  return task.names[locale] || task.names.en || task.source;
}

/** 预览里给运营核对的跳转目标：App 上只有「去完成 ›」，这一行只在后台显示。没有值写「—」（ST-45）。
 * 完整目录确认缺失或商品明确未开放时，保留目标并说明打不开（VS-107）。 */
export function PreviewTarget({ label, unavailable = false, missionCode = "" }: { label: string; unavailable?: boolean; missionCode?: string }) {
  const unavailableText = isH3RoiMission(missionCode) ? "这个跳转目前打不开" : "这个商品现在打不开，用户做不了";
  return <span className="h3-phone-target"><CornerDownRight size={12} aria-hidden /><span>{`跳到 ${label || "—"}`}{unavailable && <span className="h3-phone-target-off"> · {unavailableText}</span>}</span></span>;
}

export function AppPreview({ kind, tasks, hero, header, footer, empty }: {
  kind: "dayOne" | "weekly";
  tasks: PreviewTask[];
  hero?: PreviewTask | null;
  header: ReactNode;
  footer?: ReactNode;
  empty: ReactNode;
}) {
  const [locale, setLocale] = useState<PreviewLocale>("zh");
  const fallback = [...(hero ? [hero] : []), ...tasks].some((task) => !task.names[locale]);
  return (
    <aside className="h3-preview" aria-label="App 上的样子">
      <div className="h3-preview-top">
        <span className="h3-preview-title"><Smartphone size={14} aria-hidden />App 上的样子
          <Explain label="这个预览怎么来的" content={<>
            <p>按现在已启用的任务和现在的设置画，示意{kind === "dayOne" ? "之后注册的用户" : "下一次发布的每周任务"}会看到什么；已经发给用户的那一份不变。</p>
            <p>没填某种语言的名称时，App 先用英文，再用原名，不自动翻译。</p>
            <p>每个任务下的「跳到…」只在后台显示，App 上没有。</p>
            {kind === "weekly" && <p>App 首页只显示排在最前面的一个一档任务；金额在 App 里四舍五入到两位小数显示，实际到账按冻结倍率算，最多保留 6 位小数。</p>}
          </>} />
        </span>
        <Segments label="预览语言" value={locale} onChange={setLocale} items={[
          { value: "zh", label: "中文" },
          { value: "en", label: "EN" },
          { value: "vi", label: "VI" },
        ]} />
      </div>
      <div className="h3-phone">
        <div className="h3-phone-head">{header}</div>
        {hero === null && kind === "weekly" && tasks.length === 0
          ? <p className="h3-phone-empty">{empty}</p>
          : <>
            {hero && (
              <div className="h3-phone-hero">
                <span className="h3-phone-cat">{TASK_CATEGORY_LABELS[hero.category] ?? "其他"}</span>
                <b>{previewName(hero, locale)}</b>
                <span className="h3-phone-reward">{hero.reward == null ? "—" : `+${appAmount(hero.reward)} UVT`}</span>
                {/* 和 App 首页一档卡一样：目标打不开时按钮写不可完成、去掉箭头，奖励照常显示（weekly-quest-hero.vue）。 */}
                {hero.targetUnavailable
                  ? <span className="h3-phone-go" data-off="">该任务对应业务已暂停，暂不可完成</span>
                  : <span className="h3-phone-go">去完成 ›</span>}
                <PreviewTarget label={hero.routeLabel} unavailable={hero.targetUnavailable} missionCode={hero.key} />
              </div>
            )}
            {tasks.length === 0 && kind === "dayOne" && <p className="h3-phone-empty">{empty}</p>}
            {tasks.length > 0 && (
              <ul className="h3-phone-list">
                {tasks.map((task) => (
                  // 和 App 列表一样：目标打不开时名称变弱、去掉待赚金额和箭头，说明位写「该任务当前未开放」（weekly-quest-list.vue、day-one-quest-card.vue）。
                  <li key={task.key} data-off={task.targetUnavailable ? "" : undefined}>
                    {/* App 列表在目标打不开时只写原因，不显示类别；留空位保持网格对齐。 */}
                    {task.targetUnavailable ? <span aria-hidden="true" /> : <span className="h3-phone-cat">{TASK_CATEGORY_LABELS[task.category] ?? "其他"}</span>}
                    <span className="h3-phone-name">{previewName(task, locale)}</span>
                    {!task.targetUnavailable && task.reward !== undefined && <span className="h3-phone-reward">{task.reward == null ? "—" : `+${appAmount(task.reward)}`}</span>}
                    {!task.targetUnavailable && <span className="h3-phone-go" aria-hidden="true">›</span>}
                    {task.targetUnavailable && <span className="h3-phone-off">该任务当前未开放</span>}
                    <PreviewTarget label={task.routeLabel} unavailable={task.targetUnavailable} missionCode={task.key} />
                  </li>
                ))}
              </ul>
            )}
          </>}
        {footer && <div className="h3-phone-foot">{footer}</div>}
      </div>
      {fallback && <p className="h3-preview-note">有任务没填{locale === "zh" ? "中文" : locale === "en" ? "英文" : "越南语"}名称</p>}
    </aside>
  );
}

// ===== 原操作逐条提醒：结果未知、待审批、已建单、已过期（和 G 域、H7 同一排法） =====
export type H3RecoveryRow = { key: string; name: string; change: ReactNode; submittedAt?: number; tag: ReactNode; actions: ReactNode; note?: ReactNode };

export function H3RecoveryList({ rows }: { rows: H3RecoveryRow[] }) {
  // 多条时默认露出三条，其余点开再看，首屏留给任务（提示不盖正事）。
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  const timed = rows.some((row) => row.submittedAt !== undefined);
  return (
    <>
      <ul className="h3-rec" aria-label="原操作">
        {(all ? rows : rows.slice(0, 3)).map((row) => (
          <li key={row.key}>
            <span className="h3-rec-name">{row.name}</span>
            <span className="h3-rec-change">{row.change}</span>
            <span className="h3-rec-time">{row.submittedAt !== undefined && <><ListTime value={row.submittedAt} /> 提交</>}</span>
            <span className="h3-rec-state">{row.tag}</span>
            <span className="h3-rec-actions">{row.actions}</span>
            {row.note && <span className="h3-rec-note">{row.note}</span>}
          </li>
        ))}
      </ul>
      {rows.length > 3 && <Button size="sm" variant="ghost" onClick={() => setAll((open) => !open)}>{all ? "只看前 3 条" : `显示全部 ${rows.length} 条`}</Button>}
      {timed && <p className="h3-rec-zone">提交时间为{businessZone().label}</p>}
    </>
  );
}
