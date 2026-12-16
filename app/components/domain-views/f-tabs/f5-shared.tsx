"use client";

/**
 * F5 奖励记录核对的共用小件：状态和类型的名字、金额和时间的写法、确认框外壳、原操作提醒。
 * 只管怎么显示；提交调用 ctx 上和旧页面相同的函数、相同的参数。
 */
import { fConfirmRecovery, type FQueryLine } from "./f-recovery-state";
import { recoveryTitle } from "../recovery-panel";
import type { ReactNode } from "react";
import { CircleCheck, CircleHelp, CircleSlash, Clock3, Hourglass, Snowflake, TriangleAlert, Undo2, Wallet, type LucideIcon } from "lucide-react";
import { Button, Explain, Notice, StatusTag, type StateTone, ListTime } from "@/app/components/rd";
import { OperationConfirmModal, type BusinessFormSpec, type BusinessFormValue, type OperatorBriefKind } from "../design-kit";
import { displayAdminError } from "@/lib/admin/error-messages";
import { businessStamp, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { F5_KIND_LABELS } from "@/lib/admin/f-overview-contract";
import { f4Decimal } from "@/lib/admin/f4-money";
import { f5ProposalRecovery, type F5ConfirmationSnapshot } from "@/lib/admin/f5-approval";
import { f5AnomalyRecovery } from "@/lib/admin/f5-anomaly-write";
import { f5ExportRecovery, pendingF5Export } from "@/lib/admin/f5-export-operation";
import { RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { RETRY_REJECTED_STATUS } from "@/lib/admin/retry-rejected";
import { useAdminAuth } from "@/lib/store/admin-auth";
import type { F5CommissionEvent, F5CommissionQuery } from "@/lib/admin/f1-client";
import type { F5Recovery, FViewCtx } from "./types";
import { amountDisplay } from "@/lib/format";

export const KIND_LABELS = F5_KIND_LABELS;
const kindCountFormatter = new Intl.NumberFormat("zh-CN-u-nu-hanidec");
export const kindCountLabel = (count: number) => `${kindCountFormatter.format(count)}类`;

/** 服务端七个状态标题到状态码的精确对应（协议，不改）。 */
export const STATUS_BY_LABEL: Record<string, string> = {
  已解锁可提: "unlocked",
  冷却计提中: "cooling",
  已提现: "withdrawn",
  已撤销: "reversed",
  已冻结: "frozen",
  已拒绝: "rejected",
  待追回: "recovery_pending",
};

/** 七个状态在页面上的名字、色调和一句话。自动过程用进行色，结束用灰，要人处理的才用警示和危险色。 */
export const STATUS_META: Record<string, { name: string; tone: StateTone; icon: LucideIcon; text: string }> = {
  cooling: { name: "冷却中", tone: "progress", icon: Hourglass, text: "奖励已经算出，还在冷却期，不能提现；有到期时间的到期后系统解锁。" },
  unlocked: { name: "已解锁", tone: "ok", icon: CircleCheck, text: "这笔不再冷却；用户实际能提多少以钱包为准。" },
  withdrawn: { name: "已提现", tone: "done", icon: Wallet, text: "已提现或已结清，记录到此结束；这页不核出款。" },
  frozen: { name: "已冻结", tone: "warn", icon: Snowflake, text: "被按住了，到期也不会解锁；可以解冻回冷却中，或冲正收回。" },
  reversed: { name: "已冲正", tone: "done", icon: Undo2, text: "奖励已收回，记录到此结束；不是好友奖励的可以申请补发一笔新的。" },
  rejected: { name: "已拒绝", tone: "done", icon: CircleSlash, text: "这条记录当时被拒绝发放。" },
  recovery_pending: { name: "待追回", tone: "danger", icon: TriangleAlert, text: "冲正时用户余额不够，没收回的部分记在这里，是待追回的欠款。" },
};

export const statusName = (status: string) => STATUS_META[status]?.name ?? "状态未知";

type RewardStatus = Pick<F5CommissionEvent, "status" | "frozenFromStatus" | "robot">;

// B286：团队购买和没有结算组的旧记录也按事件上的暂停来源判断。
export const isAccountPaused = (row: RewardStatus) => row.status === "frozen" && row.frozenFromStatus?.startsWith("SPONSOR:") === true;

/** 机器人的奖励在这页不能补发、解冻或冲正（PRD §6.5）：状态说明去掉这些后续动作，只写状态本身（TX-09）。 */
const ROBOT_STATUS_TEXT: Record<string, string> = {
  reversed: "奖励已收回，记录到此结束。",
  frozen: "被按住了，到期也不会解锁。",
};
export function statusText(row: RewardStatus) {
  if (isAccountPaused(row)) return "收款用户账户冻结时这笔转为暂停。账户恢复、且没有奖励暂停或风险冻结等其他限制后，自动回到冷却中，按原到期时间解锁，不用逐笔解冻。";
  return (row.robot ? ROBOT_STATUS_TEXT[row.status] : undefined) ?? STATUS_META[row.status]?.text;
}

/** short：前面已有「状态」二字（状态列）时，认不出的状态写「未知」（05 TX-40）；没有这个名字的地方写全「状态未知」。 */
export function StatusBadge({ explain = true, short, ...row }: RewardStatus & { explain?: boolean; short?: boolean }) {
  const meta = STATUS_META[row.status];
  if (!meta) return <StatusTag tone="warn" icon={CircleHelp}>{short ? "未知" : "状态未知"}</StatusTag>;
  return <StatusTag tone={meta.tone} icon={meta.icon} explain={explain ? statusText(row) : undefined}>{meta.name}</StatusTag>;
}


export const isFriend = (row: Pick<F5CommissionEvent, "kind">) => row.kind === "direct_purchase" || row.kind === "direct_device_earning";
export const deviceEarningSource = (layer: number | string | undefined) => Number(layer) === 2 ? "好友的好友" : "好友";
export const isGrouped = (row: Pick<F5CommissionEvent, "settlementNo" | "kind">) => isFriend(row) || !!row.settlementNo;

export function reissueOutcome(kind: string, coolingDays?: number) {
  if (kind !== "network" && kind !== "binary") return "批准后立即解锁";
  if (coolingDays === undefined) return "批准后进入冷却期";
  return `批准后进入冷却期（现在 ${coolingDays} 天）`;
}

/** 用户编码：U 加 8 位数字，和后端给的 user 一个写法。编号不加千分位。 */
export const userCode = (id: number | string | undefined | null) => {
  if (id === undefined || id === null || id === "") return "—";
  const digits = String(id).replace(/\D/g, "");
  return digits ? `U${digits.padStart(8, "0")}` : String(id);
};

/** 整数部分加千分位，小数原样。 */
export const groupDigits = (text: string) => {
  const [int, frac] = text.split(".");
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac !== undefined ? `.${frac}` : "");
};

const plain = (value: number | string) => f4Decimal(value)!.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");

export const decimals = (value: number | string) => (plain(value).split(".")[1] ?? "").length;

/** 金额按全站写法（amountDisplay）：原值有几位小数就写几位，去掉末尾 0、整数不写小数点，不舍入、不补零；digits 是旧的对齐位数，不再使用。 */
export const amountText = (value: number | string, _digits?: number) => amountDisplay(plain(value));

/** 百分比不是金额，写法不变：不舍入，不够 digits 位的补零（最少 2 位）。 */
export const percentText = (value: number | string, digits = 2) => {
  const [int, frac = ""] = plain(value).split(".");
  const width = Math.max(digits, frac.length);
  return groupDigits(width ? `${int}.${frac.padEnd(width, "0")}` : int);
};

/**
 * 逐笔金额：每格写自己的位数（最少 2 位、不舍入），数字等宽右对齐，币种单独占固定宽度；悬停看后端原值。
 * 列表里奖励是往来的钱：数字用角色二青，0 淡一档（06 VS-17），币种弱色。plain：详情里没有图标底，数字用正文色（VS-14）。
 */
export function Money({ value, currency, plain }: { value: number | string; currency: string; plain?: boolean }) {
  return (
    <span className="f5-money" title={`系统记录的原值 ${value} ${currency}`}>
      <span className={plain ? "f5-money-num" : Number(value) === 0 ? "f5-money-num rd-cat-flow rd-cat-zero" : "f5-money-num rd-cat-flow"}>{amountText(value)}</span>
      <span className="f5-money-cur">{currency}</span>
    </span>
  );
}

/** 后端汇总标签拆成两种币；标签原文不动（合同逐字核对），拆出的金额按全站写法显示，不舍入。 */
export function splitMoneyLabel(label: string | undefined): { usdt: string; uvt: string } | null {
  const match = /^USDT (\d+(?:\.\d+)?) · UVT (\d+(?:\.\d+)?)$/.exec((label ?? "").trim());
  return match ? { usdt: amountDisplay(match[1]), uvt: amountDisplay(match[2]) } : null;
}

/** 时间写到分钟，按业务时区；后端给毫秒数或本地时间字符串都认，0 和空写「—」，不写成 1970 年。时区由区块标一次。 */
export function timeText(value: unknown): string {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? businessStamp(value) : "—";
  if (typeof value === "string" && value.trim()) {
    const text = value.trim();
    if (text === "0") return "—";
    if (/^\d{10,}$/.test(text)) return Number(text) > 0 ? businessStamp(Number(text)) : "—";
    return formatBusinessTimeCompact(text, "—");
  }
  return "—";
}

/** ListTime 要原始值：毫秒数字串转成数字，「0」是没有（和 timeText 同样的认法）。 */
export function rawTime(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const text = value.trim();
  return text === "0" ? null : /^\d{10,}$/.test(text) ? Number(text) : text;
}

export const zoneNote = () => businessZone().label;

/** 处置历史的动作名。自动解锁有自己的名字（D07）；其余不认识的写「奖励处理」。 */
export const OPERATION_LABELS: Record<string, string> = {
  REVERSE: "冲正",
  REISSUE: "补发",
  SUSPEND: "暂停",
  RESUME: "恢复",
  AUTO_UNLOCK: "到期自动解锁",
  ANOMALY_CONFIG: "调整异常标准",
};
export const operationLabel = (type: string) => OPERATION_LABELS[type] ?? "奖励处理";
export const kindNames = (value: string) => value.split(",").map((kind) => KIND_LABELS[kind.trim()] ?? "未知奖励类型").join("、");

/** 审批人叫法照 02 OP-67：A2 票只有超级管理员有批准权，F5 七个处置由另一位超级管理员批（还要有审批批准权限和对应处置权限）。 */
export const APPROVER = "另一位超级管理员";
export const approverText = (permission: string) => `${APPROVER}，需有审批批准权限和${permission}`;

export function approvalTag(note = "批准前这笔奖励不变。") {
  return <StatusTag tone="progress" filled explain={`${APPROVER}在「操作记录与审批」批准后才执行。${note}发起人不能批准自己提交的单。`}>批准后生效</StatusTag>;
}

/**
 * 后端批准时会拒的组合（F5-PD02、B02、B03）。组读取的 unlockAt 是 release_at；
 * 只预判同源组门槛，不从日数重建 network 事件的新截止。其余拒绝由后端裁决。
 */
export const REJECTION_TEXT = {
  accountPaused: "这笔因收款用户账户冻结而暂停。账户恢复、且没有其他限制后会自动回到冷却中，不用逐笔解冻。",
  reverseFrozenLegacy: "没有结算组的旧奖励在已冻结时冲正，批准时会被拒。先解冻回冷却中，再冲正。",
  releaseGroupCooling: "这笔属于结算组，冷却还没真正到期，批准时会被拒。到期后系统按条件解锁。",
} as const;
export function knownRejection(row: F5CommissionEvent, action: "unfreeze" | "release" | "reverse", suspensions?: readonly { userId: string; kind: string }[]): string | undefined {
  if (action === "unfreeze") return isAccountPaused(row) ? REJECTION_TEXT.accountPaused : undefined;
  const available = action === "release" ? row.canUnlock : row.canReverse;
  if (action === "reverse" && row.status === "frozen" && !isGrouped(row)) {
    // 旧记录的冲正提示不能引导运营去逐笔解冻。
    if (isAccountPaused(row) && (available === undefined || (available === false && row.reverseBlockedReason === "COMMISSION_REVERSE_STATE_CONFLICT"))) return REJECTION_TEXT.accountPaused;
    if (available === undefined) return REJECTION_TEXT.reverseFrozenLegacy;
  }
  if (available !== undefined) return available ? undefined : displayAdminError(new Error((action === "release" ? row.unlockBlockedReason : row.reverseBlockedReason) ?? "F5_COMMISSION_STATE_UNAVAILABLE"));
  if (action === "release" && isGrouped(row) && row.unlockAt !== undefined && row.unlockAt > Date.now()) return REJECTION_TEXT.releaseGroupCooling;
  // The capped list proves a matching suspension, never the absence of one.
  if (action === "release" && !isGrouped(row) && suspensions?.some(item => item.userId === String(row.userId) && item.kind === row.kind)) return displayAdminError(new Error("DIRECT_REFERRAL_SPONSOR_FROZEN"));
  return undefined;
}

export type F5Confirm = {
  snapshot?: F5ConfirmationSnapshot;
  recovery?: F5Recovery;
  exportFilters?: F5CommissionQuery;
  exportKey?: () => string | undefined;
  reloadExport?: () => void;
  initial?: BusinessFormValue;
  draft?: import("@/lib/admin/pending-mutation-store").PendingMutationRecord;
  /** 记进操作记录的名字，和旧页面一样。 */
  action: string;
  title: ReactNode;
  briefKind: OperatorBriefKind | ((value: BusinessFormValue) => OperatorBriefKind);
  detail: ReactNode;
  effect?: ReactNode;
  facts?: ReactNode;
  content?: ReactNode;
  statedBrief?: { impact: string; check: string };
  completionCopy?: string;
  amplify?: boolean;
  coverageLead?: ReactNode;
  coverageCheck?: string;
  confirmTone?: "primary" | "danger";
  confirmLabel?: string;
  blockedReason?: ReactNode;
  reasonPlaceholder?: string;
  businessForm?: BusinessFormSpec;
  submit: (reason: string, businessValue?: BusinessFormValue) => Promise<void>;
};

/** F5 自己开的确认框：样子由页面给，提交走 ctx 上和旧页面相同的函数；成功、失败、结果未知的提示照 F 域外壳的写法。 */
export function F5ConfirmHost({ confirm, ctx, onClose }: { confirm: F5Confirm; ctx: FViewCtx; onClose: () => void }) {
  const getOriginal = () => confirm.snapshot ? ctx.getF5Operation(confirm.snapshot) : undefined;
  const original = getOriginal();
  const exportOriginal = () => {
    const record = pendingF5Export();
    return record?.commandKey === confirm.exportKey?.() ? record : undefined;
  };
  const exportBlock = confirm.exportFilters && !exportOriginal() ? ctx.f5ExportBlocked(confirm.exportFilters) : undefined;
  const savedValue = (): BusinessFormValue | undefined => {
    const saved = getOriginal();
    if (!saved) return confirm.initial;
    if (saved.kind === "anomaly") return saved.original.f5Request ? {
      sigma: String(saved.original.f5Request.commissionAnomalySigma), ratio: String(saved.original.f5Request.layerRatioAnomalyPct),
    } : undefined;
    const params = saved.original.request?.command.params;
    if (!params) return undefined;
    return typeof params.refundRef === "string" ? { refundRef: params.refundRef }
      : Array.isArray(params.kinds) ? { kinds: params.kinds.join(",") } : undefined;
  };
  const recover = async (mode: "query" | "retry") => {
    const saved = getOriginal();
    if (!saved) { onClose(); return; }
    const result = await ctx.recoverF5(saved, mode);
    if (result) onClose();
  };
  const canReadCoverage = useAdminAuth(({ session }) => session?.authorities.some(authority => ["overview_b1_read", "finance_d3_read", "bi_l3_read"].includes(authority)) ?? false);
  const needsReliableCoverage = confirm.snapshot?.action === "reissue"
    || confirm.snapshot?.action === "unlock" && !!confirm.snapshot.row && !isGrouped(confirm.snapshot.row);
  const coverage = canReadCoverage ? confirm.snapshot?.coverage ?? ctx.f5Overview?.coverage : undefined;
  return (
    <OperationConfirmModal
      briefKind={confirm.briefKind}
      action={confirm.action}
      title={confirm.title}
      detail={confirm.detail}
      effect={confirm.effect}
      facts={confirm.facts}
      content={exportBlock && confirm.exportFilters ? <Notice tone="warn" title={exportBlock}
        action={<Button size="sm" disabled={ctx.f5Loading} onClick={confirm.reloadExport}>按原筛选查询</Button>} /> : confirm.content}
      statedBrief={confirm.statedBrief}
      completionCopy={confirm.completionCopy}
      amplifies={!!confirm.amplify}
      coverage={coverage}
      coverageReliable={canReadCoverage ? needsReliableCoverage ? !!coverage && coverage.reliable !== false : coverage?.reliable : undefined}
      coverageUnavailableBlocks={canReadCoverage && needsReliableCoverage}
      coverageLead={confirm.coverageLead}
      coverageCheck={confirm.coverageCheck}
      confirmTone={confirm.confirmTone}
      confirmLabel={confirm.confirmLabel ?? "提交审批"}
      blockedReason={exportBlock ?? (original ? undefined : confirm.blockedReason)}
      reasonPlaceholder={confirm.reasonPlaceholder ?? "例如：工单号、核对依据"}
      businessForm={confirm.businessForm}
      getPendingReason={() => {
        if (confirm.exportFilters) return exportOriginal()?.f5ExportRequest?.reason;
        const saved = getOriginal();
        return saved?.kind === "proposal" ? saved.original.request?.reason : saved?.original.f5Request?.reason;
      }}
      getPendingBusinessValue={savedValue}
      getPendingRecovery={() => {
        if (confirm.exportFilters) {
          const saved = exportOriginal();
          return saved && { ...fConfirmRecovery(f5ExportRecovery, saved), replayLabel: "取回原文件", replayHelp: "按原操作取回当时生成的文件，不会再生成一份。" };
        }
        const saved = getOriginal();
        if (!saved) return undefined;
        return saved.kind === "proposal" ? fConfirmRecovery(f5ProposalRecovery, saved.original, () => recover("query"))
          : fConfirmRecovery(f5AnomalyRecovery, saved.original, () => recover("query"));
      }}
      onClose={onClose}
      onConfirm={async (reason, _newValue, businessValue) => {
        try {
          if (getOriginal()) { await recover("retry"); return; }
          if (confirm.recovery) throw new Error("PENDING_REPLAY_BLOCKED");
          ctx.prepareF5Confirmation(confirm.snapshot ? { ...confirm.snapshot, name: confirm.action, continuedFrom: confirm.draft?.commandKey } : undefined);
          try { await confirm.submit(reason, businessValue); }
          finally { ctx.prepareF5Confirmation(undefined); }
          onClose();
        } catch (error) {
          // 错误交回确认框，由框里显示（没权限时框关掉、外壳提示），不再另弹轻提示，免得同一句同屏两次。
          throw error;
        }
      }}
    />
  );
}

export type F5RecoveryRow = {
  key: string;
  /** 做的是什么：「冻结 CM-1024」「暂停 U00000012 的团队购买奖励」。 */
  name: string;
  /** 从什么到什么，写人话。 */
  change: ReactNode;
  /** 本机保存原请求的时间（毫秒）。 */
  submittedAt?: number;
  /** rejected：按原编号重试被后端明确拒绝，要核实后解除（OP-152）。 */
  state: "unknown" | "rejected" | "pending" | "expired" | "settled";
  /** 直接保存（异常预警标准）：没有审批单，提示不能说审批单。 */
  direct?: boolean;
  exportOperation?: boolean;
  actions?: ReactNode;
  /** 查询原操作没读到的原因，或读到了还没有结论时的下一步，常显在这一行下面。 */
  error?: FQueryLine;
};

/** 结果未知和待审批的原操作：逐条列出，按钮「查询原操作」「按原操作重试」由页面传。没有记录时不渲染。 */
export function F5RecoveryNotice({ rows }: { rows: readonly F5RecoveryRow[] }) {
  if (!rows.length) return null;
  const timed = rows.some((row) => row.submittedAt !== undefined);
  const tag = ({ state, direct, exportOperation }: F5RecoveryRow) => state === "unknown"
    ? <StatusTag tone="warn" icon={CircleHelp} explain={exportOperation
      ? "提交时没收到下载结果。原操作保存完整时，24 小时内可以按原操作重试。"
      : direct
      ? "提交时没收到结果。先查询原操作；明确查不到后，才可以在 24 小时内按原操作重试。"
      : "提交时没收到结果，可能已经建了审批单。先查询原操作；明确查不到后，才可以在 24 小时内按原操作重试，不会建第二张。"}>结果未知</StatusTag>
    : state === "rejected" ? <StatusTag tone={RETRY_REJECTED_STATUS.tone} icon={CircleSlash}>{RETRY_REJECTED_STATUS.label}</StatusTag>
    : state === "settled" ? <StatusTag tone="neutral">未执行</StatusTag>
    : state === "pending"
      ? <StatusTag tone="warn" icon={Clock3} explain={`等${APPROVER}在「操作记录与审批」批准。批准前这笔奖励不变，同一对象不能再提交别的处置。`}>待审批</StatusTag>
      : <StatusTag tone="neutral" icon={Hourglass} explain={RETRY_EXPIRED_TEXT}>已过期</StatusTag>;
  return (
    <Notice tone="warn" title={<>{recoveryTitle(rows.filter((row) => row.state === "unknown" || row.state === "rejected" || row.state === "expired").length, rows.filter((row) => row.state === "pending").length, rows.filter((row) => row.state === "settled").length)}<Explain label="原操作怎么处理" content="这里列还没处理完的处置：结果未知的、在等审批的、确认没执行的。有结论前不要换个办法重做同一件事。" /></>}>
      <ul className="f5-recovery" aria-label="还没处理完的处置">
        {rows.map((row) => (
          <li key={row.key} data-recovery-state={row.state}>
            <span className="f5-recovery-name">{row.name}</span>
            <span className="f5-recovery-change">{row.change}</span>
            <span className="f5-recovery-time">{row.submittedAt !== undefined && <><ListTime value={row.submittedAt} /> 提交</>}</span>
            <span>{tag(row)}</span>
            <span className="f5-recovery-actions">{row.actions}</span>
            {row.error && <span className="f5-recovery-error" data-tone={row.error.tone} role="alert">{row.error.text}</span>}
          </li>
        ))}
      </ul>
      {timed && <p className="f5-recovery-zone">提交时间为{businessZone().label}</p>}
    </Notice>
  );
}
